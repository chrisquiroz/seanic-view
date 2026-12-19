import { Bookmark as BookmarkIcon, Trash2, X } from 'lucide-react';
import { useEffect, useMemo, useRef, useState } from 'react';
import type { Bookmark, ManifestPage } from '@seanic-view/shared';
import { api } from '../../lib/api';

interface ThumbnailFilmstripProps {
  open: boolean;
  issueId: string;
  pages: ManifestPage[];
  activePageIndices: number[];
  bookmarks: Bookmark[];
  autoTrim: boolean;
  resolvePageUrl?: (pageIndex: number, width: number, quality: number, trim: boolean) => string | null;
  onSelectPage: (pageIndex: number) => void;
  onDeleteBookmark: (bookmarkId: string) => void;
  onClose: () => void;
}

export function ThumbnailFilmstrip({
  open,
  issueId,
  pages,
  activePageIndices,
  bookmarks,
  autoTrim,
  resolvePageUrl,
  onSelectPage,
  onDeleteBookmark,
  onClose,
}: ThumbnailFilmstripProps) {
  const [tab, setTab] = useState<'pages' | 'bookmarks'>('pages');
  const activeRef = useRef<HTMLButtonElement | null>(null);

  const activeSet = useMemo(() => new Set(activePageIndices), [activePageIndices]);
  const bookmarkByPage = useMemo(() => new Map(bookmarks.map((b) => [b.pageIndex, b])), [bookmarks]);
  const visiblePosByIndex = useMemo(() => {
    const map = new Map<number, number>();
    pages.forEach((p, i) => map.set(p.index, i));
    return map;
  }, [pages]);

  useEffect(() => {
    if (open && tab === 'pages' && activeRef.current) {
      activeRef.current.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' });
    }
  }, [open, tab]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-x-0 bottom-[68px] z-30 border-t border-line bg-card-elevated/95 backdrop-blur-xl sm:bottom-[64px]"
      onClick={(e) => e.stopPropagation()}
    >
      <div className="flex items-center justify-between border-b border-line/70 px-4 py-2">
        <div className="flex items-center gap-1.5">
          <button
            type="button"
            onClick={() => setTab('pages')}
            className={`rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
              tab === 'pages'
                ? 'bg-accent-soft text-accent-hover ring-1 ring-accent/30'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            Pages ({pages.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('bookmarks')}
            className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-xs font-medium transition-colors ${
              tab === 'bookmarks'
                ? 'bg-accent-soft text-accent-hover ring-1 ring-accent/30'
                : 'text-ink-muted hover:text-ink'
            }`}
          >
            <BookmarkIcon className="h-3 w-3" />
            Bookmarks ({bookmarks.length})
          </button>
        </div>

        <button
          type="button"
          onClick={onClose}
          aria-label="Close filmstrip"
          className="rounded-md p-1 text-ink-muted hover:bg-card-hover hover:text-ink"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {tab === 'pages' ? (
        <div className="flex gap-2.5 overflow-x-auto px-4 py-3">
          {pages.map((page, visiblePos) => {
            const isActive = activeSet.has(page.index);
            const hasBookmark = bookmarkByPage.has(page.index);
            return (
              <button
                key={page.index}
                ref={isActive ? activeRef : undefined}
                type="button"
                onClick={() => onSelectPage(page.index)}
                className={`group relative flex shrink-0 flex-col items-center gap-1 rounded-lg p-1 transition-all ${
                  isActive
                    ? 'bg-accent/20 ring-2 ring-accent'
                    : 'hover:bg-card-hover'
                }`}
              >
                <div
                  className={`relative h-24 overflow-hidden rounded bg-obsidian ring-1 ring-line ${
                    page.isWideSpread ? 'w-32' : 'w-16'
                  }`}
                >
                  {(() => {
                    const src = resolvePageUrl
                      ? resolvePageUrl(page.index, 220, 72, autoTrim)
                      : api.media.pageUrl(issueId, page.index, 220, 72, autoTrim);
                    if (!src) return <div className="h-full w-full animate-pulse bg-card-hover" />;
                    return (
                      <img
                        src={src}
                        alt={`Page ${visiblePos + 1}`}
                        loading="lazy"
                        decoding="async"
                        className="h-full w-full object-cover"
                      />
                    );
                  })()}
                  {hasBookmark && (
                    <span className="absolute top-1 right-1 rounded bg-amber-500 p-0.5 text-black shadow">
                      <BookmarkIcon className="h-2.5 w-2.5 fill-current" />
                    </span>
                  )}
                </div>
                <span
                  className={`text-[10px] font-semibold tabular-nums ${
                    isActive ? 'text-accent-hover' : 'text-ink-subtle group-hover:text-ink'
                  }`}
                >
                  {visiblePos + 1}
                </span>
              </button>
            );
          })}
        </div>
      ) : bookmarks.length === 0 ? (
        <div className="px-4 py-8 text-center text-xs text-ink-muted">
          No bookmarks yet. Tap the bookmark icon (or press <kbd className="rounded bg-card px-1.5 py-0.5 text-[10px] ring-1 ring-line">B</kbd>) to save the current page.
        </div>
      ) : (
        <div className="flex gap-3 overflow-x-auto px-4 py-3">
          {bookmarks.map((bm) => (
            <div
              key={bm.id}
              className="flex shrink-0 items-center gap-2.5 rounded-xl border border-line bg-card p-2"
            >
              <button
                type="button"
                onClick={() => onSelectPage(bm.pageIndex)}
                className="flex items-center gap-2.5 text-left"
              >
                {(() => {
                  const src = resolvePageUrl
                    ? resolvePageUrl(bm.pageIndex, 220, 72, autoTrim)
                    : api.media.pageUrl(issueId, bm.pageIndex, 220, 72, autoTrim);
                  if (!src) return <div className="h-16 w-11 rounded bg-card-hover ring-1 ring-line" />;
                  return (
                    <img
                      src={src}
                      alt={`Page ${bm.pageIndex + 1}`}
                      loading="lazy"
                      className="h-16 w-11 rounded object-cover ring-1 ring-line"
                    />
                  );
                })()}
                <div className="pr-1">
                  <p className="text-xs font-semibold text-ink">
                    {(() => {
                      const pos = visiblePosByIndex.get(bm.pageIndex);
                      return pos !== undefined
                        ? `Page ${pos + 1}`
                        : `Page ${bm.pageIndex + 1} (hidden)`;
                    })()}
                  </p>
                  {bm.label && <p className="max-w-[140px] truncate text-[11px] text-ink-muted">{bm.label}</p>}
                </div>
              </button>
              <button
                type="button"
                onClick={() => onDeleteBookmark(bm.id)}
                title="Remove bookmark"
                aria-label={`Remove bookmark on page ${bm.pageIndex + 1}`}
                className="rounded-md p-1.5 text-ink-subtle hover:bg-red-500/10 hover:text-red-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
