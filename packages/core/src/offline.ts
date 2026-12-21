import { generateInstructions } from './instructions.ts';
import { normalizeProgress, maxCursorForGrid } from './progress.ts';
import type { ChartDoc, ChartProgress } from './types.ts';

export interface OfflineChartOptions {
  /**
   * Optional starting make-mode progress (for example the owner's current
   * progress from the server). Progress saved inside the exported file still
   * takes precedence when the file is reopened in the same browser.
   */
  initialProgress?: ChartProgress | null;
}

function escHtml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Escape JSON so it can live safely inside a <script type="application/json"> element. */
function jsonForScript(value: unknown): string {
  return JSON.stringify(value)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/&/g, '\\u0026')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');
}

const CSS = `
:root {
  --paper: #fbfaf7;
  --cream: #fffcf5;
  --ink: #1c2a2e;
  --soft: #55666b;
  --line: #e5dfd1;
  --line-strong: #cfc7b6;
  --coral: #e0603c;
  --teal: #22736c;
  --teal-soft: #d9ede8;
  --butter: #f5c95b;
  --butter-soft: #fdf1cf;
  --display: "Fraunces", Georgia, "Times New Roman", serif;
  --sans: "DM Sans", "Avenir Next", "Segoe UI", system-ui, -apple-system, sans-serif;
  --mono: ui-monospace, SFMono-Regular, Menlo, Consolas, monospace;
}
* { box-sizing: border-box; }
html, body { height: 100%; margin: 0; }
body {
  overflow: hidden;
  background: var(--paper);
  color: var(--ink);
  font-family: var(--sans);
  -webkit-font-smoothing: antialiased;
  text-rendering: optimizeLegibility;
}
button, input { font: inherit; }
button { cursor: pointer; }
button:disabled { cursor: not-allowed; opacity: 0.4; }
button:focus-visible, input:focus-visible { outline: 2px solid var(--teal); outline-offset: 2px; }
#app { display: flex; flex-direction: column; height: 100vh; height: 100dvh; overflow: hidden; }

.topbar {
  display: flex;
  align-items: center;
  gap: 14px;
  min-height: 58px;
  padding: 8px 14px;
  flex-shrink: 0;
  background: var(--cream);
  border-bottom: 1px solid var(--line);
}
.brand { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
.brand-mark {
  display: inline-flex;
  width: 32px;
  height: 32px;
  align-items: center;
  justify-content: center;
  border-radius: 11px;
  background: var(--ink);
  color: var(--cream);
  font-size: 16px;
  box-shadow: 0 2px 0 #0a1517;
}
.brand-name { font-family: var(--display); font-weight: 700; font-size: 14px; line-height: 1.1; }
.brand-sub {
  font-size: 9.5px;
  color: var(--soft);
  font-weight: 700;
  text-transform: uppercase;
  letter-spacing: 0.08em;
}
.title-block { min-width: 0; flex: 1; }
h1 {
  margin: 0;
  font-family: var(--display);
  font-size: 18px;
  line-height: 1.2;
  font-weight: 700;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.subtitle {
  margin-top: 2px;
  font-size: 11px;
  color: var(--soft);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
.header-progress { display: flex; align-items: center; gap: 8px; flex-shrink: 0; }
.progress-track {
  width: 110px;
  height: 6px;
  overflow: hidden;
  border-radius: 999px;
  background: rgba(28, 42, 46, 0.1);
}
.progress-fill {
  height: 100%;
  width: 0%;
  border-radius: inherit;
  background: var(--teal);
  transition: width 0.15s ease;
}
.progress-text {
  min-width: 32px;
  font-size: 11px;
  font-weight: 700;
  color: var(--soft);
  font-variant-numeric: tabular-nums;
}
.status-pill {
  display: inline-flex;
  align-items: center;
  border-radius: 999px;
  padding: 4px 9px;
  background: rgba(28, 42, 46, 0.06);
  color: var(--soft);
  font-size: 10.5px;
  font-weight: 700;
  white-space: nowrap;
}
.status-pill.ok { background: var(--teal-soft); color: var(--teal); }
.status-pill.warn { background: var(--butter-soft); color: #7a5a0d; }

.btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  border-radius: 12px;
  border: 1px solid transparent;
  padding: 8px 12px;
  font-size: 12px;
  font-weight: 700;
  line-height: 1;
  white-space: nowrap;
  transition: background 0.15s, border-color 0.15s, color 0.15s, transform 0.05s;
}
.btn:active:not(:disabled) { transform: translateY(1px); }
.btn.small { padding: 6px 10px; font-size: 11.5px; border-radius: 10px; }
.btn-primary { background: var(--teal); color: #fff; border-color: var(--teal); }
.btn-primary:hover:not(:disabled) { background: #1b5f59; }
.btn-dark { background: var(--ink); color: var(--cream); }
.btn-dark:hover:not(:disabled) { background: #0f1c20; }
.btn-outline { background: rgba(255, 255, 255, 0.72); border-color: var(--line); color: var(--ink); }
.btn-outline:hover:not(:disabled) { border-color: var(--line-strong); background: #fff; }
.btn-outline.active, .btn-outline[aria-pressed="true"] { background: var(--ink); border-color: var(--ink); color: var(--cream); }
.icon-btn {
  display: inline-flex;
  width: 32px;
  height: 32px;
  align-items: center;
  justify-content: center;
  border-radius: 10px;
  border: 1px solid var(--line);
  background: rgba(255, 255, 255, 0.72);
  color: var(--ink);
  font-size: 17px;
  font-weight: 700;
  line-height: 1;
}
.icon-btn:hover:not(:disabled) { border-color: var(--line-strong); background: #fff; }

.layout { display: flex; flex: 1; min-height: 0; position: relative; }

.sidebar {
  width: 292px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  gap: 12px;
  overflow-y: auto;
  padding: 14px;
  background: var(--cream);
  border-right: 1px solid var(--line);
}
.card {
  border: 1px solid var(--line);
  border-radius: 18px;
  background: rgba(255, 255, 255, 0.72);
  padding: 13px;
}
.card h2 {
  margin: 0;
  font-size: 11px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--soft);
  font-weight: 700;
}
.card-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; }
.badge {
  display: inline-flex;
  align-items: center;
  border-radius: 999px;
  padding: 2px 8px;
  font-size: 10.5px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.badge.teal { background: var(--teal-soft); color: var(--teal); }
.badge.butter { background: var(--butter-soft); color: #7a5a0d; }
.cursor-row { display: flex; align-items: baseline; justify-content: space-between; gap: 8px; margin-top: 7px; }
.cursor-title { font-family: var(--display); font-size: 20px; font-weight: 700; line-height: 1.15; }
.cursor-count { font-size: 11px; color: var(--soft); font-weight: 600; font-variant-numeric: tabular-nums; }
.nav-grid { display: grid; grid-template-columns: 1fr 64px 1fr; gap: 7px; margin-top: 10px; align-items: center; }
.nav-grid .btn { height: 38px; padding: 6px 8px; }
#cursor-input {
  width: 100%;
  height: 38px;
  padding: 0 4px;
  text-align: center;
  border: 1px solid var(--line);
  border-radius: 11px;
  background: #fff;
  color: var(--ink);
  font-size: 13px;
  font-weight: 700;
  font-variant-numeric: tabular-nums;
}
.start-row {
  display: flex;
  align-items: center;
  gap: 6px;
  margin-top: 10px;
  font-size: 10.5px;
  font-weight: 600;
  color: var(--soft);
}
.seg {
  margin-left: auto;
  display: inline-flex;
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--line);
  border-radius: 10px;
  background: rgba(251, 250, 247, 0.8);
}
.seg-btn {
  border: 1px solid transparent;
  background: transparent;
  color: var(--soft);
  border-radius: 9px;
  padding: 5px 8px;
  font-size: 10.5px;
  font-weight: 700;
  line-height: 1.2;
  transition: background 0.15s, color 0.15s, border-color 0.15s;
}
.seg-btn:hover { background: rgba(28, 42, 46, 0.05); color: var(--ink); }
.seg-btn.active { background: var(--ink); color: var(--cream); border-color: var(--ink); }
.seg-grid { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; margin-top: 9px; }
.seg-grid.two { grid-template-columns: repeat(2, 1fr); }
.seg-grid .seg-btn {
  display: flex;
  align-items: center;
  justify-content: center;
  min-height: 36px;
  border-color: var(--line);
  background: var(--cream);
}
.seg-grid .seg-btn.active {
  background: var(--ink);
  color: var(--cream);
  border-color: var(--ink);
  box-shadow: 0 2px 0 #0a1517;
}
.seg-grid.two .seg-btn { min-height: 31px; }
.seg-grid.two .seg-btn.active { background: var(--teal-soft); color: var(--teal); border-color: var(--teal); box-shadow: none; }
.hint { margin: 9px 0 0; font-size: 10.5px; line-height: 1.45; color: var(--soft); }
.marked-meta {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-top: 8px;
  font-size: 10px;
  font-weight: 600;
  color: var(--soft);
}
.marked-meta span:first-child { color: var(--teal); }
.marked-actions { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
.marked-actions .btn { padding: 6px 9px; font-size: 10.5px; border-radius: 10px; }
.range-label { display: block; margin-top: 11px; }
.range-label.disabled { opacity: 0.45; }
.range-head {
  display: flex;
  justify-content: space-between;
  margin-bottom: 4px;
  font-size: 10.5px;
  font-weight: 700;
  color: var(--soft);
}
.range-head span:last-child { font-family: var(--mono); font-weight: 600; }
input[type="range"] { width: 100%; accent-color: var(--teal); cursor: pointer; }
input[type="range"]:disabled { cursor: not-allowed; }
.stat-grid { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: auto; }
.stat { border: 1px solid var(--line); border-radius: 13px; background: rgba(251, 250, 247, 0.7); padding: 8px 10px; }
.stat-value { font-family: var(--display); font-size: 18px; font-weight: 700; line-height: 1.1; font-variant-numeric: tabular-nums; }
.stat-label { margin-top: 2px; font-size: 9.5px; color: var(--soft); font-weight: 700; letter-spacing: 0.08em; text-transform: uppercase; }

.workspace { position: relative; display: flex; flex-direction: column; flex: 1; min-width: 0; min-height: 0; background: var(--paper); }
.toolbar {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 7px;
  flex-shrink: 0;
  padding: 8px 12px;
  background: rgba(255, 252, 245, 0.82);
  border-bottom: 1px solid var(--line);
}
.zoom-group {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.72);
}
.zoom-group .icon-btn { width: 28px; height: 28px; border: 0; background: transparent; border-radius: 8px; font-size: 16px; }
.zoom-group .icon-btn:hover { background: rgba(28, 42, 46, 0.06); }
.zoom-readout {
  width: 48px;
  text-align: center;
  font-family: var(--mono);
  font-size: 10.5px;
  font-weight: 700;
  color: var(--soft);
  font-variant-numeric: tabular-nums;
}
.offline-chip {
  margin-left: auto;
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border-radius: 999px;
  padding: 5px 9px;
  background: var(--teal-soft);
  color: var(--teal);
  font-size: 10.5px;
  font-weight: 700;
  white-space: nowrap;
}
.offline-chip::before { content: ""; width: 6px; height: 6px; border-radius: 999px; background: var(--teal); }
.canvas-scroll {
  position: relative;
  flex: 1;
  min-height: 0;
  overflow: auto;
  background-color: var(--paper);
  background-image: radial-gradient(rgba(28, 42, 46, 0.09) 1px, transparent 1px);
  background-size: 18px 18px;
}
.canvas-wrap { display: flex; min-height: 100%; width: max-content; min-width: 100%; align-items: center; justify-content: center; padding: 24px; }
#chart-canvas {
  display: block;
  touch-action: none;
  cursor: pointer;
  user-select: none;
  -webkit-user-select: none;
  border-radius: 2px;
  box-shadow: 0 10px 30px -12px rgba(20, 55, 51, 0.35);
}
.statusbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  height: 32px;
  flex-shrink: 0;
  padding: 0 12px;
  background: var(--cream);
  border-top: 1px solid var(--line);
  font-size: 10.5px;
  font-weight: 500;
  color: var(--soft);
}
.statusbar span { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.statusbar span:last-child { flex-shrink: 0; }

.sheet {
  width: 340px;
  flex-shrink: 0;
  display: flex;
  flex-direction: column;
  overflow-y: auto;
  background: var(--cream);
  border-left: 1px solid var(--line);
  transition: transform 0.2s ease;
}
.sheet-head {
  position: sticky;
  top: 0;
  z-index: 2;
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 8px;
  padding: 12px 16px;
  background: var(--cream);
  border-bottom: 1px solid var(--line);
}
.eyebrow {
  display: flex;
  align-items: center;
  gap: 5px;
  font-size: 10px;
  font-weight: 700;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--teal);
}
.sheet-head h2 { margin: 3px 0 0; font-family: var(--display); font-size: 17px; line-height: 1.2; }
.sheet-close { display: none; }
.sheet-body { display: flex; flex-direction: column; gap: 16px; padding: 14px 16px 20px; }
.current-line {
  border: 1px solid rgba(28, 42, 46, 0.15);
  border-radius: 16px;
  background: rgba(255, 255, 255, 0.82);
  padding: 12px;
  box-shadow: 0 6px 18px -14px rgba(20, 55, 51, 0.5);
}
.current-line-head { display: flex; align-items: center; justify-content: space-between; gap: 8px; margin-bottom: 7px; }
.current-line .eyebrow { color: var(--soft); letter-spacing: 0.08em; }
.cl-row-head { display: flex; align-items: center; flex-wrap: wrap; gap: 6px; }
.cl-title { font-family: var(--display); font-size: 17px; font-weight: 700; }
.chip { border-radius: 5px; background: rgba(28, 42, 46, 0.07); padding: 2px 6px; font-size: 9.5px; font-weight: 800; color: var(--soft); }
.cl-dir { font-size: 12px; color: var(--soft); }
.cl-text { margin: 7px 0 0; font-size: 12.5px; line-height: 1.5; font-weight: 600; color: var(--ink); overflow-wrap: anywhere; }
.cl-prod { margin: 5px 0 0; font-size: 10.5px; color: var(--soft); }
.cl-empty { margin: 0; font-size: 11px; line-height: 1.5; color: var(--soft); }
.section-title {
  margin: 0 0 8px;
  font-size: 10px;
  letter-spacing: 0.1em;
  text-transform: uppercase;
  color: var(--soft);
  font-weight: 700;
}
.legend-list { display: flex; flex-direction: column; gap: 5px; }
.legend-item {
  display: flex;
  align-items: center;
  gap: 8px;
  border: 1px solid var(--line);
  border-radius: 12px;
  background: rgba(255, 255, 255, 0.62);
  padding: 5px 8px;
}
.swatch {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 24px;
  height: 24px;
  flex-shrink: 0;
  border-radius: 7px;
  font-size: 10px;
  font-weight: 800;
  box-shadow: inset 0 0 0 1px rgba(0, 0, 0, 0.12);
}
.legend-name { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 11.5px; font-weight: 600; }
.legend-code {
  flex-shrink: 0;
  border-radius: 5px;
  background: rgba(28, 42, 46, 0.07);
  padding: 2px 5px;
  font-family: var(--mono);
  font-size: 9.5px;
  font-weight: 700;
  color: var(--soft);
}
.legend-count { flex-shrink: 0; font-size: 10.5px; font-weight: 700; color: var(--soft); font-variant-numeric: tabular-nums; }
.rows-list { display: flex; flex-direction: column; gap: 3px; }
.row-item {
  display: flex;
  align-items: flex-start;
  gap: 8px;
  width: 100%;
  text-align: left;
  border: 1px solid transparent;
  border-radius: 12px;
  background: transparent;
  padding: 5px 6px;
  color: var(--ink);
  transition: background 0.15s, border-color 0.15s;
}
.row-item:hover { background: rgba(255, 255, 255, 0.7); border-color: var(--line); }
.row-item.active { background: #fff; border-color: var(--ink); box-shadow: 0 5px 14px -12px rgba(20, 55, 51, 0.5); }
.row-index {
  width: 24px;
  flex-shrink: 0;
  text-align: right;
  padding-top: 1px;
  font-family: var(--mono);
  font-size: 10px;
  line-height: 1.5;
  color: var(--soft);
}
.row-body { min-width: 0; flex: 1; display: flex; flex-direction: column; gap: 1px; }
.row-label { font-size: 9.5px; font-weight: 700; color: var(--soft); }
.row-text { font-size: 11px; line-height: 1.4; font-weight: 600; color: var(--ink); overflow-wrap: anywhere; }
.notes-list { margin: 0; padding-left: 17px; display: flex; flex-direction: column; gap: 4px; font-size: 10.5px; line-height: 1.45; color: var(--soft); }
.sheet-backdrop { display: none; }

@media (min-width: 1181px) {
  .sheet-toggle { display: none; }
  .sheet-close { display: none; }
}
@media (max-width: 1180px) {
  .sheet {
    position: fixed;
    top: 0;
    right: 0;
    bottom: 0;
    z-index: 30;
    width: min(360px, 92vw);
    box-shadow: -18px 0 40px -24px rgba(20, 35, 40, 0.5);
    transform: translateX(100%);
  }
  .sheet.open { transform: translateX(0); }
  .sheet-close { display: inline-flex; }
  .sheet-backdrop {
    display: none;
    position: fixed;
    inset: 0;
    z-index: 25;
    background: rgba(20, 35, 40, 0.25);
    backdrop-filter: blur(1px);
  }
  .sheet-backdrop.open { display: block; }
}
@media (max-width: 860px) {
  .layout { flex-direction: column; }
  .sidebar {
    width: 100%;
    max-height: 39vh;
    padding: 11px;
    gap: 9px;
    border-right: 0;
    border-bottom: 1px solid var(--line);
  }
  .stat-grid { display: none; }
  .workspace { min-height: 45vh; }
  .brand-text { display: none; }
  .header-progress .progress-track { width: 64px; }
  .status-pill { display: none; }
  .topbar { gap: 8px; padding: 7px 10px; }
  h1 { font-size: 16px; }
  .toolbar { padding: 7px 9px; }
  .statusbar { height: 28px; padding: 0 9px; }
  .statusbar span:last-child { display: none; }
  .canvas-wrap { padding: 14px; }
}
@media (max-width: 520px) {
  .title-block { min-width: 90px; }
  .header-progress { display: none; }
  .sheet-toggle { padding: 6px 8px; font-size: 10.5px; }
  .brand-mark { width: 28px; height: 28px; font-size: 14px; }
}
`;

