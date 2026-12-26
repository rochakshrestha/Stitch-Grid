import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, Loader2, Lock } from 'lucide-react';
import { BrandMark } from '@/components/Brand';
import { api, type AuthUser } from '@/lib/api';
import { cn } from '@/lib/utils';

type AuthMode = 'login' | 'register';

export function AuthGate({
  allowSignup = true,
  onAuthenticated,
}: {
  allowSignup?: boolean;
  onAuthenticated: (user: AuthUser) => void;
}) {
  const [mode, setMode] = useState<AuthMode>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const activeMode: AuthMode = allowSignup ? mode : 'login';

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError(null);
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError('Please enter your email address.');
      return;
    }
    if (activeMode === 'register') {
      if (password.length < 8) {
        setError('Password must be at least 8 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
    } else if (!password) {
      setError('Please enter your password.');
      return;
    }

    setSubmitting(true);
    try {
      const res =
        activeMode === 'register'
          ? await api.register({
              email: trimmedEmail,
              password,
              name: name.trim() || undefined,
            })
          : await api.login({ email: trimmedEmail, password });
      onAuthenticated(res.user);
    } catch (err) {
      setError((err as Error)?.message || 'Unable to sign in. Please try again.');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="paper-dots flex min-h-screen items-center justify-center px-4 py-10">
      <div className="animate-rise w-full max-w-[420px]">
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="inline-flex items-center gap-2.5">
            <BrandMark className="h-10 w-10" />
            <span className="font-display text-[28px] leading-none font-semibold tracking-tight text-ink">
              Stitch<span className="text-coral">Grid</span>
            </span>
          </div>
          <p className="mt-2.5 text-sm text-ink-soft">Sign in to access your private pattern studio.</p>
        </div>

        <div className="card p-6 sm:p-7">
          {allowSignup ? (
            <div
              className="mb-5 grid grid-cols-2 gap-1 rounded-xl bg-ink/[0.05] p-1"
              role="tablist"
              aria-label="Account mode"
            >
              <button
                type="button"
                role="tab"
                aria-selected={activeMode === 'login'}
                onClick={() => switchMode('login')}
                className={cn(
                  'rounded-lg px-3 py-2 text-sm font-semibold transition',
                  activeMode === 'login' ? 'bg-white text-ink shadow-soft' : 'text-ink-soft hover:text-ink',
                )}
              >
                Sign in
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeMode === 'register'}
                onClick={() => switchMode('register')}
                className={cn(
                  'rounded-lg px-3 py-2 text-sm font-semibold transition',
                  activeMode === 'register' ? 'bg-white text-ink shadow-soft' : 'text-ink-soft hover:text-ink',
                )}
              >
                Create account
              </button>
            </div>
          ) : (
            <div className="mb-5 flex items-center gap-2 text-sm font-semibold text-ink">
              <Lock className="h-4 w-4 text-teal" />
              Sign in
            </div>
          )}

          <form onSubmit={handleSubmit} className="space-y-4" noValidate>
            {activeMode === 'register' && (
              <div>
                <label htmlFor="auth-name" className="label">
                  Name <span className="font-normal tracking-normal normal-case">(optional)</span>
                </label>
                <input
                  id="auth-name"
                  type="text"
                  autoComplete="name"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="Your name"
                  className="input"
                  maxLength={80}
                  disabled={submitting}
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
                autoComplete="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="input"
                required
                disabled={submitting}
              />
            </div>

            <div>
              <label htmlFor="auth-password" className="label">
                Password
              </label>
              <div className="relative">
                <input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete={activeMode === 'register' ? 'new-password' : 'current-password'}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder={activeMode === 'register' ? 'At least 8 characters' : 'Your password'}
                  className="input pr-11"
                  required
                  minLength={activeMode === 'register' ? 8 : undefined}
                  disabled={submitting}
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((v) => !v)}
                  className="absolute inset-y-0 right-1 my-auto inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-soft transition hover:bg-ink/5 hover:text-ink"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                  tabIndex={-1}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {activeMode === 'register' && (
              <div>
                <label htmlFor="auth-password-confirm" className="label">
                  Confirm password
                </label>
                <input
                  id="auth-password-confirm"
                  type={showPassword ? 'text' : 'password'}
                  autoComplete="new-password"
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  placeholder="Re-enter your password"
                  className="input"
                  required
                  disabled={submitting}
                />
              </div>
            )}

            {error && (
              <div
                role="alert"
                className="rounded-xl border border-coral/30 bg-coral-soft px-3.5 py-2.5 text-sm font-medium text-coral-dark"
              >
                {error}
              </div>
            )}

            <button type="submit" disabled={submitting} className="btn btn-primary w-full py-3">
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {activeMode === 'register' ? 'Creating account…' : 'Signing in…'}
                </>
              ) : activeMode === 'register' ? (
                'Create account'
              ) : (
                'Sign in'
              )}
            </button>
          </form>

          <p className="mt-5 text-center text-xs leading-relaxed text-ink-soft">
            {allowSignup
              ? 'Each account keeps its own private charts, progress, and API keys.'
              : 'New registrations are closed. Sign in with an existing account.'}
          </p>
        </div>
      </div>
    </div>
  );
}
