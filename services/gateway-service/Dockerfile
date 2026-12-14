FROM node:20-slim AS base
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate
WORKDIR /app

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY shared/package.json ./shared/
COPY services/gateway-service/package.json ./services/gateway-service/

RUN pnpm install --filter @aerolink/shared --filter @aerolink/gateway-service --frozen-lockfile

COPY shared ./shared
COPY services/gateway-service ./services/gateway-service

RUN pnpm --filter @aerolink/shared build && pnpm --filter @aerolink/gateway-service build

ENV NODE_ENV=production
EXPOSE 7000
CMD ["node", "services/gateway-service/dist/index.js"]
