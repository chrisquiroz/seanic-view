import {
  ArrowRight,
  BookOpen,
  FolderOpen,
  Globe,
  Heart,
  ImagePlus,
  Settings,
  Star,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { FranchiseSummaryOption, HomeDashboardResponse } from '@seanic-view/shared';
import { CoverImage } from '../components/CoverImage';
import { CoverUploadModal } from '../components/CoverUploadModal';
import { useAuth } from '../context/AuthContext';
import { api, ApiError, formatIssueNumber } from '../lib/api';

function SectionHeader({
  title,
  count,
  action,
}: {
  title: string;
  count?: number;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex items-baseline justify-between gap-3 border-b border-line/70 pb-2.5">
      <div className="flex items-baseline gap-2.5">
        <h2 className="font-display text-base font-semibold tracking-tight text-ink sm:text-[17px]">
          {title}
        </h2>
        {typeof count === 'number' && count > 0 && (
          <span className="text-xs tabular-nums text-ink-subtle">{count}</span>
        )}
      </div>
      {action}
    </div>
  );
}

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
        <div className="h-7 w-44 animate-pulse rounded-md bg-card" />
        <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-4 lg:grid-cols-6">
          {Array.from({ length: 6 }).map((_, i) => (
            <div key={i} className="space-y-2">
              <div className="aspect-[2/3] animate-pulse rounded-md bg-card-elevated" />
              <div className="h-3.5 w-3/4 animate-pulse rounded-sm bg-card-hover" />
              <div className="h-3 w-1/2 animate-pulse rounded-sm bg-card-elevated" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (error || !data) {
    return (
      <div className="rounded-md border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
        {error ?? 'Unable to load dashboard'}
      </div>
    );
  }

  const onDeck = data.onDeck ?? [];
  const recommended = data.recommended ?? [];
  const franchises = data.franchises ?? [];
  const unreadRuns = data.unreadRuns ?? [];
  const activeReadingLists = data.activeReadingLists ?? [];
  const recentIssues = data.recentIssues ?? [];
  const recentSeries = data.recentSeries ?? [];

  const isEmptyLibrary = recentSeries.length === 0 && recentIssues.length === 0;

  return (
    <div className="space-y-10">
      {/* Editorial Top Bar */}
      <div className="flex items-baseline justify-between gap-4">
        <h1 className="font-display text-2xl font-semibold tracking-tight text-ink sm:text-[26px]">
          {user?.displayName ? `Welcome back, ${user.displayName}` : 'Home'}
        </h1>
        <Link
          to="/library"
          className="inline-flex shrink-0 items-center gap-1 text-xs font-medium text-ink-muted transition-colors hover:text-accent-text"
        >
          Full library
          <ArrowRight className="h-3.5 w-3.5" />
        </Link>
      </div>

      {isEmptyLibrary ? (
        <div className="sv-panel flex flex-col items-center justify-center rounded-lg border border-dashed border-line bg-card/50 px-6 py-20 text-center">
          <FolderOpen className="h-8 w-8 text-ink-subtle/60" strokeWidth={1.5} />
          <h2 className="mt-3 font-display text-base font-semibold text-ink">Library is empty</h2>
          <p className="mt-1 max-w-sm text-xs text-ink-muted">
            {user?.role === 'ADMIN'
              ? 'Add a library folder in Admin Settings and run a scan.'
              : 'Ask your administrator to add and scan a library folder.'}
          </p>
          {user?.role === 'ADMIN' && (
            <Link
              to="/admin"
              className="mt-5 inline-flex items-center gap-1.5 rounded-md bg-accent px-3.5 py-2 text-xs font-semibold text-accent-fg hover:bg-accent-hover"
            >
              <Settings className="h-3.5 w-3.5" />
              Admin Settings
            </Link>
          )}
        </div>
      ) : (
        <>
          {/* 1. Continue Reading & On Deck */}
          <section className="space-y-4">
            <SectionHeader title="Continue Reading" count={onDeck.length} />

            {onDeck.length === 0 ? (
              <p className="py-4 text-xs text-ink-subtle">
                No issues in progress yet. Open any comic to start your deck.
              </p>
            ) : (
              <div className="flex gap-4 overflow-x-auto pb-2 sm:gap-5">
                {onDeck.map((item) => {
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
                      className="group flex w-34 shrink-0 flex-col sm:w-40"
                    >
                      <div className="sv-poster relative aspect-[2/3] w-full overflow-hidden rounded-md bg-card-elevated ring-1 ring-black/15">
                        <CoverImage
                          issueId={item.issue.id}
                          alt={item.issue.title}
                          imgClassName="group-hover:scale-[1.03]"
                        />
                        <span
                          className={`absolute top-2 left-2 rounded-sm px-1.5 py-0.5 text-[10px] font-semibold tracking-wide uppercase shadow-sm ${
                            item.kind === 'in_progress'
                              ? 'bg-accent/95 text-accent-fg'
                              : 'sv-on-dark bg-black/75 text-white backdrop-blur-xs'
                          }`}
                        >
                          {item.kind === 'in_progress' ? 'Resume' : 'Next'}
                        </span>
                        {item.kind === 'in_progress' && (
                          <div className="absolute inset-x-0 bottom-0 h-[2px] bg-black/50">
                            <div className="h-full bg-accent" style={{ width: `${pct}%` }} />
                          </div>
                        )}
                      </div>
                      <div className="mt-2 space-y-0.5">
                        <p className="truncate text-[13px] font-medium leading-snug text-ink transition-colors group-hover:text-accent-text">
                          {item.series.title}
                          {num ? <span className="ml-1 tabular-nums text-ink-muted">{num}</span> : null}
                        </p>
                        <p className="truncate text-[11px] tabular-nums text-ink-subtle">
                          {item.kind === 'in_progress' && item.progress
                            ? `p.${item.progress.currentPage + 1} / ${item.issue.pageCount}`
                            : `${item.issue.pageCount} pp`}
                        </p>
                      </div>
                    </Link>
                  );
                })}
              </div>
            )}
          </section>

          {/* 2. Recommended For You */}
          {recommended.length > 0 && (
            <section className="space-y-4">
              <SectionHeader title="Recommended For You" count={recommended.length} />

              <div className="flex gap-4 overflow-x-auto pb-2 sm:gap-5">
                {recommended.map(({ series: s, reason }) => (
                  <Link
                    key={s.id}
                    to={`/series/${encodeURIComponent(s.id)}`}
                    className="group flex w-34 shrink-0 flex-col sm:w-40"
                  >
                    <div className="sv-poster relative aspect-[2/3] w-full overflow-hidden rounded-md bg-card-elevated ring-1 ring-black/15">
                      <CoverImage
                        issueId={s.coverIssueId}
                        src={s.customCoverUrl ?? null}
                        alt={s.title}
                        imgClassName="group-hover:scale-[1.03]"
                      />
                      {(s.userMeta?.isFavorite || s.userMeta?.rating) && (
                        <span className="sv-on-dark absolute top-2 right-2 inline-flex items-center gap-1 rounded-sm bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-white backdrop-blur-xs">
                          {s.userMeta.isFavorite && (
                            <Heart className="h-2.5 w-2.5 fill-rose-400 text-rose-400" />
                          )}
                          {s.userMeta.rating && (
                            <span className="inline-flex items-center gap-0.5 tabular-nums text-amber-300">
                              <Star className="h-2.5 w-2.5 fill-amber-400 text-amber-400" />
                              {s.userMeta.rating}
                            </span>
                          )}
                        </span>
                      )}
                    </div>
                    <div className="mt-2 space-y-0.5">
                      <p
                        className="truncate text-[13px] font-medium leading-snug text-ink transition-colors group-hover:text-accent-text"
                        title={s.title}
                      >
                        {s.title}
                      </p>
                      <p className="truncate text-[11px] text-ink-subtle" title={reason}>
                        {reason}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {/* 3. Browse by Franchise */}
          {franchises.length > 0 && (
            <section className="space-y-4">
              <SectionHeader
                title="Franchises"
                count={franchises.length}
                action={
                  <Link
                    to="/library?view=franchise"
                    className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted transition-colors hover:text-accent-text"
                  >
                    View all
                    <ArrowRight className="h-3 w-3" />
                  </Link>
                }
              />

              <div className="flex gap-4 overflow-x-auto pb-2 sm:gap-5">
                {franchises.map((f) => (
                  <div key={f.franchiseKey} className="group relative flex w-34 shrink-0 flex-col sm:w-40">
                    {isAdmin && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setCoverModalFranchise(f);
                        }}
                        title={`Change cover for ${f.name}`}
                        aria-label={`Change cover for ${f.name}`}
                        className="sv-on-dark absolute top-2 right-2 z-10 rounded-sm bg-black/75 p-1.5 text-white/90 opacity-100 backdrop-blur-xs transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100 hover:bg-accent hover:text-accent-fg"
                      >
                        <ImagePlus className="h-3.5 w-3.5" />
                      </button>
                    )}
                    <Link
                      to={`/library?franchise=${encodeURIComponent(f.name)}`}
                      className="flex flex-1 flex-col"
                    >
                      <div className="sv-poster relative aspect-[2/3] w-full overflow-hidden rounded-md bg-card-elevated ring-1 ring-black/15">
                        <CoverImage
                          issueId={f.coverIssueId}
                          src={f.customCoverUrl}
                          alt={f.name}
                          imgClassName="group-hover:scale-[1.03]"
                        />
                        <span className="sv-on-dark absolute bottom-2 left-2 rounded-sm bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-white backdrop-blur-xs">
                          {f.seriesCount} series
                        </span>
                      </div>
                      <div className="mt-2 space-y-0.5">
                        <p
                          className="truncate text-[13px] font-medium leading-snug text-ink transition-colors group-hover:text-accent-text"
                          title={f.name}
                        >
                          {f.name}
                        </p>
                        <p className="truncate text-[11px] tabular-nums text-ink-subtle">
                          {f.issueCount} {f.issueCount === 1 ? 'issue' : 'issues'}
                        </p>
                      </div>
                    </Link>
                  </div>
                ))}
              </div>
            </section>
          )}

          {/* 4. Start a New Run */}
          {unreadRuns.length > 0 && (
            <section className="space-y-4">
              <SectionHeader title="Start a New Run" count={unreadRuns.length} />

              <div className="flex gap-4 overflow-x-auto pb-2 sm:gap-5">
                {unreadRuns.map((s) => (
                  <Link
                    key={s.id}
                    to={`/series/${encodeURIComponent(s.id)}`}
                    className="group flex w-34 shrink-0 flex-col sm:w-40"
                  >
                    <div className="sv-poster relative aspect-[2/3] w-full overflow-hidden rounded-md bg-card-elevated ring-1 ring-black/15">
                      <CoverImage
                        issueId={s.coverIssueId}
                        src={s.customCoverUrl ?? null}
                        alt={s.title}
                        imgClassName="group-hover:scale-[1.03]"
                      />
                    </div>
                    <div className="mt-2 space-y-0.5">
                      <p
                        className="truncate text-[13px] font-medium leading-snug text-ink transition-colors group-hover:text-accent-text"
                        title={s.title}
                      >
                        {s.title}
                      </p>
                      <p className="truncate text-[11px] tabular-nums text-ink-subtle">
                        {[
                          `${s.issueCount} ${s.issueCount === 1 ? 'issue' : 'issues'}`,
                          s.startYear ? String(s.startYear) : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            </section>
          )}

          {/* 5. Active Reading Lists */}
          {activeReadingLists.length > 0 && (
            <section className="space-y-4">
              <SectionHeader
                title="Reading Lists"
                count={activeReadingLists.length}
                action={
                  <Link
                    to="/reading-lists"
                    className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted transition-colors hover:text-accent-text"
                  >
                    View all
                    <ArrowRight className="h-3 w-3" />
                  </Link>
                }
              />

              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {activeReadingLists.map((list) => {
                  const isCompleted = list.matchedCount > 0 && list.readCount >= list.matchedCount;
                  return (
                    <div
                      key={list.id}
                      className="sv-panel group flex flex-col justify-between gap-3 rounded-lg border border-line bg-card p-3 transition-colors hover:border-line-strong"
                    >
                      <Link
                        to={`/reading-lists/${encodeURIComponent(list.id)}`}
                        className="flex items-start gap-3"
                      >
                        <div className="h-16 w-11 shrink-0 overflow-hidden rounded-sm bg-card-elevated ring-1 ring-black/15">
                          <CoverImage issueId={list.coverIssueIds[0] ?? null} alt={list.name} />
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-1.5">
                            <h3 className="truncate font-display text-[13px] font-semibold text-ink transition-colors group-hover:text-accent-text">
                              {list.name}
                            </h3>
                            {list.isSharedWithAll && (
                              <Globe className="h-3 w-3 shrink-0 text-accent-text" aria-label="Shared list" />
                            )}
                          </div>
                          <p className="mt-1 text-[11px] tabular-nums text-ink-muted">
                            {list.readCount}/{list.matchedCount} read
                            {list.missingCount > 0 ? ` · ${list.missingCount} missing` : ''}
                          </p>
                          <div className="mt-2 h-[2px] w-full overflow-hidden bg-line">
                            <div
                              className={`h-full ${isCompleted ? 'bg-emerald-500' : 'bg-accent'}`}
                              style={{ width: `${list.progressPercent}%` }}
                            />
                          </div>
                        </div>
                      </Link>

                      <div className="flex items-center justify-between gap-2 border-t border-line/60 pt-2">
                        <Link
                          to={`/reading-lists/${encodeURIComponent(list.id)}`}
                          className="text-[11px] font-medium text-ink-subtle hover:text-ink"
                        >
                          View order
                        </Link>
                        {list.resumeIssueId && (
                          <Link
                            to={`/read/${encodeURIComponent(list.resumeIssueId)}?listId=${encodeURIComponent(list.id)}`}
                            className="inline-flex items-center gap-1 rounded-sm bg-accent px-2.5 py-1 text-[11px] font-semibold text-accent-fg transition-colors hover:bg-accent-hover"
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
            <SectionHeader
              title="Recently Added"
              action={
                <div className="inline-flex rounded-md border border-line bg-card p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setRecentTab('issues')}
                    className={`rounded-sm px-2.5 py-1 font-medium transition-colors ${
                      recentTab === 'issues' ? 'bg-card-hover text-ink' : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    Issues
                  </button>
                  <button
                    type="button"
                    onClick={() => setRecentTab('series')}
                    className={`rounded-sm px-2.5 py-1 font-medium transition-colors ${
                      recentTab === 'series' ? 'bg-card-hover text-ink' : 'text-ink-muted hover:text-ink'
                    }`}
                  >
                    Series
                  </button>
                </div>
              }
            />

            {recentTab === 'issues' ? (
              <div className="flex gap-4 overflow-x-auto pb-2 sm:gap-5">
                {recentIssues.map(({ issue, series }) => {
                  const num = formatIssueNumber(issue.issueNumberText);
                  return (
                    <Link
                      key={issue.id}
                      to={`/read/${encodeURIComponent(issue.id)}`}
                      className="group flex w-34 shrink-0 flex-col sm:w-40"
                    >
                      <div className="sv-poster relative aspect-[2/3] w-full overflow-hidden rounded-md bg-card-elevated ring-1 ring-black/15">
                        <CoverImage
                          issueId={issue.id}
                          alt={issue.title}
                          imgClassName="group-hover:scale-[1.03]"
                        />
                        {num && (
                          <span className="sv-on-dark absolute top-2 left-2 rounded-sm bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-white backdrop-blur-xs">
                            {num}
                          </span>
                        )}
                      </div>
                      <div className="mt-2 space-y-0.5">
                        <p className="truncate text-[13px] font-medium leading-snug text-ink transition-colors group-hover:text-accent-text">
                          {series.title}
                        </p>
                        <p className="truncate text-[11px] text-ink-subtle" title={issue.title}>
                          {issue.title}
                        </p>
                      </div>
                    </Link>
                  );
                })}
              </div>
            ) : (
              <div className="flex gap-4 overflow-x-auto pb-2 sm:gap-5">
                {recentSeries.map((s) => (
                  <Link
                    key={s.id}
                    to={`/series/${encodeURIComponent(s.id)}`}
                    className="group flex w-34 shrink-0 flex-col sm:w-40"
                  >
                    <div className="sv-poster relative aspect-[2/3] w-full overflow-hidden rounded-md bg-card-elevated ring-1 ring-black/15">
                      <CoverImage
                        issueId={s.coverIssueId}
                        src={s.customCoverUrl ?? null}
                        alt={s.title}
                        imgClassName="group-hover:scale-[1.03]"
                      />
                    </div>
                    <div className="mt-2 space-y-0.5">
                      <p className="truncate text-[13px] font-medium leading-snug text-ink transition-colors group-hover:text-accent-text">
                        {s.title}
                      </p>
                      <p className="truncate text-[11px] tabular-nums text-ink-subtle">
                        {[
                          `${s.issueCount} ${s.issueCount === 1 ? 'issue' : 'issues'}`,
                          s.startYear ? String(s.startYear) : s.publisher,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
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
