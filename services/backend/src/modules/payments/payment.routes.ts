import crypto from 'node:crypto';
import { Router } from 'express';
import Razorpay from 'razorpay';
import { GST_ON_FEE_BPS, PLATFORM_FEE_BPS, SOCKET_EVENTS } from '@chargeshare/shared-config';
import { createPaymentOrderSchema, verifyPaymentSchema } from '@chargeshare/validation';
import { env } from '../../config/env.js';
import { prisma } from '../../lib/prisma.js';
import { emitRealtime } from '../../lib/socket.js';
import { authenticateJwt, type AuthenticatedRequest } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';
import { validateBody } from '../../middleware/validate.js';
import { recordAuditLog } from '../audit/audit.service.js';
import { sendNotification } from '../notifications/notification.service.js';

export const paymentRouter = Router();

const razorpay = !env.paymentSimulationMode
  ? new Razorpay({ key_id: env.razorpayKeyId, key_secret: env.razorpayKeySecret })
  : null;

/**
 * Atomic double-entry ledger settlement when a payment is verified by Razorpay or webhook.
 */
async function settleCapturedPayment(params: {
  paymentId: string;
  razorpayPaymentId: string;
  razorpaySignature?: string;
}) {
  return prisma.$transaction(async (tx) => {
    const payment = await tx.payment.findUnique({
      where: { id: params.paymentId },
      include: {
        booking: { include: { charger: { include: { station: { include: { hostProfile: true } } } } } },
        session: true
      }
    });
    if (!payment) throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Payment record not found');
    if (payment.status === 'CAPTURED') return payment; // Idempotent guard

    const updatedPayment = await tx.payment.update({
      where: { id: payment.id },
      data: {
        razorpayPaymentId: params.razorpayPaymentId,
        razorpaySignature: params.razorpaySignature ?? payment.razorpaySignature,
        status: 'CAPTURED',
        paidAt: new Date()
      }
    });

    const hostUserId = payment.booking.hostId;
    const hostProfileId = payment.booking.charger.station.hostProfileId;

    const platformFeePaise =
      payment.session?.platformFeePaise ??
      Math.round((payment.amountPaise * PLATFORM_FEE_BPS) / (10000 + PLATFORM_FEE_BPS));
    const gstPaise =
      payment.session?.gstPaise ?? Math.round((platformFeePaise * GST_ON_FEE_BPS) / 10000);
    const hostSharePaise = Math.max(0, payment.amountPaise - platformFeePaise - gstPaise);

    await tx.platformFee.create({
      data: {
        paymentId: payment.id,
        feeBps: PLATFORM_FEE_BPS,
        feeAmountPaise: platformFeePaise,
        gstAmountPaise: gstPaise
      }
    });

    const platformAcc = await tx.ledgerAccount.upsert({
      where: { accountCode: 'PLATFORM_REVENUE_INR' },
      update: { balancePaise: { increment: platformFeePaise } },
      create: {
        accountCode: 'PLATFORM_REVENUE_INR',
        accountType: 'PLATFORM_REVENUE',
        balancePaise: platformFeePaise
      }
    });

    const gstAcc = await tx.ledgerAccount.upsert({
      where: { accountCode: 'TAX_GST_PAYABLE_INR' },
      update: { balancePaise: { increment: gstPaise } },
      create: {
        accountCode: 'TAX_GST_PAYABLE_INR',
        accountType: 'TAX_GST_PAYABLE',
        balancePaise: gstPaise
      }
    });

    const hostAcc = await tx.ledgerAccount.upsert({
      where: { accountCode: `HOST_PAYABLE_${hostUserId}` },
      update: { balancePaise: { increment: hostSharePaise } },
      create: {
        accountCode: `HOST_PAYABLE_${hostUserId}`,
        ownerUserId: hostUserId,
        accountType: 'HOST_PAYABLE',
        balancePaise: hostSharePaise
      }
    });

    const clearingAcc = await tx.ledgerAccount.upsert({
      where: { accountCode: 'ESCROW_CLEARING_INR' },
      update: { balancePaise: { increment: payment.amountPaise } },
      create: {
        accountCode: 'ESCROW_CLEARING_INR',
        accountType: 'ESCROW_CLEARING',
        balancePaise: payment.amountPaise
      }
    });

    await tx.transaction.create({
      data: {
        paymentId: payment.id,
        type: 'PAYMENT_CAPTURE',
        reference: `TXN_${payment.razorpayOrderId}`,
        amountPaise: payment.amountPaise,
        description: `Settlement for booking ${payment.booking.bookingCode}`,
        ledgerEntries: {
          create: [
            {
              accountId: clearingAcc.id,
              direction: 'DEBIT',
              amountPaise: payment.amountPaise,
              memo: 'Driver payment captured'
            },
            {
              accountId: hostAcc.id,
              direction: 'CREDIT',
              amountPaise: hostSharePaise,
              memo: 'Host energy earnings'
            },
            {
              accountId: platformAcc.id,
              direction: 'CREDIT',
              amountPaise: platformFeePaise,
              memo: 'ChargeShare platform commission'
            },
            {
              accountId: gstAcc.id,
              direction: 'CREDIT',
              amountPaise: gstPaise,
              memo: 'GST on platform fee'
            }
          ]
        }
      }
    });

    await tx.hostProfile.update({
      where: { id: hostProfileId },
      data: {
        totalEarningsPaise: { increment: hostSharePaise },
        pendingPayoutPaise: { increment: hostSharePaise }
      }
    });

    return updatedPayment;
  });
}

