import { AlertCircle, Loader2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  DEFAULT_READER_PREFERENCES,
  type Bookmark,
  type IssueManifestResponse,
  type ManifestPage,
  type PanelBox,
  type ReaderPreferences,
  type ReadingMode,
} from '@seanic-view/shared';
import { useAuth } from '../context/AuthContext';
import { api, ApiError, getLocalActivityDate } from '../lib/api';
import {
  getDownloadedIssue,
  getDownloadedPage,
  readCachedReaderPreferences,
  readCachedReaderPreferencesEntry,
  saveDownloadedPagePanels,
  useOffline,
  writeCachedReaderPreferences,
} from '../offline';
import { EndOfIssueCard } from '../reader/components/EndOfIssueCard';
import { FitZoomViewport } from '../reader/components/FitZoomViewport';
import { ReaderHud } from '../reader/components/ReaderHud';
import { ReaderSettingsDrawer } from '../reader/components/ReaderSettingsDrawer';
import { SmartPanelViewport, type SmartPanelHandle } from '../reader/components/SmartPanelViewport';
import { ThumbnailFilmstrip } from '../reader/components/ThumbnailFilmstrip';
import { VerticalScrollViewport } from '../reader/components/VerticalScrollViewport';
import { buildImageFilterCss, getBackdropMeta, ScanFilterSvgDefs } from '../reader/filterStyles';
import {
  buildReadingSpreads,
  findSpreadIndexForPage,
  formatSpreadLabel,
  getHighestPageIndex,
  resolveEffectiveDoublePage,
} from '../reader/spreadEngine';

const HUD_AUTO_HIDE_MS = 3500;
const PROGRESS_DEBOUNCE_MS = 600;
const PREFS_DEBOUNCE_MS = 150;

function pickFetchWidth(viewportWidth: number): number {
  if (viewportWidth < 640) return 1200;
  if (viewportWidth < 1280) return 1600;
  return 2000;
}

function snapToNearestVisiblePage(rawIdx: number, visible: ManifestPage[]): number {
  if (visible.length === 0) return 0;
  if (visible.some((p) => p.index === rawIdx)) return rawIdx;
  const after = visible.find((p) => p.index > rawIdx);
  if (after) return after.index;
  return visible[visible.length - 1]!.index;
}

