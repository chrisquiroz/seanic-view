import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { PwaUpdateToast } from './components/PwaUpdateToast';
import { useAuth } from './context/AuthContext';
import { AccountPage } from './pages/AccountPage';
import { AdminSettingsPage } from './pages/AdminSettingsPage';
import { DownloadsPage } from './pages/DownloadsPage';
import { HomePage } from './pages/HomePage';
import { LibraryPage } from './pages/LibraryPage';
import { LoginPage } from './pages/LoginPage';
import { ReaderPage } from './pages/ReaderPage';
import { ReadingListDetailPage } from './pages/ReadingListDetailPage';
import { ReadingListsPage } from './pages/ReadingListsPage';
import { RegisterPage } from './pages/RegisterPage';
import { SeriesDetailPage } from './pages/SeriesDetailPage';
import { SetupPage } from './pages/SetupPage';
import { ShelfDetailPage } from './pages/ShelfDetailPage';
import { ShelvesPage } from './pages/ShelvesPage';
import { ThemesPage } from './pages/ThemesPage';

function LoadingScreen() {
  return (
    <div className="flex min-h-screen items-center justify-center bg-obsidian text-ink-muted">
      <div className="flex flex-col items-center gap-3">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-line-strong border-t-accent" />
        <p className="text-sm tracking-wide">Loading Seanic View…</p>
      </div>
    </div>
  );
}

function RequireAuthLayout() {
  const { loading, needsSetup, user } = useAuth();
  const location = useLocation();

  if (loading) return <LoadingScreen />;
  if (needsSetup) return <Navigate to="/setup" replace />;
  if (!user) return <Navigate to="/login" state={{ from: location.pathname }} replace />;

  return <Outlet />;
}

function RequireAdminRoute() {
  const { user } = useAuth();
  if (!user || user.role !== 'ADMIN') {
    return <Navigate to="/" replace />;
  }
  return <AdminSettingsPage />;
}

export function App() {
  const { loading, needsSetup, user } = useAuth();

  if (loading) return <LoadingScreen />;

  return (
    <>
      <Routes>
        <Route
          path="/setup"
        element={needsSetup ? <SetupPage /> : <Navigate to={user ? '/' : '/login'} replace />}
      />
      <Route
        path="/login"
        element={
          needsSetup ? <Navigate to="/setup" replace /> : user ? <Navigate to="/" replace /> : <LoginPage />
        }
      />
      <Route
        path="/register"
        element={
          needsSetup ? <Navigate to="/setup" replace /> : user ? <Navigate to="/" replace /> : <RegisterPage />
        }
      />

      <Route element={<RequireAuthLayout />}>
        <Route element={<AppShell />}>
          <Route path="/" element={<HomePage />} />
          <Route path="/library" element={<LibraryPage />} />
          <Route path="/shelves" element={<ShelvesPage />} />
          <Route path="/shelves/quick/favorites" element={<ShelfDetailPage quickKind="favorites" />} />
          <Route path="/shelves/quick/want-to-read" element={<ShelfDetailPage quickKind="want-to-read" />} />
          <Route path="/shelves/:id" element={<ShelfDetailPage />} />
          <Route path="/reading-lists" element={<ReadingListsPage />} />
          <Route path="/reading-lists/:id" element={<ReadingListDetailPage />} />
          <Route path="/downloads" element={<DownloadsPage />} />
          <Route path="/themes" element={<ThemesPage />} />
          <Route path="/series/:id" element={<SeriesDetailPage />} />
          <Route path="/account" element={<AccountPage />} />
          <Route path="/admin" element={<RequireAdminRoute />} />
        </Route>
        <Route path="/read/:issueId" element={<ReaderPage />} />
      </Route>

        <Route path="*" element={<Navigate to={needsSetup ? '/setup' : user ? '/' : '/login'} replace />} />
      </Routes>
      <PwaUpdateToast />
    </>
  );
}
