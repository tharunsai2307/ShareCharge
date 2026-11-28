# ChargeShare REST API Reference (`/api/v1`)

All endpoints return `{ "success": true, "data": ... }` on success or `{ "success": false, "error": { "code", "message", "details" } }` on error.

## Authentication & Modes
- `POST /api/v1/auth/register` — Register driver/host account
- `POST /api/v1/auth/login` — Email & password login (returns JWT)
- `POST /api/v1/auth/google` — Google / Supabase OAuth token exchange
- `GET /api/v1/auth/me` — Current user profile + roles
- `PATCH /api/v1/auth/mode` — Switch active app mode (`DRIVER` | `HOST`)

## Discovery & Marketplace
- `GET /api/v1/discovery/chargers` — PostGIS spatial discovery (`lat`, `lng`, `radiusKm`, `destLat`, `destLng`, `stationType`, `connectorType`, `minPowerKw`, `maxPricePaise`, `availableOnly`)
- `GET /api/v1/chargers/:id` — Public charger details (masks residential address)
- `POST /api/v1/stations` — Host registers residential or commercial station
- `POST /api/v1/chargers` — Host registers charger, connectors, and pricing
- `PUT /api/v1/chargers/:id/availability` — Update weekly availability windows
- `PATCH /api/v1/chargers/:id/pricing` — Update base tariff

## Bookings, Charging & Payments
- `POST /api/v1/bookings` — Create reservation (Redis hold + PostgreSQL GIST conflict check, supports `Idempotency-Key`)
- `POST /api/v1/bookings/:id/respond` — Host `ACCEPT` / `REJECT`
- `POST /api/v1/bookings/:id/check-in` — Driver QR token check-in
- `POST /api/v1/bookings/:id/cancel` — Cancel reservation
- `POST /api/v1/sessions/start` — Start `SIMULATION` or `HARDWARE` charging session
- `POST /api/v1/sessions/:id/tick` — Record simulated meter reading pulse
- `POST /api/v1/sessions/:id/stop` — Complete session & calculate final invoice
- `POST /api/v1/payments/orders` — Create Razorpay sandbox order
- `POST /api/v1/payments/verify` — Server-side HMAC-SHA256 verification & double-entry ledger settlement
- `POST /api/v1/payments/webhook` — Razorpay webhook handler (`X-Razorpay-Signature`)

## AI Intelligence & IoT Bridge
- `POST /api/v1/ai/recommendations` — Multi-criteria EV charger recommendations
- `GET /api/v1/ai/demand-forecast` — XGBoost hourly/zone demand forecast
- `GET /api/v1/ai/pricing-suggestion/:chargerId` — Explainable dynamic tariff recommendation
- `POST /api/v1/ai/pricing-suggestion/:recommendationId/approve` — Host approves suggested tariff
- `POST /api/v1/iot/ocpp-event` — Internal authenticated bridge from `iot-gateway`

## Admin Control Tower (`/api/v1/admin/*`, requires `ADMIN` or `SUPPORT_OPERATOR`)
- `GET /overview`, `/users`, `/organizations`, `/stations`, `/chargers`, `/bookings`, `/sessions`, `/payments`, `/payouts`, `/ai-analytics`, `/disputes`, `/support-tickets`, `/audit-logs`, `/iot-devices`, `/system-health`
- `POST /chargers/:id/verify` — Approve/Reject/Suspend charger (`ADMIN` only)
- `POST /payouts/:id/settle` — Mark simulated host payout settled (`ADMIN` only)