export function ReaderPage() {
  const { issueId } = useParams<{ issueId: string }>();
  const [searchParams] = useSearchParams();
  const listId = searchParams.get('listId');
  const navigate = useNavigate();
  const { user } = useAuth();
  const {
    isOnline,
    autoRemoveOnComplete,
    recordLocalProgress,
    queueOfflineProgress,
    removeDownload,
  } = useOffline();

  const userIdRef = useRef<string | null>(user?.id ?? null);
  userIdRef.current = user?.id ?? null;
  const isOnlineRef = useRef<boolean>(isOnline);
  isOnlineRef.current = isOnline;
  const autoRemoveRef = useRef<boolean>(autoRemoveOnComplete);
  autoRemoveRef.current = autoRemoveOnComplete;
  const removeDownloadRef = useRef(removeDownload);
  removeDownloadRef.current = removeDownload;

  const buildIssueUrl = useCallback(
    (targetIssueId: string) =>
      listId
        ? `/read/${encodeURIComponent(targetIssueId)}?listId=${encodeURIComponent(listId)}`
        : `/read/${encodeURIComponent(targetIssueId)}`,
    [listId]
  );

  const [manifest, setManifest] = useState<IssueManifestResponse | null>(null);
  const [isOfflineBacked, setIsOfflineBacked] = useState(false);
  const isOfflineBackedRef = useRef(false);
  isOfflineBackedRef.current = isOfflineBacked;
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [prefs, setPrefs] = useState<ReaderPreferences>(
    () => readCachedReaderPreferences(user?.id) ?? DEFAULT_READER_PREFERENCES
  );
  const prefsRef = useRef<ReaderPreferences>(prefs);
  prefsRef.current = prefs;
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  const [prefsSaveStatus, setPrefsSaveStatus] = useState<'idle' | 'saving' | 'saved' | 'offline'>('idle');
  const skipCreditPagesRef = useRef<boolean>(prefs.skipCreditPages);
  skipCreditPagesRef.current = prefs.skipCreditPages;

  // Separate ObjectURL pools so closing the filmstrip immediately frees thumbnail memory on iOS Safari
  const activeBlobUrlsRef = useRef<Map<number, string>>(new Map());
  const [activeBlobUrls, setActiveBlobUrls] = useState<Record<number, string>>({});
  const filmstripBlobUrlsRef = useRef<Map<number, string>>(new Map());
  const [filmstripBlobUrls, setFilmstripBlobUrls] = useState<Record<number, string>>({});
  const shouldAutoRemoveIssueRef = useRef<string | null>(null);

  const [currentPage, setCurrentPage] = useState(0);
  const currentPageRef = useRef(currentPage);
  currentPageRef.current = currentPage;
  const [turnState, setTurnState] = useState<{ dir: 'next' | 'prev' | null; token: number }>({
    dir: null,
    token: 0,
  });
  const [panelEnterFrom, setPanelEnterFrom] = useState<'start' | 'end'>('start');
  const [panelStepHint, setPanelStepHint] = useState<string | null>(null);
  const [scrollJump, setScrollJump] = useState<{ pageIndex: number; token: number } | null>(null);

  const [bookmarks, setBookmarks] = useState<Bookmark[]>([]);
  const [hudVisible, setHudVisible] = useState(true);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [filmstripOpen, setFilmstripOpen] = useState(false);
  const [showEndCard, setShowEndCard] = useState(false);
  const [isFullscreen, setIsFullscreen] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 1280,
    h: typeof window !== 'undefined' ? window.innerHeight : 800,
  }));

  const smartPanelRef = useRef<SmartPanelHandle | null>(null);
  const toastTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const hudTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prefsSaveTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prefsBadgeTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const localPrefsRevisionRef = useRef<number>(0);
  const lastFlushedRevisionRef = useRef<number>(0);
  const isMountedRef = useRef<boolean>(true);

  // Progress & session-unique activity refs (Safeguards 2 & 3)
  const visitedPagesRef = useRef<Set<number>>(new Set());
  const pendingDeltaRef = useRef<number>(0);
  const isScrubbingRef = useRef<boolean>(false);
  const progressTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const lastSavedRef = useRef<{
    issueId: string;
    currentPage: number;
    isCompleted: boolean;
    dirty: boolean;
  }>({
    issueId: '',
    currentPage: -1,
    isCompleted: false,
    dirty: false,
  });
  const latestProgressRef = useRef<{
    issueId: string;
    currentPage: number;
    totalPages: number;
    isCompleted: boolean;
  } | null>(null);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    toastTimerRef.current = setTimeout(() => setToast(null), 1700);
  }, []);

  // Track viewport size for responsive double-page auto fallback & image fetch width
  useEffect(() => {
    const onResize = () => setViewport({ w: window.innerWidth, h: window.innerHeight });
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    const onFsChange = () => setIsFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener('fullscreenchange', onFsChange);
    return () => document.removeEventListener('fullscreenchange', onFsChange);
  }, []);

  // Reliable progress flush helper (queues into IndexedDB when offline or network fails)
  const flushProgress = useCallback(
    async (useKeepalive = false): Promise<void> => {
      if (progressTimerRef.current) {
        clearTimeout(progressTimerRef.current);
        progressTimerRef.current = null;
      }

      const latest = latestProgressRef.current;
      if (!latest || !latest.issueId || latest.totalPages <= 0) return;

      const delta = pendingDeltaRef.current;
      const isDirty =
        lastSavedRef.current.issueId !== latest.issueId ||
        lastSavedRef.current.currentPage !== latest.currentPage ||
        (latest.isCompleted && !lastSavedRef.current.isCompleted) ||
        delta > 0;

      if (!isDirty) return;

      pendingDeltaRef.current = 0;
      const prevSaved = { ...lastSavedRef.current };
      const effectiveCompleted =
        lastSavedRef.current.issueId === latest.issueId
          ? lastSavedRef.current.isCompleted || latest.isCompleted
          : latest.isCompleted;
      lastSavedRef.current = {
        issueId: latest.issueId,
        currentPage: latest.currentPage,
        isCompleted: effectiveCompleted,
        dirty: false,
      };

      const activityDate = getLocalActivityDate();
      const payload = {
        currentPage: latest.currentPage,
        totalPages: latest.totalPages,
        isCompleted: latest.isCompleted ? true : undefined,
        activityDate,
        pagesViewedDelta: delta,
      };

      if (isOfflineBackedRef.current) {
        await recordLocalProgress(latest.issueId, {
          currentPage: latest.currentPage,
          totalPages: latest.totalPages,
          isCompleted: Boolean(effectiveCompleted),
        }).catch(() => undefined);
      }

      if (!isOnlineRef.current) {
        await queueOfflineProgress({
          issueId: latest.issueId,
          currentPage: latest.currentPage,
          totalPages: latest.totalPages,
          isCompleted: Boolean(effectiveCompleted),
          activityDate,
          pagesViewedDelta: delta,
          updatedAt: Date.now(),
        });
        return;
      }

      try {
        await api.reader.saveProgress(latest.issueId, payload, { keepalive: useKeepalive });
      } catch (err) {
        const isClientReject = err instanceof ApiError && err.status >= 400 && err.status < 500 && err.status !== 401;
        if (!isClientReject) {
          await queueOfflineProgress({
            issueId: latest.issueId,
            currentPage: latest.currentPage,
            totalPages: latest.totalPages,
            isCompleted: Boolean(effectiveCompleted),
            activityDate,
            pagesViewedDelta: delta,
            updatedAt: Date.now(),
          });
        } else if (latestProgressRef.current?.issueId === latest.issueId) {
          pendingDeltaRef.current += delta;
          lastSavedRef.current = { ...prevSaved, dirty: true };
        }
      }
    },
    [recordLocalProgress, queueOfflineProgress]
  );

  // Flush progress BEFORE deleting a completed downloaded issue when auto-remove is enabled (Safeguard 1)
  const finalizePreviousIssue = useCallback(
    async (leavingIssueId?: string) => {
      const toRemove = shouldAutoRemoveIssueRef.current;
      if (toRemove && (!leavingIssueId || toRemove === leavingIssueId)) {
        shouldAutoRemoveIssueRef.current = null;
        try {
          await flushProgress(true);
        } finally {
          await removeDownloadRef.current(toRemove).catch(() => undefined);
        }
        return;
      }
      await flushProgress(true);
    },
    [flushProgress]
  );

  // Full-snapshot preference flush with revision dedup (Safeguard 1):
  // guarantees the latest edit reaches SQLite without firing duplicate keepalive PUTs on rapid exit.
  const flushPreferences = useCallback(async (useKeepalive = false): Promise<void> => {
    if (prefsSaveTimerRef.current) {
      clearTimeout(prefsSaveTimerRef.current);
      prefsSaveTimerRef.current = null;
    }

    const targetRev = localPrefsRevisionRef.current;
    if (targetRev <= lastFlushedRevisionRef.current) return;

    const snapshot = prefsRef.current;
    const uid = userIdRef.current;
    if (uid) {
      writeCachedReaderPreferences(uid, snapshot, true);
    }

    if (!isOnlineRef.current) {
      if (isMountedRef.current) setPrefsSaveStatus('offline');
      return;
    }

    const prevFlushedRev = lastFlushedRevisionRef.current;
    lastFlushedRevisionRef.current = targetRev;

    try {
      await api.reader.savePreferences(snapshot, { keepalive: useKeepalive });
      if (uid && localPrefsRevisionRef.current === targetRev) {
        writeCachedReaderPreferences(uid, snapshot, false);
      }
      if (isMountedRef.current && localPrefsRevisionRef.current === targetRev) {
        setPrefsSaveStatus('saved');
        if (prefsBadgeTimerRef.current) clearTimeout(prefsBadgeTimerRef.current);
        prefsBadgeTimerRef.current = setTimeout(() => {
          if (isMountedRef.current) setPrefsSaveStatus('idle');
        }, 2200);
      }
    } catch {
      // Roll back flushed marker only if no newer revision has already superseded it
      if (lastFlushedRevisionRef.current === targetRev) {
        lastFlushedRevisionRef.current = prevFlushedRev;
      }
      if (isMountedRef.current) {
        setPrefsSaveStatus(isOnlineRef.current ? 'idle' : 'offline');
      }
    }
  }, []);

  // Hydrate user preferences synchronously from per-user cache, then reconcile cleanly with server
  useEffect(() => {
    const uid = user?.id ?? null;
    const cachedEntry = readCachedReaderPreferencesEntry(uid);
    if (cachedEntry && localPrefsRevisionRef.current === 0) {
      prefsRef.current = cachedEntry.preferences;
      setPrefs(cachedEntry.preferences);
      if (cachedEntry.dirty) {
        localPrefsRevisionRef.current += 1;
      }
    }

    if (!isOnlineRef.current) {
      if (cachedEntry?.dirty) setPrefsSaveStatus('offline');
      setPrefsLoaded(true);
      return;
    }

    // If local edits (or unsynced offline changes) exist, push them instead of clobbering them
    if (localPrefsRevisionRef.current > lastFlushedRevisionRef.current) {
      setPrefsLoaded(true);
      void flushPreferences(false);
      return;
    }

    let active = true;
    api.reader
      .getPreferences()
      .then((res) => {
        if (!active) return;
        // Never clobber edits the user already made while GET /api/me/preferences was in flight
        if (localPrefsRevisionRef.current === 0) {
          prefsRef.current = res.preferences;
          setPrefs(res.preferences);
          if (uid) writeCachedReaderPreferences(uid, res.preferences, false);
        }
        setPrefsLoaded(true);
      })
      .catch(() => {
        if (active) setPrefsLoaded(true);
      });
    return () => {
      active = false;
    };
  }, [user?.id, flushPreferences]);

  // Automatically push dirty offline preference edits once connectivity returns
  useEffect(() => {
    if (isOnline && localPrefsRevisionRef.current > lastFlushedRevisionRef.current) {
      void flushPreferences(false);
    }
  }, [isOnline, flushPreferences]);

  // Revoke helpers for ObjectURL pools
  const revokeAllActiveBlobs = useCallback(() => {
    for (const url of activeBlobUrlsRef.current.values()) {
      URL.revokeObjectURL(url);
    }
    activeBlobUrlsRef.current.clear();
    setActiveBlobUrls({});
  }, []);

  const revokeAllFilmstripBlobs = useCallback(() => {
    for (const url of filmstripBlobUrlsRef.current.values()) {
      URL.revokeObjectURL(url);
    }
    filmstripBlobUrlsRef.current.clear();
    setFilmstripBlobUrls({});
  }, []);

  // Load manifest whenever issueId changes (preferring local IndexedDB download when present)
  useEffect(() => {
    if (!issueId) return;

    let active = true;
    setLoading(true);
    setError(null);
    setIsOfflineBacked(false);
    setShowEndCard(false);
    setFilmstripOpen(false);
    setPanelStepHint(null);
    setPanelEnterFrom('start');
    setTurnState({ dir: null, token: 0 });
    setScrollJump(null);
    setBookmarks([]);
    visitedPagesRef.current = new Set();
    pendingDeltaRef.current = 0;
    latestProgressRef.current = null;
    lastSavedRef.current = { issueId, currentPage: -1, isCompleted: false, dirty: false };
    shouldAutoRemoveIssueRef.current = null;
    revokeAllActiveBlobs();
    revokeAllFilmstripBlobs();

    const applyManifest = (res: IssueManifestResponse, offlineBacked: boolean) => {
      if (!active) return;
      setIsOfflineBacked(offlineBacked);
      setManifest(res);
      setBookmarks(res.bookmarks);
      const rawStart =
        res.progress && !res.progress.isCompleted && res.pages.length > 0
          ? Math.max(0, Math.min(res.pages.length - 1, res.progress.currentPage))
          : 0;
      const skippedCount = res.pages.filter((p) => p.isSkipped).length;
      const initialVisible =
        skipCreditPagesRef.current && skippedCount > 0 && skippedCount < res.pages.length
          ? res.pages.filter((p) => !p.isSkipped)
          : res.pages;
      setCurrentPage(snapToNearestVisiblePage(rawStart, initialVisible));
      lastSavedRef.current = {
        issueId,
        currentPage: res.progress ? res.progress.currentPage : -1,
        isCompleted: Boolean(res.progress?.isCompleted),
        dirty: false,
      };
    };

    const load = async () => {
      try {
        const downloaded = await getDownloadedIssue(issueId);
        if (!active) return;

        if (downloaded && (!userIdRef.current || downloaded.userId === userIdRef.current)) {
          const cachedManifest: IssueManifestResponse = {
            issue: downloaded.issue,
            series: downloaded.series,
            prevIssueId: downloaded.manifest.prevIssueId,
            nextIssueId: downloaded.manifest.nextIssueId,
            readingList: downloaded.manifest.readingList,
            pages: downloaded.manifest.pages,
            progress: downloaded.localProgress,
            bookmarks: [],
          };
          applyManifest(cachedManifest, true);
          setLoading(false);

          // Opportunistically refresh bookmarks (and crossover nav if listId set) while online,
          // silently degrading when offline without showing any error banner (Safeguard 1).
          if (isOnlineRef.current) {
            if (listId) {
              api.reader
                .getManifest(issueId, listId)
                .then((remote) => {
                  if (!active) return;
                  setManifest((prev) =>
                    prev
                      ? {
                          ...prev,
                          prevIssueId: remote.prevIssueId,
                          nextIssueId: remote.nextIssueId,
                          readingList: remote.readingList,
                        }
                      : prev
                  );
                  setBookmarks(remote.bookmarks);
                })
                .catch(() => undefined);
            } else {
              api.reader
                .listBookmarks(issueId)
                .then((bmRes) => {
                  if (active) setBookmarks(bmRes.bookmarks);
                })
                .catch(() => undefined);
            }
          }
          return;
        }

        if (!isOnlineRef.current) {
          throw new Error('This issue is not downloaded for offline reading.');
        }

        const remote = await api.reader.getManifest(issueId, listId);
        applyManifest(remote, false);
      } catch (err) {
        if (active) {
          setError(
            err instanceof ApiError
              ? err.message
              : err instanceof Error
                ? err.message
                : 'Failed to load issue'
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    };

    void load();

    return () => {
      active = false;
      revokeAllActiveBlobs();
      revokeAllFilmstripBlobs();
      void finalizePreviousIssue(issueId);
    };
  }, [issueId, listId, finalizePreviousIssue, revokeAllActiveBlobs, revokeAllFilmstripBlobs]);

  // Flush pending progress & preferences on visibilitychange (hidden) and pagehide
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        void flushProgress(true);
        void flushPreferences(true);
      }
    };
    const onPageHide = () => {
      void flushProgress(true);
      void flushPreferences(true);
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [flushProgress, flushPreferences]);

  // Flush pending preference edits and clean up timers on unmount
  useEffect(() => {
    isMountedRef.current = true;
    return () => {
      isMountedRef.current = false;
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (hudTimerRef.current) clearTimeout(hudTimerRef.current);
      if (prefsBadgeTimerRef.current) clearTimeout(prefsBadgeTimerRef.current);
      void flushPreferences(true);
    };
  }, [flushPreferences]);

  const updatePrefs = useCallback(
    (patch: Partial<ReaderPreferences>) => {
      const next: ReaderPreferences = { ...prefsRef.current, ...patch };
      prefsRef.current = next;
      setPrefs(next);

      // Write synchronously to per-user localStorage immediately — never wait for debounce
      if (userIdRef.current) {
        writeCachedReaderPreferences(userIdRef.current, next, true);
      }

      localPrefsRevisionRef.current += 1;

      if (!isOnlineRef.current) {
        setPrefsSaveStatus('offline');
        return;
      }

      setPrefsSaveStatus('saving');
      if (prefsSaveTimerRef.current) clearTimeout(prefsSaveTimerRef.current);
      prefsSaveTimerRef.current = setTimeout(() => {
        void flushPreferences(false);
      }, PREFS_DEBOUNCE_MS);
    },
    [flushPreferences]
  );

  const allPages = manifest?.pages ?? [];
  const totalRawPages = allPages.length;

  const hiddenPageCount = useMemo(
    () => allPages.reduce((acc, p) => acc + (p.isSkipped ? 1 : 0), 0),
    [allPages]
  );

  const visiblePages = useMemo(() => {
    if (prefs.skipCreditPages && hiddenPageCount > 0 && hiddenPageCount < allPages.length) {
      return allPages.filter((p) => !p.isSkipped);
    }
    return allPages;
  }, [allPages, prefs.skipCreditPages, hiddenPageCount]);

  const totalVisiblePages = visiblePages.length;

  const visiblePosByIndex = useMemo(() => {
    const map = new Map<number, number>();
    visiblePages.forEach((p, idx) => map.set(p.index, idx));
    return map;
  }, [visiblePages]);

  const lastVisiblePageIndex =
    totalVisiblePages > 0 ? visiblePages[totalVisiblePages - 1]!.index : 0;

  // Safeguard 4: snap cleanly to the nearest visible page if currentPage lands on a hidden page
  useEffect(() => {
    if (!manifest || totalVisiblePages === 0) return;
    if (!visiblePosByIndex.has(currentPage)) {
      const snapped = snapToNearestVisiblePage(currentPage, visiblePages);
      setCurrentPage(snapped);
      if (prefs.readingMode === 'scroll') {
        setScrollJump({ pageIndex: snapped, token: Date.now() + Math.random() });
      }
    }
  }, [manifest, totalVisiblePages, visiblePosByIndex, visiblePages, currentPage, prefs.readingMode]);

  const spreadState = useMemo(
    () =>
      resolveEffectiveDoublePage(
        prefs.spreadMode,
        manifest?.series.mediaType ?? 'COMIC',
        viewport.w,
        viewport.h
      ),
    [prefs.spreadMode, manifest?.series.mediaType, viewport.w, viewport.h]
  );

  const spreads = useMemo(
    () => buildReadingSpreads(visiblePages, spreadState.enabled, prefs.offsetCover),
    [visiblePages, spreadState.enabled, prefs.offsetCover]
  );

  const activeSpreadIndex = useMemo(
    () => findSpreadIndexForPage(spreads, currentPage),
    [spreads, currentPage]
  );
  const activeSpread = spreads[activeSpreadIndex];

  const activePageIndices = useMemo(() => {
    if (prefs.readingMode === 'fit' && activeSpread) {
      return activeSpread.pages.map((p) => p.index);
    }
    if (totalVisiblePages === 0) return [];
    return [visiblePosByIndex.has(currentPage) ? currentPage : snapToNearestVisiblePage(currentPage, visiblePages)];
  }, [prefs.readingMode, activeSpread, currentPage, totalVisiblePages, visiblePosByIndex, visiblePages]);

  // Highest visible page index (Safeguard 2: auto-completes on final double-page spread!)
  const highestVisiblePage = useMemo(() => {
    if (prefs.readingMode === 'fit' && activeSpread) {
      return getHighestPageIndex(activeSpread);
    }
    return activePageIndices[activePageIndices.length - 1] ?? currentPage;
  }, [prefs.readingMode, activeSpread, activePageIndices, currentPage]);

  // Record session-unique visited pages and schedule debounced progress sync
  const scheduleProgressSync = useCallback(
    (visibleIndices: number[], highestIdx: number) => {
      if (!manifest || !issueId || totalRawPages === 0 || totalVisiblePages === 0 || isScrubbingRef.current) {
        return;
      }
      if (!visiblePosByIndex.has(highestIdx)) return;

      let newlySeen = 0;
      for (const idx of visibleIndices) {
        if (idx >= 0 && idx < totalRawPages && !visitedPagesRef.current.has(idx)) {
          visitedPagesRef.current.add(idx);
          newlySeen += 1;
        }
      }
      if (newlySeen > 0) {
        pendingDeltaRef.current += newlySeen;
      }

      const completed = highestIdx >= lastVisiblePageIndex;
      latestProgressRef.current = {
        issueId,
        currentPage: highestIdx,
        totalPages: totalRawPages,
        isCompleted: completed,
      };
      if (completed && isOfflineBackedRef.current && autoRemoveRef.current) {
        shouldAutoRemoveIssueRef.current = issueId;
      }

      if (progressTimerRef.current) clearTimeout(progressTimerRef.current);
      progressTimerRef.current = setTimeout(() => {
        flushProgress(false);
      }, PROGRESS_DEBOUNCE_MS);
    },
    [
      manifest,
      issueId,
      totalRawPages,
      totalVisiblePages,
      visiblePosByIndex,
      lastVisiblePageIndex,
      flushProgress,
    ]
  );

  useEffect(() => {
    if (!manifest || !prefsLoaded || totalVisiblePages === 0) return;
    if (!visiblePosByIndex.has(currentPage)) return;
    scheduleProgressSync(activePageIndices, highestVisiblePage);
  }, [
    manifest,
    prefsLoaded,
    totalVisiblePages,
    visiblePosByIndex,
    currentPage,
    activePageIndices,
    highestVisiblePage,
    scheduleProgressSync,
  ]);

  // Auto-hide HUD when idle (stays visible while drawers/end card are open)
  const pokeHud = useCallback(
    (forceShow = false) => {
      if (forceShow) setHudVisible(true);
      if (hudTimerRef.current) clearTimeout(hudTimerRef.current);
      if (!settingsOpen && !filmstripOpen && !showEndCard) {
        hudTimerRef.current = setTimeout(() => {
          setHudVisible(false);
        }, HUD_AUTO_HIDE_MS);
      }
    },
    [settingsOpen, filmstripOpen, showEndCard]
  );

  useEffect(() => {
    if (settingsOpen || filmstripOpen || showEndCard) {
      if (hudTimerRef.current) clearTimeout(hudTimerRef.current);
      setHudVisible(true);
    } else if (hudVisible) {
      pokeHud(false);
    }
  }, [settingsOpen, filmstripOpen, showEndCard, hudVisible, pokeHud]);

  const toggleHud = useCallback(() => {
    setHudVisible((prev) => {
      const next = !prev;
      if (!next) {
        setFilmstripOpen(false);
      }
      return next;
    });
  }, []);

  // Bounded active-window blob: URL loader for offline-backed issues (revokes far pages for Safari RAM hygiene)
  useEffect(() => {
    if (!issueId || !isOfflineBacked || totalVisiblePages === 0) return;

    const firstRaw = activePageIndices[0] ?? currentPage;
    const lastRaw = activePageIndices[activePageIndices.length - 1] ?? currentPage;
    const firstPos = visiblePosByIndex.get(firstRaw) ?? 0;
    const lastPos = visiblePosByIndex.get(lastRaw) ?? firstPos;

    const backRadius = prefs.readingMode === 'scroll' ? 6 : 2;
    const fwdRadius = prefs.readingMode === 'scroll' ? 6 : 4;
    const desired = new Set<number>();
    const retain = new Set<number>();

    for (let pos = Math.max(0, firstPos - backRadius); pos <= Math.min(totalVisiblePages - 1, lastPos + fwdRadius); pos += 1) {
      const idx = visiblePages[pos]?.index;
      if (idx !== undefined) desired.add(idx);
    }
    for (let pos = Math.max(0, firstPos - backRadius - 2); pos <= Math.min(totalVisiblePages - 1, lastPos + fwdRadius + 2); pos += 1) {
      const idx = visiblePages[pos]?.index;
      if (idx !== undefined) retain.add(idx);
    }

    let revokedAny = false;
    for (const [idx, url] of activeBlobUrlsRef.current.entries()) {
      if (!retain.has(idx)) {
        URL.revokeObjectURL(url);
        activeBlobUrlsRef.current.delete(idx);
        revokedAny = true;
      }
    }
    if (revokedAny) {
      setActiveBlobUrls(Object.fromEntries(activeBlobUrlsRef.current.entries()));
    }

    const missing = Array.from(desired).filter((idx) => !activeBlobUrlsRef.current.has(idx));
    if (missing.length === 0) return;

    let cancelled = false;
    void (async () => {
      let added = false;
      for (const idx of missing) {
        if (cancelled) return;
        const rec = await getDownloadedPage(issueId, idx);
        if (cancelled) return;
        if (rec && !activeBlobUrlsRef.current.has(idx)) {
          activeBlobUrlsRef.current.set(idx, URL.createObjectURL(rec.blob));
          added = true;
        }
      }
      if (!cancelled && added) {
        setActiveBlobUrls(Object.fromEntries(activeBlobUrlsRef.current.entries()));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [issueId, isOfflineBacked, totalVisiblePages, visiblePages, visiblePosByIndex, activePageIndices, currentPage, prefs.readingMode]);

  // Separate filmstrip thumbnail blob: URL pool — revoked immediately on drawer close (Safeguard 3)
  useEffect(() => {
    const isOpen = filmstripOpen && hudVisible && isOfflineBacked && Boolean(issueId);
    if (!isOpen || !issueId) {
      revokeAllFilmstripBlobs();
      return;
    }

    const needed = new Set<number>();
    for (const p of visiblePages) needed.add(p.index);
    for (const bm of bookmarks) needed.add(bm.pageIndex);

    const missing = Array.from(needed).filter(
      (idx) => !activeBlobUrlsRef.current.has(idx) && !filmstripBlobUrlsRef.current.has(idx)
    );
    if (missing.length === 0) return;

    let cancelled = false;
    void (async () => {
      let batchCount = 0;
      for (const idx of missing) {
        if (cancelled) return;
        const rec = await getDownloadedPage(issueId, idx);
        if (cancelled) return;
        if (rec && !filmstripBlobUrlsRef.current.has(idx)) {
          filmstripBlobUrlsRef.current.set(idx, URL.createObjectURL(rec.blob));
          batchCount += 1;
          if (batchCount % 12 === 0) {
            setFilmstripBlobUrls(Object.fromEntries(filmstripBlobUrlsRef.current.entries()));
          }
        }
      }
      if (!cancelled && batchCount > 0) {
        setFilmstripBlobUrls(Object.fromEntries(filmstripBlobUrlsRef.current.entries()));
      }
    })();

    return () => {
      cancelled = true;
    };
  }, [filmstripOpen, hudVisible, isOfflineBacked, issueId, visiblePages, bookmarks, revokeAllFilmstripBlobs]);

  const resolvePageUrl = useCallback(
    (pageIndex: number, width: number, quality: number, trim: boolean): string | null => {
      if (!issueId) return null;
      if (isOfflineBacked) {
        return activeBlobUrls[pageIndex] ?? null;
      }
      return api.media.pageUrl(issueId, pageIndex, width, quality, trim);
    },
    [issueId, isOfflineBacked, activeBlobUrls]
  );

  const resolveThumbUrl = useCallback(
    (pageIndex: number, width: number, quality: number, trim: boolean): string | null => {
      if (!issueId) return null;
      if (isOfflineBacked) {
        return activeBlobUrls[pageIndex] ?? filmstripBlobUrls[pageIndex] ?? null;
      }
      return api.media.pageUrl(issueId, pageIndex, width, quality, trim);
    },
    [issueId, isOfflineBacked, activeBlobUrls, filmstripBlobUrls]
  );

  const resolvePanels = useCallback(
    async (pageIndex: number): Promise<PanelBox[] | null> => {
      if (!issueId) return null;
      if (isOfflineBacked) {
        const cached = await getDownloadedPage(issueId, pageIndex);
        if (cached?.panels && cached.panels.length > 0) return cached.panels;
        if (!isOnlineRef.current) return [{ x: 0, y: 0, w: 1, h: 1 }];
      }
      if (!isOnlineRef.current) return [{ x: 0, y: 0, w: 1, h: 1 }];
      const res = await api.reader.getPanels(issueId, pageIndex, prefs.autoTrim);
      if (isOfflineBacked) {
        void saveDownloadedPagePanels(issueId, pageIndex, res.panels);
      }
      return res.panels;
    },
    [issueId, isOfflineBacked, prefs.autoTrim]
  );

  // Preload next 3 and previous 1 visible pages after a short 200ms head-start so the
  // active first page always enters the backend per-issue extraction queue ahead of preloads.
  const targetWidth = useMemo(() => pickFetchWidth(viewport.w), [viewport.w]);
  useEffect(() => {
    if (!issueId || isOfflineBacked || totalVisiblePages <= 1 || prefs.readingMode === 'scroll') return;
    const widthForPreload =
      prefs.readingMode === 'panel'
        ? Math.min(2400, Math.max(targetWidth, 2000))
        : prefs.readingMode === 'fit' && spreadState.enabled
          ? Math.min(1400, Math.max(900, Math.round(targetWidth * 0.75)))
          : targetWidth;
    const quality = prefs.readingMode === 'panel' ? 84 : 82;

    const firstRaw = activePageIndices[0] ?? currentPage;
    const lastRaw = activePageIndices[activePageIndices.length - 1] ?? currentPage;
    const firstPos = visiblePosByIndex.get(firstRaw);
    const lastPos = visiblePosByIndex.get(lastRaw);
    if (firstPos === undefined || lastPos === undefined) return;

    const candidatePositions = [firstPos - 1, lastPos + 1, lastPos + 2, lastPos + 3].filter(
      (pos) => pos >= 0 && pos < totalVisiblePages
    );

    let imgs: HTMLImageElement[] = [];
    const timer = setTimeout(() => {
      imgs = candidatePositions.map((pos) => {
        const rawIdx = visiblePages[pos]!.index;
        const img = new Image();
        img.decoding = 'async';
        img.src = api.media.pageUrl(issueId, rawIdx, widthForPreload, quality, prefs.autoTrim);
        return img;
      });
    }, 200);

    return () => {
      clearTimeout(timer);
      for (const img of imgs) img.src = '';
    };
  }, [
    issueId,
    isOfflineBacked,
    totalVisiblePages,
    visiblePages,
    visiblePosByIndex,
    prefs.readingMode,
    prefs.autoTrim,
    targetWidth,
    spreadState.enabled,
    activePageIndices,
    currentPage,
  ]);

  // Navigation helpers
  const jumpToPage = useCallback(
    (pageIndex: number, enterFrom: 'start' | 'end' = 'start') => {
      if (totalRawPages === 0 || totalVisiblePages === 0) return;
      const clampedRaw = Math.max(0, Math.min(totalRawPages - 1, pageIndex));
      const target = snapToNearestVisiblePage(clampedRaw, visiblePages);
      if (target !== clampedRaw && prefs.skipCreditPages) {
        showToast('Skipped hidden credit page — disable Skip Credit Pages in Settings to view');
      }
      setShowEndCard(false);
      setPanelEnterFrom(enterFrom);
      const prevIdx = currentPageRef.current;
      setTurnState((prev) => ({
        dir: target === prevIdx ? null : target > prevIdx ? 'next' : 'prev',
        token: target === prevIdx ? prev.token : prev.token + 1,
      }));
      setCurrentPage(target);
      if (prefs.readingMode === 'scroll') {
        setScrollJump({ pageIndex: target, token: Date.now() + Math.random() });
      }
    },
    [totalRawPages, totalVisiblePages, visiblePages, prefs.skipCreditPages, prefs.readingMode, showToast]
  );

  const currentVisiblePos = visiblePosByIndex.get(activePageIndices[0] ?? currentPage) ?? 0;

  const goPrevUnit = useCallback(() => {
    setShowEndCard(false);
    if (prefs.readingMode === 'panel') {
      smartPanelRef.current?.stepPrev();
      return;
    }
    if (prefs.readingMode === 'fit') {
      if (activeSpreadIndex > 0) {
        const prevSlot = spreads[activeSpreadIndex - 1]!;
        setTurnState((prev) => ({ dir: 'prev', token: prev.token + 1 }));
        setCurrentPage(prevSlot.pages[0]!.index);
      } else if (manifest?.prevIssueId) {
        flushProgress(true);
        navigate(buildIssueUrl(manifest.prevIssueId));
      }
      return;
    }
    // scroll mode
    if (currentVisiblePos > 0) {
      jumpToPage(visiblePages[currentVisiblePos - 1]!.index);
    }
  }, [
    prefs.readingMode,
    activeSpreadIndex,
    spreads,
    manifest?.prevIssueId,
    flushProgress,
    navigate,
    buildIssueUrl,
    currentVisiblePos,
    visiblePages,
    jumpToPage,
  ]);

  const goNextUnit = useCallback(() => {
    if (prefs.readingMode === 'panel') {
      smartPanelRef.current?.stepNext();
      return;
    }
    if (prefs.readingMode === 'fit') {
      if (activeSpreadIndex < spreads.length - 1) {
        const nextSlot = spreads[activeSpreadIndex + 1]!;
        setTurnState((prev) => ({ dir: 'next', token: prev.token + 1 }));
        setCurrentPage(nextSlot.pages[0]!.index);
      } else if (totalVisiblePages > 0) {
        flushProgress(false);
        setShowEndCard(true);
      }
      return;
    }
    // scroll mode
    if (currentVisiblePos < totalVisiblePages - 1) {
      jumpToPage(visiblePages[currentVisiblePos + 1]!.index);
    } else if (totalVisiblePages > 0) {
      flushProgress(false);
      setShowEndCard(true);
    }
  }, [
    prefs.readingMode,
    activeSpreadIndex,
    spreads,
    totalVisiblePages,
    flushProgress,
    currentVisiblePos,
    visiblePages,
    jumpToPage,
  ]);

  const handlePanelPrevPage = useCallback(() => {
    const pos = visiblePosByIndex.get(currentPage) ?? 0;
    if (pos > 0) {
      setPanelEnterFrom('end');
      setCurrentPage(visiblePages[pos - 1]!.index);
    } else if (manifest?.prevIssueId) {
      flushProgress(true);
      navigate(buildIssueUrl(manifest.prevIssueId));
    }
  }, [visiblePosByIndex, currentPage, visiblePages, manifest?.prevIssueId, flushProgress, navigate, buildIssueUrl]);

  const handlePanelNextPage = useCallback(() => {
    const pos = visiblePosByIndex.get(currentPage) ?? 0;
    if (pos < totalVisiblePages - 1) {
      setPanelEnterFrom('start');
      setCurrentPage(visiblePages[pos + 1]!.index);
    } else if (totalVisiblePages > 0) {
      flushProgress(false);
      setShowEndCard(true);
    }
  }, [visiblePosByIndex, currentPage, totalVisiblePages, visiblePages, flushProgress]);

  const handleScrollVisiblePage = useCallback((pageIdx: number) => {
    setCurrentPage((prev) => (prev === pageIdx ? prev : pageIdx));
  }, []);

  // Bookmark toggle for primary active page
  const primaryPageIndex = activePageIndices[0] ?? currentPage;
  const currentBookmark = useMemo(
    () => bookmarks.find((b) => activePageIndices.includes(b.pageIndex)) ?? null,
    [bookmarks, activePageIndices]
  );

  const handleToggleBookmark = useCallback(async () => {
    if (!issueId || totalRawPages === 0) return;
    if (!isOnlineRef.current) {
      showToast('Bookmarks require an internet connection');
      return;
    }
    if (currentBookmark) {
      try {
        await api.reader.deleteBookmark(currentBookmark.id);
        setBookmarks((prev) => prev.filter((b) => b.id !== currentBookmark.id));
        const visPos = visiblePosByIndex.get(currentBookmark.pageIndex);
        showToast(`Removed bookmark on page ${(visPos ?? currentBookmark.pageIndex) + 1}`);
      } catch {
        showToast('Unable to remove bookmark');
      }
      return;
    }

    try {
      const { bookmark } = await api.reader.saveBookmark(issueId, primaryPageIndex);
      setBookmarks((prev) =>
        [...prev.filter((b) => b.pageIndex !== bookmark.pageIndex), bookmark].sort(
          (a, b) => a.pageIndex - b.pageIndex
        )
      );
      const visPos = visiblePosByIndex.get(bookmark.pageIndex);
      showToast(`Bookmarked page ${(visPos ?? bookmark.pageIndex) + 1}`);
    } catch {
      showToast('Unable to save bookmark');
    }
  }, [issueId, totalRawPages, currentBookmark, primaryPageIndex, visiblePosByIndex, showToast]);

  const handleDeleteBookmark = useCallback(
    async (bookmarkId: string) => {
      try {
        await api.reader.deleteBookmark(bookmarkId);
        setBookmarks((prev) => prev.filter((b) => b.id !== bookmarkId));
      } catch {
        showToast('Unable to remove bookmark');
      }
    },
    [showToast]
  );

  const handleToggleFullscreen = useCallback(async () => {
    try {
      if (!document.fullscreenElement) {
        await document.documentElement.requestFullscreen();
      } else {
        await document.exitFullscreen();
      }
    } catch {
      // Ignore unsupported/blocked fullscreen requests
    }
  }, []);

  const handleModeChange = useCallback(
    (mode: ReadingMode) => {
      updatePrefs({ readingMode: mode });
      setPanelEnterFrom('start');
      if (mode === 'scroll') {
        setScrollJump({ pageIndex: primaryPageIndex, token: Date.now() + Math.random() });
      }
      showToast(mode === 'fit' ? 'Fit & Zoom' : mode === 'scroll' ? 'Vertical Scroll' : 'Smart Panel');
    },
    [updatePrefs, primaryPageIndex, showToast]
  );

  const handleToggleDoubleSpread = useCallback(() => {
    const nextMode = spreadState.enabled ? 'single' : 'double';
    updatePrefs({ spreadMode: nextMode, readingMode: 'fit' });
    showToast(nextMode === 'double' ? 'Double-Page Spread' : 'Single Page');
  }, [spreadState.enabled, updatePrefs, showToast]);

  const handleToggleTrim = useCallback(() => {
    const next = !prefs.autoTrim;
    updatePrefs({ autoTrim: next });
    showToast(next ? 'Auto Margin-Trim On' : 'Auto Margin-Trim Off');
  }, [prefs.autoTrim, updatePrefs, showToast]);

  // Keyboard shortcuts
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT')
      ) {
        if (e.key === 'Escape') target.blur();
        return;
      }

      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') {
        e.preventDefault();
        goNextUnit();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        goPrevUnit();
      } else if (e.key === '1') {
        e.preventDefault();
        handleModeChange('fit');
      } else if (e.key === '2') {
        e.preventDefault();
        handleModeChange('scroll');
      } else if (e.key === '3') {
        e.preventDefault();
        handleModeChange('panel');
      } else if (e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        handleToggleDoubleSpread();
      } else if (e.key === 'm' || e.key === 'M') {
        e.preventDefault();
        handleToggleTrim();
      } else if (e.key === 'b' || e.key === 'B') {
        e.preventDefault();
        void handleToggleBookmark();
      } else if (e.key === 's' || e.key === 'S') {
        e.preventDefault();
        setSettingsOpen((v) => !v);
      } else if (e.key === 'f' || e.key === 'F') {
        e.preventDefault();
        void handleToggleFullscreen();
      } else if (e.key === 'Escape') {
        e.preventDefault();
        if (settingsOpen) {
          setSettingsOpen(false);
        } else if (filmstripOpen) {
          setFilmstripOpen(false);
        } else if (showEndCard) {
          setShowEndCard(false);
        } else if (document.fullscreenElement) {
          void document.exitFullscreen().catch(() => undefined);
        } else if (manifest) {
          void finalizePreviousIssue(issueId);
          navigate(
            !isOnlineRef.current && isOfflineBackedRef.current && !manifest.readingList
              ? '/downloads'
              : manifest.readingList
                ? `/reading-lists/${encodeURIComponent(manifest.readingList.id)}`
                : `/series/${encodeURIComponent(manifest.series.id)}`
          );
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    goNextUnit,
    goPrevUnit,
    handleModeChange,
    handleToggleDoubleSpread,
    handleToggleTrim,
    handleToggleBookmark,
    handleToggleFullscreen,
    settingsOpen,
    filmstripOpen,
    showEndCard,
    manifest,
    flushProgress,
    navigate,
  ]);

  const backdrop = getBackdropMeta(prefs.backdrop);
  const filterCss = useMemo(() => buildImageFilterCss(prefs), [prefs]);

  if (loading) {
    return (
      <div className={`sv-reader-root flex h-screen items-center justify-center ${backdrop.bgClass} text-ink-muted`}>
        <div className="flex flex-col items-center gap-3">
          <Loader2 className="h-6 w-6 animate-spin text-accent" />
          <p className="text-sm">Preparing reader…</p>
        </div>
      </div>
    );
  }

  if (error || !manifest || !issueId) {
    return (
      <div className="sv-reader-root flex h-screen flex-col items-center justify-center gap-4 bg-obsidian px-4 text-center">
        <AlertCircle className="h-8 w-8 text-red-400" />
        <p className="text-sm text-red-300">{error ?? 'Issue not found'}</p>
        <Link
          to={isOnline ? '/library' : '/downloads'}
          className="rounded-lg border border-line bg-card px-4 py-2 text-sm font-medium text-ink hover:bg-card-hover"
        >
          {isOnline ? 'Back to Library' : 'Go to Downloads'}
        </Link>
      </div>
    );
  }

  const readingListCtx = manifest.readingList ?? null;
  const preferDownloadsBack = !isOnline && isOfflineBacked && !readingListCtx;
  const backUrl = preferDownloadsBack
    ? '/downloads'
    : readingListCtx
      ? `/reading-lists/${encodeURIComponent(readingListCtx.id)}`
      : `/series/${encodeURIComponent(manifest.series.id)}`;
  const backLabelShort = preferDownloadsBack ? 'Downloads' : readingListCtx ? 'List' : 'Series';
  const backLabelFull = preferDownloadsBack
    ? 'Back to Downloads'
    : readingListCtx
      ? 'Back to Reading List'
      : 'Back to Series';
  const nextIssueUrl = manifest.nextIssueId ? buildIssueUrl(manifest.nextIssueId) : null;
  const nextIssueLabel = readingListCtx?.nextLabel ?? null;

  const pageLabel =
    prefs.readingMode === 'fit'
      ? formatSpreadLabel(activeSpread, totalVisiblePages, visiblePosByIndex)
      : totalVisiblePages > 0
        ? `${currentVisiblePos + 1} / ${totalVisiblePages}`
        : '0 / 0';

  const canGoPrev =
    prefs.readingMode === 'fit'
      ? activeSpreadIndex > 0 || Boolean(manifest.prevIssueId)
      : currentVisiblePos > 0 || Boolean(manifest.prevIssueId) || prefs.readingMode === 'panel';
  const canGoNext = totalVisiblePages > 0;
  const activeSinglePage = visiblePages[currentVisiblePos];
  const nextVisiblePageIndex =
    currentVisiblePos + 1 < totalVisiblePages ? visiblePages[currentVisiblePos + 1]!.index : null;
  const visibleBookmarkPositions = bookmarks.flatMap((bm) => {
    const pos = visiblePosByIndex.get(bm.pageIndex);
    return pos !== undefined ? [{ id: bm.id, position: pos }] : [];
  });

  return (
    <div
      className={`sv-reader-root relative h-[100dvh] w-screen overflow-hidden ${backdrop.bgClass} text-ink transition-colors duration-200`}
      onMouseMove={() => {
        if (hudVisible) pokeHud(false);
      }}
    >
      {/* Safari-safe inline SVG filter definition (never display:none) */}
      <ScanFilterSvgDefs />

      {/* Main Reading Stage */}
      <div className="h-full w-full">
        {totalVisiblePages === 0 ? (
          <div className="flex h-full items-center justify-center text-sm text-ink-muted">
            This file contains no readable pages.
          </div>
        ) : prefs.readingMode === 'fit' && activeSpread ? (
          <FitZoomViewport
            issueId={issueId}
            slot={activeSpread}
            fitMode={prefs.fitMode}
            targetWidth={targetWidth}
            autoTrim={prefs.autoTrim}
            filterCss={filterCss}
            turnDirection={turnState.dir}
            turnToken={turnState.token}
            resolvePageUrl={resolvePageUrl}
            onPrev={goPrevUnit}
            onNext={goNextUnit}
            onToggleHud={toggleHud}
          />
        ) : prefs.readingMode === 'scroll' ? (
          <VerticalScrollViewport
            issueId={issueId}
            issueTitle={manifest.issue.title}
            issueNumberText={manifest.issue.issueNumberText}
            seriesId={manifest.series.id}
            nextIssueId={manifest.nextIssueId}
            nextIssueUrl={nextIssueUrl}
            nextIssueLabel={nextIssueLabel}
            backUrl={backUrl}
            backLabel={backLabelFull}
            pages={visiblePages}
            activePage={currentPage}
            jumpTarget={scrollJump}
            pageGap={prefs.scrollPageGap}
            targetWidth={targetWidth}
            autoTrim={prefs.autoTrim}
            filterCss={filterCss}
            resolvePageUrl={resolvePageUrl}
            onVisiblePageChange={handleScrollVisiblePage}
            onToggleHud={toggleHud}
          />
        ) : prefs.readingMode === 'panel' && activeSinglePage ? (
          <SmartPanelViewport
            ref={smartPanelRef}
            issueId={issueId}
            page={activeSinglePage}
            totalPages={totalRawPages}
            nextVisiblePageIndex={nextVisiblePageIndex}
            enterFrom={panelEnterFrom}
            showFullFirst={prefs.panelShowFullFirst}
            showFullLast={prefs.panelShowFullLast}
            targetWidth={targetWidth}
            autoTrim={prefs.autoTrim}
            filterCss={filterCss}
            resolvePageUrl={resolvePageUrl}
            resolvePanels={resolvePanels}
            onPrevPage={handlePanelPrevPage}
            onNextPage={handlePanelNextPage}
            onToggleHud={toggleHud}
            onStepHintChange={setPanelStepHint}
          />
        ) : null}
      </div>

      {/* Night Comfort warm low-blue-light overlay */}
      {backdrop.hasNightOverlay && (
        <div className="pointer-events-none fixed inset-0 z-10 bg-[#FFA84C]/[0.15] mix-blend-multiply" />
      )}

      {/* Subtle Toast */}
      {toast && (
        <div className="pointer-events-none fixed top-16 left-1/2 z-50 -translate-x-1/2 rounded-full border border-line bg-card-elevated/95 px-3.5 py-1.5 text-xs font-medium text-ink shadow-xl backdrop-blur-md">
          {toast}
        </div>
      )}

      {/* Collapsible Thumbnail Filmstrip */}
      <ThumbnailFilmstrip
        open={filmstripOpen && hudVisible}
        issueId={issueId}
        pages={visiblePages}
        activePageIndices={activePageIndices}
        bookmarks={bookmarks}
        autoTrim={prefs.autoTrim}
        resolvePageUrl={resolveThumbUrl}
        onSelectPage={(idx) => {
          jumpToPage(idx);
          setFilmstripOpen(false);
        }}
        onDeleteBookmark={(id) => void handleDeleteBookmark(id)}
        onClose={() => setFilmstripOpen(false)}
      />

      {/* Auto-Hiding Top & Bottom HUD */}
      <ReaderHud
        visible={hudVisible}
        seriesId={manifest.series.id}
        seriesTitle={manifest.series.title}
        issueTitle={manifest.issue.title}
        issueNumberText={manifest.issue.issueNumberText}
        backTo={backUrl}
        backLabel={backLabelShort}
        readingList={readingListCtx}
        isOfflineCopy={isOfflineBacked}
        isOnline={isOnline}
        readingMode={prefs.readingMode}
        pageLabel={pageLabel}
        stepHint={prefs.readingMode === 'panel' ? panelStepHint : null}
        currentPage={currentVisiblePos}
        totalPages={totalVisiblePages}
        isBookmarked={Boolean(currentBookmark)}
        bookmarks={bookmarks}
        bookmarkPositions={visibleBookmarkPositions}
        filmstripOpen={filmstripOpen}
        isFullscreen={isFullscreen}
        canGoPrev={canGoPrev}
        canGoNext={canGoNext}
        onModeChange={handleModeChange}
        onToggleBookmark={() => void handleToggleBookmark()}
        onToggleSettings={() => {
          setFilmstripOpen(false);
          setSettingsOpen((v) => !v);
        }}
        onToggleFilmstrip={() => {
          setSettingsOpen(false);
          setFilmstripOpen((v) => !v);
        }}
        onToggleFullscreen={() => void handleToggleFullscreen()}
        onPrev={goPrevUnit}
        onNext={goNextUnit}
        onScrubStart={() => {
          isScrubbingRef.current = true;
          if (hudTimerRef.current) clearTimeout(hudTimerRef.current);
          const release = () => {
            isScrubbingRef.current = false;
          };
          window.addEventListener('pointerup', release, { once: true });
          window.addEventListener('pointercancel', release, { once: true });
        }}
        onScrubChange={(visPos) => {
          const target = visiblePages[visPos]?.index;
          if (target === undefined) return;
          setCurrentPage(target);
          if (prefs.readingMode === 'scroll') {
            setScrollJump({ pageIndex: target, token: Date.now() + Math.random() });
          }
        }}
        onScrubEnd={(visPos) => {
          isScrubbingRef.current = false;
          const target = visiblePages[visPos]?.index;
          if (target === undefined) {
            pokeHud(false);
            return;
          }
          jumpToPage(target);
          const targetSlot =
            prefs.readingMode === 'fit' ? spreads[findSpreadIndexForPage(spreads, target)] : undefined;
          const visible = targetSlot ? targetSlot.pages.map((p) => p.index) : [target];
          const highest = targetSlot ? getHighestPageIndex(targetSlot) : target;
          scheduleProgressSync(visible, highest);
          pokeHud(false);
        }}
      />

      {/* Settings Drawer */}
      <ReaderSettingsDrawer
        open={settingsOpen}
        prefs={prefs}
        mediaType={manifest.series.mediaType}
        spreadState={spreadState}
        hiddenPageCount={hiddenPageCount}
        saveStatus={prefsSaveStatus}
        onUpdate={updatePrefs}
        onClose={() => {
          setSettingsOpen(false);
          void flushPreferences(true);
        }}
      />

      {/* End-of-Issue Transition Card */}
      {showEndCard && (
        <EndOfIssueCard
          issueTitle={manifest.issue.title}
          issueNumberText={manifest.issue.issueNumberText}
          seriesId={manifest.series.id}
          seriesTitle={manifest.series.title}
          nextIssueId={manifest.nextIssueId}
          nextIssueUrl={nextIssueUrl}
          nextIssueLabel={nextIssueLabel}
          backUrl={backUrl}
          backLabel={backLabelFull}
          readingList={readingListCtx}
          onDismiss={() => setShowEndCard(false)}
          onRestart={() => jumpToPage(visiblePages[0]?.index ?? 0, 'start')}
        />
      )}
    </div>
  );
}
