FROM node:20-slim AS base
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate
WORKDIR /app

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY shared/package.json ./shared/
COPY services/auth-service/package.json ./services/auth-service/

RUN pnpm install --filter @aerolink/shared --filter @aerolink/auth-service --frozen-lockfile

COPY shared ./shared
COPY services/auth-service ./services/auth-service

RUN pnpm --filter @aerolink/shared build && pnpm --filter @aerolink/auth-service build

ENV NODE_ENV=production
EXPOSE 7001 50051
CMD ["node", "services/auth-service/dist/index.js"]
