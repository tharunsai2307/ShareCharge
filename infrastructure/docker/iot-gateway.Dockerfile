FROM node:22-alpine
WORKDIR /app

COPY package.json tsconfig.base.json ./
COPY packages ./packages
COPY services/iot-gateway ./services/iot-gateway

RUN npm install --workspaces --include-workspace-root
RUN npm run build:packages && npm run build --workspace=@chargeshare/iot-gateway

EXPOSE 8085
CMD ["node", "services/iot-gateway/dist/index.js"]
