-- Enable PostGIS and pg_trgm extensions for ChargeShare geospatial discovery
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;
CREATE EXTENSION IF NOT EXISTS btree_gist;
