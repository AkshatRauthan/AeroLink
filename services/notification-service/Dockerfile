FROM node:20-slim AS base
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate
WORKDIR /app

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY shared/package.json ./shared/
COPY services/notification-service/package.json ./services/notification-service/

RUN pnpm install --filter @aerolink/shared --filter @aerolink/notification-service --frozen-lockfile

COPY shared ./shared
COPY services/notification-service ./services/notification-service

RUN pnpm --filter @aerolink/shared build && pnpm --filter @aerolink/notification-service build

ENV NODE_ENV=production
EXPOSE 7005
CMD ["node", "services/notification-service/dist/index.js"]
