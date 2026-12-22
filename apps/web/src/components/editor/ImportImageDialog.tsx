import { X } from 'lucide-react';
import type { CraftId, GaugeSpec, PaletteColor } from '@stitchgrid/core';
import { ImageImportStudio, type ImportedImagePayload } from '@/components/ImageImportStudio';

export function ImportImageDialog({
  open,
  onClose,
  craft,
  palette,
  gauge,
  pending,
  error,
  onApply,
}: {
  open: boolean;
  onClose: () => void;
  craft: CraftId;
  palette: PaletteColor[];
  gauge: GaugeSpec | null;
  pending: boolean;
  error: string | null;
  onApply: (payload: ImportedImagePayload) => void | Promise<void>;
}) {
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-ink/40 p-4 backdrop-blur-xs" onClick={onClose}>
      <div className="card max-h-[90vh] w-full max-w-4xl overflow-y-auto shadow-pop" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-center justify-between border-b border-line px-5 py-3">
          <h2 className="font-display text-xl font-semibold">Import image into chart</h2>
          <button type="button" onClick={onClose} className="icon-btn" aria-label="Close">
            <X className="h-4 w-4" />
          </button>
        </div>
        <ImageImportStudio
          craft={craft}
          palette={palette}
          initialGauge={gauge}
          submitLabel="Replace chart with image"
          pending={pending}
          error={error}
          onSubmit={onApply}
        />
      </div>
    </div>
  );
}
