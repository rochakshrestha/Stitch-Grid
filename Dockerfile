# syntax=docker/dockerfile:1

# Debian/glibc base keeps prebuilt native binaries for sharp and @resvg/resvg-js working cleanly.
FROM oven/bun:1-slim@sha256:87bb0c95059d336a4f0eeb75385e4035a6027e7323ac0d91587c2fa83e44123d AS base
WORKDIR /app

# Stage 1: install all dependencies and build the Vite web editor.
FROM base AS build
COPY package.json bun.lock tsconfig.json ./
COPY packages/core/package.json ./packages/core/
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
COPY apps/mcp/package.json ./apps/mcp/
RUN bun install --frozen-lockfile

COPY packages/core ./packages/core
COPY apps/web ./apps/web
COPY apps/api ./apps/api
COPY apps/mcp ./apps/mcp
RUN bun run build

# Stage 2: install production-only dependencies for a slimmer runtime image.
FROM base AS prod-deps
COPY package.json bun.lock ./
COPY packages/core/package.json ./packages/core/
COPY apps/api/package.json ./apps/api/
COPY apps/web/package.json ./apps/web/
COPY apps/mcp/package.json ./apps/mcp/
RUN bun install --frozen-lockfile --production

# Stage 3: minimal production runtime built on prod-deps so all Bun workspace symlinks stay intact.
FROM prod-deps AS runtime
WORKDIR /app

ENV NODE_ENV=production \
    PORT=3000 \
    STITCHGRID_DB=/app/data/stitchgrid.sqlite \
    STITCHGRID_SESSION_DAYS=30

COPY packages/core/src ./packages/core/src
COPY apps/api/src ./apps/api/src
COPY apps/mcp/src ./apps/mcp/src
COPY scripts/reset-password.ts ./scripts/reset-password.ts
COPY scripts/backup-s3.ts ./scripts/backup-s3.ts
COPY --from=build /app/apps/web/dist ./apps/web/dist

RUN mkdir -p /app/data && chown -R bun:bun /app/data

USER bun
EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=5s --start-period=10s --retries=3 \
  CMD bun -e "const p = process.env.PORT || 3000; fetch('http://127.0.0.1:' + p + '/api/health').then((r) => process.exit(r.ok ? 0 : 1)).catch(() => process.exit(1));"

CMD ["bun", "apps/api/src/index.ts"]
