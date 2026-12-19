import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { useAuth } from '../context/AuthContext';
import { api, ApiError } from '../lib/api';
import {
  clearDownloadedComicsOnly,
  computeStorageEstimate,
  deleteDownloadedIssue,
  deleteDownloadedPagesOnly,
  enqueuePendingProgress,
  ensureOfflineOwner,
  getAllDownloadedIssues,
  getPendingProgressQueue,
  putDownloadedIssue,
  putDownloadedPage,
  removePendingProgress,
  updateLocalIssueProgress,
} from './db';
import {
  readAutoRemoveOnComplete,
  readCachedReaderPreferences,
  writeAutoRemoveOnComplete,
  writeCachedReaderPreferences,
} from './storage';
import {
  MIN_FREE_QUOTA_BYTES,
  OFFLINE_PAGE_QUALITY,
  OFFLINE_PAGE_WIDTH,
  type DownloadedIssueRecord,
  type DownloadTaskState,
  type PendingProgressRecord,
  type StorageEstimateInfo,
} from './types';

interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface QueuedDownloadRequest {
  issueId: string;
  listId?: string | null;
}

interface OfflineContextValue {
  isOnline: boolean;
  downloads: DownloadedIssueRecord[];
  downloadedMap: Map<string, DownloadedIssueRecord>;
  activeTasks: Record<string, DownloadTaskState>;
  autoRemoveOnComplete: boolean;
  setAutoRemoveOnComplete: (enabled: boolean) => void;
  pendingSyncCount: number;
  syncing: boolean;
  syncAuthRequired: boolean;
  syncError: string | null;
  storage: StorageEstimateInfo;
  canInstall: boolean;
  isInstalled: boolean;
  isIosSafari: boolean;
  promptInstall: () => Promise<boolean>;
  downloadIssue: (issueId: string, options?: { listId?: string | null }) => void;
  downloadIssues: (issueIds: string[], options?: { listId?: string | null }) => void;
  cancelDownload: (issueId: string) => void;
  dismissTaskError: (issueId: string) => void;
  removeDownload: (issueId: string) => Promise<void>;
  clearAllDownloads: () => Promise<void>;
  recordLocalProgress: (
    issueId: string,
    update: { currentPage: number; totalPages: number; isCompleted: boolean }
  ) => Promise<void>;
  queueOfflineProgress: (entry: PendingProgressRecord) => Promise<void>;
  syncPendingProgress: () => Promise<void>;
  refreshDownloads: () => Promise<void>;
}

const MAX_CONCURRENT_PAGES = 2;
const MAX_DELTA_PER_REQUEST = 50;

const OfflineContext = createContext<OfflineContextValue | null>(null);

function detectIsStandalone(): boolean {
  if (typeof window === 'undefined') return false;
  return (
    window.matchMedia?.('(display-mode: standalone)').matches === true ||
    (window.navigator as Navigator & { standalone?: boolean }).standalone === true
  );
}

function detectIsIosSafari(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent;
  const isIos =
    /iPad|iPhone|iPod/.test(ua) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const isWebKit = /WebKit/i.test(ua);
  const isOtherBrowser = /CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua);
  return isIos && isWebKit && !isOtherBrowser;
}

function isQuotaError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  const name = (err as { name?: string }).name;
  return name === 'QuotaExceededError' || name === 'NS_ERROR_DOM_QUOTA_REACHED';
}

