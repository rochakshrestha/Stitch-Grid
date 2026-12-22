export function agentGuide(baseUrl: string): string {
  const base = baseUrl.replace(/\/+$/, '');
  return `# StitchGrid Agent Quickstart

Base URL: \`${base}\`
OpenAPI docs: \`${base}/docs\`

## Auth
All \`/api/*\` endpoints (except \`/api/health\`, \`/api/crafts\`, and \`/api/auth/*\`) require either a session cookie or an API key:
\`Authorization: Bearer <api-key>\`

## Core workflow
1. \`GET /api/crafts\` — list supported crafts and default palettes.
2. \`POST /api/charts\` — create a chart (blank, \`cells\` matrix, or \`rows\` symbol grid).
3. \`POST /api/charts/:id/ops\` — apply atomic drawing, selection, layer, or palette ops.
4. \`GET /api/charts/:id/render?format=png\` — inspect what you drew.
5. \`GET /api/charts/:id/instructions?format=markdown\` — export written row-by-row instructions.
6. \`GET /api/charts/:id/versions\` / \`POST /api/charts/:id/restore/:version\` — manage history.

## Projects & imports
- \`POST /api/import/image\` — preview image → grid conversion.
- \`POST /api/charts/import\` — one-shot import from image, cells, or symbol-grid rows.
- \`POST /api/charts/qr\` — create a QR code chart.
- \`GET /api/projects\`, \`POST /api/projects\`, \`POST /api/projects/:id/ops\`, \`GET /api/projects/:id/render\`.

## Conventions
- Rows and columns are 1-based (\`row 1, col 1\` is top-left).
- Colors can be referenced by palette id, symbol, or hex.
- Every mutating call records a version snapshot.
`;
}
