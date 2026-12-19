import { BookOpen, Calendar, Heart, Lock, Pencil, Plus, X } from 'lucide-react';
import { Link } from 'react-router-dom';
import type { Issue, UserIssueMeta } from '@seanic-view/shared';
import { formatIssueNumber } from '../lib/api';
import { CoverImage } from './CoverImage';
import { StarRating } from './StarRating';

interface IssueInfoModalProps {
  issue: Issue | null;
  seriesTitle: string;
  isAdmin?: boolean;
  onClose: () => void;
  onUpdateMeta: (issueId: string, patch: { isFavorite?: boolean; rating?: number | null }) => void;
  onAddToShelf: (issue: Issue) => void;
  onEditMetadata?: (issue: Issue) => void;
}

function splitPeople(raw: string | null): string[] {
  if (!raw) return [];
  return raw
    .split(/[,;]/)
    .map((s) => s.trim())
    .filter(Boolean);
}

function TagGroup({
  label,
  items,
  onNavigate,
}: {
  label: string;
  items: string[];
  onNavigate: () => void;
}) {
  if (items.length === 0) return null;
  return (
    <div>
      <h4 className="mb-1.5 text-[11px] font-semibold tracking-wider text-ink-subtle uppercase">{label}</h4>
      <div className="flex flex-wrap gap-1.5">
        {items.map((item) => (
          <Link
            key={item}
            to={`/library?q=${encodeURIComponent(item)}`}
            onClick={onNavigate}
            className="rounded-md border border-line bg-obsidian px-2 py-0.5 text-xs text-ink-muted transition-colors hover:border-accent/60 hover:text-accent-hover"
          >
            {item}
          </Link>
        ))}
      </div>
    </div>
  );
}

