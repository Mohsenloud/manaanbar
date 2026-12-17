# Stage 0: Pull Bun binary once for deterministic frozen-lockfile installs
FROM oven/bun:1-alpine AS bun-bin

# Stage 1: Install production-only dependencies (cached unless package.json or bun.lock changes)
FROM node:22-alpine AS prod-deps

WORKDIR /app
COPY --from=bun-bin /usr/local/bin/bun /usr/local/bin/bun

COPY package.json bun.lock ./
RUN --mount=type=cache,target=/root/.bun/install/cache \
    bun install --frozen-lockfile --production --linker=hoisted --no-progress

# Stage 2: Build client and bundle backend server
FROM node:22-alpine AS builder

WORKDIR /app
COPY --from=bun-bin /usr/local/bin/bun /usr/local/bin/bun

COPY package.json bun.lock ./
RUN --mount=type=cache,target=/root/.bun/install/cache \
    bun install --frozen-lockfile --linker=hoisted --no-progress

COPY . .
RUN npm run build

# Stage 3: Fast Production Runner (reuses cached prod-deps; only dist changes on code updates)
FROM node:22-alpine AS runner

WORKDIR /app

# Install tzdata so TZ=Asia/Tehran applies accurately to logs and Jalali timestamps
RUN apk add --no-cache tzdata && mkdir -p /app/data/backups

ENV NODE_ENV=production
ENV TZ=Asia/Tehran
ENV PORT=3000
ENV DATA_DIR=/app/data

# Copy package metadata and cached production node_modules before dist
COPY package.json bun.lock ./
COPY --from=prod-deps /app/node_modules ./node_modules
COPY scripts/reset-admin-password.mjs ./scripts/reset-admin-password.mjs
COPY --from=builder /app/dist ./dist

VOLUME ["/app/data"]

EXPOSE 3000

HEALTHCHECK --interval=20s --timeout=5s --start-period=5s --retries=5 \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/api/health || exit 1

CMD ["node", "dist/server.cjs"]
