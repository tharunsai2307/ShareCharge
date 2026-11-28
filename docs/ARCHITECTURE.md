# ChargeShare System Architecture

## High-Level Topology

```mermaid
flowchart LR
  Mobile["Mobile App (Expo / React Native)"] -->|HTTPS REST + Socket.IO| Backend["Backend API (Node.js / Express / TS)"]
  Admin["Admin Dashboard (React / Vite)"] -->|HTTPS REST + Socket.IO| Backend
  Backend -->|Prisma ORM + PostGIS| Postgres["PostgreSQL 16 + PostGIS"]
  Backend -->|Slot Holds + BullMQ| Redis["Redis 7"]
  Backend -->|REST Scoring/Forecasts| AI["AI Engine (Python FastAPI + XGBoost)"]
  Sim["OCPP 1.6J Charger Simulator"] -->|MQTT / WS OCPP| Gateway["IoT Gateway (Node.js)"]
  Gateway -->|Authenticated Bridge| Backend
```

## Core Boundaries

1. **API & Domain Layer (`services/backend`)**: Owns authentication, RBAC, PostGIS spatial discovery, Redis+PostgreSQL conflict-free reservations, session metering, Razorpay verification, and double-entry financial ledger postings.
2. **Intelligence Layer (`services/ai-engine`)**: Stateless FastAPI service housing the normalized multi-criteria charger recommender, XGBoost demand forecasting model, and bounded dynamic pricing recommender.
3. **Protocol Layer (`services/iot-gateway`)**: Isolates OCPP 1.6J frame parsing and MQTT/WebSocket transport from marketplace business rules.
4. **Shared Contracts (`packages/*`)**: Single source of truth for TypeScript DTOs, Zod validation schemas, platform constants, and typed HTTP client calls.

## Security & Privacy Design

- **Location Privacy**: Residential station coordinates are deterministically fuzzed (~160–250m) in `publicLatitude` / `publicLongitude`. Exact street address, coordinates, and `gateCode` are unlocked only inside authorized booking responses once a booking reaches `CONFIRMED` or later.
- **Financial Integrity**: All currency uses integer INR paise. Razorpay order verification checks HMAC-SHA256 signatures server-side before updating double-entry `ledger_accounts` and `ledger_entries`.
- **Double-Booking Prevention**: Redis `SET NX EX` temporary slot locks guard against race conditions, backed by a PostgreSQL `EXCLUDE USING gist` constraint on active booking time ranges per connector.
