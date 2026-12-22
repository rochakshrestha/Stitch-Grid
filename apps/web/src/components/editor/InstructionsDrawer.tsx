import { useEffect, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Check, Copy, Download, FileText, Loader2, X } from 'lucide-react';
import { api, instructionsUrl, type Instructions } from '@/lib/api';
import { contrastText, copyText } from '@/lib/utils';

interface InstructionsDrawerProps {
  open: boolean;
  onClose: () => void;
  chartId: string;
  title: string;
  version: number;
}

export function InstructionsDrawer({ open, onClose, chartId, title, version }: InstructionsDrawerProps) {
  const [copied, setCopied] = useState(false);
  const query = useQuery({
    queryKey: ['instructions', chartId, version],
    queryFn: () => api.instructions(chartId),
    enabled: open,
    staleTime: 0,
    refetchOnMount: 'always',
  });

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;
  const ins = query.data as Instructions | undefined;
  const slug = title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'chart';

  async function copyMarkdown() {
    try {
      const res = await fetch(instructionsUrl(chartId, 'markdown'));
      const md = await res.text();
      const ok = await copyText(md);
      if (ok) {
        setCopied(true);
        window.setTimeout(() => setCopied(false), 1600);
      }
    } catch {
      /* ignore */
    }
  }

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <div className="absolute inset-0 bg-ink/35 backdrop-blur-sm" onClick={onClose} />
      <aside className="animate-slide-in-right relative flex h-full w-full max-w-[580px] flex-col bg-cream shadow-pop">
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[11px] font-semibold tracking-[0.1em] text-teal uppercase">
              <FileText className="h-3.5 w-3.5" /> Written instructions
            </div>
            <h2 className="mt-0.5 truncate font-display text-xl font-semibold">{title}</h2>
            {ins && (
              <p className="text-xs text-ink-soft">
                {ins.craftName} · {ins.width}×{ins.height} · {ins.totalStitches} stitches · {ins.colorsUsed} colors
              </p>
            )}
          </div>
          <button type="button" onClick={onClose} className="icon-btn" aria-label="Close instructions">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="thin-scroll flex-1 overflow-y-auto px-5 py-4">
          {query.isLoading ? (
            <div className="flex h-48 flex-col items-center justify-center gap-2 text-sm text-ink-soft">
              <Loader2 className="h-5 w-5 animate-spin" /> Writing your pattern sheet…
            </div>
          ) : query.isError ? (
            <div className="rounded-xl border border-coral/30 bg-coral-soft p-4 text-sm text-coral-dark">
              {(query.error as Error).message}
            </div>
          ) : ins ? (
            <div className="space-y-5">
              {ins.notes.length > 0 && (
                <ul className="space-y-1.5 rounded-2xl bg-paper/70 p-3.5 text-[12.5px] leading-relaxed text-ink-soft">
                  {ins.notes.map((n) => (
                    <li key={n} className="flex gap-2">
                      <span className="mt-[7px] h-1.5 w-1.5 shrink-0 rounded-full bg-coral" />
                      {n}
                    </li>
                  ))}
                </ul>
              )}

              <div>
                <h3 className="mb-2 text-[11px] font-semibold tracking-[0.1em] text-ink-soft uppercase">Color legend</h3>
                <div className="overflow-hidden rounded-xl border border-line">
                  <table className="w-full text-left text-xs">
                    <thead className="bg-paper/80 text-[10px] font-semibold tracking-wide text-ink-soft uppercase">
                      <tr>
                        <th className="px-3 py-2">Symbol</th>
                        <th className="px-3 py-2">Color</th>
                        <th className="px-3 py-2">Hex</th>
                        <th className="px-3 py-2 text-right">Count</th>
                      </tr>
                    </thead>
                    <tbody>
                      {ins.colors.map((c) => (
                        <tr key={c.id} className="border-t border-line/70 bg-white/60">
                          <td className="px-3 py-1.5">
                            <span
                              className="inline-flex h-6 w-6 items-center justify-center rounded-md text-[11px] font-bold ring-1 ring-black/10"
                              style={{ background: c.hex, color: contrastText(c.hex) }}
                            >
                              {c.symbol}
                            </span>
                          </td>
                          <td className="px-3 py-1.5 font-medium text-ink">{c.name}</td>
                          <td className="px-3 py-1.5 font-mono text-[11px] text-ink-soft">{c.hex}</td>
                          <td className="px-3 py-1.5 text-right font-semibold tabular-nums text-ink">{c.count}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>

              <div>
                <h3 className="mb-1 text-[11px] font-semibold tracking-[0.1em] text-ink-soft uppercase">Row by row</h3>
                <p className="mb-2 text-[11px] text-ink-soft">Left → right. “empty” means leave the square unworked.</p>
                <div className="thin-scroll max-h-[46vh] space-y-0.5 overflow-y-auto rounded-xl border border-line bg-white/50 p-1.5">
                  {ins.rows.map((row) => (
                    <div key={row.row} className="flex items-start gap-2 rounded-lg px-1.5 py-1 odd:bg-paper/60">
                      <span className="w-7 shrink-0 pt-0.5 text-right font-mono text-[11px] leading-5 text-ink-soft">{row.row}</span>
                      <div className="flex flex-wrap gap-1">
                        {row.runs.map((run, i) =>
                          run.color ? (
                            <span
                              key={i}
                              className="inline-flex items-center gap-1 rounded-md border border-line bg-white py-0.5 pr-1.5 pl-0.5 text-[11px] font-medium text-ink"
                              title={`${run.count} × ${run.color.name}`}
                            >
                              <span
                                className="inline-flex h-5 min-w-5 items-center justify-center rounded px-1 text-[10px] font-bold"
                                style={{ background: run.color.hex, color: contrastText(run.color.hex) }}
                              >
                                {run.color.symbol}
                              </span>
                              <span className="tabular-nums">×{run.count}</span>
                              <span className="text-ink-soft">{run.color.name}</span>
                            </span>
                          ) : (
                            <span key={i} className="inline-flex items-center rounded-md px-1.5 py-0.5 text-[11px] text-ink-soft/70">
                              {run.count} empty
                            </span>
                          ),
                        )}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            </div>
          ) : null}
        </div>

        <div className="flex flex-wrap items-center gap-2 border-t border-line bg-paper/50 px-5 py-3.5">
          <a href={instructionsUrl(chartId, 'markdown')} download={`${slug}-instructions.md`} className="btn btn-dark px-3.5 py-2 text-xs">
            <Download className="h-3.5 w-3.5" /> Markdown
          </a>
          <a href={instructionsUrl(chartId, 'text')} download={`${slug}-instructions.txt`} className="btn btn-outline px-3.5 py-2 text-xs">
            <Download className="h-3.5 w-3.5" /> Plain text
          </a>
          <button type="button" onClick={copyMarkdown} className="btn btn-outline ml-auto px-3.5 py-2 text-xs">
            {copied ? <Check className="h-3.5 w-3.5 text-teal" /> : <Copy className="h-3.5 w-3.5" />}
            {copied ? 'Copied' : 'Copy Markdown'}
          </button>
        </div>
      </aside>
    </div>
  );
}
