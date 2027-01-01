import { useEffect, useState, type FormEvent } from 'react';
import { createFileRoute, Link, useNavigate } from '@tanstack/react-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { toast as sonnerToast } from 'sonner';
import {
  Activity,
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  Bot,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Copy,
  ExternalLink,
  KeyRound,
  Laptop,
  Loader2,
  Lock,
  LogOut,
  Plus,
  RefreshCw,
  RotateCcw,
  RotateCw,
  Shield,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { Brand } from '@/components/Brand';
import { REST_ENDPOINTS } from '@/lib/restEndpoints';
import { MCP_TOOL_COUNT, McpSetup, ToolChips } from '@/components/McpSetup';
import { api, type ApiKeyActivity, type AuthMe } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { cn, copyText, relativeTime } from '@/lib/utils';

type SectionId = 'profile' | 'agents' | 'trash' | 'password' | 'keys' | 'clients' | 'status';

const VALID_SECTIONS: readonly SectionId[] = ['profile', 'agents', 'trash', 'password', 'keys', 'clients', 'status'];

const KEY_SCOPES = ['read', 'write', 'delete', 'ai', 'plugins'] as const;
const SCOPE_LABELS: Record<(typeof KEY_SCOPES)[number], string> = {
  read: 'Read charts, projects & exports',
  write: 'Edit charts, projects & garments',
  delete: 'Delete / trash items',
  ai: 'Use AI edit & AI fit',
  plugins: 'Use HTTP plugins',
};

export const Route = createFileRoute('/profile')({
  validateSearch: (search: Record<string, unknown>): { section?: SectionId } => {
    const raw = typeof search.section === 'string' ? search.section : '';
    return VALID_SECTIONS.includes(raw as SectionId) ? { section: raw as SectionId } : {};
  },
  component: ProfilePage,
});

function initialsFor(name: string | null | undefined, email: string): string {
  const source = (name || email || 'U').trim();
  const parts = source.split(/\s+/).filter(Boolean);
  if (parts.length >= 2) return `${parts[0]![0]}${parts[1]![0]}`.toUpperCase();
  return source.slice(0, 2).toUpperCase();
}

function ProfilePage() {
  const { user, authEnabled, logout } = useAuth();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const { section: searchSection } = Route.useSearch();
  const activeSection: SectionId = searchSection ?? 'profile';

  const setSection = (next: SectionId) => {
    void navigate({
      to: '/profile',
      search: next === 'profile' ? {} : { section: next },
      replace: true,
    }).catch(() => {});
  };

  // Profile state
  const [name, setName] = useState(user.name ?? '');
  const [profileMsg, setProfileMsg] = useState<string | null>(null);
  const [profileErr, setProfileErr] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState(false);
  const [signingOut, setSigningOut] = useState(false);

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
  const [expandedKeyId, setExpandedKeyId] = useState<string | null>(null);
  const [keyActivity, setKeyActivity] = useState<Record<string, ApiKeyActivity[]>>({});
  const [confirmRevokeAll, setConfirmRevokeAll] = useState(false);

  // Clients state
  const [confirmRevokeAllClients, setConfirmRevokeAllClients] = useState(false);
  const [copiedPairCmd, setCopiedPairCmd] = useState(false);
  const [copiedMcpUrl, setCopiedMcpUrl] = useState(false);

  // Trash state
  const [confirmPurge, setConfirmPurge] = useState<{ kind: 'chart' | 'project'; id: string } | null>(null);
  const [trashMsg, setTrashMsg] = useState<string | null>(null);

  useEffect(() => {
    setName(user.name ?? '');
  }, [user.name]);

  const chartsQuery = useQuery({ queryKey: ['charts'], queryFn: api.listCharts, staleTime: 30_000 });
  const projectsQuery = useQuery({ queryKey: ['projects'], queryFn: api.listProjects, staleTime: 30_000 });
  const garmentsQuery = useQuery({ queryKey: ['garments'], queryFn: api.listGarments, staleTime: 30_000 });

  const keysQuery = useQuery({
    queryKey: ['auth', 'api-keys'],
    queryFn: api.listApiKeys,
    enabled: authEnabled,
  });
  const clientsQuery = useQuery({
    queryKey: ['auth', 'clients'],
    queryFn: api.listConnectedClients,
    enabled: authEnabled,
  });
  const statusQuery = useQuery({
    queryKey: ['system', 'status'],
    queryFn: api.systemStatus,
    enabled: authEnabled,
  });
  const trashQuery = useQuery({
    queryKey: ['trash'],
    queryFn: api.listTrash,
  });

  const invalidateTrash = () => {
    void queryClient.invalidateQueries({ queryKey: ['trash'] });
    void queryClient.invalidateQueries({ queryKey: ['charts'] });
    void queryClient.invalidateQueries({ queryKey: ['projects'] });
  };
  const restoreChartMut = useMutation({
    mutationFn: (id: string) => api.restoreTrashChart(id),
    onSuccess: () => {
      setTrashMsg('Chart restored to your studio.');
      sonnerToast.success('Chart restored to your studio.');
      invalidateTrash();
    },
    onError: (err) => {
      sonnerToast.error((err as Error)?.message || 'Could not restore chart.');
    },
  });
  const purgeChartMut = useMutation({
    mutationFn: (id: string) => api.purgeTrashChart(id),
    onSuccess: () => {
      setConfirmPurge(null);
      setTrashMsg('Chart permanently deleted.');
      sonnerToast.success('Chart permanently deleted.');
      invalidateTrash();
    },
    onError: (err) => {
      sonnerToast.error((err as Error)?.message || 'Could not delete chart.');
    },
  });
  const restoreProjectMut = useMutation({
    mutationFn: (id: string) => api.restoreTrashProject(id),
    onSuccess: () => {
      setTrashMsg('Project restored to your studio.');
      sonnerToast.success('Project restored to your studio.');
      invalidateTrash();
    },
    onError: (err) => {
      sonnerToast.error((err as Error)?.message || 'Could not restore project.');
    },
  });
  const purgeProjectMut = useMutation({
    mutationFn: (id: string) => api.purgeTrashProject(id),
    onSuccess: () => {
      setConfirmPurge(null);
      setTrashMsg('Project permanently deleted.');
      sonnerToast.success('Project permanently deleted.');
      invalidateTrash();
    },
    onError: (err) => {
      sonnerToast.error((err as Error)?.message || 'Could not delete project.');
    },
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
      setPwMsg('Password updated. Other devices have been signed out and existing API keys revoked.');
      sonnerToast.success('Password updated.');
      void queryClient.invalidateQueries({ queryKey: ['auth', 'api-keys'] });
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
      setNewKeyChartIds([]);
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
      sonnerToast.success('API key rotated — copy the new secret now.');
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

  const handleSignOut = async () => {
    setSigningOut(true);
    try {
      await logout();
      void navigate({ to: '/' }).catch(() => {});
    } catch (err) {
      const msg = (err as Error)?.message || 'Sign out failed.';
      setProfileErr(msg);
      sonnerToast.error(msg);
      setSigningOut(false);
    }
  };

  const origin = typeof window !== 'undefined' ? window.location.origin : 'http://localhost:3001';
  const mcpEndpoint = `${origin}/mcp`;
  const pairCommand = `STITCHGRID_API_URL=${origin} bun run pair --name "Claude Code on laptop"`;

  const keysCount = keysQuery.data?.apiKeys.length ?? 0;
  const clientsCount = clientsQuery.data?.clients.length ?? 0;
  const chartsCount = chartsQuery.data?.charts.length ?? 0;
  const projectsCount = projectsQuery.data?.projects.length ?? 0;
  const garmentsCount = garmentsQuery.data?.garments.length ?? 0;
  const trashCharts = trashQuery.data?.charts ?? [];
  const trashProjects = trashQuery.data?.projects ?? [];
  const trashCount = trashCharts.length + trashProjects.length;

  const isNameDirty = authEnabled && name.trim() !== (user.name ?? '').trim();

  type SectionItem = {
    id: SectionId;
    label: string;
    icon: typeof User;
    count?: number;
    accent?: 'coral';
  };

  const sectionGroups: Array<{ label: string; items: SectionItem[] }> = [
    {
      label: 'Account',
      items: [
        { id: 'profile', label: 'Profile details', icon: User },
        ...(authEnabled ? [{ id: 'password' as const, label: 'Password & security', icon: Lock }] : []),
      ],
    },
    {
      label: 'Agents & API',
      items: [
        { id: 'agents', label: 'Agents & MCP', icon: Bot, count: MCP_TOOL_COUNT },
        ...(authEnabled
          ? [
              { id: 'keys' as const, label: 'API keys', icon: KeyRound, count: keysCount },
              { id: 'clients' as const, label: 'Connected clients', icon: Laptop, count: clientsCount },
            ]
          : []),
      ],
    },
    {
      label: 'Studio',
      items: [
        {
          id: 'trash',
          label: 'Trash',
          icon: Trash2,
          count: trashCount,
          accent: trashCount > 0 ? 'coral' : undefined,
        },
        ...(authEnabled ? [{ id: 'status' as const, label: 'Server status', icon: Activity }] : []),
      ],
    },
  ];

  const sections: SectionItem[] = sectionGroups.flatMap((group) => group.items);

  return (
    <div className="paper-dots min-h-screen overflow-x-clip">
      {/* Top Bar: aligned with Workspace header */}
      <header className="sticky top-0 z-30 border-b border-line-strong/80 bg-white/95 backdrop-blur-md">
        <div className="mx-auto flex h-14 max-w-[1440px] items-center justify-between gap-4 px-4 sm:h-16 sm:gap-8 sm:px-6">
          <Brand />

          <nav className="hidden items-center gap-6 text-sm font-semibold text-ink-soft md:flex" aria-label="Primary">
            <Link to="/" className="whitespace-nowrap shrink-0 transition hover:text-ink">
              Studio
            </Link>
            <Link
              to="/"
              search={{ view: 'home' }}
              className="whitespace-nowrap shrink-0 transition hover:text-ink"
            >
              Overview
            </Link>
            <Link to="/features" className="whitespace-nowrap shrink-0 transition hover:text-ink">
              Features
            </Link>
            <span className="whitespace-nowrap shrink-0 text-ink underline decoration-coral decoration-2 underline-offset-4">
              Profile
            </span>
          </nav>

          <div className="flex shrink-0 items-center gap-2">
            <Link to="/" className="btn btn-outline hidden px-3.5 py-2 text-[13px] whitespace-nowrap shrink-0 sm:inline-flex">
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to studio
            </Link>
            {authEnabled ? (
              <button
                type="button"
                onClick={() => void handleSignOut()}
                disabled={signingOut}
                className="btn btn-dark px-3.5 py-2 text-[13px] whitespace-nowrap shrink-0"
              >
                {signingOut ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LogOut className="h-3.5 w-3.5" />}
                Sign out
              </button>
            ) : (
              <Link to="/" className="btn btn-dark px-3.5 py-2 text-[13px] whitespace-nowrap shrink-0 sm:hidden">
                <ArrowLeft className="h-3.5 w-3.5" />
                Studio
              </Link>
            )}
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-4 py-8 sm:px-6">
        <div className="mb-6 flex flex-wrap items-end justify-between gap-4 border-b border-line pb-5">
          <div>
            <Link to="/" className="inline-flex items-center gap-1.5 text-xs font-semibold text-ink-soft transition hover:text-ink sm:hidden">
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to studio
            </Link>
            <h1 className="mt-1 font-display text-3xl font-semibold tracking-tight text-ink sm:mt-0 sm:text-4xl">
              Account &amp; Profile
            </h1>
            <p className="mt-1 text-sm text-ink-soft">
              Manage your identity, agents, API keys, paired devices, and recoverable trash.
            </p>
          </div>
          <div className="hidden items-center gap-2 text-xs text-ink-soft tabular-nums sm:flex">
            <span>{authEnabled ? 'Authenticated session' : 'Local single-user mode'}</span>
            {user.createdAt && (
              <>
                <span aria-hidden="true">·</span>
                <span>Joined {new Date(user.createdAt).toLocaleDateString()}</span>
              </>
            )}
          </div>
        </div>

        {/* Mobile / tablet horizontal section tabs */}
        <div className="mb-5 flex gap-1.5 overflow-x-auto pb-1 lg:hidden" role="tablist" aria-label="Profile sections">
          {sections.map((item) => {
            const active = activeSection === item.id;
            return (
              <button
                key={item.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setSection(item.id)}
                className={cn(
                  'inline-flex shrink-0 items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold whitespace-nowrap transition cursor-pointer',
                  active
                    ? 'border-ink bg-ink text-cream'
                    : 'border-line bg-cream text-ink-soft hover:border-line-strong hover:text-ink',
                )}
              >
                <item.icon className="h-3.5 w-3.5" />
                <span>{item.label}</span>
                {item.count !== undefined && (
                  <span className={cn('tabular-nums', active ? 'opacity-80' : item.accent === 'coral' ? 'text-coral-dark' : 'opacity-70')}>
                    {item.count}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        <div className="grid items-start gap-8 lg:grid-cols-[248px_1fr]">
          {/* Left Sticky Rail — open layout without nested cards */}
          <aside className="hidden space-y-6 lg:sticky lg:top-24 lg:block">
            <div className="border-b border-line pb-5">
              <div className="flex items-center gap-3">
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-ink font-display text-base font-semibold text-cream">
                  {initialsFor(user.name, user.email)}
                </div>
                <div className="min-w-0">
                  <div className="truncate font-display text-base font-semibold text-ink">
                    {user.name || 'Local Studio'}
                  </div>
                  <div className="truncate text-xs text-ink-soft" title={user.email}>
                    {user.email}
                  </div>
                </div>
              </div>
              <dl className="mt-4 grid grid-cols-3 divide-x divide-line text-center">
                <div className="px-1">
                  <dt className="text-[10.5px] font-medium text-ink-soft">Charts</dt>
                  <dd className="mt-0.5 font-mono text-sm font-semibold text-ink tabular-nums">{chartsCount}</dd>
                </div>
                <div className="px-1">
                  <dt className="text-[10.5px] font-medium text-ink-soft">Projects</dt>
                  <dd className="mt-0.5 font-mono text-sm font-semibold text-ink tabular-nums">{projectsCount}</dd>
                </div>
                <div className="px-1">
                  <dt className="text-[10.5px] font-medium text-ink-soft">Garments</dt>
                  <dd className="mt-0.5 font-mono text-sm font-semibold text-ink tabular-nums">{garmentsCount}</dd>
                </div>
              </dl>
            </div>

            <nav className="space-y-5" aria-label="Profile navigation">
              {sectionGroups.map((group) => (
                <div key={group.label}>
                  <div className="mb-1.5 px-3 text-[10.5px] font-semibold tracking-[0.12em] text-ink-soft/80 uppercase">
                    {group.label}
                  </div>
                  <div className="space-y-0.5">
                    {group.items.map((item) => {
                      const active = activeSection === item.id;
                      return (
                        <button
                          key={item.id}
                          type="button"
                          onClick={() => setSection(item.id)}
                          aria-current={active ? 'page' : undefined}
                          className={cn(
                            'flex w-full items-center justify-between gap-2 rounded-xl px-3 py-2 text-left text-[13px] font-semibold transition cursor-pointer',
                            active
                              ? 'bg-ink text-cream shadow-soft'
                              : 'text-ink-soft hover:bg-cream hover:text-ink',
                          )}
                        >
                          <span className="inline-flex min-w-0 items-center gap-2.5">
                            <item.icon className="h-4 w-4 shrink-0" />
                            <span className="truncate whitespace-nowrap">{item.label}</span>
                          </span>
                          {item.count !== undefined && (
                            <span
                              className={cn(
                                'text-xs tabular-nums',
                                active
                                  ? 'text-cream/80'
                                  : item.accent === 'coral'
                                    ? 'font-semibold text-coral-dark'
                                    : 'text-ink-soft',
                              )}
                            >
                              {item.count}
                            </span>
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>
              ))}
            </nav>
          </aside>

          {/* Main Section Canvas */}
          <div key={activeSection} className="animate-rise min-w-0 space-y-6">
            {activeSection === 'profile' && (
              <>
                <section className="card p-5 sm:p-6">
                  <div className="flex flex-wrap items-start justify-between gap-3 border-b border-line pb-4">
                    <div>
                      <h2 className="font-display text-xl font-semibold text-ink">Profile details</h2>
                      <p className="mt-1 text-xs text-ink-soft">
                        Update how your name appears in version history, collaborative presence, and agent activity.
                      </p>
                    </div>
                    {isNameDirty && (
                      <span className="text-xs font-semibold text-coral-dark">Unsaved changes</span>
                    )}
                  </div>

                  <form onSubmit={handleProfileSubmit} className="mt-5 space-y-4">
                    <div className="grid gap-4 sm:grid-cols-2">
                      <div>
                        <label htmlFor="profile-email" className="label">
                          Email address
                        </label>
                        <input
                          id="profile-email"
                          type="email"
                          value={user.email}
                          readOnly
                          className="input bg-paper/60 text-ink-soft"
                        />
                      </div>
                      <div>
                        <label htmlFor="profile-name" className="label">
                          Display name
                        </label>
                        <input
                          id="profile-name"
                          type="text"
                          value={name}
                          onChange={(e) => {
                            setName(e.target.value);
                            if (profileMsg) setProfileMsg(null);
                            if (profileErr) setProfileErr(null);
                          }}
                          maxLength={80}
                          placeholder="Your name"
                          className="input"
                          readOnly={!authEnabled}
                        />
                      </div>
                    </div>

                    <div className="grid gap-4 border-t border-line pt-4 sm:grid-cols-2">
                      <div>
                        <div className="label">Account ID</div>
                        <div className="flex items-center gap-2">
                          <code className="min-w-0 flex-1 truncate rounded-xl border border-line bg-paper/50 px-3 py-2 font-mono text-xs text-ink">
                            {user.id}
                          </code>
                          <button
                            type="button"
                            onClick={async () => {
                              if (await copyText(user.id)) {
                                setCopiedId(true);
                                window.setTimeout(() => setCopiedId(false), 1500);
                              }
                            }}
                            className="btn btn-outline px-3 py-2 text-xs shrink-0"
                          >
                            {copiedId ? <Check className="h-3.5 w-3.5 text-teal" /> : <Copy className="h-3.5 w-3.5" />}
                            {copiedId ? 'Copied' : 'Copy'}
                          </button>
                        </div>
                      </div>
                      <div>
                        <div className="label">Session mode</div>
                        <div className="rounded-xl border border-line bg-paper/50 px-3 py-2 text-xs text-ink-soft tabular-nums">
                          {authEnabled ? 'Signed-in session' : 'Local single-user mode'}
                          {user.createdAt ? ` · Joined ${relativeTime(user.createdAt)}` : ''}
                        </div>
                      </div>
                    </div>

                    {profileErr && (
                      <p role="alert" className="flex items-center gap-2 rounded-xl border border-coral/30 bg-coral-soft px-3 py-2 text-xs font-medium text-coral-dark">
                        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                        <span>{profileErr}</span>
                      </p>
                    )}
                    {profileMsg && (
                      <p role="status" className="flex items-center justify-between gap-2 rounded-xl border border-teal/30 bg-teal-soft px-3 py-2 text-xs font-medium text-teal-dark">
                        <span className="flex items-center gap-1.5">
                          <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                          {profileMsg}
                        </span>
                        <button
                          type="button"
                          onClick={() => setProfileMsg(null)}
                          className="rounded p-0.5 transition hover:bg-teal/15"
                          aria-label="Dismiss message"
                        >
                          <X className="h-3.5 w-3.5" />
                        </button>
                      </p>
                    )}

                    <div className="flex flex-wrap items-center justify-between gap-3 pt-1">
                      <span className="text-xs text-ink-soft">
                        {authEnabled
                          ? 'Applies across web version history and MCP logs.'
                          : 'Enable server auth to edit your display name or create API keys.'}
                      </span>
                      {authEnabled && (
                        <div className="flex items-center gap-2">
                          {isNameDirty && (
                            <button
                              type="button"
                              onClick={() => {
                                setName(user.name ?? '');
                                setProfileErr(null);
                                setProfileMsg(null);
                              }}
                              className="btn btn-outline px-3 py-2 text-[13px]"
                            >
                              Reset
                            </button>
                          )}
                          <button
                            type="submit"
                            disabled={!isNameDirty || profileMut.isPending}
                            className="btn btn-dark px-4 py-2 text-[13px] disabled:opacity-50"
                          >
                            {profileMut.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                            Save changes
                          </button>
                        </div>
                      )}
                    </div>
                  </form>
                </section>

                {/* Consolidated hairline-divided summary ledger */}
                <section className="card overflow-hidden">
                  <div className="border-b border-line px-5 py-4 sm:px-6">
                    <h2 className="font-display text-lg font-semibold text-ink">Workspace &amp; security overview</h2>
                    <p className="mt-0.5 text-xs text-ink-soft">
                      Quick access to connected agents, credentials, recovery, and instance health.
                    </p>
                  </div>
                  <div className="divide-y divide-line">
                    <button
                      type="button"
                      onClick={() => setSection('agents')}
                      className="group flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left transition hover:bg-cream/60 sm:px-6 cursor-pointer"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-teal-soft text-teal-dark">
                          <Bot className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-ink">Agents &amp; MCP setup</div>
                          <div className="truncate text-xs text-ink-soft tabular-nums">
                            {MCP_TOOL_COUNT} MCP tools · Claude Desktop, Claude Code, Cursor &amp; REST
                          </div>
                        </div>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-ink-soft transition group-hover:translate-x-0.5 group-hover:text-ink">
                        Open
                        <ArrowRight className="h-3.5 w-3.5" />
                      </span>
                    </button>

                    <button
                      type="button"
                      onClick={() => setSection('trash')}
                      className="group flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left transition hover:bg-cream/60 sm:px-6 cursor-pointer"
                    >
                      <div className="flex min-w-0 items-center gap-3">
                        <span
                          className={cn(
                            'flex h-9 w-9 shrink-0 items-center justify-center rounded-xl',
                            trashCount > 0 ? 'bg-coral-soft text-coral-dark' : 'bg-paper text-ink-soft',
                          )}
                        >
                          <Trash2 className="h-4 w-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="text-sm font-semibold text-ink">Trash &amp; recovery</div>
                          <div className="truncate text-xs text-ink-soft tabular-nums">
                            {trashCount === 0
                              ? 'Empty · No deleted charts or projects waiting'
                              : `${trashCount} deleted item${trashCount === 1 ? '' : 's'} ready to restore or purge`}
                          </div>
                        </div>
                      </div>
                      <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-ink-soft transition group-hover:translate-x-0.5 group-hover:text-ink">
                        {trashCount > 0 ? `Review (${trashCount})` : 'Open'}
                        <ArrowRight className="h-3.5 w-3.5" />
                      </span>
                    </button>

                    {authEnabled && (
                      <>
                        <button
                          type="button"
                          onClick={() => setSection('keys')}
                          className="group flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left transition hover:bg-cream/60 sm:px-6 cursor-pointer"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-paper text-ink">
                              <KeyRound className="h-4 w-4" />
                            </span>
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-ink">Scoped API keys</div>
                              <div className="truncate text-xs text-ink-soft tabular-nums">
                                {keysCount} active key{keysCount === 1 ? '' : 's'} for REST &amp; MCP integrations
                              </div>
                            </div>
                          </div>
                          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-ink-soft transition group-hover:translate-x-0.5 group-hover:text-ink">
                            Manage
                            <ArrowRight className="h-3.5 w-3.5" />
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setSection('clients')}
                          className="group flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left transition hover:bg-cream/60 sm:px-6 cursor-pointer"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-paper text-ink">
                              <Laptop className="h-4 w-4" />
                            </span>
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-ink">Connected clients</div>
                              <div className="truncate text-xs text-ink-soft tabular-nums">
                                {clientsCount} paired device{clientsCount === 1 ? '' : 's'} with rotating short-lived tokens
                              </div>
                            </div>
                          </div>
                          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-ink-soft transition group-hover:translate-x-0.5 group-hover:text-ink">
                            Manage
                            <ArrowRight className="h-3.5 w-3.5" />
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setSection('password')}
                          className="group flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left transition hover:bg-cream/60 sm:px-6 cursor-pointer"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-paper text-ink">
                              <Lock className="h-4 w-4" />
                            </span>
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-ink">Password &amp; security</div>
                              <div className="truncate text-xs text-ink-soft">
                                Rotate password and sign out other sessions
                              </div>
                            </div>
                          </div>
                          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-ink-soft transition group-hover:translate-x-0.5 group-hover:text-ink">
                            Change
                            <ArrowRight className="h-3.5 w-3.5" />
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setSection('status')}
                          className="group flex w-full items-center justify-between gap-4 px-5 py-3.5 text-left transition hover:bg-cream/60 sm:px-6 cursor-pointer"
                        >
                          <div className="flex min-w-0 items-center gap-3">
                            <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-paper text-ink">
                              <Activity className="h-4 w-4" />
                            </span>
                            <div className="min-w-0">
                              <div className="text-sm font-semibold text-ink">Server status</div>
                              <div className="truncate text-xs text-ink-soft">
                                {statusQuery.data
                                  ? `Email reset: ${statusQuery.data.emailReset.enabled ? 'Ready' : 'Not configured'} · Backups: ${statusQuery.data.s3Backup.enabled ? 'Enabled' : 'Off'}`
                                  : 'Email reset & S3 backup configuration health'}
                              </div>
                            </div>
                          </div>
                          <span className="inline-flex shrink-0 items-center gap-1 text-xs font-semibold text-ink-soft transition group-hover:translate-x-0.5 group-hover:text-ink">
                            View
                            <ArrowRight className="h-3.5 w-3.5" />
                          </span>
                        </button>
                      </>
                    )}
                  </div>
                </section>
              </>
            )}

            {activeSection === 'agents' && (
              <div className="space-y-6">
                <section className="card p-5 sm:p-6">
                  <div className="flex flex-wrap items-start justify-between gap-4 border-b border-line pb-4">
                    <div>
                      <h2 className="font-display text-xl font-semibold text-ink">Agents &amp; MCP</h2>
                      <p className="mt-1 text-xs text-ink-soft">
                        Connect AI agents to your StitchGrid studio over Streamable HTTP ({mcpEndpoint}), stdio MCP, or the REST API.
                      </p>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <a href="/llms.txt" target="_blank" rel="noreferrer" className="btn btn-outline px-3 py-1.5 text-xs">
                        <Bot className="h-3.5 w-3.5" />
                        /llms.txt
                        <ExternalLink className="h-3 w-3 opacity-70" />
                      </a>
                      <a href="/docs" target="_blank" rel="noreferrer" className="btn btn-dark px-3 py-1.5 text-xs">
                        API docs
                        <ExternalLink className="h-3 w-3 opacity-80" />
                      </a>
                    </div>
                  </div>

                  {authEnabled && (
                    <div className="mt-4 flex flex-wrap items-center gap-2 text-xs">
                      <button type="button" onClick={() => setSection('keys')} className="btn btn-outline px-3 py-1.5 text-xs">
                        <KeyRound className="h-3.5 w-3.5" />
                        API keys ({keysCount})
                      </button>
                      <button type="button" onClick={() => setSection('clients')} className="btn btn-outline px-3 py-1.5 text-xs">
                        <Laptop className="h-3.5 w-3.5" />
                        Connected clients ({clientsCount})
                      </button>
                    </div>
                  )}

                  <div className="mt-5">
                    <McpSetup isAuthenticated={true} />
                  </div>
                </section>

                <section className="card p-5 sm:p-6">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <h3 className="font-display text-lg font-semibold text-ink">
                      MCP tools ({MCP_TOOL_COUNT})
                    </h3>
                    <span className="text-xs text-ink-soft">Charts, garments, projects &amp; drafts</span>
                  </div>
                  <ToolChips />
                </section>

                <section className="card p-5 sm:p-6">
                  <div className="mb-3 flex items-center justify-between gap-2">
                    <h3 className="font-display text-lg font-semibold text-ink">Key REST endpoints</h3>
                    <a href="/docs" target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-xs font-semibold text-teal-dark hover:underline">
                      OpenAPI reference <ExternalLink className="h-3 w-3" />
                    </a>
                  </div>
                  <ul className="grid grid-cols-1 gap-x-6 gap-y-2 font-mono text-[12px] text-ink sm:grid-cols-2">
                    {REST_ENDPOINTS.map(([method, path]) => (
                      <li key={`${method} ${path}`} className="flex min-w-0 items-center gap-2 rounded-lg border border-line/70 bg-white px-2.5 py-1.5">
                        <span
                          className={cn(
                            'inline-block w-11 shrink-0 rounded px-1 py-0.5 text-center text-[10px] font-bold',
                            method === 'GET' && 'bg-teal-soft text-teal-dark',
                            method === 'POST' && 'bg-coral-soft text-coral-dark',
                            method === 'PATCH' && 'bg-butter-soft text-[#7c5506]',
                            method === 'DELETE' && 'bg-paper text-ink-soft',
                          )}
                        >
                          {method}
                        </span>
                        <span className="min-w-0 flex-1 truncate">{path}</span>
                      </li>
                    ))}
                  </ul>
                </section>
              </div>
            )}

            {activeSection === 'trash' && (
              <section className="card p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
                  <div>
                    <h2 className="font-display text-xl font-semibold text-ink">Trash</h2>
                    <p className="mt-1 text-xs text-ink-soft">
                      Deleted charts and projects stay recoverable here until permanently removed.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void trashQuery.refetch()}
                    disabled={trashQuery.isFetching}
                    className="btn btn-outline px-3 py-1.5 text-xs"
                  >
                    <RefreshCw className={cn('h-3.5 w-3.5', trashQuery.isFetching && 'animate-spin')} />
                    Refresh
                  </button>
                </div>

                {(restoreChartMut.isError || purgeChartMut.isError || restoreProjectMut.isError || purgeProjectMut.isError) && (
                  <p role="alert" className="mt-4 flex items-center gap-2 rounded-xl border border-coral/30 bg-coral-soft px-3 py-2 text-xs font-medium text-coral-dark">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>
                      {((restoreChartMut.error || purgeChartMut.error || restoreProjectMut.error || purgeProjectMut.error) as Error)?.message ||
                        'Trash action failed.'}
                    </span>
                  </p>
                )}
                {trashMsg && (
                  <p role="status" className="mt-4 flex items-center justify-between gap-2 rounded-xl border border-teal/30 bg-teal-soft px-3 py-2 text-xs font-medium text-teal-dark">
                    <span className="flex items-center gap-1.5">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      {trashMsg}
                    </span>
                    <button
                      type="button"
                      onClick={() => setTrashMsg(null)}
                      className="rounded p-0.5 transition hover:bg-teal/15"
                      aria-label="Dismiss message"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  </p>
                )}

                <div className="mt-5 space-y-5">
                  {trashQuery.isPending ? (
                    <div className="flex items-center gap-2 py-8 text-xs text-ink-soft">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading trash…
                    </div>
                  ) : trashQuery.isError ? (
                    <p role="alert" className="flex items-center gap-2 rounded-xl border border-coral/30 bg-coral-soft px-3 py-2 text-xs font-medium text-coral-dark">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      <span>Could not load trash.</span>
                    </p>
                  ) : trashCount === 0 ? (
                    <div className="rounded-xl border border-dashed border-line-strong bg-white/60 px-6 py-12 text-center">
                      <Trash2 className="mx-auto h-6 w-6 text-ink-soft/60" />
                      <p className="mt-2 font-display text-lg font-semibold text-ink">Trash is empty</p>
                      <p className="mt-1 text-xs text-ink-soft">Deleted charts and projects will appear here for recovery.</p>
                      <Link to="/" className="btn btn-outline mt-4 px-3.5 py-2 text-xs">
                        <ArrowLeft className="h-3.5 w-3.5" />
                        Back to studio
                      </Link>
                    </div>
                  ) : (
                    <>
                      {trashCharts.length > 0 && (
                        <div>
                          <div className="mb-2 text-[11px] font-semibold tracking-[0.1em] text-ink-soft uppercase">
                            Charts ({trashCharts.length})
                          </div>
                          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-white">
                            {trashCharts.map((c) => {
                              const confirming = confirmPurge?.kind === 'chart' && confirmPurge.id === c.id;
                              return (
                                <li key={c.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
                                  <div className="min-w-0 flex-1">
                                    <p className="truncate text-sm font-semibold text-ink">{c.title}</p>
                                    <p className="mt-0.5 text-[11px] text-ink-soft tabular-nums">
                                      {c.width}×{c.height} · deleted {c.deletedAt ? relativeTime(c.deletedAt) : 'recently'}
                                    </p>
                                  </div>
                                  {confirming ? (
                                    <div className="flex shrink-0 items-center gap-1.5">
                                      <span className="text-[11px] font-medium text-coral-dark">Delete forever?</span>
                                      <button
                                        type="button"
                                        onClick={() => purgeChartMut.mutate(c.id)}
                                        disabled={purgeChartMut.isPending}
                                        className="btn bg-coral-dark px-2.5 py-1 text-[11px] text-white"
                                      >
                                        {purgeChartMut.isPending ? 'Deleting…' : 'Confirm'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmPurge(null)}
                                        className="btn btn-outline px-2.5 py-1 text-[11px]"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  ) : (
                                    <div className="flex shrink-0 items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setTrashMsg(null);
                                          restoreChartMut.mutate(c.id);
                                        }}
                                        disabled={restoreChartMut.isPending}
                                        className="btn btn-outline px-2.5 py-1.5 text-[11.5px]"
                                      >
                                        <RotateCcw className="h-3 w-3" /> Restore
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setTrashMsg(null);
                                          setConfirmPurge({ kind: 'chart', id: c.id });
                                        }}
                                        className="icon-btn text-coral-dark hover:bg-coral-soft"
                                        aria-label={`Permanently delete ${c.title}`}
                                        title="Delete forever"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      )}

                      {trashProjects.length > 0 && (
                        <div>
                          <div className="mb-2 text-[11px] font-semibold tracking-[0.1em] text-ink-soft uppercase">
                            Projects ({trashProjects.length})
                          </div>
                          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-white">
                            {trashProjects.map((pr) => {
                              const confirming = confirmPurge?.kind === 'project' && confirmPurge.id === pr.id;
                              return (
                                <li key={pr.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-xs">
                                  <div className="min-w-0 flex-1">
                                    <p className="truncate text-sm font-semibold text-ink">{pr.title}</p>
                                    <p className="mt-0.5 text-[11px] text-ink-soft tabular-nums">
                                      {pr.partCount} part{pr.partCount === 1 ? '' : 's'} · deleted {pr.deletedAt ? relativeTime(pr.deletedAt) : 'recently'}
                                    </p>
                                  </div>
                                  {confirming ? (
                                    <div className="flex shrink-0 items-center gap-1.5">
                                      <span className="text-[11px] font-medium text-coral-dark">Delete project &amp; parts?</span>
                                      <button
                                        type="button"
                                        onClick={() => purgeProjectMut.mutate(pr.id)}
                                        disabled={purgeProjectMut.isPending}
                                        className="btn bg-coral-dark px-2.5 py-1 text-[11px] text-white"
                                      >
                                        {purgeProjectMut.isPending ? 'Deleting…' : 'Confirm'}
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => setConfirmPurge(null)}
                                        className="btn btn-outline px-2.5 py-1 text-[11px]"
                                      >
                                        Cancel
                                      </button>
                                    </div>
                                  ) : (
                                    <div className="flex shrink-0 items-center gap-1.5">
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setTrashMsg(null);
                                          restoreProjectMut.mutate(pr.id);
                                        }}
                                        disabled={restoreProjectMut.isPending}
                                        className="btn btn-outline px-2.5 py-1.5 text-[11.5px]"
                                      >
                                        <RotateCcw className="h-3 w-3" /> Restore
                                      </button>
                                      <button
                                        type="button"
                                        onClick={() => {
                                          setTrashMsg(null);
                                          setConfirmPurge({ kind: 'project', id: pr.id });
                                        }}
                                        className="icon-btn text-coral-dark hover:bg-coral-soft"
                                        aria-label={`Permanently delete ${pr.title}`}
                                        title="Delete forever"
                                      >
                                        <Trash2 className="h-3.5 w-3.5" />
                                      </button>
                                    </div>
                                  )}
                                </li>
                              );
                            })}
                          </ul>
                        </div>
                      )}
                    </>
                  )}
                </div>
              </section>
            )}

            {activeSection === 'password' && authEnabled && (
              <section className="card p-5 sm:p-6">
                <div className="border-b border-line pb-4">
                  <h2 className="font-display text-xl font-semibold text-ink">Password &amp; security</h2>
                  <p className="mt-1 text-xs text-ink-soft">
                    Changing your password signs out all other sessions and revokes all existing API keys.
                  </p>
                </div>

                <form onSubmit={handlePasswordSubmit} className="mt-5 max-w-md space-y-4">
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
                    <p role="alert" className="flex items-center gap-2 rounded-xl border border-coral/30 bg-coral-soft px-3 py-2 text-xs font-medium text-coral-dark">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      <span>{pwErr}</span>
                    </p>
                  )}
                  {pwMsg && (
                    <p role="status" className="flex items-center gap-1.5 rounded-xl border border-teal/30 bg-teal-soft px-3 py-2 text-xs font-medium text-teal-dark">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      {pwMsg}
                    </p>
                  )}
                  <div className="flex justify-end pt-1">
                    <button type="submit" disabled={passwordMut.isPending} className="btn btn-primary px-4 py-2 text-[13px]">
                      {passwordMut.isPending && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      Update password
                    </button>
                  </div>
                </form>
              </section>
            )}

            {activeSection === 'keys' && authEnabled && (
              <section className="space-y-5">
                <div className="card p-5 sm:p-6">
                  <div className="border-b border-line pb-4">
                    <h2 className="font-display text-xl font-semibold text-ink">API keys</h2>
                    <p className="mt-1 text-xs leading-relaxed text-ink-soft">
                      Use keys with MCP agents or scripts via{' '}
                      <code className="rounded bg-ink/5 px-1.5 py-0.5 font-mono text-[11px]">Authorization: Bearer &lt;key&gt;</code>.
                      Keys obey their scopes and optional chart restrictions; only the prefix is stored after creation.
                    </p>
                  </div>

                  <form onSubmit={handleCreateKey} className="mt-5 space-y-3.5">
                    <div className="flex flex-col gap-2 sm:flex-row">
                      <input
                        type="text"
                        value={newKeyName}
                        onChange={(e) => setNewKeyName(e.target.value)}
                        maxLength={80}
                        placeholder="Key label (e.g. Claude Code on laptop)"
                        className="input flex-1 py-2 text-[13px]"
                      />
                      <select
                        value={newKeyExpiry === null ? 'never' : String(newKeyExpiry)}
                        onChange={(e) => setNewKeyExpiry(e.target.value === 'never' ? null : Number(e.target.value))}
                        className="input w-auto py-2 text-[12.5px] font-semibold sm:w-44"
                        aria-label="Key expiry"
                      >
                        <option value="30">Expires in 30 days</option>
                        <option value="90">Expires in 90 days</option>
                        <option value="365">Expires in 1 year</option>
                        <option value="never">Never expires</option>
                      </select>
                      <button
                        type="submit"
                        disabled={createKeyMut.isPending || newKeyScopes.length === 0}
                        className="btn btn-dark px-4 py-2 text-[13px] shrink-0"
                      >
                        {createKeyMut.isPending ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
                        Create key
                      </button>
                    </div>

                    <div className="grid gap-2 border-t border-line pt-3 sm:grid-cols-2 lg:grid-cols-3">
                      {KEY_SCOPES.map((scope) => (
                        <label
                          key={scope}
                          className="flex items-start gap-2 rounded-xl border border-line bg-white/80 px-3 py-2 text-xs cursor-pointer hover:border-line-strong"
                        >
                          <input
                            type="checkbox"
                            checked={newKeyScopes.includes(scope)}
                            onChange={() => toggleNewKeyScope(scope)}
                            className="mt-0.5 h-3.5 w-3.5 accent-teal"
                          />
                          <span className="min-w-0">
                            <span className="block font-mono text-[11px] font-semibold text-ink">{scope}</span>
                            <span className="block text-[11px] text-ink-soft">{SCOPE_LABELS[scope]}</span>
                          </span>
                        </label>
                      ))}
                    </div>

                    <details className="rounded-xl border border-line bg-paper/45 px-3.5 py-2.5 text-xs">
                      <summary className="cursor-pointer font-semibold text-ink-soft">
                        Limit access to specific charts{' '}
                        {newKeyChartIds.length > 0 ? `(${newKeyChartIds.length} selected)` : '(all charts allowed)'}
                      </summary>
                      {chartsQuery.data?.charts.length ? (
                        <div className="mt-2.5 max-h-40 space-y-1.5 overflow-y-auto pr-1">
                          {chartsQuery.data.charts.map((c) => (
                            <label key={c.id} className="flex items-center gap-2 text-xs text-ink">
                              <input
                                type="checkbox"
                                checked={newKeyChartIds.includes(c.id)}
                                onChange={() =>
                                  setNewKeyChartIds((prev) =>
                                    prev.includes(c.id) ? prev.filter((x) => x !== c.id) : [...prev, c.id],
                                  )
                                }
                                className="h-3.5 w-3.5 accent-teal"
                              />
                              <span className="truncate font-medium">{c.title}</span>
                              <code className="ml-auto shrink-0 font-mono text-[10.5px] text-ink-soft">{c.id}</code>
                            </label>
                          ))}
                          {newKeyChartIds.length > 0 && (
                            <button
                              type="button"
                              onClick={() => setNewKeyChartIds([])}
                              className="text-[11px] font-semibold text-teal-dark hover:underline"
                            >
                              Clear selection (allow all charts)
                            </button>
                          )}
                        </div>
                      ) : (
                        <p className="mt-1.5 text-[11px] text-ink-soft">No charts yet.</p>
                      )}
                    </details>
                  </form>

                  {revealedKey && (
                    <div className="mt-4 rounded-xl border border-teal/35 bg-teal-soft p-3.5">
                      <p className="text-[11px] font-semibold tracking-wide text-teal-dark uppercase">
                        Copy your key now — it won&apos;t be shown again
                      </p>
                      <div className="mt-2 flex items-center gap-2">
                        <code className="min-w-0 flex-1 overflow-x-auto rounded-lg border border-teal/20 bg-white px-3 py-2 font-mono text-xs text-ink">
                          {revealedKey}
                        </code>
                        <button
                          type="button"
                          onClick={async () => {
                            if (await copyText(revealedKey)) {
                              setCopiedKey(true);
                              window.setTimeout(() => setCopiedKey(false), 1800);
                            }
                          }}
                          className="btn btn-outline px-3 py-2 text-xs shrink-0"
                        >
                          {copiedKey ? <Check className="h-3.5 w-3.5 text-teal" /> : <Copy className="h-3.5 w-3.5" />}
                          {copiedKey ? 'Copied' : 'Copy'}
                        </button>
                      </div>
                    </div>
                  )}

                  {keyErr && (
                    <p role="alert" className="mt-4 flex items-center gap-2 rounded-xl border border-coral/30 bg-coral-soft px-3 py-2 text-xs font-medium text-coral-dark">
                      <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                      <span>{keyErr}</span>
                    </p>
                  )}
                  {keyMsg && !keyErr && (
                    <p role="status" className="mt-4 flex items-center gap-1.5 rounded-xl border border-teal/30 bg-teal-soft px-3 py-2 text-xs font-medium text-teal-dark">
                      <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                      {keyMsg}
                    </p>
                  )}
                </div>

                <div className="card overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5">
                    <h3 className="font-display text-base font-semibold text-ink tabular-nums">
                      Active keys ({keysCount})
                    </h3>
                    {keysCount > 0 &&
                      (confirmRevokeAll ? (
                        <div className="flex items-center gap-2 text-xs">
                          <span className="text-coral-dark">Revoke all API keys?</span>
                          <button
                            type="button"
                            onClick={() => revokeAllMut.mutate()}
                            disabled={revokeAllMut.isPending}
                            className="btn bg-coral-dark px-2.5 py-1 text-xs text-white"
                          >
                            {revokeAllMut.isPending ? 'Revoking…' : 'Yes, revoke all'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmRevokeAll(false)}
                            className="btn btn-outline px-2.5 py-1 text-xs"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmRevokeAll(true)}
                          className="text-xs font-semibold text-coral-dark hover:underline"
                        >
                          Revoke all keys
                        </button>
                      ))}
                  </div>

                  {keysQuery.isPending ? (
                    <div className="flex items-center gap-2 p-6 text-xs text-ink-soft">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      Loading API keys…
                    </div>
                  ) : keysCount === 0 ? (
                    <div className="p-8 text-center text-xs text-ink-soft">
                      No API keys yet. Create one above to connect an MCP agent or CLI tool.
                    </div>
                  ) : (
                    <ul className="divide-y divide-line bg-white">
                      {keysQuery.data!.apiKeys.map((k) => (
                        <li key={k.id} className="px-5 py-3.5">
                          <div className="flex items-start justify-between gap-4">
                            <div className="min-w-0 space-y-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="text-sm font-semibold text-ink">{k.name}</span>
                                <span className="text-xs font-mono text-ink-soft">{k.prefix}…</span>
                                {k.expired && <span className="text-xs font-semibold text-coral-dark">Expired</span>}
                              </div>
                              <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-soft tabular-nums">
                                <span>Scopes: {k.scopes.join(', ')}</span>
                                <span aria-hidden="true">·</span>
                                <span>Created {relativeTime(k.createdAt)}</span>
                                <span aria-hidden="true">·</span>
                                <span>{k.expiresAt ? `${k.expired ? 'Expired' : 'Expires'} ${relativeTime(k.expiresAt)}` : 'Never expires'}</span>
                                <span aria-hidden="true">·</span>
                                <span>{k.lastUsedAt ? `Used ${relativeTime(k.lastUsedAt)}` : 'Never used'}</span>
                                {k.chartIds && k.chartIds.length > 0 && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="text-teal-dark">
                                      {k.chartIds.length} chart{k.chartIds.length === 1 ? '' : 's'} only
                                    </span>
                                  </>
                                )}
                              </div>
                              {k.lastUsedIp && (
                                <div className="truncate text-[11px] text-ink-soft" title={k.lastUsedUserAgent ?? undefined}>
                                  Last request from <span className="font-mono">{k.lastUsedIp}</span>
                                  {k.lastUsedUserAgent ? ` · ${k.lastUsedUserAgent}` : ''}
                                </div>
                              )}
                            </div>

                            <div className="flex shrink-0 items-center gap-1">
                              <button
                                type="button"
                                onClick={() => void toggleKeyActivity(k.id)}
                                className="btn btn-outline px-2.5 py-1.5 text-xs"
                                title="View recent request audit log"
                              >
                                Activity
                                {expandedKeyId === k.id ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                              </button>
                              <button
                                type="button"
                                onClick={() => rotateKeyMut.mutate(k.id)}
                                disabled={rotateKeyMut.isPending}
                                className="icon-btn text-ink-soft hover:bg-ink/5"
                                aria-label={`Rotate ${k.name}`}
                                title="Rotate key"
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
                            <div className="mt-3 rounded-xl border border-line bg-paper/50 p-3 text-xs">
                              {!keyActivity[k.id] ? (
                                <span className="inline-flex items-center gap-1.5 text-ink-soft">
                                  <Loader2 className="h-3 w-3 animate-spin" /> Loading activity…
                                </span>
                              ) : keyActivity[k.id]!.length === 0 ? (
                                <span className="text-ink-soft">No recorded requests yet.</span>
                              ) : (
                                <table className="w-full text-left font-mono text-[11px] tabular-nums">
                                  <thead>
                                    <tr className="border-b border-line text-ink-soft">
                                      <th className="py-1.5 pr-3 font-semibold">Method</th>
                                      <th className="py-1.5 pr-3 font-semibold">Path</th>
                                      <th className="py-1.5 pr-3 text-right font-semibold">Status</th>
                                      <th className="py-1.5 text-right font-semibold">When</th>
                                    </tr>
                                  </thead>
                                  <tbody className="divide-y divide-line/60">
                                    {keyActivity[k.id]!.slice(0, 20).map((a) => (
                                      <tr key={a.id}>
                                        <td className="py-1.5 pr-3 font-semibold text-ink">{a.method}</td>
                                        <td className="max-w-xs truncate py-1.5 pr-3 text-ink-soft" title={a.path}>
                                          {a.path}
                                        </td>
                                        <td className="py-1.5 pr-3 text-right text-ink">{a.status ?? '—'}</td>
                                        <td className="py-1.5 text-right text-ink-soft">{relativeTime(a.createdAt)}</td>
                                      </tr>
                                    ))}
                                  </tbody>
                                </table>
                              )}
                            </div>
                          )}
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </section>
            )}

            {activeSection === 'clients' && authEnabled && (
              <section className="space-y-5">
                <div className="card p-5 sm:p-6">
                  <div className="border-b border-line pb-4">
                    <h2 className="font-display text-xl font-semibold text-ink">Connected clients &amp; remote MCP</h2>
                    <p className="mt-1 text-xs leading-relaxed text-ink-soft">
                      Connect remote MCP agents directly over Streamable HTTP or pair a local CLI client using rotating short-lived tokens.
                    </p>
                  </div>

                  <div className="mt-4 grid gap-4 md:grid-cols-2">
                    <div className="rounded-xl border border-line bg-white p-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-ink">Streamable HTTP MCP endpoint</span>
                        <button
                          type="button"
                          onClick={async () => {
                            if (await copyText(mcpEndpoint)) {
                              setCopiedMcpUrl(true);
                              window.setTimeout(() => setCopiedMcpUrl(false), 1500);
                            }
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-dark hover:underline"
                        >
                          {copiedMcpUrl ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                          {copiedMcpUrl ? 'Copied' : 'Copy URL'}
                        </button>
                      </div>
                      <pre className="mt-2 overflow-x-auto rounded-lg bg-forest px-3 py-2 font-mono text-[11px] text-[#e9f2ee]">
                        {mcpEndpoint}
                      </pre>
                      <p className="mt-2 text-[11px] text-ink-soft">
                        Send requests with <code className="font-mono">Authorization: Bearer sg_...</code>.
                      </p>
                    </div>

                    <div className="rounded-xl border border-line bg-white p-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-ink">Device pairing command</span>
                        <button
                          type="button"
                          onClick={async () => {
                            if (await copyText(pairCommand)) {
                              setCopiedPairCmd(true);
                              window.setTimeout(() => setCopiedPairCmd(false), 1500);
                            }
                          }}
                          className="inline-flex items-center gap-1 text-[11px] font-semibold text-teal-dark hover:underline"
                        >
                          {copiedPairCmd ? <Check className="h-3 w-3" /> : <Copy className="h-3 w-3" />}
                          {copiedPairCmd ? 'Copied' : 'Copy command'}
                        </button>
                      </div>
                      <pre className="mt-2 overflow-x-auto rounded-lg bg-forest px-3 py-2 font-mono text-[11px] text-[#e9f2ee]">
                        {pairCommand}
                      </pre>
                      <p className="mt-2 text-[11px] text-ink-soft">
                        Saves credentials to <code className="font-mono">~/.config/stitchgrid/credentials.json</code> and refreshes tokens automatically.
                      </p>
                    </div>
                  </div>
                </div>

                {keyErr && (
                  <p role="alert" className="flex items-center gap-2 rounded-xl border border-coral/30 bg-coral-soft px-3 py-2 text-xs font-medium text-coral-dark">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>{keyErr}</span>
                  </p>
                )}

                <div className="card overflow-hidden">
                  <div className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-5 py-3.5">
                    <h3 className="font-display text-base font-semibold text-ink tabular-nums">
                      Paired clients ({clientsCount})
                    </h3>
                    {clientsCount > 0 &&
                      (confirmRevokeAllClients ? (
                        <div className="flex items-center gap-2 text-xs">
                          <span className="text-coral-dark">Disconnect all paired clients?</span>
                          <button
                            type="button"
                            onClick={() => revokeAllClientsMut.mutate()}
                            disabled={revokeAllClientsMut.isPending}
                            className="btn bg-coral-dark px-2.5 py-1 text-xs text-white"
                          >
                            {revokeAllClientsMut.isPending ? 'Disconnecting…' : 'Yes, disconnect all'}
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmRevokeAllClients(false)}
                            className="btn btn-outline px-2.5 py-1 text-xs"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmRevokeAllClients(true)}
                          className="text-xs font-semibold text-coral-dark hover:underline"
                        >
                          Disconnect all
                        </button>
                      ))}
                  </div>

                  {clientsQuery.isPending ? (
                    <div className="flex items-center gap-2 p-6 text-xs text-ink-soft">
                      <Loader2 className="h-3.5 w-3.5 animate-spin" /> Loading connected clients…
                    </div>
                  ) : clientsCount === 0 ? (
                    <div className="p-8 text-center text-xs text-ink-soft">
                      No paired clients yet. Run <code className="font-mono">bun run pair</code> to connect one.
                    </div>
                  ) : (
                    <ul className="divide-y divide-line bg-white">
                      {clientsQuery.data!.clients.map((c) => (
                        <li key={c.id} className="flex items-start justify-between gap-4 px-5 py-3.5">
                          <div className="min-w-0 space-y-1">
                            <div className="flex flex-wrap items-center gap-2">
                              <span className="text-sm font-semibold text-ink">{c.name}</span>
                              {c.clientName && (
                                <span className="text-xs text-ink-soft">
                                  {c.clientName}
                                  {c.clientVersion ? ` v${c.clientVersion}` : ''}
                                </span>
                              )}
                            </div>
                            <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs text-ink-soft tabular-nums">
                              <span>Scopes: {c.scopes.join(', ')}</span>
                              <span aria-hidden="true">·</span>
                              <span>Paired {relativeTime(c.createdAt)}</span>
                              <span aria-hidden="true">·</span>
                              <span>{c.lastSeenAt ? `Active ${relativeTime(c.lastSeenAt)}` : 'Not used yet'}</span>
                              {c.chartIds && c.chartIds.length > 0 && (
                                <>
                                  <span aria-hidden="true">·</span>
                                  <span className="text-teal-dark">
                                    {c.chartIds.length} chart{c.chartIds.length === 1 ? '' : 's'} only
                                  </span>
                                </>
                              )}
                            </div>
                            <div className="truncate text-[11px] text-ink-soft tabular-nums">
                              {c.accessPrefix ? <code className="font-mono">{c.accessPrefix}…</code> : 'No active token'}
                              {c.accessExpiresAt ? ` · Token rotates ${relativeTime(c.accessExpiresAt)}` : ''}
                              {c.lastUsedIp ? ` · From ${c.lastUsedIp}` : ''}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => revokeClientMut.mutate(c.id)}
                            disabled={revokeClientMut.isPending}
                            className="btn btn-outline shrink-0 px-3 py-1.5 text-xs text-coral-dark"
                          >
                            Disconnect
                          </button>
                        </li>
                      ))}
                    </ul>
                  )}
                </div>
              </section>
            )}

            {activeSection === 'status' && authEnabled && (
              <section className="card p-5 sm:p-6">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-4">
                  <div>
                    <h2 className="font-display text-xl font-semibold text-ink">Server configuration status</h2>
                    <p className="mt-1 text-xs text-ink-soft">
                      Non-secret health indicators for email recovery and automated backups.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => void statusQuery.refetch()}
                    disabled={statusQuery.isFetching}
                    className="btn btn-outline px-3 py-1.5 text-xs"
                  >
                    <RefreshCw className={cn('h-3.5 w-3.5', statusQuery.isFetching && 'animate-spin')} />
                    Refresh
                  </button>
                </div>

                {statusQuery.isPending ? (
                  <div className="flex items-center gap-2 py-8 text-xs text-ink-soft">
                    <Loader2 className="h-3.5 w-3.5 animate-spin" /> Checking server status…
                  </div>
                ) : statusQuery.isError || !statusQuery.data ? (
                  <p role="alert" className="mt-4 flex items-center gap-2 rounded-xl border border-coral/30 bg-coral-soft px-3 py-2 text-xs font-medium text-coral-dark">
                    <AlertCircle className="h-3.5 w-3.5 shrink-0" />
                    <span>Could not load server status.</span>
                  </p>
                ) : (
                  <div className="mt-5 grid gap-4 md:grid-cols-2">
                    <div className="rounded-xl border border-line bg-white p-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-ink">Password reset email</span>
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 text-xs font-semibold',
                            statusQuery.data.emailReset.enabled ? 'text-teal-dark' : 'text-coral-dark',
                          )}
                        >
                          <Shield className="h-3.5 w-3.5" />
                          {statusQuery.data.emailReset.enabled
                            ? `Ready (${statusQuery.data.emailReset.provider})`
                            : 'Not configured'}
                        </span>
                      </div>
                      <dl className="mt-3 divide-y divide-line text-xs">
                        <div className="flex items-center justify-between py-2">
                          <dt className="text-ink-soft">Sender address</dt>
                          <dd className="font-semibold text-ink">{statusQuery.data.emailReset.fromValid ? 'Valid' : 'Missing / invalid'}</dd>
                        </div>
                        <div className="flex items-center justify-between py-2">
                          <dt className="text-ink-soft">Public URL</dt>
                          <dd className="font-semibold text-ink">{statusQuery.data.emailReset.publicUrlValid ? 'Valid' : 'Missing / invalid'}</dd>
                        </div>
                      </dl>
                      {statusQuery.data.emailReset.lastError && (
                        <div className="mt-2 rounded-lg bg-coral-soft px-3 py-2 text-xs font-medium text-coral-dark">
                          Last error: {statusQuery.data.emailReset.lastError}
                        </div>
                      )}
                    </div>

                    <div className="rounded-xl border border-line bg-white p-4">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-sm font-semibold text-ink">S3 automatic backup</span>
                        <span
                          className={cn(
                            'inline-flex items-center gap-1 text-xs font-semibold',
                            statusQuery.data.s3Backup.enabled ? 'text-teal-dark' : 'text-ink-soft',
                          )}
                        >
                          {statusQuery.data.s3Backup.enabled
                            ? statusQuery.data.s3Backup.intervalHours > 0
                              ? `Every ${statusQuery.data.s3Backup.intervalHours}h`
                              : 'Manual only'
                            : 'Disabled'}
                        </span>
                      </div>
                      <dl className="mt-3 divide-y divide-line text-xs">
                        <div className="flex items-center justify-between py-2">
                          <dt className="text-ink-soft">Last scheduled run</dt>
                          <dd className="font-semibold text-ink tabular-nums">
                            {statusQuery.data.s3Backup.lastRunAt ? relativeTime(statusQuery.data.s3Backup.lastRunAt) : 'Not yet this uptime'}
                          </dd>
                        </div>
                      </dl>
                      {statusQuery.data.s3Backup.configError && (
                        <div className="mt-2 rounded-lg bg-coral-soft px-3 py-2 text-xs font-medium text-coral-dark">
                          Config error: {statusQuery.data.s3Backup.configError}
                        </div>
                      )}
                      {statusQuery.data.s3Backup.lastError && (
                        <div className="mt-2 rounded-lg bg-coral-soft px-3 py-2 text-xs font-medium text-coral-dark">
                          Last error: {statusQuery.data.s3Backup.lastError}
                        </div>
                      )}
                    </div>
                  </div>
                )}
              </section>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
