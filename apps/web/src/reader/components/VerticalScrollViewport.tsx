import { ArrowLeft, ArrowRight, CheckCircle2, Loader2 } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import type { ManifestPage } from '@seanic-view/shared';
import { api, formatIssueNumber } from '../../lib/api';
import { ResilientPageImage, type PageImageStatus } from './ResilientPageImage';

interface VerticalScrollViewportProps {
  issueId: string;
  issueTitle: string;
  issueNumberText: string | null;
  seriesId: string;
  nextIssueId: string | null;
  nextIssueUrl?: string | null;
  nextIssueLabel?: string | null;
  backUrl?: string;
  backLabel?: string;
  pages: ManifestPage[];
  activePage: number;
  jumpTarget: { pageIndex: number; token: number } | null;
  pageGap: boolean;
  targetWidth: number;
  autoTrim: boolean;
  filterCss?: string;
  resolvePageUrl?: (pageIndex: number, width: number, quality: number, trim: boolean) => string | null;
  onVisiblePageChange: (pageIndex: number) => void;
  onToggleHud: () => void;
}

const MOUNT_WINDOW = 6;

export function VerticalScrollViewport({
  issueId,
  issueTitle,
  issueNumberText,
  seriesId,
  nextIssueId,
  nextIssueUrl,
  nextIssueLabel,
  backUrl,
  backLabel,
  pages,
  activePage,
  jumpTarget,
  pageGap,
  targetWidth,
  autoTrim,
  filterCss,
  resolvePageUrl,
  onVisiblePageChange,
  onToggleHud,
}: VerticalScrollViewportProps) {
  const containerRef = useRef<HTMLDivElement | null>(null);
  const itemRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const ratiosRef = useRef<Map<number, number>>(new Map());
  const suppressObserverUntilRef = useRef<number>(0);
  const initialScrolledRef = useRef<boolean>(false);

  const [loadedPages, setLoadedPages] = useState<Set<number>>(() => new Set());
  const [erroredPages, setErroredPages] = useState<Set<number>>(() => new Set());
  const [mountedMaxRadiusPage, setMountedMaxRadiusPage] = useState(activePage);

  useEffect(() => {
    setMountedMaxRadiusPage(activePage);
  }, [activePage]);

  useEffect(() => {
    setLoadedPages(new Set());
    setErroredPages(new Set());
    initialScrolledRef.current = false;
  }, [issueId, autoTrim]);

  const visiblePosByIndex = useMemo(() => {
    const map = new Map<number, number>();
    pages.forEach((p, idx) => map.set(p.index, idx));
    return map;
  }, [pages]);
  const activeVisiblePos = visiblePosByIndex.get(mountedMaxRadiusPage) ?? 0;
  const firstVisiblePageIndex = pages[0]?.index ?? 0;

  // Initial scroll to resumed page on mount
  useEffect(() => {
    if (initialScrolledRef.current) return;
    initialScrolledRef.current = true;
    if (activePage !== firstVisiblePageIndex) {
      const target = itemRefs.current.get(activePage);
      if (target) {
        suppressObserverUntilRef.current = Date.now() + 500;
        target.scrollIntoView({ behavior: 'instant' as ScrollBehavior, block: 'start' });
      }
    }
  }, [activePage, firstVisiblePageIndex, pages.length]);

  // Programmatic jump from scrubber / filmstrip / bookmark
  useEffect(() => {
    if (!jumpTarget) return;
    const target = itemRefs.current.get(jumpTarget.pageIndex);
    if (!target) return;
    suppressObserverUntilRef.current = Date.now() + 550;
    target.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [jumpTarget]);

  // IntersectionObserver tracking which page is dominant in the viewport
  useEffect(() => {
    const root = containerRef.current;
    if (!root) return;

    ratiosRef.current.clear();
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          const raw = (entry.target as HTMLElement).dataset.pageIndex;
          if (raw === undefined) continue;
          const idx = Number.parseInt(raw, 10);
          if (entry.isIntersecting) {
            ratiosRef.current.set(idx, entry.intersectionRatio);
          } else {
            ratiosRef.current.delete(idx);
          }
        }

        if (Date.now() < suppressObserverUntilRef.current) return;

        let bestIdx = -1;
        let bestRatio = -1;
        for (const [idx, ratio] of ratiosRef.current.entries()) {
          if (ratio > bestRatio) {
            bestRatio = ratio;
            bestIdx = idx;
          }
        }
        if (bestIdx >= 0) {
          onVisiblePageChange(bestIdx);
        }
      },
      {
        root,
        threshold: [0.1, 0.25, 0.5, 0.75, 0.9],
      }
    );

    for (const el of itemRefs.current.values()) {
      observer.observe(el);
    }

    return () => observer.disconnect();
  }, [pages, onVisiblePageChange]);

  const pointerStartRef = useRef<{ x: number; y: number } | null>(null);
  const issueNum = formatIssueNumber(issueNumberText);

  return (
    <div
      ref={containerRef}
      style={{ touchAction: 'pan-y', overscrollBehaviorY: 'contain' }}
      onPointerDown={(e) => {
        pointerStartRef.current = { x: e.clientX, y: e.clientY };
      }}
      onPointerUp={(e) => {
        const start = pointerStartRef.current;
        pointerStartRef.current = null;
        if (!start) return;
        const target = e.target as HTMLElement | null;
        if (target?.closest('a, button')) return;
        if (Math.hypot(e.clientX - start.x, e.clientY - start.y) < 10) {
          onToggleHud();
        }
      }}
      className="h-full w-full overflow-y-auto overflow-x-hidden"
    >
      <div
        className={`mx-auto flex w-full max-w-[1100px] flex-col items-center pb-20 pt-2 ${
          pageGap ? 'gap-2.5 sm:gap-3.5' : 'gap-0'
        }`}
      >
        {pages.map((page, visiblePos) => {
          const shouldMount =
            Math.abs(visiblePos - activeVisiblePos) <= MOUNT_WINDOW || loadedPages.has(page.index);
          const isLoaded = loadedPages.has(page.index);
          const isErrored = erroredPages.has(page.index);
          const aspect = page.width && page.height ? `${page.width} / ${page.height}` : '2 / 3';

          return (
            <div
              key={page.index}
              data-page-index={page.index}
              ref={(el) => {
                if (el) itemRefs.current.set(page.index, el);
                else itemRefs.current.delete(page.index);
              }}
              style={!isLoaded || !autoTrim ? { aspectRatio: aspect } : undefined}
              className="relative flex w-full items-center justify-center bg-black/25"
            >
              {!isLoaded && !isErrored && (
                <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center gap-1.5 text-ink-subtle">
                  {shouldMount && <Loader2 className="h-5 w-5 animate-spin text-accent/80" />}
                  <span className="text-[11px] font-medium tabular-nums">Page {visiblePos + 1}</span>
                </div>
              )}
              {shouldMount &&
                (() => {
                  const src = resolvePageUrl
                    ? resolvePageUrl(page.index, targetWidth, 82, autoTrim)
                    : api.media.pageUrl(issueId, page.index, targetWidth, 82, autoTrim);
                  if (!src) return null;
                  return (
                    <ResilientPageImage
                      src={src}
                      alt={`Page ${visiblePos + 1}`}
                      pageNumberLabel={visiblePos + 1}
                      loading="lazy"
                      style={{ filter: filterCss }}
                      errorClassName="my-6 w-full max-w-xs"
                      imgClassName={`block h-auto w-full transition-opacity duration-200 ${
                        isLoaded ? 'opacity-100' : 'opacity-0'
                      }`}
                      onStatusChange={(nextStatus: PageImageStatus) => {
                        if (nextStatus === 'loaded') {
                          setErroredPages((prev) => {
                            if (!prev.has(page.index)) return prev;
                            const next = new Set(prev);
                            next.delete(page.index);
                            return next;
                          });
                          setLoadedPages((prev) => {
                            if (prev.has(page.index)) return prev;
                            const next = new Set(prev);
                            next.add(page.index);
                            return next;
                          });
                        } else if (nextStatus === 'error') {
                          setErroredPages((prev) => {
                            if (prev.has(page.index)) return prev;
                            const next = new Set(prev);
                            next.add(page.index);
                            return next;
                          });
                        } else if (nextStatus === 'loading') {
                          setErroredPages((prev) => {
                            if (!prev.has(page.index)) return prev;
                            const next = new Set(prev);
                            next.delete(page.index);
                            return next;
                          });
                        }
                      }}
                    />
                  );
                })()}
            </div>
          );
        })}

        {/* Inline End-of-Issue Footer */}
        <div className="mt-8 w-full max-w-md px-4 pb-8">
          <div className="rounded-2xl border border-line bg-card/90 p-6 text-center backdrop-blur-md">
            <CheckCircle2 className="mx-auto h-7 w-7 text-emerald-400" />
            <p className="mt-3 text-xs font-semibold tracking-wider text-emerald-400 uppercase">
              End of Issue
            </p>
            <h3 className="mt-1 text-base font-semibold text-ink">
              Finished {issueTitle}
              {issueNum ? <span className="ml-1 text-accent-hover">{issueNum}</span> : null}
            </h3>
            <div className="mt-4 flex flex-col gap-2 sm:flex-row sm:justify-center">
              <Link
                to={backUrl ?? `/series/${encodeURIComponent(seriesId)}`}
                className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-line bg-obsidian px-4 py-2.5 text-xs font-semibold text-ink hover:bg-card-hover"
              >
                <ArrowLeft className="h-3.5 w-3.5" />
                {backLabel ?? 'Back to Series'}
              </Link>
              {(nextIssueUrl ?? (nextIssueId ? `/read/${encodeURIComponent(nextIssueId)}` : null)) && (
                <Link
                  to={nextIssueUrl ?? `/read/${encodeURIComponent(nextIssueId!)}`}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl bg-accent px-4 py-2.5 text-xs font-semibold text-accent-fg hover:bg-accent-hover"
                >
                  <span className="max-w-[180px] truncate">
                    {nextIssueLabel ? `Next: ${nextIssueLabel}` : 'Next Issue'}
                  </span>
                  <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                </Link>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
