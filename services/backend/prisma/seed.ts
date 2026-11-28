import { PrismaClient } from '@prisma/client';
import bcrypt from 'bcryptjs';

const prisma = new PrismaClient();

async function main() {
  console.log('Seeding ChargeShare database with realistic residential & commercial EV infrastructure...');
  const passwordHash = await bcrypt.hash('ChargeShare@2026', 10);

  // 1. Seed Core Users (Admin, Support, Residential Host, Commercial Org Host, Driver)
  const admin = await prisma.user.upsert({
    where: { email: 'admin@chargeshare.in' },
    update: {},
    create: {
      email: 'admin@chargeshare.in',
      passwordHash,
      fullName: 'Aarav Mehta (Platform Admin)',
      phone: '+919820000001',
      activeMode: 'HOST',
      isVerified: true,
      roles: { create: [{ role: 'ADMIN' }, { role: 'SUPPORT_OPERATOR' }] }
    }
  });

  const support = await prisma.user.upsert({
    where: { email: 'support@chargeshare.in' },
    update: {},
    create: {
      email: 'support@chargeshare.in',
      passwordHash,
      fullName: 'Neha Kapoor (Support Ops)',
      phone: '+919820000002',
      activeMode: 'DRIVER',
      isVerified: true,
      roles: { create: [{ role: 'SUPPORT_OPERATOR' }] }
    }
  });

  const driver = await prisma.user.upsert({
    where: { email: 'driver@chargeshare.in' },
    update: {},
    create: {
      email: 'driver@chargeshare.in',
      passwordHash,
      fullName: 'Rohan Sharma',
      phone: '+919820000010',
      activeMode: 'DRIVER',
      isVerified: true,
      roles: { create: [{ role: 'DRIVER' }, { role: 'HOST' }] },
      driverProfile: {
        create: {
          licenseNumber: 'KA01-2023-0048192',
          preferredConnectors: ['CCS2', 'TYPE_2'],
          vehicles: {
            create: [
              {
                make: 'Tata',
                model: 'Nexon EV Max',
                year: 2024,
                registrationNumber: 'KA01MJ4829',
                connectorType: 'CCS2',
                batteryCapacityKwh: 40.5,
                currentSocPercent: 34,
                maxChargingPowerKw: 50,
                isDefault: true
              },
              {
                make: 'MG',
                model: 'ZS EV',
                year: 2023,
                registrationNumber: 'KA05EV1092',
                connectorType: 'TYPE_2',
                batteryCapacityKwh: 50.3,
                currentSocPercent: 52,
                maxChargingPowerKw: 7.4,
                isDefault: false
              }
            ]
          }
        }
      },
      hostProfile: {
        create: {
          displayName: 'Rohan Home Garage',
          hostType: 'RESIDENTIAL',
          isVerifiedHost: true
        }
      }
    }
  });

  const residentialHost = await prisma.user.upsert({
    where: { email: 'host.home@chargeshare.in' },
    update: {},
    create: {
      email: 'host.home@chargeshare.in',
      passwordHash,
      fullName: 'Priya Nair',
      phone: '+919845011223',
      activeMode: 'HOST',
      isVerified: true,
      roles: { create: [{ role: 'HOST' }, { role: 'DRIVER' }] },
      driverProfile: { create: { preferredConnectors: ['TYPE_2'] } },
      hostProfile: {
        create: {
          displayName: 'Indiranagar Villa EV Point',
          hostType: 'RESIDENTIAL',
          isVerifiedHost: true,
          upiOrBankMasked: 'priya.nair@okicici'
        }
      }
    }
  });

  const commercialHost = await prisma.user.upsert({
    where: { email: 'ops@voltgrid.in' },
    update: {},
    create: {
      email: 'ops@voltgrid.in',
      passwordHash,
      fullName: 'Vikram Rao (VoltGrid CPO)',
      phone: '+919845099887',
      activeMode: 'HOST',
      isVerified: true,
      roles: { create: [{ role: 'HOST' }, { role: 'ORG_ADMIN' }] },
      hostProfile: {
        create: {
          displayName: 'VoltGrid Mobility Hubs',
          hostType: 'COMMERCIAL',
          isVerifiedHost: true,
          upiOrBankMasked: 'HDFC****4419'
        }
      }
    }
  });

  const org = await prisma.organization.upsert({
    where: { id: '11111111-1111-1111-1111-111111111111' },
    update: {},
    create: {
      id: '11111111-1111-1111-1111-111111111111',
      name: 'VoltGrid Energy Pvt Ltd',
      legalName: 'VoltGrid Mobility Infrastructure Private Limited',
      gstNumber: '29AABCV1234M1Z5',
      contactEmail: 'ops@voltgrid.in',
      contactPhone: '+918041239900',
      status: 'APPROVED',
      members: {
        create: [{ userId: commercialHost.id, role: 'ORG_ADMIN' }]
      }
    }
  });

  const resHostProfile = await prisma.hostProfile.findUniqueOrThrow({ where: { userId: residentialHost.id } });
  const comHostProfile = await prisma.hostProfile.findUniqueOrThrow({ where: { userId: commercialHost.id } });

  // 2. Seed Ledger Accounts (Platform & Host)
  await prisma.ledgerAccount.upsert({
    where: { accountCode: 'PLATFORM_REVENUE_INR' },
    update: {},
    create: { accountCode: 'PLATFORM_REVENUE_INR', accountType: 'PLATFORM_REVENUE', balancePaise: 0 }
  });
  await prisma.ledgerAccount.upsert({
    where: { accountCode: 'TAX_GST_PAYABLE_INR' },
    update: {},
    create: { accountCode: 'TAX_GST_PAYABLE_INR', accountType: 'TAX_GST_PAYABLE', balancePaise: 0 }
  });
  await prisma.ledgerAccount.upsert({
    where: { accountCode: `HOST_PAYABLE_${residentialHost.id}` },
    update: {},
    create: {
      accountCode: `HOST_PAYABLE_${residentialHost.id}`,
      ownerUserId: residentialHost.id,
      accountType: 'HOST_PAYABLE',
      balancePaise: 0
    }
  });
  await prisma.ledgerAccount.upsert({
    where: { accountCode: `HOST_PAYABLE_${commercialHost.id}` },
    update: {},
    create: {
      accountCode: `HOST_PAYABLE_${commercialHost.id}`,
      ownerUserId: commercialHost.id,
      accountType: 'HOST_PAYABLE',
      balancePaise: 0
    }
  });

  // 3. Seed Realistic Bengaluru Stations & Chargers (Residential + Commercial)
  const stationsSeed = [
    {
      id: '22222222-2222-2222-2222-222222222201',
      hostProfileId: resHostProfile.id,
      organizationId: null,
      name: 'Indiranagar 12th Main Driveway',
      stationType: 'RESIDENTIAL' as const,
      addressLine1: '412, 12th Main Road, HAL 2nd Stage',
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560038',
      latitude: 12.9718,
      longitude: 77.6412,
      publicLatitude: 12.9731, // fuzzed ~180m for privacy
      publicLongitude: 77.6425,
      accessInstructions: 'Ring bell at green gate; covered driveway bay #1.',
      gateCode: '4490#',
      amenities: ['Covered Parking', 'CCTV', '24x7 Security'],
      charger: {
        id: '33333333-3333-3333-3333-333333333301',
        name: 'Priya Home AC Wallbox 7.4kW',
        currentType: 'AC' as const,
        maxPowerKw: 7.4,
        ocppIdentity: 'CS-BLR-HOME-001',
        verificationStatus: 'APPROVED' as const,
        autoAcceptBookings: true,
        pricePerKwhPaise: 1400, // ₹14.00 / kWh
        minPriceLimitPaise: 1100,
        maxPriceLimitPaise: 2000,
        connectorType: 'TYPE_2' as const
      }
    },
    {
      id: '22222222-2222-2222-2222-222222222202',
      hostProfileId: comHostProfile.id,
      organizationId: org.id,
      name: 'VoltGrid Koramangala Fast Hub',
      stationType: 'COMMERCIAL' as const,
      addressLine1: '80 Feet Road, 4th Block, Koramangala',
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560034',
      latitude: 12.9352,
      longitude: 77.6245,
      publicLatitude: 12.9352,
      publicLongitude: 77.6245,
      accessInstructions: 'Drive into Basement B1 EV Zone.',
      gateCode: null,
      amenities: ['Cafe', 'Restrooms', 'Wi-Fi', '24x7 Attendant'],
      charger: {
        id: '33333333-3333-3333-3333-333333333302',
        name: 'VoltGrid HyperDC 60kW #1',
        currentType: 'DC' as const,
        maxPowerKw: 60,
        ocppIdentity: 'CS-BLR-COM-002',
        verificationStatus: 'APPROVED' as const,
        autoAcceptBookings: true,
        pricePerKwhPaise: 2100, // ₹21.00 / kWh
        minPriceLimitPaise: 1700,
        maxPriceLimitPaise: 2800,
        connectorType: 'CCS2' as const
      }
    },
    {
      id: '22222222-2222-2222-2222-222222222203',
      hostProfileId: comHostProfile.id,
      organizationId: org.id,
      name: 'VoltGrid Whitefield Tech Park Plaza',
      stationType: 'COMMERCIAL' as const,
      addressLine1: 'ITPL Main Road, Whitefield',
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560066',
      latitude: 12.9855,
      longitude: 77.7365,
      publicLatitude: 12.9855,
      publicLongitude: 77.7365,
      accessInstructions: 'Gate 2 Visitor EV Bays 1-4.',
      gateCode: null,
      amenities: ['Food Court', 'Shade', 'Security'],
      charger: {
        id: '33333333-3333-3333-3333-333333333303',
        name: 'VoltGrid UltraDC 120kW',
        currentType: 'DC' as const,
        maxPowerKw: 120,
        ocppIdentity: 'CS-BLR-COM-003',
        verificationStatus: 'APPROVED' as const,
        autoAcceptBookings: true,
        pricePerKwhPaise: 2350, // ₹23.50 / kWh
        minPriceLimitPaise: 1900,
        maxPriceLimitPaise: 3000,
        connectorType: 'CCS2' as const
      }
    },
    {
      id: '22222222-2222-2222-2222-222222222204',
      hostProfileId: resHostProfile.id,
      organizationId: null,
      name: 'Jayanagar 4th Block Apartment Pod',
      stationType: 'RESIDENTIAL' as const,
      addressLine1: '27th Cross, Jayanagar 4th Block',
      city: 'Bengaluru',
      state: 'Karnataka',
      postalCode: '560011',
      latitude: 12.9279,
      longitude: 77.5838,
      publicLatitude: 12.9291,
      publicLongitude: 77.5852,
      accessInstructions: 'Call host 10 mins prior for visitor parking pass.',
      gateCode: '1122',
      amenities: ['CCTV', 'Covered Bay'],
      charger: {
        id: '33333333-3333-3333-3333-333333333304',
        name: 'Jayanagar Pending Verification Wallbox',
        currentType: 'AC' as const,
        maxPowerKw: 11,
        ocppIdentity: 'CS-BLR-HOME-004',
        verificationStatus: 'PENDING' as const,
        autoAcceptBookings: false,
        pricePerKwhPaise: 1350,
        minPriceLimitPaise: 1000,
        maxPriceLimitPaise: 1800,
        connectorType: 'TYPE_2' as const
      }
    }
  ];

  for (const s of stationsSeed) {
    await prisma.station.upsert({
      where: { id: s.id },
      update: {},
      create: {
        id: s.id,
        hostProfileId: s.hostProfileId,
        organizationId: s.organizationId,
        name: s.name,
        stationType: s.stationType,
        addressLine1: s.addressLine1,
        city: s.city,
        state: s.state,
        postalCode: s.postalCode,
        latitude: s.latitude,
        longitude: s.longitude,
        publicLatitude: s.publicLatitude,
        publicLongitude: s.publicLongitude,
        accessInstructions: s.accessInstructions,
        gateCode: s.gateCode,
        amenities: s.amenities,
        chargers: {
          create: {
            id: s.charger.id,
            name: s.charger.name,
            description: `${s.stationType} ${s.charger.currentType} charger (${s.charger.maxPowerKw} kW)`,
            currentType: s.charger.currentType,
            maxPowerKw: s.charger.maxPowerKw,
            operationalStatus: 'AVAILABLE',
            verificationStatus: s.charger.verificationStatus,
            autoAcceptBookings: s.charger.autoAcceptBookings,
            isSimulatedHardware: true,
            ocppIdentity: s.charger.ocppIdentity,
            ratingAvg: 4.8,
            reviewCount: 12,
            connectors: {
              create: [
                {
                  connectorNumber: 1,
                  connectorType: s.charger.connectorType,
                  currentType: s.charger.currentType,
                  maxPowerKw: s.charger.maxPowerKw,
                  status: 'AVAILABLE'
                }
              ]
            },
            pricing: {
              create: {
                pricePerKwhPaise: s.charger.pricePerKwhPaise,
                idleFeePerMinPaise: 200,
                minimumChargePaise: 5000,
                minPriceLimitPaise: s.charger.minPriceLimitPaise,
                maxPriceLimitPaise: s.charger.maxPriceLimitPaise,
                isDynamicPricingEnabled: true
              }
            },
            availabilityWindows: {
              create: [0, 1, 2, 3, 4, 5, 6].map((day) => ({
                dayOfWeek: day,
                startMinute: 0,
                endMinute: 1440,
                isAvailable: true
              }))
            }
          }
        }
      }
    });
  }

  // 4. Seed ModelVersion metadata
  await prisma.modelVersion.upsert({
    where: { modelName_version: { modelName: 'demand_xgboost', version: '1.0.0' } },
    update: {},
    create: {
      modelName: 'demand_xgboost',
      version: '1.0.0',
      algorithm: 'XGBRegressor + Seasonal Baseline',
      metrics: { mae: 1.42, rmse: 2.08, note: 'Evaluated on synthetic Bengaluru EV demand split' },
      isSynthetic: true,
      isActive: true
    }
  });

  // 5. Audit log entry
  await prisma.auditLog.create({
    data: {
      actorId: admin.id,
      action: 'SYSTEM_SEED_COMPLETED',
      resourceType: 'SYSTEM',
      metadata: {
        seededUsers: [admin.email, support.email, driver.email, residentialHost.email, commercialHost.email],
        stationsCount: stationsSeed.length
      }
    }
  });

  console.log('Seed completed successfully.');
}

main()
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