export function IssueInfoModal({
  issue,
  seriesTitle,
  isAdmin = false,
  onClose,
  onUpdateMeta,
  onAddToShelf,
  onEditMetadata,
}: IssueInfoModalProps) {
  if (!issue) return null;

  const meta: UserIssueMeta = issue.userMeta ?? { isFavorite: false, rating: null, updatedAt: null };
  const num = formatIssueNumber(issue.issueNumberText);
  const writers = splitPeople(issue.writer);
  const pencillers = splitPeople(issue.penciller);

  const sourceLabel =
    issue.externalSource === 'metron'
      ? 'Metron'
      : issue.externalSource === 'comicvine'
        ? 'Comic Vine'
        : issue.hasComicInfo
          ? 'ComicInfo.xml'
          : null;

  return (
    <div
      className="fixed inset-0 z-50 flex justify-end bg-black/70 backdrop-blur-xs"
      role="dialog"
      aria-modal="true"
      aria-label="Issue details"
      onClick={onClose}
    >
      <aside
        className="flex h-full w-full max-w-md flex-col border-l border-line bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <p className="truncate text-xs font-medium text-ink-muted">{seriesTitle}</p>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close issue info"
            className="rounded-lg p-1 text-ink-muted hover:bg-card-hover hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-5 overflow-y-auto p-5">
          <div className="flex gap-4">
            <div className="sv-poster w-28 shrink-0 overflow-hidden rounded-md bg-card-elevated ring-1 ring-black/15">
              <div className="aspect-[2/3]">
                <CoverImage issueId={issue.id} alt={issue.title} />
              </div>
            </div>
            <div className="flex min-w-0 flex-1 flex-col justify-between">
              <div>
                <div className="flex flex-wrap items-center gap-1.5">
                  {num && (
                    <span className="rounded-sm bg-accent/95 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-accent-fg">
                      {num}
                    </span>
                  )}
                  <span className="rounded-sm bg-obsidian px-1.5 py-0.5 text-[10px] font-semibold text-ink-muted uppercase ring-1 ring-line">
                    {issue.fileExtension}
                  </span>
                  {sourceLabel && (
                    <span className="rounded-sm bg-obsidian px-1.5 py-0.5 text-[10px] font-medium text-ink-subtle ring-1 ring-line">
                      {sourceLabel}
                    </span>
                  )}
                  {issue.metadataLocked && (
                    <span
                      title="Metadata locked against automatic overwrites"
                      className="inline-flex items-center gap-0.5 rounded-sm bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium text-accent-text"
                    >
                      <Lock className="h-2.5 w-2.5" />
                      Locked
                    </span>
                  )}
                </div>
                <h2 className="mt-2 font-display text-base font-semibold leading-snug text-ink">
                  {issue.title}
                </h2>
                <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-xs tabular-nums text-ink-subtle">
                  <span>{issue.pageCount} pages</span>
                  {(issue.releaseDate || issue.year) && (
                    <span className="inline-flex items-center gap-1">
                      <Calendar className="h-3 w-3" />
                      {issue.releaseDate ?? issue.year}
                    </span>
                  )}
                </div>
              </div>

              <div className="mt-3 flex flex-wrap items-center gap-2">
                <Link
                  to={`/read/${encodeURIComponent(issue.id)}`}
                  onClick={onClose}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-fg hover:bg-accent-hover"
                >
                  <BookOpen className="h-3.5 w-3.5" />
                  Read
                </Link>
                <button
                  type="button"
                  onClick={() => onUpdateMeta(issue.id, { isFavorite: !meta.isFavorite })}
                  aria-label={meta.isFavorite ? 'Remove favorite' : 'Add favorite'}
                  className={`rounded-lg border p-1.5 transition-colors ${
                    meta.isFavorite
                      ? 'border-rose-500/40 bg-rose-500/15 text-rose-400'
                      : 'border-line bg-obsidian text-ink-muted hover:text-ink'
                  }`}
                >
                  <Heart className={`h-3.5 w-3.5 ${meta.isFavorite ? 'fill-current' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => onAddToShelf(issue)}
                  className="inline-flex items-center gap-1 rounded-lg border border-line bg-obsidian px-2.5 py-1.5 text-xs font-medium text-ink-muted hover:bg-card-hover hover:text-ink"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Shelf
                </button>
                {isAdmin && onEditMetadata && (
                  <button
                    type="button"
                    onClick={() => onEditMetadata(issue)}
                    className="inline-flex items-center gap-1 rounded-lg border border-line bg-obsidian px-2.5 py-1.5 text-xs font-medium text-ink-muted hover:border-accent/60 hover:bg-card-hover hover:text-ink"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    Edit
                  </button>
                )}
              </div>
            </div>
          </div>

          {/* Personal Rating */}
          <div className="flex items-center justify-between rounded-md border border-line bg-obsidian/50 px-3.5 py-2.5">
            <span className="text-xs font-medium text-ink-muted">Your Rating</span>
            <StarRating
              value={meta.rating}
              onChange={(rating) => onUpdateMeta(issue.id, { rating })}
              label="Issue rating"
            />
          </div>

          {/* Synopsis */}
          {issue.summary ? (
            <div>
              <h3 className="mb-1.5 text-[11px] font-semibold tracking-wider text-ink-subtle uppercase">
                Synopsis
              </h3>
              <p className="whitespace-pre-line text-sm leading-relaxed text-ink-muted">{issue.summary}</p>
            </div>
          ) : (
            <p className="text-xs italic text-ink-subtle">No synopsis available for this issue yet.</p>
          )}

          {/* Metadata Links */}
          <div className="space-y-4 border-t border-line pt-4">
            {issue.publisher && (
              <TagGroup label="Publisher" items={[issue.publisher]} onNavigate={onClose} />
            )}
            <TagGroup label="Writers" items={writers} onNavigate={onClose} />
            <TagGroup label="Pencillers / Artists" items={pencillers} onNavigate={onClose} />
            <TagGroup label="Story Arcs" items={issue.storyArcs} onNavigate={onClose} />
            <TagGroup label="Characters" items={issue.characters} onNavigate={onClose} />
            <TagGroup label="Teams" items={issue.teams} onNavigate={onClose} />
            <TagGroup label="Tags" items={issue.tags} onNavigate={onClose} />
          </div>

          <div className="border-t border-line pt-3 text-[11px] text-ink-subtle">
            <p className="truncate font-mono" title={issue.fileName}>
              {issue.fileName}
            </p>
          </div>
        </div>
      </aside>
    </div>
  );
}
