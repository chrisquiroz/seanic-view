import {
  ArrowRight,
  BookOpen,
  Clock,
  Compass,
  FolderOpen,
  Globe,
  Heart,
  ImagePlus,
  Layers,
  ListOrdered,
  Play,
  Settings,
  Sparkles,
  Star,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { FranchiseSummaryOption, HomeDashboardResponse } from '@seanic-view/shared';
import { CoverImage } from '../components/CoverImage';
import { CoverUploadModal } from '../components/CoverUploadModal';
import { useAuth } from '../context/AuthContext';
import { api, ApiError, formatIssueNumber, formatMediaTypeShort } from '../lib/api';

export function HomePage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const [data, setData] = useState<HomeDashboardResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [recentTab, setRecentTab] = useState<'issues' | 'series'>('issues');
  const [coverModalFranchise, setCoverModalFranchise] = useState<FranchiseSummaryOption | null>(null);

  const loadHome = useCallback(async (showSpinner = false) => {
    if (showSpinner) setLoading(true);
    setError(null);
    try {
      const res = await api.home.get();
      setData(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load home dashboard');
    } finally {
      if (showSpinner) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadHome(true);
  }, [loadHome]);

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
          <p className="mt-1 text-sm text-ink-muted">
            Pick up right where you left off or explore tailored runs from your collection.
          </p>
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
          {/* 1. Continue Reading & On Deck */}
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
                  Nothing in progress yet. Open any issue and it will appear here alongside your next unread issue.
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

          {/* 2. Recommended For You */}
          {data.recommended.length > 0 && (
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Sparkles className="h-4 w-4 text-accent" />
                  <h2 className="text-base font-semibold text-ink">Recommended For You</h2>
                </div>
                <span className="text-xs text-ink-subtle">Picked from your taste & library</span>
              </div>

              <div className="flex gap-4 overflow-x-auto pb-2">
                {data.recommended.map(({ series: s, reason }) => (
                  <Link
                    key={s.id}
                    to={`/series/${encodeURIComponent(s.id)}`}
                    className="group flex w-36 shrink-0 flex-col overflow-hidden rounded-xl border border-line bg-card transition-all duration-200 hover:-translate-y-0.5 hover:border-accent/60 hover:shadow-lg hover:shadow-black/40 sm:w-40"
                  >
                    <div className="relative aspect-[2/3] w-full overflow-hidden">
                      <CoverImage
                        issueId={s.coverIssueId}
                        src={s.customCoverUrl ?? null}
                        alt={s.title}
                      />
                      <span className="absolute top-2 left-2 rounded-md bg-obsidian/80 px-1.5 py-0.5 text-[10px] font-medium text-ink-muted uppercase ring-1 ring-line backdrop-blur-sm">
                        {formatMediaTypeShort(s.mediaType)}
                      </span>
                      {(s.userMeta?.isFavorite || s.userMeta?.rating) && (
                        <span className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-md bg-obsidian/85 px-1.5 py-0.5 text-[10px] font-semibold text-ink ring-1 ring-line">
                          {s.userMeta.isFavorite && (
                            <Heart className="h-2.5 w-2.5 fill-rose-400 text-rose-400" />
                          )}
                          {s.userMeta.rating && (
                            <span className="inline-flex items-center gap-0.5 text-amber-300 tabular-nums">
                              <Star className="h-2.5 w-2.5 fill-amber-400 text-amber-400" />
                              {s.userMeta.rating}
                            </span>
                          )}
                        </span>
                      )}
                      <span className="absolute right-2 bottom-2 rounded-md bg-obsidian/85 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-ink ring-1 ring-line">
                        {s.issueCount}
                      </span>
                    </div>
                    <div className="flex flex-1 flex-col justify-between p-2.5">
                      <p
                        className="line-clamp-1 text-xs font-semibold text-ink group-hover:text-accent-hover"
                        title={s.title}
                      >
                        {s.title}
                      </p>
                      <p className="mt-1 truncate text-[11px] font-medium text-accent-text" title={reason}>
                        {reason}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {/* 3. Browse by Franchise */}
          {data.franchises.length > 0 && (
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Layers className="h-4 w-4 text-accent" />
                  <h2 className="text-base font-semibold text-ink">Browse by Franchise</h2>
                </div>
                <Link
                  to="/library?view=franchise"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-accent-hover transition-colors hover:text-ink"
                >
                  All franchises
                  <ArrowRight className="h-3 w-3" />
                </Link>
              </div>

              <div className="flex gap-4 overflow-x-auto pb-2">
                {data.franchises.map((f) => (
                  <div
                    key={f.franchiseKey}
                    className="group relative flex w-36 shrink-0 flex-col overflow-hidden rounded-xl border border-line bg-card transition-all duration-200 hover:-translate-y-0.5 hover:border-accent/60 hover:shadow-lg hover:shadow-black/40 sm:w-40"
                  >
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setCoverModalFranchise(f);
                        }}
                        title={`Change cover for ${f.name}`}
                        aria-label={`Change cover for ${f.name}`}
                        className="sv-on-dark absolute top-2 right-2 z-10 rounded-lg bg-black/75 p-1.5 text-white/90 opacity-0 backdrop-blur-sm transition-opacity group-hover:opacity-100 focus:opacity-100 hover:bg-accent hover:text-accent-fg"
                      >
                        <ImagePlus className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <Link
                      to={`/library?franchise=${encodeURIComponent(f.name)}`}
                      className="flex flex-1 flex-col"
                    >
                      <div className="relative aspect-[2/3] w-full overflow-hidden">
                        <CoverImage
                          issueId={f.coverIssueId}
                          src={f.customCoverUrl}
                          alt={f.name}
                        />
                        <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-md bg-accent/90 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-accent-fg uppercase shadow">
                          <Layers className="h-2.5 w-2.5" />
                          Franchise
                        </span>
                        <span className="absolute right-2 bottom-2 rounded-md bg-obsidian/85 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-ink ring-1 ring-line backdrop-blur-sm">
                          {f.seriesCount} series
                        </span>
                      </div>
                      <div className="p-2.5">
                        <p
                          className="truncate text-xs font-semibold text-ink group-hover:text-accent-hover"
                          title={f.name}
                        >
                          {f.name}
                        </p>
                        <p className="mt-0.5 truncate text-[11px] text-ink-subtle">
                          {f.issueCount} {f.issueCount === 1 ? 'issue' : 'issues'}
                        </p>
                      </div>
                    </Link>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* 4. Start a New Run (Unread Series) */}
          {data.unreadRuns.length > 0 && (
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Compass className="h-4 w-4 text-accent" />
                  <h2 className="text-base font-semibold text-ink">Start a New Run</h2>
                </div>
                <span className="text-xs text-ink-subtle">Unread runs waiting in your collection</span>
              </div>

              <div className="flex gap-4 overflow-x-auto pb-2">
                {data.unreadRuns.map((s) => (
                  <Link
                    key={s.id}
                    to={`/series/${encodeURIComponent(s.id)}`}
                    className="group flex w-36 shrink-0 flex-col overflow-hidden rounded-xl border border-line bg-card transition-all duration-200 hover:-translate-y-0.5 hover:border-accent/60 hover:shadow-lg hover:shadow-black/40 sm:w-40"
                  >
                    <div className="relative aspect-[2/3] w-full overflow-hidden">
                      <CoverImage
                        issueId={s.coverIssueId}
                        src={s.customCoverUrl ?? null}
                        alt={s.title}
                      />
                      <span className="absolute top-2 left-2 rounded-md bg-obsidian/80 px-1.5 py-0.5 text-[10px] font-medium text-ink-muted uppercase ring-1 ring-line">
                        {formatMediaTypeShort(s.mediaType)}
                      </span>
                      <span className="absolute right-2 bottom-2 rounded-md bg-obsidian/85 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-ink ring-1 ring-line">
                        {s.issueCount}
                      </span>
                    </div>
                    <div className="p-2.5">
                      <p
                        className="truncate text-xs font-semibold text-ink group-hover:text-accent-hover"
                        title={s.title}
                      >
                        {s.title}
                      </p>
                      <p className="mt-0.5 truncate text-[11px] text-ink-subtle">
                        {s.publisher ??
                          (s.startYear
                            ? `${s.startYear} · ${s.issueCount} ${s.issueCount === 1 ? 'issue' : 'issues'}`
                            : `${s.issueCount} ${s.issueCount === 1 ? 'issue' : 'issues'}`)}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {/* 5. Active Reading Lists */}
          {data.activeReadingLists.length > 0 && (
            <section className="space-y-4">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <ListOrdered className="h-4 w-4 text-accent" />
                  <h2 className="text-base font-semibold text-ink">Active Reading Lists</h2>
                </div>
                <Link
                  to="/reading-lists"
                  className="inline-flex items-center gap-1 text-xs font-semibold text-accent-hover transition-colors hover:text-ink"
                >
                  All reading lists
                  <ArrowRight className="h-3 w-3" />
                </Link>
              </div>

              <div className="grid gap-3.5 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {data.activeReadingLists.map((list) => {
                  const isCompleted = list.matchedCount > 0 && list.readCount >= list.matchedCount;
                  return (
                    <div
                      key={list.id}
                      className="group flex flex-col justify-between gap-3 rounded-2xl border border-line bg-card p-3.5 transition-all hover:border-accent/60 hover:shadow-lg hover:shadow-black/30"
                    >
                      <Link
                        to={`/reading-lists/${encodeURIComponent(list.id)}`}
                        className="flex items-start gap-3"
                      >
                        {/* Compact cover thumbnail */}
                        <div className="grid h-16 w-12 shrink-0 overflow-hidden rounded-lg border border-line bg-obsidian">
                          <CoverImage issueId={list.coverIssueIds[0] ?? null} alt={list.name} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <h3 className="truncate text-sm font-semibold text-ink group-hover:text-accent-hover">
                              {list.name}
                            </h3>
                            {list.isSharedWithAll && (
                              <span
                                title="Shared reading list"
                                className="inline-flex shrink-0 items-center gap-0.5 rounded bg-accent-soft px-1.5 py-0.5 text-[10px] font-medium text-accent-text"
                              >
                                <Globe className="h-2.5 w-2.5" />
                              </span>
                            )}
                          </div>
                          <p className="mt-1 text-xs text-ink-muted tabular-nums">
                            {list.readCount} of {list.matchedCount} read
                            {list.missingCount > 0 ? ` · ${list.missingCount} missing` : ''}
                          </p>
                          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-obsidian ring-1 ring-line">
                            <div
                              className={`h-full rounded-full ${isCompleted ? 'bg-emerald-500' : 'bg-accent'}`}
                              style={{ width: `${list.progressPercent}%` }}
                            />
                          </div>
                        </div>
                      </Link>

                      <div className="flex items-center justify-between gap-2 border-t border-line/70 pt-2.5">
                        <Link
                          to={`/reading-lists/${encodeURIComponent(list.id)}`}
                          className="text-[11px] font-medium text-ink-muted hover:text-ink"
                        >
                          View order
                        </Link>
                        {list.resumeIssueId && (
                          <Link
                            to={`/read/${encodeURIComponent(list.resumeIssueId)}?listId=${encodeURIComponent(list.id)}`}
                            className="inline-flex items-center gap-1 rounded-lg bg-accent px-2.5 py-1 text-[11px] font-semibold text-accent-fg transition-colors hover:bg-accent-hover"
                          >
                            <BookOpen className="h-3 w-3" />
                            {list.readCount > 0 && !isCompleted ? 'Continue' : isCompleted ? 'Re-read' : 'Start'}
                          </Link>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            </section>
          )}

          {/* 6. Recently Added */}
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
                      <CoverImage
                        issueId={s.coverIssueId}
                        src={s.customCoverUrl ?? null}
                        alt={s.title}
                      />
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

      {/* Admin Franchise Cover Upload Modal */}
      <CoverUploadModal
        open={Boolean(coverModalFranchise)}
        title={coverModalFranchise?.name ?? ''}
        subtitle="Franchise Cover"
        currentCustomCoverUrl={coverModalFranchise?.customCoverUrl ?? null}
        fallbackIssueId={coverModalFranchise?.coverIssueId ?? null}
        onUpload={async (dataUrl) => {
          if (!coverModalFranchise) return;
          await api.admin.catalog.uploadFranchiseCover(coverModalFranchise.name, dataUrl);
          await loadHome(false);
        }}
        onReset={async () => {
          if (!coverModalFranchise) return;
          await api.admin.catalog.deleteFranchiseCover(coverModalFranchise.name);
          await loadHome(false);
        }}
        onClose={() => setCoverModalFranchise(null)}
      />
    </div>
  );
}
