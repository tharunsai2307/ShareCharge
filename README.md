# ChargeShare – AI-Powered Peer-to-Peer EV Charging & Energy Marketplace

ChargeShare connects EV drivers with residential charger hosts and commercial charging operators (CPOs) through a unified mobile app, real-time backend, PostgreSQL + PostGIS spatial engine, Python FastAPI AI service, OCPP 1.6J IoT gateway, and React Admin Control Tower.

## Monorepo Structure

```
ChargeShare/
├── apps/
│   ├── mobile/          # React Native + Expo Router (Driver & Host modes)
│   └── admin/           # React + Vite + Tailwind + Recharts Admin Control Tower
├── services/
│   ├── backend/         # Node.js + Express + TypeScript + Prisma + Socket.IO
│   ├── ai-engine/       # Python + FastAPI + XGBoost + Scikit-learn
│   └── iot-gateway/     # MQTT + OCPP 1.6J adapter + EV Charger Simulator
├── packages/
│   ├── shared-types/    # Shared TypeScript interfaces & OCPP types
│   ├── shared-config/   # Constants, RBAC permissions, billing rates
│   ├── validation/      # Shared Zod schemas
│   └── api-client/      # Typed REST API client
├── infrastructure/      # Dockerfiles, PostGIS init SQL, Redis & Mosquitto configs
├── docs/                # Architecture, API Reference, Database ERD
└── docker-compose.yml
```

## Quick Start (Docker Compose)

1. Copy environment variables:
   ```bash
   cp .env.example .env
   ```
2. Launch all infrastructure and services:
   ```bash
   docker compose up --build
   ```
3. Apply Prisma schema, PostGIS migration constraints, and seed realistic Bengaluru stations:
   ```bash
   npm run prisma:migrate --workspace=@chargeshare/backend
   npm run prisma:seed --workspace=@chargeshare/backend
   ```

## Local Development (Without Docker)

1. Install Node.js workspace dependencies:
   ```bash
   npm install
   npm run build:packages
   npm run prisma:generate
   ```
2. Start PostgreSQL (with PostGIS), Redis, and Mosquitto locally, then run:
   ```bash
   npm run dev:backend   # http://localhost:4000
   npm run dev:admin     # http://localhost:5173
   npm run dev:iot       # http://localhost:8085
   npm run dev:mobile    # Expo Dev Server
   ```
3. Start the Python AI Engine:
   ```bash
   cd services/ai-engine
   pip install -r requirements.txt
   uvicorn app.main:app --reload --port 8000
   ```
4. Start the OCPP 1.6J Charger Simulator:
   ```bash
   npm run sim --workspace=@chargeshare/iot-gateway
   ```

## Android Mobile App (APK & Production AAB)
The mobile app (`apps/mobile`) targets Android as the primary native platform with Google Maps (`react-native-maps`), Camera QR check-in (`expo-camera`), Foreground/Background Location (`expo-location` + `expo-task-manager`), Android Notification Channels (`expo-notifications`), and Bluetooth Low Energy (`react-native-ble-plx`).

- **Run on connected Android device / emulator**:
  ```bash
  npx expo prebuild --platform android
  npm run android --workspace=@chargeshare/mobile
  ```
- **Build Installable Android APK (Preview)**:
  ```bash
  npm run build:apk --workspace=@chargeshare/mobile
  ```
- **Build Production Play Store AAB**:
  ```bash
  npm run build:aab --workspace=@chargeshare/mobile
  ```

## Seeded Demo Accounts
- **Admin**: `admin@chargeshare.in` / `ChargeShare@2026`
- **Support Operator**: `support@chargeshare.in` / `ChargeShare@2026`
- **EV Driver**: `driver@chargeshare.in` / `ChargeShare@2026`
- **Residential Host**: `host.home@chargeshare.in` / `ChargeShare@2026`
- **Commercial Operator**: `ops@voltgrid.in` / `ChargeShare@2026`

## Documentation
- [System Architecture](docs/ARCHITECTURE.md)
- [API Reference](docs/API_REFERENCE.md)
- [Database ER Diagram](docs/DATABASE_ERD.md)
