import {
  ReaderPreferencesSchema,
  type ReaderPreferences,
  type User,
} from '@seanic-view/shared';

const OFFLINE_USER_KEY = 'seanic-view-offline-user';
const LEGACY_PREFS_KEY = 'seanic-view-reader-prefs';
const PREFS_KEY_PREFIX = 'seanic-view-reader-prefs:';
const AUTO_REMOVE_KEY = 'seanic-view-auto-remove-offline';

export function readOfflineUserSnapshot(): User | null {
  if (typeof window === 'undefined') return null;
  try {
    const raw = window.localStorage.getItem(OFFLINE_USER_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<User>;
    if (
      parsed &&
      typeof parsed.id === 'string' &&
      typeof parsed.username === 'string' &&
      typeof parsed.displayName === 'string' &&
      (parsed.role === 'ADMIN' || parsed.role === 'MEMBER') &&
      typeof parsed.themeId === 'string'
    ) {
      return parsed as User;
    }
    return null;
  } catch {
    return null;
  }
}

export function writeOfflineUserSnapshot(user: User): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(OFFLINE_USER_KEY, JSON.stringify(user));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearOfflineUserSnapshot(): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(OFFLINE_USER_KEY);
  } catch {
    // Ignore
  }
}

export interface CachedReaderPreferencesEntry {
  userId: string;
  preferences: ReaderPreferences;
  dirty: boolean;
  updatedAt: number;
}

function prefsKeyForUser(userId: string): string {
  return `${PREFS_KEY_PREFIX}${userId}`;
}

export function readCachedReaderPreferencesEntry(
  userId: string | null | undefined
): CachedReaderPreferencesEntry | null {
  if (typeof window === 'undefined' || !userId) return null;
  try {
    const scopedKey = prefsKeyForUser(userId);
    const raw = window.localStorage.getItem(scopedKey);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<CachedReaderPreferencesEntry>;
      if (parsed && parsed.preferences) {
        const checked = ReaderPreferencesSchema.safeParse(parsed.preferences);
        if (checked.success) {
          return {
            userId,
            preferences: checked.data,
            dirty: Boolean(parsed.dirty),
            updatedAt: typeof parsed.updatedAt === 'number' ? parsed.updatedAt : 0,
          };
        }
      }
    }

    // One-time seamless migration from legacy global key if it belonged to this user
    const legacyRaw = window.localStorage.getItem(LEGACY_PREFS_KEY);
    if (legacyRaw) {
      const parsed = JSON.parse(legacyRaw) as { userId?: string; preferences?: unknown };
      if (parsed && parsed.userId === userId && parsed.preferences) {
        const checked = ReaderPreferencesSchema.safeParse(parsed.preferences);
        if (checked.success) {
          const entry: CachedReaderPreferencesEntry = {
            userId,
            preferences: checked.data,
            dirty: false,
            updatedAt: Date.now(),
          };
          window.localStorage.setItem(scopedKey, JSON.stringify(entry));
          window.localStorage.removeItem(LEGACY_PREFS_KEY);
          return entry;
        }
      }
    }
    return null;
  } catch {
    return null;
  }
}

export function readCachedReaderPreferences(
  userId: string | null | undefined
): ReaderPreferences | null {
  return readCachedReaderPreferencesEntry(userId)?.preferences ?? null;
}

export function writeCachedReaderPreferences(
  userId: string,
  preferences: ReaderPreferences,
  dirty = false
): void {
  if (typeof window === 'undefined' || !userId) return;
  try {
    const entry: CachedReaderPreferencesEntry = {
      userId,
      preferences,
      dirty,
      updatedAt: Date.now(),
    };
    window.localStorage.setItem(prefsKeyForUser(userId), JSON.stringify(entry));
  } catch {
    // Ignore storage quota errors
  }
}

export function clearCachedReaderPreferences(keepUserId?: string): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.removeItem(LEGACY_PREFS_KEY);
    const keepKey = keepUserId ? prefsKeyForUser(keepUserId) : null;
    const toRemove: string[] = [];
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const key = window.localStorage.key(i);
      if (key && key.startsWith(PREFS_KEY_PREFIX) && key !== keepKey) {
        toRemove.push(key);
      }
    }
    for (const key of toRemove) {
      window.localStorage.removeItem(key);
    }
  } catch {
    // Ignore
  }
}

export function readAutoRemoveOnComplete(): boolean {
  if (typeof window === 'undefined') return false;
  try {
    return window.localStorage.getItem(AUTO_REMOVE_KEY) === '1';
  } catch {
    return false;
  }
}

export function writeAutoRemoveOnComplete(enabled: boolean): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(AUTO_REMOVE_KEY, enabled ? '1' : '0');
  } catch {
    // Ignore
  }
}
