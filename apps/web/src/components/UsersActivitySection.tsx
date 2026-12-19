import {
  Activity,
  Ban,
  BookCheck,
  BookOpen,
  CheckCircle2,
  KeyRound,
  Loader2,
  RefreshCw,
  Shield,
  ShieldOff,
  Trash2,
  UserPlus,
  Users,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type {
  AdminActivitySummary,
  AdminUserActivityItem,
  UserRole,
} from '@seanic-view/shared';
import { useAuth } from '../context/AuthContext';
import { api, ApiError } from '../lib/api';
import { getThemeDefinition } from '../themes';

function formatRelativeTime(ts: number | null): string {
  if (!ts) return 'Never';
  const diffMs = Date.now() - ts;
  if (diffMs < 60_000) return 'Just now';
  const mins = Math.floor(diffMs / 60_000);
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.floor(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.floor(hours / 24);
  if (days < 30) return `${days}d ago`;
  const months = Math.floor(days / 30);
  if (months < 12) return `${months}mo ago`;
  const years = Math.floor(months / 12);
  return `${years}y ago`;
}

function formatExactDate(ts: number | null): string {
  if (!ts) return 'Never active';
  return new Date(ts).toLocaleString();
}

export function UsersActivitySection() {
  const { user: currentUser } = useAuth();

  const [summary, setSummary] = useState<AdminActivitySummary | null>(null);
  const [users, setUsers] = useState<AdminUserActivityItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyUserId, setBusyUserId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  // Create user modal
  const [createOpen, setCreateOpen] = useState(false);
  const [cUsername, setCUsername] = useState('');
  const [cDisplayName, setCDisplayName] = useState('');
  const [cPassword, setCPassword] = useState('');
  const [cRole, setCRole] = useState<UserRole>('MEMBER');
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  // Reset password modal
  const [resetTarget, setResetTarget] = useState<AdminUserActivityItem | null>(null);
  const [rPassword, setRPassword] = useState('');
  const [rConfirm, setRConfirm] = useState('');
  const [resetting, setResetting] = useState(false);
  const [resetError, setResetError] = useState<string | null>(null);

  const showNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => {
      setNotice((prev) => (prev === msg ? null : prev));
    }, 3500);
  };

  const load = useCallback(async (silent = false) => {
    if (!silent) setLoading(true);
    setError(null);
    try {
      const res = await api.admin.users.getActivity();
      setSummary(res.summary);
      setUsers(res.users);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load users and activity');
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load(false);
  }, [load]);

  const activeAdminCount = users.filter((u) => u.role === 'ADMIN' && u.isActive).length;

  const handleCreateUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreateError(null);
    setCreating(true);
    try {
      const { user } = await api.admin.users.create({
        username: cUsername.trim(),
        displayName: cDisplayName.trim(),
        password: cPassword,
        role: cRole,
      });
      setCreateOpen(false);
      await load(true);
      showNotice(`Created ${user.role.toLowerCase()} account @${user.username}.`);
    } catch (err) {
      setCreateError(err instanceof ApiError ? err.message : 'Unable to create user');
    } finally {
      setCreating(false);
    }
  };

  const handleToggleActive = async (target: AdminUserActivityItem) => {
    const nextActive = !target.isActive;
    setBusyUserId(target.id);
    setError(null);
    try {
      await api.admin.users.update(target.id, { isActive: nextActive });
      await load(true);
      showNotice(
        nextActive
          ? `Re-enabled @${target.username}.`
          : `Disabled @${target.username} — active sessions are blocked immediately.`
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update user status');
    } finally {
      setBusyUserId(null);
    }
  };

  const handleToggleRole = async (target: AdminUserActivityItem) => {
    const nextRole: UserRole = target.role === 'ADMIN' ? 'MEMBER' : 'ADMIN';
    setBusyUserId(target.id);
    setError(null);
    try {
      await api.admin.users.update(target.id, { role: nextRole });
      await load(true);
      showNotice(`Updated @${target.username} role to ${nextRole}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update user role');
    } finally {
      setBusyUserId(null);
    }
  };

  const handleResetPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetTarget) return;
    setResetError(null);
    if (rPassword.length < 8) {
      setResetError('New password must be at least 8 characters.');
      return;
    }
    if (rPassword !== rConfirm) {
      setResetError('Passwords do not match.');
      return;
    }
    setResetting(true);
    try {
      await api.admin.users.resetPassword(resetTarget.id, rPassword);
      const username = resetTarget.username;
      setResetTarget(null);
      showNotice(`Reset password for @${username}. Their existing sessions have been signed out.`);
    } catch (err) {
      setResetError(err instanceof ApiError ? err.message : 'Unable to reset password');
    } finally {
      setResetting(false);
    }
  };

  const handleDeleteUser = async (target: AdminUserActivityItem) => {
    if (
      !window.confirm(
        `Permanently delete @${target.username}? This deletes their private reading progress, bookmarks, shelves, ratings, and reading lists. Comic files are never touched.`
      )
    ) {
      return;
    }
    setBusyUserId(target.id);
    setError(null);
    try {
      await api.admin.users.delete(target.id);
      await load(true);
      showNotice(`Deleted @${target.username}.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to delete user');
    } finally {
      setBusyUserId(null);
    }
  };

  const kpis = [
    {
      label: 'Active Users (7d)',
      value: summary?.activeUsersLast7Days ?? 0,
      icon: Activity,
      tone: 'text-emerald-400',
    },
    {
      label: 'Pages Read (7d)',
      value: summary?.totalPagesReadLast7Days ?? 0,
      icon: BookOpen,
      tone: 'text-accent-text',
    },
    {
      label: 'Issues Completed',
      value: summary?.totalIssuesCompleted ?? 0,
      icon: BookCheck,
      tone: 'text-sky-400',
    },
    {
      label: 'Registered Users',
      value: summary?.totalUsers ?? 0,
      icon: Users,
      tone: 'text-amber-400',
    },
  ];

  return (
    <section className="rounded-2xl border border-line bg-card p-5 sm:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-text ring-1 ring-accent/25">
            <Users className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-ink">Users &amp; Activity</h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              Privacy-first summary: only high-level aggregate counts are shown. Specific series,
              issues, bookmarks, ratings, and private shelves are never exposed.
            </p>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loading}
            onClick={() => void load(false)}
            title="Refresh user activity"
            className="rounded-xl border border-line bg-obsidian p-2 text-ink-muted hover:bg-card-hover hover:text-ink disabled:opacity-40"
          >
            <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          </button>
          <button
            type="button"
            onClick={() => {
              setCUsername('');
              setCDisplayName('');
              setCPassword('');
              setCRole('MEMBER');
              setCreateError(null);
              setCreateOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-accent-fg hover:bg-accent-hover"
          >
            <UserPlus className="h-3.5 w-3.5" />
            Create User
          </button>
        </div>
      </div>

      {/* KPI Summary Cards */}
      <div className="mt-5 grid grid-cols-2 gap-3 lg:grid-cols-4">
        {kpis.map(({ label, value, icon: Icon, tone }) => (
          <div key={label} className="rounded-xl border border-line bg-obsidian/60 p-3.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-medium text-ink-muted">{label}</span>
              <Icon className={`h-4 w-4 shrink-0 ${tone}`} />
            </div>
            <p className="mt-1.5 text-2xl font-semibold tracking-tight tabular-nums text-ink">
              {loading ? '—' : value.toLocaleString()}
            </p>
          </div>
        ))}
      </div>

      {notice && (
        <div className="mt-4 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-xs font-medium text-emerald-300">
          {notice}
        </div>
      )}

      {error && (
        <div className="mt-4 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2 text-xs text-red-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex items-center justify-center gap-2 py-10 text-xs text-ink-muted">
          <Loader2 className="h-4 w-4 animate-spin text-accent" />
          Loading user activity…
        </div>
      ) : (
        <>
          {/* Desktop Table */}
          <div className="mt-5 hidden overflow-x-auto rounded-xl border border-line lg:block">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-line bg-obsidian/70 text-ink-subtle">
                <tr>
                  <th className="px-3.5 py-2.5 font-medium">User</th>
                  <th className="px-3 py-2.5 font-medium">Status</th>
                  <th className="px-3 py-2.5 font-medium">Last Active</th>
                  <th className="px-3 py-2.5 text-right font-medium">Issues Read</th>
                  <th className="px-3 py-2.5 text-right font-medium">Pages (7d / 30d)</th>
                  <th className="px-3 py-2.5 text-right font-medium">Offline</th>
                  <th className="px-3 py-2.5 font-medium">Theme</th>
                  <th className="px-3.5 py-2.5 text-right font-medium">Actions</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line bg-obsidian/30">
                {users.map((u) => {
                  const isSelf = u.id === currentUser?.id;
                  const isLastActiveAdmin =
                    u.role === 'ADMIN' && u.isActive && activeAdminCount <= 1;
                  const busy = busyUserId === u.id;
                  const theme = getThemeDefinition(u.themeId);
                  const blockDanger = isSelf || isLastActiveAdmin;
                  const dangerTitle = isSelf
                    ? 'Cannot modify your own account here'
                    : isLastActiveAdmin
                      ? 'Cannot disable, demote, or delete the last active admin'
                      : undefined;

                  return (
                    <tr key={u.id} className={u.isActive ? '' : 'opacity-65'}>
                      <td className="px-3.5 py-3">
                        <div className="flex items-center gap-1.5">
                          <span className="font-semibold text-ink">{u.displayName}</span>
                          {u.role === 'ADMIN' && (
                            <span className="inline-flex items-center gap-0.5 rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-semibold text-accent-text ring-1 ring-accent/25">
                              <Shield className="h-2.5 w-2.5" />
                              Admin
                            </span>
                          )}
                          {isSelf && (
                            <span className="rounded bg-card px-1.5 py-0.5 text-[10px] font-medium text-ink-muted ring-1 ring-line">
                              You
                            </span>
                          )}
                        </div>
                        <p className="text-[11px] text-ink-subtle">@{u.username}</p>
                      </td>
                      <td className="px-3 py-3">
                        {u.isActive ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                            <CheckCircle2 className="h-3 w-3" />
                            Active
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 rounded-md bg-red-500/15 px-2 py-0.5 text-[11px] font-medium text-red-300">
                            <Ban className="h-3 w-3" />
                            Disabled
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-ink-muted" title={formatExactDate(u.lastActiveAt)}>
                        {formatRelativeTime(u.lastActiveAt)}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums text-ink">
                        <span className="font-semibold">{u.totalIssuesRead.toLocaleString()}</span>
                        {u.inProgressIssuesCount > 0 && (
                          <span className="ml-1 text-[10px] text-ink-subtle">
                            ({u.inProgressIssuesCount} reading)
                          </span>
                        )}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums text-ink-muted">
                        <span className="font-semibold text-ink">
                          {u.pagesReadLast7Days.toLocaleString()}
                        </span>{' '}
                        / {u.pagesReadLast30Days.toLocaleString()}
                      </td>
                      <td className="px-3 py-3 text-right tabular-nums text-ink-muted">
                        {u.offlineDownloadsCount.toLocaleString()}
                      </td>
                      <td className="px-3 py-3">
                        <span className="inline-flex items-center gap-1.5 rounded-md bg-card px-2 py-0.5 text-[11px] font-medium text-ink-muted ring-1 ring-line">
                          <span
                            className="h-2.5 w-2.5 shrink-0 rounded-full ring-1 ring-black/20"
                            style={{ backgroundColor: theme.swatches.accent }}
                          />
                          {theme.name}
                        </span>
                      </td>
                      <td className="px-3.5 py-3 text-right">
                        <div className="inline-flex items-center gap-1">
                          {!isSelf && (
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => {
                                setResetTarget(u);
                                setRPassword('');
                                setRConfirm('');
                                setResetError(null);
                              }}
                              title="Reset password"
                              className="rounded-lg border border-line bg-card p-1.5 text-ink-muted hover:bg-card-hover hover:text-ink disabled:opacity-35"
                            >
                              <KeyRound className="h-3.5 w-3.5" />
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={busy || (u.isActive && blockDanger)}
                            title={
                              u.isActive && blockDanger
                                ? dangerTitle
                                : u.isActive
                                  ? 'Disable account'
                                  : 'Re-enable account'
                            }
                            onClick={() => void handleToggleActive(u)}
                            className="rounded-lg border border-line bg-card p-1.5 text-ink-muted hover:bg-card-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-30"
                          >
                            {u.isActive ? (
                              <Ban className="h-3.5 w-3.5" />
                            ) : (
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-400" />
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={busy || (u.role === 'ADMIN' && blockDanger)}
                            title={
                              u.role === 'ADMIN' && blockDanger
                                ? dangerTitle
                                : u.role === 'ADMIN'
                                  ? 'Demote to Member'
                                  : 'Promote to Admin'
                            }
                            onClick={() => void handleToggleRole(u)}
                            className="rounded-lg border border-line bg-card p-1.5 text-ink-muted hover:bg-card-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-30"
                          >
                            {u.role === 'ADMIN' ? (
                              <ShieldOff className="h-3.5 w-3.5" />
                            ) : (
                              <Shield className="h-3.5 w-3.5" />
                            )}
                          </button>
                          <button
                            type="button"
                            disabled={busy || blockDanger}
                            title={blockDanger ? dangerTitle : 'Delete user permanently'}
                            onClick={() => void handleDeleteUser(u)}
                            className="rounded-lg border border-line bg-card p-1.5 text-ink-muted hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-30"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Mobile & Tablet Cards */}
          <div className="mt-5 space-y-3 lg:hidden">
            {users.map((u) => {
              const isSelf = u.id === currentUser?.id;
              const isLastActiveAdmin =
                u.role === 'ADMIN' && u.isActive && activeAdminCount <= 1;
              const busy = busyUserId === u.id;
              const theme = getThemeDefinition(u.themeId);
              const blockDanger = isSelf || isLastActiveAdmin;

              return (
                <div
                  key={u.id}
                  className={`rounded-xl border border-line bg-obsidian/50 p-3.5 ${
                    u.isActive ? '' : 'opacity-65'
                  }`}
                >
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-semibold text-ink">{u.displayName}</span>
                        {u.role === 'ADMIN' && (
                          <span className="rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-semibold text-accent-text ring-1 ring-accent/25">
                            Admin
                          </span>
                        )}
                        {isSelf && (
                          <span className="rounded bg-card px-1.5 py-0.5 text-[10px] text-ink-muted ring-1 ring-line">
                            You
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-ink-subtle">
                        @{u.username} · Active {formatRelativeTime(u.lastActiveAt)}
                      </p>
                    </div>
                    <span
                      className={`shrink-0 rounded-md px-2 py-0.5 text-[10px] font-semibold ${
                        u.isActive
                          ? 'bg-emerald-500/15 text-emerald-300'
                          : 'bg-red-500/15 text-red-300'
                      }`}
                    >
                      {u.isActive ? 'Active' : 'Disabled'}
                    </span>
                  </div>

                  <div className="mt-3 grid grid-cols-3 gap-2 rounded-lg border border-line bg-card/60 p-2 text-center text-[11px]">
                    <div>
                      <p className="font-semibold tabular-nums text-ink">{u.totalIssuesRead}</p>
                      <p className="text-[10px] text-ink-subtle">Issues read</p>
                    </div>
                    <div>
                      <p className="font-semibold tabular-nums text-ink">
                        {u.pagesReadLast7Days} / {u.pagesReadLast30Days}
                      </p>
                      <p className="text-[10px] text-ink-subtle">Pages 7d/30d</p>
                    </div>
                    <div>
                      <p className="font-semibold tabular-nums text-ink">{u.offlineDownloadsCount}</p>
                      <p className="text-[10px] text-ink-subtle">Offline</p>
                    </div>
                  </div>

                  <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 rounded-md bg-card px-2 py-0.5 text-[11px] font-medium text-ink-muted ring-1 ring-line">
                      <span
                        className="h-2.5 w-2.5 rounded-full"
                        style={{ backgroundColor: theme.swatches.accent }}
                      />
                      {theme.name}
                    </span>

                    <div className="flex flex-wrap items-center gap-1">
                      {!isSelf && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => {
                            setResetTarget(u);
                            setRPassword('');
                            setRConfirm('');
                            setResetError(null);
                          }}
                          className="rounded-lg border border-line bg-card px-2 py-1 text-[11px] font-medium text-ink-muted hover:text-ink"
                        >
                          Reset PW
                        </button>
                      )}
                      {!(u.isActive && blockDanger) && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleToggleActive(u)}
                          className="rounded-lg border border-line bg-card px-2 py-1 text-[11px] font-medium text-ink-muted hover:text-ink"
                        >
                          {u.isActive ? 'Disable' : 'Enable'}
                        </button>
                      )}
                      {!(u.role === 'ADMIN' && blockDanger) && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleToggleRole(u)}
                          className="rounded-lg border border-line bg-card px-2 py-1 text-[11px] font-medium text-ink-muted hover:text-ink"
                        >
                          {u.role === 'ADMIN' ? 'Demote' : 'Make Admin'}
                        </button>
                      )}
                      {!blockDanger && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void handleDeleteUser(u)}
                          className="rounded-lg border border-line bg-card px-2 py-1 text-[11px] font-medium text-red-300 hover:bg-red-500/10"
                        >
                          Delete
                        </button>
                      )}
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </>
      )}

      {/* Create User Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="create-user-title"
          onClick={() => setCreateOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-line bg-card p-5 shadow-2xl sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 id="create-user-title" className="text-lg font-semibold text-ink">
                Create User
              </h3>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="Close modal"
                className="rounded-lg p-1.5 text-ink-muted hover:bg-card-hover hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleCreateUser(e)} className="mt-4 space-y-3.5">
              <div>
                <label htmlFor="cu-username" className="mb-1 block text-xs font-medium text-ink-muted">
                  Username
                </label>
                <input
                  id="cu-username"
                  type="text"
                  required
                  autoFocus
                  value={cUsername}
                  onChange={(e) => setCUsername(e.target.value)}
                  placeholder="e.g. alex"
                  className="w-full rounded-xl border border-line bg-obsidian px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="cu-display" className="mb-1 block text-xs font-medium text-ink-muted">
                  Display Name
                </label>
                <input
                  id="cu-display"
                  type="text"
                  required
                  value={cDisplayName}
                  onChange={(e) => setCDisplayName(e.target.value)}
                  placeholder="e.g. Alex"
                  className="w-full rounded-xl border border-line bg-obsidian px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="cu-password" className="mb-1 block text-xs font-medium text-ink-muted">
                  Temporary Password <span className="text-ink-subtle">(min. 8 characters)</span>
                </label>
                <input
                  id="cu-password"
                  type="password"
                  required
                  minLength={8}
                  value={cPassword}
                  onChange={(e) => setCPassword(e.target.value)}
                  className="w-full rounded-xl border border-line bg-obsidian px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="cu-role" className="mb-1 block text-xs font-medium text-ink-muted">
                  Role
                </label>
                <select
                  id="cu-role"
                  value={cRole}
                  onChange={(e) => setCRole(e.target.value as UserRole)}
                  className="w-full rounded-xl border border-line bg-obsidian px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
                >
                  <option value="MEMBER">Member (standard reader)</option>
                  <option value="ADMIN">Administrator (full server access)</option>
                </select>
              </div>
              {createError && (
                <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                  {createError}
                </p>
              )}
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="rounded-xl border border-line bg-obsidian px-4 py-2 text-xs font-semibold text-ink-muted hover:text-ink"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating || !cUsername.trim() || !cDisplayName.trim() || cPassword.length < 8}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-fg hover:bg-accent-hover disabled:opacity-40"
                >
                  {creating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Create Account
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reset Password Modal */}
      {resetTarget && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="reset-pw-title"
          onClick={() => setResetTarget(null)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-line bg-card p-5 shadow-2xl sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h3 id="reset-pw-title" className="text-lg font-semibold text-ink">
                Reset Password
              </h3>
              <button
                type="button"
                onClick={() => setResetTarget(null)}
                aria-label="Close modal"
                className="rounded-lg p-1.5 text-ink-muted hover:bg-card-hover hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <p className="mt-1 text-xs text-ink-muted">
              Set a new password for <span className="font-semibold text-ink">@{resetTarget.username}</span>.
              Their existing sessions will be signed out immediately.
            </p>
            <form onSubmit={(e) => void handleResetPassword(e)} className="mt-4 space-y-3.5">
              <div>
                <label htmlFor="rp-new" className="mb-1 block text-xs font-medium text-ink-muted">
                  New Password <span className="text-ink-subtle">(min. 8 characters)</span>
                </label>
                <input
                  id="rp-new"
                  type="password"
                  required
                  autoFocus
                  minLength={8}
                  value={rPassword}
                  onChange={(e) => setRPassword(e.target.value)}
                  className="w-full rounded-xl border border-line bg-obsidian px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="rp-confirm" className="mb-1 block text-xs font-medium text-ink-muted">
                  Confirm New Password
                </label>
                <input
                  id="rp-confirm"
                  type="password"
                  required
                  minLength={8}
                  value={rConfirm}
                  onChange={(e) => setRConfirm(e.target.value)}
                  className="w-full rounded-xl border border-line bg-obsidian px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
                />
              </div>
              {resetError && (
                <p className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
                  {resetError}
                </p>
              )}
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setResetTarget(null)}
                  className="rounded-xl border border-line bg-obsidian px-4 py-2 text-xs font-semibold text-ink-muted hover:text-ink"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={resetting || !rPassword || !rConfirm}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-fg hover:bg-accent-hover disabled:opacity-40"
                >
                  {resetting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Reset Password
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </section>
  );
}
