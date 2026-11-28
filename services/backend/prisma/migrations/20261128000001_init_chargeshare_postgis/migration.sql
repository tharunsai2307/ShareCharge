-- ChargeShare Initial PostgreSQL + PostGIS Migration
-- Includes spatial GIST indexing, booking conflict exclusion constraint,
-- and database-level integrity constraints.

CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS btree_gist;

-- Trigger helper to automatically keep stations.location in sync with latitude/longitude
CREATE OR REPLACE FUNCTION sync_station_geography()
RETURNS TRIGGER AS $$
BEGIN
  NEW.location := ST_SetSRID(ST_MakePoint(NEW.longitude, NEW.latitude), 4326)::geography;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;

-- Note: Prisma creates tables from schema.prisma; this SQL adds PostGIS spatial indexes,
-- triggers, and exclusion constraints that Prisma schema syntax cannot express natively.

DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'stations') THEN
    CREATE INDEX IF NOT EXISTS stations_location_gist_idx ON stations USING GIST (location);

    DROP TRIGGER IF EXISTS trg_sync_station_geography ON stations;
    CREATE TRIGGER trg_sync_station_geography
      BEFORE INSERT OR UPDATE OF latitude, longitude ON stations
      FOR EACH ROW
      EXECUTE FUNCTION sync_station_geography();

    UPDATE stations
    SET location = ST_SetSRID(ST_MakePoint(longitude, latitude), 4326)::geography
    WHERE location IS NULL;
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'bookings') THEN
    -- Prevent double booking for active reservation states at the database level
    ALTER TABLE bookings DROP CONSTRAINT IF EXISTS bookings_no_overlap_active;
    ALTER TABLE bookings
      ADD CONSTRAINT bookings_no_overlap_active
      EXCLUDE USING gist (
        connector_id WITH =,
        tstzrange(start_time, end_time, '[)') WITH &&
      )
      WHERE (status IN ('PENDING', 'CONFIRMED', 'CHECKED_IN', 'CHARGING'));

    ALTER TABLE bookings DROP CONSTRAINT IF EXISTS bookings_valid_time_range;
    ALTER TABLE bookings
      ADD CONSTRAINT bookings_valid_time_range
      CHECK (end_time > start_time);
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'charger_pricing') THEN
    ALTER TABLE charger_pricing DROP CONSTRAINT IF EXISTS charger_pricing_valid_limits;
    ALTER TABLE charger_pricing
      ADD CONSTRAINT charger_pricing_valid_limits
      CHECK (
        price_per_kwh_paise > 0
        AND min_price_limit_paise > 0
        AND max_price_limit_paise >= min_price_limit_paise
      );
  END IF;

  IF EXISTS (SELECT 1 FROM information_schema.tables WHERE table_name = 'reviews') THEN
    ALTER TABLE reviews DROP CONSTRAINT IF EXISTS reviews_rating_range;
    ALTER TABLE reviews
      ADD CONSTRAINT reviews_rating_range CHECK (rating >= 1 AND rating <= 5);
  END IF;
END $$;