const SCRIPT = String.raw`
(function () {
  'use strict';
  var dataEl = document.getElementById('stitchgrid-data');
  if (!dataEl) return;
  var payload;
  try { payload = JSON.parse(dataEl.textContent || ''); } catch (err) { return; }
  var doc = payload.chart;
  var ins = payload.instructions;
  if (!doc || !ins) return;

  var STORAGE_KEY = 'stitchgrid:offline-progress:' + doc.id;
  var BG = '#fbfaf7';

  function el(id) { return document.getElementById(id); }

  function maxCursorFor(width, height, direction) {
    if (direction === 'row') return Math.max(1, height);
    if (direction === 'column') return Math.max(1, width);
    return Math.max(1, width + height - 1);
  }
  function lineIndexForCell(row, col, width, height, direction, start) {
    if (direction === 'row') return start === 'start' ? row : height - row + 1;
    if (direction === 'column') return start === 'start' ? col : width - col + 1;
    return start === 'start' ? row + col - 1 : height + width - row - col + 1;
  }
  function cellOnLine(row, col, direction, start, cursor) {
    return lineIndexForCell(row, col, doc.width, doc.height, direction, start) === cursor;
  }
  function shouldDimCell(row, col, direction, start, cursor, dim) {
    if (dim === 'none') return false;
    var line = lineIndexForCell(row, col, doc.width, doc.height, direction, start);
    if (dim === 'except-current') return line !== cursor;
    if (dim === 'done') return line < cursor;
    return line > cursor;
  }
  function cellKey(row, col) { return row + ',' + col; }
  function cursorLabel(direction, cursor, start) {
    var from = direction === 'row'
      ? (start === 'start' ? 'top' : 'bottom')
      : direction === 'column'
        ? (start === 'start' ? 'left' : 'right')
        : (start === 'start' ? 'top-left' : 'bottom-right');
    var noun = direction === 'row' ? 'Row' : direction === 'column' ? 'Column' : 'Diagonal';
    return noun + ' ' + cursor + ' \u00b7 from ' + from;
  }
  function contrastText(hex) {
    var m = /^#?([0-9a-f]{6})$/i.exec(hex);
    if (!m) return '#111827';
    var n = parseInt(m[1], 16);
    var r = ((n >> 16) & 255) / 255;
    var g = ((n >> 8) & 255) / 255;
    var b = (n & 255) / 255;
    var lum = 0.2126 * r + 0.7152 * g + 0.0722 * b;
    return lum > 0.62 ? '#111827' : '#ffffff';
  }
  function formatCm(value) {
    var rounded = Math.round(value * 100) / 100;
    if (Math.floor(rounded) === rounded) return String(rounded);
    return rounded.toFixed(2).replace(/0+$/, '').replace(/\.$/, '');
  }
  function defaultProgress() {
    return { direction: 'row', cursor: 1, start: 'start', dim: 'except-current', brightness: 0.45, done: [] };
  }
  function normalizeProgress(raw) {
    var p = defaultProgress();
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return p;
    if (['row', 'column', 'diagonal'].indexOf(raw.direction) >= 0) p.direction = raw.direction;
    if (raw.start === 'end') p.start = 'end';
    if (['done', 'todo', 'except-current', 'none'].indexOf(raw.dim) >= 0) p.dim = raw.dim;
    var b = Number(raw.brightness);
    if (isFinite(b)) p.brightness = Math.max(0.15, Math.min(0.75, b));
    var max = maxCursorFor(doc.width, doc.height, p.direction);
    var c = Math.floor(Number(raw.cursor));
    if (isFinite(c)) p.cursor = Math.max(1, Math.min(max, c));
    var seen = Object.create(null);
    var done = [];
    if (Array.isArray(raw.done)) {
      for (var i = 0; i < raw.done.length; i++) {
        var entry = raw.done[i];
        if (typeof entry !== 'string') continue;
        var m = /^(\d+),(\d+)$/.exec(entry);
        if (!m) continue;
        var rr = Number(m[1]);
        var cc = Number(m[2]);
        if (rr < 1 || rr > doc.height || cc < 1 || cc > doc.width) continue;
        var key = rr + ',' + cc;
        if (seen[key]) continue;
        seen[key] = true;
        done.push(key);
        if (done.length >= 100000) break;
      }
    }
    p.done = done;
    return p;
  }
  function storageAvailable() {
    try {
      var k = '__stitchgrid_offline_test__';
      window.localStorage.setItem(k, '1');
      window.localStorage.removeItem(k);
      return true;
    } catch (err) { return false; }
  }
  function readStore() {
    try {
      var raw = window.localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (err) { return null; }
  }
  function writeStore(value) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(value));
      return true;
    } catch (err) { return false; }
  }

  var saved = readStore();
  var progress = normalizeProgress(saved || payload.initialProgress || defaultProgress());
  var doneSet = new Set(progress.done);
  var state = { cellSize: 26, showSymbols: true, sheetOpen: false };
  var storageOk = storageAvailable();

  var canvas = el('chart-canvas');
  var scrollEl = el('canvas-scroll');
  var ctx = canvas.getContext('2d');
  var sheetEl = el('sheet');
  var backdrop = el('sheet-backdrop');
  var toggleSheetBtn = el('btn-toggle-sheet');
  var hover = null;
  var drag = null;
  var saveTimer = null;
  var rowButtons = Object.create(null);

  document.title = doc.title + ' \u2014 StitchGrid offline';
  el('chart-title').textContent = doc.title;
  el('sheet-title').textContent = doc.title;
  var subtitleParts = [
    ins.craftName,
    doc.width + '\u00d7' + doc.height,
    ins.totalStitches + ' stitches',
    ins.colorsUsed + ' colors'
  ];
  if (ins.finishedSize) {
    subtitleParts.push(formatCm(ins.finishedSize.widthCm) + ' \u00d7 ' + formatCm(ins.finishedSize.heightCm) + ' cm');
  }
  el('chart-subtitle').textContent = subtitleParts.join(' \u00b7 ');
  el('stat-grid').textContent = doc.width + '\u00d7' + doc.height;
  el('stat-colors').textContent = String(ins.colorsUsed);
  el('footer-right').textContent = ins.totalStitches + ' stitches \u00b7 ' + ins.colorsUsed + ' colors \u00b7 v' + doc.version;

  function setStatus(text, tone) {
    var node = el('save-status');
    node.textContent = text;
    node.className = 'status-pill' + (tone ? ' ' + tone : '');
  }
  function saveNow() {
    if (saveTimer) {
      clearTimeout(saveTimer);
      saveTimer = null;
    }
    var ok = writeStore(progress);
    if (ok) setStatus('Saved on this device', 'ok');
    else {
      storageOk = false;
      setStatus('Storage unavailable', 'warn');
    }
  }
  function scheduleSave() {
    setStatus('Saving\u2026', '');
    if (saveTimer) clearTimeout(saveTimer);
    saveTimer = setTimeout(saveNow, 140);
  }
  function flushSave() {
    if (saveTimer) saveNow();
  }
  window.addEventListener('pagehide', flushSave);
  window.addEventListener('beforeunload', flushSave);
  if (saved) setStatus('Progress restored', 'ok');
  else setStatus(storageOk ? 'Ready offline' : 'Storage unavailable', storageOk ? 'ok' : 'warn');

  function markedCount() {
    var count = 0;
    doneSet.forEach(function (key) {
      var m = /^(\d+),(\d+)$/.exec(key);
      if (!m) return;
      var r = Number(m[1]) - 1;
      var c = Number(m[2]) - 1;
      var row = doc.cells[r];
      var v = row ? row[c] : -1;
      if (v >= 0 && v < doc.palette.length) count++;
    });
    return count;
  }

  function setSheet(open) {
    state.sheetOpen = open;
    sheetEl.classList.toggle('open', open);
    backdrop.classList.toggle('open', open);
    toggleSheetBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
  }

  function currentWrittenRowFor() {
    if (!ins) return null;
    if (ins.pattern.mode === 'c2c') {
      if (progress.direction === 'diagonal') {
        return ins.rows.filter(function (r) { return r.row === progress.cursor; })[0] || null;
      }
      return null;
    }
    if (progress.direction !== 'row') return null;
    var writtenRow = progress.start === 'start' ? doc.height - progress.cursor + 1 : progress.cursor;
    return ins.rows.filter(function (r) { return r.row === writtenRow; })[0] || null;
  }

  function jumpToWrittenRow(rowNumber) {
    if (ins.pattern.mode === 'c2c') {
      progress.direction = 'diagonal';
      var maxDiag = maxCursorFor(doc.width, doc.height, 'diagonal');
      progress.cursor = Math.max(1, Math.min(maxDiag, rowNumber));
    } else {
      var cursor = progress.start === 'start' ? doc.height - rowNumber + 1 : rowNumber;
      progress.direction = 'row';
      progress.cursor = Math.max(1, Math.min(doc.height, cursor));
    }
    afterProgressChange(true);
  }

  // Build the static legend and written-row list once.
  el('legend-title').textContent = ins.stitchAware ? 'Stitch key' : 'Color legend';
  var legendList = el('legend-list');
  if (!ins.colors.length) {
    var emptyLegend = document.createElement('p');
    emptyLegend.className = 'hint';
    emptyLegend.textContent = 'No stitches yet.';
    legendList.appendChild(emptyLegend);
  }
  ins.colors.forEach(function (color) {
    var item = document.createElement('div');
    item.className = 'legend-item';
    var sw = document.createElement('span');
    sw.className = 'swatch';
    sw.style.backgroundColor = color.hex;
    sw.style.color = contrastText(color.hex);
    sw.textContent = color.symbol;
    item.appendChild(sw);
    var name = document.createElement('span');
    name.className = 'legend-name';
    name.textContent = color.name;
    item.appendChild(name);
    if (color.stitch && color.stitch.code) {
      var code = document.createElement('span');
      code.className = 'legend-code';
      code.textContent = color.stitch.code;
      item.appendChild(code);
    }
    var count = document.createElement('span');
    count.className = 'legend-count';
    count.textContent = String(color.count);
    item.appendChild(count);
    legendList.appendChild(item);
  });

  el('rows-title').textContent = ins.stitchAware ? 'Written rows' : 'All rows';
  var rowsList = el('rows-list');
  ins.rows.forEach(function (row) {
    var btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'row-item';
    btn.setAttribute('data-row', String(row.row));
    var index = document.createElement('span');
    index.className = 'row-index';
    index.textContent = String(row.row);
    btn.appendChild(index);
    var body = document.createElement('span');
    body.className = 'row-body';
    var label = document.createElement('span');
    label.className = 'row-label';
    label.textContent = row.label || ('Row ' + row.row);
    body.appendChild(label);
    var txt = document.createElement('span');
    txt.className = 'row-text';
    txt.textContent = row.text;
    body.appendChild(txt);
    btn.appendChild(body);
    btn.addEventListener('click', function () { jumpToWrittenRow(row.row); });
    rowButtons[row.row] = btn;
    rowsList.appendChild(btn);
  });

  var notesList = el('notes-list');
  if (Array.isArray(ins.notes) && ins.notes.length) {
    ins.notes.forEach(function (note) {
      var li = document.createElement('li');
      li.textContent = note;
      notesList.appendChild(li);
    });
  } else {
    el('notes-section').style.display = 'none';
  }

  function renderCurrentRow() {
    el('cl-cursor').textContent = cursorLabel(progress.direction, progress.cursor, progress.start);
    var body = el('cl-body');
    while (body.firstChild) body.removeChild(body.firstChild);
    var row = currentWrittenRowFor();
    if (row) {
      var head = document.createElement('div');
      head.className = 'cl-row-head';
      var title = document.createElement('span');
      title.className = 'cl-title';
      title.textContent = row.label || ('Row ' + row.row);
      head.appendChild(title);
      if (row.side) {
        var side = document.createElement('span');
        side.className = 'chip';
        side.textContent = row.side;
        head.appendChild(side);
      }
      if (row.direction) {
        var dir = document.createElement('span');
        dir.className = 'cl-dir';
        dir.textContent = row.direction === 'rtl' ? '\u2190' : '\u2192';
        head.appendChild(dir);
      }
      body.appendChild(head);
      var p = document.createElement('p');
      p.className = 'cl-text';
      p.textContent = row.text;
      body.appendChild(p);
      if (row.produced !== undefined) {
        var prod = document.createElement('p');
        prod.className = 'cl-prod';
        prod.textContent = (row.used !== undefined ? row.used : row.stitches) + ' used \u2192 ' + row.produced + ' produced';
        body.appendChild(prod);
      }
    } else {
      var empty = document.createElement('p');
      empty.className = 'cl-empty';
      empty.textContent = progress.direction === 'row' || ins.pattern.mode === 'c2c'
        ? 'Switch to Row / Diagonal cursor mode to highlight the written row for the current cursor.'
        : 'The written instruction for this line is shown in the full list below. Columns and diagonal cursors work directly on the chart.';
      body.appendChild(empty);
    }
    var activeRow = row ? row.row : null;
    Object.keys(rowButtons).forEach(function (key) {
      var btn = rowButtons[key];
      var isActive = activeRow !== null && Number(key) === activeRow;
      btn.classList.toggle('active', isActive);
      if (isActive) btn.setAttribute('aria-current', 'true');
      else btn.removeAttribute('aria-current');
    });
  }

  function syncControls() {
    var maxCursor = maxCursorFor(doc.width, doc.height, progress.direction);
    var label = cursorLabel(progress.direction, progress.cursor, progress.start);
    el('cursor-label').textContent = label;
    el('cursor-count').textContent = progress.cursor + '/' + maxCursor;
    var input = el('cursor-input');
    input.max = String(maxCursor);
    input.value = String(progress.cursor);
    el('btn-prev').disabled = progress.cursor <= 1;
    el('btn-next').disabled = progress.cursor >= maxCursor;

    var startLabels = progress.direction === 'row'
      ? ['Top', 'Bottom']
      : progress.direction === 'column'
        ? ['Left', 'Right']
        : ['Top-left', 'Bottom-right'];
    el('start-start').textContent = startLabels[0];
    el('start-end').textContent = startLabels[1];
    el('start-start').setAttribute('aria-pressed', progress.start === 'start' ? 'true' : 'false');
    el('start-end').setAttribute('aria-pressed', progress.start === 'end' ? 'true' : 'false');
    el('start-hint').textContent = progress.start === 'start' ? startLabels[0] : startLabels[1];

    var dirBtns = document.querySelectorAll('[data-direction]');
    for (var i = 0; i < dirBtns.length; i++) {
      var dirBtn = dirBtns[i];
      var dirActive = dirBtn.getAttribute('data-direction') === progress.direction;
      dirBtn.classList.toggle('active', dirActive);
      dirBtn.setAttribute('aria-pressed', dirActive ? 'true' : 'false');
    }
    var dimBtns = document.querySelectorAll('[data-dim]');
    for (var j = 0; j < dimBtns.length; j++) {
      var dimBtn = dimBtns[j];
      var dimActive = dimBtn.getAttribute('data-dim') === progress.dim;
      dimBtn.classList.toggle('active', dimActive);
      dimBtn.setAttribute('aria-pressed', dimActive ? 'true' : 'false');
    }
    var range = el('brightness-range');
    range.value = String(progress.brightness);
    range.disabled = progress.dim === 'none';
    el('brightness-value').textContent = Math.round(progress.brightness * 100) + '%';
    el('brightness-label').classList.toggle('disabled', progress.dim === 'none');

    var marked = markedCount();
    var percent = ins.totalStitches > 0 ? Math.round((marked / ins.totalStitches) * 100) : 0;
    el('progress-percent').textContent = percent + '%';
    el('follow-percent').textContent = percent + '%';
    el('progress-bar').style.width = percent + '%';
    el('marked-count').textContent = marked + '/' + ins.totalStitches;
    el('marked-done').textContent = marked + ' done';
    el('btn-clear-marks').disabled = doneSet.size === 0;

    el('cell-size-readout').textContent = Math.round(state.cellSize) + 'px';
    var symBtn = el('btn-symbols');
    symBtn.classList.toggle('active', state.showSymbols);
    symBtn.setAttribute('aria-pressed', state.showSymbols ? 'true' : 'false');
    el('footer-left').textContent = label + ' \u00b7 tap / drag on stitches to mark them done \u00b7 arrows move the cursor';
  }

  function redraw() {
    var cs = state.cellSize;
    var dpr = Math.min(window.devicePixelRatio || 1, 2);
    var cssW = doc.width * cs;
    var cssH = doc.height * cs;
    var targetW = Math.round(cssW * dpr);
    var targetH = Math.round(cssH * dpr);
    if (canvas.width !== targetW || canvas.height !== targetH) {
      canvas.width = targetW;
      canvas.height = targetH;
    }
    canvas.style.width = cssW + 'px';
    canvas.style.height = cssH + 'px';
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.clearRect(0, 0, cssW, cssH);
    ctx.fillStyle = BG;
    ctx.fillRect(0, 0, cssW, cssH);

    var r, c, idx, x, y;
    for (r = 0; r < doc.height; r++) {
      var rowCells = doc.cells[r] || [];
      for (c = 0; c < doc.width; c++) {
        idx = rowCells[c];
        if (idx === undefined || idx < 0 || idx >= doc.palette.length) continue;
        ctx.fillStyle = doc.palette[idx].hex;
        ctx.fillRect(c * cs, r * cs, cs, cs);
      }
    }

    ctx.fillStyle = 'rgba(245,201,91,0.24)';
    for (r = 1; r <= doc.height; r++) {
      for (c = 1; c <= doc.width; c++) {
        if (!cellOnLine(r, c, progress.direction, progress.start, progress.cursor)) continue;
        ctx.fillRect((c - 1) * cs, (r - 1) * cs, cs, cs);
      }
    }

    if (progress.dim !== 'none') {
      ctx.fillStyle = 'rgba(20,35,40,' + progress.brightness.toFixed(3) + ')';
      for (r = 1; r <= doc.height; r++) {
        for (c = 1; c <= doc.width; c++) {
          if (!shouldDimCell(r, c, progress.direction, progress.start, progress.cursor, progress.dim)) continue;
          ctx.fillRect((c - 1) * cs, (r - 1) * cs, cs, cs);
        }
      }
    }

    if (cs >= 4) {
      ctx.lineWidth = Math.max(0.5, cs / 38);
      for (var i = 1; i < doc.width; i++) {
        var bold = i % 10 === 0;
        var mid = i % 5 === 0;
        ctx.strokeStyle = 'rgba(29,43,47,' + (bold ? 0.34 : mid ? 0.18 : 0.07) + ')';
        ctx.beginPath();
        ctx.moveTo(i * cs, 0);
        ctx.lineTo(i * cs, cssH);
        ctx.stroke();
      }
      for (var j = 1; j < doc.height; j++) {
        var boldRow = j % 10 === 0;
        var midRow = j % 5 === 0;
        ctx.strokeStyle = 'rgba(29,43,47,' + (boldRow ? 0.34 : midRow ? 0.18 : 0.07) + ')';
        ctx.beginPath();
        ctx.moveTo(0, j * cs);
        ctx.lineTo(cssW, j * cs);
        ctx.stroke();
      }
    }
    ctx.strokeStyle = 'rgba(29,43,47,0.6)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(0.75, 0.75, Math.max(0, cssW - 1.5), Math.max(0, cssH - 1.5));

    if (cs >= 3) {
      ctx.save();
      ctx.strokeStyle = '#e0603c';
      ctx.lineWidth = Math.max(1.5, Math.min(3, cs * 0.12));
      ctx.setLineDash([Math.max(4, cs * 0.4), Math.max(3, cs * 0.25)]);
      for (r = 1; r <= doc.height; r++) {
        for (c = 1; c <= doc.width; c++) {
          if (!cellOnLine(r, c, progress.direction, progress.start, progress.cursor)) continue;
          ctx.strokeRect((c - 1) * cs + 1, (r - 1) * cs + 1, Math.max(0, cs - 2), Math.max(0, cs - 2));
        }
      }
      ctx.restore();
    }

    if (state.showSymbols && cs >= 12) {
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '700 ' + Math.max(8, Math.floor(cs * 0.48)) + 'px "DM Sans", "Avenir Next", system-ui, sans-serif';
      for (r = 0; r < doc.height; r++) {
        var symRow = doc.cells[r] || [];
        for (c = 0; c < doc.width; c++) {
          idx = symRow[c];
          if (idx === undefined || idx < 0 || idx >= doc.palette.length) continue;
          var color = doc.palette[idx];
          ctx.fillStyle = contrastText(color.hex);
          ctx.fillText(color.symbol, c * cs + cs / 2, r * cs + cs / 2 + 1);
        }
      }
    }

    if (cs >= 6) {
      doneSet.forEach(function (key) {
        var m = /^(\d+),(\d+)$/.exec(key);
        if (!m) return;
        var rr = Number(m[1]);
        var cc = Number(m[2]);
        if (rr < 1 || rr > doc.height || cc < 1 || cc > doc.width) return;
        var doneRow = doc.cells[rr - 1];
        var v = doneRow ? doneRow[cc - 1] : -1;
        if (v === undefined || v < 0 || v >= doc.palette.length) return;
        var xx = (cc - 1) * cs;
        var yy = (rr - 1) * cs;
        ctx.fillStyle = 'rgba(20,55,51,0.34)';
        ctx.fillRect(xx, yy, cs, cs);
        ctx.strokeStyle = '#fffcf5';
        ctx.lineWidth = Math.max(1.6, cs * 0.11);
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        ctx.moveTo(xx + cs * 0.28, yy + cs * 0.52);
        ctx.lineTo(xx + cs * 0.44, yy + cs * 0.68);
        ctx.lineTo(xx + cs * 0.74, yy + cs * 0.32);
        ctx.stroke();
      });
    }

    if (hover && hover.row >= 1 && hover.row <= doc.height && hover.col >= 1 && hover.col <= doc.width) {
      var hx = (hover.col - 1) * cs;
      var hy = (hover.row - 1) * cs;
      ctx.strokeStyle = 'rgba(255,255,255,0.95)';
      ctx.lineWidth = 3;
      ctx.strokeRect(hx + 1.5, hy + 1.5, Math.max(0, cs - 3), Math.max(0, cs - 3));
      ctx.strokeStyle = 'rgba(29,43,47,0.8)';
      ctx.lineWidth = 1.25;
      ctx.strokeRect(hx + 1.5, hy + 1.5, Math.max(0, cs - 3), Math.max(0, cs - 3));
    }
  }

  function toggleCell(row, col) {
    var rowCells = doc.cells[row - 1];
    var idx = rowCells ? rowCells[col - 1] : -1;
    if (idx === undefined || idx < 0 || idx >= doc.palette.length) return;
    var key = cellKey(row, col);
    if (doneSet.has(key)) doneSet.delete(key);
    else doneSet.add(key);
    progress.done = Array.from(doneSet);
    scheduleSave();
    syncControls();
    redraw();
  }

  function afterProgressChange(shouldScroll) {
    scheduleSave();
    syncControls();
    renderCurrentRow();
    redraw();
    if (shouldScroll) window.requestAnimationFrame(scrollCursorIntoView);
  }

  function setCursor(next) {
    var max = maxCursorFor(doc.width, doc.height, progress.direction);
    var value = Math.round(next);
    if (!isFinite(value)) value = progress.cursor;
    value = Math.max(1, Math.min(max, value));
    if (value === progress.cursor) return;
    progress.cursor = value;
    afterProgressChange(true);
  }

  function changeDirection(direction) {
    if (direction === progress.direction) return;
    progress.direction = direction;
    var max = maxCursorFor(doc.width, doc.height, direction);
    progress.cursor = Math.max(1, Math.min(max, progress.cursor));
    afterProgressChange(true);
  }

  function scrollCursorIntoView() {
    var cs = state.cellSize;
    var canvasRect = canvas.getBoundingClientRect();
    var scrollRect = scrollEl.getBoundingClientRect();
    if (!canvasRect.width || !scrollRect.width) return;
    var offsetLeft = canvasRect.left - scrollRect.left + scrollEl.scrollLeft;
    var offsetTop = canvasRect.top - scrollRect.top + scrollEl.scrollTop;
    var left = scrollEl.scrollLeft;
    var top = scrollEl.scrollTop;
    if (progress.direction === 'row') {
      var r = progress.start === 'start' ? progress.cursor : doc.height - progress.cursor + 1;
      top = offsetTop + (r - 1) * cs + cs / 2 - scrollEl.clientHeight / 2;
    } else if (progress.direction === 'column') {
      var c = progress.start === 'start' ? progress.cursor : doc.width - progress.cursor + 1;
      left = offsetLeft + (c - 1) * cs + cs / 2 - scrollEl.clientWidth / 2;
    } else {
      var minX = Infinity;
      var maxX = -Infinity;
      var minY = Infinity;
      var maxY = -Infinity;
      for (var rr = 1; rr <= doc.height; rr++) {
        for (var cc = 1; cc <= doc.width; cc++) {
          if (!cellOnLine(rr, cc, progress.direction, progress.start, progress.cursor)) continue;
          if ((cc - 1) * cs < minX) minX = (cc - 1) * cs;
          if (cc * cs > maxX) maxX = cc * cs;
          if ((rr - 1) * cs < minY) minY = (rr - 1) * cs;
          if (rr * cs > maxY) maxY = rr * cs;
        }
      }
      if (!isFinite(minX)) return;
      left = offsetLeft + (minX + maxX) / 2 - scrollEl.clientWidth / 2;
      top = offsetTop + (minY + maxY) / 2 - scrollEl.clientHeight / 2;
    }
    var maxLeft = Math.max(0, scrollEl.scrollWidth - scrollEl.clientWidth);
    var maxTop = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
    left = Math.max(0, Math.min(maxLeft, left));
    top = Math.max(0, Math.min(maxTop, top));
    if (scrollEl.scrollTo) scrollEl.scrollTo({ left: left, top: top, behavior: 'smooth' });
    else {
      scrollEl.scrollLeft = left;
      scrollEl.scrollTop = top;
    }
  }

  function fitToView() {
    var w = scrollEl.clientWidth - 48;
    var h = scrollEl.clientHeight - 48;
    if (w <= 0 || h <= 0) return;
    var cs = Math.min(w / doc.width, h / doc.height);
    if (!isFinite(cs)) return;
    state.cellSize = Math.max(4, Math.min(56, Math.round(cs * 100) / 100));
    syncControls();
    redraw();
  }

  function cellFromEvent(e) {
    var rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return null;
    var x = ((e.clientX - rect.left) / rect.width) * doc.width;
    var y = ((e.clientY - rect.top) / rect.height) * doc.height;
    if (x < 0 || y < 0 || x >= doc.width || y >= doc.height) return null;
    return { row: Math.floor(y) + 1, col: Math.floor(x) + 1 };
  }

  el('btn-prev').addEventListener('click', function () { setCursor(progress.cursor - 1); });
  el('btn-next').addEventListener('click', function () { setCursor(progress.cursor + 1); });
  el('cursor-input').addEventListener('change', function (e) {
    var value = Number(e.target.value);
    if (!isFinite(value)) value = progress.cursor;
    setCursor(value);
    e.target.value = String(progress.cursor);
  });
  el('start-start').addEventListener('click', function () {
    if (progress.start === 'start') return;
    progress.start = 'start';
    afterProgressChange(true);
  });
  el('start-end').addEventListener('click', function () {
    if (progress.start === 'end') return;
    progress.start = 'end';
    afterProgressChange(true);
  });
  document.querySelectorAll('[data-direction]').forEach(function (btn) {
    btn.addEventListener('click', function () { changeDirection(btn.getAttribute('data-direction')); });
  });
  document.querySelectorAll('[data-dim]').forEach(function (btn) {
    btn.addEventListener('click', function () {
      var value = btn.getAttribute('data-dim');
      if (value === progress.dim) return;
      progress.dim = value;
      scheduleSave();
      syncControls();
      redraw();
    });
  });
  el('brightness-range').addEventListener('input', function (e) {
    var value = Number(e.target.value);
    if (!isFinite(value)) return;
    progress.brightness = Math.max(0.15, Math.min(0.75, value));
    scheduleSave();
    syncControls();
    redraw();
  });
  el('btn-clear-marks').addEventListener('click', function () {
    if (doneSet.size === 0) return;
    doneSet.clear();
    progress.done = [];
    saveNow();
    syncControls();
    redraw();
  });
  el('btn-reset-progress').addEventListener('click', function () {
    progress.direction = 'row';
    progress.cursor = 1;
    progress.start = 'start';
    progress.dim = 'except-current';
    progress.brightness = 0.45;
    progress.done = [];
    doneSet.clear();
    saveNow();
    syncControls();
    renderCurrentRow();
    redraw();
    window.requestAnimationFrame(scrollCursorIntoView);
  });

  el('btn-zoom-out').addEventListener('click', function () {
    var s = state.cellSize;
    state.cellSize = Math.max(4, Math.round((s - (s > 12 ? 2 : 1)) * 100) / 100);
    syncControls();
    redraw();
    window.requestAnimationFrame(scrollCursorIntoView);
  });
  el('btn-zoom-in').addEventListener('click', function () {
    var s = state.cellSize;
    state.cellSize = Math.min(72, Math.round((s + (s >= 12 ? 2 : 1)) * 100) / 100);
    syncControls();
    redraw();
    window.requestAnimationFrame(scrollCursorIntoView);
  });
  el('btn-fit').addEventListener('click', fitToView);
  el('btn-symbols').addEventListener('click', function () {
    state.showSymbols = !state.showSymbols;
    syncControls();
    redraw();
  });

  toggleSheetBtn.addEventListener('click', function () { setSheet(!state.sheetOpen); });
  el('btn-close-sheet').addEventListener('click', function () { setSheet(false); });
  backdrop.addEventListener('click', function () { setSheet(false); });

  window.addEventListener('keydown', function (e) {
    var target = e.target;
    var tag = target && target.tagName ? String(target.tagName).toUpperCase() : '';
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    if (e.key === 'Escape' && state.sheetOpen) {
      setSheet(false);
      return;
    }
    if (e.key === 'ArrowRight' || e.key === 'ArrowDown') {
      e.preventDefault();
      setCursor(progress.cursor + 1);
    } else if (e.key === 'ArrowLeft' || e.key === 'ArrowUp') {
      e.preventDefault();
      setCursor(progress.cursor - 1);
    } else if (e.key === 'Home') {
      e.preventDefault();
      setCursor(1);
    } else if (e.key === 'End') {
      e.preventDefault();
      setCursor(maxCursorFor(doc.width, doc.height, progress.direction));
    }
  });

  canvas.addEventListener('pointerdown', function (e) {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    var cell = cellFromEvent(e);
    if (!cell) return;
    try { canvas.setPointerCapture(e.pointerId); } catch (err) {}
    drag = { visited: Object.create(null), pointerId: e.pointerId };
    drag.visited[cellKey(cell.row, cell.col)] = true;
    toggleCell(cell.row, cell.col);
  });
  canvas.addEventListener('pointermove', function (e) {
    var cell = cellFromEvent(e);
    var prev = hover;
    hover = cell;
    var changed = (prev ? 1 : 0) !== (cell ? 1 : 0) || Boolean(prev && cell && (prev.row !== cell.row || prev.col !== cell.col));
    if (changed) redraw();
    if (!drag || drag.pointerId !== e.pointerId || !cell) return;
    var key = cellKey(cell.row, cell.col);
    if (drag.visited[key]) return;
    drag.visited[key] = true;
    toggleCell(cell.row, cell.col);
  });
  canvas.addEventListener('pointerup', function (e) {
    if (drag && drag.pointerId === e.pointerId) drag = null;
  });
  canvas.addEventListener('pointercancel', function () { drag = null; });
  canvas.addEventListener('pointerleave', function () {
    if (drag) return;
    if (hover) {
      hover = null;
      redraw();
    }
  });

  setSheet(false);
  syncControls();
  renderCurrentRow();
  redraw();
  window.requestAnimationFrame(fitToView);
})();
`;

