FROM node:20-slim AS base
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate
WORKDIR /app

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY shared/package.json ./shared/
COPY services/booking-service/package.json ./services/booking-service/

RUN pnpm install --filter @aerolink/shared --filter @aerolink/booking-service --frozen-lockfile

COPY shared ./shared
COPY services/booking-service ./services/booking-service

RUN pnpm --filter @aerolink/shared build && pnpm --filter @aerolink/booking-service build

ENV NODE_ENV=production
EXPOSE 7003
CMD ["node", "services/booking-service/dist/index.js"]
