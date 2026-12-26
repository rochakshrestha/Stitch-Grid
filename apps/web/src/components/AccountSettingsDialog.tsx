import { useEffect, useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Activity, Check, CheckCircle2, Copy, KeyRound, Loader2, Lock, Plus, RefreshCw, Trash2, User, X } from 'lucide-react';
import { api, type AuthMe } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cn, relativeTime } from '@/lib/utils';

type Tab = 'profile' | 'password' | 'keys' | 'status';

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

  useEffect(() => {
    if (!open) return;
    setName(user.name ?? '');
    setProfileMsg(null);
    setProfileErr(null);
    setPwMsg(null);
    setPwErr(null);
    setKeyErr(null);
    setRevealedKey(null);
    setCopiedKey(false);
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
    },
    onError: (err) => {
      setProfileMsg(null);
      setProfileErr((err as Error)?.message || 'Could not update profile.');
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
    },
    onError: (err) => {
      setPwMsg(null);
      setPwErr((err as Error)?.message || 'Could not change password.');
    },
  });

  const createKeyMut = useMutation({
    mutationFn: (label: string) => api.createApiKey(label.trim() || undefined),
    onSuccess: (res) => {
      setNewKeyName('');
      setRevealedKey(res.key);
      setCopiedKey(false);
      setKeyErr(null);
      void queryClient.invalidateQueries({ queryKey: ['auth', 'api-keys'] });
    },
    onError: (err) => setKeyErr((err as Error)?.message || 'Could not create API key.'),
  });

  const revokeKeyMut = useMutation({
    mutationFn: (id: string) => api.revokeApiKey(id),
    onSuccess: () => {
      setKeyErr(null);
      void queryClient.invalidateQueries({ queryKey: ['auth', 'api-keys'] });
    },
    onError: (err) => setKeyErr((err as Error)?.message || 'Could not revoke API key.'),
  });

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
      setTimeout(() => setCopiedKey(false), 1800);
    } catch {
      /* ignore clipboard refusal */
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
          <div className="grid grid-cols-4 gap-1" role="tablist" aria-label="Account sections">
            {(
              [
                ['profile', 'Profile', User],
                ['password', 'Password', Lock],
                ['keys', 'API keys', KeyRound],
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
                <span className="text-[11px] text-ink-soft">Signs out all other devices.</span>
                <button type="submit" disabled={passwordMut.isPending} className="btn btn-primary px-4 py-2 text-[13px]">
                  {passwordMut.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Update password
                </button>
              </div>
            </form>
          )}

          {tab === 'keys' && (
            <div className="space-y-4">
              <p className="text-xs leading-relaxed text-ink-soft">
                Use API keys to connect MCP agents or scripts via <code className="rounded bg-ink/5 px-1 py-0.5 font-mono text-[11px]">Authorization: Bearer &lt;key&gt;</code>.
                Keys are only shown once when created.
              </p>

              <form onSubmit={handleCreateKey} className="flex gap-2">
                <input
                  type="text"
                  value={newKeyName}
                  onChange={(e) => setNewKeyName(e.target.value)}
                  maxLength={80}
                  placeholder="Key label (e.g. MCP on laptop)"
                  className="input flex-1 py-2 text-[13px]"
                />
                <button type="submit" disabled={createKeyMut.isPending} className="btn btn-dark px-3.5 py-2 text-[13px] shrink-0">
                  {createKeyMut.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                  Create
                </button>
              </form>

              {revealedKey && (
                <div className="rounded-xl border border-teal/35 bg-teal-soft p-3">
                  <p className="text-[11px] font-semibold tracking-wide text-teal-dark uppercase">
                    Copy your new key now — it won&apos;t be shown again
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
                <ul className="divide-y divide-line rounded-xl border border-line bg-white">
                  {keysQuery.data!.apiKeys.map((k) => (
                    <li key={k.id} className="flex items-center justify-between gap-3 px-3.5 py-2.5">
                      <div className="min-w-0">
                        <p className="truncate text-sm font-semibold text-ink">{k.name}</p>
                        <p className="text-[11px] text-ink-soft">
                          <code className="font-mono">{k.prefix}…</code> · Created {relativeTime(k.createdAt)}
                          {k.lastUsedAt ? ` · Used ${relativeTime(k.lastUsedAt)}` : ''}
                        </p>
                      </div>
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
                    </li>
                  ))}
                </ul>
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
