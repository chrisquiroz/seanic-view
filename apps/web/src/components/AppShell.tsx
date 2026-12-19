import { Bookmark, Home, Library, ListOrdered, LogOut, Settings, Shield } from 'lucide-react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../context/AuthContext';
import { BrandMark } from './BrandMark';

export function AppShell() {
  const { user, logout } = useAuth();
  const navigate = useNavigate();
  const isAdmin = user?.role === 'ADMIN';

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const navItems = [
    { to: '/', label: 'Home', mobileLabel: 'Home', icon: Home, end: true },
    { to: '/library', label: 'Library', mobileLabel: 'Library', icon: Library, end: false },
    { to: '/shelves', label: 'Shelves', mobileLabel: 'Shelves', icon: Bookmark, end: false },
    { to: '/reading-lists', label: 'Reading Lists', mobileLabel: 'Lists', icon: ListOrdered, end: false },
    ...(isAdmin ? [{ to: '/admin', label: 'Admin', mobileLabel: 'Admin', icon: Settings, end: false }] : []),
  ];

  return (
    <div className="flex min-h-screen bg-obsidian text-ink">
      {/* Desktop Sidebar */}
      <aside className="sticky top-0 hidden h-screen w-60 shrink-0 flex-col border-r border-line bg-card/80 backdrop-blur-md md:flex">
        <div className="flex h-16 items-center border-b border-line px-5">
          <NavLink to="/" className="focus:outline-none">
            <BrandMark />
          </NavLink>
        </div>

        <nav className="flex-1 space-y-1 p-3" aria-label="Primary navigation">
          {navItems.map(({ to, label, icon: Icon, end }) => (
            <NavLink
              key={to}
              to={to}
              end={end}
              className={({ isActive }) =>
                [
                  'flex items-center gap-3 rounded-lg px-3.5 py-2.5 text-sm font-medium transition-colors',
                  isActive
                    ? 'bg-accent-soft text-accent-hover ring-1 ring-inset ring-accent/25'
                    : 'text-ink-muted hover:bg-card-hover hover:text-ink',
                ].join(' ')
              }
            >
              <Icon className="h-[18px] w-[18px]" />
              <span>{label}</span>
            </NavLink>
          ))}
        </nav>

        <div className="border-t border-line p-3">
          <div className="flex items-center justify-between gap-2 rounded-lg bg-obsidian/60 px-3 py-2.5 ring-1 ring-line">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <p className="truncate text-sm font-medium text-ink">{user?.displayName}</p>
                {isAdmin && (
                  <span title="Administrator" className="text-accent">
                    <Shield className="h-3.5 w-3.5" />
                  </span>
                )}
              </div>
              <p className="truncate text-xs text-ink-subtle">@{user?.username}</p>
            </div>
            <button
              type="button"
              onClick={() => void handleLogout()}
              title="Sign out"
              aria-label="Sign out"
              className="rounded-md p-1.5 text-ink-muted transition-colors hover:bg-card-hover hover:text-ink"
            >
              <LogOut className="h-4 w-4" />
            </button>
          </div>
        </div>
      </aside>

      {/* Main Column */}
      <div className="flex min-w-0 flex-1 flex-col">
        {/* Mobile Top Bar */}
        <header className="sticky top-0 z-20 flex h-14 items-center justify-between border-b border-line bg-card/90 px-4 backdrop-blur-md md:hidden">
          <NavLink to="/" className="focus:outline-none">
            <BrandMark />
          </NavLink>
          <button
            type="button"
            onClick={() => void handleLogout()}
            title="Sign out"
            aria-label="Sign out"
            className="rounded-lg p-2 text-ink-muted transition-colors hover:bg-card-hover hover:text-ink"
          >
            <LogOut className="h-4 w-4" />
          </button>
        </header>

        <main className="mx-auto w-full max-w-[1600px] flex-1 px-4 py-6 pb-24 sm:px-6 lg:px-8 md:pb-8">
          <Outlet />
        </main>
      </div>

      {/* Mobile Bottom Navigation */}
      <nav
        aria-label="Mobile navigation"
        className="fixed inset-x-0 bottom-0 z-30 flex h-16 items-center justify-around border-t border-line bg-card/95 px-2 pb-[env(safe-area-inset-bottom)] backdrop-blur-md md:hidden"
      >
        {navItems.map(({ to, mobileLabel, icon: Icon, end }) => (
          <NavLink
            key={to}
            to={to}
            end={end}
            className={({ isActive }) =>
              [
                'flex min-w-0 flex-1 flex-col items-center justify-center gap-1 rounded-xl px-1 py-1.5 text-[11px] font-medium transition-colors',
                isActive ? 'text-accent-hover' : 'text-ink-muted',
              ].join(' ')
            }
          >
            <Icon className="h-5 w-5" />
            <span className="truncate">{mobileLabel}</span>
          </NavLink>
        ))}
      </nav>
    </div>
  );
}
