import {
  ArrowRight,
  BookOpen,
  Clock,
  Dices,
  FolderOpen,
  Loader2,
  Play,
  RefreshCw,
  Settings,
  X,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { HomeDashboardResponse, MediaType, SurpriseResponse } from '@seanic-view/shared';
import { CoverImage } from '../components/CoverImage';
import { useAuth } from '../context/AuthContext';
import { api, ApiError, formatIssueNumber, formatMediaTypeLabel, formatMediaTypeShort } from '../lib/api';

const SURPRISE_BUTTONS: Array<{ mediaType: MediaType; label: string }> = [
  { mediaType: 'COMIC', label: 'Random Comic Issue' },
  { mediaType: 'STRIP', label: 'Random Comic Strip' },
  { mediaType: 'MAGAZINE', label: 'Random Magazine' },
];

export function HomePage() {
  const { user } = useAuth();
  const [data, setData] = useState<HomeDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [recentTab, setRecentTab] = useState<'issues' | 'series'>('issues');

  const [surpriseLoading, setSurpriseLoading] = useState<MediaType | null>(null);
  const [surpriseType, setSurpriseType] = useState<MediaType>('COMIC');
  const [surprisePick, setSurprisePick] = useState<SurpriseResponse['pick']>(null);
  const [surpriseEmpty, setSurpriseEmpty] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    setLoading(true);
    api.home
      .get()
      .then((res) => {
        if (active) setData(res);
      })
      .catch((err) => {
        if (active) setError(err instanceof ApiError ? err.message : 'Unable to load home dashboard');
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  const handleSurprise = async (mediaType: MediaType) => {
    setSurpriseLoading(mediaType);
    setSurpriseType(mediaType);
    setSurpriseEmpty(null);
    try {
      const res = await api.home.surprise(mediaType);
      if (res.pick) {
        setSurprisePick(res.pick);
      } else {
        setSurprisePick(null);
        setSurpriseEmpty(`No ${formatMediaTypeLabel(mediaType).toLowerCase()}s found in your library yet.`);
      }
    } catch (err) {
      setSurpriseEmpty(err instanceof ApiError ? err.message : 'Unable to pick a random issue');
    } finally {
      setSurpriseLoading(null);
    }
  };

  if (loading) {
    return (
      <div className="space-y-8">
        <div className="h-8 w-48 animate-pulse rounded-lg bg-card" />
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-4 lg:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="overflow-hidden rounded-xl border border-line bg-card">
              <div className="aspect-[2/3] animate-pulse bg-card-elevated" />
              <div className="space-y-2 p-3">
                <div className="h-3.5 w-3/4 animate-pulse rounded bg-card-hover" />
                <div className="h-3 w-1/2 animate-pulse rounded bg-card-elevated" />
              </div>
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
        {error ?? 'Unable to load dashboard'}
      </div>
    );
  }

  const isEmptyLibrary = data.recentSeries.length === 0 && data.recentIssues.length === 0;

  return (
    <div className="space-y-10">
      {/* Greeting */}
      <div className="flex flex-col gap-2 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">
            Welcome back{user?.displayName ? `, ${user.displayName}` : ''}
          </h1>
          <p className="mt-1 text-sm text-ink-muted">Pick up right where you left off or discover something next.</p>
        </div>
        <Link
          to="/library"
          className="inline-flex items-center gap-1.5 self-start text-xs font-semibold text-accent-hover transition-colors hover:text-ink sm:self-auto"
        >
          Browse full library
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {isEmptyLibrary ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-line bg-card/50 px-6 py-20 text-center">
          <FolderOpen className="h-10 w-10 text-ink-subtle/70" strokeWidth={1.5} />
          <h2 className="mt-4 text-base font-semibold text-ink">Your library is empty</h2>
          <p className="mt-1.5 max-w-md text-sm text-ink-muted">
            {user?.role === 'ADMIN'
              ? 'Head to Admin Settings to add your comic, strip, or magazine folders and run your first scan.'
              : 'Ask your administrator to add and scan a library folder.'}
          </p>
          {user?.role === 'ADMIN' && (
            <Link
              to="/admin"
              className="mt-5 inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-fg hover:bg-accent-hover"
            >
              <Settings className="h-4 w-4" />
              Open Admin Settings
            </Link>
          )}
        </div>
      ) : (
        <>
          {/* Continue Reading / On Deck */}
          <section className="space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Play className="h-4 w-4 text-accent" />
                <h2 className="text-base font-semibold text-ink">Continue Reading & On Deck</h2>
              </div>
              {data.onDeck.length > 0 && (
                <span className="text-xs text-ink-subtle">{data.onDeck.length} queued</span>
              )}
            </div>

            {data.onDeck.length === 0 ? (
              <div className="rounded-2xl border border-line bg-card/60 px-5 py-8 text-center">
                <p className="text-sm text-ink-muted">
                  Nothing in progress yet. Start any issue and it will appear here alongside your next unread issue.
                </p>
              </div>
            ) : (
              <div className="flex gap-4 overflow-x-auto pb-2">
                {data.onDeck.map((item) => {
                  const num = formatIssueNumber(item.issue.issueNumberText);
                  const pct =
                    item.kind === 'in_progress' && item.progress && item.issue.pageCount > 0
                      ? Math.min(
                          99,
                          Math.max(4, Math.round(((item.progress.currentPage + 1) / item.issue.pageCount) * 100))
                        )
                      : 0;
                  return (
                    <Link
                      key={item.issue.id}
                      to={`/read/${encodeURIComponent(item.issue.id)}`}
                      className="group flex w-36 shrink-0 flex-col overflow-hidden rounded-xl border border-line bg-card transition-all duration-200 hover:-translate-y-0.5 hover:border-accent/60 hover:shadow-lg hover:shadow-black/40 sm:w-40"
                    >
                      <div className="relative aspect-[2/3] w-full overflow-hidden">
                        <CoverImage issueId={item.issue.id} alt={item.issue.title} />
                        <span
                          className={`absolute top-2 left-2 rounded-md px-1.5 py-0.5 text-[10px] font-semibold tracking-wide uppercase shadow ${
                            item.kind === 'in_progress'
                              ? 'bg-accent/90 text-accent-fg'
                              : 'sv-on-dark bg-emerald-600/90 text-white'
                          }`}
                        >
                          {item.kind === 'in_progress' ? 'Resume' : 'Next Up'}
                        </span>
                        {num && (
                          <span className="absolute top-2 right-2 rounded-md bg-obsidian/85 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-ink ring-1 ring-line">
                            {num}
                          </span>
                        )}
                        {item.kind === 'in_progress' && (
                          <div className="absolute inset-x-0 bottom-0 h-1 bg-black/60">
                            <div className="h-full bg-accent" style={{ width: `${pct}%` }} />
                          </div>
                        )}
                      </div>
                      <div className="p-2.5">
                        <p className="truncate text-xs font-semibold text-ink group-hover:text-accent-hover">
                          {item.series.title}
                        </p>
                        <p className="mt-0.5 truncate text-[11px] text-ink-subtle">
                          {item.kind === 'in_progress' && item.progress
                            ? `Page ${item.progress.currentPage + 1} of ${item.issue.pageCount}`
                            : `${item.issue.pageCount} pages`}
                        </p>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>

          {/* Surprise Me */}
          <section className="space-y-4">
            <div className="flex flex-col gap-3 rounded-2xl border border-line bg-card/80 p-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex items-start gap-3">
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-accent-soft text-accent-hover ring-1 ring-accent/30">
                  <Dices className="h-5 w-5" />
                </div>
                <div>
                  <h2 className="text-base font-semibold text-ink">Surprise Me</h2>
                  <p className="text-xs text-ink-muted">Roll a random unread pick from your collection.</p>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {SURPRISE_BUTTONS.map(({ mediaType, label }) => (
                  <button
                    key={mediaType}
                    type="button"
                    disabled={surpriseLoading !== null}
                    onClick={() => void handleSurprise(mediaType)}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-obsidian px-3.5 py-2 text-xs font-semibold text-ink transition-colors hover:border-accent/60 hover:bg-card-hover disabled:opacity-50"
                  >
                    {surpriseLoading === mediaType ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
                    ) : (
                      <Dices className="h-3.5 w-3.5 text-accent-hover" />
                    )}
                    {label}
                  </button>
                ))}
              </div>
            </div>

            {surpriseEmpty && (
              <p className="text-xs text-ink-muted">{surpriseEmpty}</p>
            )}

            {surprisePick && (
              <div className="relative flex flex-col gap-4 rounded-2xl border border-accent/40 bg-card p-4 shadow-xl sm:flex-row sm:items-center sm:p-5">
                <button
                  type="button"
                  onClick={() => setSurprisePick(null)}
                  aria-label="Dismiss pick"
                  className="absolute top-3 right-3 rounded-lg p-1 text-ink-subtle hover:bg-card-hover hover:text-ink"
                >
                  <X className="h-4 w-4" />
                </button>
                <div className="w-24 shrink-0 overflow-hidden rounded-xl border border-line shadow sm:w-28">
                  <div className="aspect-[2/3]">
                    <CoverImage issueId={surprisePick.issue.id} alt={surprisePick.issue.title} />
                  </div>
                </div>
                <div className="min-w-0 flex-1 pr-6">
                  <span className="rounded-md bg-accent-soft px-2 py-0.5 text-[10px] font-semibold tracking-wide text-accent-hover uppercase">
                    Random {formatMediaTypeLabel(surprisePick.series.mediaType)}
                  </span>
                  <h3 className="mt-2 truncate text-lg font-semibold text-ink">
                    {surprisePick.series.title}
                    {formatIssueNumber(surprisePick.issue.issueNumberText)
                      ? ` ${formatIssueNumber(surprisePick.issue.issueNumberText)}`
                      : ''}
                  </h3>
                  <p className="truncate text-xs text-ink-muted">
                    {[
                      surprisePick.issue.title !== surprisePick.series.title ? surprisePick.issue.title : null,
                      surprisePick.issue.year,
                      `${surprisePick.issue.pageCount} pages`,
                    ]
                      .filter(Boolean)
                      .join(' · ')}
                  </p>
                  {surprisePick.issue.summary && (
                    <p className="mt-2 line-clamp-2 text-xs leading-relaxed text-ink-subtle">
                      {surprisePick.issue.summary}
                    </p>
                  )}
                  <div className="mt-4 flex flex-wrap gap-2">
                    <Link
                      to={`/read/${encodeURIComponent(surprisePick.issue.id)}`}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-xs font-semibold text-accent-fg hover:bg-accent-hover"
                    >
                      <BookOpen className="h-3.5 w-3.5" />
                      Read Now
                    </Link>
                    <button
                      type="button"
                      disabled={surpriseLoading !== null}
                      onClick={() => void handleSurprise(surpriseType)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-obsidian px-3 py-2 text-xs font-medium text-ink hover:bg-card-hover"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${surpriseLoading ? 'animate-spin' : ''}`} />
                      Roll Again
                    </button>
                    <Link
                      to={`/series/${encodeURIComponent(surprisePick.series.id)}`}
                      className="inline-flex items-center rounded-lg border border-line bg-obsidian px-3 py-2 text-xs font-medium text-ink-muted hover:bg-card-hover hover:text-ink"
                    >
                      View Series
                    </Link>
                  </div>
                </div>
              </div>
            )}
          </section>

          {/* Recently Added */}
          <section className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-2">
                <Clock className="h-4 w-4 text-accent" />
                <h2 className="text-base font-semibold text-ink">Recently Added</h2>
              </div>
              <div className="inline-flex rounded-xl border border-line bg-card p-0.5 text-xs">
                <button
                  type="button"
                  onClick={() => setRecentTab('issues')}
                  className={`rounded-lg px-2.5 py-1 font-medium transition-colors ${
                    recentTab === 'issues' ? 'bg-card-hover text-ink ring-1 ring-line-strong' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  Issues
                </button>
                <button
                  type="button"
                  onClick={() => setRecentTab('series')}
                  className={`rounded-lg px-2.5 py-1 font-medium transition-colors ${
                    recentTab === 'series' ? 'bg-card-hover text-ink ring-1 ring-line-strong' : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  Series
                </button>
              </div>
            </div>

            {recentTab === 'issues' ? (
              <div className="flex gap-4 overflow-x-auto pb-2">
                {data.recentIssues.map(({ issue, series }) => {
                  const num = formatIssueNumber(issue.issueNumberText);
                  return (
                    <Link
                      key={issue.id}
                      to={`/read/${encodeURIComponent(issue.id)}`}
                      className="group flex w-36 shrink-0 flex-col overflow-hidden rounded-xl border border-line bg-card transition-all duration-200 hover:-translate-y-0.5 hover:border-accent/60 sm:w-40"
                    >
                      <div className="relative aspect-[2/3] w-full overflow-hidden">
                        <CoverImage issueId={issue.id} alt={issue.title} />
                        {num && (
                          <span className="absolute top-2 left-2 rounded-md bg-accent/90 px-1.5 py-0.5 text-[10px] font-semibold text-accent-fg">
                            {num}
                          </span>
                        )}
                        <span className="absolute top-2 right-2 rounded-md bg-obsidian/80 px-1.5 py-0.5 text-[10px] font-medium text-ink-muted uppercase ring-1 ring-line">
                          {formatMediaTypeShort(series.mediaType)}
                        </span>
                      </div>
                      <div className="p-2.5">
                        <p className="truncate text-xs font-semibold text-ink group-hover:text-accent-hover">
                          {series.title}
                        </p>
                        <p className="mt-0.5 truncate text-[11px] text-ink-subtle" title={issue.title}>
                          {issue.title}
                        </p>
                      </div>
                    </Link>
                  );
                })}
              </div>
            ) : (
              <div className="flex gap-4 overflow-x-auto pb-2">
                {data.recentSeries.map((s) => (
                  <Link
                    key={s.id}
                    to={`/series/${encodeURIComponent(s.id)}`}
                    className="group flex w-36 shrink-0 flex-col overflow-hidden rounded-xl border border-line bg-card transition-all duration-200 hover:-translate-y-0.5 hover:border-accent/60 sm:w-40"
                  >
                    <div className="relative aspect-[2/3] w-full overflow-hidden">
                      <CoverImage issueId={s.coverIssueId} alt={s.title} />
                      <span className="absolute top-2 left-2 rounded-md bg-obsidian/80 px-1.5 py-0.5 text-[10px] font-medium text-ink-muted uppercase ring-1 ring-line">
                        {formatMediaTypeShort(s.mediaType)}
                      </span>
                      <span className="absolute right-2 bottom-2 rounded-md bg-obsidian/85 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-ink ring-1 ring-line">
                        {s.issueCount}
                      </span>
                    </div>
                    <div className="p-2.5">
                      <p className="truncate text-xs font-semibold text-ink group-hover:text-accent-hover">
                        {s.title}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] text-ink-subtle">
                        {s.publisher ?? (s.startYear ? String(s.startYear) : `${s.issueCount} issues`)}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>
        </>
      )}
    </div>
  );
}
