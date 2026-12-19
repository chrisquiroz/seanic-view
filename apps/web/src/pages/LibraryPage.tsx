import {
  ArrowLeft,
  ChevronDown,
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
import { CinematicHero } from '../components/CinematicHero';
import { CoverImage } from '../components/CoverImage';
import { CoverUploadModal } from '../components/CoverUploadModal';
import { useAuth } from '../context/AuthContext';
import { api, ApiError } from '../lib/api';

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
      // Non-blocking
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
      {/* Cinematic Franchise Banner when viewing a Franchise */}
      {activeFranchise && (
        <CinematicHero
          className="-mt-6"
          backdropSrc={activeFranchiseInfo?.customCoverUrl ?? null}
          backdropIssueId={activeFranchiseInfo?.coverIssueId ?? null}
          poster={
            <div className="sv-poster w-28 overflow-hidden rounded-md bg-card-elevated ring-1 ring-white/10 sm:w-32">
              <div className="aspect-[2/3]">
                <CoverImage
                  issueId={activeFranchiseInfo?.coverIssueId ?? null}
                  src={activeFranchiseInfo?.customCoverUrl ?? null}
                  alt={activeFranchiseInfo?.name ?? activeFranchise}
                />
              </div>
            </div>
          }
        >
          <div className="space-y-2.5">
            <button
              type="button"
              onClick={() => updateParams({ franchise: null })}
              className="inline-flex items-center gap-1.5 text-xs font-medium text-ink-muted transition-colors hover:text-ink"
            >
              <ArrowLeft className="h-3.5 w-3.5" />
              All Franchises
            </button>

            <h1 className="font-display text-2xl font-bold tracking-tight text-ink sm:text-3xl">
              {activeFranchiseInfo?.name ?? activeFranchise}
            </h1>

            <p className="text-xs font-medium tabular-nums text-ink-muted">
              Franchise
              {activeFranchiseInfo
                ? ` · ${activeFranchiseInfo.seriesCount} series · ${activeFranchiseInfo.issueCount} ${
                    activeFranchiseInfo.issueCount === 1 ? 'issue' : 'issues'
                  }`
                : ` · ${items.length} series`}
            </p>

            {editingFranchiseDesc ? (
              <div className="max-w-2xl space-y-2 pt-1">
                <textarea
                  rows={3}
                  value={franchiseDescDraft}
                  onChange={(e) => setFranchiseDescDraft(e.target.value)}
                  placeholder="Franchise synopsis or reading notes…"
                  className="w-full rounded-md border border-line bg-obsidian/90 px-3 py-2 text-xs leading-relaxed text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none"
                />
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    disabled={savingFranchiseDesc}
                    onClick={() => void handleSaveFranchiseDescription()}
                    className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-xs font-semibold text-accent-fg hover:bg-accent-hover disabled:opacity-50"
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
                    className="rounded-md border border-line bg-card px-3 py-1.5 text-xs font-medium text-ink-muted hover:text-ink"
                  >
                    Cancel
                  </button>
                </div>
              </div>
            ) : activeFranchiseInfo?.description ? (
              <p className="max-w-3xl whitespace-pre-line text-sm leading-relaxed text-ink-muted">
                {activeFranchiseInfo.description}
              </p>
            ) : null}

            {isAdmin && (
              <div className="flex flex-wrap items-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    setCoverModalTarget({
                      name: activeFranchiseInfo?.name ?? activeFranchise,
                      customCoverUrl: activeFranchiseInfo?.customCoverUrl ?? null,
                      coverIssueId: activeFranchiseInfo?.coverIssueId ?? null,
                    })
                  }
                  className="inline-flex items-center gap-1.5 rounded-md border border-line bg-card/85 px-3 py-1.5 text-xs font-medium text-ink backdrop-blur-xs transition-colors hover:border-line-strong hover:bg-card-hover"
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
                    className="inline-flex items-center gap-1.5 rounded-md border border-line bg-card/85 px-3 py-1.5 text-xs font-medium text-ink backdrop-blur-xs transition-colors hover:border-line-strong hover:bg-card-hover"
                  >
                    <Pencil className="h-3.5 w-3.5" />
                    {activeFranchiseInfo?.description ? 'Edit Description' : 'Add Description'}
                  </button>
                )}
              </div>
            )}
          </div>
        </CinematicHero>
      )}

      {/* Header + Unified Search & Franchise Filter Stack */}
      <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
        {!activeFranchise ? (
          <div className="flex items-baseline gap-2.5">
            <h1 className="font-display text-2xl font-semibold tracking-tight text-ink sm:text-[26px]">
              Library
            </h1>
            {!loading && (
              <span className="text-xs tabular-nums text-ink-subtle">
                {items.length} {items.length === 1 ? 'title' : 'titles'}
              </span>
            )}
          </div>
        ) : (
          <div className="flex items-baseline gap-2">
            <h2 className="font-display text-base font-semibold text-ink">Series</h2>
            {!loading && (
              <span className="text-xs tabular-nums text-ink-subtle">{items.length}</span>
            )}
          </div>
        )}

        {/* Unified Search Input + Franchise Dropdown directly underneath (Safeguard 4) */}
        <div className="flex w-full flex-col gap-2 lg:w-80">
          <div className="relative w-full">
            <Search className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-ink-subtle" />
            <input
              type="search"
              value={searchInput}
              onChange={(e) => setSearchInput(e.target.value)}
              placeholder="Search title, creator, character, arc…"
              aria-label="Search library"
              className="h-9 w-full rounded-md border border-line bg-card pr-8 pl-9 text-xs text-ink placeholder:text-ink-subtle transition-colors focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
            />
            {searchInput && (
              <button
                type="button"
                onClick={() => setSearchInput('')}
                aria-label="Clear search"
                className="absolute top-1/2 right-2 -translate-y-1/2 rounded-sm p-1 text-ink-subtle hover:text-ink"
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
                  className="h-9 w-full appearance-none rounded-md border border-line bg-card pr-8 pl-9 text-xs font-medium text-ink transition-colors focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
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
                <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 h-3.5 w-3.5 -translate-y-1/2 text-ink-subtle" />
              </div>
              {activeFranchise && (
                <button
                  type="button"
                  onClick={() => updateParams({ franchise: null })}
                  title="Clear franchise filter"
                  aria-label="Clear franchise filter"
                  className="inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-md border border-line bg-card text-ink-muted transition-colors hover:border-line-strong hover:text-ink"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          )}
        </div>
      </div>

      {/* Hairline Media Type Tabs & Grouping Switch */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-line pb-3">
        <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filter by media type">
          {MEDIA_PILLS.map((pill) => {
            const active = mediaType === pill.value;
            return (
              <button
                key={pill.value}
                type="button"
                onClick={() => updateParams({ media: pill.value === 'ALL' ? null : pill.value })}
                className={[
                  'rounded-md px-3 py-1.5 text-xs font-medium transition-colors',
                  active
                    ? 'bg-accent text-accent-fg'
                    : 'text-ink-muted hover:bg-card-hover hover:text-ink',
                ].join(' ')}
              >
                {pill.label}
              </button>
            );
          })}
        </div>

        {!activeFranchise && (
          <div
            className="inline-flex rounded-md border border-line bg-card p-0.5"
            role="group"
            aria-label="Browse grouping"
          >
            <button
              type="button"
              onClick={() => updateParams({ view: null })}
              className={[
                'inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1 text-xs font-medium transition-colors',
                viewMode === 'series' ? 'bg-card-hover text-ink' : 'text-ink-muted hover:text-ink',
              ].join(' ')}
            >
              <LayoutGrid className="h-3.5 w-3.5" />
              Series
            </button>
            <button
              type="button"
              onClick={() => updateParams({ view: 'franchise' })}
              className={[
                'inline-flex items-center gap-1.5 rounded-sm px-2.5 py-1 text-xs font-medium transition-colors',
                viewMode === 'franchise' ? 'bg-card-hover text-ink' : 'text-ink-muted hover:text-ink',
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
        <div className="rounded-md border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {/* Frameless Artwork-First Poster Grid */}
      {loading ? (
        <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 sm:gap-x-5">
          {Array.from({ length: 12 }).map((_, idx) => (
            <div key={idx} className="space-y-2">
              <div className="aspect-[2/3] animate-pulse rounded-md bg-card-elevated" />
              <div className="h-3.5 w-4/5 animate-pulse rounded-sm bg-card-hover" />
              <div className="h-3 w-1/2 animate-pulse rounded-sm bg-card-elevated" />
            </div>
          ))}
        </div>
      ) : items.length === 0 ? (
        <div className="sv-panel flex flex-col items-center justify-center rounded-lg border border-dashed border-line bg-card/50 px-6 py-20 text-center">
          <FolderOpen className="h-8 w-8 text-ink-subtle/60" strokeWidth={1.5} />
          <h2 className="mt-3 font-display text-base font-semibold text-ink">
            {hasFilters ? 'No matching titles' : 'Library is empty'}
          </h2>
          <p className="mt-1 max-w-sm text-xs text-ink-muted">
            {hasFilters
              ? 'Try clearing your search, franchise filter, or media filter.'
              : user?.role === 'ADMIN'
                ? 'Add a folder in Admin Settings and run Scan Now.'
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
              className="mt-5 rounded-md border border-line bg-card px-3.5 py-2 text-xs font-medium text-ink transition-colors hover:bg-card-hover"
            >
              Reset filters
            </button>
          ) : user?.role === 'ADMIN' ? (
            <Link
              to="/admin"
              className="mt-5 inline-flex items-center gap-1.5 rounded-md bg-accent px-3.5 py-2 text-xs font-semibold text-accent-fg transition-colors hover:bg-accent-hover"
            >
              <Settings className="h-3.5 w-3.5" />
              Admin Settings
            </Link>
          ) : null}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-x-4 gap-y-6 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 sm:gap-x-5">
          {items.map((item) => {
            if (item.kind === 'franchise') {
              const readCount = item.readIssueCount ?? 0;
              const inProgCount = item.inProgressIssueCount ?? 0;
              const pct = item.progressPercent ?? 0;
              const hasProgress = readCount > 0 || inProgCount > 0;
              const isAllRead = item.issueCount > 0 && readCount >= item.issueCount;
              const barWidth = isAllRead ? 100 : Math.max(pct, inProgCount > 0 ? 8 : 0);

              return (
                <div key={`franchise-${item.name}`} className="group relative flex flex-col">
                  {isAdmin && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setCoverModalTarget({
                          name: item.name,
                          customCoverUrl: item.customCoverUrl ?? null,
                          coverIssueId: item.coverIssueId,
                        });
                      }}
                      title={`Change cover for ${item.name}`}
                      aria-label={`Change cover for ${item.name}`}
                      className="sv-on-dark absolute top-2 right-2 z-10 rounded-sm bg-black/75 p-1.5 text-white/90 opacity-100 backdrop-blur-xs transition-opacity sm:opacity-0 sm:group-hover:opacity-100 sm:focus-visible:opacity-100 hover:bg-accent hover:text-accent-fg"
                    >
                      <ImagePlus className="h-3.5 w-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => updateParams({ franchise: item.name, view: 'franchise' })}
                    className="flex flex-1 flex-col text-left"
                  >
                    <div className="sv-poster relative aspect-[2/3] w-full overflow-hidden rounded-md bg-card-elevated ring-1 ring-black/15">
                      <CoverImage
                        issueId={item.coverIssueId}
                        src={item.customCoverUrl ?? null}
                        alt={item.name}
                        imgClassName="group-hover:scale-[1.03]"
                      />
                      <span className="sv-on-dark absolute bottom-2 left-2 rounded-sm bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold tabular-nums text-white backdrop-blur-xs">
                        {item.seriesCount} series
                      </span>
                      {hasProgress && (
                        <div className="absolute inset-x-0 bottom-0 h-[2px] bg-black/50">
                          <div
                            className={`h-full ${isAllRead ? 'bg-emerald-500' : 'bg-accent'}`}
                            style={{ width: `${barWidth}%` }}
                          />
                        </div>
                      )}
                    </div>
                    <div className="mt-2 space-y-0.5">
                      <h3 className="truncate text-[13px] font-medium leading-snug text-ink transition-colors group-hover:text-accent-text">
                        {item.name}
                      </h3>
                      <p className="truncate text-[11px] tabular-nums text-ink-subtle">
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
                className="group flex flex-col"
              >
                <div className="sv-poster relative aspect-[2/3] w-full overflow-hidden rounded-md bg-card-elevated ring-1 ring-black/15">
                  <CoverImage
                    issueId={item.coverIssueId}
                    src={item.customCoverUrl ?? null}
                    alt={item.title}
                    imgClassName="group-hover:scale-[1.03]"
                  />
                  {(item.userMeta?.isFavorite || item.userMeta?.rating) && (
                    <span className="sv-on-dark absolute top-2 right-2 inline-flex items-center gap-1 rounded-sm bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-white backdrop-blur-xs">
                      {item.userMeta.isFavorite && (
                        <Heart className="h-2.5 w-2.5 fill-rose-400 text-rose-400" />
                      )}
                      {item.userMeta.rating && (
                        <span className="inline-flex items-center gap-0.5 tabular-nums text-amber-300">
                          <Star className="h-2.5 w-2.5 fill-amber-400 text-amber-400" />
                          {item.userMeta.rating}
                        </span>
                      )}
                    </span>
                  )}
                  {hasProgress && (
                    <div className="absolute inset-x-0 bottom-0 h-[2px] bg-black/50">
                      <div
                        className={`h-full ${isAllRead ? 'bg-emerald-500' : 'bg-accent'}`}
                        style={{ width: `${barWidth}%` }}
                      />
                    </div>
                  )}
                </div>
                <div className="mt-2 space-y-0.5">
                  <h3
                    className="truncate text-[13px] font-medium leading-snug text-ink transition-colors group-hover:text-accent-text"
                    title={item.title}
                  >
                    {item.title}
                  </h3>
                  <p className="truncate text-[11px] tabular-nums text-ink-subtle">
                    {readCount > 0 && !isAllRead
                      ? `${readCount}/${item.issueCount} read`
                      : [
                          `${item.issueCount} ${item.issueCount === 1 ? 'issue' : 'issues'}`,
                          item.startYear ? String(item.startYear) : null,
                        ]
                          .filter(Boolean)
                          .join(' · ')}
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
