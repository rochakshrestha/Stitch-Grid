# Deploying StitchGrid on xCloud (`xcloud.host`) with Docker Compose

`docker-compose.yml` pulls the prebuilt image from GitHub Container Registry:

```text
ghcr.io/rochakshrestha/stitch-grid:latest
```

It is automatically built and pushed by `.github/workflows/docker-publish.yml` whenever code is pushed to `main` in [`rochakshrestha/Stitch-Grid`](https://github.com/rochakshrestha/Stitch-Grid).

> **Why prebuilt image instead of `build:`?** xCloud runs `docker compose pull` + `docker compose up -d` and manages ports `80`/`443` + SSL termination itself. Having GitHub Actions build and push the image keeps xCloud deploys fast and compatible.

---

## 1. Publish the first image to GHCR

1. Push these files (`Dockerfile`, `docker-compose.yml`, `.dockerignore`, `.github/workflows/docker-publish.yml`) to `main` on GitHub.
2. Open the **Actions** tab in `rochakshrestha/Stitch-Grid` and let **Build & Push Docker Image** finish (you can also trigger it manually with **Run workflow**).
3. On GitHub, open **Packages → `stitch-grid` → Package settings**:
   - Change visibility to **Public** (simplest for xCloud), **or** keep it Private and add a GitHub PAT (`read:packages`) as registry credentials in xCloud.

---

## 2. Deploy on xCloud (`xcloud.host`)

1. In your xCloud server dashboard, click **New Site → Custom Docker / Docker Compose**.
2. Connect GitHub and select `rochakshrestha/Stitch-Grid` (`main`), pointing to `docker-compose.yml`.
3. Set the **Exposed / Primary Port** in xCloud to **`3001`** (matching `"3001:3000"`). Do **not** bind `80` or `443` — xCloud handles SSL and Nginx routing.
4. Optional environment variables in xCloud:

| Variable | Default | Notes |
| --- | --- | --- |
| `PORT` | `3000` | Internal container port (mapped to host port `3001`) |
| `IMAGE_TAG` | `latest` | Pin to a `sha-...` or `v...` tag for rollbacks |
| `STITCHGRID_DB` | `/app/data/stitchgrid.sqlite` | SQLite path inside the `stitchgrid-data` volume |
| `STITCHGRID_COOKIE_SECURE` | `true` | Keep `true` for HTTPS on xCloud; set `false` for plain HTTP localhost |
| `STITCHGRID_SESSION_DAYS` | `30` | Session cookie lifetime in days |

5. Click **Deploy**. Verify `https://<your-domain>/api/health` returns `{ "ok": true, ... }`.

---

## 3. Running locally (without GHCR)

If you want to test the exact container locally before pushing:

```bash
docker build -t ghcr.io/rochakshrestha/stitch-grid:latest .
STITCHGRID_COOKIE_SECURE=false docker compose up -d
```

Open `http://localhost:3000` (studio), `http://localhost:3000/api/health`, and `http://localhost:3000/docs`.

---

## 4. Backups & MCP agents

```bash
# Logs
docker compose logs -f stitchgrid

# Back up SQLite database
docker compose cp stitchgrid:/app/data/stitchgrid.sqlite ./stitchgrid-backup.sqlite
```

To connect a local MCP agent to your hosted StitchGrid instance:

```bash
STITCHGRID_API_URL=https://<your-domain> STITCHGRID_API_KEY=sg_... bun run mcp
```
