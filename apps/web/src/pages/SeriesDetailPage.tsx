import {
  ArrowLeft,
  Bookmark,
  BookOpen,
  Check,
  CheckCircle2,
  Circle,
  Download,
  Heart,
  ImagePlus,
  Info,
  Layers,
  Loader2,
  Lock,
  Pencil,
  Plus,
  Sparkles,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState, type CSSProperties } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { Issue, MetadataMatchStatus, SeriesDetailResponse } from '@seanic-view/shared';
import { AddToShelfModal } from '../components/AddToShelfModal';
import { CinematicHero } from '../components/CinematicHero';
import { CoverImage } from '../components/CoverImage';
import { CoverUploadModal } from '../components/CoverUploadModal';
import { DownloadIssueButton } from '../components/DownloadIssueButton';
import { EditIssueMetadataModal } from '../components/EditIssueMetadataModal';
import { EditSeriesMetadataModal } from '../components/EditSeriesMetadataModal';
import { IssueInfoModal } from '../components/IssueInfoModal';
import { StarRating } from '../components/StarRating';
import { useAuth } from '../context/AuthContext';
import {
  api,
  ApiError,
  formatIssueNumber,
  formatMediaTypeLabel,
  getLocalActivityDate,
} from '../lib/api';
import { useOffline } from '../offline';

function MetaPillRow({ label, items }: { label: string; items: string[] }) {
  if (items.length === 0) return null;
  const shown = items.slice(0, 12);
  const remaining = items.length - shown.length;
  return (
    <div className="flex flex-wrap items-center gap-1.5 text-xs">
      <span className="mr-1 text-[11px] font-semibold tracking-wider text-ink-subtle uppercase">
        {label}:
      </span>
      {shown.map((item) => (
        <Link
          key={item}
          to={`/library?q=${encodeURIComponent(item)}`}
          className="rounded-sm border border-line bg-card/70 px-2 py-0.5 text-[11px] text-ink-muted transition-colors hover:border-line-strong hover:text-ink"
        >
          {item}
        </Link>
      ))}
      {remaining > 0 && <span className="text-[11px] text-ink-subtle">+{remaining} more</span>}
    </div>
  );
}

