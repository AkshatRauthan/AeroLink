FROM node:20-slim AS base
RUN corepack enable && corepack prepare pnpm@9.15.0 --activate
WORKDIR /app

COPY pnpm-lock.yaml pnpm-workspace.yaml package.json tsconfig.base.json ./
COPY frontend/package.json ./frontend/

RUN pnpm install --filter @aerolink/frontend --frozen-lockfile

COPY frontend ./frontend

ARG NEXT_PUBLIC_API_BASE_URL=http://127.0.0.1:7000/api/v1
ENV NEXT_PUBLIC_API_BASE_URL=${NEXT_PUBLIC_API_BASE_URL}

RUN pnpm --filter @aerolink/frontend build

ENV NODE_ENV=production
ENV PORT=3000
EXPOSE 3000
CMD ["pnpm", "--filter", "@aerolink/frontend", "start"]