export function OfflineProvider({ children }: { children: ReactNode }) {
  const { user, isOfflineSession } = useAuth();
  const userRef = useRef(user);
  userRef.current = user;

  const [isOnline, setIsOnline] = useState(() =>
    typeof navigator !== 'undefined' ? navigator.onLine : true
  );
  const isOnlineRef = useRef(isOnline);
  isOnlineRef.current = isOnline;

  const [downloads, setDownloads] = useState<DownloadedIssueRecord[]>([]);
  const downloadsRef = useRef(downloads);
  downloadsRef.current = downloads;

  const [activeTasks, setActiveTasks] = useState<Record<string, DownloadTaskState>>({});
  const [autoRemoveOnComplete, setAutoRemoveState] = useState<boolean>(() =>
    readAutoRemoveOnComplete()
  );
  const [pendingSyncCount, setPendingSyncCount] = useState(0);
  const [syncing, setSyncing] = useState(false);
  const [syncAuthRequired, setSyncAuthRequired] = useState(false);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [storage, setStorage] = useState<StorageEstimateInfo>({
    usedByAppBytes: 0,
    quotaBytes: null,
    usageBytes: null,
  });

  // PWA install prompt capture (captured globally so it's never missed before visiting /account)
  const [deferredPrompt, setDeferredPrompt] = useState<BeforeInstallPromptEvent | null>(null);
  const [isInstalled, setIsInstalled] = useState<boolean>(() => detectIsStandalone());
  const isIosSafari = useMemo(() => detectIsIosSafari(), []);

  useEffect(() => {
    const onBeforeInstall = (e: Event) => {
      e.preventDefault();
      setDeferredPrompt(e as BeforeInstallPromptEvent);
    };
    const onInstalled = () => {
      setDeferredPrompt(null);
      setIsInstalled(true);
    };
    window.addEventListener('beforeinstallprompt', onBeforeInstall);
    window.addEventListener('appinstalled', onInstalled);
    return () => {
      window.removeEventListener('beforeinstallprompt', onBeforeInstall);
      window.removeEventListener('appinstalled', onInstalled);
    };
  }, []);

  const promptInstall = useCallback(async (): Promise<boolean> => {
    if (!deferredPrompt) return false;
    try {
      await deferredPrompt.prompt();
      const choice = await deferredPrompt.userChoice;
      if (choice.outcome === 'accepted') {
        setDeferredPrompt(null);
        setIsInstalled(true);
        return true;
      }
      return false;
    } catch {
      return false;
    }
  }, [deferredPrompt]);

  const queueRef = useRef<QueuedDownloadRequest[]>([]);
  const processingRef = useRef(false);
  const controllersRef = useRef<Map<string, AbortController>>(new Map());
  const cancelledRef = useRef<Set<string>>(new Set());
  const syncingRef = useRef(false);
  const countDirtyRef = useRef(false);

  const reportOfflineCount = useCallback(async (count: number) => {
    if (!userRef.current || !isOnlineRef.current) {
      countDirtyRef.current = true;
      return;
    }
    try {
      await api.account.updateOfflineDownloadsCount(Math.max(0, Math.min(10000, count)));
      countDirtyRef.current = false;
    } catch {
      countDirtyRef.current = true;
    }
  }, []);

  const refreshDownloads = useCallback(async () => {
    if (!userRef.current) {
      setDownloads([]);
      setPendingSyncCount(0);
      setStorage({ usedByAppBytes: 0, quotaBytes: null, usageBytes: null });
      return;
    }
    const [list, queue] = await Promise.all([
      getAllDownloadedIssues(),
      getPendingProgressQueue(),
    ]);
    const est = await computeStorageEstimate(list);
    setDownloads(list);
    setPendingSyncCount(queue.length);
    setStorage(est);
  }, []);

  const syncPendingProgress = useCallback(async () => {
    if (syncingRef.current || !userRef.current || !isOnlineRef.current) return;
    syncingRef.current = true;
    setSyncing(true);
    setSyncError(null);

    try {
      const queue = await getPendingProgressQueue();
      if (queue.length > 0) {
        for (const item of queue) {
          let remaining = Math.max(0, Math.trunc(item.pagesViewedDelta));
          try {
            // Chunk pagesViewedDelta to respect UpdateProgressRequestSchema max(50)
            while (remaining > MAX_DELTA_PER_REQUEST) {
              await api.reader.saveProgress(item.issueId, {
                currentPage: item.currentPage,
                totalPages: item.totalPages,
                isCompleted: false,
                activityDate: item.activityDate,
                pagesViewedDelta: MAX_DELTA_PER_REQUEST,
              });
              remaining -= MAX_DELTA_PER_REQUEST;
              await removePendingProgress(item.issueId);
              await enqueuePendingProgress({ ...item, pagesViewedDelta: remaining });
            }

            await api.reader.saveProgress(item.issueId, {
              currentPage: item.currentPage,
              totalPages: item.totalPages,
              isCompleted: item.isCompleted ? true : undefined,
              activityDate: item.activityDate,
              pagesViewedDelta: remaining,
            });
            await removePendingProgress(item.issueId);
          } catch (err) {
            if (err instanceof ApiError) {
              if (err.status === 401 || err.status === 403) {
                setSyncAuthRequired(true);
                setSyncError('Sign in again to sync your offline reading progress.');
                break;
              }
              if (err.status === 404) {
                // Issue removed on server while offline — drop stale queue item
                await removePendingProgress(item.issueId);
                continue;
              }
              setSyncError(err.message);
              break;
            }
            // Network error — keep queued and retry when back online
            setSyncError('Connection lost while syncing. Will retry automatically.');
            break;
          }
        }
      }

      const afterQueue = await getPendingProgressQueue();
      setPendingSyncCount(afterQueue.length);
      if (afterQueue.length === 0) {
        setSyncAuthRequired(false);
      }

      if (countDirtyRef.current && userRef.current) {
        const list = await getAllDownloadedIssues();
        await reportOfflineCount(list.length);
      }
    } finally {
      syncingRef.current = false;
      setSyncing(false);
    }
  }, [reportOfflineCount]);

  // Track online/offline state and replay queued progress on reconnect
  useEffect(() => {
    const handleOnline = () => {
      setIsOnline(true);
      isOnlineRef.current = true;
      void syncPendingProgress();
    };
    const handleOffline = () => {
      setIsOnline(false);
      isOnlineRef.current = false;
    };
    window.addEventListener('online', handleOnline);
    window.addEventListener('offline', handleOffline);
    return () => {
      window.removeEventListener('online', handleOnline);
      window.removeEventListener('offline', handleOffline);
    };
  }, [syncPendingProgress]);

  // Hydrate offline store whenever the active user changes (or comes online from an offline session)
  useEffect(() => {
    let active = true;
    const init = async () => {
      if (!user) {
        // Cancel any in-flight downloads in memory without wiping IDB
        // (explicit logout already cleared IDB; expired 401 keeps IDB intact).
        queueRef.current = [];
        for (const ctrl of controllersRef.current.values()) ctrl.abort();
        controllersRef.current.clear();
        setActiveTasks({});
        setDownloads([]);
        setPendingSyncCount(0);
        setStorage({ usedByAppBytes: 0, quotaBytes: null, usageBytes: null });
        return;
      }

      await ensureOfflineOwner(user.id);
      if (!active) return;
      await refreshDownloads();
      if (!active) return;

      if (!isOfflineSession && isOnlineRef.current) {
        setSyncAuthRequired(false);
        void syncPendingProgress();
        const list = await getAllDownloadedIssues();
        if (active) {
          void reportOfflineCount(list.length);
        }
      }
    };
    void init();
    return () => {
      active = false;
    };
  }, [user?.id, isOfflineSession, refreshDownloads, syncPendingProgress, reportOfflineCount]);

  const setAutoRemoveOnComplete = useCallback((enabled: boolean) => {
    setAutoRemoveState(enabled);
    writeAutoRemoveOnComplete(enabled);
  }, []);

  const runSingleDownload = useCallback(
    async (req: QueuedDownloadRequest) => {
      const activeUser = userRef.current;
      if (!activeUser) return;
      const { issueId, listId } = req;

      if (cancelledRef.current.has(issueId)) {
        cancelledRef.current.delete(issueId);
        return;
      }

      const controller = new AbortController();
      controllersRef.current.set(issueId, controller);

      setActiveTasks((prev) => ({
        ...prev,
        [issueId]: { issueId, status: 'downloading', completedPages: 0, totalPages: 0 },
      }));

      try {
        // Pre-flight quota check
        if (typeof navigator !== 'undefined' && navigator.storage?.estimate) {
          const est = await navigator.storage.estimate().catch(() => null);
          if (
            est &&
            typeof est.quota === 'number' &&
            typeof est.usage === 'number' &&
            est.quota > 0 &&
            est.quota - est.usage < MIN_FREE_QUOTA_BYTES
          ) {
            throw new Error('Low device storage (under 30 MB free). Remove older downloads first.');
          }
        }

        // Resolve user's autoTrim setting (mirroring to localStorage if fetched)
        let trim = false;
        const cachedPrefs = readCachedReaderPreferences(activeUser.id);
        if (cachedPrefs) {
          trim = cachedPrefs.autoTrim;
        } else {
          try {
            const prefRes = await api.reader.getPreferences();
            trim = prefRes.preferences.autoTrim;
            writeCachedReaderPreferences(activeUser.id, prefRes.preferences);
          } catch {
            trim = false;
          }
        }

        const manifest = await api.reader.getManifest(issueId, listId);
        if (controller.signal.aborted) throw new DOMException('Aborted', 'AbortError');

        const totalPages = manifest.pages.length;
        setActiveTasks((prev) => ({
          ...prev,
          [issueId]: { issueId, status: 'downloading', completedPages: 0, totalPages },
        }));

        // Fetch cover thumbnail (non-fatal if unavailable)
        let coverBlob: Blob | null = null;
        try {
          const coverRes = await fetch(api.media.coverUrl(issueId), {
            credentials: 'include',
            signal: controller.signal,
          });
          if (coverRes.ok) {
            coverBlob = await coverRes.blob();
          }
        } catch (err) {
          if (controller.signal.aborted) throw err;
          coverBlob = null;
        }

        let completedPages = 0;
        let totalSizeBytes = coverBlob?.size ?? 0;
        let nextCursor = 0;

        const worker = async () => {
          while (true) {
            if (controller.signal.aborted) return;
            const slot = nextCursor;
            nextCursor += 1;
            if (slot >= totalPages) return;

            const page = manifest.pages[slot]!;
            const url = api.media.pageUrl(
              issueId,
              page.index,
              OFFLINE_PAGE_WIDTH,
              OFFLINE_PAGE_QUALITY,
              trim
            );
            const res = await fetch(url, {
              credentials: 'include',
              signal: controller.signal,
            });
            if (!res.ok) {
              throw new Error(`Failed to fetch page ${page.index + 1} (HTTP ${res.status})`);
            }
            const blob = await res.blob();
            if (controller.signal.aborted) return;

            await putDownloadedPage({
              issueId,
              pageIndex: page.index,
              blob,
              sizeBytes: blob.size,
              panels: null,
            });

            completedPages += 1;
            totalSizeBytes += blob.size;
            setActiveTasks((prev) => ({
              ...prev,
              [issueId]: { issueId, status: 'downloading', completedPages, totalPages },
            }));
          }
        };

        const workerCount = Math.min(MAX_CONCURRENT_PAGES, Math.max(1, totalPages));
        await Promise.all(Array.from({ length: workerCount }, () => worker()));

        if (controller.signal.aborted || userRef.current?.id !== activeUser.id) {
          await deleteDownloadedPagesOnly(issueId);
          return;
        }

        const record: DownloadedIssueRecord = {
          issueId,
          userId: activeUser.id,
          seriesId: manifest.series.id,
          seriesTitle: manifest.series.title,
          mediaType: manifest.series.mediaType,
          issue: manifest.issue,
          series: manifest.series,
          manifest: {
            prevIssueId: manifest.prevIssueId,
            nextIssueId: manifest.nextIssueId,
            readingList: manifest.readingList ?? null,
            pages: manifest.pages,
          },
          coverBlob,
          sizeBytes: totalSizeBytes,
          pageCount: totalPages,
          downloadedAt: Date.now(),
          width: OFFLINE_PAGE_WIDTH,
          quality: OFFLINE_PAGE_QUALITY,
          trim,
          localProgress: manifest.progress,
        };

        await putDownloadedIssue(record);
        setActiveTasks((prev) => {
          const next = { ...prev };
          delete next[issueId];
          return next;
        });

        const updatedList = await getAllDownloadedIssues();
        const est = await computeStorageEstimate(updatedList);
        setDownloads(updatedList);
        setStorage(est);
        void reportOfflineCount(updatedList.length);
      } catch (err) {
        await deleteDownloadedPagesOnly(issueId).catch(() => undefined);
        if (controller.signal.aborted || cancelledRef.current.has(issueId)) {
          cancelledRef.current.delete(issueId);
          setActiveTasks((prev) => {
            const next = { ...prev };
            delete next[issueId];
            return next;
          });
          return;
        }

        const message = isQuotaError(err)
          ? 'Device storage is full — remove some downloads to free space.'
          : err instanceof Error
            ? err.message
            : 'Download failed';

        setActiveTasks((prev) => ({
          ...prev,
          [issueId]: { issueId, status: 'error', completedPages: 0, totalPages: 0, error: message },
        }));
      } finally {
        controllersRef.current.delete(issueId);
      }
    },
    [reportOfflineCount]
  );

  const processQueue = useCallback(async () => {
    if (processingRef.current) return;
    processingRef.current = true;
    try {
      while (queueRef.current.length > 0) {
        if (!userRef.current) {
          queueRef.current = [];
          break;
        }
        const nextReq = queueRef.current.shift()!;
        await runSingleDownload(nextReq);
      }
    } finally {
      processingRef.current = false;
    }
  }, [runSingleDownload]);

  const downloadIssues = useCallback(
    (issueIds: string[], options?: { listId?: string | null }) => {
      if (!userRef.current || issueIds.length === 0) return;
      const existingIds = new Set(downloadsRef.current.map((d) => d.issueId));
      const queuedIds = new Set(queueRef.current.map((q) => q.issueId));
      const runningIds = new Set(controllersRef.current.keys());

      const toAdd: QueuedDownloadRequest[] = [];
      for (const id of issueIds) {
        if (!id || existingIds.has(id) || queuedIds.has(id) || runningIds.has(id)) continue;
        queuedIds.add(id);
        cancelledRef.current.delete(id);
        toAdd.push({ issueId: id, listId: options?.listId ?? null });
      }
      if (toAdd.length === 0) return;

      queueRef.current.push(...toAdd);
      setActiveTasks((prev) => {
        const next = { ...prev };
        for (const item of toAdd) {
          next[item.issueId] = {
            issueId: item.issueId,
            status: 'queued',
            completedPages: 0,
            totalPages: 0,
          };
        }
        return next;
      });
      void processQueue();
    },
    [processQueue]
  );

  const downloadIssue = useCallback(
    (issueId: string, options?: { listId?: string | null }) => {
      downloadIssues([issueId], options);
    },
    [downloadIssues]
  );

  const cancelDownload = useCallback((issueId: string) => {
    cancelledRef.current.add(issueId);
    queueRef.current = queueRef.current.filter((q) => q.issueId !== issueId);
    const ctrl = controllersRef.current.get(issueId);
    if (ctrl) {
      ctrl.abort();
    } else {
      setActiveTasks((prev) => {
        const next = { ...prev };
        delete next[issueId];
        return next;
      });
    }
  }, []);

  const dismissTaskError = useCallback((issueId: string) => {
    setActiveTasks((prev) => {
      if (prev[issueId]?.status !== 'error') return prev;
      const next = { ...prev };
      delete next[issueId];
      return next;
    });
  }, []);

  const removeDownload = useCallback(
    async (issueId: string) => {
      // Never touches pending_progress_queue (Safeguard 1)
      await deleteDownloadedIssue(issueId);
      const list = await getAllDownloadedIssues();
      const est = await computeStorageEstimate(list);
      setDownloads(list);
      setStorage(est);
      void reportOfflineCount(list.length);
    },
    [reportOfflineCount]
  );

  const clearAllDownloads = useCallback(async () => {
    queueRef.current = [];
    for (const ctrl of controllersRef.current.values()) ctrl.abort();
    controllersRef.current.clear();
    setActiveTasks({});
    await clearDownloadedComicsOnly();
    const est = await computeStorageEstimate([]);
    setDownloads([]);
    setStorage(est);
    void reportOfflineCount(0);
  }, [reportOfflineCount]);

  const recordLocalProgress = useCallback(
    async (
      issueId: string,
      update: { currentPage: number; totalPages: number; isCompleted: boolean }
    ) => {
      const uid = userRef.current?.id;
      if (!uid) return;
      await updateLocalIssueProgress(issueId, uid, { ...update, updatedAt: Date.now() });
      setDownloads((prev) =>
        prev.map((d) =>
          d.issueId === issueId
            ? {
                ...d,
                localProgress: {
                  id: d.localProgress?.id ?? `local-${issueId}`,
                  userId: uid,
                  issueId,
                  currentPage: update.currentPage,
                  totalPages: update.totalPages,
                  isCompleted: Boolean(d.localProgress?.isCompleted || update.isCompleted),
                  updatedAt: Date.now(),
                },
              }
            : d
        )
      );
    },
    []
  );

  const queueOfflineProgress = useCallback(async (entry: PendingProgressRecord) => {
    await enqueuePendingProgress(entry);
    const uid = userRef.current?.id;
    if (uid) {
      await updateLocalIssueProgress(entry.issueId, uid, {
        currentPage: entry.currentPage,
        totalPages: entry.totalPages,
        isCompleted: entry.isCompleted,
        updatedAt: entry.updatedAt,
      });
    }
    const queue = await getPendingProgressQueue();
    setPendingSyncCount(queue.length);
  }, []);

  const downloadedMap = useMemo(
    () => new Map(downloads.map((d) => [d.issueId, d])),
    [downloads]
  );

  return (
    <OfflineContext.Provider
      value={{
        isOnline,
        downloads,
        downloadedMap,
        activeTasks,
        autoRemoveOnComplete,
        setAutoRemoveOnComplete,
        pendingSyncCount,
        syncing,
        syncAuthRequired,
        syncError,
        storage,
        canInstall: Boolean(deferredPrompt) && !isInstalled,
        isInstalled,
        isIosSafari,
        promptInstall,
        downloadIssue,
        downloadIssues,
        cancelDownload,
        dismissTaskError,
        removeDownload,
        clearAllDownloads,
        recordLocalProgress,
        queueOfflineProgress,
        syncPendingProgress,
        refreshDownloads,
      }}
    >
      {children}
    </OfflineContext.Provider>
  );
}

export function useOffline(): OfflineContextValue {
  const ctx = useContext(OfflineContext);
  if (!ctx) {
    throw new Error('useOffline must be used inside OfflineProvider');
  }
  return ctx;
}
