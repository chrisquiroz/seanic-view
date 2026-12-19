import {
  ArrowLeft,
  Check,
  FolderOpen,
  Heart,
  ImagePlus,
  Layers,
  LayoutGrid,
  Loader2,
  Pencil,
  Save,
  Search,
  Settings,
  Star,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type {
  FranchiseSummaryOption,
  LibraryGridItem,
  LibraryViewMode,
  MediaFilter,
} from '@seanic-view/shared';
import { CoverImage } from '../components/CoverImage';
import { CoverUploadModal } from '../components/CoverUploadModal';
import { useAuth } from '../context/AuthContext';
import { api, ApiError, formatMediaTypeShort } from '../lib/api';

const MEDIA_PILLS: Array<{ value: MediaFilter; label: string }> = [
  { value: 'ALL', label: 'All' },
  { value: 'COMIC', label: 'Comics' },
  { value: 'STRIP', label: 'Comic Strips' },
  { value: 'MAGAZINE', label: 'Magazines' },
];

export function LibraryPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const [searchParams, setSearchParams] = useSearchParams();

  const rawMedia = (searchParams.get('media') ?? 'ALL').toUpperCase();
  const mediaType: MediaFilter =
    rawMedia === 'COMIC' || rawMedia === 'STRIP' || rawMedia === 'MAGAZINE' ? rawMedia : 'ALL';
  const viewMode: LibraryViewMode = searchParams.get('view') === 'franchise' ? 'franchise' : 'series';
  const activeFranchise = searchParams.get('franchise');

  const urlQuery = searchParams.get('q') ?? '';
  const [searchInput, setSearchInput] = useState(urlQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(urlQuery);

  const [items, setItems] = useState<LibraryGridItem[]>([]);
  const [franchises, setFranchises] = useState<FranchiseSummaryOption[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  // Admin cover upload & franchise description state
  const [coverModalTarget, setCoverModalTarget] = useState<{
    name: string;
    customCoverUrl: string | null;
    coverIssueId: string | null;
  } | null>(null);
  const [editingFranchiseDesc, setEditingFranchiseDesc] = useState(false);
  const [franchiseDescDraft, setFranchiseDescDraft] = useState('');
  const [savingFranchiseDesc, setSavingFranchiseDesc] = useState(false);

  useEffect(() => {
    setSearchInput(urlQuery);
    setDebouncedQuery(urlQuery.trim());
  }, [urlQuery]);

  useEffect(() => {
    const timer = setTimeout(() => {
      const next = searchInput.trim();
      setDebouncedQuery(next);
      if (next !== (searchParams.get('q') ?? '').trim()) {
        const updated = new URLSearchParams(searchParams);
        if (next) updated.set('q', next);
        else updated.delete('q');
        setSearchParams(updated, { replace: true });
      }
    }, 220);
    return () => clearTimeout(timer);
  }, [searchInput, searchParams, setSearchParams]);

  const loadFranchises = useCallback(async () => {
    try {
      const res = await api.library.listFranchises(mediaType);
      setFranchises(res.franchises);
    } catch {
      // Non-blocking: keep previous list on transient error
    }
  }, [mediaType]);

  useEffect(() => {
    void loadFranchises();
  }, [loadFranchises, refreshTick]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    api.library
      .list({
        mediaType,
        view: activeFranchise ? 'series' : viewMode,
        q: debouncedQuery || undefined,
        franchise: activeFranchise,
      })
      .then((res) => {
        if (active) setItems(res.items);
      })
      .catch((err) => {
        if (active) setError(err instanceof ApiError ? err.message : 'Failed to load library');
      })
      .finally(() => {
        if (active) setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [mediaType, viewMode, debouncedQuery, activeFranchise, refreshTick]);

  const activeFranchiseInfo = useMemo(() => {
    if (!activeFranchise) return null;
    const key = activeFranchise.trim().toLowerCase();
    return franchises.find((f) => f.franchiseKey === key) ?? null;
  }, [activeFranchise, franchises]);

  useEffect(() => {
    setEditingFranchiseDesc(false);
    setFranchiseDescDraft(activeFranchiseInfo?.description ?? '');
  }, [activeFranchise, activeFranchiseInfo?.description]);

  const updateParams = (patch: Record<string, string | null>) => {
    const next = new URLSearchParams(searchParams);
    for (const [key, val] of Object.entries(patch)) {
      if (val === null || val === '') next.delete(key);
      else next.set(key, val);
    }
    setSearchParams(next, { replace: false });
  };

  const handleSaveFranchiseDescription = async () => {
    if (!activeFranchise) return;
    const targetName = activeFranchiseInfo?.name ?? activeFranchise;
    setSavingFranchiseDesc(true);
    setError(null);
    try {
      await api.admin.catalog.updateFranchiseMeta(targetName, {
        description: franchiseDescDraft.trim() || null,
      });
      setEditingFranchiseDesc(false);
      setRefreshTick((t) => t + 1);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to update franchise description');
    } finally {
      setSavingFranchiseDesc(false);
    }
  };

  const hasFilters = mediaType !== 'ALL' || debouncedQuery.length > 0 || Boolean(activeFranchise);
  const selectedDropdownValue = activeFranchiseInfo?.name ?? activeFranchise ?? '';

  return (
    <div className="space-y-6">
      {/* Header + Stacked Search & Franchise Dropdown */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        <div>
          {activeFranchise ? (
            <button
              type="button"
              onClick={() => updateParams({ franchise: null })}
              className="mb-2 inline-flex items-center gap-1.5 text-xs font-medium text-accent-hover transition-colors hover:text-ink"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              All Franchises
            </button>
          ) : null}
          <h1 className="text-2xl font-semibold tracking-tight text-ink">
            {activeFranchiseInfo?.name ?? activeFranchise ?? 'Library'}
          </h1>
          <p className="mt-1 text-sm text-ink-muted">
            {loading
              ? 'Loading collection…'
              : activeFranchise
                ? `${items.length} series in this franchise`
                : `${items.length} ${items.length === 1 ? 'title' : 'titles'} shown`}
          </p>
        </div>

        {/* Search Bar + Franchise Dropdown directly underneath */}
        <div className="flex w-full flex-col gap-2 lg:w-80">
          <div className="relative w-full">
            <Search className="pointer-events-none absolute top-1/2 left-3.5 h-4 w-4 -translate-y-1/2 text-ink-subtle" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search title, writer, artist, character, arc…"
              aria-label="Search library"
              className="w-full rounded-xl border border-line bg-card py-2.5 pr-9 pl-10 text-sm text-ink placeholder:text-ink-subtle transition-colors focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                aria-label="Clear search"
                className="absolute top-1/2 right-2.5 -translate-y-1/2 rounded p-1 text-ink-subtle hover:text-ink"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>

          {franchises.length > 0 && (
            <div className="flex items-center gap-1.5">
              <div className="relative flex-1">
                <Layers className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-ink-subtle" />
                <select
                  aria-label="Filter by franchise"
                  value={selectedDropdownValue}
                  onChange={(e) => updateParams({ franchise: e.target.value || null })}
                  className="w-full appearance-none rounded-xl border border-line bg-card py-2 pr-8 pl-8 text-xs font-medium text-ink transition-colors focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
                >
                  <option value="">All Franchises ({franchises.length})</option>
                  {activeFranchise && !activeFranchiseInfo && (
                    <option value={activeFranchise}>{activeFranchise}</option>
                  )}
                  {franchises.map((f) => (
                    <option key={f.franchiseKey} value={f.name}>
                      {f.name} ({f.seriesCount})
                    </option>
                  ))}
                </select>
                <span className="pointer-events-none absolute top-1/2 right-3 -translate-y-1/2 text-[10px] text-ink-subtle">
                  ▾
                </span>
              </div>
              {activeFranchise && (
                <button
                  type="button"
                  onClick={() => updateParams({ franchise: null })}
                  title="Clear franchise filter"
                  aria-label="Clear franchise filter"
                  className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-xl border border-line bg-card text-ink-muted transition-colors hover:border-accent/60 hover:text-ink"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Active Franchise Banner */}
      {activeFranchise && (
        <section className="flex flex-col gap-4 rounded-2xl border border-line bg-card p-4 sm:flex-row sm:items-start sm:p-5">
          <div className="w-24 shrink-0 self-center overflow-hidden rounded-xl border border-line shadow-md sm:w-28 sm:self-start">
            <div className="aspect-[2/3]">
              <CoverImage
                issueId={activeFranchiseInfo?.coverIssueId ?? null}
                src={activeFranchiseInfo?.customCoverUrl ?? null}
                alt={activeFranchiseInfo?.name ?? activeFranchise}
              />
            </div>
          </div>

          <div className="flex min-w-0 flex-1 flex-col justify-between gap-3">
            <div>
              <div className="flex flex-wrap items-center gap-2">
                <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-semibold text-accent-text">
                  <Layers className="h-3 w-3" />
                  Franchise
                </span>
                {activeFranchiseInfo && (
                  <span className="text-xs text-ink-muted">
                    {activeFranchiseInfo.seriesCount} series ·{' '}
                    {activeFranchiseInfo.issueCount}{' '}
                    {activeFranchiseInfo.issueCount === 1 ? 'issue' : 'issues'}
                  </span>
                )}
              </div>

              <h2 className="mt-1.5 text-lg font-semibold text-ink">
                {activeFranchiseInfo?.name ?? activeFranchise}
              </h2>

              {editingFranchiseDesc ? (
                <div className="mt-2.5 space-y-2">
                  <textarea
                    rows={3}
                    value={franchiseDescDraft}
                    onChange={(e) => setFranchiseDescDraft(e.target.value)}
                    placeholder="Add a short franchise description…"
                    className="w-full rounded-xl border border-line bg-obsidian px-3 py-2 text-xs leading-relaxed text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none"
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      disabled={savingFranchiseDesc}
                      onClick={() => void handleSaveFranchiseDescription()}
                      className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-fg hover:bg-accent-hover disabled:opacity-50"
                    >
                      {savingFranchiseDesc ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Save className="h-3.5 w-3.5" />
                      )}
                      Save
                    </button>
                    <button
                      type="button"
                      disabled={savingFranchiseDesc}
                      onClick={() => {
                        setEditingFranchiseDesc(false);
                        setFranchiseDescDraft(activeFranchiseInfo?.description ?? '');
                      }}
                      className="rounded-lg border border-line bg-obsidian px-3 py-1.5 text-xs font-medium text-ink-muted hover:text-ink"
                    >
                      Cancel
                    </button>
                  </div>
                </div>
              ) : activeFranchiseInfo?.description ? (
                <p className="mt-1.5 max-w-3xl whitespace-pre-line text-sm leading-relaxed text-ink-muted">
                  {activeFranchiseInfo.description}
                </p>
              ) : (
                <p className="mt-1.5 text-xs text-ink-subtle">
                  Showing all series grouped under this franchise.
                </p>
              )}
            </div>

            {isAdmin && (
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() =>
                    setCoverModalTarget({
                      name: activeFranchiseInfo?.name ?? activeFranchise,
                      customCoverUrl: activeFranchiseInfo?.customCoverUrl ?? null,
                      coverIssueId: activeFranchiseInfo?.coverIssueId ?? null,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-obsidian px-3 py-1.5 text-xs font-medium text-ink-muted transition-colors hover:border-accent/60 hover:bg-card-hover hover:text-ink"
                >
                  <ImagePlus className="h-3.5 w-3.5" />
                  Change Cover
                </button>
                {!editingFranchiseDesc && (
                  <button
                    type="button"
                    onClick={() => {
                      setFranchiseDescDraft(activeFranchiseInfo?.description ?? '');
                      setEditingFranchiseDesc(true);
                    }}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-obsidian px-3 py-1.5 text-xs font-medium text-ink-muted transition-colors hover:border-accent/60 hover:bg-card-hover hover:text-ink"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    {activeFranchiseInfo?.description ? 'Edit Description' : 'Add Description'}
                  </button>
                )}
              </div>
            )}
          </div>
        </section>
      )}

      {/* Filter Bar */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        {/* Media Type Pills */}
        <div className="flex flex-wrap items-center gap-1.5" role="group" aria-label="Filter by media type">
          {MEDIA_PILLS.map((pill) => {
            const active = mediaType === pill.value;
            return (
              <button
                key={pill.value}
                type="button"
                onClick={() => updateParams({ media: pill.value === 'ALL' ? null : pill.value })}
                className={[
                  'rounded-full px-3.5 py-1.5 text-xs font-medium transition-colors',
                  active
                    ? 'bg-accent text-accent-fg shadow-sm'
                    : 'border border-line bg-card text-ink-muted hover:border-line-strong hover:text-ink',
                ].join(' ')}
              >
                {pill.label}
              </button>
            );
          })}
        </div>

        {/* Series / Franchise Toggle */}
        {!activeFranchise && (
          <div
            className="inline-flex rounded-xl border border-line bg-card p-1"
            role="group"
            aria-label="Browse grouping"
          >
            <button
              type="button"
              onClick={() => updateParams({ view: null })}
              className={[
                'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors',
                viewMode === 'series'
                  ? 'bg-card-hover text-ink ring-1 ring-line-strong'
                  : 'text-ink-muted hover:text-ink',
              ].join(' ')}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              Series
            </button>
            <button
              type="button"
              onClick={() => updateParams({ view: 'franchise' })}
              className={[
                'inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-medium transition-colors',
                viewMode === 'franchise'
                  ? 'bg-card-hover text-ink ring-1 ring-line-strong'
                  : 'text-ink-muted hover:text-ink',
              ].join(' ')}
            >
              <Layers className="h-3.5 w-3.5" />
              Franchises
            </button>
          </div>
        )}
      </div>

      {/* Error */}
      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {/* Grid */}
      {loading ? (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {Array.from({ length: 12 }).map((_, idx) => (
            <div key={idx} className="overflow-hidden rounded-xl border border-line bg-card">
              <div className="aspect-[2/3] animate-pulse bg-card-elevated" />
              <div className="space-y-2 p-3">
                <div className="h-3.5 w-4/5 animate-pulse rounded bg-card-hover" />
                <div className="h-3 w-1/2 animate-pulse rounded bg-card-elevated" />
              </div>
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-line bg-card/50 px-6 py-20 text-center">
          <FolderOpen className="h-10 w-10 text-ink-subtle/70" strokeWidth={1.5} />
          <h2 className="mt-4 text-base font-semibold text-ink">
            {hasFilters ? 'No matching titles' : 'Your library is empty'}
          </h2>
          <p className="mt-1.5 max-w-md text-sm text-ink-muted">
            {hasFilters
              ? 'Try clearing your search, franchise filter, or switching the media-type filter.'
              : user?.role === 'ADMIN'
                ? 'Add a comic, strip, or magazine folder in Admin Settings and click Scan Now to build your library.'
                : 'Ask your administrator to add and scan a library folder.'}
          </p>
          {hasFilters ? (
            <button
              type="button"
              onClick={() => {
                setSearchInput('');
                setDebouncedQuery('');
                setSearchParams({});
              }}
              className="mt-5 rounded-lg border border-line bg-card px-4 py-2 text-sm font-medium text-ink transition-colors hover:bg-card-hover"
            >
              Reset filters
            </button>
          ) : user?.role === 'ADMIN' ? (
            <Link
              to="/admin"
              className="mt-5 inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-fg transition-colors hover:bg-accent-hover"
            >
              <Settings className="h-4 w-4" />
              Open Admin Settings
            </Link>
          ) : null}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {items.map((item) => {
            if (item.kind === 'franchise') {
              const readCount = item.readIssueCount ?? 0;
              const inProgCount = item.inProgressIssueCount ?? 0;
              const pct = item.progressPercent ?? 0;
              const hasProgress = readCount > 0 || inProgCount > 0;
              const isAllRead = item.issueCount > 0 && readCount >= item.issueCount;
              const barWidth = isAllRead ? 100 : Math.max(pct, inProgCount > 0 ? 8 : 0);

              return (
                <div
                  key={`franchise-${item.name}`}
                  className="group relative flex flex-col overflow-hidden rounded-xl border border-line bg-card text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-accent/60 hover:shadow-lg hover:shadow-black/40"
                >
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setCoverModalTarget({
                          name: item.name,
                          customCoverUrl: item.customCoverUrl ?? null,
                          coverIssueId: item.coverIssueId,
                        });
                      }}
                      title={`Change cover for ${item.name}`}
                      aria-label={`Change cover for ${item.name}`}
                      className="sv-on-dark absolute top-2 right-2 z-10 rounded-lg bg-black/75 p-1.5 text-white/90 opacity-0 backdrop-blur-sm transition-opacity group-hover:opacity-100 focus:opacity-100 hover:bg-accent hover:text-accent-fg"
                    >
                      <ImagePlus className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => updateParams({ franchise: item.name, view: 'franchise' })}
                    className="flex flex-1 flex-col text-left"
                  >
                    <div className="relative aspect-[2/3] w-full overflow-hidden">
                      <CoverImage
                        issueId={item.coverIssueId}
                        src={item.customCoverUrl ?? null}
                        alt={item.name}
                      />
                      <span className="absolute top-2 left-2 inline-flex items-center gap-1 rounded-md bg-accent/90 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-accent-fg uppercase shadow">
                        <Layers className="h-2.5 w-2.5" />
                        Franchise
                      </span>
                      {isAllRead ? (
                        <span className="sv-on-dark absolute bottom-2.5 left-2 inline-flex items-center gap-0.5 rounded-md bg-emerald-500/90 px-1.5 py-0.5 text-[10px] font-semibold text-white shadow">
                          <Check className="h-2.5 w-2.5" strokeWidth={2.5} />
                          Read
                        </span>
                      ) : hasProgress ? (
                        <span className="absolute bottom-2.5 left-2 rounded-md bg-accent/90 px-1.5 py-0.5 text-[10px] font-semibold text-accent-fg shadow">
                          Reading
                        </span>
                      ) : null}
                      <span className="absolute right-2 bottom-2.5 rounded-md bg-obsidian/85 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-ink ring-1 ring-line backdrop-blur-sm">
                        {item.seriesCount} series
                      </span>
                      {hasProgress && (
                        <div className="absolute inset-x-0 bottom-0 h-1 bg-black/60">
                          <div
                            className={`h-full ${isAllRead ? 'bg-emerald-500' : 'bg-accent'}`}
                            style={{ width: `${barWidth}%` }}
                          />
                        </div>
                      )}
                    </div>
                    <div className="flex flex-1 flex-col justify-between p-3">
                      <h3 className="line-clamp-2 text-sm font-medium leading-snug text-ink group-hover:text-accent-hover">
                        {item.name}
                      </h3>
                      <p className="mt-1.5 text-xs text-ink-subtle">
                        {readCount > 0
                          ? `${readCount}/${item.issueCount} read`
                          : `${item.issueCount} ${item.issueCount === 1 ? 'issue' : 'issues'}`}
                      </p>
                    </div>
                  </button>
                </div>
              );
            }

            const readCount = item.readIssueCount ?? 0;
            const inProgCount = item.inProgressIssueCount ?? 0;
            const pct = item.progressPercent ?? 0;
            const hasProgress = readCount > 0 || inProgCount > 0;
            const isAllRead = item.issueCount > 0 && readCount >= item.issueCount;
            const barWidth = isAllRead ? 100 : Math.max(pct, inProgCount > 0 ? 8 : 0);

            return (
              <Link
                key={item.id}
                to={`/series/${encodeURIComponent(item.id)}`}
                className="group flex flex-col overflow-hidden rounded-xl border border-line bg-card transition-all duration-200 hover:-translate-y-0.5 hover:border-accent/60 hover:shadow-lg hover:shadow-black/40"
              >
                <div className="relative aspect-[2/3] w-full overflow-hidden">
                  <CoverImage
                    issueId={item.coverIssueId}
                    src={item.customCoverUrl ?? null}
                    alt={item.title}
                  />
                  <span className="absolute top-2 left-2 rounded-md bg-obsidian/80 px-2 py-0.5 text-[10px] font-medium tracking-wide text-ink-muted uppercase ring-1 ring-line backdrop-blur-sm">
                    {formatMediaTypeShort(item.mediaType)}
                  </span>
                  {(item.userMeta?.isFavorite || item.userMeta?.rating) && (
                    <span className="absolute top-2 right-2 inline-flex items-center gap-1 rounded-md bg-obsidian/85 px-1.5 py-0.5 text-[10px] font-semibold text-ink ring-1 ring-line backdrop-blur-sm">
                      {item.userMeta.isFavorite && (
                        <Heart className="h-2.5 w-2.5 fill-rose-400 text-rose-400" />
                      )}
                      {item.userMeta.rating && (
                        <span className="inline-flex items-center gap-0.5 text-amber-300 tabular-nums">
                          <Star className="h-2.5 w-2.5 fill-amber-400 text-amber-400" />
                          {item.userMeta.rating}
                        </span>
                      )}
                    </span>
                  )}
                  {isAllRead ? (
                    <span className="sv-on-dark absolute bottom-2.5 left-2 inline-flex items-center gap-0.5 rounded-md bg-emerald-500/90 px-1.5 py-0.5 text-[10px] font-semibold text-white shadow">
                      <Check className="h-2.5 w-2.5" strokeWidth={2.5} />
                      Read
                    </span>
                  ) : hasProgress ? (
                    <span className="absolute bottom-2.5 left-2 rounded-md bg-accent/90 px-1.5 py-0.5 text-[10px] font-semibold text-accent-fg shadow">
                      Reading
                    </span>
                  ) : null}
                  <span className="absolute right-2 bottom-2.5 rounded-md bg-obsidian/85 px-2 py-0.5 text-[11px] font-semibold tabular-nums text-ink ring-1 ring-line backdrop-blur-sm">
                    {item.issueCount}
                  </span>
                  {hasProgress && (
                    <div className="absolute inset-x-0 bottom-0 h-1 bg-black/60">
                      <div
                        className={`h-full ${isAllRead ? 'bg-emerald-500' : 'bg-accent'}`}
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>
                  )}
                </div>
                <div className="flex flex-1 flex-col justify-between p-3">
                  <h3
                    className="line-clamp-2 text-sm font-medium leading-snug text-ink group-hover:text-accent-hover"
                    title={item.title}
                  >
                    {item.title}
                  </h3>
                  <p className="mt-1.5 truncate text-xs text-ink-subtle">
                    {readCount > 0 && !isAllRead
                      ? `${readCount}/${item.issueCount} read`
                      : item.franchiseGroup && item.franchiseGroup.toLowerCase() !== item.title.toLowerCase()
                        ? item.franchiseGroup
                        : item.startYear
                          ? String(item.startYear)
                          : `${item.issueCount} ${item.issueCount === 1 ? 'issue' : 'issues'}`}
                  </p>
                </div>
              </Link>
            );
          })}
        </div>
      )}

      {/* Admin Franchise Cover Upload Modal */}
      <CoverUploadModal
        open={Boolean(coverModalTarget)}
        title={coverModalTarget?.name ?? ''}
        subtitle="Franchise Cover"
        currentCustomCoverUrl={coverModalTarget?.customCoverUrl ?? null}
        fallbackIssueId={coverModalTarget?.coverIssueId ?? null}
        onUpload={async (dataUrl) => {
          if (!coverModalTarget) return;
          await api.admin.catalog.uploadFranchiseCover(coverModalTarget.name, dataUrl);
          setRefreshTick((t) => t + 1);
        }}
        onReset={async () => {
          if (!coverModalTarget) return;
          await api.admin.catalog.deleteFranchiseCover(coverModalTarget.name);
          setRefreshTick((t) => t + 1);
        }}
        onClose={() => setCoverModalTarget(null)}
      />
    </div>
  );
}
