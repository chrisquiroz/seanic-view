import { createContext, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import type { User } from '@seanic-view/shared';
import { api, ApiError } from '../lib/api';
import { clearAllOfflineData, ensureOfflineOwner } from '../offline/db';
import {
  clearCachedReaderPreferences,
  clearOfflineUserSnapshot,
  readOfflineUserSnapshot,
  writeOfflineUserSnapshot,
} from '../offline/storage';
import { applyThemeToDocument, DEFAULT_THEME_ID } from '../themes';

interface AuthContextValue {
  loading: boolean;
  needsSetup: boolean;
  user: User | null;
  isOfflineSession: boolean;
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
  const [isOfflineSession, setIsOfflineSession] = useState(false);

  const commitOnlineUser = useCallback((nextUser: User) => {
    setNeedsSetup(false);
    setIsOfflineSession(false);
    setUserState(nextUser);
    writeOfflineUserSnapshot(nextUser);
    applyThemeToDocument(nextUser.themeId, true);
    void ensureOfflineOwner(nextUser.id).then(({ wiped }) => {
      if (wiped) clearCachedReaderPreferences(nextUser.id);
    });
  }, []);

  const setUser = useCallback(
    (nextUser: User | null) => {
      if (nextUser) {
        commitOnlineUser(nextUser);
      } else {
        setUserState(null);
        setIsOfflineSession(false);
      }
    },
    [commitOnlineUser]
  );

  const applyOfflineFallback = useCallback((): User | null => {
    const snapshot = readOfflineUserSnapshot();
    if (snapshot) {
      setNeedsSetup(false);
      setIsOfflineSession(true);
      setUserState(snapshot);
      applyThemeToDocument(snapshot.themeId, true);
      return snapshot;
    }
    setUserState(null);
    setIsOfflineSession(false);
    return null;
  }, []);

  const refresh = useCallback(async () => {
    try {
      const status = await api.auth.status();
      setNeedsSetup(status.needsSetup);
      if (status.user) {
        commitOnlineUser(status.user);
      } else {
        // Session expired or not signed in while online: clear local snapshot,
        // but DO NOT wipe IndexedDB here so the same user keeps downloads & unsynced
        // progress after signing back in (only logout or a different user wipes IDB).
        clearOfflineUserSnapshot();
        setUserState(null);
        setIsOfflineSession(false);
      }
    } catch (err) {
      if (err instanceof ApiError) {
        // Server explicitly responded with an HTTP error (e.g. 401/403/500)
        if (err.status === 401 || err.status === 403) {
          clearOfflineUserSnapshot();
          setUserState(null);
          setIsOfflineSession(false);
        } else {
          applyOfflineFallback();
        }
      } else {
        // Network error / offline — allow reading downloaded comics if snapshot exists
        applyOfflineFallback();
      }
    } finally {
      setLoading(false);
    }
  }, [commitOnlineUser, applyOfflineFallback]);

  const refreshUser = useCallback(async (): Promise<User | null> => {
    try {
      const status = await api.auth.status();
      setNeedsSetup(status.needsSetup);
      if (status.user) {
        commitOnlineUser(status.user);
        return status.user;
      }
      clearOfflineUserSnapshot();
      setUserState(null);
      setIsOfflineSession(false);
      return null;
    } catch (err) {
      if (!(err instanceof ApiError)) {
        return applyOfflineFallback();
      }
      return null;
    }
  }, [commitOnlineUser, applyOfflineFallback]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  // Re-verify live auth session when the browser comes back online
  useEffect(() => {
    const onOnline = () => {
      void refresh();
    };
    window.addEventListener('online', onOnline);
    return () => window.removeEventListener('online', onOnline);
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
      commitOnlineUser(nextUser);
    },
    [commitOnlineUser]
  );

  const logout = useCallback(async () => {
    try {
      await api.auth.logout();
    } catch {
      // Proceed with local cleanup even if logout request fails while offline
    } finally {
      clearOfflineUserSnapshot();
      clearCachedReaderPreferences();
      await clearAllOfflineData().catch(() => undefined);
      setUserState(null);
      setIsOfflineSession(false);
      applyThemeToDocument(DEFAULT_THEME_ID, true);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{
        loading,
        needsSetup,
        user,
        isOfflineSession,
        refresh,
        refreshUser,
        setUser,
        setAuthenticatedUser,
        logout,
      }}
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
