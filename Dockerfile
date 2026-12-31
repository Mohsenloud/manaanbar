# Stage 0: Bun binary for deterministic frozen-lockfile installs using bun.lock
FROM oven/bun:1-alpine AS bun-bin

# Stage 1: Install production-only dependencies (cached unless package.json or bun.lock changes)
FROM node:22-alpine AS prod-deps

COPY --from=bun-bin /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /app
COPY package.json bun.lock* ./
RUN --mount=type=cache,target=/root/.bun/install/cache,sharing=locked \
    if [ -f bun.lock ]; then bun install --frozen-lockfile --production; else bun install --production; fi

# Stage 2: Build client and bundle backend server
FROM node:22-alpine AS builder

COPY --from=bun-bin /usr/local/bin/bun /usr/local/bin/bun
WORKDIR /app
COPY package.json bun.lock* ./
RUN --mount=type=cache,target=/root/.bun/install/cache,sharing=locked \
    if [ -f bun.lock ]; then bun install --frozen-lockfile; else bun install; fi

COPY . .
RUN npm run build

# Stage 2b: Compile TinyASR C-API static library & minimal CLI binary (only binary is copied to runner)
FROM rust:1-alpine AS tinyasr-builder

RUN apk add --no-cache git build-base musl-dev
WORKDIR /src
RUN git clone --depth 1 https://github.com/dkaraush/tinyasr.git . \
    && cargo build --release --features c-api
COPY scripts/tinyasr-cli.c /src/tinyasr-cli.c
RUN gcc -O2 -Wall -Wextra -Iinclude /src/tinyasr-cli.c target/release/libtinyasr.a -lm -lpthread -ldl -o /usr/local/bin/tinyasr-cli \
    && strip /usr/local/bin/tinyasr-cli

# Stage 3: Fast Production Runner (reuses cached prod-deps; only dist changes on code updates)
FROM node:22-alpine AS runner

WORKDIR /app

# Install tzdata (Asia/Tehran timestamps) and ffmpeg (16kHz mono PCM conversion for TinyASR)
RUN apk add --no-cache tzdata ffmpeg && mkdir -p /app/data/backups /app/data/models && chown -R node:node /app/data

ENV NODE_ENV=production
ENV TZ=Asia/Tehran
ENV PORT=3000
ENV DATA_DIR=/app/data
ENV TINYASR_BIN=/usr/local/bin/tinyasr-cli
ENV TINYASR_MODEL_PATH=/app/data/models/en-fa.tzf
ENV TINYASR_VAD_PATH=/app/data/models/silero_vad.onnx
ENV TINYASR_THREADS=2

# Copy TinyASR CLI binary (model file lives persistently in /app/data/models, never baked into image)
COPY --from=tinyasr-builder /usr/local/bin/tinyasr-cli /usr/local/bin/tinyasr-cli

# Copy package metadata and cached production node_modules before dist
COPY --chown=node:node package.json ./
COPY --chown=node:node --from=prod-deps /app/node_modules ./node_modules
COPY --chown=node:node scripts/reset-admin-password.mjs ./scripts/reset-admin-password.mjs
COPY --chown=node:node scripts/download-tinyasr-model.sh ./scripts/download-tinyasr-model.sh
RUN chmod +x ./scripts/download-tinyasr-model.sh
COPY --chown=node:node --from=builder /app/dist ./dist

USER node

VOLUME ["/app/data"]

EXPOSE 3000

HEALTHCHECK --interval=20s --timeout=5s --start-period=5s --retries=5 \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/api/health || exit 1

CMD ["node", "dist/server.cjs"]