export function SeriesDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';

  const [data, setData] = useState<SeriesDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [busyIssueId, setBusyIssueId] = useState<string | null>(null);
  const [dlNotice, setDlNotice] = useState<string | null>(null);
  const { isOnline, downloadedMap, downloadIssues } = useOffline();

  const [shelfTarget, setShelfTarget] = useState<{ title: string; seriesId?: string; issueId?: string } | null>(null);
  const [infoIssueId, setInfoIssueId] = useState<string | null>(null);
  const [coverModalOpen, setCoverModalOpen] = useState(false);
  const [editSeriesOpen, setEditSeriesOpen] = useState(false);
  const [editingIssue, setEditingIssue] = useState<Issue | null>(null);
  const [franchiseSuggestions, setFranchiseSuggestions] = useState<string[]>([]);

  const [matchStatus, setMatchStatus] = useState<MetadataMatchStatus | null>(null);
  const [matching, setMatching] = useState(false);
  const pollRef = useRef<ReturnType<typeof setInterval> | null>(null);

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
    setInfoIssueId(null);
    setShelfTarget(null);
    setCoverModalOpen(false);
    setEditSeriesOpen(false);
    setEditingIssue(null);
    setMatchStatus(null);
    setMatching(false);
    void loadSeries(id, true);
    return () => {
      if (pollRef.current) {
        clearInterval(pollRef.current);
        pollRef.current = null;
      }
    };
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

  const handleUpdateSeriesMeta = async (patch: {
    isFavorite?: boolean;
    wantToRead?: boolean;
    rating?: number | null;
  }) => {
    if (!id) return;
    try {
      const { meta } = await api.userMeta.updateSeries(id, patch);
      setData((prev) => (prev ? { ...prev, series: { ...prev.series, userMeta: meta } } : null));
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update series preferences');
    }
  };

  const handleUpdateIssueMeta = async (
    issueId: string,
    patch: { isFavorite?: boolean; rating?: number | null }
  ) => {
    try {
      const { meta } = await api.userMeta.updateIssue(issueId, patch);
      setData((prev) =>
        prev
          ? {
              ...prev,
              issues: prev.issues.map((iss) => (iss.id === issueId ? { ...iss, userMeta: meta } : iss)),
            }
          : null
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update issue rating');
    }
  };

  const handleMatchMetadata = async () => {
    if (!id || matching) return;
    setMatching(true);
    setError(null);
    try {
      const initial = await api.admin.metadata.startMatch({ seriesId: id, overwrite: false });
      setMatchStatus(initial);

      if (pollRef.current) clearInterval(pollRef.current);
      pollRef.current = setInterval(() => {
        void api.admin.metadata
          .getStatus()
          .then((s) => {
            setMatchStatus(s);
            if (s.status !== 'running') {
              if (pollRef.current) {
                clearInterval(pollRef.current);
                pollRef.current = null;
              }
              setMatching(false);
              void loadSeries(id, false);
            }
          })
          .catch(() => {
            if (pollRef.current) {
              clearInterval(pollRef.current);
              pollRef.current = null;
            }
            setMatching(false);
          });
      }, 1000);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to start metadata match');
      setMatching(false);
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
          to="/library"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-muted hover:text-ink"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Library
        </Link>
        <div className="rounded-md border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
          {error}
        </div>
      </div>
    );
  }

  if (!data) return null;

  const { series, issues, siblingSeries, resumeIssueId, resumeIssueNumberText, resumeState } = data;
  const sMeta = series.userMeta ?? { isFavorite: false, wantToRead: false, rating: null, updatedAt: null };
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

  const activeInfoIssue: Issue | null = infoIssueId
    ? issues.find((i) => i.id === infoIssueId) ?? null
    : null;

  const showMatchButton = isAdmin && series.mediaType !== 'MAGAZINE';
  const characters = series.characters ?? [];
  const teams = series.teams ?? [];
  const storyArcs = series.storyArcs ?? [];

  const inlineMeta = [
    formatMediaTypeLabel(series.mediaType),
    series.publisher,
    series.startYear ? String(series.startYear) : null,
    `${issues.length} ${issues.length === 1 ? 'issue' : 'issues'}`,
    hasSeriesProgress ? `${readCount} read` : null,
  ].filter(Boolean);

  return (
    <div className="space-y-8">
      {/* Full-Bleed Cinematic Hero */}
      <CinematicHero
        className="-mt-6"
        backdropSrc={series.customCoverUrl ?? null}
        backdropIssueId={series.coverIssueId}
        poster={
          <div className="sv-poster w-36 overflow-hidden rounded-md bg-card-elevated ring-1 ring-white/10 sm:w-44">
            <div className="aspect-[2/3] w-full">
              <CoverImage
                issueId={series.coverIssueId}
                src={series.customCoverUrl ?? null}
                alt={series.title}
              />
            </div>
          </div>
        }
      >
        <div className="flex flex-col gap-4">
          {/* Breadcrumb */}
          <div className="flex flex-wrap items-center gap-1.5 text-xs text-ink-muted">
            <Link to="/library" className="inline-flex items-center gap-1 transition-colors hover:text-ink">
              <ArrowLeft className="h-3.5 w-3.5" />
              Library
            </Link>
            {series.franchiseGroup && (
              <>
                <span className="text-ink-subtle">/</span>
                <Link
                  to={`/library?view=franchise&franchise=${encodeURIComponent(series.franchiseGroup)}`}
                  className="inline-flex items-center gap-1 text-accent-text transition-colors hover:text-ink"
                >
                  <Layers className="h-3 w-3" />
                  {series.franchiseGroup}
                </Link>
              </>
            )}
          </div>

          <div>
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="font-display text-2xl font-bold tracking-tight text-ink sm:text-3xl">
                {series.title}
              </h1>
              {isSeriesComplete && (
                <span className="inline-flex items-center gap-1 rounded-sm bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-emerald-300 uppercase">
                  <Check className="h-3 w-3" />
                  Completed
                </span>
              )}
              {series.metadataLocked && (
                <span
                  title="Metadata locked against automatic scanner & scraper overwrites"
                  className="inline-flex items-center gap-1 rounded-sm bg-card/80 px-2 py-0.5 text-[10px] font-medium text-ink-muted ring-1 ring-line"
                >
                  <Lock className="h-2.5 w-2.5" />
                  Locked
                </span>
              )}
            </div>

            <div className="mt-2 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-xs text-ink-muted">
              <span className="font-medium tabular-nums">
                {inlineMeta.join(' · ')}
              </span>
              {series.publisher && (
                <Link
                  to={`/library?publisher=${encodeURIComponent(series.publisher)}`}
                  className="text-accent-text hover:underline"
                >
                  More from {series.publisher}
                </Link>
              )}
              {series.externalSource && (
                <span className="rounded-sm bg-card/75 px-1.5 py-0.5 text-[10px] font-medium text-ink-subtle ring-1 ring-line">
                  {series.externalSource === 'metron' ? 'Metron' : 'Comic Vine'}
                </span>
              )}
              <StarRating
                value={sMeta.rating}
                onChange={(rating) => void handleUpdateSeriesMeta({ rating })}
                label="Series rating"
              />
            </div>

            {hasSeriesProgress && (
              <div className="mt-3 max-w-sm">
                <div className="h-[2px] w-full overflow-hidden bg-line/80">
                  <div
                    className={`h-full transition-all duration-300 ${
                      isSeriesComplete ? 'bg-emerald-500' : 'bg-accent'
                    }`}
                    style={{
                      width: `${isSeriesComplete ? 100 : Math.max(seriesPct, inProgCount > 0 ? 6 : 0)}%`,
                    }}
                  />
                </div>
              </div>
            )}

            {series.summary && (
              <p className="mt-3.5 max-w-3xl whitespace-pre-line text-sm leading-relaxed text-ink-muted">
                {series.summary}
              </p>
            )}

            {(characters.length > 0 || teams.length > 0 || storyArcs.length > 0) && (
              <div className="mt-3.5 space-y-1.5">
                <MetaPillRow label="Arcs" items={storyArcs} />
                <MetaPillRow label="Characters" items={characters} />
                <MetaPillRow label="Teams" items={teams} />
              </div>
            )}
          </div>

          {/* Tight Horizontal Action Bar */}
          <div className="flex flex-wrap items-center gap-2 pt-1">
            {resumeIssueId && (
              <Link
                to={`/read/${encodeURIComponent(resumeIssueId)}`}
                className="inline-flex items-center gap-2 rounded-md bg-accent px-4 py-2 text-xs font-semibold text-accent-fg transition-colors hover:bg-accent-hover"
              >
                <BookOpen className="h-3.5 w-3.5" />
                {ctaLabel}
              </Link>
            )}

            <button
              type="button"
              onClick={() => void handleUpdateSeriesMeta({ isFavorite: !sMeta.isFavorite })}
              className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-2 text-xs font-medium backdrop-blur-xs transition-colors ${
                sMeta.isFavorite
                  ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                  : 'border-line bg-card/80 text-ink-muted hover:bg-card-hover hover:text-ink'
              }`}
            >
              <Heart
                key={`series-fav-${sMeta.isFavorite ? 'on' : 'off'}`}
                className={`h-3.5 w-3.5 ${sMeta.isFavorite ? 'sv-pop fill-current' : ''}`}
              />
              {sMeta.isFavorite ? 'Favorited' : 'Favorite'}
            </button>

            <button
              type="button"
              onClick={() => void handleUpdateSeriesMeta({ wantToRead: !sMeta.wantToRead })}
              className={`inline-flex items-center gap-1.5 rounded-md border px-3 py-2 text-xs font-medium backdrop-blur-xs transition-colors ${
                sMeta.wantToRead
                  ? 'border-accent/40 bg-accent-soft text-accent-text'
                  : 'border-line bg-card/80 text-ink-muted hover:bg-card-hover hover:text-ink'
              }`}
            >
              <Bookmark className={`h-3.5 w-3.5 ${sMeta.wantToRead ? 'fill-current' : ''}`} />
              Want to Read
            </button>

            <button
              type="button"
              onClick={() => setShelfTarget({ title: series.title, seriesId: series.id })}
              className="inline-flex items-center gap-1.5 rounded-md border border-line bg-card/80 px-3 py-2 text-xs font-medium text-ink-muted backdrop-blur-xs transition-colors hover:bg-card-hover hover:text-ink"
            >
              <Plus className="h-3.5 w-3.5" />
              Shelf
            </button>

            {isOnline && (() => {
              const next5Unread = issues
                .filter((iss) => !iss.progress?.isCompleted && !downloadedMap.has(iss.id))
                .slice(0, 5)
                .map((iss) => iss.id);
              if (next5Unread.length === 0) return null;
              return (
                <button
                  type="button"
                  onClick={() => {
                    downloadIssues(next5Unread);
                    const msg = `Queued ${next5Unread.length} unread ${
                      next5Unread.length === 1 ? 'issue' : 'issues'
                    } for offline download.`;
                    setDlNotice(msg);
                    setTimeout(() => setDlNotice((prev) => (prev === msg ? null : prev)), 3500);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md border border-line bg-card/80 px-3 py-2 text-xs font-medium text-ink-muted backdrop-blur-xs transition-colors hover:bg-card-hover hover:text-ink"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download Next {next5Unread.length}
                </button>
              );
            })()}

            {showMatchButton && (
              <button
                type="button"
                disabled={matching}
                onClick={() => void handleMatchMetadata()}
                className="inline-flex items-center gap-1.5 rounded-md border border-line bg-card/80 px-3 py-2 text-xs font-medium text-ink-muted backdrop-blur-xs transition-colors hover:border-line-strong hover:bg-card-hover hover:text-ink disabled:opacity-50"
              >
                {matching ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-accent-text" />
                )}
                {matching ? 'Matching…' : 'Match Metadata'}
              </button>
            )}

            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => setCoverModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-md border border-line bg-card/80 px-3 py-2 text-xs font-medium text-ink-muted backdrop-blur-xs transition-colors hover:border-line-strong hover:bg-card-hover hover:text-ink"
                >
                  <ImagePlus className="h-3.5 w-3.5" />
                  Change Cover
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setEditSeriesOpen(true);
                    void api.library
                      .listFranchises()
                      .then((res) => setFranchiseSuggestions(res.franchises.map((f) => f.name)))
                      .catch(() => undefined);
                  }}
                  className="inline-flex items-center gap-1.5 rounded-md border border-line bg-card/80 px-3 py-2 text-xs font-medium text-ink-muted backdrop-blur-xs transition-colors hover:border-line-strong hover:bg-card-hover hover:text-ink"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Edit
                </button>
              </>
            )}
          </div>

          {dlNotice && (
            <p className="text-xs font-medium text-emerald-300">{dlNotice}</p>
          )}

          {matchStatus && matchStatus.seriesId === series.id && (
            <div className="rounded-md border border-line bg-card/80 px-3 py-2 text-xs tabular-nums text-ink-muted backdrop-blur-xs">
              {matchStatus.status === 'running' ? (
                <span>
                  Matching {matchStatus.processedIssues}/{matchStatus.totalIssues}
                  {matchStatus.activeProvider
                    ? ` via ${matchStatus.activeProvider === 'metron' ? 'Metron' : 'Comic Vine'}`
                    : ''}
                  {matchStatus.rateLimitMessage ? ` · ${matchStatus.rateLimitMessage}` : '…'}
                </span>
              ) : (
                <span>
                  Metadata {matchStatus.status}: {matchStatus.matchedCount} matched,{' '}
                  {matchStatus.unmatchedCount} unmatched, {matchStatus.skippedCount} skipped
                  {matchStatus.errorCount > 0 ? `, ${matchStatus.errorCount} errors` : ''}.
                </span>
              )}
            </div>
          )}
        </div>
      </CinematicHero>

      {error && (
        <div className="rounded-md border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {/* Sibling Series in Same Franchise */}
      {siblingSeries.length > 0 && (
        <section className="space-y-2.5">
          <h2 className="text-[11px] font-semibold tracking-wider text-ink-subtle uppercase">
            Also in {series.franchiseGroup}
          </h2>
          <div className="flex flex-wrap gap-1.5">
            {siblingSeries.map((sib) => (
              <Link
                key={sib.id}
                to={`/series/${encodeURIComponent(sib.id)}`}
                className="inline-flex items-center gap-2 rounded-md border border-line bg-card px-3 py-1.5 text-xs font-medium text-ink transition-colors hover:border-line-strong hover:bg-card-hover"
              >
                <span>{sib.title}</span>
                <span className="tabular-nums text-[11px] text-ink-subtle">{sib.issueCount}</span>
              </Link>
            ))}
          </div>
        </section>
      )}

      {/* Frameless Issues Poster Grid */}
      <section className="space-y-4">
        <div className="flex items-baseline justify-between border-b border-line/70 pb-2.5">
          <div className="flex items-baseline gap-2.5">
            <h2 className="font-display text-base font-semibold tracking-tight text-ink">Issues</h2>
            <span className="text-xs tabular-nums text-ink-subtle">{issues.length}</span>
          </div>
        </div>

        {issues.length === 0 ? (
          <p className="text-xs text-ink-muted">No readable issues were found in this series.</p>
        ) : (
          <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 sm:gap-x-5">
            {issues.map((issue, idx) => {
              const numLabel = formatIssueNumber(issue.issueNumberText);
              const prog = issue.progress ?? null;
              const isRead = Boolean(prog?.isCompleted);
              const isReading = Boolean(prog && !prog.isCompleted);
              const isFav = Boolean(issue.userMeta?.isFavorite);
              const pct = isRead
                ? 100
                : prog && issue.pageCount > 0
                  ? Math.min(99, Math.max(4, Math.round(((prog.currentPage + 1) / issue.pageCount) * 100)))
                  : 0;
              const isBusy = busyIssueId === issue.id;
              const staggerStyle =
                idx < 12 ? ({ '--sv-stagger': `${idx * 20}ms` } as CSSProperties) : undefined;
              const enterClass = idx < 12 ? 'sv-card-enter' : '';

              return (
                <div key={issue.id} style={staggerStyle} className={`group flex flex-col ${enterClass}`}>
                  <Link
                    to={`/read/${encodeURIComponent(issue.id)}`}
                    className="sv-poster relative aspect-[2/3] w-full overflow-hidden rounded-md bg-card-elevated ring-1 ring-black/15"
                  >
                    <CoverImage
                      issueId={issue.id}
                      alt={issue.title}
                      imgClassName="group-hover:scale-[1.03]"
                    />
                    {numLabel && (
                      <span className="sv-on-dark absolute top-2 left-2 rounded-sm bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-white backdrop-blur-xs">
                        {numLabel}
                      </span>
                    )}
                    {(isRead || isReading) && (
                      <div className="absolute inset-x-0 bottom-0 h-[2px] bg-black/50">
                        <div
                          className={`h-full ${isRead ? 'bg-emerald-500' : 'bg-accent'}`}
                          style={{ width: `${pct}%` }}
                        />
                      </div>
                    )}
                  </Link>

                  <div className="mt-2 flex flex-1 flex-col justify-between gap-1.5">
                    <div>
                      <Link
                        to={`/read/${encodeURIComponent(issue.id)}`}
                        className="line-clamp-1 text-[13px] font-medium leading-snug text-ink transition-colors group-hover:text-accent-text"
                        title={issue.title}
                      >
                        {issue.title}
                      </Link>
                      <p className="mt-0.5 truncate text-[11px] tabular-nums text-ink-subtle">
                        {isRead ? (
                          <span className="font-medium text-emerald-400">Read</span>
                        ) : isReading ? (
                          <span className="font-medium text-accent-text">
                            p.{(prog?.currentPage ?? 0) + 1}/{issue.pageCount}
                          </span>
                        ) : (
                          <span>{issue.pageCount} pp</span>
                        )}
                        {issue.year ? ` · ${issue.year}` : ''}
                      </p>
                    </div>

                    {/* Quiet action strip beneath poster (always reachable on touch, subtle on desktop) */}
                    <div className="flex items-center gap-0.5 opacity-90 transition-opacity sm:opacity-65 sm:group-hover:opacity-100 sm:focus-within:opacity-100">
                      <DownloadIssueButton issueId={issue.id} />
                      <button
                        type="button"
                        onClick={() => setInfoIssueId(issue.id)}
                        title="Issue info & metadata"
                        aria-label={`Info for ${issue.title}`}
                        className="rounded-sm p-1 text-ink-subtle transition-colors hover:bg-card-hover hover:text-ink"
                      >
                        <Info className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setShelfTarget({ title: `${series.title} — ${issue.title}`, issueId: issue.id })
                        }
                        title="Add issue to shelf"
                        aria-label={`Add ${issue.title} to shelf`}
                        className="rounded-sm p-1 text-ink-subtle transition-colors hover:bg-card-hover hover:text-ink"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => void handleUpdateIssueMeta(issue.id, { isFavorite: !isFav })}
                        title={isFav ? 'Remove favorite' : 'Favorite issue'}
                        aria-label={isFav ? `Unfavorite ${issue.title}` : `Favorite ${issue.title}`}
                        className={`rounded-sm p-1 transition-colors ${
                          isFav ? 'text-rose-400 hover:bg-rose-500/15' : 'text-ink-subtle hover:bg-card-hover hover:text-ink'
                        }`}
                      >
                        <Heart
                          key={`fav-${issue.id}-${isFav ? 'on' : 'off'}`}
                          className={`h-3.5 w-3.5 ${isFav ? 'sv-pop fill-current' : ''}`}
                        />
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleToggleIssueRead(issue.id, isRead)}
                        title={isRead ? 'Mark as unread' : 'Mark as read'}
                        aria-label={isRead ? `Mark ${issue.title} unread` : `Mark ${issue.title} read`}
                        className={`rounded-sm p-1 transition-colors disabled:opacity-40 ${
                          isRead
                            ? 'text-emerald-400 hover:bg-emerald-500/15'
                            : 'text-ink-subtle hover:bg-card-hover hover:text-ink'
                        }`}
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : isRead ? (
                          <CheckCircle2 key={`read-${issue.id}-on`} className="sv-pop h-3.5 w-3.5" />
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

      <AddToShelfModal
        open={Boolean(shelfTarget)}
        title={shelfTarget?.title ?? ''}
        seriesId={shelfTarget?.seriesId}
        issueId={shelfTarget?.issueId}
        onClose={() => setShelfTarget(null)}
      />

      <IssueInfoModal
        issue={activeInfoIssue}
        seriesTitle={series.title}
        isAdmin={isAdmin}
        onClose={() => setInfoIssueId(null)}
        onUpdateMeta={(issueId, patch) => void handleUpdateIssueMeta(issueId, patch)}
        onAddToShelf={(iss) => {
          setInfoIssueId(null);
          setShelfTarget({ title: `${series.title} — ${iss.title}`, issueId: iss.id });
        }}
        onEditMetadata={(iss) => {
          setInfoIssueId(null);
          setEditingIssue(iss);
        }}
      />

      {isAdmin && (
        <>
          <CoverUploadModal
            open={coverModalOpen}
            title={series.title}
            subtitle="Series Cover"
            currentCustomCoverUrl={series.customCoverUrl ?? null}
            fallbackIssueId={series.coverIssueId}
            onUpload={async (dataUrl) => {
              const res = await api.admin.catalog.uploadSeriesCover(series.id, dataUrl);
              setData((prev) =>
                prev
                  ? {
                      ...prev,
                      series: {
                        ...prev.series,
                        customCoverUrl: res.customCoverUrl,
                        customCoverUpdatedAt: res.customCoverUpdatedAt,
                      },
                    }
                  : prev
              );
            }}
            onReset={async () => {
              await api.admin.catalog.deleteSeriesCover(series.id);
              setData((prev) =>
                prev
                  ? {
                      ...prev,
                      series: {
                        ...prev.series,
                        customCoverUrl: null,
                        customCoverUpdatedAt: null,
                      },
                    }
                  : prev
              );
            }}
            onClose={() => setCoverModalOpen(false)}
          />

          <EditSeriesMetadataModal
            open={editSeriesOpen}
            series={series}
            franchiseSuggestions={franchiseSuggestions}
            onSaved={() => {
              void loadSeries(series.id, false);
            }}
            onClose={() => setEditSeriesOpen(false)}
          />

          {editingIssue && (
            <EditIssueMetadataModal
              open={Boolean(editingIssue)}
              issue={editingIssue}
              onSaved={() => {
                void loadSeries(series.id, false);
              }}
              onClose={() => setEditingIssue(null)}
            />
          )}
        </>
      )}
    </div>
  );
}
