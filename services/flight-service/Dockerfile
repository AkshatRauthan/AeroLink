FROM node:20-slim AS base
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate
WORKDIR /app

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY shared/package.json ./shared/
COPY services/flight-service/package.json ./services/flight-service/

RUN pnpm install --filter @aerolink/shared --filter @aerolink/flight-service --frozen-lockfile

COPY shared ./shared
COPY services/flight-service ./services/flight-service

RUN pnpm --filter @aerolink/shared build && pnpm --filter @aerolink/flight-service build

ENV NODE_ENV=production
EXPOSE 7002
CMD ["node", "services/flight-service/dist/index.js"]
