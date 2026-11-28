import { Router, type Request } from 'express';
import { Prisma } from '@prisma/client';
import { discoveryQuerySchema } from '@chargeshare/validation';
import { withCache } from '../../lib/cache.js';
import { prisma } from '../../lib/prisma.js';
import { validateQuery } from '../../middleware/validate.js';
import { haversineMeters } from '../../utils/geo.js';

export const discoveryRouter = Router();

interface SpatialRow {
  charger_id: string;
  distance_meters: number;
}

discoveryRouter.get(
  '/chargers',
  validateQuery(discoveryQuerySchema),
  async (req, res, next) => {
    try {
      const q = (req as Request & {
        validatedQuery: {
          lat: number;
          lng: number;
          radiusKm: number;
          destLat?: number;
          destLng?: number;
          stationType?: 'RESIDENTIAL' | 'COMMERCIAL';
          connectorType?: string;
          currentType?: 'AC' | 'DC';
          minPowerKw?: number;
          maxPricePaise?: number;
          availableOnly?: boolean;
        };
      }).validatedQuery;

      const radiusMeters = q.radiusKm * 1000;
      const cacheKey = `discovery:${q.lat.toFixed(3)}:${q.lng.toFixed(3)}:${q.radiusKm}:${q.stationType ?? ''}:${q.connectorType ?? ''}:${q.currentType ?? ''}:${q.minPowerKw ?? ''}:${q.maxPricePaise ?? ''}:${q.availableOnly ?? ''}:${q.destLat?.toFixed(3) ?? ''}:${q.destLng?.toFixed(3) ?? ''}`;

      const { value: items, hit } = await withCache(cacheKey, 20, async () => {
        // Execute spatial PostGIS query using ST_DWithin & ST_Distance on stations.location GIST index
        const spatialRows = await prisma.$queryRaw<SpatialRow[]>(Prisma.sql`
          SELECT
            c.id AS charger_id,
            ROUND(
              ST_Distance(
                COALESCE(s.location, ST_SetSRID(ST_MakePoint(s.longitude, s.latitude), 4326)::geography),
                ST_SetSRID(ST_MakePoint(${q.lng}, ${q.lat}), 4326)::geography
              )
            )::int AS distance_meters
          FROM chargers c
          INNER JOIN stations s ON s.id = c.station_id
          WHERE s.is_active = true
            AND c.verification_status = 'APPROVED'
            AND ST_DWithin(
              COALESCE(s.location, ST_SetSRID(ST_MakePoint(s.longitude, s.latitude), 4326)::geography),
              ST_SetSRID(ST_MakePoint(${q.lng}, ${q.lat}), 4326)::geography,
              ${radiusMeters}
            )
          ORDER BY distance_meters ASC
          LIMIT 100
        `);

        if (spatialRows.length === 0) {
          return [];
        }

        const distanceByChargerId = new Map(
          spatialRows.map((row) => [row.charger_id, row.distance_meters])
        );

        const chargers = await prisma.charger.findMany({
          where: {
            id: { in: spatialRows.map((r) => r.charger_id) },
            ...(q.currentType ? { currentType: q.currentType } : {}),
            ...(q.minPowerKw ? { maxPowerKw: { gte: q.minPowerKw } } : {}),
            ...(q.availableOnly ? { operationalStatus: 'AVAILABLE' } : {}),
            ...(q.stationType ? { station: { stationType: q.stationType } } : {}),
            ...(q.connectorType
              ? { connectors: { some: { connectorType: q.connectorType as never } } }
              : {}),
            ...(q.maxPricePaise
              ? { pricing: { pricePerKwhPaise: { lte: q.maxPricePaise } } }
              : {})
          },
          include: {
            station: {
              include: {
                hostProfile: {
                  select: { id: true, displayName: true, isVerifiedHost: true }
                }
              }
            },
            connectors: true,
            pricing: true
          }
        });

        return chargers
          .map((c) => {
            const distanceMeters = distanceByChargerId.get(c.id) ?? 0;
            let routeDetourMeters = 0;
            if (q.destLat !== undefined && q.destLng !== undefined) {
              const direct = haversineMeters(q.lat, q.lng, q.destLat, q.destLng);
              const viaCharger =
                distanceMeters +
                haversineMeters(c.station.publicLatitude, c.station.publicLongitude, q.destLat, q.destLng);
              routeDetourMeters = Math.max(0, viaCharger - direct);
            }

            return {
              id: c.id,
              stationId: c.stationId,
              stationName: c.station.name,
              stationType: c.station.stationType,
              name: c.name,
              description: c.description,
              city: c.station.city,
              state: c.station.state,
              // Privacy rule: Residential coordinates are fuzzed (~250m) in public discovery
              latitude: c.station.publicLatitude,
              longitude: c.station.publicLongitude,
              isExactLocation: c.station.stationType === 'COMMERCIAL',
              distanceMeters,
              routeDetourMeters,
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
              pricing: c.pricing,
              hostSummary: {
                hostProfileId: c.station.hostProfile.id,
                displayName: c.station.hostProfile.displayName,
                isVerifiedHost: c.station.hostProfile.isVerifiedHost
              }
            };
          })
          .sort((a, b) =>
            q.destLat !== undefined
              ? a.routeDetourMeters - b.routeDetourMeters
              : a.distanceMeters - b.distanceMeters
          );
      });

      res.setHeader('X-Cache', hit ? 'HIT' : 'MISS');
      res.json({ success: true, data: items });
    } catch (err) {
      next(err);
    }
  }
);
