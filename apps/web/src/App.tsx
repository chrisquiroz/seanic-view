import { Navigate, Outlet, Route, Routes, useLocation } from 'react-router-dom';
import { AppShell } from './components/AppShell';
import { useAuth } from './context/AuthContext';
import { AdminSettingsPage } from './pages/AdminSettingsPage';
import { LibraryPage } from './pages/LibraryPage';
import { LoginPage } from './pages/LoginPage';
import { RegisterPage } from './pages/RegisterPage';
import { SeriesDetailPage } from './pages/SeriesDetailPage';
import { SetupPage } from './pages/SetupPage';
import { TestReaderPage } from './pages/TestReaderPage';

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
          <Route path="/" element={<LibraryPage />} />
          <Route path="/series/:id" element={<SeriesDetailPage />} />
          <Route path="/admin" element={<RequireAdminRoute />} />
        </Route>
        <Route path="/read/:issueId" element={<TestReaderPage />} />
      </Route>

      <Route path="*" element={<Navigate to={needsSetup ? '/setup' : user ? '/' : '/login'} replace />} />
    </Routes>
  );
}
