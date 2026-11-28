FROM node:22-alpine AS builder
WORKDIR /app

COPY package.json tsconfig.base.json ./
COPY packages ./packages
COPY apps/admin ./apps/admin

RUN npm install --workspaces --include-workspace-root
RUN npm run build:packages && npm run build --workspace=@chargeshare/admin

FROM nginx:1.27-alpine
COPY --from=builder /app/apps/admin/dist /usr/share/nginx/html
COPY infrastructure/docker/admin-nginx.conf /etc/nginx/conf.d/default.conf
EXPOSE 80
CMD ["nginx", "-g", "daemon off;"]
