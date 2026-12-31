import { useEffect, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Download, Laptop, X } from 'lucide-react';
import {
  currentInstallPlatform,
  getPwaInstallServerSnapshot,
  getPwaInstallSnapshot,
  installInstructionsFor,
  promptPwaInstall,
  subscribePwaInstall,
  type InstallPlatform,
} from '@/lib/pwa';

interface InstallAppButtonProps {
  className?: string;
  /** Hide the text label and rely on the accessible name. */
  compact?: boolean;
  label?: string;
  /** Called after the native install prompt resolves or the help dialog closes (e.g. to close a menu). */
  onAction?: () => void;
}

export function InstallAppButton({
  className,
  compact = false,
  label = 'Install app',
  onAction,
}: InstallAppButtonProps) {
  const snapshot = useSyncExternalStore(
    subscribePwaInstall,
    getPwaInstallSnapshot,
    getPwaInstallServerSnapshot,
  );
  const [helpOpen, setHelpOpen] = useState(false);
  const [busy, setBusy] = useState(false);
  const [platform, setPlatform] = useState<InstallPlatform>(() => currentInstallPlatform());

  useEffect(() => {
    if (!helpOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        setHelpOpen(false);
        onAction?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [helpOpen, onAction]);

  if (snapshot.standalone) return null;

  const handleClick = async () => {
    if (!snapshot.canPrompt) {
      setPlatform(currentInstallPlatform());
      setHelpOpen(true);
      return;
    }
    setBusy(true);
    const outcome = await promptPwaInstall();
    setBusy(false);
    if (outcome === 'unavailable') {
      setPlatform(currentInstallPlatform());
      setHelpOpen(true);
      return;
    }
    onAction?.();
  };

  const closeHelp = () => {
    setHelpOpen(false);
    onAction?.();
  };

  return (
    <>
      <button
        type="button"
        onClick={() => void handleClick()}
        disabled={busy}
        className={className ?? 'btn btn-outline'}
        title="Install StitchGrid as a desktop app"
        aria-label={compact ? label : undefined}
      >
        <Download className="h-3.5 w-3.5 shrink-0" />
        {!compact && <span>{label}</span>}
      </button>
      {helpOpen && <InstallAppDialog platform={platform} onClose={closeHelp} />}
    </>
  );
}

function InstallAppDialog({ platform, onClose }: { platform: InstallPlatform; onClose: () => void }) {
  const instructions = installInstructionsFor(platform);

  useEffect(() => {
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, []);

  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className="fixed inset-0 z-[80] flex items-center justify-center bg-ink/45 p-4 backdrop-blur-xs"
      role="presentation"
      onClick={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <div
        className="animate-pop card w-full max-w-md overflow-hidden shadow-pop"
        role="dialog"
        aria-modal="true"
        aria-labelledby="install-app-title"
      >
        <div className="flex items-start justify-between gap-4 border-b border-line px-5 py-4 sm:px-6">
          <div className="flex min-w-0 items-start gap-3">
            <span className="mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-teal-soft text-teal-dark">
              <Laptop className="h-5 w-5" />
            </span>
            <div className="min-w-0">
              <h2 id="install-app-title" className="font-display text-xl leading-tight font-semibold text-ink">
                {instructions.title}
              </h2>
              <p className="mt-1.5 text-sm leading-relaxed text-ink-soft">{instructions.intro}</p>
            </div>
          </div>
          <button type="button" onClick={onClose} className="icon-btn -mt-1 -mr-1" aria-label="Close install instructions">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="px-5 py-5 sm:px-6">
          <ol className="space-y-3">
            {instructions.steps.map((step, index) => (
              <li key={step} className="flex items-start gap-3 text-sm leading-relaxed text-ink">
                <span className="mt-0.5 inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-ink text-xs font-bold text-cream tabular-nums">
                  {index + 1}
                </span>
                <span>{step}</span>
              </li>
            ))}
          </ol>

          {instructions.note && (
            <p className="mt-4 rounded-xl border border-line bg-paper/60 px-3.5 py-3 text-xs leading-relaxed text-ink-soft">
              {instructions.note}
            </p>
          )}

          <div className="mt-5 flex justify-end">
            <button type="button" onClick={onClose} className="btn btn-dark px-4 py-2 text-[13px]" autoFocus>
              Got it
            </button>
          </div>
        </div>
      </div>
    </div>,
    document.body,
  );
}
