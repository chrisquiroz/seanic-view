import {
  ArrowLeft,
  Bookmark as BookmarkIcon,
  ChevronLeft,
  ChevronRight,
  Columns2,
  GalleryHorizontalEnd,
  HardDrive,
  ListOrdered,
  Maximize2,
  Minimize2,
  ScanEye,
  ScrollText,
  Settings2,
} from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Bookmark, ReadingListContext, ReadingMode } from '@seanic-view/shared';
import { formatIssueNumber } from '../../lib/api';

interface ReaderHudProps {
  visible: boolean;
  seriesId: string;
  seriesTitle: string;
  issueTitle: string;
  issueNumberText: string | null;
  backTo?: string;
  backLabel?: string;
  readingList?: ReadingListContext | null;
  isOfflineCopy?: boolean;
  isOnline?: boolean;
  readingMode: ReadingMode;
  pageLabel: string;
  stepHint?: string | null;
  currentPage: number;
  totalPages: number;
  isBookmarked: boolean;
  bookmarks: Bookmark[];
  bookmarkPositions?: Array<{ id: string; position: number }>;
  filmstripOpen: boolean;
  isFullscreen: boolean;
  canGoPrev: boolean;
  canGoNext: boolean;
  onModeChange: (mode: ReadingMode) => void;
  onToggleBookmark: () => void;
  onToggleSettings: () => void;
  onToggleFilmstrip: () => void;
  onToggleFullscreen: () => void;
  onPrev: () => void;
  onNext: () => void;
  onScrubStart: () => void;
  onScrubChange: (pageIndex: number) => void;
  onScrubEnd: (pageIndex: number) => void;
}

const MODE_BUTTONS: Array<{ mode: ReadingMode; label: string; icon: typeof Columns2; keyHint: string }> = [
  { mode: 'fit', label: 'Fit', icon: Columns2, keyHint: '1' },
  { mode: 'scroll', label: 'Scroll', icon: ScrollText, keyHint: '2' },
  { mode: 'panel', label: 'Panel', icon: ScanEye, keyHint: '3' },
];

