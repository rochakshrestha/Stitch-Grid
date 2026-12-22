import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { Layers, Loader2, Upload } from 'lucide-react';
import type { CraftDef, CraftId, PaletteColor } from '@stitchgrid/core';
import { api } from '@/lib/api';

interface ProposedPart {
  id: string;
  label: string;
  crop: { x: number; y: number; width: number; height: number };
  width: number;
  height: number;
  palette: PaletteColor[];
  cells: number[][];
}

export function ProjectImportStudio({ crafts }: { crafts: CraftDef[] }) {
  const queryClient = useQueryClient();
  const [title, setTitle] = useState('');
  const [craft, setCraft] = useState<CraftId>('knitting');
  const [parts, setParts] = useState<ProposedPart[]>([]);
  const [analyzing, setAnalyzing] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [doneMessage, setDoneMessage] = useState<string | null>(null);

  const handleFile = (file: File | undefined) => {
    if (!file) return;
    setAnalyzing(true);
    setError(null);
    setDoneMessage(null);
    const reader = new FileReader();
    reader.onload = async () => {
      try {
        const res = await fetch('/api/import/image', {
          method: 'POST',
          credentials: 'same-origin',
          headers: { 'content-type': 'application/json' },
          body: JSON.stringify({ craft, image: String(reader.result ?? ''), proposeParts: true }),
        });
        const json = (await res.json()) as { parts?: ProposedPart[]; error?: string };
        if (!res.ok) throw new Error(json.error ?? `Analyze failed (${res.status})`);
        setParts(json.parts ?? []);
      } catch (err) {
        setError(err instanceof Error ? err.message : 'Could not analyze mockup.');
      } finally {
        setAnalyzing(false);
      }
    };
    reader.readAsDataURL(file);
  };

  const create = async () => {
    if (parts.length === 0) return;
    setCreating(true);
    setError(null);
    try {
      await api.createProject({
        title: title.trim() || 'Imported project',
        craft,
        parts: parts.map((p) => ({
          label: p.label,
          placement: p.crop,
          chart: {
            title: `${title.trim() || 'Project'} — ${p.label}`,
            craft,
            width: p.width,
            height: p.height,
            palette: p.palette.map((c) => ({ id: c.id, name: c.name, hex: c.hex, symbol: c.symbol })),
            cells: p.cells,
          },
        })),
      });
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
      await queryClient.invalidateQueries({ queryKey: ['charts'] });
      setDoneMessage('Project created! Scroll down to Your projects to view it.');
      setParts([]);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not create project.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-4 p-5 sm:p-7">
      <div className="grid gap-3 sm:grid-cols-2">
        <input className="input" placeholder="Project title — e.g. Knit beanie" value={title} onChange={(e) => setTitle(e.target.value)} />
        <select className="input" value={craft} onChange={(e) => setCraft(e.target.value as CraftId)}>
          {crafts.map((c) => (
            <option key={c.id} value={c.id}>
              {c.name}
            </option>
          ))}
        </select>
      </div>

      <label className="flex cursor-pointer flex-col items-center justify-center gap-2 rounded-2xl border-2 border-dashed border-line-strong bg-paper/50 p-6 text-center transition hover:border-teal">
        <Upload className="h-6 w-6 text-teal" />
        <span className="text-sm font-semibold text-ink">Upload a multi-part mockup image</span>
        <span className="text-[11px] text-ink-soft">Creates separate editable charts grouped into one project.</span>
        <input type="file" accept="image/png,image/jpeg,image/webp" className="hidden" onChange={(e) => handleFile(e.target.files?.[0])} />
      </label>

      {analyzing && (
        <div className="inline-flex items-center gap-2 text-xs text-ink-soft">
          <Loader2 className="h-4 w-4 animate-spin" /> Detecting parts…
        </div>
      )}
      {parts.length > 0 && (
        <div className="space-y-2">
          <div className="text-xs font-semibold text-ink">Detected parts ({parts.length})</div>
          <div className="grid gap-2 sm:grid-cols-2">
            {parts.map((p) => (
              <div key={p.id} className="rounded-xl border border-line bg-cream px-3 py-2 text-xs">
                <div className="flex items-center gap-1.5 font-semibold text-ink">
                  <Layers className="h-3.5 w-3.5 text-teal" /> {p.label}
                </div>
                <div className="text-ink-soft">
                  {p.width}×{p.height} · {p.palette.length} colors
                </div>
              </div>
            ))}
          </div>
          <button type="button" onClick={() => void create()} disabled={creating} className="btn btn-primary w-full py-2.5 text-sm">
            {creating && <Loader2 className="h-4 w-4 animate-spin" />}
            Create project
          </button>
        </div>
      )}
      {error && <p className="rounded-xl border border-coral/30 bg-coral-soft px-3 py-2 text-xs text-coral-dark">{error}</p>}
      {doneMessage && <p className="rounded-xl border border-teal/30 bg-teal-soft px-3 py-2 text-xs font-semibold text-teal-dark">{doneMessage}</p>}
    </div>
  );
}
