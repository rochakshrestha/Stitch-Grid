import { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, Laptop, Loader2, Shield, X } from 'lucide-react';
import { api, type DeviceLookup } from '@/lib/api';
import { cn, relativeTime } from '@/lib/utils';

const SCOPE_HINTS: Record<string, string> = {
  read: 'Read your charts, projects & exports',
  write: 'Edit charts, projects & garments',
  delete: 'Delete / move items to trash',
  ai: 'Use AI edit & AI fit',
  plugins: 'Use HTTP plugins',
};

export function DevicePairDialog({ open, code, onClose }: { open: boolean; code: string; onClose: () => void }) {
  const queryClient = useQueryClient();
  const [codeInput, setCodeInput] = useState(code);
  const [lookupCode, setLookupCode] = useState(code);
  const [grantedScopes, setGrantedScopes] = useState<string[]>([]);
  const [result, setResult] = useState<'approved' | 'denied' | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setCodeInput(code);
    setLookupCode(code);
    setResult(null);
    setError(null);
  }, [open, code]);

  const lookupQuery = useQuery({
    queryKey: ['device-lookup', lookupCode],
    queryFn: () => api.lookupDeviceCode(lookupCode),
    enabled: open && lookupCode.trim().length >= 4,
    retry: false,
  });

  useEffect(() => {
    const data = lookupQuery.data;
    if (data && data.status === 'pending') setGrantedScopes(data.scopes);
  }, [lookupQuery.data]);

  const approveMut = useMutation({
    mutationFn: (data: DeviceLookup) => api.approveDeviceCode(data.userCode, { scopes: grantedScopes }),
    onSuccess: () => {
      setResult('approved');
      setError(null);
      void queryClient.invalidateQueries({ queryKey: ['auth', 'clients'] });
    },
    onError: (err) => setError((err as Error)?.message || 'Could not approve pairing request.'),
  });

  const denyMut = useMutation({
    mutationFn: (userCode: string) => api.denyDeviceCode(userCode),
    onSuccess: () => {
      setResult('denied');
      setError(null);
    },
    onError: (err) => setError((err as Error)?.message || 'Could not deny pairing request.'),
  });

  if (!open) return null;
  const data = lookupQuery.data;
  const pending = data?.status === 'pending';

  return (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center bg-ink/50 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="device-pair-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="animate-pop card w-full max-w-md overflow-hidden">
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-4">
          <div className="min-w-0">
            <div className="flex items-center gap-2 text-[11px] font-semibold tracking-[0.1em] text-teal-dark uppercase">
              <Laptop className="h-3.5 w-3.5" /> Device pairing
            </div>
            <h2 id="device-pair-title" className="mt-0.5 font-display text-xl font-semibold text-ink">
              Approve a device connection
            </h2>
          </div>
          <button type="button" onClick={onClose} className="icon-btn" aria-label="Close pairing dialog">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {result === 'approved' && (
            <div className="rounded-xl border border-teal/30 bg-teal-soft px-3 py-3 text-xs text-teal-dark">
              <p className="flex items-center gap-1.5 font-semibold"><CheckCircle2 className="h-4 w-4" /> Device connected</p>
              <p className="mt-1 leading-relaxed">
                The agent will finish pairing automatically with a short-lived, auto-rotating token. You can disconnect it any time in Profile →
                Connected clients.
              </p>
            </div>
          )}
          {result === 'denied' && (
            <div className="rounded-xl border border-coral/30 bg-coral-soft px-3 py-3 text-xs font-medium text-coral-dark">
              Pairing request denied. The device will not be connected.
            </div>
          )}

          {!result && (
            <>
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  setError(null);
                  setLookupCode(codeInput.trim());
                }}
              >
                <input
                  value={codeInput}
                  onChange={(e) => setCodeInput(e.target.value.toUpperCase())}
                  placeholder="Pairing code (XXXX-XXXX)"
                  className="input flex-1 py-2 font-mono text-[13px] tracking-wider"
                  maxLength={12}
                  aria-label="Pairing code"
                />
                <button type="submit" className="btn btn-outline px-3 py-2 text-xs shrink-0">
                  Look up
                </button>
              </form>

              {lookupQuery.isFetching && (
                <p className="flex items-center gap-2 text-xs text-ink-soft"><Loader2 className="h-3.5 w-3.5 animate-spin" /> Looking up code…</p>
              )}
              {lookupQuery.isError && (
                <p role="alert" className="rounded-xl border border-coral/30 bg-coral-soft px-3 py-2 text-xs font-medium text-coral-dark">
                  {(lookupQuery.error as Error)?.message || 'Pairing code not found.'}
                </p>
              )}

              {data && !pending && (
                <p role="status" className="rounded-xl border border-line bg-paper/60 px-3 py-2 text-xs text-ink-soft">
                  This pairing request is <strong className="text-ink">{data.status}</strong>.
                </p>
              )}

              {data && pending && (
                <>
                  <div className="rounded-xl border border-line bg-white p-3.5">
                    <p className="text-sm font-semibold text-ink">{data.clientName}</p>
                    <p className="text-[11px] text-ink-soft">
                      {data.clientVersion ? `v${data.clientVersion} · ` : ''}requested {relativeTime(data.expiresAt)} · code <code className="font-mono">{data.userCode}</code>
                    </p>
                    <div className="mt-2 space-y-1.5">
                      {data.scopes.map((scope) => (
                        <label key={scope} className="flex items-start gap-2 text-[11.5px]">
                          <input
                            type="checkbox"
                            checked={grantedScopes.includes(scope)}
                            onChange={() =>
                              setGrantedScopes((prev) => (prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]))
                            }
                            className="mt-0.5 h-3.5 w-3.5 accent-teal"
                          />
                          <span>
                            <span className="font-semibold text-ink">{scope}</span>
                            <span className="text-ink-soft"> — {SCOPE_HINTS[scope] ?? 'Access this capability'}</span>
                          </span>
                        </label>
                      ))}
                    </div>
                    {data.chartIds && data.chartIds.length > 0 && (
                      <p className="mt-2 rounded-lg bg-teal-soft/60 px-2 py-1 text-[11px] text-teal-dark">
                        Limited to {data.chartIds.length} chart{data.chartIds.length === 1 ? '' : 's'}: <code className="font-mono">{data.chartIds.join(', ')}</code>
                      </p>
                    )}
                  </div>

                  {error && (
                    <p role="alert" className="rounded-xl border border-coral/30 bg-coral-soft px-3 py-2 text-xs font-medium text-coral-dark">
                      {error}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="inline-flex items-start gap-1.5 text-[10.5px] leading-snug text-ink-soft">
                      <Shield className="mt-0.5 h-3.5 w-3.5 shrink-0 text-teal" />
                      Only approve if you started this pairing from your own terminal/agent.
                    </p>
                    <div className="flex gap-2">
                      <button
                        type="button"
                        onClick={() => denyMut.mutate(data.userCode)}
                        disabled={denyMut.isPending || approveMut.isPending}
                        className={cn('btn btn-outline px-3 py-1.5 text-xs')}
                      >
                        Deny
                      </button>
                      <button
                        type="button"
                        onClick={() => approveMut.mutate(data)}
                        disabled={approveMut.isPending || denyMut.isPending || grantedScopes.length === 0}
                        className="btn btn-primary px-3.5 py-1.5 text-xs"
                      >
                        {approveMut.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Shield className="h-3.5 w-3.5" />}
                        Approve connection
                      </button>
                    </div>
                  </div>
                </>
              )}
            </>
          )}

          {result && (
            <div className="flex justify-end">
              <button type="button" onClick={onClose} className="btn btn-dark px-4 py-2 text-xs">
                Done
              </button>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
