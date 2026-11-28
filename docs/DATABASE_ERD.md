# ChargeShare Database Entity-Relationship Diagram

```mermaid
erDiagram
  users ||--o{ user_roles : has
  users ||--o| driver_profiles : owns
  users ||--o| host_profiles : owns
  driver_profiles ||--o{ vehicles : registers
  organizations ||--o{ organization_members : contains
  organizations ||--o{ stations : operates
  host_profiles ||--o{ stations : manages
  stations ||--o{ chargers : houses
  chargers ||--o{ charger_connectors : exposes
  chargers ||--o| charger_pricing : sets
  chargers ||--o{ charger_availability : schedules
  chargers ||--o{ charger_verifications : audited_by
  chargers ||--o{ bookings : receives
  bookings ||--o| charging_sessions : initiates
  charging_sessions ||--o{ meter_readings : records
  bookings ||--o{ payments : settled_by
  payments ||--o{ refunds : may_trigger
  payments ||--o{ transactions : posts
  transactions ||--o{ ledger_entries : balances
  ledger_accounts ||--o{ ledger_entries : tracks
  host_profiles ||--o{ host_payouts : receives
  chargers ||--o{ pricing_recommendations : receives
  chargers ||--o{ charger_telemetry : emits
  chargers ||--o{ device_events : logs
```

Key PostgreSQL Extensions & Constraints:
- `postgis`: `stations.location` (`geography(Point, 4326)`) indexed via `GIST` and kept synchronized via trigger `trg_sync_station_geography`.
- `btree_gist`: `bookings_no_overlap_active` exclusion constraint preventing overlapping `PENDING`, `CONFIRMED`, `CHECKED_IN`, and `CHARGING` reservations on the same `connector_id`.
- Monetary values stored as `INTEGER` paise; energy readings stored as `INTEGER` watt-hours (`Wh`); timestamps stored as `TIMESTAMPTZ` (UTC).
