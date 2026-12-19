import {
  BookCheck,
  Calendar,
  CalendarDays,
  Check,
  Download,
  Heart,
  KeyRound,
  ListOrdered,
  Loader2,
  Lock,
  Moon,
  Palette,
  Share,
  Shield,
  Smartphone,
  Sun,
  User as UserIcon,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { PersonalStatsResponse, ThemeId } from '@seanic-view/shared';
import { useAuth } from '../context/AuthContext';
import { api, ApiError } from '../lib/api';
import { useOffline } from '../offline';
import { applyThemeToDocument, THEMES, type ThemeDefinition } from '../themes';

function ThemeMiniPreview({ theme }: { theme: ThemeDefinition }) {
  const s = theme.swatches;
  const isComicPanel = theme.cardStyle === 'comic-panel' || theme.cardStyle === 'newsprint';
  const stripGradient =
    theme.chips && theme.chips.length > 0
      ? `linear-gradient(90deg, ${theme.chips
          .map((c, i) => `${c} ${(i / theme.chips!.length) * 100}% ${((i + 1) / theme.chips!.length) * 100}%`)
          .join(', ')})`
      : s.accent;

  return (
    <div
      className="relative overflow-hidden rounded-xl border"
      style={{
        backgroundColor: s.bg,
        borderColor: s.border,
        borderWidth: isComicPanel ? '2px' : '1px',
        boxShadow: isComicPanel
          ? theme.isLight
            ? '3px 3px 0 0 #2a2724'
            : '3px 3px 0 0 rgba(3, 8, 22, 0.85)'
          : 'none',
      }}
      aria-hidden="true"
    >
      {/* Top accent strip */}
      <div className="h-1 w-full" style={{ background: stripGradient }} />

      <div className="flex h-24">
        {/* Mini sidebar */}
        <div
          className="flex w-14 shrink-0 flex-col gap-1.5 border-r p-2"
          style={{ backgroundColor: s.surface, borderColor: s.border }}
        >
          <div className="h-2.5 w-6 rounded-sm" style={{ backgroundColor: s.accent }} />
          <div className="mt-1 h-1.5 w-9 rounded-full" style={{ backgroundColor: s.text, opacity: 0.7 }} />
          <div className="h-1.5 w-7 rounded-full" style={{ backgroundColor: s.textMuted, opacity: 0.5 }} />
          <div className="h-1.5 w-8 rounded-full" style={{ backgroundColor: s.textMuted, opacity: 0.4 }} />
          {theme.chips && (
            <div className="mt-auto flex items-center gap-1">
              {theme.chips.map((chip) => (
                <span
                  key={chip}
                  className="h-1.5 w-1.5 rounded-full"
                  style={{ backgroundColor: chip }}
                />
              ))}
            </div>
          )}
        </div>

        {/* Mini content canvas */}
        <div className="flex flex-1 flex-col justify-between p-2.5">
          <div className="flex items-center justify-between gap-2">
            <div className="space-y-1">
              <div className="h-2 w-16 rounded-full" style={{ backgroundColor: s.text }} />
              <div className="h-1.5 w-11 rounded-full" style={{ backgroundColor: s.textMuted, opacity: 0.65 }} />
            </div>
            <div
              className="rounded-md px-2 py-1 text-[9px] font-bold tracking-wide"
              style={{ backgroundColor: s.accent, color: s.accentFg }}
            >
              Read
            </div>
          </div>

          {/* Mini cover cards */}
          <div className="grid grid-cols-3 gap-1.5">
            {[s.secondary, s.accent, s.highlight ?? s.surfaceElevated].map((bar, idx) => (
              <div
                key={idx}
                className="flex h-10 flex-col justify-end overflow-hidden rounded-md border p-1"
                style={{
                  backgroundColor: s.surface,
                  borderColor: s.border,
                  borderWidth: isComicPanel ? '1.5px' : '1px',
                }}
              >
                <div
                  className="h-1 w-full rounded-full"
                  style={{ backgroundColor: bar, opacity: idx === 2 && !s.highlight ? 0.9 : 0.85 }}
                />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}

export function AccountPage() {
  const { user, setUser } = useAuth();
  const { canInstall, isInstalled, isIosSafari, promptInstall, downloads } = useOffline();
  const [installing, setInstalling] = useState(false);

  const [savingThemeId, setSavingThemeId] = useState<ThemeId | null>(null);
  const [themeError, setThemeError] = useState<string | null>(null);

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

  const handleSelectTheme = async (themeId: ThemeId) => {
    if (themeId === user.themeId || savingThemeId) return;
    const previousUser = user;
    setThemeError(null);
    setSavingThemeId(themeId);

    // Apply optimistically for instant feedback and zero flicker across navigation
    applyThemeToDocument(themeId, true);
    setUser({ ...user, themeId });

    try {
      const { user: updated } = await api.account.updateTheme(themeId);
      setUser(updated);
    } catch (err) {
      applyThemeToDocument(previousUser.themeId, true);
      setUser(previousUser);
      setThemeError(err instanceof ApiError ? err.message : 'Unable to save theme preference');
    } finally {
      setSavingThemeId(null);
    }
  };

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

  const statCards = [
    {
      label: 'Issues Completed',
      value: stats?.totalIssuesCompleted ?? 0,
      icon: BookCheck,
      accentClass: 'text-emerald-400',
    },
    {
      label: 'Pages This Week',
      value: stats?.pagesReadLast7Days ?? 0,
      icon: Calendar,
      accentClass: 'text-accent-text',
    },
    {
      label: 'Pages This Month',
      value: stats?.pagesReadLast30Days ?? 0,
      icon: CalendarDays,
      accentClass: 'text-sky-400',
    },
    {
      label: 'Total Favorites',
      value: stats?.totalFavorites ?? 0,
      icon: Heart,
      accentClass: 'text-rose-400',
    },
    {
      label: 'My Reading Lists',
      value: stats?.activeReadingListsCount ?? 0,
      icon: ListOrdered,
      accentClass: 'text-amber-400',
    },
  ];

  return (
    <div className="space-y-8">
      {/* Header */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Account &amp; Themes</h1>
          <p className="mt-1 flex flex-wrap items-center gap-2 text-sm text-ink-muted">
            <span>{user.displayName}</span>
            <span className="text-ink-subtle">@{user.username}</span>
            {user.role === 'ADMIN' && (
              <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-[11px] font-semibold text-accent-text ring-1 ring-accent/30">
                <Shield className="h-3 w-3" />
                Admin
              </span>
            )}
          </p>
        </div>
      </div>

      {/* Install App (PWA) & Offline Downloads */}
      <section className="rounded-2xl border border-line bg-card p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-text ring-1 ring-accent/25">
              <Smartphone className="h-4 w-4" />
            </div>
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="text-base font-semibold text-ink">Install App &amp; Offline Reading</h2>
                {isInstalled && (
                  <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                    <Check className="h-2.5 w-2.5" />
                    Installed
                  </span>
                )}
              </div>
              <p className="mt-0.5 text-xs text-ink-muted">
                {isInstalled
                  ? 'Seanic View is installed on this device. Open your Downloads manager to manage offline comics.'
                  : canInstall
                    ? 'Install Seanic View to your home screen for fullscreen reading and instant offline access.'
                    : isIosSafari
                      ? 'On iPhone or iPad, install via Safari: tap the Share icon, then choose “Add to Home Screen”.'
                      : 'When opened over HTTPS (such as Tailscale Funnel), use your browser’s Install App / Add to Home Screen option.'}
              </p>
              {!isInstalled && isIosSafari && (
                <p className="mt-1.5 inline-flex items-center gap-1.5 rounded-lg border border-line bg-obsidian/60 px-2.5 py-1 text-[11px] font-medium text-ink">
                  <Share className="h-3.5 w-3.5 text-accent-text" />
                  Tap Share → Add to Home Screen → Add
                </p>
              )}
            </div>
          </div>

          <div className="flex shrink-0 flex-wrap items-center gap-2">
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
                className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-fg hover:bg-accent-hover disabled:opacity-40"
              >
                {installing ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Smartphone className="h-3.5 w-3.5" />}
                Install Seanic View
              </button>
            )}
            <Link
              to="/downloads"
              className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-obsidian px-3.5 py-2 text-xs font-semibold text-ink hover:bg-card-hover"
            >
              <Download className="h-3.5 w-3.5" />
              Downloads ({downloads.length})
            </Link>
          </div>
        </div>
      </section>

      {/* Theme Gallery */}
      <section className="rounded-2xl border border-line bg-card p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-text ring-1 ring-accent/25">
            <Palette className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-ink">Theme Gallery</h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              Saved to your account and synced across devices. The Flagship Reader canvas backdrop
              stays independent and dark-room friendly even when you pick a light theme.
            </p>
          </div>
        </div>

        {themeError && (
          <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
            {themeError}
          </div>
        )}

        <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
          {THEMES.map((theme) => {
            const isActive = user.themeId === theme.id;
            const isSaving = savingThemeId === theme.id;
            return (
              <button
                key={theme.id}
                type="button"
                disabled={savingThemeId !== null}
                onClick={() => void handleSelectTheme(theme.id)}
                aria-pressed={isActive}
                className={`group flex flex-col rounded-2xl border p-3.5 text-left transition-all disabled:cursor-wait ${
                  isActive
                    ? 'border-accent bg-accent-soft/60 ring-2 ring-accent/40'
                    : 'border-line bg-obsidian/60 hover:-translate-y-0.5 hover:border-line-strong hover:bg-card-hover'
                }`}
              >
                <ThemeMiniPreview theme={theme} />

                <div className="mt-3 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-sm font-semibold text-ink">{theme.name}</span>
                      <span className="inline-flex items-center gap-0.5 rounded-md bg-card px-1.5 py-0.5 text-[10px] font-medium text-ink-muted ring-1 ring-line">
                        {theme.isLight ? <Sun className="h-2.5 w-2.5" /> : <Moon className="h-2.5 w-2.5" />}
                        {theme.isLight ? 'Light' : 'Dark'}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] font-medium text-ink-subtle">{theme.tagline}</p>
                  </div>

                  {isSaving ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-[10px] font-semibold text-accent-fg">
                      <Loader2 className="h-3 w-3 animate-spin" />
                      Saving
                    </span>
                  ) : isActive ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-full bg-accent px-2 py-0.5 text-[10px] font-semibold text-accent-fg">
                      <Check className="h-3 w-3" />
                      Active
                    </span>
                  ) : null}
                </div>

                <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">{theme.description}</p>
              </button>
            );
          })}
        </div>
      </section>

      {/* My Reading Stats */}
      <section className="rounded-2xl border border-line bg-card p-5 sm:p-6">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h2 className="text-base font-semibold text-ink">My Reading Stats</h2>
            <p className="mt-0.5 inline-flex items-center gap-1.5 text-xs text-ink-muted">
              <Lock className="h-3 w-3 text-ink-subtle" />
              Personal to your account. Rolling 7-day and 30-day windows use your library&rsquo;s
              reading activity log.
            </p>
          </div>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-5">
          {statCards.map(({ label, value, icon: Icon, accentClass }) => (
            <div
              key={label}
              className="rounded-xl border border-line bg-obsidian/60 p-4"
            >
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-medium text-ink-muted">{label}</span>
                <Icon className={`h-4 w-4 shrink-0 ${accentClass}`} />
              </div>
              <p className="mt-2 text-2xl font-semibold tracking-tight tabular-nums text-ink">
                {loadingStats ? '—' : value.toLocaleString()}
              </p>
            </div>
          ))}
        </div>
      </section>

      {/* Profile & Password */}
      <div className="grid gap-6 lg:grid-cols-2">
        <section className="rounded-2xl border border-line bg-card p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-text ring-1 ring-accent/25">
              <UserIcon className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-ink">Profile</h2>
              <p className="mt-0.5 text-xs text-ink-muted">
                Update how your name appears in the sidebar and on shared reading lists.
              </p>
            </div>
          </div>

          <form onSubmit={(e) => void handleSaveProfile(e)} className="mt-5 space-y-4">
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
                className="w-full cursor-not-allowed rounded-xl border border-line bg-obsidian/50 px-3 py-2 text-sm text-ink-subtle"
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
                className="w-full rounded-xl border border-line bg-obsidian px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
              />
            </div>

            {profileMsg && (
              <div
                className={`rounded-xl border px-3 py-2 text-xs ${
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
              className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-fg transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-40"
            >
              {savingProfile && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Save Display Name
            </button>
          </form>
        </section>

        <section className="rounded-2xl border border-line bg-card p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-text ring-1 ring-accent/25">
              <KeyRound className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-ink">Change Password</h2>
              <p className="mt-0.5 text-xs text-ink-muted">
                You&rsquo;ll stay signed in on this browser; any other active sessions will be
                signed out immediately.
              </p>
            </div>
          </div>

          <form onSubmit={(e) => void handleChangePassword(e)} className="mt-5 space-y-3.5">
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
                className="w-full rounded-xl border border-line bg-obsidian px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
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
                className="w-full rounded-xl border border-line bg-obsidian px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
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
                className="w-full rounded-xl border border-line bg-obsidian px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
              />
            </div>

            {passwordMsg && (
              <div
                className={`rounded-xl border px-3 py-2 text-xs ${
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
              className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-fg transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-40"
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