paymentRouter.get('/history', authenticateJwt, async (req: AuthenticatedRequest, res, next) => {
  try {
    const payments = await prisma.payment.findMany({
      where: { driverId: req.user!.id },
      include: {
        booking: { select: { bookingCode: true, charger: { select: { name: true } } } },
        refunds: true
      },
      orderBy: { createdAt: 'desc' },
      take: 40
    });
    res.json({ success: true, data: payments });
  } catch (err) {
    next(err);
  }
});

paymentRouter.post(
  '/orders',
  authenticateJwt,
  validateBody(createPaymentOrderSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const idempotencyKey =
        (req.headers['idempotency-key'] as string | undefined) ?? req.body.idempotencyKey;
      if (idempotencyKey) {
        const existing = await prisma.payment.findUnique({ where: { idempotencyKey } });
        if (existing) {
          res.json({
            success: true,
            data: {
              payment: existing,
              razorpayOrder: {
                id: existing.razorpayOrderId,
                amount: existing.amountPaise,
                currency: 'INR',
                keyId: env.razorpayKeyId,
                isSimulated: existing.isSimulated
              }
            }
          });
          return;
        }
      }

      const booking = await prisma.booking.findUnique({
        where: { id: req.body.bookingId },
        include: { session: true }
      });
      if (!booking) throw new AppError(404, 'BOOKING_NOT_FOUND', 'Booking not found');
      if (booking.driverId !== req.user!.id) {
        throw new AppError(403, 'FORBIDDEN', 'Only the booking driver can initiate payment');
      }

      const amountPaise = booking.session?.totalBillPaise && booking.session.totalBillPaise > 0
        ? booking.session.totalBillPaise
        : booking.estimatedAmountPaise;

      let razorpayOrderId: string;
      const isSimulated = env.paymentSimulationMode;

      if (!isSimulated && razorpay) {
        const order = await razorpay.orders.create({
          amount: amountPaise,
          currency: 'INR',
          receipt: booking.bookingCode,
          notes: { bookingId: booking.id }
        });
        razorpayOrderId = order.id;
      } else {
        razorpayOrderId = `order_sim_${crypto.randomBytes(6).toString('hex')}`;
      }

      const payment = await prisma.payment.create({
        data: {
          bookingId: booking.id,
          sessionId: booking.session?.id ?? req.body.sessionId ?? null,
          driverId: req.user!.id,
          razorpayOrderId,
          idempotencyKey: idempotencyKey ?? null,
          amountPaise,
          currency: 'INR',
          status: 'CREATED',
          isSimulated
        }
      });

      res.status(201).json({
        success: true,
        data: {
          payment,
          razorpayOrder: {
            id: razorpayOrderId,
            amount: amountPaise,
            currency: 'INR',
            keyId: env.razorpayKeyId,
            isSimulated
          }
        }
      });
    } catch (err) {
      next(err);
    }
  }
);

