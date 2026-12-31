import { useEffect, useState, type FormEvent } from 'react';
import { ArrowLeft, CheckCircle2, Eye, EyeOff, Loader2, Lock } from 'lucide-react';
import { BrandMark } from '@/components/Brand';
import { api, type AuthUser } from '@/lib/api';
import { cn } from '@/lib/utils';

type AuthMode = 'login' | 'register' | 'forgot' | 'reset';

function readInitialResetToken(): string | null {
  if (typeof window === 'undefined') return null;
  const token = new URLSearchParams(window.location.search).get('resetToken');
  return token?.trim() || null;
}

export function AuthGate({
  allowSignup = true,
  inviteRequired = false,
  passwordResetEmailEnabled = false,
  onAuthenticated,
  onBackToHome,
}: {
  allowSignup?: boolean;
  inviteRequired?: boolean;
  passwordResetEmailEnabled?: boolean;
  onAuthenticated: (user: AuthUser) => void;
  onBackToHome?: () => void;
}) {
  const [resetToken, setResetToken] = useState<string | null>(() => readInitialResetToken());
  const [mode, setMode] = useState<AuthMode>(() => (readInitialResetToken() ? 'reset' : 'login'));
  const [name, setName] = useState('');
  const [inviteCode, setInviteCode] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  useEffect(() => {
    if (!resetToken && mode === 'reset') setMode('login');
  }, [resetToken, mode]);

  const activeMode: AuthMode = mode === 'register' && !allowSignup ? 'login' : mode;

  const switchMode = (next: AuthMode) => {
    setMode(next);
    setError(null);
    setNotice(null);
    if (next !== 'reset' && resetToken && typeof window !== 'undefined') {
      try {
        const url = new URL(window.location.href);
        url.searchParams.delete('resetToken');
        window.history.replaceState({}, '', url.pathname + url.search + url.hash);
      } catch {
        /* ignore history restrictions */
      }
      setResetToken(null);
    }
  };

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);
    setNotice(null);

    if (activeMode === 'forgot') {
      const trimmedEmail = email.trim();
      if (!trimmedEmail) {
        setError('Please enter your email address.');
        return;
      }
      setSubmitting(true);
      try {
        const res = await api.forgotPassword(trimmedEmail);
        setNotice(res.message);
      } catch (err) {
        setError((err as Error)?.message || 'Unable to request password reset.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    if (activeMode === 'reset') {
      if (!resetToken) {
        setError('Reset link is missing or expired.');
        return;
      }
      if (password.length < 8) {
        setError('Password must be at least 8 characters long.');
        return;
      }
      if (password !== confirmPassword) {
        setError('Passwords do not match.');
        return;
      }
      setSubmitting(true);
      try {
        const res = await api.resetPassword({ token: resetToken, password });
        if (typeof window !== 'undefined') {
          try {
            const url = new URL(window.location.href);
            url.searchParams.delete('resetToken');
            window.history.replaceState({}, '', url.pathname + url.search + url.hash);
          } catch {
            /* ignore history restrictions */
          }
        }
        onAuthenticated(res.user);
      } catch (err) {
        setError((err as Error)?.message || 'Unable to reset password.');
      } finally {
        setSubmitting(false);
      }
      return;
    }

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError('Please enter your email address.');
      return;
    }
    if (activeMode === 'register') {
      if (inviteRequired && !inviteCode.trim()) {
        setError('Please enter your invite code.');
        return;
      }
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
      if (activeMode === 'register') {
        const result = await api.register({
          email: trimmedEmail,
          password,
          name: name.trim() || undefined,
          ...(inviteRequired ? { inviteCode: inviteCode.trim() } : {}),
        });
        setMode('login');
        setPassword('');
        setConfirmPassword('');
        setInviteCode('');
        setError(null);
        setNotice(result.message);
        return;
      }
      const res = await api.login({ email: trimmedEmail, password });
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
        {onBackToHome && (
          <div className="mb-3 flex justify-start">
            <button
              type="button"
              onClick={onBackToHome}
              className="inline-flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-semibold text-ink-soft transition hover:bg-white/70 hover:text-ink"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to homepage
            </button>
          </div>
        )}
        <div className="mb-6 flex flex-col items-center text-center">
          <div className="inline-flex items-center gap-2.5">
            <BrandMark className="h-10 w-10" />
            <span className="font-display text-[28px] leading-none font-semibold tracking-tight text-ink">
              Stitch<span className="text-coral">Grid</span>
            </span>
          </div>
          <p className="mt-2.5 text-sm text-ink-soft">
            {activeMode === 'reset'
              ? 'Choose a new password for your account.'
              : activeMode === 'forgot'
                ? 'Reset access to your private studio.'
                : 'Sign in to access your private pattern studio.'}
          </p>
        </div>

        <div className="card p-6 sm:p-7">
          {(activeMode === 'login' || activeMode === 'register') &&
            (allowSignup ? (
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
            ))}

          {(activeMode === 'forgot' || activeMode === 'reset') && (
            <button
              type="button"
              onClick={() => switchMode('login')}
              className="mb-4 inline-flex items-center gap-1.5 text-xs font-semibold text-ink-soft transition hover:text-ink"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              Back to sign in
            </button>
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

            {activeMode === 'register' && inviteRequired && (
              <div>
                <label htmlFor="auth-invite" className="label">
                  Invite code
                </label>
                <input
                  id="auth-invite"
                  type="text"
                  autoComplete="off"
                  value={inviteCode}
                  onChange={(e) => setInviteCode(e.target.value)}
                  placeholder="Enter your invite code"
                  className="input"
                  required
                  disabled={submitting}
                />
              </div>
            )}

            {(activeMode === 'login' || activeMode === 'register' || activeMode === 'forgot') && (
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
            )}

            {activeMode !== 'forgot' && (
              <div>
                <div className="mb-1.5 flex items-center justify-between">
                  <label htmlFor="auth-password" className="label mb-0">
                    {activeMode === 'reset' ? 'New password' : 'Password'}
                  </label>
                  {activeMode === 'login' && (
                    <button
                      type="button"
                      onClick={() => switchMode('forgot')}
                      className="text-xs font-semibold text-teal-dark transition hover:underline"
                    >
                      Forgot password?
                    </button>
                  )}
                </div>
                <div className="relative">
                  <input
                    id="auth-password"
                    type={showPassword ? 'text' : 'password'}
                    autoComplete={activeMode === 'login' ? 'current-password' : 'new-password'}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    placeholder={activeMode === 'login' ? 'Your password' : 'At least 8 characters'}
                    className="input pr-11"
                    required
                    minLength={activeMode === 'login' ? undefined : 8}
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
            )}

            {(activeMode === 'register' || activeMode === 'reset') && (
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

            {activeMode === 'forgot' && !passwordResetEmailEnabled && !notice && (
              <div className="rounded-xl border border-line-strong bg-paper/70 px-3.5 py-2.5 text-xs leading-relaxed text-ink-soft">
                Email resets aren&apos;t configured on this server yet. The server admin can reset your password using{' '}
                <code className="rounded bg-ink/5 px-1 py-0.5 font-mono text-[11px] text-ink">scripts/reset-password.ts</code>.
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

            {notice && (
              <div
                role="status"
                className="flex items-start gap-2 rounded-xl border border-teal/30 bg-teal-soft px-3.5 py-2.5 text-sm font-medium text-teal-dark"
              >
                <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
                <span>{notice}</span>
              </div>
            )}

            <button
              type="submit"
              disabled={submitting || (activeMode === 'forgot' && !passwordResetEmailEnabled)}
              className="btn btn-primary w-full py-3"
            >
              {submitting ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin" />
                  {activeMode === 'register'
                    ? 'Creating account…'
                    : activeMode === 'forgot'
                      ? 'Sending link…'
                      : activeMode === 'reset'
                        ? 'Updating password…'
                        : 'Signing in…'}
                </>
              ) : activeMode === 'register' ? (
                'Create account'
              ) : activeMode === 'forgot' ? (
                'Send reset link'
              ) : activeMode === 'reset' ? (
                'Update password'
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
