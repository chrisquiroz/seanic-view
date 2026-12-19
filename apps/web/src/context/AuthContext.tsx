import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { User } from '@seanic-view/shared';
import { api } from '../lib/api';
import { applyThemeToDocument, DEFAULT_THEME_ID } from '../themes';

interface AuthContextValue {
  loading: boolean;
  needsSetup: boolean;
  user: User | null;
  refresh: () => Promise<void>;
  refreshUser: () => Promise<User | null>;
  setUser: (user: User | null) => void;
  setAuthenticatedUser: (user: User) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [loading, setLoading] = useState(true);
  const [needsSetup, setNeedsSetup] = useState(false);
  const [user, setUserState] = useState<User | null>(null);

  const setUser = useCallback((nextUser: User | null) => {
    setUserState(nextUser);
    if (nextUser) {
      applyThemeToDocument(nextUser.themeId, true);
    }
  }, []);

  const refresh = useCallback(async () => {
    try {
      const status = await api.auth.status();
      setNeedsSetup(status.needsSetup);
      setUserState(status.user);
      if (status.user) {
        applyThemeToDocument(status.user.themeId, true);
      }
    } catch {
      setUserState(null);
    } finally {
      setLoading(false);
    }
  }, []);

  const refreshUser = useCallback(async (): Promise<User | null> => {
    try {
      const status = await api.auth.status();
      setNeedsSetup(status.needsSetup);
      setUserState(status.user);
      if (status.user) {
        applyThemeToDocument(status.user.themeId, true);
      }
      return status.user;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Only sync theme once initial auth check finishes so we never flash over
  // the cached theme applied synchronously by index.html before React mounts.
  useEffect(() => {
    if (loading) return;
    if (user) {
      applyThemeToDocument(user.themeId, true);
    }
  }, [loading, user]);

  const setAuthenticatedUser = useCallback(
    (nextUser: User) => {
      setNeedsSetup(false);
      setUser(nextUser);
    },
    [setUser]
  );

  const logout = useCallback(async () => {
    try {
      await api.auth.logout();
    } finally {
      setUserState(null);
      applyThemeToDocument(DEFAULT_THEME_ID, true);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{ loading, needsSetup, user, refresh, refreshUser, setUser, setAuthenticatedUser, logout }}
    >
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
