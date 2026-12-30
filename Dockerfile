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

# Stage 2b: Optional Telegram TinyASR native CLI builder (set --build-arg INSTALL_TINYASR=true)
FROM rust:1.85-alpine AS tinyasr-builder
ARG INSTALL_TINYASR=false
COPY scripts/tinyasr-cli.c /tmp/tinyasr-cli.c
RUN mkdir -p /out && \
    if [ "$INSTALL_TINYASR" = "true" ]; then \
      apk add --no-cache git gcc musl-dev pkgconfig && \
      git clone --depth 1 https://github.com/dkaraush/tinyasr.git /src/tinyasr && \
      cd /src/tinyasr && \
      cargo build --release --features c-api && \
      gcc -O2 /tmp/tinyasr-cli.c -I include target/release/libtinyasr.a -lm -lpthread -ldl -o /out/tinyasr-cli && \
      chmod +x /out/tinyasr-cli; \
    else \
      touch /out/.tinyasr-disabled; \
    fi

# Stage 3: Fast Production Runner (reuses cached prod-deps; only dist changes on code updates)
FROM node:22-alpine AS runner

WORKDIR /app

# Install tzdata (Asia/Tehran) and ffmpeg (audio transcode for TinyASR 16kHz PCM & Gemini MP3)
RUN apk add --no-cache tzdata ffmpeg && \
    mkdir -p /app/data/backups /app/data/models/tinyasr && \
    chown -R node:node /app/data

# Copy optional compiled TinyASR CLI binary (present when built with INSTALL_TINYASR=true)
COPY --from=tinyasr-builder /out/ /tmp/tinyasr-out/
RUN if [ -f /tmp/tinyasr-out/tinyasr-cli ]; then \
      mv /tmp/tinyasr-out/tinyasr-cli /usr/local/bin/tinyasr-cli && \
      chmod +x /usr/local/bin/tinyasr-cli; \
    fi && rm -rf /tmp/tinyasr-out

ENV NODE_ENV=production
ENV TZ=Asia/Tehran
ENV PORT=3000
ENV DATA_DIR=/app/data
ENV TINYASR_MODEL_DIR=/app/data/models/tinyasr
ENV TINYASR_BIN_PATH=/usr/local/bin/tinyasr-cli

# Copy package metadata and cached production node_modules before dist
COPY --chown=node:node package.json ./
COPY --chown=node:node --from=prod-deps /app/node_modules ./node_modules
COPY --chown=node:node scripts/reset-admin-password.mjs ./scripts/reset-admin-password.mjs
COPY --chown=node:node scripts/download-tinyasr-models.sh ./scripts/download-tinyasr-models.sh
COPY --chown=node:node --from=builder /app/dist ./dist

USER node

VOLUME ["/app/data"]

EXPOSE 3000

HEALTHCHECK --interval=20s --timeout=5s --start-period=5s --retries=5 \
  CMD wget -q -O /dev/null http://127.0.0.1:3000/api/health || exit 1

CMD ["node", "dist/server.cjs"]
