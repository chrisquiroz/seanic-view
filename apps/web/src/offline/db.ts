import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import type { PanelBox, ReadingProgress } from '@seanic-view/shared';
import type {
  DownloadedIssueRecord,
  DownloadedPageRecord,
  PendingProgressRecord,
  StorageEstimateInfo,
} from './types';

const DB_NAME = 'seanic-view-offline';
const DB_VERSION = 1;
const META_OWNER_KEY = 'ownerUserId';

interface SeanicOfflineSchema extends DBSchema {
  meta: {
    key: string;
    value: string;
  };
  downloaded_issues: {
    key: string;
    value: DownloadedIssueRecord;
    indexes: { by_series: string };
  };
  downloaded_pages: {
    key: [string, number];
    value: DownloadedPageRecord;
    indexes: { by_issue: string };
  };
  pending_progress_queue: {
    key: string;
    value: PendingProgressRecord;
  };
}

let dbPromise: Promise<IDBPDatabase<SeanicOfflineSchema>> | null = null;

function hasIndexedDb(): boolean {
  return typeof indexedDB !== 'undefined';
}

async function getDb(): Promise<IDBPDatabase<SeanicOfflineSchema> | null> {
  if (!hasIndexedDb()) return null;
  if (!dbPromise) {
    dbPromise = openDB<SeanicOfflineSchema>(DB_NAME, DB_VERSION, {
      upgrade(db) {
        if (!db.objectStoreNames.contains('meta')) {
          db.createObjectStore('meta');
        }
        if (!db.objectStoreNames.contains('downloaded_issues')) {
          const issuesStore = db.createObjectStore('downloaded_issues', { keyPath: 'issueId' });
          issuesStore.createIndex('by_series', 'seriesId');
        }
        if (!db.objectStoreNames.contains('downloaded_pages')) {
          const pagesStore = db.createObjectStore('downloaded_pages', {
            keyPath: ['issueId', 'pageIndex'],
          });
          pagesStore.createIndex('by_issue', 'issueId');
        }
        if (!db.objectStoreNames.contains('pending_progress_queue')) {
          db.createObjectStore('pending_progress_queue', { keyPath: 'issueId' });
        }
      },
    }).catch((err) => {
      dbPromise = null;
      console.warn('[offline] Failed to open IndexedDB:', err);
      return Promise.reject(err);
    });
  }
  try {
    return await dbPromise;
  } catch {
    return null;
  }
}

/**
 * Ensures the offline IndexedDB belongs strictly to `userId`.
 * If a DIFFERENT user previously owned the database, all stores are wiped immediately.
 * Does NOT wipe when the same user re-authenticates after an expired session.
 */
export async function ensureOfflineOwner(userId: string): Promise<{ wiped: boolean }> {
  const db = await getDb();
  if (!db) return { wiped: false };

  const currentOwner = await db.get('meta', META_OWNER_KEY);
  if (currentOwner && currentOwner !== userId) {
    const tx = db.transaction(
      ['meta', 'downloaded_issues', 'downloaded_pages', 'pending_progress_queue'],
      'readwrite'
    );
    await Promise.all([
      tx.objectStore('downloaded_issues').clear(),
      tx.objectStore('downloaded_pages').clear(),
      tx.objectStore('pending_progress_queue').clear(),
      tx.objectStore('meta').put(userId, META_OWNER_KEY),
    ]);
    await tx.done;
    return { wiped: true };
  }

  if (!currentOwner) {
    await db.put('meta', userId, META_OWNER_KEY);
  }
  return { wiped: false };
}

/**
 * Clears all offline stores (called strictly on explicit logout or user switch).
 */
export async function clearAllOfflineData(): Promise<void> {
  const db = await getDb();
  if (!db) return;
  const tx = db.transaction(
    ['meta', 'downloaded_issues', 'downloaded_pages', 'pending_progress_queue'],
    'readwrite'
  );
  await Promise.all([
    tx.objectStore('meta').clear(),
    tx.objectStore('downloaded_issues').clear(),
    tx.objectStore('downloaded_pages').clear(),
    tx.objectStore('pending_progress_queue').clear(),
  ]);
  await tx.done;
}

/**
 * Clears only downloaded issues & pages (preserving pending_progress_queue so
 * unsynced offline reading progress is never lost).
 */
export async function clearDownloadedComicsOnly(): Promise<void> {
  const db = await getDb();
  if (!db) return;
  const tx = db.transaction(['downloaded_issues', 'downloaded_pages'], 'readwrite');
  await Promise.all([
    tx.objectStore('downloaded_issues').clear(),
    tx.objectStore('downloaded_pages').clear(),
  ]);
  await tx.done;
}

export async function getAllDownloadedIssues(): Promise<DownloadedIssueRecord[]> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.getAll('downloaded_issues');
  return rows.sort((a, b) => b.downloadedAt - a.downloadedAt);
}

export async function getDownloadedIssue(issueId: string): Promise<DownloadedIssueRecord | null> {
  const db = await getDb();
  if (!db) return null;
  return (await db.get('downloaded_issues', issueId)) ?? null;
}

