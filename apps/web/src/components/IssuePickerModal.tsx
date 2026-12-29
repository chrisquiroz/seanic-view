import { Loader2, Search, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { IssueSearchResult } from '@seanic-view/shared';
import { api, ApiError, formatIssueNumber, formatMediaTypeShort } from '../lib/api';
import { CoverImage } from './CoverImage';

interface IssuePickerModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  initialQuery?: string;
  onSelect: (issueId: string) => void | Promise<void>;
  onClose: () => void;
}

export function IssuePickerModal({
  open,
  title,
  subtitle,
  initialQuery = '',
  onSelect,
  onClose,
}: IssuePickerModalProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState(initialQuery);
  const [results, setResults] = useState<IssueSearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [selectingId, setSelectingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setQuery(initialQuery);
    setResults([]);
    setError(null);
    setSelectingId(null);
    const timer = setTimeout(() => inputRef.current?.focus(), 40);
    return () => clearTimeout(timer);
  }, [open, initialQuery]);

  useEffect(() => {
    if (!open) return;
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setLoading(false);
      setError(null);
      return;
    }

    let active = true;
    setLoading(true);
    setError(null);

    const timer = setTimeout(() => {
      api.library
        .searchIssues(trimmed, 25)
        .then((res) => {
          if (active) setResults(res.results);
        })
        .catch((err) => {
          if (active) setError(err instanceof ApiError ? err.message : 'Search failed');
        })
        .finally(() => {
          if (active) setLoading(false);
        });
    }, 220);

    return () => {
      active = false;
      clearTimeout(timer);
    };
  }, [open, query]);

  if (!open) return null;

  const handlePick = async (issueId: string) => {
    setSelectingId(issueId);
    setError(null);
    try {
      await onSelect(issueId);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to select issue');
    } finally {
      setSelectingId(null);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="issue-picker-title"
      onClick={onClose}
    >
      <div
        className="sv-panel sv-panel-enter flex max-h-[82vh] w-full max-w-xl flex-col overflow-hidden rounded-lg border border-line bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3 border-b border-line px-5 py-3.5">
          <div className="min-w-0">
            <h2 id="issue-picker-title" className="font-display text-base font-semibold text-ink">
              {title}
            </h2>
            {subtitle && <p className="mt-0.5 truncate text-xs text-ink-muted">{subtitle}</p>}
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close picker"
            className="rounded-md p-1 text-ink-muted hover:bg-card-hover hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="border-b border-line px-5 py-3">
          <div className="relative">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-ink-subtle" />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search series, issue number, or filename…"
              className="w-full rounded-xl border border-line bg-obsidian py-2 pr-3 pl-9 text-sm text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none"
            />
          </div>
          {error && (
            <p className="mt-2 text-xs text-red-300">{error}</p>
          )}
        </div>

        <div className="flex-1 overflow-y-auto px-3 py-2">
          {!query.trim() ? (
            <div className="px-4 py-12 text-center text-xs text-ink-subtle">
              Type a series name or issue number (e.g. &ldquo;Spider-Man 1&rdquo;) to search your library.
            </div>
          ) : loading ? (
            <div className="flex items-center justify-center gap-2 py-12 text-xs text-ink-muted">
              <Loader2 className="h-4 w-4 animate-spin text-accent" />
              Searching library…
            </div>
          ) : results.length === 0 ? (
            <div className="px-4 py-12 text-center text-xs text-ink-muted">
              No local issues matched &ldquo;{query.trim()}&rdquo;.
            </div>
          ) : (
            <ul className="space-y-1">
              {results.map(({ issue, series }) => {
                const num = formatIssueNumber(issue.issueNumberText);
                const busy = selectingId === issue.id;
                return (
                  <li key={issue.id}>
                    <button
                      type="button"
                      disabled={selectingId !== null}
                      onClick={() => void handlePick(issue.id)}
                      className="flex w-full items-center gap-3 rounded-xl px-2.5 py-2 text-left transition-colors hover:bg-card-hover disabled:opacity-50"
                    >
                      <div className="h-14 w-9 shrink-0 overflow-hidden rounded bg-obsidian ring-1 ring-line">
                        <CoverImage issueId={issue.id} alt={issue.title} />
                      </div>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-medium text-ink">
                          {series.title}
                          {num ? <span className="ml-1.5 text-accent-hover">{num}</span> : null}
                        </p>
                        <p className="truncate text-xs text-ink-muted">
                          {issue.title !== series.title ? issue.title : issue.fileName}
                        </p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-ink-subtle">
                          <span>{formatMediaTypeShort(series.mediaType)}</span>
                          {issue.year && <span>· {issue.year}</span>}
                          <span>· {issue.pageCount} pp</span>
                        </div>
                      </div>
                      {busy && <Loader2 className="h-4 w-4 shrink-0 animate-spin text-accent" />}
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </div>
    </div>
  );
}