export function ReaderHud({
  visible,
  seriesId,
  seriesTitle,
  issueTitle,
  issueNumberText,
  backTo,
  backLabel,
  readingList,
  isOfflineCopy = false,
  isOnline = true,
  readingMode,
  pageLabel,
  stepHint,
  currentPage,
  totalPages,
  isBookmarked,
  bookmarks,
  bookmarkPositions,
  filmstripOpen,
  isFullscreen,
  canGoPrev,
  canGoNext,
  onModeChange,
  onToggleBookmark,
  onToggleSettings,
  onToggleFilmstrip,
  onToggleFullscreen,
  onPrev,
  onNext,
  onScrubStart,
  onScrubChange,
  onScrubEnd,
}: ReaderHudProps) {
  const issueNum = formatIssueNumber(issueNumberText);
  const maxPage = Math.max(0, totalPages - 1);
  const resolvedBackTo = backTo ?? `/series/${encodeURIComponent(seriesId)}`;
  const resolvedBackLabel = backLabel ?? 'Series';
  const markers =
    bookmarkPositions ?? bookmarks.map((bm) => ({ id: bm.id, position: bm.pageIndex }));

  return (
    <>
      {/* Top Bar */}
      <header
        onClick={(e) => e.stopPropagation()}
        className={`fixed inset-x-0 top-0 z-30 flex items-center justify-between gap-2 border-b border-line/80 bg-card-elevated/92 px-3 py-2 pt-[calc(0.5rem+env(safe-area-inset-top))] backdrop-blur-xl transition-all duration-200 sm:px-4 ${
          visible ? 'translate-y-0 opacity-100' : 'pointer-events-none -translate-y-full opacity-0'
        }`}
      >
        {/* Left: Back & Title */}
        <div className="flex min-w-0 flex-1 items-center gap-2.5">
          <Link
            to={resolvedBackTo}
            aria-label={`Back to ${resolvedBackLabel.toLowerCase()}`}
            className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-lg border border-line bg-obsidian/80 px-2.5 text-xs font-medium text-ink-muted transition-colors hover:bg-card-hover hover:text-ink"
          >
            <ArrowLeft className="h-4 w-4" />
            <span className="hidden md:inline">{resolvedBackLabel}</span>
          </Link>
          <div className="min-w-0">
            <p className="truncate text-xs font-semibold text-ink sm:text-sm">
              {issueTitle}
              {issueNum ? <span className="ml-1.5 text-accent-hover">{issueNum}</span> : null}
            </p>
            <div className="hidden items-center gap-1.5 text-[11px] text-ink-subtle sm:flex">
              <span className="truncate">{seriesTitle}</span>
              {readingList && (
                <span className="inline-flex shrink-0 items-center gap-1 rounded-full border border-accent/30 bg-accent-soft px-2 py-0.5 text-[10px] font-medium text-accent-hover">
                  <ListOrdered className="h-2.5 w-2.5" />
                  <span className="max-w-[140px] truncate">{readingList.name}</span>
                  <span className="tabular-nums">
                    • {readingList.position} / {readingList.totalMatched}
                  </span>
                </span>
              )}
              {isOfflineCopy && (
                <span
                  title={isOnline ? 'Reading from local offline download' : 'Offline Mode — reading downloaded copy'}
                  className="inline-flex shrink-0 items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-500/15 px-2 py-0.5 text-[10px] font-medium text-emerald-300"
                >
                  <HardDrive className="h-2.5 w-2.5" />
                  {isOnline ? 'Downloaded' : 'Offline'}
                </span>
              )}
            </div>
            {readingList && (
              <p className="truncate text-[10px] font-medium text-accent-hover sm:hidden">
                {readingList.name} • {readingList.position}/{readingList.totalMatched}
              </p>
            )}
          </div>
        </div>

        {/* Center: 3-Way Mode Switcher */}
        <div
          className="inline-flex shrink-0 items-center rounded-xl border border-line bg-obsidian/90 p-0.5"
          role="group"
          aria-label="Reading mode"
        >
          {MODE_BUTTONS.map(({ mode, label, icon: Icon, keyHint }) => {
            const active = readingMode === mode;
            return (
              <button
                key={mode}
                type="button"
                title={`${label} mode (${keyHint})`}
                onClick={() => onModeChange(mode)}
                className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors ${
                  active ? 'bg-accent text-accent-fg shadow-sm' : 'text-ink-muted hover:text-ink'
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">{label}</span>
              </button>
            );
          })}
        </div>

        {/* Right: Actions */}
        <div className="flex shrink-0 items-center gap-1">
          <button
            type="button"
            onClick={onToggleBookmark}
            title={isBookmarked ? 'Remove bookmark (B)' : 'Bookmark page (B)'}
            aria-label={isBookmarked ? 'Remove bookmark' : 'Bookmark page'}
            className={`rounded-lg p-2 transition-colors ${
              isBookmarked
                ? 'bg-amber-500/15 text-amber-400 ring-1 ring-amber-500/30'
                : 'text-ink-muted hover:bg-card-hover hover:text-ink'
            }`}
          >
            <BookmarkIcon className={`h-4 w-4 ${isBookmarked ? 'fill-current' : ''}`} />
          </button>

          <button
            type="button"
            onClick={onToggleSettings}
            title="Reader settings (S)"
            aria-label="Reader settings"
            className="rounded-lg p-2 text-ink-muted transition-colors hover:bg-card-hover hover:text-ink"
          >
            <Settings2 className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onToggleFullscreen}
            title={isFullscreen ? 'Exit fullscreen (F)' : 'Fullscreen (F)'}
            aria-label={isFullscreen ? 'Exit fullscreen' : 'Fullscreen'}
            className="hidden rounded-lg p-2 text-ink-muted transition-colors hover:bg-card-hover hover:text-ink sm:inline-flex"
          >
            {isFullscreen ? <Minimize2 className="h-4 w-4" /> : <Maximize2 className="h-4 w-4" />}
          </button>
        </div>
      </header>

      {/* Bottom Bar */}
      <footer
        onClick={(e) => e.stopPropagation()}
        className={`fixed inset-x-0 bottom-0 z-30 flex items-center gap-2.5 border-t border-line/80 bg-card-elevated/92 px-3 py-2.5 pb-[calc(0.625rem+env(safe-area-inset-bottom))] backdrop-blur-xl transition-all duration-200 sm:gap-3 sm:px-4 ${
          visible ? 'translate-y-0 opacity-100' : 'pointer-events-none translate-y-full opacity-0'
        }`}
      >
        <button
          type="button"
          onClick={onToggleFilmstrip}
          title="Page thumbnails"
          aria-label="Toggle thumbnail filmstrip"
          className={`shrink-0 rounded-lg border p-2 transition-colors ${
            filmstripOpen
              ? 'border-accent bg-accent-soft text-accent-hover'
              : 'border-line bg-obsidian/80 text-ink-muted hover:bg-card-hover hover:text-ink'
          }`}
        >
          <GalleryHorizontalEnd className="h-4 w-4" />
        </button>

        <button
          type="button"
          onClick={onPrev}
          disabled={!canGoPrev}
          aria-label="Previous"
          className="inline-flex h-9 shrink-0 items-center justify-center rounded-lg border border-line bg-obsidian/80 px-2.5 text-ink transition-colors hover:bg-card-hover disabled:cursor-not-allowed disabled:opacity-35"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>

        {/* Scrubber with bookmark dots */}
        <div className="relative flex min-w-0 flex-1 items-center py-2">
          {maxPage > 0 && markers.length > 0 && (
            <div className="pointer-events-none absolute inset-x-2 top-1/2 -translate-y-1/2">
              {markers.map((bm) => (
                <span
                  key={bm.id}
                  className="absolute top-1/2 h-2 w-1 -translate-x-1/2 -translate-y-1/2 rounded-full bg-amber-400"
                  style={{ left: `${(Math.max(0, Math.min(maxPage, bm.position)) / maxPage) * 100}%` }}
                />
              ))}
            </div>
          )}
          <input
            type="range"
            min={0}
            max={maxPage}
            value={Math.min(currentPage, maxPage)}
            disabled={totalPages <= 1}
            onPointerDown={onScrubStart}
            onTouchStart={onScrubStart}
            onChange={(e) => onScrubChange(Number.parseInt(e.target.value, 10))}
            onPointerUp={(e) => onScrubEnd(Number.parseInt(e.currentTarget.value, 10))}
            onTouchEnd={(e) => onScrubEnd(Number.parseInt(e.currentTarget.value, 10))}
            onKeyUp={(e) => onScrubEnd(Number.parseInt(e.currentTarget.value, 10))}
            aria-label="Jump to page"
            className="relative z-10 h-1.5 w-full cursor-pointer accent-[var(--sv-accent)] disabled:opacity-40"
          />
        </div>

        <button
          type="button"
          onClick={onNext}
          disabled={!canGoNext}
          aria-label="Next"
          className="inline-flex h-9 shrink-0 items-center justify-center rounded-lg bg-accent px-2.5 text-accent-fg transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-35"
        >
          <ChevronRight className="h-4 w-4" />
        </button>

        <div className="hidden shrink-0 flex-col items-end sm:flex">
          <span className="rounded-md bg-obsidian px-2 py-0.5 text-xs font-semibold tabular-nums text-ink ring-1 ring-line">
            {pageLabel}
          </span>
          {stepHint && <span className="mt-0.5 text-[10px] tabular-nums text-ink-subtle">{stepHint}</span>}
        </div>
        <span className="shrink-0 text-[11px] font-semibold tabular-nums text-ink sm:hidden">
          {pageLabel}
        </span>
      </footer>
    </>
  );
}
