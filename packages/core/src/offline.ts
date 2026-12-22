import { generateInstructions } from './instructions.ts';
import type { ChartDoc, ChartProgress } from './types.ts';

function esc(s: string): string {
  return s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function renderChartOfflineHTML(doc: ChartDoc, opts: { initialProgress?: ChartProgress } = {}): string {
  const ins = generateInstructions(doc);
  const payload = JSON.stringify({ doc, instructions: ins, progress: opts.initialProgress ?? null }).replace(/</g, '\\u003c');
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<meta name="viewport" content="width=device-width,initial-scale=1" />
<title>${esc(doc.title)} — StitchGrid Offline Chart</title>
<style>
  body { font-family: system-ui, -apple-system, sans-serif; margin: 0; background: #fbf8f1; color: #1d2b2f; }
  header { padding: 16px 20px; border-bottom: 1px solid #dfd7c7; background: #fffdf7; display: flex; flex-wrap: wrap; gap: 12px; align-items: baseline; justify-content: space-between; }
  h1 { margin: 0; font-size: 20px; }
  main { max-width: 1100px; margin: 0 auto; padding: 20px; display: grid; gap: 20px; }
  .card { background: #fffdf7; border: 1px solid #dfd7c7; border-radius: 14px; padding: 16px; overflow: auto; }
  .grid { display: inline-grid; border: 1px solid #1d2b2f; }
  .cell { width: 20px; height: 20px; display: flex; align-items: center; justify-content: center; font-size: 10px; font-weight: 700; border-right: 1px solid rgba(29,43,47,.12); border-bottom: 1px solid rgba(29,43,47,.12); cursor: pointer; user-select: none; }
  .cell.done { outline: 2px solid #0f766e; outline-offset: -2px; opacity: .45; }
  .legend { display: flex; flex-wrap: wrap; gap: 10px; }
  .swatch { display: inline-flex; align-items: center; gap: 6px; padding: 4px 10px; border: 1px solid #dfd7c7; border-radius: 999px; font-size: 12px; }
  .dot { width: 12px; height: 12px; border-radius: 3px; border: 1px solid rgba(0,0,0,.2); }
  ol { margin: 0; padding-left: 20px; font-size: 13px; line-height: 1.6; }
</style>
</head>
<body>
<header>
  <h1>${esc(doc.title)}</h1>
  <div>${doc.width} × ${doc.height} · ${ins.totalStitches} stitches · ${esc(ins.craftName)} (offline)</div>
</header>
<main>
  <section class="card"><div id="grid" class="grid"></div></section>
  <section class="card"><h2>Legend</h2><div id="legend" class="legend"></div></section>
  <section class="card"><h2>Written instructions</h2><ol id="rows"></ol></section>
</main>
<script>
const DATA = ${payload};
const key = 'stitchgrid-offline-' + DATA.doc.id;
const saved = new Set(JSON.parse(localStorage.getItem(key) || '[]'));
if (saved.size === 0 && DATA.progress && Array.isArray(DATA.progress.done)) DATA.progress.done.forEach((k) => saved.add(k));
const grid = document.getElementById('grid');
grid.style.gridTemplateColumns = 'repeat(' + DATA.doc.width + ', 20px)';
for (let r = 0; r < DATA.doc.height; r++) {
  for (let c = 0; c < DATA.doc.width; c++) {
    const idx = DATA.doc.cells[r][c];
    const col = idx >= 0 ? DATA.doc.palette[idx] : null;
    const el = document.createElement('div');
    const ck = (r + 1) + ',' + (c + 1);
    el.className = 'cell' + (saved.has(ck) ? ' done' : '');
    if (col) { el.style.background = col.hex; el.textContent = col.symbol; }
    el.onclick = () => {
      if (saved.has(ck)) saved.delete(ck); else saved.add(ck);
      el.classList.toggle('done');
      localStorage.setItem(key, JSON.stringify([...saved]));
    };
    grid.appendChild(el);
  }
}
const legend = document.getElementById('legend');
for (const c of DATA.instructions.colors) {
  const el = document.createElement('span');
  el.className = 'swatch';
  el.innerHTML = '<span class="dot" style="background:' + c.hex + '"></span>' + c.symbol + ' ' + c.name + ' (' + c.count + ')';
  legend.appendChild(el);
}
const rows = document.getElementById('rows');
for (const row of DATA.instructions.rows) {
  const li = document.createElement('li');
  li.textContent = (row.label || ('Row ' + row.row)) + ': ' + row.text;
  rows.appendChild(li);
}
</script>
</body>
</html>`;
}
