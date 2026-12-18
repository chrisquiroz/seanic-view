import {
  AlertCircle,
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Loader2,
  SkipBack,
  SkipForward,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { IssueDetailResponse } from '@seanic-view/shared';
import { api, ApiError, formatIssueNumber } from '../lib/api';

function pickTargetWidth(): number {
  if (typeof window === 'undefined') return 1600;
  return window.innerWidth < 768 ? 1200 : 1600;
}

export function TestReaderPage() {
  const { issueId } = useParams<{ issueId: string }>();
  const navigate = useNavigate();

  const [detail, setDetail] = useState<IssueDetailResponse | null>(null);
  const [loadingMeta, setLoadingMeta] = useState(true);
  const [metaError, setMetaError] = useState<string | null>(null);

  const [pageIndex, setPageIndex] = useState(0);
  const [pageLoading, setPageLoading] = useState(true);
  const [pageError, setPageError] = useState(false);
  const [targetWidth] = useState<number>(pickTargetWidth);

  useEffect(() => {
    if (!issueId) return;
    let active = true;
    setLoadingMeta(true);
    setMetaError(null);
    setPageIndex(0);
    setPageLoading(true);
    setPageError(false);

    api.library
      .getIssue(issueId)
      .then((res) => {
        if (active) setDetail(res);
      })
      .catch((err) => {
        if (active) setMetaError(err instanceof ApiError ? err.message : 'Failed to load issue');
      })
      .finally(() => {
        if (active) setLoadingMeta(false);
      });

    return () => {
      active = false;
    };
  }, [issueId]);

  const totalPages = detail?.issue.pageCount ?? 0;

  const goToPage = useCallback(
    (next: number) => {
      if (totalPages <= 0) return;
      const clamped = Math.max(0, Math.min(totalPages - 1, next));
      if (clamped !== pageIndex) {
        setPageIndex(clamped);
        setPageLoading(true);
        setPageError(false);
      }
    },
    [pageIndex, totalPages]
  );

  const goPrev = useCallback(() => {
    if (pageIndex > 0) {
      goToPage(pageIndex - 1);
    } else if (detail?.prevIssueId) {
      navigate(`/read/${encodeURIComponent(detail.prevIssueId)}`);
    }
  }, [pageIndex, goToPage, detail?.prevIssueId, navigate]);

  const goNext = useCallback(() => {
    if (pageIndex < totalPages - 1) {
      goToPage(pageIndex + 1);
    } else if (detail?.nextIssueId) {
      navigate(`/read/${encodeURIComponent(detail.nextIssueId)}`);
    }
  }, [pageIndex, totalPages, goToPage, detail?.nextIssueId, navigate]);

  // Keyboard navigation
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      if (e.key === 'ArrowRight' || e.key === 'PageDown' || e.key === ' ') {
        e.preventDefault();
        goNext();
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        goPrev();
      } else if (e.key === 'Home') {
        e.preventDefault();
        goToPage(0);
      } else if (e.key === 'End') {
        e.preventDefault();
        goToPage(totalPages - 1);
      } else if (e.key === 'Escape' && detail) {
        e.preventDefault();
        navigate(`/series/${encodeURIComponent(detail.series.id)}`);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [goNext, goPrev, goToPage, totalPages, detail, navigate]);

  // Quietly preload next 2 pages
  useEffect(() => {
    if (!issueId || totalPages <= 1) return;
    const preloadIndices = [pageIndex + 1, pageIndex + 2].filter((idx) => idx < totalPages);
    const images = preloadIndices.map((idx) => {
      const img = new Image();
      img.decoding = 'async';
      img.src = api.media.pageUrl(issueId, idx, targetWidth, 82);
      return img;
    });
    return () => {
      for (const img of images) {
        img.src = '';
      }
    };
  }, [issueId, pageIndex, totalPages, targetWidth]);

  if (loadingMeta) {
    return (
      <div className="flex h-screen items-center justify-center bg-obsidian text-ink-muted">
        <div className="flex items-center gap-2 text-sm">
          <Loader2 className="h-5 w-5 animate-spin text-accent" />
          Opening reader…
        </div>
      </div>
    );
  }

  if (metaError || !detail || !issueId) {
    return (
      <div className="flex h-screen flex-col items-center justify-center gap-4 bg-obsidian px-4 text-center">
        <AlertCircle className="h-8 w-8 text-red-400" />
        <p className="text-sm text-red-300">{metaError ?? 'Issue not found'}</p>
        <Link
          to="/"
          className="rounded-lg border border-line bg-card px-4 py-2 text-sm font-medium text-ink hover:bg-card-hover"
        >
          Back to Library
        </Link>
      </div>
    );
  }

  const currentUrl = totalPages > 0 ? api.media.pageUrl(issueId, pageIndex, targetWidth, 82) : null;
  const issueNum = formatIssueNumber(detail.issue.issueNumberText);

  return (
    <div className="flex h-screen flex-col bg-[#06070A] text-ink select-none">
      {/* Top Bar */}
      <header className="z-20 flex h-14 shrink-0 items-center justify-between gap-3 border-b border-line bg-card/90 px-3 backdrop-blur-md sm:px-5">
        <div className="flex min-w-0 items-center gap-3">
          <Link
            to={`/series/${encodeURIComponent(detail.series.id)}`}
            className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line bg-obsidian px-2.5 py-1.5 text-xs font-medium text-ink-muted transition-colors hover:bg-card-hover hover:text-ink"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            <span className="hidden sm:inline">Series</span>
          </Link>
          <div className="min-w-0">
            <p className="truncate text-sm font-medium text-ink">
              {detail.issue.title}
              {issueNum ? <span className="ml-1.5 text-accent-hover">{issueNum}</span> : null}
            </p>
            <p className="truncate text-[11px] text-ink-subtle">
              {detail.series.title} · {detail.issue.fileExtension.toUpperCase()}
            </p>
          </div>
        </div>

        <div className="flex shrink-0 items-center gap-2">
          <span className="rounded-md bg-obsidian px-2.5 py-1 text-xs font-semibold tabular-nums text-ink ring-1 ring-line">
            {totalPages > 0 ? `${pageIndex + 1} / ${totalPages}` : '0 / 0'}
          </span>
        </div>
      </header>

      {/* Page Stage */}
      <div className="relative flex min-h-0 flex-1 items-center justify-center overflow-hidden p-2 sm:p-4">
        {/* Click Zones for Left/Right Page Flip */}
        <button
          type="button"
          onClick={goPrev}
          disabled={pageIndex === 0 && !detail.prevIssueId}
          aria-label="Previous page"
          className="absolute inset-y-0 left-0 z-10 w-1/3 cursor-pointer bg-transparent focus:outline-none disabled:cursor-default"
        />
        <button
          type="button"
          onClick={goNext}
          disabled={pageIndex >= totalPages - 1 && !detail.nextIssueId}
          aria-label="Next page"
          className="absolute inset-y-0 right-0 z-10 w-1/3 cursor-pointer bg-transparent focus:outline-none disabled:cursor-default"
        />

        {totalPages === 0 ? (
          <p className="text-sm text-ink-muted">This file has no readable pages.</p>
        ) : pageError ? (
          <div className="z-20 flex flex-col items-center gap-3 rounded-xl border border-red-500/30 bg-card px-6 py-5 text-center">
            <AlertCircle className="h-6 w-6 text-red-400" />
            <p className="text-sm text-red-200">Failed to render page {pageIndex + 1}.</p>
            <button
              type="button"
              onClick={() => {
                setPageError(false);
                setPageLoading(true);
              }}
              className="rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-white hover:bg-accent-hover"
            >
              Retry
            </button>
          </div>
        ) : (
          <>
            {pageLoading && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <Loader2 className="h-7 w-7 animate-spin text-accent" />
              </div>
            )}
            {currentUrl && (
              <img
                key={currentUrl}
                src={currentUrl}
                alt={`Page ${pageIndex + 1} of ${totalPages}`}
                onLoad={() => setPageLoading(false)}
                onError={() => {
                  setPageLoading(false);
                  setPageError(true);
                }}
                draggable={false}
                className={`max-h-full max-w-full rounded-sm object-contain shadow-2xl transition-opacity duration-150 ${
                  pageLoading ? 'opacity-20' : 'opacity-100'
                }`}
              />
            )}
          </>
        )}
      </div>

      {/* Bottom Controls */}
      <footer className="z-20 flex shrink-0 items-center justify-between gap-3 border-t border-line bg-card/90 px-3 py-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] backdrop-blur-md sm:px-5">
        <div className="flex items-center gap-1.5">
          {detail.prevIssueId && (
            <Link
              to={`/read/${encodeURIComponent(detail.prevIssueId)}`}
              title="Previous issue"
              aria-label="Previous issue"
              className="rounded-lg border border-line bg-obsidian p-2 text-ink-muted transition-colors hover:bg-card-hover hover:text-ink"
            >
              <SkipBack className="h-4 w-4" />
            </Link>
          )}
          <button
            type="button"
            onClick={goPrev}
            disabled={pageIndex === 0 && !detail.prevIssueId}
            className="inline-flex items-center gap-1 rounded-lg border border-line bg-obsidian px-3 py-2 text-xs font-medium text-ink transition-colors hover:bg-card-hover disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ChevronLeft className="h-4 w-4" />
            <span className="hidden sm:inline">Prev</span>
          </button>
        </div>

        <div className="flex min-w-0 flex-1 items-center gap-3 px-1">
          <input
            type="range"
            min={0}
            max={Math.max(0, totalPages - 1)}
            value={pageIndex}
            disabled={totalPages <= 1}
            onChange={(e) => goToPage(Number.parseInt(e.target.value, 10))}
            aria-label="Jump to page"
            className="h-1.5 w-full cursor-pointer accent-[#6366F1] disabled:opacity-40"
          />
        </div>

        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={goNext}
            disabled={pageIndex >= totalPages - 1 && !detail.nextIssueId}
            className="inline-flex items-center gap-1 rounded-lg bg-accent px-3 py-2 text-xs font-semibold text-white transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-40"
          >
            <span className="hidden sm:inline">Next</span>
            <ChevronRight className="h-4 w-4" />
          </button>
          {detail.nextIssueId && (
            <Link
              to={`/read/${encodeURIComponent(detail.nextIssueId)}`}
              title="Next issue"
              aria-label="Next issue"
              className="rounded-lg border border-line bg-obsidian p-2 text-ink-muted transition-colors hover:bg-card-hover hover:text-ink"
            >
              <SkipForward className="h-4 w-4" />
            </Link>
          )}
        </div>
      </footer>
    </div>
  );
}
