FROM node:20-slim AS base
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate
WORKDIR /app

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY shared/package.json ./shared/
COPY services/payment-service/package.json ./services/payment-service/

RUN pnpm install --filter @aerolink/shared --filter @aerolink/payment-service --frozen-lockfile

COPY shared ./shared
COPY services/payment-service ./services/payment-service

RUN pnpm --filter @aerolink/shared build && pnpm --filter @aerolink/payment-service build

ENV NODE_ENV=production
EXPOSE 7004
CMD ["node", "services/payment-service/dist/index.js"]
