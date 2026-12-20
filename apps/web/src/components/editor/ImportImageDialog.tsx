import { useEffect } from 'react';
import { Image as ImageIcon, X } from 'lucide-react';
import type { GaugeSpec, PaletteColor } from '@stitchgrid/core';
import { ImageImportStudio, type ImportedImagePayload } from '@/components/ImageImportStudio';

interface ImportImageDialogProps {
  open: boolean;
  onClose: () => void;
  craft: string;
  palette: PaletteColor[];
  gauge?: GaugeSpec | null;
  pending?: boolean;
  error?: string | null;
  onApply: (payload: ImportedImagePayload) => void | Promise<void>;
}

export function ImportImageDialog({ open, onClose, craft, palette, gauge = null, pending = false, error = null, onApply }: ImportImageDialogProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5">
      <div className="absolute inset-0 bg-ink/45 backdrop-blur-sm" onClick={onClose} />
      <div
        className="animate-pop relative flex max-h-[95vh] w-full max-w-6xl flex-col overflow-hidden rounded-3xl border border-line bg-cream shadow-pop"
        role="dialog"
        aria-label="Import from image"
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div>
            <div className="flex items-center gap-2 text-[11px] font-semibold tracking-[0.1em] text-teal uppercase">
              <ImageIcon className="h-3.5 w-3.5" /> Image import
            </div>
            <h2 className="mt-0.5 font-display text-xl font-semibold">Import from image</h2>
            <p className="text-xs leading-relaxed text-ink-soft">
              Replaces this chart’s grid and palette as a new version — undo (⌘Z) and version history bring the old artwork back.
            </p>
          </div>
          <button type="button" onClick={onClose} className="icon-btn" aria-label="Close image import">
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="thin-scroll flex-1 overflow-y-auto">
          <ImageImportStudio
            craft={craft}
            existingPalette={palette}
            initialGauge={gauge}
            submitLabel="Import into this chart"
            pending={pending}
            error={error}
            onSubmit={onApply}
            onCancel={onClose}
          />
        </div>
      </div>
    </div>
  );
}
