import { useEffect, useState, type FormEvent } from 'react';
import { Outlet, createRootRoute } from '@tanstack/react-router';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Loader2, LockKeyhole } from 'lucide-react';
import { Brand } from '@/components/Brand';
import { AuthContext } from '@/lib/auth';
import { api, type AuthUser } from '@/lib/api';
import { cn } from '@/lib/utils';

export const Route = createRootRoute({
  component: RootLayout,
  notFoundComponent: NotFound,
});

function RootLayout() {
  const queryClient = useQueryClient();
  const meQuery = useQuery({
    queryKey: ['auth', 'me'],
    queryFn: api.me,
    retry: false,
    staleTime: 30_000,
  });

  useEffect(() => {
    const onUnauthorized = () => {
      queryClient.setQueryData(['auth', 'me'], { authEnabled: true, user: null });
      queryClient.removeQueries({
        predicate: (query) => !(query.queryKey[0] === 'auth' && query.queryKey[1] === 'me'),
      });
    };
    window.addEventListener('stitchgrid:unauthorized', onUnauthorized);
    return () => window.removeEventListener('stitchgrid:unauthorized', onUnauthorized);
  }, [queryClient]);

  const logout = async () => {
    try {
      await api.logout();
    } catch {
      /* clear local state even if the request failed */
    }
    queryClient.setQueryData(['auth', 'me'], { authEnabled: true, user: null });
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

  const user = meQuery.data?.user ?? null;
  if (!user) {
    return (
      <AuthPage
        onAuthed={(nextUser) => {
          queryClient.setQueryData(['auth', 'me'], { authEnabled: true, user: nextUser });
        }}
      />
    );
  }

  return (
    <AuthContext.Provider value={{ user, logout }}>
      <Outlet />
    </AuthContext.Provider>
  );
}

function AuthPage({ onAuthed }: { onAuthed: (user: AuthUser) => void }) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [name, setName] = useState('');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setPending(true);
    setError(null);
    try {
      const result =
        mode === 'login'
          ? await api.login({ email: email.trim(), password })
          : await api.register({ email: email.trim(), password, name: name.trim() || undefined });
      onAuthed(result.user);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not sign in.');
      setPending(false);
    }
  };

  return (
    <div className="paper-dots flex min-h-screen items-center justify-center px-5 py-10">
      <div className="w-full max-w-md">
        <div className="mb-6 flex justify-center">
          <Brand />
        </div>
        <div className="card p-6 shadow-pop sm:p-7">
          <span className="pill bg-teal-soft text-teal-dark">
            <LockKeyhole className="h-3.5 w-3.5" />
            Private stitch studio
          </span>
          <h1 className="mt-4 font-display text-3xl font-semibold tracking-tight">
            {mode === 'login' ? 'Welcome back' : 'Create your studio'}
          </h1>
          <p className="mt-2 text-sm leading-relaxed text-ink-soft">
            {mode === 'login'
              ? 'Sign in to open your charts, projects and agent connections.'
              : 'Your account keeps charts and projects private. Accounts are local to this StitchGrid database.'}
          </p>

          <form onSubmit={(event) => void submit(event)} className="mt-6 space-y-4">
            {mode === 'register' && (
              <div>
                <label htmlFor="auth-name" className="label">
                  Name <span className="font-normal normal-case opacity-70">(optional)</span>
                </label>
                <input
                  id="auth-name"
                  className="input"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  autoComplete="name"
                  maxLength={80}
                  placeholder="Your name"
                />
              </div>
            )}
            <div>
              <label htmlFor="auth-email" className="label">
                Email
              </label>
              <input
                id="auth-email"
                type="email"
                required
                className="input"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                autoComplete="email"
                placeholder="you@example.com"
              />
            </div>
            <div>
              <label htmlFor="auth-password" className="label">
                Password
              </label>
              <input
                id="auth-password"
                type="password"
                required
                minLength={8}
                className="input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                autoComplete={mode === 'login' ? 'current-password' : 'new-password'}
                placeholder={mode === 'login' ? 'Your password' : 'At least 8 characters'}
              />
            </div>
            {error && (
              <p role="alert" className="rounded-xl border border-coral/30 bg-coral-soft px-3 py-2 text-xs font-medium text-coral-dark">
                {error}
              </p>
            )}
            <button type="submit" disabled={pending} className="btn btn-primary w-full">
              {pending && <Loader2 className="h-4 w-4 animate-spin" />}
              {mode === 'login' ? 'Sign in' : 'Create account'}
            </button>
          </form>

          <div className="mt-5 border-t border-line pt-4 text-center text-xs text-ink-soft">
            {mode === 'login' ? 'New to this studio?' : 'Already have an account?'}{' '}
            <button
              type="button"
              onClick={() => {
                setMode(mode === 'login' ? 'register' : 'login');
                setError(null);
              }}
              className={cn('font-semibold text-coral underline-offset-2 hover:underline')}
            >
              {mode === 'login' ? 'Create an account' : 'Sign in instead'}
            </button>
          </div>
        </div>
        <p className="mt-4 text-center text-xs text-ink-soft">Your charts stay in this StitchGrid instance’s SQLite database.</p>
      </div>
    </div>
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
