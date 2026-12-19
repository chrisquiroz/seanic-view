import { AlertCircle, Loader2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Link, useNavigate, useParams, useSearchParams } from 'react-router-dom';
import {
  DEFAULT_READER_PREFERENCES,
  type Bookmark,
  type IssueManifestResponse,
  type ManifestPage,
  type ReaderPreferences,
  type ReadingMode,
} from '@seanic-view/shared';
import { api, ApiError, getLocalActivityDate } from '../lib/api';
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
const PREFS_DEBOUNCE_MS = 400;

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

  const buildIssueUrl = useCallback(
    (targetIssueId: string) =>
      listId
        ? `/read/${encodeURIComponent(targetIssueId)}?listId=${encodeURIComponent(listId)}`
        : `/read/${encodeURIComponent(targetIssueId)}`,
    [listId]
  );

  const [manifest, setManifest] = useState<IssueManifestResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [prefs, setPrefs] = useState<ReaderPreferences>(DEFAULT_READER_PREFERENCES);
  const [prefsLoaded, setPrefsLoaded] = useState(false);
  const skipCreditPagesRef = useRef<boolean>(DEFAULT_READER_PREFERENCES.skipCreditPages);
  skipCreditPagesRef.current = prefs.skipCreditPages;

  const [currentPage, setCurrentPage] = useState(0);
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
  const pendingPrefsPatchRef = useRef<Partial<ReaderPreferences>>({});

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

  // Reliable progress flush helper (supports keepalive for pagehide/unmount/visibilitychange)
  const flushProgress = useCallback((useKeepalive = false) => {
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
    lastSavedRef.current = {
      issueId: latest.issueId,
      currentPage: latest.currentPage,
      isCompleted: lastSavedRef.current.issueId === latest.issueId
        ? lastSavedRef.current.isCompleted || latest.isCompleted
        : latest.isCompleted,
      dirty: false,
    };

    const payload = {
      currentPage: latest.currentPage,
      totalPages: latest.totalPages,
      isCompleted: latest.isCompleted ? true : undefined,
      activityDate: getLocalActivityDate(),
      pagesViewedDelta: delta,
    };

    void api.reader
      .saveProgress(latest.issueId, payload, { keepalive: useKeepalive })
      .catch(() => {
        // Restore pending delta if the request failed while still active
        if (latestProgressRef.current?.issueId === latest.issueId) {
          pendingDeltaRef.current += delta;
          lastSavedRef.current = { ...prevSaved, dirty: true };
        }
      });
  }, []);

  // Load user preferences once
  useEffect(() => {
    let active = true;
    api.reader
      .getPreferences()
      .then((res) => {
        if (active) {
          setPrefs(res.preferences);
          setPrefsLoaded(true);
        }
      })
      .catch(() => {
        if (active) setPrefsLoaded(true);
      });
    return () => {
      active = false;
    };
  }, []);

  // Load manifest whenever issueId changes
  useEffect(() => {
    if (!issueId) return;

    // Flush any pending progress for the previous issue before switching
    flushProgress(true);

    let active = true;
    setLoading(true);
    setError(null);
    setShowEndCard(false);
    setFilmstripOpen(false);
    setPanelStepHint(null);
    setPanelEnterFrom('start');
    setScrollJump(null);
    visitedPagesRef.current = new Set();
    pendingDeltaRef.current = 0;
    latestProgressRef.current = null;
    lastSavedRef.current = { issueId, currentPage: -1, isCompleted: false, dirty: false };

    api.reader
      .getManifest(issueId, listId)
      .then((res) => {
        if (!active) return;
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
      })
      .catch((err) => {
        if (active) setError(err instanceof ApiError ? err.message : 'Failed to load issue');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [issueId, listId, flushProgress]);

  // Flush pending progress on visibilitychange (hidden), pagehide, and unmount
  useEffect(() => {
    const onVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        flushProgress(true);
      }
    };
    const onPageHide = () => {
      flushProgress(true);
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.removeEventListener('pagehide', onPageHide);
      flushProgress(true);
    };
  }, [flushProgress]);

  // Cleanup timers on unmount
  useEffect(() => {
    return () => {
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      if (hudTimerRef.current) clearTimeout(hudTimerRef.current);
      if (prefsSaveTimerRef.current) clearTimeout(prefsSaveTimerRef.current);
    };
  }, []);

  const updatePrefs = useCallback((patch: Partial<ReaderPreferences>) => {
    setPrefs((prev) => ({ ...prev, ...patch }));
    pendingPrefsPatchRef.current = { ...pendingPrefsPatchRef.current, ...patch };
    if (prefsSaveTimerRef.current) clearTimeout(prefsSaveTimerRef.current);
    prefsSaveTimerRef.current = setTimeout(() => {
      const toSend = pendingPrefsPatchRef.current;
      pendingPrefsPatchRef.current = {};
      void api.reader.savePreferences(toSend).catch(() => undefined);
    }, PREFS_DEBOUNCE_MS);
  }, []);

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

      latestProgressRef.current = {
        issueId,
        currentPage: highestIdx,
        totalPages: totalRawPages,
        isCompleted: highestIdx >= lastVisiblePageIndex,
      };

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

  // Safeguard 4: preload next 3 and previous 1 visible pages (skipping hidden credit pages)
  const targetWidth = useMemo(() => pickFetchWidth(viewport.w), [viewport.w]);
  useEffect(() => {
    if (!issueId || totalVisiblePages <= 1 || prefs.readingMode === 'scroll') return;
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

    const imgs = candidatePositions.map((pos) => {
      const rawIdx = visiblePages[pos]!.index;
      const img = new Image();
      img.decoding = 'async';
      img.src = api.media.pageUrl(issueId, rawIdx, widthForPreload, quality, prefs.autoTrim);
      return img;
    });

    return () => {
      for (const img of imgs) img.src = '';
    };
  }, [
    issueId,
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
          flushProgress(true);
          navigate(
            manifest.readingList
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
          to="/library"
          className="rounded-lg border border-line bg-card px-4 py-2 text-sm font-medium text-ink hover:bg-card-hover"
        >
          Back to Library
        </Link>
      </div>
    );
  }

  const readingListCtx = manifest.readingList ?? null;
  const backUrl = readingListCtx
    ? `/reading-lists/${encodeURIComponent(readingListCtx.id)}`
    : `/series/${encodeURIComponent(manifest.series.id)}`;
  const backLabelShort = readingListCtx ? 'List' : 'Series';
  const backLabelFull = readingListCtx ? 'Back to Reading List' : 'Back to Series';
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
        onUpdate={updatePrefs}
        onClose={() => setSettingsOpen(false)}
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
