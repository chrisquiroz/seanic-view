import { ArrowLeft, BookOpen, Check, CheckCircle2, Circle, Layers, Loader2 } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { SeriesDetailResponse } from '@seanic-view/shared';
import { CoverImage } from '../components/CoverImage';
import {
  api,
  ApiError,
  formatIssueNumber,
  formatMediaTypeLabel,
  getLocalActivityDate,
} from '../lib/api';

export function SeriesDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<SeriesDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyIssueId, setBusyIssueId] = useState<string | null>(null);

  const loadSeries = useCallback(async (seriesId: string, showSpinner = false) => {
    if (showSpinner) setLoading(true);
    setError(null);
    try {
      const res = await api.library.getSeries(seriesId);
      setData(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to load series');
    } finally {
      if (showSpinner) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!id) return;
    void loadSeries(id, true);
  }, [id, loadSeries]);

  const handleToggleIssueRead = async (issueId: string, currentlyCompleted: boolean) => {
    if (!id || busyIssueId) return;
    setBusyIssueId(issueId);
    try {
      await api.reader.markProgress(issueId, !currentlyCompleted, getLocalActivityDate());
      await loadSeries(id, false);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update read status');
    } finally {
      setBusyIssueId(null);
    }
  };

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center gap-2 text-sm text-ink-muted">
        <Loader2 className="h-5 w-5 animate-spin text-accent" />
        Loading series…
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="space-y-4">
        <Link
          to="/"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-muted hover:text-ink"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Library
        </Link>
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
          {error}
        </div>
      </div>
    );
  }

  if (!data) return null;

  const { series, issues, siblingSeries, resumeIssueId, resumeIssueNumberText, resumeState } = data;
  const readCount = series.readIssueCount ?? 0;
  const inProgCount = series.inProgressIssueCount ?? 0;
  const seriesPct = series.progressPercent ?? 0;
  const hasSeriesProgress = readCount > 0 || inProgCount > 0;
  const isSeriesComplete = issues.length > 0 && readCount >= issues.length;

  const resumeNum = formatIssueNumber(resumeIssueNumberText);
  const ctaLabel =
    resumeState === 'continue'
      ? `Continue Reading${resumeNum ? ` · ${resumeNum}` : ''}`
      : resumeState === 'reread'
        ? `Re-read${resumeNum ? ` ${resumeNum}` : ''}`
        : `Start Issue${resumeNum ? ` ${resumeNum}` : ''}`;

  return (
    <div className="space-y-8">
      {/* Breadcrumb */}
      <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
        <Link to="/" className="inline-flex items-center gap-1 transition-colors hover:text-ink">
          <ArrowLeft className="h-3.5 w-3.5" />
          Library
        </Link>
        {series.franchiseGroup && (
          <>
            <span>/</span>
            <Link
              to={`/?view=franchise&franchise=${encodeURIComponent(series.franchiseGroup)}`}
              className="inline-flex items-center gap-1 text-accent-hover transition-colors hover:text-ink"
            >
              <Layers className="h-3 w-3" />
              {series.franchiseGroup}
            </Link>
          </>
        )}
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {/* Hero */}
      <section className="flex flex-col gap-6 rounded-2xl border border-line bg-card p-5 sm:flex-row sm:p-6">
        <div className="w-40 shrink-0 self-center overflow-hidden rounded-xl border border-line shadow-lg sm:w-44 sm:self-start">
          <div className="aspect-[2/3] w-full">
            <CoverImage issueId={series.coverIssueId} alt={series.title} />
          </div>
        </div>

        <div className="flex min-w-0 flex-1 flex-col justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-obsidian px-2.5 py-0.5 text-[11px] font-medium text-ink-muted ring-1 ring-line">
                {formatMediaTypeLabel(series.mediaType)}
              </span>
              {series.publisher && (
                <span className="text-xs font-medium text-ink-muted">{series.publisher}</span>
              )}
              {series.startYear && (
                <span className="text-xs text-ink-subtle">{series.startYear}</span>
              )}
              {isSeriesComplete && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-emerald-300 ring-1 ring-emerald-500/30">
                  <Check className="h-3 w-3" />
                  Completed
                </span>
              )}
            </div>

            <h1 className="mt-2.5 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
              {series.title}
            </h1>

            <p className="mt-1.5 text-sm text-ink-muted">
              {issues.length} {issues.length === 1 ? 'issue' : 'issues'}
              {hasSeriesProgress ? ` · ${readCount} of ${issues.length} read` : ''}
            </p>

            {hasSeriesProgress && (
              <div className="mt-3 max-w-sm">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-obsidian ring-1 ring-line">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
                      isSeriesComplete ? 'bg-emerald-500' : 'bg-accent'
                    }`}
                    style={{ width: `${isSeriesComplete ? 100 : Math.max(seriesPct, inProgCount > 0 ? 6 : 0)}%` }}
                  />
                </div>
              </div>
            )}

            {series.summary && (
              <p className="mt-4 max-w-3xl text-sm leading-relaxed text-ink-muted">{series.summary}</p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {resumeIssueId && (
              <Link
                to={`/read/${encodeURIComponent(resumeIssueId)}`}
                className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-accent-hover"
              >
                <BookOpen className="h-4 w-4" />
                {ctaLabel}
              </Link>
            )}
          </div>
        </div>
      </section>

      {/* Sibling Series in Same Franchise */}
      {siblingSeries.length > 0 && (
        <section className="space-y-2.5">
          <h2 className="text-xs font-semibold tracking-wider text-ink-subtle uppercase">
            Also in {series.franchiseGroup}
          </h2>
          <div className="flex flex-wrap gap-2">
            {siblingSeries.map((sib) => (
              <Link
                key={sib.id}
                to={`/series/${encodeURIComponent(sib.id)}`}
                className="inline-flex items-center gap-2 rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:border-accent/60 hover:bg-card-hover"
              >
                <span>{sib.title}</span>
                <span className="rounded bg-obsidian px-1.5 py-0.5 text-[10px] tabular-nums text-ink-subtle">
                  {sib.issueCount}
                </span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Issues Grid */}
      <section className="space-y-4">
        <h2 className="text-base font-semibold text-ink">Issues</h2>

        {issues.length === 0 ? (
          <p className="text-sm text-ink-muted">No readable issues were found in this series.</p>
        ) : (
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
            {issues.map((issue) => {
              const numLabel = formatIssueNumber(issue.issueNumberText);
              const prog = issue.progress ?? null;
              const isRead = Boolean(prog?.isCompleted);
              const isReading = Boolean(prog && !prog.isCompleted);
              const pct = isRead
                ? 100
                : prog && issue.pageCount > 0
                  ? Math.min(99, Math.max(4, Math.round(((prog.currentPage + 1) / issue.pageCount) * 100)))
                  : 0;
              const isBusy = busyIssueId === issue.id;

              return (
                <div
                  key={issue.id}
                  className="group flex flex-col overflow-hidden rounded-xl border border-line bg-card transition-all duration-200 hover:-translate-y-0.5 hover:border-accent/60 hover:shadow-lg hover:shadow-black/40"
                >
                  <Link
                    to={`/read/${encodeURIComponent(issue.id)}`}
                    className="relative aspect-[2/3] w-full overflow-hidden"
                  >
                    <CoverImage issueId={issue.id} alt={issue.title} />
                    {numLabel && (
                      <span className="absolute top-2 left-2 rounded-md bg-accent/90 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-white shadow">
                        {numLabel}
                      </span>
                    )}
                    <span className="absolute top-2 right-2 rounded-md bg-obsidian/80 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-ink-muted uppercase ring-1 ring-white/10 backdrop-blur-sm">
                      {issue.fileExtension}
                    </span>
                    <span className="absolute right-2 bottom-2.5 rounded-md bg-obsidian/85 px-2 py-0.5 text-[11px] tabular-nums text-ink ring-1 ring-white/10 backdrop-blur-sm">
                      {issue.pageCount}p
                    </span>
                    {(isRead || isReading) && (
                      <div className="absolute inset-x-0 bottom-0 h-1 bg-black/60">
                        <div
                          className={`h-full ${isRead ? 'bg-emerald-500' : 'bg-accent'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    )}
                  </Link>

                  <div className="flex flex-1 flex-col justify-between gap-2 p-3">
                    <div>
                      <Link
                        to={`/read/${encodeURIComponent(issue.id)}`}
                        className="line-clamp-2 text-xs font-medium leading-snug text-ink group-hover:text-accent-hover sm:text-sm"
                        title={issue.title}
                      >
                        {issue.title}
                      </Link>
                      {(issue.year || issue.volume !== null) && (
                        <p className="mt-1 text-[11px] text-ink-subtle">
                          {[issue.volume !== null ? `Vol. ${issue.volume}` : null, issue.year]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-1 pt-0.5">
                      {isRead ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                          Read
                        </span>
                      ) : isReading ? (
                        <span className="inline-flex items-center gap-1 rounded-md bg-accent-soft px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-accent-hover">
                          Reading · p.{(prog?.currentPage ?? 0) + 1}
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-md bg-obsidian px-1.5 py-0.5 text-[10px] font-medium text-ink-subtle ring-1 ring-line">
                          Unread
                        </span>
                      )}

                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleToggleIssueRead(issue.id, isRead)}
                        title={isRead ? 'Mark as unread' : 'Mark as read'}
                        aria-label={isRead ? `Mark ${issue.title} unread` : `Mark ${issue.title} read`}
                        className={`rounded-md p-1 transition-colors disabled:opacity-40 ${
                          isRead
                            ? 'text-emerald-400 hover:bg-emerald-500/15'
                            : 'text-ink-subtle hover:bg-card-hover hover:text-ink'
                        }`}
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : isRead ? (
                          <CheckCircle2 className="h-3.5 w-3.5" />
                        ) : (
                          <Circle className="h-3.5 w-3.5" />
                        )}
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
