FROM node:22-alpine AS base
WORKDIR /app
RUN apk add --no-cache openssl

COPY package.json tsconfig.base.json ./
COPY packages ./packages
COPY services/backend ./services/backend

RUN npm install --workspaces --include-workspace-root
RUN npm run build:packages && npm run prisma:generate --workspace=@chargeshare/backend && npm run build --workspace=@chargeshare/backend

EXPOSE 4000
CMD ["node", "services/backend/dist/server.js"]
