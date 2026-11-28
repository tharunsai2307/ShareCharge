import { Router } from 'express';
import type {
  DynamicPricingSuggestion,
  RecommendationResultItem
} from '@chargeshare/shared-types';
import { env } from '../../config/env.js';
import { prisma } from '../../lib/prisma.js';
import { authenticateJwt, type AuthenticatedRequest } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';
import { haversineMeters } from '../../utils/geo.js';

export const aiRouter = Router();
aiRouter.use(authenticateJwt);

async function postToAiEngine<T>(path: string, body: unknown): Promise<T | null> {
  try {
    const res = await fetch(`${env.aiEngineUrl}${path}`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-AI-Internal-Key': env.aiInternalApiKey
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(4000)
    });
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

aiRouter.post('/recommendations', async (req: AuthenticatedRequest, res, next) => {
  try {
    const lat = Number(req.body?.lat ?? 12.9716);
    const lng = Number(req.body?.lng ?? 77.5946);
    const destLat = req.body?.destLat !== undefined ? Number(req.body.destLat) : undefined;
    const destLng = req.body?.destLng !== undefined ? Number(req.body.destLng) : undefined;
    const connectorType = req.body?.connectorType as string | undefined;
    const batteryCapacityKwh = Number(req.body?.batteryCapacityKwh ?? 40);
    const currentSocPercent = Number(req.body?.currentSocPercent ?? 30);
    const targetSocPercent = Number(req.body?.targetSocPercent ?? 80);

    const chargers = await prisma.charger.findMany({
      where: {
        verificationStatus: 'APPROVED',
        station: { isActive: true },
        ...(connectorType ? { connectors: { some: { connectorType: connectorType as never } } } : {})
      },
      include: {
        station: { include: { hostProfile: true } },
        connectors: true,
        pricing: true
      },
      take: 40
    });

    const candidates = chargers.map((c) => ({
      chargerId: c.id,
      latitude: c.station.publicLatitude,
      longitude: c.station.publicLongitude,
      distanceMeters: haversineMeters(lat, lng, c.station.publicLatitude, c.station.publicLongitude),
      maxPowerKw: c.maxPowerKw,
      pricePerKwhPaise: c.pricing?.pricePerKwhPaise ?? 1500,
      isAvailable: c.operationalStatus === 'AVAILABLE',
      connectorTypes: c.connectors.map((cn) => cn.connectorType),
      ratingAvg: c.ratingAvg,
      stationType: c.station.stationType
    }));

    const aiResponse = await postToAiEngine<{ recommendations: RecommendationResultItem[] }>(
      '/api/ai/recommend',
      {
        driverLat: lat,
        driverLng: lng,
        destinationLat: destLat,
        destinationLng: destLng,
        connectorType,
        batteryCapacityKwh,
        currentSocPercent,
        targetSocPercent,
        preferences: req.body?.preferences,
        candidates
      }
    );

    const recommendations: RecommendationResultItem[] =
      aiResponse?.recommendations ??
      candidates
        .filter((c) => c.isAvailable)
        .map((c, idx) => {
          const energyNeededKwh = Math.max(
            5,
            ((targetSocPercent - currentSocPercent) / 100) * batteryCapacityKwh
          );
          const distanceScore = Math.max(0, 1 - c.distanceMeters / 20000);
          const priceScore = Math.max(0, 1 - c.pricePerKwhPaise / 3500);
          const speedScore = Math.min(1, c.maxPowerKw / 60);
          const score = Number((distanceScore * 0.4 + priceScore * 0.3 + speedScore * 0.3).toFixed(3));
          return {
            chargerId: c.chargerId,
            rank: idx + 1,
            score,
            estimatedEnergyKwh: Number(energyNeededKwh.toFixed(2)),
            estimatedCostPaise: Math.round(energyNeededKwh * c.pricePerKwhPaise),
            estimatedDurationMinutes: Math.round((energyNeededKwh / Math.max(3.3, c.maxPowerKw)) * 60),
            detourKm: 0,
            explanation: [
              `Distance: ${(c.distanceMeters / 1000).toFixed(1)} km away`,
              `Tariff: ₹${(c.pricePerKwhPaise / 100).toFixed(2)}/kWh`,
              `Power: ${c.maxPowerKw} kW`
            ],
            breakdown: {
              distanceScore: Number(distanceScore.toFixed(2)),
              priceScore: Number(priceScore.toFixed(2)),
              speedScore: Number(speedScore.toFixed(2)),
              availabilityScore: 1,
              routeScore: 1
            }
          };
        })
        .sort((a, b) => b.score - a.score)
        .map((item, index) => ({ ...item, rank: index + 1 }));

    // Persist recommendation logs asynchronously
    if (recommendations.length > 0) {
      await prisma.recommendationLog.createMany({
        data: recommendations.slice(0, 5).map((r) => ({
          userId: req.user!.id,
          chargerId: r.chargerId,
          rank: r.rank,
          score: r.score,
          explanation: r.explanation,
          queryContext: { lat, lng, connectorType, batteryCapacityKwh }
        }))
      });
    }

    res.json({
      success: true,
      data: {
        recommendations,
        chargers: chargers.map((c) => ({
          id: c.id,
          stationId: c.stationId,
          stationName: c.station.name,
          stationType: c.station.stationType,
          name: c.name,
          city: c.station.city,
          state: c.station.state,
          latitude: c.station.publicLatitude,
          longitude: c.station.publicLongitude,
          isExactLocation: c.station.stationType === 'COMMERCIAL',
          distanceMeters: haversineMeters(lat, lng, c.station.publicLatitude, c.station.publicLongitude),
          maxPowerKw: c.maxPowerKw,
          currentType: c.currentType,
          operationalStatus: c.operationalStatus,
          verificationStatus: c.verificationStatus,
          autoAcceptBookings: c.autoAcceptBookings,
          isSimulatedHardware: c.isSimulatedHardware,
          ratingAvg: c.ratingAvg,
          reviewCount: c.reviewCount,
          amenities: c.station.amenities,
          images: c.images,
          connectors: c.connectors,
          pricing: c.pricing
        }))
      }
    });
  } catch (err) {
    next(err);
  }
});

aiRouter.get('/demand-forecast', async (req, res, next) => {
  try {
    const city = String(req.query.city ?? 'Bengaluru');
    const horizonHours = Number(req.query.horizonHours ?? 24);
    const aiData = await postToAiEngine<{
      points: unknown[];
      metrics: Record<string, unknown>;
    }>('/api/ai/demand/forecast', { city, horizonHours });

    if (aiData) {
      res.json({ success: true, data: aiData });
      return;
    }

    // Read persisted forecasts if AI engine offline
    const stored = await prisma.demandForecast.findMany({
      where: { city },
      orderBy: { forecastTimestamp: 'asc' },
      take: 48
    });
    res.json({
      success: true,
      data: {
        points: stored,
        metrics: { source: 'database_cache', isSyntheticBaseline: true }
      }
    });
  } catch (err) {
    next(err);
  }
});

aiRouter.get('/pricing-suggestion/:chargerId', async (req: AuthenticatedRequest, res, next) => {
  try {
    const charger = await prisma.charger.findUnique({
      where: { id: String(req.params.chargerId) },
      include: { pricing: true, station: true, bookings: { take: 25, orderBy: { createdAt: 'desc' } } }
    });
    if (!charger || !charger.pricing) {
      throw new AppError(404, 'CHARGER_NOT_FOUND', 'Charger pricing not found');
    }

    const activeCount = charger.bookings.filter((b) =>
      ['CONFIRMED', 'CHECKED_IN', 'CHARGING', 'COMPLETED'].includes(b.status)
    ).length;
    const utilizationRatio = Math.min(1, Number((activeCount / 15).toFixed(2)));

    const aiSuggestion = await postToAiEngine<DynamicPricingSuggestion>('/api/ai/pricing/suggest', {
      chargerId: charger.id,
      city: charger.station.city,
      currentPricePaise: charger.pricing.pricePerKwhPaise,
      minPriceLimitPaise: charger.pricing.minPriceLimitPaise,
      maxPriceLimitPaise: charger.pricing.maxPriceLimitPaise,
      utilizationRatio,
      hourOfDay: new Date().getHours()
    });

    const suggestion: DynamicPricingSuggestion = aiSuggestion ?? {
      chargerId: charger.id,
      currentPricePaise: charger.pricing.pricePerKwhPaise,
      suggestedPricePaise: Math.min(
        charger.pricing.maxPriceLimitPaise,
        Math.max(
          charger.pricing.minPriceLimitPaise,
          Math.round(charger.pricing.pricePerKwhPaise * (utilizationRatio > 0.6 ? 1.12 : 0.96))
        )
      ),
      minPriceLimitPaise: charger.pricing.minPriceLimitPaise,
      maxPriceLimitPaise: charger.pricing.maxPriceLimitPaise,
      deltaPercent: utilizationRatio > 0.6 ? 12 : -4,
      demandLevel: utilizationRatio > 0.7 ? 'HIGH' : utilizationRatio > 0.35 ? 'MODERATE' : 'LOW',
      utilizationRatio,
      reasons: [
        `Observed utilization ratio ${(utilizationRatio * 100).toFixed(0)}%`,
        'Bounded strictly within host-defined min/max price limits',
        'Confirmed bookings retain their originally agreed price'
      ],
      requiresHostApproval: true
    };

    const persisted = await prisma.pricingRecommendation.create({
      data: {
        chargerId: charger.id,
        currentPricePaise: suggestion.currentPricePaise,
        suggestedPricePaise: suggestion.suggestedPricePaise,
        demandLevel: suggestion.demandLevel,
        utilizationRatio: suggestion.utilizationRatio,
        reasons: suggestion.reasons
      }
    });

    res.json({ success: true, data: { ...suggestion, recommendationId: persisted.id } });
  } catch (err) {
    next(err);
  }
});

aiRouter.post('/pricing-suggestion/:recommendationId/approve', async (req: AuthenticatedRequest, res, next) => {
  try {
    const rec = await prisma.pricingRecommendation.findUnique({
      where: { id: String(req.params.recommendationId) },
      include: { charger: { include: { station: { include: { hostProfile: true } } } } }
    });
    if (!rec) throw new AppError(404, 'RECOMMENDATION_NOT_FOUND', 'Pricing recommendation not found');
    if (rec.charger.station.hostProfile.userId !== req.user!.id) {
      throw new AppError(403, 'FORBIDDEN', 'Only the charger host can approve pricing changes');
    }

    const approve = Boolean(req.body?.approve ?? true);
    const result = await prisma.$transaction(async (tx) => {
      const updatedRec = await tx.pricingRecommendation.update({
        where: { id: rec.id },
        data: { hostApproved: approve, respondedAt: new Date() }
      });
      if (approve) {
        // Applies only to FUTURE bookings; confirmed bookings preserve agreedPricePerKwhPaise
        await tx.chargerPricing.update({
          where: { chargerId: rec.chargerId },
          data: { pricePerKwhPaise: rec.suggestedPricePaise }
        });
      }
      return updatedRec;
    });

    res.json({ success: true, data: result });
  } catch (err) {
    next(err);
  }
});
