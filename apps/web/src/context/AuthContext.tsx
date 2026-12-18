import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { User } from '@seanic-view/shared';
import { api } from '../lib/api';

interface AuthContextValue {
  loading: boolean;
  needsSetup: boolean;
  user: User | null;
  refresh: () => Promise<void>;
  setAuthenticatedUser: (user: User) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [user, setUser] = useState<User | null>(null);

  const refresh = useCallback(async () => {
    try {
      const status = await api.auth.status();
      setNeedsSetup(status.needsSetup);
      setUser(status.user);
    } catch {
      setUser(null);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    const theme = user?.themeId ?? 'modern-dark';
    document.documentElement.setAttribute('data-theme', theme);
  }, [user?.themeId]);

  const setAuthenticatedUser = useCallback((nextUser: User) => {
    setNeedsSetup(false);
    setUser(nextUser);
  }, []);

  const logout = useCallback(async () => {
    try {
      await api.auth.logout();
    } finally {
      setUser(null);
    }
  }, []);

  return (
    <AuthContext.Provider value={{ loading, needsSetup, user, refresh, setAuthenticatedUser, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used inside AuthProvider');
  }
  return ctx;
}