export async function getDownloadedPage(
  issueId: string,
  pageIndex: number
): Promise<DownloadedPageRecord | null> {
  const db = await getDb();
  if (!db) return null;
  return (await db.get('downloaded_pages', [issueId, pageIndex])) ?? null;
}

export async function putDownloadedPage(record: DownloadedPageRecord): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error('Offline storage is unavailable in this browser.');
  await db.put('downloaded_pages', record);
}

export async function putDownloadedIssue(record: DownloadedIssueRecord): Promise<void> {
  const db = await getDb();
  if (!db) throw new Error('Offline storage is unavailable in this browser.');
  await db.put('downloaded_issues', record);
}

export async function saveDownloadedPagePanels(
  issueId: string,
  pageIndex: number,
  panels: PanelBox[]
): Promise<void> {
  const db = await getDb();
  if (!db) return;
  const existing = await db.get('downloaded_pages', [issueId, pageIndex]);
  if (!existing) return;
  await db.put('downloaded_pages', { ...existing, panels });
}

/**
 * Deletes an issue and all its cached page blobs without touching pending_progress_queue.
 */
export async function deleteDownloadedIssue(issueId: string): Promise<void> {
  const db = await getDb();
  if (!db) return;
  const tx = db.transaction(['downloaded_issues', 'downloaded_pages'], 'readwrite');
  await tx.objectStore('downloaded_issues').delete(issueId);
  const pageIndex = tx.objectStore('downloaded_pages').index('by_issue');
  let cursor = await pageIndex.openCursor(IDBKeyRange.only(issueId));
  while (cursor) {
    await cursor.delete();
    cursor = await cursor.continue();
  }
  await tx.done;
}

export async function deleteDownloadedPagesOnly(issueId: string): Promise<void> {
  const db = await getDb();
  if (!db) return;
  const tx = db.transaction('downloaded_pages', 'readwrite');
  const idx = tx.store.index('by_issue');
  let cursor = await idx.openCursor(IDBKeyRange.only(issueId));
  while (cursor) {
    await cursor.delete();
    cursor = await cursor.continue();
  }
  await tx.done;
}

export async function updateLocalIssueProgress(
  issueId: string,
  userId: string,
  update: { currentPage: number; totalPages: number; isCompleted: boolean; updatedAt: number }
): Promise<void> {
  const db = await getDb();
  if (!db) return;
  const existing = await db.get('downloaded_issues', issueId);
  if (!existing) return;
  const nextProgress: ReadingProgress = {
    id: existing.localProgress?.id ?? `local-${issueId}`,
    userId,
    issueId,
    currentPage: update.currentPage,
    totalPages: update.totalPages,
    isCompleted: Boolean(existing.localProgress?.isCompleted || update.isCompleted),
    updatedAt: update.updatedAt,
  };
  await db.put('downloaded_issues', { ...existing, localProgress: nextProgress });
}

/**
 * Coalesces an offline reading-progress update into `pending_progress_queue`.
 */
export async function enqueuePendingProgress(entry: PendingProgressRecord): Promise<void> {
  const db = await getDb();
  if (!db) return;
  const tx = db.transaction('pending_progress_queue', 'readwrite');
  const existing = await tx.store.get(entry.issueId);
  if (existing) {
    await tx.store.put({
      issueId: entry.issueId,
      currentPage: entry.currentPage,
      totalPages: Math.max(existing.totalPages, entry.totalPages),
      isCompleted: Boolean(existing.isCompleted || entry.isCompleted),
      activityDate: entry.activityDate || existing.activityDate,
      pagesViewedDelta: Math.max(0, existing.pagesViewedDelta + Math.max(0, entry.pagesViewedDelta)),
      updatedAt: Math.max(existing.updatedAt, entry.updatedAt),
    });
  } else {
    await tx.store.put({
      ...entry,
      pagesViewedDelta: Math.max(0, entry.pagesViewedDelta),
    });
  }
  await tx.done;
}

export async function getPendingProgressQueue(): Promise<PendingProgressRecord[]> {
  const db = await getDb();
  if (!db) return [];
  const rows = await db.getAll('pending_progress_queue');
  return rows.sort((a, b) => a.updatedAt - b.updatedAt);
}

export async function removePendingProgress(issueId: string): Promise<void> {
  const db = await getDb();
  if (!db) return;
  await db.delete('pending_progress_queue', issueId);
}

export async function computeStorageEstimate(
  downloads: DownloadedIssueRecord[]
): Promise<StorageEstimateInfo> {
  const usedByAppBytes = downloads.reduce((sum, item) => sum + (item.sizeBytes || 0), 0);
  if (typeof navigator === 'undefined' || !navigator.storage?.estimate) {
    return { usedByAppBytes, quotaBytes: null, usageBytes: null };
  }
  try {
    const est = await navigator.storage.estimate();
    return {
      usedByAppBytes,
      quotaBytes: typeof est.quota === 'number' ? est.quota : null,
      usageBytes: typeof est.usage === 'number' ? est.usage : null,
    };
  } catch {
    return { usedByAppBytes, quotaBytes: null, usageBytes: null };
  }
}
