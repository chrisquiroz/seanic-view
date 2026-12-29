import {
  ArrowRight,
  Check,
  Download,
  Loader2,
  Palette,
  Share,
  Shield,
  Smartphone,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { PersonalStatsResponse } from '@seanic-view/shared';
import { useAuth } from '../context/AuthContext';
import { api, ApiError } from '../lib/api';
import { useOffline } from '../offline';
import { getThemeDefinition, THEMES } from '../themes';

export function AccountPage() {
  const { user, setUser } = useAuth();
  const { canInstall, isInstalled, isIosSafari, promptInstall, downloads } = useOffline();
  const [installing, setInstalling] = useState(false);

  const [stats, setStats] = useState<PersonalStatsResponse | null>(null);
  const [loadingStats, setLoadingStats] = useState(true);

  const [displayName, setDisplayName] = useState(user?.displayName ?? '');
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileMsg, setProfileMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingPassword, setSavingPassword] = useState(false);
  const [passwordMsg, setPasswordMsg] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    setDisplayName(user?.displayName ?? '');
  }, [user?.displayName]);

  useEffect(() => {
    let active = true;
    setLoadingStats(true);
    api.account
      .getStats()
      .then((res) => {
        if (active) setStats(res);
      })
      .catch(() => {
        if (active) setStats(null);
      })
      .finally(() => {
        if (active) setLoadingStats(false);
      });
    return () => {
      active = false;
    };
  }, []);

  if (!user) return null;

  const activeTheme = getThemeDefinition(user.themeId);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = displayName.trim();
    if (!trimmed) {
      setProfileMsg({ kind: 'err', text: 'Display name is required.' });
      return;
    }
    setSavingProfile(true);
    setProfileMsg(null);
    try {
      const { user: updated } = await api.account.updateProfile({ displayName: trimmed });
      setUser(updated);
      setProfileMsg({ kind: 'ok', text: 'Display name updated.' });
    } catch (err) {
      setProfileMsg({
        kind: 'err',
        text: err instanceof ApiError ? err.message : 'Unable to update display name.',
      });
    } finally {
      setSavingProfile(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPasswordMsg(null);
    if (newPassword.length < 8) {
      setPasswordMsg({ kind: 'err', text: 'New password must be at least 8 characters.' });
      return;
    }
    if (newPassword !== confirmPassword) {
      setPasswordMsg({ kind: 'err', text: 'New password and confirmation do not match.' });
      return;
    }
    setSavingPassword(true);
    try {
      await api.account.changePassword({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPasswordMsg({
        kind: 'ok',
        text: 'Password updated. Other signed-in devices have been logged out.',
      });
    } catch (err) {
      setPasswordMsg({
        kind: 'err',
        text: err instanceof ApiError ? err.message : 'Unable to change password.',
      });
    } finally {
      setSavingPassword(false);
    }
  };

  const statItems = [
    { label: 'Issues Completed', value: stats?.totalIssuesCompleted ?? 0 },
    { label: 'Pages (7d)', value: stats?.pagesReadLast7Days ?? 0 },
    { label: 'Pages (30d)', value: stats?.pagesReadLast30Days ?? 0 },
    { label: 'Favorites', value: stats?.totalFavorites ?? 0 },
    { label: 'Reading Lists', value: stats?.activeReadingListsCount ?? 0 },
  ];

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-line/70 pb-4">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-ink sm:text-[26px]">
            Account
          </h1>
          <span className="text-xs text-ink-muted">
            {user.displayName} <span className="text-ink-subtle">@{user.username}</span>
          </span>
          {user.role === 'ADMIN' && (
            <span className="inline-flex items-center gap-1 rounded-sm bg-accent-soft px-1.5 py-0.5 text-[10px] font-semibold text-accent-text uppercase">
              <Shield className="h-2.5 w-2.5" />
              Admin
            </span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {canInstall && (
            <button
              type="button"
              disabled={installing}
              onClick={async () => {
                setInstalling(true);
                try {
                  await promptInstall();
                } finally {
                  setInstalling(false);
                }
              }}
              className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-xs font-semibold text-accent-fg hover:bg-accent-hover disabled:opacity-40"
            >
              {installing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Smartphone className="h-3.5 w-3.5" />}
              Install App
            </button>
          )}
          {isInstalled && (
            <span className="inline-flex items-center gap-1 rounded-sm bg-emerald-500/15 px-2 py-1 text-[11px] font-medium text-emerald-300">
              <Check className="h-3 w-3" />
              Installed
            </span>
          )}
          <Link
            to="/downloads"
            className="inline-flex items-center gap-1.5 rounded-md border border-line bg-card px-3 py-1.5 text-xs font-medium text-ink hover:bg-card-hover"
          >
            <Download className="h-3.5 w-3.5" />
            Downloads ({downloads.length})
          </Link>
        </div>
      </div>

      {!isInstalled && isIosSafari && (
        <div className="sv-panel flex items-center gap-2 rounded-lg border border-line bg-card px-4 py-2.5 text-xs text-ink-muted">
          <Share className="h-3.5 w-3.5 shrink-0 text-accent-text" />
          <span>Install on iOS Safari: tap Share → Add to Home Screen.</span>
        </div>
      )}

      {/* Compact Active Theme Link Row */}
      <Link
        to="/themes"
        className="sv-panel group flex flex-wrap items-center justify-between gap-3 rounded-lg border border-line bg-card px-4 py-3.5 transition-colors hover:border-line-strong hover:bg-card-hover/60"
      >
        <div className="flex items-center gap-3">
          <Palette className="h-4 w-4 shrink-0 text-accent-text" />
          <div className="flex flex-wrap items-baseline gap-x-2 gap-y-0.5 text-xs">
            <span className="font-display text-sm font-semibold text-ink">Active Theme:</span>
            <span className="font-medium text-ink">{activeTheme.name}</span>
            <span className="text-ink-subtle">({activeTheme.material})</span>
          </div>
        </div>
        <span className="inline-flex items-center gap-1 text-xs font-medium text-accent-text transition-transform group-hover:translate-x-0.5">
          Browse {THEMES.length} Themes
          <ArrowRight className="h-3.5 w-3.5" />
        </span>
      </Link>

      {/* Personal Reading Stats */}
      <section className="space-y-4">
        <div className="flex items-baseline justify-between gap-2 border-b border-line/70 pb-2.5">
          <h2 className="font-display text-base font-semibold text-ink">Reading Activity</h2>
          <span className="text-[11px] text-ink-subtle">Private to your account</span>
        </div>

        <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {statItems.map(({ label, value }) => (
            <div
              key={label}
              className="sv-panel rounded-lg border border-line bg-card px-4 py-3.5"
            >
              <span className="text-[11px] font-medium text-ink-subtle">{label}</span>
              <p className="mt-1.5 font-display text-2xl font-semibold tracking-tight tabular-nums text-ink">
                {loadingStats ? '—' : value.toLocaleString()}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Profile & Password */}
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="sv-panel rounded-lg border border-line bg-card p-5">
          <h2 className="font-display text-base font-semibold text-ink">Profile</h2>

          <form onSubmit={(e) => void handleSaveProfile(e)} className="mt-4 space-y-3.5">
            <div>
              <label htmlFor="profile-username" className="mb-1 block text-xs font-medium text-ink-muted">
                Username
              </label>
              <input
                id="profile-username"
                type="text"
                readOnly
                disabled
                value={`@${user.username}`}
                className="w-full cursor-not-allowed rounded-md border border-line bg-obsidian/50 px-3 py-2 text-xs text-ink-subtle"
              />
            </div>

            <div>
              <label htmlFor="profile-display-name" className="mb-1 block text-xs font-medium text-ink-muted">
                Display Name
              </label>
              <input
                id="profile-display-name"
                type="text"
                required
                maxLength={80}
                value={displayName}
                onChange={(e) => setDisplayName(e.target.value)}
                className="w-full rounded-md border border-line bg-obsidian px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
              />
            </div>

            {profileMsg && (
              <div
                className={`rounded-md border px-3 py-2 text-xs ${
                  profileMsg.kind === 'ok'
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                    : 'border-red-500/30 bg-red-500/10 text-red-300'
                }`}
              >
                {profileMsg.text}
              </div>
            )}

            <button
              type="submit"
              disabled={savingProfile || !displayName.trim() || displayName.trim() === user.displayName}
              className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3.5 py-2 text-xs font-semibold text-accent-fg transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-40"
            >
              {savingProfile && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Save Display Name
            </button>
          </form>
        </section>

        <section className="sv-panel rounded-lg border border-line bg-card p-5">
          <div className="flex items-baseline justify-between gap-2">
            <h2 className="font-display text-base font-semibold text-ink">Password</h2>
            <span className="text-[11px] text-ink-subtle">Signs out other devices</span>
          </div>

          <form onSubmit={(e) => void handleChangePassword(e)} className="mt-4 space-y-3">
            <div>
              <label htmlFor="pw-current" className="mb-1 block text-xs font-medium text-ink-muted">
                Current Password
              </label>
              <input
                id="pw-current"
                type="password"
                required
                autoComplete="current-password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="w-full rounded-md border border-line bg-obsidian px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
              />
            </div>

            <div>
              <label htmlFor="pw-new" className="mb-1 block text-xs font-medium text-ink-muted">
                New Password <span className="text-ink-subtle">(min. 8 characters)</span>
              </label>
              <input
                id="pw-new"
                type="password"
                required
                minLength={8}
                maxLength={200}
                autoComplete="new-password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="w-full rounded-md border border-line bg-obsidian px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
              />
            </div>

            <div>
              <label htmlFor="pw-confirm" className="mb-1 block text-xs font-medium text-ink-muted">
                Confirm New Password
              </label>
              <input
                id="pw-confirm"
                type="password"
                required
                minLength={8}
                maxLength={200}
                autoComplete="new-password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="w-full rounded-md border border-line bg-obsidian px-3 py-2 text-xs text-ink focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
              />
            </div>

            {passwordMsg && (
              <div
                className={`rounded-md border px-3 py-2 text-xs ${
                  passwordMsg.kind === 'ok'
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                    : 'border-red-500/30 bg-red-500/10 text-red-300'
                }`}
              >
                {passwordMsg.text}
              </div>
            )}

            <button
              type="submit"
              disabled={savingPassword || !currentPassword || !newPassword || !confirmPassword}
              className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3.5 py-2 text-xs font-semibold text-accent-fg transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-40"
            >
              {savingPassword && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Update Password
            </button>
          </form>
        </section>
      </div>
    </div>
  );
}
