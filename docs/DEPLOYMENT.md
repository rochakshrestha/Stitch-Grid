# Deploying StitchGrid with Docker Compose

In production, StitchGrid runs as a **single Bun container** using `oven/bun:1-slim`. The Elysia API serves:

- The built React/Vite web studio (`apps/web/dist`)
- The REST API (`/api/*` and healthcheck `/api/health`)
- OpenAPI / Swagger docs (`/docs`)
- Persistent SQLite database (`data/stitchgrid.sqlite`)

> **Why Bun instead of Node?** The backend uses `bun:sqlite` and Elysia, so the container runs on `oven/bun:1-slim` (Debian/glibc-based so prebuilt native binaries for `sharp` and `@resvg/resvg-js` work out of the box).

---

## Quick start

```bash
docker compose up -d --build
```

Open:
- **Studio:** `http://localhost:3000`
- **API health:** `http://localhost:3000/api/health`
- **API docs:** `http://localhost:3000/docs`

Your SQLite database persists inside the named Docker volume `stitchgrid-data` (mounted at `/app/data`). Tables and the parent directory are created automatically on first boot.

---

## Environment variables

You can run without a `.env` file (sensible defaults are built into `docker-compose.yml`), or copy `.env.example` to `.env` to customize:

| Variable | Default | Notes |
| --- | --- | --- |
| `PORT` | `3000` | Host port mapped to container port `3000` |
| `STITCHGRID_DB` | `/app/data/stitchgrid.sqlite` | SQLite database file path inside the container |
| `STITCHGRID_COOKIE_SECURE` | `false` | Set to `true` when serving over **HTTPS** behind a reverse proxy |
| `STITCHGRID_SESSION_DAYS` | `30` | Session lifetime in days |

---

## Production behind HTTPS

When placing StitchGrid behind Caddy, Nginx, Traefik, or Cloudflare Tunnel:

1. Proxy HTTPS traffic to `http://127.0.0.1:3000` (or the `stitchgrid:3000` service on a shared Docker network).
2. Set `STITCHGRID_COOKIE_SECURE=true` in `.env`.
3. Restart: `docker compose up -d`.

---

## Updating, logs & backups

```bash
# View logs
docker compose logs -f stitchgrid

# Rebuild after pulling updates
docker compose up -d --build

# Back up the SQLite database safely
docker compose cp stitchgrid:/app/data/stitchgrid.sqlite ./stitchgrid-backup.sqlite
```

To restore a backup, stop the container (`docker compose stop stitchgrid`), copy the file back into `/app/data/stitchgrid.sqlite`, and start it again (`docker compose start stitchgrid`).

---

## Connecting AI agents (MCP)

The MCP server (`apps/mcp`) runs over **stdio**, so it connects to your deployed HTTP API instead of running as a separate long-lived container:

```bash
STITCHGRID_API_URL=http://localhost:3000 bun run mcp
```

*(If running against an auth-enabled instance, also pass `STITCHGRID_API_KEY=sg_...`.)*
