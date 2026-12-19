import { AlertCircle, Loader2, Ticket } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useNavigate, useSearchParams } from 'react-router-dom';
import type { InviteCheckResponse } from '@seanic-view/shared';
import { BrandMark } from '../components/BrandMark';
import { useAuth } from '../context/AuthContext';
import { api, ApiError } from '../lib/api';

export function RegisterPage() {
  const [searchParams] = useSearchParams();
  const token = searchParams.get('token')?.trim() ?? '';
  const { setAuthenticatedUser } = useAuth();
  const navigate = useNavigate();

  const [checking, setChecking] = useState(true);
  const [inviteInfo, setInviteInfo] = useState<InviteCheckResponse | null>(null);

  const [displayName, setDisplayName] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!token) {
      setInviteInfo({ valid: false, reason: 'An invite link is required to create an account.' });
      setChecking(false);
      return;
    }

    let active = true;
    api.auth
      .checkInvite(token)
      .then((res) => {
        if (active) setInviteInfo(res);
      })
      .catch(() => {
        if (active) setInviteInfo({ valid: false, reason: 'Unable to validate invite link.' });
      })
      .finally(() => {
        if (active) setChecking(false);
      });

    return () => {
      active = false;
    };
  }, [token]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);

    if (password.length < 8) {
      setError('Password must be at least 8 characters.');
      return;
    }
    if (password !== confirmPassword) {
      setError('Passwords do not match.');
      return;
    }

    setSubmitting(true);
    try {
      const { user } = await api.auth.register({ token, displayName, username, password });
      setAuthenticatedUser(user);
      navigate('/', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to complete registration');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-obsidian px-4 py-12">
      <div className="w-full max-w-md rounded-2xl border border-line bg-card p-7 shadow-2xl">
        <BrandMark />

        {checking ? (
          <div className="mt-8 flex items-center justify-center gap-2 py-8 text-sm text-ink-muted">
            <Loader2 className="h-4 w-4 animate-spin text-accent" />
            Checking invite link…
          </div>
        ) : !inviteInfo?.valid ? (
          <div className="mt-6 space-y-4">
            <div className="flex items-start gap-3 rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-200">
              <AlertCircle className="mt-0.5 h-5 w-5 shrink-0 text-red-400" />
              <div>
                <p className="font-medium">Invite Unavailable</p>
                <p className="mt-1 text-xs text-red-300/90">
                  {inviteInfo?.reason ?? 'This invite link is invalid or expired.'}
                </p>
              </div>
            </div>
            <Link
              to="/login"
              className="inline-flex w-full items-center justify-center rounded-lg border border-line bg-obsidian px-4 py-2.5 text-sm font-medium text-ink transition-colors hover:bg-card-hover"
            >
              Back to Sign In
            </Link>
          </div>
        ) : (
          <>
            <div className="mt-6">
              <div className="inline-flex items-center gap-1.5 rounded-full bg-accent-soft px-2.5 py-1 text-xs font-medium text-accent-hover ring-1 ring-inset ring-accent/25">
                <Ticket className="h-3.5 w-3.5" />
                Single-Use Invite
              </div>
              <h1 className="mt-3 text-xl font-semibold tracking-tight text-ink">
                Create your account
              </h1>
              <p className="mt-1 text-sm text-ink-muted">
                {inviteInfo.label
                  ? `You've been invited (${inviteInfo.label}).`
                  : "You've been invited to join Seanic View."}
              </p>
            </div>

            <form onSubmit={(e) => void handleSubmit(e)} className="mt-6 space-y-4">
              {error && (
                <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-sm text-red-300">
                  {error}
                </div>
              )}

              <div>
                <label htmlFor="reg-display" className="block text-xs font-medium text-ink-muted">
                  Display Name
                </label>
                <input
                  id="reg-display"
                  type="text"
                  autoComplete="name"
                  required
                  value={displayName}
                  onChange={(e) => setDisplayName(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-line bg-obsidian px-3.5 py-2.5 text-sm text-ink focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
                />
              </div>

              <div>
                <label htmlFor="reg-username" className="block text-xs font-medium text-ink-muted">
                  Username
                </label>
                <input
                  id="reg-username"
                  type="text"
                  autoComplete="username"
                  required
                  value={username}
                  onChange={(e) => setUsername(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-line bg-obsidian px-3.5 py-2.5 text-sm text-ink focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
                />
              </div>

              <div>
                <label htmlFor="reg-password" className="block text-xs font-medium text-ink-muted">
                  Password
                </label>
                <input
                  id="reg-password"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="At least 8 characters"
                  className="mt-1 w-full rounded-lg border border-line bg-obsidian px-3.5 py-2.5 text-sm text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
                />
              </div>

              <div>
                <label htmlFor="reg-confirm" className="block text-xs font-medium text-ink-muted">
                  Confirm Password
                </label>
                <input
                  id="reg-confirm"
                  type="password"
                  autoComplete="new-password"
                  required
                  minLength={8}
                  value={confirmPassword}
                  onChange={(e) => setConfirmPassword(e.target.value)}
                  className="mt-1 w-full rounded-lg border border-line bg-obsidian px-3.5 py-2.5 text-sm text-ink focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
                />
              </div>

              <button
                type="submit"
                disabled={submitting}
                className="mt-2 inline-flex w-full items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-accent-fg transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-60"
              >
                {submitting && <Loader2 className="h-4 w-4 animate-spin" />}
                Join Library
              </button>
            </form>
          </>
        )}
      </div>
    </div>
  );
}
