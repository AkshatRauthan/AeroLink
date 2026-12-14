FROM node:20-slim AS base
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate
WORKDIR /app

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY data-gen-ui/package.json ./data-gen-ui/

RUN pnpm install --filter @aerolink/data-gen-ui --frozen-lockfile

COPY data-gen-ui ./data-gen-ui

RUN pnpm --filter @aerolink/data-gen-ui build

ENV NODE_ENV=production
ENV PORT=3001
EXPOSE 3001
CMD ["pnpm", "--filter", "@aerolink/data-gen-ui", "start"]
