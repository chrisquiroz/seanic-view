import {
  Bookmark,
  CloudOff,
  Download,
  Home,
  Library,
  ListOrdered,
  LogOut,
  Palette,
  Settings,
  Shield,
  User as UserIcon,
} from 'lucide-react';
import { Link, NavLink, Outlet, useLocation, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { useOffline } from '../offline';
import { BrandMark } from './BrandMark';

export function AppShell() {
  const { user, isOfflineSession, logout } = useAuth();
  const { isOnline, downloads, pendingSyncCount } = useOffline();
  const navigate = useNavigate();
  const location = useLocation();
  const isAdmin = user?.role === 'ADMIN';
  const showOfflineBanner = !isOnline || isOfflineSession;

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const navItems = [
    { to: '/', label: 'Home', mobileLabel: 'Home', icon: Home, end: true, desktopOnly: false },
    { to: '/library', label: 'Library', mobileLabel: 'Library', icon: Library, end: false, desktopOnly: false },
    { to: '/shelves', label: 'Shelves', mobileLabel: 'Shelves', icon: Bookmark, end: false, desktopOnly: false },
    { to: '/reading-lists', label: 'Reading Lists', mobileLabel: 'Lists', icon: ListOrdered, end: false, desktopOnly: false },
    { to: '/downloads', label: 'Downloads', mobileLabel: 'Downloads', icon: Download, end: false, desktopOnly: true },
    { to: '/themes', label: 'Themes', mobileLabel: 'Themes', icon: Palette, end: false, desktopOnly: true },
    ...(isAdmin ? [{ to: '/admin', label: 'Admin', mobileLabel: 'Admin', icon: Settings, end: false, desktopOnly: false }] : []),
  ];
  const mobileNavItems = navItems.filter((item) => !item.desktopOnly);

  return (
    <div className="sv-canvas flex min-h-screen bg-obsidian text-ink">
      {/* Slim Editorial Desktop Navigation Rail */}
      <aside className="sv-chrome sticky top-0 hidden h-screen w-56 shrink-0 flex-col border-r border-line bg-card/92 backdrop-blur-md md:flex">
        <div className="sv-accent-strip w-full shrink-0" />
        <div className="sv-themed-header flex h-14 items-center justify-between border-b border-line px-4">
          <NavLink to="/" className="focus:outline-none">
            <BrandMark />
          </NavLink>
          {user?.themeId === 'tmnt' && (
            <div className="sv-bandana-chips" aria-hidden="true" title="Sewer Ooze">
              <span style={{ backgroundColor: '#3b82f6' }} />
              <span style={{ backgroundColor: '#ef4444' }} />
              <span style={{ backgroundColor: '#a855f7' }} />
              <span style={{ backgroundColor: '#f97316' }} />
            </div>
          )}
        </div>

        <nav className="flex-1 py-3" aria-label="Primary navigation">
          <div className="space-y-0.5">
            {navItems.map(({ to, label, icon: Icon, end }) => (
              <NavLink
                key={to}
                to={to}
                end={end}
                className={({ isActive }) =>
                  [
                    'flex items-center gap-3 border-l-2 px-4 py-2.5 text-[13px] transition-colors',
                    isActive
                      ? 'border-accent bg-accent-soft/50 font-semibold text-ink'
                      : 'border-transparent font-medium text-ink-muted hover:bg-card-hover/70 hover:text-ink',
                  ].join(' ')
                }
              >
                {({ isActive }) => (
                  <>
                    <Icon
                      className={`h-4 w-4 shrink-0 ${isActive ? 'text-accent-text' : 'text-ink-subtle'}`}
                      strokeWidth={isActive ? 2.1 : 1.75}
                    />
                    <span className="flex-1 truncate">{label}</span>
                    {to === '/downloads' && downloads.length > 0 && (
                      <span className="rounded-sm bg-obsidian px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-ink-muted ring-1 ring-line">
                        {downloads.length}
                      </span>
                    )}
                  </>
                )}
              </NavLink>
            ))}
          </div>
        </nav>

        <div className="border-t border-line">
          <div className="flex items-center gap-1 px-2.5 py-2.5">
            <NavLink
              to="/account"
              title="Account & Reading Stats"
              className={({ isActive }) =>
                [
                  'flex min-w-0 flex-1 items-center gap-2 rounded-md px-2 py-1.5 transition-colors',
                  isActive ? 'bg-accent-soft/50 text-ink' : 'hover:bg-card-hover',
                ].join(' ')
              }
            >
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <p className="truncate text-[13px] font-medium text-ink">{user?.displayName}</p>
                  {isAdmin && (
                    <span title="Administrator" className="text-accent-text">
                      <Shield className="h-3 w-3" />
                    </span>
                  )}
                </div>
                <p className="truncate text-[11px] text-ink-subtle">@{user?.username} · Account</p>
              </div>
              <UserIcon className="h-3.5 w-3.5 shrink-0 text-ink-subtle" />
            </NavLink>
            <button
              type="button"
              onClick={() => void handleLogout()}
              title="Sign out"
              aria-label="Sign out"
              className="shrink-0 rounded-md p-1.5 text-ink-muted transition-colors hover:bg-card-hover hover:text-ink"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile Top Bar */}
        <header className="sv-chrome sticky top-0 z-20 flex flex-col border-b border-line bg-card/92 backdrop-blur-md md:hidden">
          <div className="sv-accent-strip w-full" />
          <div className="sv-themed-header flex h-13 items-center justify-between px-4">
            <NavLink to="/" className="focus:outline-none">
              <BrandMark />
            </NavLink>
            <div className="flex items-center gap-0.5">
              <NavLink
                to="/downloads"
                title="Offline Downloads"
                aria-label="Offline Downloads"
                className={({ isActive }) =>
                  [
                    'relative rounded-md p-2 transition-colors',
                    isActive
                      ? 'bg-accent-soft text-accent-text'
                      : 'text-ink-muted hover:bg-card-hover hover:text-ink',
                  ].join(' ')
                }
              >
                <Download className="h-4 w-4" />
                {downloads.length > 0 && (
                  <span className="absolute top-1.5 right-1.5 h-1.5 w-1.5 rounded-full bg-emerald-400" />
                )}
              </NavLink>
              <NavLink
                to="/themes"
                title="Themes"
                aria-label="Themes"
                className={({ isActive }) =>
                  [
                    'rounded-md p-2 transition-colors',
                    isActive
                      ? 'bg-accent-soft text-accent-text'
                      : 'text-ink-muted hover:bg-card-hover hover:text-ink',
                  ].join(' ')
                }
              >
                <Palette className="h-4 w-4" />
              </NavLink>
              <NavLink
                to="/account"
                title="Account & Stats"
                aria-label="Account and Stats"
                className={({ isActive }) =>
                  [
                    'rounded-md p-2 transition-colors',
                    isActive
                      ? 'bg-accent-soft text-accent-text'
                      : 'text-ink-muted hover:bg-card-hover hover:text-ink',
                  ].join(' ')
                }
              >
                <UserIcon className="h-4 w-4" />
              </NavLink>
              <button
                type="button"
                onClick={() => void handleLogout()}
                title="Sign out"
                aria-label="Sign out"
                className="rounded-md p-2 text-ink-muted transition-colors hover:bg-card-hover hover:text-ink"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>
        </header>

        {/* Offline Mode Indicator */}
        {showOfflineBanner && (
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-amber-500/30 bg-amber-500/10 px-4 py-2 text-xs text-amber-200 sm:px-6">
            <div className="flex items-center gap-2 font-medium">
              <CloudOff className="h-3.5 w-3.5 shrink-0" />
              <span>
                Offline Mode — Reading Downloaded Comics
                {pendingSyncCount > 0
                  ? ` · ${pendingSyncCount} update${pendingSyncCount === 1 ? '' : 's'} queued`
                  : ''}
              </span>
            </div>
            {location.pathname !== '/downloads' && (
              <Link
                to="/downloads"
                className="rounded-sm bg-amber-500/20 px-2 py-0.5 text-[11px] font-semibold ring-1 ring-amber-500/35 hover:bg-amber-500/30"
              >
                Open Downloads
              </Link>
            )}
          </div>
        )}

        <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-6 pb-24 sm:px-6 lg:px-8 md:pb-10">
          <Outlet />
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="sv-chrome fixed inset-x-0 bottom-0 z-30 flex h-15 items-center justify-around border-t border-line bg-card/95 px-2 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
      >
        {mobileNavItems.map(({ to, mobileLabel, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              [
                'flex min-w-0 flex-1 flex-col items-center justify-center gap-1 px-1 py-1.5 text-[11px] font-medium transition-colors',
                isActive ? 'text-accent-text' : 'text-ink-muted',
              ].join(' ')
            }
          >
            <Icon className="h-[18px] w-[18px]" />
            <span className="truncate">{mobileLabel}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
