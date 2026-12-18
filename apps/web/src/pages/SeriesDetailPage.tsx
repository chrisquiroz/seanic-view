import { ArrowLeft, BookOpen, Layers, Loader2 } from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { SeriesDetailResponse } from '@seanic-view/shared';
import { CoverImage } from '../components/CoverImage';
import { api, ApiError, formatIssueNumber, formatMediaTypeLabel } from '../lib/api';

export function SeriesDetailPage() {
  const { id } = useParams<{ id: string }>();
  const [data, setData] = useState<SeriesDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!id) return;
    let active = true;
    setLoading(true);
    setError(null);

    api.library
      .getSeries(id)
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof ApiError ? err.message : 'Failed to load series');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [id]);

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center gap-2 text-sm text-ink-muted">
        <Loader2 className="h-5 w-5 animate-spin text-accent" />
        Loading series…
      </div>
    );
  }

  if (error || !data) {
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
          {error ?? 'Series not found'}
        </div>
      </div>
    );
  }

  const { series, issues, siblingSeries } = data;
  const firstIssue = issues[0];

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
            </div>

            <h1 className="mt-2.5 text-2xl font-semibold tracking-tight text-ink sm:text-3xl">
              {series.title}
            </h1>

            <p className="mt-1.5 text-sm text-ink-muted">
              {issues.length} {issues.length === 1 ? 'issue' : 'issues'}
            </p>

            {series.summary && (
              <p className="mt-4 max-w-3xl text-sm leading-relaxed text-ink-muted">{series.summary}</p>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-3">
            {firstIssue && (
              <Link
                to={`/read/${encodeURIComponent(firstIssue.id)}`}
                className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2.5 text-sm font-semibold text-white transition-colors hover:bg-accent-hover"
              >
                <BookOpen className="h-4 w-4" />
                Start Reading
                {formatIssueNumber(firstIssue.issueNumberText)
                  ? ` ${formatIssueNumber(firstIssue.issueNumberText)}`
                  : ''}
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
              return (
                <Link
                  key={issue.id}
                  to={`/read/${encodeURIComponent(issue.id)}`}
                  className="group flex flex-col overflow-hidden rounded-xl border border-line bg-card transition-all duration-200 hover:-translate-y-0.5 hover:border-accent/60 hover:shadow-lg hover:shadow-black/40"
                >
                  <div className="relative aspect-[2/3] w-full overflow-hidden">
                    <CoverImage issueId={issue.id} alt={issue.title} />
                    {numLabel && (
                      <span className="absolute top-2 left-2 rounded-md bg-accent/90 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-white shadow">
                        {numLabel}
                      </span>
                    )}
                    <span className="absolute top-2 right-2 rounded-md bg-obsidian/80 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-ink-muted uppercase ring-1 ring-white/10 backdrop-blur-sm">
                      {issue.fileExtension}
                    </span>
                    <span className="absolute right-2 bottom-2 rounded-md bg-obsidian/85 px-2 py-0.5 text-[11px] tabular-nums text-ink ring-1 ring-white/10 backdrop-blur-sm">
                      {issue.pageCount}p
                    </span>
                  </div>
                  <div className="flex flex-1 flex-col justify-between p-3">
                    <h3
                      className="line-clamp-2 text-xs font-medium leading-snug text-ink group-hover:text-accent-hover sm:text-sm"
                      title={issue.title}
                    >
                      {issue.title}
                    </h3>
                    {(issue.year || issue.volume !== null) && (
                      <p className="mt-1 text-[11px] text-ink-subtle">
                        {[issue.volume !== null ? `Vol. ${issue.volume}` : null, issue.year]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    )}
                  </div>
                </Link>
              );
            })}
          </div>
        )}
      </section>
    </div>
  );
}
