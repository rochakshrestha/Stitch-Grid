# Porting AI Studio changes

How we take UI work from AI Studio's `main` branch and land it on the Bun stack
without losing backend or editor features.

## Stack

StitchGrid is a TypeScript monorepo (Bun workspaces):

- **Runtime / package manager:** Bun 1.5 (`bun install`, `bun.lock`)
- **API:** Elysia + `@elysiajs/swagger` (Scalar docs at `/docs`) + `@elysiajs/cors`
- **Database:** SQLite via `bun:sqlite`, with Drizzle ORM in `apps/api/src/db`
- **Core engine:** pure TypeScript workspace package `packages/core` (charts, ops,
  instructions, pages, rendering)
- **Rendering:** SVG renderer + `@resvg/resvg-js` for PNG rasterization
- **MCP server:** official `@modelcontextprotocol/sdk`, stdio transport
- **Web:** React 19, TanStack Router / Query / Form, Vite 8, Tailwind CSS v4
- **Icons:** lucide-react

The Bun/Elysia app is the application of record. AI Studio is a **UI source**,
not a replacement backend.

## Branch model

| Ref | Role |
| --- | --- |
| `main` | AI Studio's sync/output branch. Treat it as untrusted input: it may be a full-project snapshot, incomplete, or built from an older revision. |
| `bun` | Integration and deployment branch. Bun backend + reviewed UI ports. Production runs from this branch. |
| `vendor/*` | Preserved AI Studio snapshots, usually as annotated tags or throwaway branches. |
| `backup/*` | Known-good Bun snapshots kept for recovery. |

Rules:

1. **Never merge `main` wholesale into `bun`.**
2. Never check out a whole AI Studio tree over ours
   (`git checkout origin/main -- .` is forbidden).
3. Port one commit or one feature at a time on a `port/<sha>` branch.
4. Keep `apps/api`, `apps/mcp`, `packages/core`, root config, the lockfile and
   scripts unless the port explicitly needs a minimal change there.
5. If `main` is force-pushed, `bun`, vendor tags and backup refs still hold the
   history we need.

## Checklist

### 1. Inspect

```bash
git fetch origin --prune
git log --oneline bun..origin/main
git show --stat <sha>
git show <sha>
```

Read the commit message **and** the diff. A message like "fixed import" or
"synced project" is a red flag: it usually means a whole snapshot was uploaded.

### 2. Triage the change

- **UI only** (`apps/web/**`): normal port.
- **Core/API changes:** stop and review deliberately. Port only the smallest
  needed piece, with tests.
- **Whole-project rewrite:** do not merge. Preserve it on a vendor tag and port
  the useful UI pieces manually.

### 3. Try it in a throwaway worktree

```bash
git worktree add --detach /tmp/port-check bun
cd /tmp/port-check
git cherry-pick --no-commit <sha>
git status
```

A clean cherry-pick is **not** proof of a safe port. Git can apply a large hunk
that removes lines Bun added. Always inspect the resulting diff:

```bash
git diff bun -- apps/web/src/...
```

Look for deletions of features that exist only on `bun` (for example stitch
settings, layers, numbering offsets, export options, auth flows).

### 4. Port on a branch

```bash
git switch -c port/<sha> bun
```

Guidelines:

- Prefer the new UI structure, then re-add Bun-only capabilities by hand.
- Keep prop contracts stable where possible.
- If AI Studio's file is based on an older revision, take the new hunks, not the
  whole file.
- Update `apps/web` call sites when a component prop changes.
- Do not delete tests to make a port pass.

### 5. Verify

From the repo root:

```bash
./node_modules/.bin/tsc --noEmit -p apps/web/tsconfig.json
bun run typecheck
bun test
bun run build
```

Then run a browser smoke test of the changed screen (dev API + Vite), watching
for console and page errors. Typecheck alone will not catch a UI that renders
wrong.

### 6. Merge and deploy

```bash
# integration branch
git merge --ff-only port/<sha>
git push origin bun

# production checkout (supervised process)
# 1. back up the live SQLite database
# 2. bun run build
# 3. restart the supervised service
# 4. verify /api/health and that the served JS asset matches the fresh build
```

Docs-only or test-only changes do not need a restart.

## Instructions to give AI Studio

Paste this into AI Studio before it works:

> Work only on the UI in `apps/web`. Do not modify `apps/api`, `apps/mcp`,
> `packages/core`, root config, `package.json`, the lockfile, tests, scripts or
> docs unless I explicitly ask.
> Make minimal changes against the current repository. Do not re-import or
> replace the whole project, do not delete files, and do not reformat or
> refactor unrelated code.
> Preserve every existing feature. Do not remove routes, components, exports or
> tests.
> Before pushing, run typecheck, tests and the web build. If anything fails,
> stop and report the errors instead of pushing a snapshot.
> Export changes as a patch or a branch, not as a full project upload.

Even with these instructions, treat every push as untrusted and review it.

## Red flags

- Large net deletions outside `apps/web`
- Deleted files or a new `server.ts` replacing the Elysia API
- Changes to `package.json` that drop dependencies still imported by the code
- `bun.lock` still present while dependencies were swapped
- Tests that still import removed modules
- A commit message that does not match the diff
- "Import failed, so I fixed it" commits

## Recovery

If `main` is overwritten, nothing is lost: `bun`, `vendor/*` tags and
`backup/*` refs still point at the good history. Recover from those, not from a
force-pushed `main`.
