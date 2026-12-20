# Stage 1: Install production-only dependencies (cached unless package.json changes)
FROM node:22-alpine AS prod-deps

WORKDIR /app
COPY package.json ./
RUN --mount=type=cache,target=/root/.npm,sharing=locked \
    npm install --omit=dev --no-audit --no-fund --legacy-peer-deps

# Stage 2: Build client and bundle backend server
FROM node:22-alpine AS builder

WORKDIR /app
COPY package.json ./
RUN --mount=type=cache,target=/root/.npm,sharing=locked \
    npm install --no-audit --no-fund --legacy-peer-deps

COPY . .
RUN npm run build

# Stage 3: Fast Production Runner (reuses cached prod-deps; only dist changes on code updates)
FROM node:22-alpine AS runner

WORKDIR /app

# Install tzdata so TZ=Asia/Tehran applies accurately to logs and Jalali timestamps
RUN apk add --no-cache tzdata && mkdir -p /app/data/backups && chown -R node:node /app/data

ENV NODE_ENV=production
ENV TZ=Asia/Tehran
ENV PORT=3000
ENV DATA_DIR=/app/data

# Copy package metadata and cached production node_modules before dist
COPY --chown=node:node package.json ./
COPY --chown=node:node --from=prod-deps /app/node_modules ./node_modules
COPY --chown=node:node scripts/reset-admin-password.mjs ./scripts/reset-admin-password.mjs
COPY --chown=node:node --from=builder /app/dist ./dist

USER node

VOLUME ["/app/data"]

EXPOSE 3000

HEALTHCHECK --interval=20s --timeout=5s --start-period=5s --retries=5 \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/api/health || exit 1

CMD ["node", "dist/server.cjs"]
