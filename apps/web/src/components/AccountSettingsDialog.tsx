import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast as sonnerToast } from 'sonner';
import { Activity, Check, CheckCircle2, ChevronDown, ChevronUp, Copy, KeyRound, Laptop, Loader2, Lock, Plus, RefreshCw, RotateCw, Shield, Trash2, User, X } from 'lucide-react';
import { api, type ApiKeyActivity, type AuthMe } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cn, relativeTime } from '@/lib/utils';

type Tab = 'profile' | 'password' | 'keys' | 'clients' | 'status';

const KEY_SCOPES = ['read', 'write', 'delete', 'ai', 'plugins'] as const;
const SCOPE_LABELS: Record<(typeof KEY_SCOPES)[number], string> = {
  read: 'Read charts, projects & exports',
  write: 'Edit charts, projects & garments',
  delete: 'Delete / trash items',
  ai: 'Use AI edit & AI fit',
  plugins: 'Use HTTP plugins',
};

export function AccountSettingsDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { user } = useAuth();
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<Tab>('profile');

  // Profile state
  const [name, setName] = useState(user.name ?? '');
  const [profileMsg, setProfileMsg] = useState<string | null>(null);
  const [profileErr, setProfileErr] = useState<string | null>(null);

  // Password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwMsg, setPwMsg] = useState<string | null>(null);
  const [pwErr, setPwErr] = useState<string | null>(null);

  // API keys state
  const [newKeyName, setNewKeyName] = useState('');
  const [revealedKey, setRevealedKey] = useState<string | null>(null);
  const [copiedKey, setCopiedKey] = useState(false);
  const [keyErr, setKeyErr] = useState<string | null>(null);
  const [keyMsg, setKeyMsg] = useState<string | null>(null);
  const [newKeyScopes, setNewKeyScopes] = useState<string[]>(['read', 'write']);
  const [newKeyChartIds, setNewKeyChartIds] = useState<string[]>([]);
  const [newKeyExpiry, setNewKeyExpiry] = useState<number | null>(90);
  const [confirmRevokeAllClients, setConfirmRevokeAllClients] = useState(false);
  const [expandedKeyId, setExpandedKeyId] = useState<string | null>(null);
  const [keyActivity, setKeyActivity] = useState<Record<string, ApiKeyActivity[]>>({});
  const [confirmRevokeAll, setConfirmRevokeAll] = useState(false);

  useEffect(() => {
    if (!open) return;
    setName(user.name ?? '');
    setProfileMsg(null);
    setProfileErr(null);
    setPwMsg(null);
    setPwErr(null);
    setKeyErr(null);
    setKeyMsg(null);
    setRevealedKey(null);
    setCopiedKey(false);
    setExpandedKeyId(null);
    setKeyActivity({});
    setConfirmRevokeAll(false);
    setNewKeyChartIds([]);
    setConfirmRevokeAllClients(false);
  }, [open, user.name]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, onClose]);

  const keysQuery = useQuery({
    queryKey: ['auth', 'api-keys'],
    queryFn: api.listApiKeys,
    enabled: open && tab === 'keys',
  });

  const statusQuery = useQuery({
    queryKey: ['system', 'status'],
    queryFn: api.systemStatus,
    enabled: open && tab === 'status',
  });

  const chartsQuery = useQuery({
    queryKey: ['charts'],
    queryFn: api.listCharts,
    enabled: open && tab === 'keys',
  });

  const clientsQuery = useQuery({
    queryKey: ['auth', 'clients'],
    queryFn: api.listConnectedClients,
    enabled: open && tab === 'clients',
  });

  const profileMut = useMutation({
    mutationFn: (nextName: string) => api.updateProfile({ name: nextName.trim() || null }),
    onSuccess: (res) => {
      queryClient.setQueryData<AuthMe>(['auth', 'me'], (prev) => ({
        authEnabled: prev?.authEnabled ?? true,
        allowSignup: prev?.allowSignup,
        passwordResetEmailEnabled: prev?.passwordResetEmailEnabled,
        user: res.user,
      }));
      setProfileErr(null);
      setProfileMsg('Display name updated.');
      sonnerToast.success('Display name updated.');
    },
    onError: (err) => {
      setProfileMsg(null);
      const msg = (err as Error)?.message || 'Could not update profile.';
      setProfileErr(msg);
      sonnerToast.error(msg);
    },
  });

  const passwordMut = useMutation({
    mutationFn: (input: { currentPassword: string; newPassword: string }) => api.changePassword(input),
    onSuccess: () => {
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwErr(null);
      setPwMsg('Password updated. Other devices have been signed out.');
      sonnerToast.success('Password updated.');
    },
    onError: (err) => {
      setPwMsg(null);
      const msg = (err as Error)?.message || 'Could not change password.';
      setPwErr(msg);
      sonnerToast.error(msg);
    },
  });

  const createKeyMut = useMutation({
    mutationFn: (label: string) =>
      api.createApiKey({
        name: label.trim() || undefined,
        scopes: newKeyScopes.length > 0 ? newKeyScopes : ['read'],
        chartIds: newKeyChartIds.length > 0 ? newKeyChartIds : null,
        expiresInDays: newKeyExpiry,
      }),
    onSuccess: (res) => {
      setNewKeyName('');
      setRevealedKey(res.key);
      setCopiedKey(false);
      setKeyErr(null);
      setKeyMsg('API key created — copy it now; it will not be shown again.');
      sonnerToast.success('API key created — copy it now.');
      void queryClient.invalidateQueries({ queryKey: ['auth', 'api-keys'] });
    },
    onError: (err) => {
      const msg = (err as Error)?.message || 'Could not create API key.';
      setKeyErr(msg);
      sonnerToast.error(msg);
    },
  });

  const revokeKeyMut = useMutation({
    mutationFn: (id: string) => api.revokeApiKey(id),
    onSuccess: () => {
      setKeyErr(null);
      setKeyMsg('API key revoked.');
      sonnerToast.success('API key revoked.');
      void queryClient.invalidateQueries({ queryKey: ['auth', 'api-keys'] });
    },
    onError: (err) => {
      const msg = (err as Error)?.message || 'Could not revoke API key.';
      setKeyErr(msg);
      sonnerToast.error(msg);
    },
  });

  const rotateKeyMut = useMutation({
    mutationFn: (id: string) => api.rotateApiKey(id),
    onSuccess: (res) => {
      setRevealedKey(res.key);
      setCopiedKey(false);
      setKeyErr(null);
      setKeyMsg('Key rotated — the previous secret no longer works. Copy the new key now.');
      sonnerToast.success('API key rotated.');
      void queryClient.invalidateQueries({ queryKey: ['auth', 'api-keys'] });
    },
    onError: (err) => {
      const msg = (err as Error)?.message || 'Could not rotate API key.';
      setKeyErr(msg);
      sonnerToast.error(msg);
    },
  });

  const revokeAllMut = useMutation({
    mutationFn: () => api.revokeAllApiKeys(),
    onSuccess: (res) => {
      setConfirmRevokeAll(false);
      setKeyErr(null);
      const msg = `Revoked ${res.revoked} API key${res.revoked === 1 ? '' : 's'}.`;
      setKeyMsg(msg);
      sonnerToast.success(msg);
      void queryClient.invalidateQueries({ queryKey: ['auth', 'api-keys'] });
    },
    onError: (err) => {
      const msg = (err as Error)?.message || 'Could not revoke API keys.';
      setKeyErr(msg);
      sonnerToast.error(msg);
    },
  });

  const revokeClientMut = useMutation({
    mutationFn: (id: string) => api.revokeConnectedClient(id),
    onSuccess: () => {
      setKeyErr(null);
      sonnerToast.success('Client disconnected.');
      void queryClient.invalidateQueries({ queryKey: ['auth', 'clients'] });
    },
    onError: (err) => {
      const msg = (err as Error)?.message || 'Could not disconnect client.';
      setKeyErr(msg);
      sonnerToast.error(msg);
    },
  });

  const revokeAllClientsMut = useMutation({
    mutationFn: () => api.revokeAllConnectedClients(),
    onSuccess: () => {
      setConfirmRevokeAllClients(false);
      setKeyErr(null);
      sonnerToast.success('All paired clients disconnected.');
      void queryClient.invalidateQueries({ queryKey: ['auth', 'clients'] });
    },
    onError: (err) => {
      const msg = (err as Error)?.message || 'Could not disconnect clients.';
      setKeyErr(msg);
      sonnerToast.error(msg);
    },
  });

  const toggleKeyActivity = async (id: string) => {
    if (expandedKeyId === id) {
      setExpandedKeyId(null);
      return;
    }
    setExpandedKeyId(id);
    try {
      const res = await api.apiKeyActivity(id);
      setKeyActivity((prev) => ({ ...prev, [id]: res.activities }));
    } catch (err) {
      const msg = (err as Error)?.message || 'Could not load key activity.';
      setKeyErr(msg);
      sonnerToast.error(msg);
    }
  };

  const toggleNewKeyScope = (scope: string) => {
    setNewKeyScopes((prev) => (prev.includes(scope) ? prev.filter((s) => s !== scope) : [...prev, scope]));
  };

  if (!open) return null;

  const handleProfileSubmit = (e: FormEvent) => {
    e.preventDefault();
    setProfileMsg(null);
    setProfileErr(null);
    profileMut.mutate(name);
  };

  const handlePasswordSubmit = (e: FormEvent) => {
    e.preventDefault();
    setPwMsg(null);
    setPwErr(null);
    if (!currentPassword) {
      setPwErr('Enter your current password.');
      return;
    }
    if (newPassword.length < 8) {
      setPwErr('New password must be at least 8 characters long.');
      return;
    }
    if (newPassword !== confirmPassword) {
      setPwErr('New passwords do not match.');
      return;
    }
    passwordMut.mutate({ currentPassword, newPassword });
  };

  const handleCreateKey = (e: FormEvent) => {
    e.preventDefault();
    setKeyErr(null);
    createKeyMut.mutate(newKeyName);
  };

  const copyRevealedKey = async () => {
    if (!revealedKey) return;
    try {
      await navigator.clipboard.writeText(revealedKey);
      setCopiedKey(true);
      sonnerToast.success('API key copied to clipboard.');
      setTimeout(() => setCopiedKey(false), 1800);
    } catch {
      sonnerToast.error('Could not copy to clipboard.');
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-ink/45 p-4 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-labelledby="account-settings-title"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="animate-pop card w-full max-w-lg overflow-hidden">
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <div className="min-w-0">
            <h2 id="account-settings-title" className="font-display text-xl leading-tight font-semibold text-ink">
              Account settings
            </h2>
            <p className="truncate text-xs text-ink-soft">{user.email}</p>
          </div>
          <button type="button" onClick={onClose} className="icon-btn" aria-label="Close account settings">
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-line bg-paper/55 px-4 py-2">
          <div className="grid grid-cols-5 gap-1" role="tablist" aria-label="Account sections">
            {(
              [
                ['profile', 'Profile', User],
                ['password', 'Password', Lock],
                ['keys', 'API keys', KeyRound],
                ['clients', 'Clients', Laptop],
                ['status', 'Status', Activity],
              ] as const
            ).map(([id, label, Icon]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tab === id}
                onClick={() => setTab(id)}
                className={cn(
                  'inline-flex items-center justify-center gap-1.5 rounded-lg px-2.5 py-2 text-xs font-semibold transition sm:text-[13px]',
                  tab === id ? 'bg-white text-ink shadow-soft' : 'text-ink-soft hover:bg-white/60 hover:text-ink',
                )}
              >
                <Icon className="h-3.5 w-3.5" />
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="max-h-[70vh] overflow-y-auto p-5 thin-scroll">
          {tab === 'profile' && (
            <form onSubmit={handleProfileSubmit} className="space-y-4">
              <div>
                <label htmlFor="acc-email" className="label">
                  Email
                </label>
                <input id="acc-email" type="email" value={user.email} readOnly className="input bg-paper/60 text-ink-soft" />
              </div>
              <div>
                <label htmlFor="acc-name" className="label">
                  Display name
                </label>
                <input
                  id="acc-name"
                  type="text"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  maxLength={80}
                  placeholder="Your name"
                  className="input"
                />
              </div>
              {profileErr && (
                <p role="alert" className="rounded-xl border border-coral/30 bg-coral-soft px-3 py-2 text-xs font-medium text-coral-dark">
                  {profileErr}
                </p>
              )}
              {profileMsg && (
                <p role="status" className="flex items-center gap-1.5 rounded-xl border border-teal/30 bg-teal-soft px-3 py-2 text-xs font-medium text-teal-dark">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  {profileMsg}
                </p>
              )}
              <div className="flex justify-end">
                <button type="submit" disabled={profileMut.isPending} className="btn btn-dark px-4 py-2 text-[13px]">
                  {profileMut.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Save name
                </button>
              </div>
            </form>
          )}

          {tab === 'password' && (
            <form onSubmit={handlePasswordSubmit} className="space-y-4">
              <div>
                <label htmlFor="acc-cur-pw" className="label">
                  Current password
                </label>
                <input
                  id="acc-cur-pw"
                  type="password"
                  autoComplete="current-password"
                  value={currentPassword}
                  onChange={(e) => setCurrentPassword(e.target.value)}
                  className="input"
                  required
                />
              </div>
              <div>
                <label htmlFor="acc-new-pw" className="label">
                  New password
                </label>
                <input
                  id="acc-new-pw"
                  type="password"
                  autoComplete="new-password"
                  value={newPassword}
                  onChange={(e) => setNewPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  className="input"
                  minLength={8}
                  required
                />
              </div>
              <div>
                <label htmlFor="acc-confirm-pw" className="label">
                  Confirm new password
                </label>
                <input
                  id="acc-confirm-pw"
                  type="password"
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="input"
                  required
                />
              </div>
              {pwErr && (
                <p role="alert" className="rounded-xl border border-coral/30 bg-coral-soft px-3 py-2 text-xs font-medium text-coral-dark">
                  {pwErr}
                </p>
              )}
              {pwMsg && (
                <p role="status" className="flex items-center gap-1.5 rounded-xl border border-teal/30 bg-teal-soft px-3 py-2 text-xs font-medium text-teal-dark">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  {pwMsg}
                </p>
              )}
              <div className="flex items-center justify-between gap-3">
                <span className="text-[11px] text-ink-soft">Signs out all other devices and revokes all API keys.</span>
                <button type="submit" disabled={passwordMut.isPending} className="btn btn-primary px-4 py-2 text-[13px]">
                  {passwordMut.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Update password
                </button>
              </div>
            </form>
          )}

          {tab === 'keys' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-amber-300/70 bg-[#fff8e6] px-3 py-2 text-[11.5px] leading-relaxed text-[#5c4300]">
                <p className="flex items-center gap-1.5 font-semibold"><Shield className="h-3.5 w-3.5" /> Keys act as your account</p>
                <p className="mt-0.5">
                  Use keys to connect MCP agents or scripts via <code className="rounded bg-ink/5 px-1 py-0.5 font-mono text-[10.5px]">Authorization: Bearer &lt;key&gt;</code>.
                  A key can only do what its scopes allow; it cannot manage keys or change your password. Only the prefix is stored — full keys are shown once.
                </p>
              </div>

              <form onSubmit={handleCreateKey} className="space-y-2.5 rounded-xl border border-line bg-white p-3">
                <div className="flex gap-2">
                  <input
                    type="text"
                    value={newKeyName}
                    onChange={(e) => setNewKeyName(e.target.value)}
                    maxLength={80}
                    placeholder="Key label (e.g. MCP on laptop)"
                    className="input flex-1 py-2 text-[13px]"
                  />
                  <button type="submit" disabled={createKeyMut.isPending || newKeyScopes.length === 0} className="btn btn-dark px-3.5 py-2 text-[13px] shrink-0">
                    {createKeyMut.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                    Create
                  </button>
                </div>
                <div className="flex flex-wrap gap-x-3 gap-y-1.5">
                  {KEY_SCOPES.map((scope) => (
                    <label key={scope} className="inline-flex items-center gap-1.5 text-[11.5px] font-medium text-ink">
                      <input
                        type="checkbox"
                        checked={newKeyScopes.includes(scope)}
                        onChange={() => toggleNewKeyScope(scope)}
                        className="h-3.5 w-3.5 accent-teal"
                      />
                      <span title={SCOPE_LABELS[scope]}>{scope}</span>
                    </label>
                  ))}
                  <select
                    value={newKeyExpiry === null ? 'never' : String(newKeyExpiry)}
                    onChange={(e) => setNewKeyExpiry(e.target.value === 'never' ? null : Number(e.target.value))}
                    className="ml-auto rounded-lg border border-line bg-white px-2 py-1 text-[11.5px] font-medium text-ink"
                    aria-label="Key expiry"
                  >
                    <option value="30">Expires in 30 days</option>
                    <option value="90">Expires in 90 days</option>
                    <option value="365">Expires in 1 year</option>
                    <option value="never">Never expires</option>
                  </select>
                </div>
                <p className="text-[10.5px] leading-snug text-ink-soft">
                  {newKeyScopes.length === 0
                    ? 'Pick at least one scope.'
                    : newKeyScopes.map((sc) => SCOPE_LABELS[sc as keyof typeof SCOPE_LABELS] ?? sc).join(' · ')}
                </p>
                <details className="rounded-lg border border-line bg-paper/50 px-2.5 py-1.5 text-[11px]">
                  <summary className="cursor-pointer font-semibold text-ink-soft">
                    Limit to specific charts {newKeyChartIds.length > 0 ? `(${newKeyChartIds.length} selected)` : '(all charts by default)'}
                  </summary>
                  {chartsQuery.data?.charts.length ? (
                    <div className="mt-1.5 max-h-28 space-y-1 overflow-y-auto pr-1">
                      {chartsQuery.data.charts.map((c) => (
                        <label key={c.id} className="flex items-center gap-1.5 text-[11px] text-ink">
                          <input
                            type="checkbox"
                            checked={newKeyChartIds.includes(c.id)}
                            onChange={() =>
                              setNewKeyChartIds((prev) =>
                                prev.includes(c.id) ? prev.filter((x) => x !== c.id) : [...prev, c.id],
                              )
                            }
                            className="h-3 w-3 accent-teal"
                          />
                          <span className="truncate">{c.title}</span>
                          <code className="ml-auto shrink-0 font-mono text-[10px] text-ink-soft">{c.id}</code>
                        </label>
                      ))}
                      {newKeyChartIds.length > 0 && (
                        <button type="button" onClick={() => setNewKeyChartIds([])} className="text-[10.5px] font-semibold text-teal-dark hover:underline">
                          Clear selection (allow all charts)
                        </button>
                      )}
                    </div>
                  ) : (
                    <p className="mt-1 text-[10.5px] text-ink-soft">No charts yet.</p>
                  )}
                </details>
              </form>

              {revealedKey && (
                <div className="rounded-xl border border-teal/35 bg-teal-soft p-3">
                  <p className="text-[11px] font-semibold tracking-wide text-teal-dark uppercase">
                    Copy your key now — it won&apos;t be shown again
                  </p>
                  <div className="mt-2 flex items-center gap-2">
                    <code className="min-w-0 flex-1 overflow-x-auto rounded-lg border border-teal/20 bg-white px-2.5 py-1.5 font-mono text-xs text-ink">
                      {revealedKey}
                    </code>
                    <button type="button" onClick={() => void copyRevealedKey()} className="btn btn-outline px-2.5 py-1.5 text-xs shrink-0">
                      {copiedKey ? <Check className="h-3.5 w-3.5 text-teal" /> : <Copy className="h-3.5 w-3.5" />}
                      {copiedKey ? 'Copied' : 'Copy'}
                    </button>
                  </div>
                </div>
              )}

              {keyErr && (
                <p role="alert" className="rounded-xl border border-coral/30 bg-coral-soft px-3 py-2 text-xs font-medium text-coral-dark">
                  {keyErr}
                </p>
              )}
              {keyMsg && !keyErr && (
                <p role="status" className="flex items-center gap-1.5 rounded-xl border border-teal/30 bg-teal-soft px-3 py-2 text-xs font-medium text-teal-dark">
                  <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  {keyMsg}
                </p>
              )}

              {keysQuery.isPending ? (
                <div className="flex items-center gap-2 py-4 text-xs text-ink-soft">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Loading API keys…
                </div>
              ) : (keysQuery.data?.apiKeys ?? []).length === 0 ? (
                <p className="rounded-xl border border-dashed border-line-strong py-5 text-center text-xs text-ink-soft">
                  No API keys yet.
                </p>
              ) : (
                <>
                  <ul className="divide-y divide-line rounded-xl border border-line bg-white">
                    {keysQuery.data!.apiKeys.map((k) => (
                      <li key={k.id} className="px-3.5 py-2.5">
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-ink">
                              {k.name}
                              {k.expired && (
                                <span className="ml-1.5 rounded-full bg-coral-soft px-1.5 py-0.5 text-[10px] font-bold text-coral-dark uppercase">Expired</span>
                              )}
                            </p>
                            <p className="text-[11px] text-ink-soft">
                              <code className="font-mono">{k.prefix}…</code> · Created {relativeTime(k.createdAt)}
                              {k.expiresAt ? ` · ${k.expired ? 'Expired' : 'Expires'} ${relativeTime(k.expiresAt)}` : ' · Never expires'}
                              {k.lastUsedAt ? ` · Used ${relativeTime(k.lastUsedAt)}` : ' · Never used'}
                            </p>
                            <p className="mt-1 flex flex-wrap gap-1">
                              {k.scopes.map((sc) => (
                                <span key={sc} className="rounded-md bg-ink/5 px-1.5 py-0.5 text-[10px] font-semibold text-ink-soft">
                                  {sc}
                                </span>
                              ))}
                              {k.chartIds && k.chartIds.length > 0 && (
                                <span className="rounded-md bg-teal-soft px-1.5 py-0.5 text-[10px] font-semibold text-teal-dark">
                                  {k.chartIds.length} chart{k.chartIds.length === 1 ? '' : 's'} only
                                </span>
                              )}
                            </p>
                            {k.lastUsedIp && (
                              <p className="mt-1 truncate text-[10.5px] text-ink-soft" title={k.lastUsedUserAgent ?? undefined}>
                                Last used from <span className="font-mono">{k.lastUsedIp}</span>
                                {k.lastUsedUserAgent ? ` · ${k.lastUsedUserAgent}` : ''}
                              </p>
                            )}
                          </div>
                          <div className="flex shrink-0 items-center gap-0.5">
                            <button
                              type="button"
                              onClick={() => void toggleKeyActivity(k.id)}
                              className="icon-btn text-ink-soft hover:bg-ink/5"
                              aria-label={`Activity for ${k.name}`}
                              title="Recent activity"
                            >
                              {expandedKeyId === k.id ? <ChevronUp className="h-4 w-4" /> : <ChevronDown className="h-4 w-4" />}
                            </button>
                            <button
                              type="button"
                              onClick={() => rotateKeyMut.mutate(k.id)}
                              disabled={rotateKeyMut.isPending}
                              className="icon-btn text-ink-soft hover:bg-ink/5"
                              aria-label={`Rotate ${k.name}`}
                              title="Rotate key (old secret stops working)"
                            >
                              <RotateCw className="h-4 w-4" />
                            </button>
                            <button
                              type="button"
                              onClick={() => revokeKeyMut.mutate(k.id)}
                              disabled={revokeKeyMut.isPending}
                              className="icon-btn text-coral-dark hover:bg-coral-soft"
                              aria-label={`Revoke ${k.name}`}
                              title="Revoke API key"
                            >
                              <Trash2 className="h-4 w-4" />
                            </button>
                          </div>
                        </div>
                        {expandedKeyId === k.id && (
                          <div className="mt-2 rounded-lg border border-line bg-paper/60 p-2 text-[10.5px]">
                            {!keyActivity[k.id] ? (
                              <span className="inline-flex items-center gap-1.5 text-ink-soft"><Loader2 className="h-3 w-3 animate-spin" /> Loading activity…</span>
                            ) : keyActivity[k.id]!.length === 0 ? (
                              <span className="text-ink-soft">No recorded requests yet.</span>
                            ) : (
                              <ul className="max-h-36 space-y-1 overflow-y-auto font-mono text-ink-soft">
                                {keyActivity[k.id]!.slice(0, 20).map((a) => (
                                  <li key={a.id} className="flex items-center gap-2">
                                    <span className="w-10 shrink-0 font-semibold text-ink">{a.method}</span>
                                    <span className="min-w-0 flex-1 truncate" title={a.path}>{a.path}</span>
                                    {a.status !== null && <span className="shrink-0">{a.status}</span>}
                                    <span className="shrink-0">{relativeTime(a.createdAt)}</span>
                                  </li>
                                ))}
                              </ul>
                            )}
                          </div>
                        )}
                      </li>
                    ))}
                  </ul>
                  <div className="flex justify-end">
                    {confirmRevokeAll ? (
                      <div className="flex items-center gap-2 text-[11.5px]">
                        <span className="text-coral-dark">Revoke all API keys?</span>
                        <button type="button" onClick={() => revokeAllMut.mutate()} disabled={revokeAllMut.isPending} className="btn bg-coral-dark px-2.5 py-1 text-[11px] text-white">
                          {revokeAllMut.isPending ? 'Revoking…' : 'Yes, revoke all'}
                        </button>
                        <button type="button" onClick={() => setConfirmRevokeAll(false)} className="btn btn-outline px-2.5 py-1 text-[11px]">Cancel</button>
                      </div>
                    ) : (
                      <button type="button" onClick={() => setConfirmRevokeAll(true)} className="text-[11.5px] font-semibold text-coral-dark hover:underline">
                        Revoke all keys
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {tab === 'clients' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-teal/25 bg-teal-soft/50 px-3 py-2.5 text-[11.5px] leading-relaxed text-ink">
                <p className="font-semibold">Pair a device or agent (auto-rotating tokens)</p>
                <p className="mt-1 text-ink-soft">
                  Run this in a checkout (or anywhere with the scripts) and approve the code in your browser. The paired client gets a short-lived
                  access token that refreshes itself automatically; disconnect it here at any time.
                </p>
                <pre className="mt-2 overflow-x-auto rounded-lg bg-forest px-2.5 py-2 font-mono text-[10.5px] text-[#e9f2ee]">
                  STITCHGRID_API_URL={typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3001'} bun run pair --name "Claude Code on laptop"
                </pre>
                <p className="mt-1 text-[10.5px] text-ink-soft">
                  The approval link opens this page with a <code className="rounded bg-ink/5 px-1 font-mono">?pair=CODE</code> prompt. Approve, then the
                  client saves credentials to <code className="rounded bg-ink/5 px-1 font-mono">~/.config/stitchgrid/credentials.json</code>.
                </p>
              </div>
              {keyErr && (
                <p role="alert" className="rounded-xl border border-coral/30 bg-coral-soft px-3 py-2 text-xs font-medium text-coral-dark">
                  {keyErr}
                </p>
              )}
              {clientsQuery.isPending ? (
                <div className="flex items-center gap-2 py-4 text-xs text-ink-soft">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading connected clients…
                </div>
              ) : (clientsQuery.data?.clients ?? []).length === 0 ? (
                <p className="rounded-xl border border-dashed border-line-strong py-6 text-center text-xs text-ink-soft">
                  No paired clients yet. Use <code className="font-mono">bun run pair</code> to connect one.
                </p>
              ) : (
                <>
                  <ul className="divide-y divide-line rounded-xl border border-line bg-white">
                    {clientsQuery.data!.clients.map((c) => (
                      <li key={c.id} className="flex items-start justify-between gap-3 px-3.5 py-2.5">
                        <div className="min-w-0">
                          <p className="truncate text-sm font-semibold text-ink">{c.name}</p>
                          <p className="text-[11px] text-ink-soft">
                            {c.clientName ?? 'client'}
                            {c.clientVersion ? ` v${c.clientVersion}` : ''} · paired {relativeTime(c.createdAt)}
                            {c.lastSeenAt ? ` · last active ${relativeTime(c.lastSeenAt)}` : ' · not used yet'}
                          </p>
                          <p className="mt-1 flex flex-wrap gap-1">
                            {c.scopes.map((sc) => (
                              <span key={sc} className="rounded-md bg-ink/5 px-1.5 py-0.5 text-[10px] font-semibold text-ink-soft">{sc}</span>
                            ))}
                            {c.chartIds && c.chartIds.length > 0 && (
                              <span className="rounded-md bg-teal-soft px-1.5 py-0.5 text-[10px] font-semibold text-teal-dark">
                                {c.chartIds.length} chart{c.chartIds.length === 1 ? '' : 's'} only
                              </span>
                            )}
                          </p>
                          <p className="mt-1 truncate text-[10.5px] text-ink-soft">
                            {c.accessPrefix ? <code className="font-mono">{c.accessPrefix}…</code> : 'no active token'}
                            {c.accessExpiresAt ? ` · token rotates by ${relativeTime(c.accessExpiresAt)}` : ''}
                            {c.lastUsedIp ? ` · from ${c.lastUsedIp}` : ''}
                          </p>
                        </div>
                        <button
                          type="button"
                          onClick={() => revokeClientMut.mutate(c.id)}
                          disabled={revokeClientMut.isPending}
                          className="btn btn-outline shrink-0 px-2.5 py-1 text-[11px] text-coral-dark"
                        >
                          Disconnect
                        </button>
                      </li>
                    ))}
                  </ul>
                  <div className="flex justify-end">
                    {confirmRevokeAllClients ? (
                      <div className="flex items-center gap-2 text-[11.5px]">
                        <span className="text-coral-dark">Disconnect all paired clients?</span>
                        <button type="button" onClick={() => revokeAllClientsMut.mutate()} disabled={revokeAllClientsMut.isPending} className="btn bg-coral-dark px-2.5 py-1 text-[11px] text-white">
                          {revokeAllClientsMut.isPending ? 'Disconnecting…' : 'Yes, disconnect all'}
                        </button>
                        <button type="button" onClick={() => setConfirmRevokeAllClients(false)} className="btn btn-outline px-2.5 py-1 text-[11px]">Cancel</button>
                      </div>
                    ) : (
                      <button type="button" onClick={() => setConfirmRevokeAllClients(true)} className="text-[11.5px] font-semibold text-coral-dark hover:underline">
                        Disconnect all
                      </button>
                    )}
                  </div>
                </>
              )}
            </div>
          )}

          {tab === 'status' && (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-xs text-ink-soft">Server configuration health (no secret values shown).</p>
                <button
                  type="button"
                  onClick={() => void statusQuery.refetch()}
                  disabled={statusQuery.isFetching}
                  className="inline-flex items-center gap-1 rounded-lg border border-line-strong bg-white px-2.5 py-1 text-[11px] font-semibold text-ink transition hover:border-teal/50 hover:text-teal-dark disabled:opacity-50"
                >
                  <RefreshCw className={cn('h-3 w-3', statusQuery.isFetching && 'animate-spin')} />
                  Refresh
                </button>
              </div>

              {statusQuery.isPending ? (
                <div className="flex items-center gap-2 py-4 text-xs text-ink-soft">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Checking server status…
                </div>
              ) : statusQuery.isError || !statusQuery.data ? (
                <p role="alert" className="rounded-xl border border-coral/30 bg-coral-soft px-3 py-2 text-xs font-medium text-coral-dark">
                  Could not load server status.
                </p>
              ) : (
                <div className="space-y-2.5">
                  <div className="rounded-xl border border-line bg-white p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-ink">Password reset email</span>
                      <span
                        className={cn(
                          'rounded-full px-2 py-0.5 text-[10.5px] font-semibold',
                          statusQuery.data.emailReset.enabled ? 'bg-teal-soft text-teal-dark' : 'bg-coral-soft text-coral-dark',
                        )}
                      >
                        {statusQuery.data.emailReset.enabled ? `Ready (${statusQuery.data.emailReset.provider})` : 'Not configured'}
                      </span>
                    </div>
                    <div className="mt-1.5 space-y-0.5 text-[11.5px] text-ink-soft">
                      <div>
                        Sender email valid: <strong className="text-ink">{statusQuery.data.emailReset.fromValid ? 'Yes' : 'No'}</strong> · Public URL valid:{' '}
                        <strong className="text-ink">{statusQuery.data.emailReset.publicUrlValid ? 'Yes' : 'No'}</strong>
                      </div>
                      {statusQuery.data.emailReset.lastError && (
                        <div className="mt-1 rounded-lg bg-coral-soft/70 px-2.5 py-1.5 text-[11px] font-medium text-coral-dark">
                          Last error: {statusQuery.data.emailReset.lastError}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="rounded-xl border border-line bg-white p-3.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold text-ink">S3 automatic backup</span>
                      <span
                        className={cn(
                          'rounded-full px-2 py-0.5 text-[10.5px] font-semibold',
                          statusQuery.data.s3Backup.enabled ? 'bg-teal-soft text-teal-dark' : 'bg-paper text-ink-soft',
                        )}
                      >
                        {statusQuery.data.s3Backup.enabled
                          ? statusQuery.data.s3Backup.intervalHours > 0
                            ? `Every ${statusQuery.data.s3Backup.intervalHours}h`
                            : 'Manual only'
                          : 'Off'}
                      </span>
                    </div>
                    <div className="mt-1.5 space-y-0.5 text-[11.5px] text-ink-soft">
                      <div>
                        Last scheduled run:{' '}
                        <strong className="text-ink">
                          {statusQuery.data.s3Backup.lastRunAt ? relativeTime(statusQuery.data.s3Backup.lastRunAt) : 'Not yet this uptime'}
                        </strong>
                      </div>
                      {statusQuery.data.s3Backup.configError && (
                        <div className="mt-1 rounded-lg bg-coral-soft/70 px-2.5 py-1.5 text-[11px] font-medium text-coral-dark">
                          Config error: {statusQuery.data.s3Backup.configError}
                        </div>
                      )}
                      {statusQuery.data.s3Backup.lastError && (
                        <div className="mt-1 rounded-lg bg-coral-soft/70 px-2.5 py-1.5 text-[11px] font-medium text-coral-dark">
                          Last error: {statusQuery.data.s3Backup.lastError}
                        </div>
                      )}
                    </div>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
