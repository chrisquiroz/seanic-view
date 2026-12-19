import {
  Check,
  Download,
  Loader2,
  Moon,
  Share,
  Shield,
  Smartphone,
  Sun,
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
      className="relative overflow-hidden rounded-md border"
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
      <div className="h-[3px] w-full" style={{ background: stripGradient }} />

      <div className="flex h-22">
        {/* Mini navigation rail */}
        <div
          className="flex w-13 shrink-0 flex-col gap-1.5 border-r p-2"
          style={{ backgroundColor: s.surface, borderColor: s.border }}
        >
          <div className="h-2 w-6 rounded-[2px]" style={{ backgroundColor: s.accent }} />
          <div
            className="mt-1 h-1.5 w-8 border-l-2 pl-1"
            style={{ borderColor: s.accent, backgroundColor: s.text, opacity: 0.75 }}
          />
          <div className="h-1.5 w-6" style={{ backgroundColor: s.textMuted, opacity: 0.45 }} />
          <div className="h-1.5 w-7" style={{ backgroundColor: s.textMuted, opacity: 0.35 }} />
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

        {/* Mini poster shelf */}
        <div className="flex flex-1 flex-col justify-between p-2">
          <div className="flex items-center justify-between gap-2">
            <div className="space-y-1">
              <div className="h-1.5 w-14 rounded-[1px]" style={{ backgroundColor: s.text }} />
              <div className="h-1 w-9 rounded-[1px]" style={{ backgroundColor: s.textMuted, opacity: 0.6 }} />
            </div>
            <div
              className="rounded-sm px-1.5 py-0.5 text-[8px] font-bold tracking-wide uppercase"
              style={{ backgroundColor: s.accent, color: s.accentFg }}
            >
              Read
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {[s.secondary, s.accent, s.highlight ?? s.surfaceElevated].map((bar, idx) => (
              <div
                key={idx}
                className="flex h-10 flex-col justify-end overflow-hidden rounded-[3px] border"
                style={{
                  backgroundColor: s.surfaceElevated,
                  borderColor: s.border,
                  borderWidth: isComicPanel ? '1.5px' : '1px',
                }}
              >
                <div
                  className="h-[2px] w-full"
                  style={{ backgroundColor: bar, opacity: idx === 2 && !s.highlight ? 0.9 : 0.9 }}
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
            Account &amp; Themes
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

      {/* 3×3 Theme Gallery (9 Themes) */}
      <section className="space-y-4">
        <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-line/70 pb-2.5">
          <div className="flex items-baseline gap-2.5">
            <h2 className="font-display text-base font-semibold text-ink">Themes</h2>
            <span className="text-xs tabular-nums text-ink-subtle">{THEMES.length} palettes · synced per account</span>
          </div>
          <span className="text-[11px] text-ink-subtle">Reader stage stays dark-room independent</span>
        </div>

        {themeError && (
          <div className="rounded-md border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
            {themeError}
          </div>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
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
                className={`sv-panel group flex flex-col rounded-lg border p-3 text-left transition-all disabled:cursor-wait ${
                  isActive
                    ? 'border-accent bg-accent-soft/45 ring-1 ring-accent'
                    : 'border-line bg-card hover:border-line-strong hover:bg-card-hover/60'
                }`}
              >
                <ThemeMiniPreview theme={theme} />

                <div className="mt-3 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="font-display text-sm font-semibold text-ink">
                        {theme.name}
                      </span>
                      <span className="inline-flex items-center gap-0.5 rounded-sm bg-obsidian px-1.5 py-0.5 text-[10px] font-medium text-ink-muted ring-1 ring-line">
                        {theme.isLight ? <Sun className="h-2.5 w-2.5" /> : <Moon className="h-2.5 w-2.5" />}
                        {theme.isLight ? 'Light' : 'Dark'}
                      </span>
                    </div>
                    <p className="mt-0.5 text-[11px] font-medium text-ink-subtle">{theme.tagline}</p>
                  </div>

                  {isSaving ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-sm bg-accent px-1.5 py-0.5 text-[10px] font-semibold text-accent-fg">
                      <Loader2 className="h-2.5 w-2.5 animate-spin" />
                      Saving
                    </span>
                  ) : isActive ? (
                    <span className="inline-flex shrink-0 items-center gap-1 rounded-sm bg-accent px-1.5 py-0.5 text-[10px] font-semibold text-accent-fg">
                      <Check className="h-2.5 w-2.5" />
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