/**
 * Render a chart as a single self-contained, offline HTML document.
 *
 * The file embeds the full chart grid, color/stitch legend, written pattern sheet
 * and an interactive Make mode (cursor, dimming, tap/drag progress that persists
 * in localStorage). It makes no network requests and works when opened from
 * `file://` — no server, account or internet connection is required.
 */
export function renderChartOfflineHTML(doc: ChartDoc, opts: OfflineChartOptions = {}): string {
  const instructions = generateInstructions(doc);
  const initialProgress = opts.initialProgress
    ? normalizeProgress(opts.initialProgress, (direction) => maxCursorForGrid(doc.width, doc.height, direction))
    : null;
  const payload = {
    chart: {
      id: doc.id,
      title: doc.title,
      craft: doc.craft,
      width: doc.width,
      height: doc.height,
      palette: doc.palette,
      cells: doc.cells,
      version: doc.version,
      gauge: doc.gauge ?? null,
      pattern: doc.pattern ?? null,
    },
    instructions,
    ...(initialProgress ? { initialProgress } : {}),
  };
  const title = escHtml(doc.title);

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="color-scheme" content="light">
<title>${title} — StitchGrid offline</title>
<style>${CSS}</style>
</head>
<body>
<div id="app">
  <header class="topbar">
    <div class="brand">
      <span class="brand-mark" aria-hidden="true">🧵</span>
      <div class="brand-text">
        <div class="brand-name">StitchGrid</div>
        <div class="brand-sub">Offline pattern</div>
      </div>
    </div>
    <div class="title-block">
      <h1 id="chart-title"></h1>
      <div id="chart-subtitle" class="subtitle"></div>
    </div>
    <div class="header-progress" aria-label="Progress">
      <div class="progress-track"><div id="progress-bar" class="progress-fill"></div></div>
      <span id="progress-percent" class="progress-text">0%</span>
    </div>
    <span id="save-status" class="status-pill" role="status"></span>
    <button id="btn-toggle-sheet" type="button" class="btn btn-outline sheet-toggle" aria-expanded="false">Pattern sheet</button>
  </header>

  <div class="layout">
    <aside class="sidebar" aria-label="Make mode controls">
      <section class="card">
        <div class="card-head">
          <h2>Follow along</h2>
          <span id="follow-percent" class="badge teal">0%</span>
        </div>
        <div class="cursor-row">
          <div id="cursor-label" class="cursor-title">Row 1 · from top</div>
          <div id="cursor-count" class="cursor-count">1/1</div>
        </div>
        <div class="nav-grid">
          <button id="btn-prev" type="button" class="btn btn-outline" aria-label="Previous line">← Prev</button>
          <input id="cursor-input" type="number" min="1" max="1" value="1" inputmode="numeric" aria-label="Jump to line">
          <button id="btn-next" type="button" class="btn btn-primary" aria-label="Next line">Next →</button>
        </div>
        <div class="start-row">
          <span>Start from</span>
          <div class="seg" role="group" aria-label="Start from">
            <button id="start-start" type="button" class="seg-btn" aria-pressed="true">Top</button>
            <button id="start-end" type="button" class="seg-btn" aria-pressed="false">Bottom</button>
          </div>
        </div>
        <p class="hint"><span id="start-hint">Top</span> is line 1. Arrow keys move the cursor; tap or drag on the chart to mark cells done.</p>
      </section>

      <section class="card">
        <h2>Cursor direction</h2>
        <div class="seg-grid" role="group" aria-label="Cursor direction">
          <button type="button" class="seg-btn" data-direction="row" aria-pressed="true">Rows</button>
          <button type="button" class="seg-btn" data-direction="column" aria-pressed="false">Columns</button>
          <button type="button" class="seg-btn" data-direction="diagonal" aria-pressed="false">Diagonal</button>
        </div>
      </section>

      <section class="card">
        <h2>Dimming</h2>
        <div class="seg-grid two" role="group" aria-label="Dimming">
          <button type="button" class="seg-btn" data-dim="except-current" aria-pressed="true" title="Dim everything except the active row / column / diagonal">Focus line</button>
          <button type="button" class="seg-btn" data-dim="done" aria-pressed="false" title="Dim lines you have already worked">Finished</button>
          <button type="button" class="seg-btn" data-dim="todo" aria-pressed="false" title="Dim lines you still have to work">Upcoming</button>
          <button type="button" class="seg-btn" data-dim="none" aria-pressed="false" title="No dimming">Off</button>
        </div>
        <label id="brightness-label" class="range-label">
          <span class="range-head"><span>Dim strength</span><span id="brightness-value">45%</span></span>
          <input id="brightness-range" type="range" min="0.15" max="0.75" step="0.05" value="0.45">
        </label>
      </section>

      <section class="card">
        <div class="card-head">
          <h2>Marked cells</h2>
          <span id="marked-count" class="badge butter">0/0</span>
        </div>
        <p class="hint">Tap or drag across stitches to mark them done. Marks save automatically in this browser on this device — no internet needed.</p>
        <div class="marked-meta"><span id="marked-done">0 done</span><span>Saved locally</span></div>
        <div class="marked-actions">
          <button id="btn-clear-marks" type="button" class="btn btn-outline">Clear marks</button>
          <button id="btn-reset-progress" type="button" class="btn btn-outline">Reset progress</button>
        </div>
      </section>

      <div class="stat-grid">
        <div class="stat"><div id="stat-grid" class="stat-value"></div><div class="stat-label">Grid</div></div>
        <div class="stat"><div id="stat-colors" class="stat-value"></div><div class="stat-label">Colors</div></div>
      </div>
    </aside>

    <main class="workspace">
      <div class="toolbar">
        <div class="zoom-group">
          <button id="btn-zoom-out" type="button" class="icon-btn" aria-label="Zoom out">−</button>
          <span id="cell-size-readout" class="zoom-readout">26px</span>
          <button id="btn-zoom-in" type="button" class="icon-btn" aria-label="Zoom in">+</button>
        </div>
        <button id="btn-fit" type="button" class="btn btn-outline small">Fit</button>
        <button id="btn-symbols" type="button" class="btn btn-outline small" aria-pressed="true">Symbols</button>
        <span class="offline-chip">Works offline</span>
      </div>
      <div id="canvas-scroll" class="canvas-scroll">
        <div class="canvas-wrap">
          <canvas id="chart-canvas" aria-label="Chart grid — tap or drag over stitches to mark them done"></canvas>
        </div>
      </div>
      <footer class="statusbar">
        <span id="footer-left"></span>
        <span id="footer-right"></span>
      </footer>
    </main>

    <div id="sheet-backdrop" class="sheet-backdrop"></div>
    <aside id="sheet" class="sheet" aria-label="Pattern sheet">
      <div class="sheet-head">
        <div>
          <div class="eyebrow">🧵 Pattern sheet</div>
          <h2 id="sheet-title"></h2>
        </div>
        <button id="btn-close-sheet" type="button" class="icon-btn sheet-close" aria-label="Close pattern sheet">×</button>
      </div>
      <div class="sheet-body">
        <div class="current-line">
          <div class="current-line-head">
            <span class="eyebrow">Current line</span>
            <span id="cl-cursor" class="badge butter"></span>
          </div>
          <div id="cl-body"></div>
        </div>
        <section>
          <h3 id="legend-title" class="section-title">Color legend</h3>
          <div id="legend-list" class="legend-list"></div>
        </section>
        <section>
          <h3 id="rows-title" class="section-title">All rows</h3>
          <div id="rows-list" class="rows-list"></div>
        </section>
        <section id="notes-section">
          <h3 class="section-title">Notes</h3>
          <ul id="notes-list" class="notes-list"></ul>
        </section>
      </div>
    </aside>
  </div>
</div>
<noscript><div style="padding:24px;font-family:system-ui,sans-serif">This offline pattern needs JavaScript enabled in your browser.</div></noscript>
<script type="application/json" id="stitchgrid-data">${jsonForScript(payload)}</script>
<script>${SCRIPT}</script>
</body>
</html>
`;
}
