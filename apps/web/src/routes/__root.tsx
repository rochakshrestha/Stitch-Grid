import { Suspense, lazy, useEffect, useState } from 'react';
import { Outlet, createRootRoute } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2 } from 'lucide-react';
import { AuthContext } from '@/lib/auth';
import { AuthGate } from '@/components/AuthGate';
import { InstantTooltipProvider } from '@/components/InstantTooltip';
import { api, type AuthMe, type AuthUser } from '@/lib/api';

const LandingHomeView = lazy(() =>
  import('@/components/LandingHomeView').then((m) => ({ default: m.LandingHomeView })),
);

export const Route = createRootRoute({
  component: RootLayout,
  notFoundComponent: NotFound,
  errorComponent: RootErrorBoundary,
});

function RootLayout() {
  const queryClient = useQueryClient();
  const [showAuth, setShowAuth] = useState<boolean>(() => {
    if (typeof window === 'undefined') return false;
    const params = new URLSearchParams(window.location.search);
    return Boolean(params.get('resetToken')?.trim() || params.get('auth') === '1');
  });
  const meQuery = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: api.me,
    retry: false,
    staleTime: 30_000,
  });

  useEffect(() => {
    const onUnauthorized = () => {
      queryClient.setQueryData<AuthMe>(['auth', 'me'], (prev) => ({
        authEnabled: true,
        allowSignup: prev?.allowSignup ?? true,
        passwordResetEmailEnabled: prev?.passwordResetEmailEnabled ?? false,
        user: null,
      }));
      queryClient.removeQueries({
        predicate: (query) => !(query.queryKey[0] === 'auth' && query.queryKey[1] === 'me'),
      });
    };
    window.addEventListener('stitchgrid:unauthorized', onUnauthorized);
    return () => window.removeEventListener('stitchgrid:unauthorized', onUnauthorized);
  }, [queryClient]);

  const logout = async () => {
    // Only clear local auth state after the server confirms the session was revoked.
    await api.logout();
    try {
      for (let i = window.localStorage.length - 1; i >= 0; i--) {
        const key = window.localStorage.key(i);
        if (key && key.startsWith('stitchgrid.')) window.localStorage.removeItem(key);
      }
    } catch {
      /* ignore storage access errors */
    }
    queryClient.setQueryData<AuthMe>(['auth', 'me'], (prev) => ({
      authEnabled: prev?.authEnabled ?? true,
      allowSignup: prev?.allowSignup ?? true,
      passwordResetEmailEnabled: prev?.passwordResetEmailEnabled ?? false,
      user: null,
    }));
    queryClient.removeQueries({
      predicate: (query) => !(query.queryKey[0] === 'auth' && query.queryKey[1] === 'me'),
    });
  };

  if (meQuery.isPending) {
    return (
      <div className="paper-dots flex min-h-screen items-center justify-center px-5">
        <div className="inline-flex items-center gap-2 text-sm font-medium text-ink-soft">
          <Loader2 className="h-4 w-4 animate-spin" />
          Opening your studio…
        </div>
      </div>
    );
  }

  if (meQuery.isError) {
    return (
      <div className="paper-dots flex min-h-screen items-center justify-center px-5">
        <div className="card max-w-md p-6 text-center">
          <p className="font-display text-2xl font-semibold">The studio is offline</p>
          <p className="mt-2 text-sm leading-relaxed text-ink-soft">
            The web app is up, but the StitchGrid API didn’t answer. Start it with{' '}
            <code className="rounded bg-ink/5 px-1.5 py-0.5 font-mono text-xs">bun run dev</code> and try again.
          </p>
          {(meQuery.error as Error)?.message && <p className="mt-3 text-xs text-coral-dark">{(meQuery.error as Error).message}</p>}
          <button type="button" onClick={() => void meQuery.refetch()} className="btn btn-outline mt-4">
            Try again
          </button>
        </div>
      </div>
    );
  }

  const authEnabled = meQuery.data?.authEnabled ?? true;
  const allowSignup = meQuery.data?.allowSignup ?? true;
  const inviteRequired = meQuery.data?.inviteRequired ?? false;
  const passwordResetEmailEnabled = meQuery.data?.passwordResetEmailEnabled ?? false;

  if (authEnabled && !meQuery.data?.user) {
    if (!showAuth) {
      return (
        <Suspense
          fallback={
            <div className="paper-dots flex min-h-screen items-center justify-center px-5">
              <div className="inline-flex items-center gap-2 text-sm font-medium text-ink-soft">
                <Loader2 className="h-4 w-4 animate-spin" />
                Loading StitchGrid…
              </div>
            </div>
          }
        >
          <LandingHomeView
            mode="public"
            onSignIn={() => setShowAuth(true)}
            onNewGarment={() => setShowAuth(true)}
            onNewChart={() => setShowAuth(true)}
          />
        </Suspense>
      );
    }
    return (
      <AuthGate
        allowSignup={allowSignup}
        inviteRequired={inviteRequired}
        passwordResetEmailEnabled={passwordResetEmailEnabled}
        onBackToHome={() => setShowAuth(false)}
        onAuthenticated={(authenticatedUser) => {
          setShowAuth(false);
          queryClient.setQueryData<AuthMe>(['auth', 'me'], {
            authEnabled: true,
            allowSignup,
            inviteRequired,
            passwordResetEmailEnabled,
            user: authenticatedUser,
          });
          queryClient.removeQueries({
            predicate: (query) => !(query.queryKey[0] === 'auth' && query.queryKey[1] === 'me'),
          });
        }}
      />
    );
  }

  const user: AuthUser = meQuery.data?.user ?? {
    id: 'usr_local',
    email: 'local@stitchgrid.local',
    name: 'Local Studio',
    createdAt: '',
  };

  return (
    <AuthContext.Provider value={{ user, authEnabled, logout }}>
      <Outlet />
      <InstantTooltipProvider />
    </AuthContext.Provider>
  );
}

function NotFound() {
  return (
    <div className="paper-dots flex min-h-screen flex-col items-center justify-center px-6 text-center">
      <div className="font-display text-7xl font-semibold text-coral">404</div>
      <h1 className="mt-3 font-display text-3xl font-semibold">This square is empty</h1>
      <p className="mt-2 max-w-md text-ink-soft">The page you were looking for isn’t part of this chart.</p>
      <a href="/" className="btn btn-dark mt-6">
        Back to StitchGrid
      </a>
    </div>
  );
}

function RootErrorBoundary({ error, reset }: { error: unknown; reset: () => void }) {
  const message = error instanceof Error && error.message ? error.message : 'An unexpected error occurred in the interface.';
  return (
    <div className="paper-dots flex min-h-screen flex-col items-center justify-center px-6 text-center">
      <div className="card max-w-md p-6">
        <h1 className="font-display text-2xl font-semibold text-ink">Something went wrong</h1>
        <p className="mt-2 text-sm leading-relaxed text-ink-soft">{message}</p>
        <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
          <button type="button" onClick={reset} className="btn btn-dark px-4 py-2 text-xs">
            Try again
          </button>
          <a href="/" className="btn btn-outline px-4 py-2 text-xs">
            Back to StitchGrid
          </a>
        </div>
      </div>
    </div>
  );
}
