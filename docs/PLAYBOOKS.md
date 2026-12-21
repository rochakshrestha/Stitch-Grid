# StitchGrid — Task Playbooks

Short, repo-specific checklists for common engineering work. Pick the matching
playbook, adapt it to the task, and report the evidence you actually observed.

## Feature branch & PR workflow

Use this flow for every new feature or behavior change so work is reviewable and trackable. Small fixes and docs can follow the same flow when convenient.

1. **Track first.** Open a feature issue from the "Feature" template (or link an existing issue/milestone). One issue = one feature.
2. **Branch from `main`.** Use a descriptive name: `feat/<short-name>`, `fix/<short-name>`, `docs/<short-name>`. Keep unrelated changes on separate branches.
3. **Commit in small slices.** Use conventional prefixes (`feat:`, `fix:`, `refactor:`, `docs:`, `test:`) and mention the issue in the branch/PR. Do not commit private notes or secrets.
4. **Follow the matching playbook below** while implementing, and add tests at each touched layer.
5. **Open a PR to `main`** using the template (`.github/pull_request_template.md`). Fill in the linked issue, layers touched, verification evidence, and docs updated.
6. **Verify before requesting review.** Run the commands under "Done means" and exercise the real path. Attach screenshots for UI changes.
7. **Squash/merge after checks pass**, then close the linked issue and update `CHANGELOG.md` if the change is notable.

## Done means

- `bun run typecheck` passes.
- `bun test` passes (or the relevant subset first, then the full suite).
- `bun run build` passes when web code changed.
- Behavior was verified beyond the typechecker: a failing test turned green, a
  curl request returned the expected result, or the built UI flow was exercised.
- The final report names what changed and what was verified — no unrun claims.

---

## Bug fix

1. **Reproduce.** Capture the smallest failing input: a test case, a curl call,
   or exact UI steps. Confirm the failure before editing.
2. **Locate the owner.** Check whether the bug lives in `packages/core`
   (shared engine), `apps/api` (REST/SQLite), `apps/mcp` (thin client),
   `apps/web` (editor/UI), or a boundary between them. Fix it where the logic
   belongs, not in every caller.
3. **Add a regression test** at the right layer (core, API, MCP, or web helper
   test). Watch it fail, then make it pass.
4. **Make the smallest fix.** Do not fold in unrelated cleanup or refactors.
5. **Check blast radius.** If shared behavior changed, verify each consumer that
   uses it (editor, REST API, MCP) still matches expectations.
6. **Verify.** Run the targeted test, then `bun run typecheck && bun test`; run
   `bun run build` if web code changed. Report the reproduced failure and the
   passing evidence.

## Feature / behavior change

1. **Read the contract first.** Identify the affected types/ops in
   `packages/core/src`, the REST routes in `apps/api/src/app.ts` and
   `apps/api/src/charts.ts`, the MCP tools in `apps/mcp/src/server.ts`, and the
   editor call sites in `apps/web/src`.
2. **Decide the public surface.** Is this core-only, a new op, a REST field or
   route, an MCP tool, or a UI control? Keep one shared implementation in core
   and make adapters thin.
3. **Implement core first**, then wire API, MCP, and web as needed.
4. **Add tests at each touched layer** — core unit tests plus API/MCP/web tests
   where the contract changed.
5. **Update the agent-facing docs** when endpoints, ops, or MCP tools change:
   `apps/api/src/agent-guide.ts` (`/llms.txt`), `docs/DEVELOPMENT.md`, and
   `README.md` if user-visible.
6. **Verify end to end.** Run `bun run typecheck && bun test`, `bun run build`
   for web changes, and exercise the real API path (for example a `curl` round
   trip against `/api/charts` or the new endpoint).

## Refactor (no behavior change)

1. **Baseline first.** Run the relevant tests before editing; note existing
   failures separately.
2. **Keep the contract fixed.** Do not change REST shapes, MCP tool names,
   persisted data, or rendered output unless that is the explicit task.
3. **Move in small steps.** Prefer extracting or renaming within one layer over
   rewriting across packages at once.
4. **Check every caller** of moved/renamed symbols, including tests and
   scripts.
5. **Verify.** Run `bun run typecheck && bun test`, plus `bun run build` when
   web code moved. Confirm the diff contains no accidental behavior changes.

## UI / editor change

1. **Trace the data path**: component → editor state/ops → `packages/core` →
   API/persistence. Put logic in core or a tested helper rather than component
   state when it is reusable.
2. **Preserve editing invariants**: undo/redo history, autosave, versioning,
   selection semantics, and keyboard shortcuts should keep working. Check the
   other call sites of any shared helper.
3. **Test the logic** (selection/transform helpers in `apps/web/src/lib` have
   unit tests) and keep components presentational where practical.
4. **Verify in the running app** when feasible, and run
   `bun run typecheck && bun test && bun run build`. Report what was checked by
   test versus by manual/visual inspection.

## Data / persistence change

1. **Know the constraint:** there are no DB migrations yet; tables are
   bootstrapped with `CREATE TABLE IF NOT EXISTS` in `apps/api/src/db/schema.ts`.
   Update the bootstrap schema and handle existing rows safely where relevant.
2. **Update types and serializers** in the API and any core/project helpers.
3. **Add round-trip tests** in `apps/api/test` covering create, read, update,
   delete, and old-shape/default behavior.
4. **Verify** with `bun run typecheck && bun test` and a real API call if the
   response shape changed. Mention any compatibility limits in the final report.

## Docs / agent surface change

1. **Find all copies of the truth.** Product behavior lives in `README.md`;
   technical/API detail in `docs/DEVELOPMENT.md`; the served agent quickstart in
   `apps/api/src/agent-guide.ts`; endpoint schemas in the Elysia routes.
2. **Update only what changed**, keeping commands, endpoint names, tool counts,
   and examples accurate.
3. **Verify generated surfaces.** Run `bun run typecheck && bun test`. If you
   changed `agent-guide.ts` or the API, start the API and check `/llms.txt`
   and `/docs/json` (or the relevant route) for the updated text/schema.
