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
| `STITCHGRID_AUTH_ENABLED` | `true` | Require sign-in for private studio access |
| `STITCHGRID_ALLOW_SIGNUP` | `true` | Set `false` after creating your private account(s) |
| `STITCHGRID_INVITE_CODE` | *(empty)* | Optional invite code required to register |
| `STITCHGRID_MAX_VERSIONS` | `100` | Version history snapshots kept per chart (`0` disables pruning) |
| `STITCHGRID_FROM_EMAIL` | *(empty)* | Sender address for password reset emails (e.g., `StitchGrid <noreply@yourdomain.com>`) |
| `STITCHGRID_API_KEY_RATE_LIMIT` | `240` | Max requests/min per API key |
| `STITCHGRID_AI_SESSION_RATE_LIMIT` | `20` | Max session-authenticated AI edit/fit requests/min per user |
| `STITCHGRID_TRUST_PROXY` | `false` | Trust `X-Forwarded-For` / `X-Real-IP` for rate limits and audit IPs; enable only behind a trusted proxy |
| `STITCHGRID_PUBLIC_URL` | *(empty)* | Public site URL used in reset links (e.g., `https://your-domain.example`) |
| `BREVO_API_KEY` | *(empty)* | Optional (1st priority): Brevo HTTP API key for password reset emails |
| `SMTP_HOST` | *(empty)* | Optional (2nd priority): generic SMTP server (`SMTP_PORT`, `SMTP_SECURE`, `SMTP_USER`, `SMTP_PASS`) |
| `RESEND_API_KEY` | *(empty)* | Optional (3rd fallback): Resend API key for password reset emails |
| `S3_BUCKET` | *(empty)* | Optional: S3-compatible bucket for automatic SQLite backups (with `S3_ACCESS_KEY_ID` & `S3_SECRET_ACCESS_KEY`) |
| `S3_ENDPOINT` | *(empty)* | Optional: custom S3 endpoint (R2, B2, Spaces, MinIO); leave blank for AWS S3 |
| `S3_REGION` | `auto` / `us-east-1` | Bucket region (`auto` for custom endpoint, `us-east-1` for AWS) |
| `S3_PREFIX` | `stitchgrid-backups/` | Folder prefix inside the bucket |
| `S3_BACKUP_INTERVAL_HOURS` | `24` | Auto-backup interval in hours (`0` disables timer; run manually or via cron) |

5. Click **Deploy**. Verify `https://<your-domain>/api/health` returns `{ "ok": true, ... }`.

6. **Desktop install (PWA):** the deployed HTTPS site is installable from Chrome/Edge (**Install page as app** / **Apps → Install this site as an app**) and Safari (**File → Add to Dock**). Verify `/manifest.webmanifest`, `/sw.js` and `/icons/icon-192.png` return `200` on the public domain. HTTPS is required; the service worker only caches the static app shell and never `/api/*` responses.

---

## 3. Running locally (without GHCR)

If you want to test the exact container locally before pushing:

```bash
docker build -t ghcr.io/rochakshrestha/stitch-grid:latest .
STITCHGRID_COOKIE_SECURE=false docker compose up -d
```

Open `http://localhost:3000` (studio), `http://localhost:3000/api/health`, and `http://localhost:3000/docs`.

---

## 4. Backups, Password Reset & MCP agents

```bash
# Logs
docker compose logs -f stitchgrid

# Safe online SQLite backup (merges WAL changes without stopping the app)
./scripts/backup-sqlite.sh

# Trigger an immediate S3-compatible backup (uses S3_* env vars inside container)
docker exec stitchgrid bun scripts/backup-s3.ts

# Optional off-site backup via rclone (S3, Cloudflare R2, Backblaze B2, Google Drive)
RCLONE_REMOTE=r2:your-backups ./scripts/backup-sqlite.sh

# Daily cron example (3:00 AM daily, keeps 14 days locally)
# 0 3 * * * RCLONE_REMOTE=r2:your-backups /var/www/your-domain.example/scripts/backup-sqlite.sh

# Direct admin password reset (revokes all existing sessions for that user)
read -rs -p "New password: " NEW_PW && echo
printf '%s\n' "$NEW_PW" | docker exec -i stitchgrid bun scripts/reset-password.ts you@example.com
unset NEW_PW
```

To connect a local MCP agent to your hosted StitchGrid instance:

```bash
STITCHGRID_API_URL=https://<your-domain> STITCHGRID_API_KEY=sg_... bun run mcp
```