paymentRouter.post(
  '/verify',
  authenticateJwt,
  validateBody(verifyPaymentSchema),
  async (req: AuthenticatedRequest, res, next) => {
    try {
      const { razorpayOrderId, razorpayPaymentId, razorpaySignature } = req.body;
      const payment = await prisma.payment.findUnique({
        where: { razorpayOrderId },
        include: { booking: true }
      });
      if (!payment) throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Order not found');
      if (payment.driverId !== req.user!.id) {
        throw new AppError(403, 'FORBIDDEN', 'Unauthorized payment verification');
      }

      // Compute expected HMAC-SHA256 signature (never trust client-reported success!)
      const expectedSignature = crypto
        .createHmac('sha256', env.razorpayKeySecret)
        .update(`${razorpayOrderId}|${razorpayPaymentId}`)
        .digest('hex');

      const signatureValid =
        razorpaySignature === expectedSignature ||
        (payment.isSimulated && req.body.simulate === true && razorpaySignature.startsWith('sim_sig_'));

      if (!signatureValid) {
        await prisma.payment.update({ where: { id: payment.id }, data: { status: 'FAILED' } });
        throw new AppError(400, 'INVALID_PAYMENT_SIGNATURE', 'Payment signature verification failed');
      }

      const captured = await settleCapturedPayment({
        paymentId: payment.id,
        razorpayPaymentId,
        razorpaySignature
      });

      emitRealtime(`user:${payment.driverId}`, SOCKET_EVENTS.PAYMENT_CONFIRMED, captured);
      emitRealtime(`user:${payment.booking.hostId}`, SOCKET_EVENTS.HOST_EARNINGS_UPDATED, {
        bookingId: payment.bookingId,
        amountPaise: payment.amountPaise
      });

      await sendNotification({
        userId: payment.booking.hostId,
        title: 'Payment Settled — Earnings Updated',
        body: `Received ₹${(payment.amountPaise / 100).toFixed(2)} for booking ${payment.booking.bookingCode}.`,
        category: 'PAYMENT',
        data: { paymentId: captured.id, bookingId: payment.bookingId }
      });

      await recordAuditLog({
        actorId: req.user!.id,
        action: 'PAYMENT_VERIFIED_AND_SETTLED',
        resourceType: 'PAYMENT',
        resourceId: captured.id,
        metadata: { isSimulated: captured.isSimulated, amountPaise: captured.amountPaise }
      });

      res.json({ success: true, data: captured });
    } catch (err) {
      next(err);
    }
  }
);

// Razorpay webhook endpoint (validated using X-Razorpay-Signature)
paymentRouter.post('/webhook', async (req, res, next) => {
  try {
    const signature = req.headers['x-razorpay-signature'] as string | undefined;
    const rawBody = JSON.stringify(req.body);
    const expected = crypto
      .createHmac('sha256', env.razorpayWebhookSecret)
      .update(rawBody)
      .digest('hex');

    if (!signature || signature !== expected) {
      throw new AppError(401, 'INVALID_WEBHOOK_SIGNATURE', 'Webhook signature mismatch');
    }

    const event = req.body?.event as string | undefined;
    if (event === 'payment.captured') {
      const entity = req.body?.payload?.payment?.entity;
      if (entity?.order_id && entity?.id) {
        const payment = await prisma.payment.findUnique({
          where: { razorpayOrderId: entity.order_id }
        });
        if (payment) {
          await settleCapturedPayment({
            paymentId: payment.id,
            razorpayPaymentId: entity.id
          });
        }
      }
    }

    res.json({ success: true, received: true });
  } catch (err) {
    next(err);
  }
});

paymentRouter.post('/:id/refund', authenticateJwt, async (req: AuthenticatedRequest, res, next) => {
  try {
    const paymentId = String(req.params.id);
    const isAdmin = req.user!.roles.includes('ADMIN') || req.user!.roles.includes('SUPPORT_OPERATOR');
    const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
    if (!payment) throw new AppError(404, 'PAYMENT_NOT_FOUND', 'Payment not found');
    if (!isAdmin && payment.driverId !== req.user!.id) {
      throw new AppError(403, 'FORBIDDEN', 'Not authorized to refund this payment');
    }
    if (payment.status !== 'CAPTURED') {
      throw new AppError(409, 'PAYMENT_NOT_CAPTURED', 'Only captured payments can be refunded');
    }

    const refundAmount = Number(req.body?.amountPaise ?? payment.amountPaise);
    const refund = await prisma.$transaction(async (tx) => {
      const created = await tx.refund.create({
        data: {
          paymentId: payment.id,
          razorpayRefundId: `rfnd_sim_${crypto.randomBytes(5).toString('hex')}`,
          amountPaise: Math.min(refundAmount, payment.amountPaise),
          reason: String(req.body?.reason ?? 'Customer requested refund'),
          status: 'PROCESSED',
          isSimulated: payment.isSimulated,
          processedAt: new Date()
        }
      });

      await tx.payment.update({
        where: { id: payment.id },
        data: {
          status: refundAmount < payment.amountPaise ? 'PARTIALLY_REFUNDED' : 'REFUNDED'
        }
      });

      return created;
    });

    res.status(201).json({ success: true, data: refund });
  } catch (err) {
    next(err);
  }
});
