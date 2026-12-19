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
import { useCallback, useEffect, useRef, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import type { Issue, MetadataMatchStatus, SeriesDetailResponse } from '@seanic-view/shared';
import { AddToShelfModal } from '../components/AddToShelfModal';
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
          className="rounded-md border border-line bg-obsidian px-2 py-0.5 text-[11px] text-ink-muted transition-colors hover:border-accent/60 hover:text-accent-hover"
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
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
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

  return (
    <div className="space-y-8">
      {/* Breadcrumb */}
      <div className="flex flex-wrap items-center gap-2 text-xs text-ink-muted">
        <Link to="/library" className="inline-flex items-center gap-1 transition-colors hover:text-ink">
          <ArrowLeft className="h-3.5 w-3.5" />
          Library
        </Link>
        {series.franchiseGroup && (
          <>
            <span>/</span>
            <Link
              to={`/library?view=franchise&franchise=${encodeURIComponent(series.franchiseGroup)}`}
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
            <CoverImage
              issueId={series.coverIssueId}
              src={series.customCoverUrl ?? null}
              alt={series.title}
            />
          </div>
        </div>

        <div className="flex min-w-0 flex-1 flex-col justify-between gap-4">
          <div>
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-obsidian px-2.5 py-0.5 text-[11px] font-medium text-ink-muted ring-1 ring-line">
                {formatMediaTypeLabel(series.mediaType)}
              </span>
              {series.publisher && (
                <Link
                  to={`/library?q=${encodeURIComponent(series.publisher)}`}
                  className="text-xs font-medium text-ink-muted transition-colors hover:text-accent-hover"
                >
                  {series.publisher}
                </Link>
              )}
              {series.startYear && <span className="text-xs text-ink-subtle">{series.startYear}</span>}
              {series.externalSource && (
                <span className="rounded-full bg-obsidian px-2 py-0.5 text-[10px] font-medium text-ink-subtle ring-1 ring-line">
                  {series.externalSource === 'metron' ? 'Metron' : 'Comic Vine'}
                </span>
              )}
              {series.metadataLocked && (
                <span
                  title="Metadata locked against automatic scanner & scraper overwrites"
                  className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2 py-0.5 text-[10px] font-medium text-accent-text"
                >
                  <Lock className="h-2.5 w-2.5" />
                  Locked
                </span>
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

            <div className="mt-1.5 flex flex-wrap items-center gap-x-4 gap-y-1 text-sm text-ink-muted">
              <span>
                {issues.length} {issues.length === 1 ? 'issue' : 'issues'}
                {hasSeriesProgress ? ` · ${readCount} of ${issues.length} read` : ''}
              </span>
              <StarRating
                value={sMeta.rating}
                onChange={(rating) => void handleUpdateSeriesMeta({ rating })}
                label="Series rating"
              />
            </div>

            {hasSeriesProgress && (
              <div className="mt-3 max-w-sm">
                <div className="h-1.5 w-full overflow-hidden rounded-full bg-obsidian ring-1 ring-line">
                  <div
                    className={`h-full rounded-full transition-all duration-300 ${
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
              <p className="mt-4 max-w-3xl whitespace-pre-line text-sm leading-relaxed text-ink-muted">
                {series.summary}
              </p>
            )}

            {(characters.length > 0 || teams.length > 0 || storyArcs.length > 0) && (
              <div className="mt-4 space-y-2">
                <MetaPillRow label="Arcs" items={storyArcs} />
                <MetaPillRow label="Characters" items={characters} />
                <MetaPillRow label="Teams" items={teams} />
              </div>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {resumeIssueId && (
              <Link
                to={`/read/${encodeURIComponent(resumeIssueId)}`}
                className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-fg transition-colors hover:bg-accent-hover"
              >
                <BookOpen className="h-4 w-4" />
                {ctaLabel}
              </Link>
            )}

            <button
              type="button"
              onClick={() => void handleUpdateSeriesMeta({ isFavorite: !sMeta.isFavorite })}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                sMeta.isFavorite
                  ? 'border-rose-500/40 bg-rose-500/15 text-rose-300'
                  : 'border-line bg-obsidian text-ink-muted hover:bg-card-hover hover:text-ink'
              }`}
            >
              <Heart className={`h-3.5 w-3.5 ${sMeta.isFavorite ? 'fill-current' : ''}`} />
              {sMeta.isFavorite ? 'Favorited' : 'Favorite'}
            </button>

            <button
              type="button"
              onClick={() => void handleUpdateSeriesMeta({ wantToRead: !sMeta.wantToRead })}
              className={`inline-flex items-center gap-1.5 rounded-lg border px-3 py-2 text-xs font-medium transition-colors ${
                sMeta.wantToRead
                  ? 'border-accent/40 bg-accent-soft text-accent-hover'
                  : 'border-line bg-obsidian text-ink-muted hover:bg-card-hover hover:text-ink'
              }`}
            >
              <Bookmark className={`h-3.5 w-3.5 ${sMeta.wantToRead ? 'fill-current' : ''}`} />
              Want to Read
            </button>

            <button
              type="button"
              onClick={() => setShelfTarget({ title: series.title, seriesId: series.id })}
              className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-obsidian px-3 py-2 text-xs font-medium text-ink-muted transition-colors hover:bg-card-hover hover:text-ink"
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
                  className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-obsidian px-3 py-2 text-xs font-medium text-ink-muted transition-colors hover:bg-card-hover hover:text-ink"
                >
                  <Download className="h-3.5 w-3.5" />
                  Download Next {next5Unread.length} Unread
                </button>
              );
            })()}
            {dlNotice && (
              <span className="text-xs font-medium text-emerald-300">{dlNotice}</span>
            )}

            {showMatchButton && (
              <button
                type="button"
                disabled={matching}
                onClick={() => void handleMatchMetadata()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-obsidian px-3 py-2 text-xs font-medium text-ink-muted transition-colors hover:border-accent/50 hover:bg-card-hover hover:text-ink disabled:opacity-50"
              >
                {matching ? (
                  <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
                ) : (
                  <Sparkles className="h-3.5 w-3.5 text-accent-hover" />
                )}
                {matching ? 'Matching…' : 'Match Metadata'}
              </button>
            )}

            {isAdmin && (
              <>
                <button
                  type="button"
                  onClick={() => setCoverModalOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-obsidian px-3 py-2 text-xs font-medium text-ink-muted transition-colors hover:border-accent/50 hover:bg-card-hover hover:text-ink"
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
                  className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-obsidian px-3 py-2 text-xs font-medium text-ink-muted transition-colors hover:border-accent/50 hover:bg-card-hover hover:text-ink"
                >
                  <Pencil className="h-3.5 w-3.5" />
                  Edit Metadata
                </button>
              </>
            )}
          </div>

          {matchStatus && matchStatus.seriesId === series.id && (
            <div className="rounded-lg border border-line bg-obsidian/70 px-3 py-2 text-xs text-ink-muted">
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
                  {matchStatus.unmatchedCount} unmatched, {matchStatus.skippedCount} already matched
                  {matchStatus.errorCount > 0 ? `, ${matchStatus.errorCount} errors` : ''}.
                </span>
              )}
            </div>
          )}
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
              const isFav = Boolean(issue.userMeta?.isFavorite);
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
                      <span className="absolute top-2 left-2 rounded-md bg-accent/90 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-accent-fg shadow">
                        {numLabel}
                      </span>
                    )}
                    <span className="absolute top-2 right-2 rounded-md bg-obsidian/80 px-1.5 py-0.5 text-[10px] font-semibold tracking-wide text-ink-muted uppercase ring-1 ring-line backdrop-blur-sm">
                      {issue.fileExtension}
                    </span>
                    <span className="absolute right-2 bottom-2.5 rounded-md bg-obsidian/85 px-2 py-0.5 text-[11px] tabular-nums text-ink ring-1 ring-line backdrop-blur-sm">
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

                  <div className="flex flex-1 flex-col justify-between gap-2 p-2.5 sm:p-3">
                    <div>
                      <Link
                        to={`/read/${encodeURIComponent(issue.id)}`}
                        className="line-clamp-2 text-xs font-medium leading-snug text-ink group-hover:text-accent-hover sm:text-sm"
                        title={issue.title}
                      >
                        {issue.title}
                      </Link>
                      {(issue.releaseDate || issue.year || issue.volume !== null) && (
                        <p className="mt-1 text-[11px] text-ink-subtle">
                          {[issue.volume !== null ? `Vol. ${issue.volume}` : null, issue.year]
                            .filter(Boolean)
                            .join(' · ')}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center justify-between gap-1 pt-0.5">
                      {isRead ? (
                        <span className="inline-flex items-center rounded-md bg-emerald-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-emerald-300">
                          Read
                        </span>
                      ) : isReading ? (
                        <span className="inline-flex items-center rounded-md bg-accent-soft px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-accent-hover">
                          p.{(prog?.currentPage ?? 0) + 1}
                        </span>
                      ) : (
                        <span className="inline-flex items-center rounded-md bg-obsidian px-1.5 py-0.5 text-[10px] font-medium text-ink-subtle ring-1 ring-line">
                          Unread
                        </span>
                      )}

                      <div className="flex items-center gap-0.5">
                        <DownloadIssueButton issueId={issue.id} />
                        <button
                          type="button"
                          onClick={() => setInfoIssueId(issue.id)}
                          title="Issue info & metadata"
                          aria-label={`Info for ${issue.title}`}
                          className="rounded-md p-1 text-ink-subtle transition-colors hover:bg-card-hover hover:text-ink"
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
                          className="rounded-md p-1 text-ink-subtle transition-colors hover:bg-card-hover hover:text-ink"
                        >
                          <Plus className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleUpdateIssueMeta(issue.id, { isFavorite: !isFav })}
                          title={isFav ? 'Remove favorite' : 'Favorite issue'}
                          aria-label={isFav ? `Unfavorite ${issue.title}` : `Favorite ${issue.title}`}
                          className={`rounded-md p-1 transition-colors ${
                            isFav ? 'text-rose-400 hover:bg-rose-500/15' : 'text-ink-subtle hover:bg-card-hover hover:text-ink'
                          }`}
                        >
                          <Heart className={`h-3.5 w-3.5 ${isFav ? 'fill-current' : ''}`} />
                        </button>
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
