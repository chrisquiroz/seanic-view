import {
  ArrowLeft,
  ArrowUpDown,
  ChevronDown,
  FolderOpen,
  Heart,
  ImagePlus,
  Layers,
  LayoutGrid,
  Loader2,
  Pencil,
  RotateCcw,
  Save,
  Search,
  Settings,
  SlidersHorizontal,
  Star,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState, type CSSProperties } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import type {
  FranchiseSummaryOption,
  LibraryGridItem,
  LibraryPublisherOption,
  LibraryReadStatusFilter,
  LibrarySortOption,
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

const SORT_OPTIONS: Array<{ value: LibrarySortOption; label: string }> = [
  { value: 'title-asc', label: 'Title A–Z' },
  { value: 'title-desc', label: 'Title Z–A' },
  { value: 'year-asc', label: 'Year: Oldest First' },
  { value: 'year-desc', label: 'Year: Newest First' },
  { value: 'recent', label: 'Recently Added' },
  { value: 'issues-desc', label: 'Most Issues' },
];

const STATUS_OPTIONS: Array<{ value: LibraryReadStatusFilter; label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'unread', label: 'Unread' },
  { value: 'in-progress', label: 'In Progress' },
  { value: 'completed', label: 'Completed' },
];

const DECADE_PRESETS: Array<{ id: string; label: string; from: number | null; to: number | null }> = [
  { id: '', label: 'Any Year', from: null, to: null },
  { id: '2020s', label: '2020s', from: 2020, to: 2029 },
  { id: '2010s', label: '2010s', from: 2010, to: 2019 },
  { id: '2000s', label: '2000s', from: 2000, to: 2009 },
  { id: '1990s', label: '1990s', from: 1990, to: 1999 },
  { id: '1980s', label: '1980s', from: 1980, to: 1989 },
  { id: '1970s', label: '1970s', from: 1970, to: 1979 },
  { id: 'classic', label: 'Classic (<1970)', from: 1900, to: 1969 },
];

function parseValidYearParam(raw: string | null): number | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!/^\d{4}$/.test(trimmed)) return null;
  const num = Number.parseInt(trimmed, 10);
  return num >= 1900 && num <= 2100 ? num : null;
}

function parseSortParam(raw: string | null): LibrarySortOption {
  const lowered = (raw ?? '').trim().toLowerCase();
  const match = SORT_OPTIONS.find((opt) => opt.value === lowered);
  return match ? match.value : 'title-asc';
}

function parseStatusParam(raw: string | null): LibraryReadStatusFilter {
  const lowered = (raw ?? '').trim().toLowerCase();
  if (lowered === 'unread' || lowered === 'in-progress' || lowered === 'completed') {
    return lowered;
  }
  return 'all';
}

export function LibraryPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const [searchParams, setSearchParams] = useSearchParams();

  const rawMedia = (searchParams.get('media') ?? 'ALL').toUpperCase();
  const mediaType: MediaFilter =
    rawMedia === 'COMIC' || rawMedia === 'STRIP' || rawMedia === 'MAGAZINE' ? rawMedia : 'ALL';
  // Default Library grouping is Franchise unless the user explicitly chooses `?view=series`
  const preferredView: LibraryViewMode =
    searchParams.get('view') === 'series' ? 'series' : 'franchise';
  const activeFranchise = searchParams.get('franchise');
  const activePublisher = searchParams.get('publisher') ?? '';
  const activeYearFrom = parseValidYearParam(searchParams.get('yearFrom'));
  const activeYearTo = parseValidYearParam(searchParams.get('yearTo'));
  const activeStatus = parseStatusParam(searchParams.get('status'));
  const activeSort = parseSortParam(searchParams.get('sort'));

  const urlQuery = searchParams.get('q') ?? '';
  const [searchInput, setSearchInput] = useState(urlQuery);
  const [debouncedQuery, setDebouncedQuery] = useState(urlQuery);

  // Debounced manual 4-digit year inputs (prevents mid-keystroke empty flashes)
  const [yearFromInput, setYearFromInput] = useState(activeYearFrom ? String(activeYearFrom) : '');
  const [yearToInput, setYearToInput] = useState(activeYearTo ? String(activeYearTo) : '');
  const [mobileFiltersOpen, setMobileFiltersOpen] = useState(false);

  const [items, setItems] = useState<LibraryGridItem[]>([]);
  const [franchises, setFranchises] = useState<FranchiseSummaryOption[]>([]);
  const [publishers, setPublishers] = useState<LibraryPublisherOption[]>([]);
  const [yearBounds, setYearBounds] = useState<{ min: number | null; max: number | null }>({
    min: null,
    max: null,
  });
  const [filtersLoadedKey, setFiltersLoadedKey] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [refreshTick, setRefreshTick] = useState(0);

  const isSearching = debouncedQuery.length > 0;
  const hasInnerFilters =
    Boolean(activePublisher) ||
    activeYearFrom !== null ||
    activeYearTo !== null ||
    activeStatus !== 'all' ||
    isSearching;
  const hasNarrowingFilters = Boolean(activeFranchise) || hasInnerFilters;
  const secondaryFilterCount =
    (activePublisher ? 1 : 0) +
    (activeYearFrom !== null || activeYearTo !== null ? 1 : 0) +
    (activeStatus !== 'all' ? 1 : 0);

  const currentFiltersKey = `${mediaType}::${(activeFranchise ?? '').trim().toLowerCase()}`;
  const filtersReady = filtersLoadedKey === currentFiltersKey;
  const hasFranchises = franchises.length > 0;

  // Query in Series mode whenever explicitly toggled or any narrowing filter/search is active.
  // When 0 franchises exist, the API's franchise mode already returns standalone series cleanly
  // (avoiding a double fetch) while `displayViewMode` reflects Series in the UI.
  const requestedView: LibraryViewMode =
    preferredView === 'series' || hasNarrowingFilters ? 'series' : 'franchise';
  const displayViewMode: LibraryViewMode =
    requestedView === 'series' || (filtersReady && !hasFranchises) ? 'series' : 'franchise';

  const [coverModalTarget, setCoverModalTarget] = useState<{
    name: string;
    customCoverUrl: string | null;
    coverIssueId: string | null;
  } | null>(null);
  const [editingFranchiseDesc, setEditingFranchiseDesc] = useState(false);
  const [franchiseDescDraft, setFranchiseDescDraft] = useState('');
  const [savingFranchiseDesc, setSavingFranchiseDesc] = useState(false);

  // Sync URL → local inputs on browser Back/Forward
  useEffect(() => {
    setSearchInput(urlQuery);
    setDebouncedQuery(urlQuery.trim());
  }, [urlQuery]);

  useEffect(() => {
    setYearFromInput(activeYearFrom ? String(activeYearFrom) : '');
  }, [activeYearFrom]);

  useEffect(() => {
    setYearToInput(activeYearTo ? String(activeYearTo) : '');
  }, [activeYearTo]);

  // Debounced search query sync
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

  // Debounced 4-digit year range sync (only dispatches empty or valid 1900–2100 years)
  useEffect(() => {
    const timer = setTimeout(() => {
      const fromTrim = yearFromInput.trim();
      const toTrim = yearToInput.trim();
      const fromValid = fromTrim === '' ? null : parseValidYearParam(fromTrim);
      const toValid = toTrim === '' ? null : parseValidYearParam(toTrim);

      // Don't fire while user is mid-keystroke typing an incomplete year (e.g. "199")
      const fromIncomplete = fromTrim !== '' && fromValid === null;
      const toIncomplete = toTrim !== '' && toValid === null;
      if (fromIncomplete || toIncomplete) return;

      const curFrom = parseValidYearParam(searchParams.get('yearFrom'));
      const curTo = parseValidYearParam(searchParams.get('yearTo'));
      if (fromValid !== curFrom || toValid !== curTo) {
        const updated = new URLSearchParams(searchParams);
        if (fromValid !== null) updated.set('yearFrom', String(fromValid));
        else updated.delete('yearFrom');
        if (toValid !== null) updated.set('yearTo', String(toValid));
        else updated.delete('yearTo');
        setSearchParams(updated, { replace: true });
      }
    }, 300);
    return () => clearTimeout(timer);
  }, [yearFromInput, yearToInput, searchParams, setSearchParams]);

  // Load distinct filters (franchises, plus franchise-scoped publishers & year range)
  useEffect(() => {
    let active = true;
    const key = `${mediaType}::${(activeFranchise ?? '').trim().toLowerCase()}`;
    api.library
      .getFilters(mediaType, activeFranchise)
      .then((res) => {
        if (!active) return;
        setFranchises(res.franchises);
        setPublishers(res.publishers);
        setYearBounds({ min: res.minYear, max: res.maxYear });
        setFiltersLoadedKey(key);
      })
      .catch(() => {
        // Non-blocking
      });
    return () => {
      active = false;
    };
  }, [mediaType, activeFranchise, refreshTick]);

  // Load Library grid items
  useEffect(() => {
    let active = true;
    setLoading(true);
    setError(null);

    api.library
      .list({
        mediaType,
        view: requestedView,
        q: debouncedQuery || undefined,
        franchise: activeFranchise,
        publisher: activePublisher || undefined,
        yearFrom: activeYearFrom,
        yearTo: activeYearTo,
        status: activeStatus,
        sort: activeSort,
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
  }, [
    mediaType,
    requestedView,
    debouncedQuery,
    activeFranchise,
    activePublisher,
    activeYearFrom,
    activeYearTo,
    activeStatus,
    activeSort,
    refreshTick,
  ]);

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

  /**
   * Inside an active Franchise: resets ONLY inner sort & filters while strictly
   * preserving `?franchise=<name>` (separate from the "All Franchises" back button).
   */
  const clearFranchiseInnerFilters = () => {
    setSearchInput('');
    setDebouncedQuery('');
    setYearFromInput('');
    setYearToInput('');
    const next = new URLSearchParams();
    if (activeFranchise) next.set('franchise', activeFranchise);
    if (mediaType !== 'ALL') next.set('media', mediaType);
    if (searchParams.get('view') === 'series') next.set('view', 'series');
    setSearchParams(next, { replace: false });
  };

  /**
   * Top-level Library reset (clears all filters, keeping explicit `?view=series` & sort).
   */
  const clearAllTopLevelFilters = () => {
    setSearchInput('');
    setDebouncedQuery('');
    setYearFromInput('');
    setYearToInput('');
    const next = new URLSearchParams();
    if (searchParams.get('view') === 'series') next.set('view', 'series');
    if (activeSort !== 'title-asc') next.set('sort', activeSort);
    setSearchParams(next, { replace: false });
  };

  const exitActiveFranchise = () => {
    setYearFromInput('');
    setYearToInput('');
    updateParams({
      franchise: null,
      publisher: null,
      yearFrom: null,
      yearTo: null,
    });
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

  const matchedDecadeId = useMemo(() => {
    if (activeYearFrom === null && activeYearTo === null) return '';
    const found = DECADE_PRESETS.find((p) => p.from === activeYearFrom && p.to === activeYearTo);
    return found ? found.id : 'custom';
  }, [activeYearFrom, activeYearTo]);

  // Scope decade presets cleanly to the available year range (especially helpful inside a Franchise)
  const scopedDecadePresets = useMemo(() => {
    if (yearBounds.min === null || yearBounds.max === null) return DECADE_PRESETS;
    return DECADE_PRESETS.filter((preset) => {
      if (!preset.id) return true; // Always include "Any Year"
      if (preset.id === matchedDecadeId) return true;
      const pFrom = preset.from ?? 1800;
      const pTo = preset.to ?? 2150;
      return pTo >= yearBounds.min! && pFrom <= yearBounds.max!;
    });
  }, [yearBounds.min, yearBounds.max, matchedDecadeId]);

  const activeChips = useMemo(() => {
    const chips: Array<{ id: string; label: string; onRemove: () => void }> = [];
    if (activePublisher) {
      chips.push({
        id: 'publisher',
        label: `Publisher: ${activePublisher}`,
        onRemove: () => updateParams({ publisher: null }),
      });
    }
    if (activeYearFrom !== null || activeYearTo !== null) {
      const yearLabel =
        activeYearFrom !== null && activeYearTo !== null
          ? activeYearFrom === activeYearTo
            ? `Year: ${activeYearFrom}`
            : `Years: ${activeYearFrom}–${activeYearTo}`
          : activeYearFrom !== null
            ? `From: ${activeYearFrom}`
            : `Up to: ${activeYearTo}`;
      chips.push({
        id: 'years',
        label: yearLabel,
        onRemove: () => {
          setYearFromInput('');
          setYearToInput('');
          updateParams({ yearFrom: null, yearTo: null });
        },
      });
    }
    if (activeStatus !== 'all') {
      const statusLabel = STATUS_OPTIONS.find((s) => s.value === activeStatus)?.label ?? activeStatus;
      chips.push({
        id: 'status',
        label: `Status: ${statusLabel}`,
        onRemove: () => updateParams({ status: null }),
      });
    }
    if (debouncedQuery) {
      chips.push({
        id: 'q',
        label: `Search: "${debouncedQuery}"`,
        onRemove: () => {
          setSearchInput('');
          setDebouncedQuery('');
          updateParams({ q: null });
        },
      });
    }
    return chips;
  }, [activePublisher, activeYearFrom, activeYearTo, activeStatus, debouncedQuery]);

  const hasClearableFranchiseControls = hasInnerFilters || activeSort !== 'title-asc';
  const showFranchisePublisherDropdown = publishers.length > 1 || Boolean(activePublisher);
  const showFranchiseYearControls =
    yearBounds.min !== null || activeYearFrom !== null || activeYearTo !== null;
  const hasAnyResettableFilter = activeFranchise
    ? hasInnerFilters
    : mediaType !== 'ALL' || activeChips.length > 0;
  const selectedDropdownValue = activeFranchiseInfo?.name ?? activeFranchise ?? '';

  return (
    <div className="space-y-5">
      {/* ====================================================================
       * ACTIVE FRANCHISE VIEW: Cinematic Hero + Dedicated Sort & Filter Bar
       * ==================================================================== */}
      {activeFranchise ? (
        <>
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
                onClick={exitActiveFranchise}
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
                {yearBounds.min !== null && yearBounds.max !== null
                  ? yearBounds.min === yearBounds.max
                    ? ` · ${yearBounds.min}`
                    : ` · ${yearBounds.min}–${yearBounds.max}`
                  : ''}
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

          {/* Compact Editorial Franchise Sort & Filter Toolbar (Directly Under Hero Banner) */}
          <div className="space-y-2.5 border-b border-line pb-3.5">
            {/* Row 1: Live Count + Search/Switcher + Sort + Mobile Filters Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-baseline gap-2.5">
                <h2 className="font-display text-base font-semibold text-ink">Series</h2>
                {!loading && (
                  <span className="text-xs font-medium tabular-nums text-ink-subtle">
                    {hasInnerFilters && activeFranchiseInfo
                      ? `${items.length} of ${activeFranchiseInfo.seriesCount} series`
                      : `${items.length} ${items.length === 1 ? 'series' : 'series'}`}
                  </span>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                {/* Inline Search within this Franchise */}
                <div className="relative w-44 sm:w-56">
                  <Search className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-ink-subtle" />
                  <input
                    type="search"
                    value={searchInput}
                    onChange={(e) => setSearchInput(e.target.value)}
                    placeholder={`Search ${activeFranchiseInfo?.name ?? activeFranchise}…`}
                    aria-label="Search within franchise"
                    className="h-8 w-full rounded-md border border-line bg-card pr-7 pl-8 text-xs text-ink placeholder:text-ink-subtle transition-colors focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
                  />
                  {searchInput && (
                    <button
                      type="button"
                      onClick={() => setSearchInput('')}
                      aria-label="Clear franchise search"
                      className="absolute top-1/2 right-1.5 -translate-y-1/2 rounded-sm p-0.5 text-ink-subtle hover:text-ink"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>

                {/* Mobile Filters Collapse Toggle */}
                <button
                  type="button"
                  onClick={() => setMobileFiltersOpen((v) => !v)}
                  aria-expanded={mobileFiltersOpen}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors md:hidden ${
                    mobileFiltersOpen || secondaryFilterCount > 0
                      ? 'border-accent/50 bg-accent-soft/60 text-accent-text'
                      : 'border-line bg-card text-ink-muted hover:text-ink'
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Filters
                  {secondaryFilterCount > 0 && (
                    <span className="rounded-sm bg-accent px-1.5 py-0.2 text-[10px] font-semibold tabular-nums text-accent-fg">
                      {secondaryFilterCount}
                    </span>
                  )}
                </button>

                {/* Sort Dropdown */}
                <div className="relative">
                  <ArrowUpDown className="pointer-events-none absolute top-1/2 left-2.5 h-3 w-3 -translate-y-1/2 text-ink-subtle" />
                  <select
                    aria-label="Sort franchise series"
                    value={activeSort}
                    onChange={(e) => {
                      const val = e.target.value as LibrarySortOption;
                      updateParams({ sort: val === 'title-asc' ? null : val });
                    }}
                    className="h-8 appearance-none rounded-md border border-line bg-card pr-7 pl-7 text-xs font-medium text-ink transition-colors focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
                  >
                    {SORT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute top-1/2 right-2 h-3 w-3 -translate-y-1/2 text-ink-subtle" />
                </div>
              </div>
            </div>

            {/* Row 2: Franchise-Scoped Filter Controls (Desktop inline / Mobile collapsible) */}
            <div
              className={`${
                mobileFiltersOpen ? 'flex' : 'hidden md:flex'
              } flex-wrap items-center gap-2 pt-0.5`}
            >
              {/* Status Filter */}
              <div className="relative min-w-[122px] flex-1 sm:flex-none">
                <select
                  aria-label="Filter franchise by reading status"
                  value={activeStatus}
                  onChange={(e) => {
                    const val = e.target.value as LibraryReadStatusFilter;
                    updateParams({ status: val === 'all' ? null : val });
                  }}
                  className="h-8 w-full appearance-none rounded-md border border-line bg-card pr-7 pl-2.5 text-xs font-medium text-ink transition-colors focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
                >
                  {STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.value === 'all' ? 'Status: All' : opt.label}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute top-1/2 right-2 h-3 w-3 -translate-y-1/2 text-ink-subtle" />
              </div>

              {/* Year / Decade Filter (scoped to franchise's year range) */}
              {showFranchiseYearControls && (
                <>
                  <div className="relative min-w-[122px] flex-1 sm:flex-none">
                    <select
                      aria-label="Filter franchise by decade"
                      value={matchedDecadeId}
                      onChange={(e) => {
                        const id = e.target.value;
                        const preset = DECADE_PRESETS.find((p) => p.id === id);
                        if (!preset) return;
                        setYearFromInput(preset.from ? String(preset.from) : '');
                        setYearToInput(preset.to ? String(preset.to) : '');
                        updateParams({
                          yearFrom: preset.from ? String(preset.from) : null,
                          yearTo: preset.to ? String(preset.to) : null,
                        });
                      }}
                      className="h-8 w-full appearance-none rounded-md border border-line bg-card pr-7 pl-2.5 text-xs font-medium text-ink transition-colors focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
                    >
                      {scopedDecadePresets.map((p) => (
                        <option key={p.id || 'any'} value={p.id}>
                          {p.label}
                        </option>
                      ))}
                      {matchedDecadeId === 'custom' && <option value="custom">Custom Range</option>}
                    </select>
                    <ChevronDown className="pointer-events-none absolute top-1/2 right-2 h-3 w-3 -translate-y-1/2 text-ink-subtle" />
                  </div>

                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={4}
                      value={yearFromInput}
                      onChange={(e) => setYearFromInput(e.target.value.replace(/[^\d]/g, '').slice(0, 4))}
                      placeholder={yearBounds.min ? String(yearBounds.min) : 'From'}
                      aria-label="Franchise from year"
                      className="h-8 w-[64px] rounded-md border border-line bg-card px-2 text-center text-xs tabular-nums text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
                    />
                    <span className="text-xs text-ink-subtle">–</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      maxLength={4}
                      value={yearToInput}
                      onChange={(e) => setYearToInput(e.target.value.replace(/[^\d]/g, '').slice(0, 4))}
                      placeholder={yearBounds.max ? String(yearBounds.max) : 'To'}
                      aria-label="Franchise to year"
                      className="h-8 w-[64px] rounded-md border border-line bg-card px-2 text-center text-xs tabular-nums text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
                    />
                  </div>
                </>
              )}

              {/* Publisher Dropdown (shown cleanly when franchise spans > 1 publisher/imprint) */}
              {showFranchisePublisherDropdown && (
                <div className="relative min-w-[155px] flex-1 sm:flex-none">
                  <select
                    aria-label="Filter franchise by publisher"
                    value={activePublisher}
                    onChange={(e) => updateParams({ publisher: e.target.value || null })}
                    className="h-8 w-full appearance-none rounded-md border border-line bg-card pr-7 pl-2.5 text-xs font-medium text-ink transition-colors focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
                  >
                    <option value="">All Publishers ({publishers.length})</option>
                    {activePublisher &&
                      !publishers.some((p) => p.name.toLowerCase() === activePublisher.toLowerCase()) && (
                        <option value={activePublisher}>{activePublisher}</option>
                      )}
                    {publishers.map((p) => (
                      <option key={p.name.toLowerCase()} value={p.name}>
                        {p.name} ({p.count})
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute top-1/2 right-2 h-3 w-3 -translate-y-1/2 text-ink-subtle" />
                </div>
              )}

              {/* Quick Franchise Switcher Dropdown */}
              {franchises.length > 1 && (
                <div className="relative min-w-[155px] flex-1 sm:ml-auto sm:flex-none">
                  <Layers className="pointer-events-none absolute top-1/2 left-2.5 h-3.5 w-3.5 -translate-y-1/2 text-ink-subtle" />
                  <select
                    aria-label="Switch franchise"
                    value={selectedDropdownValue}
                    onChange={(e) => {
                      const nextFranchise = e.target.value || null;
                      setYearFromInput('');
                      setYearToInput('');
                      updateParams({
                        franchise: nextFranchise,
                        publisher: null,
                        yearFrom: null,
                        yearTo: null,
                      });
                    }}
                    className="h-8 w-full appearance-none rounded-md border border-line bg-card pr-7 pl-8 text-xs font-medium text-ink transition-colors focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
                  >
                    <option value="">All Franchises ({franchises.length})</option>
                    {!activeFranchiseInfo && (
                      <option value={activeFranchise}>{activeFranchise}</option>
                    )}
                    {franchises.map((f) => (
                      <option key={f.franchiseKey} value={f.name}>
                        {f.name} ({f.seriesCount})
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute top-1/2 right-2 h-3 w-3 -translate-y-1/2 text-ink-subtle" />
                </div>
              )}

              {/* Clear Filters (resets inner sort/filters ONLY — stays inside active franchise) */}
              {hasClearableFranchiseControls && (
                <button
                  type="button"
                  onClick={clearFranchiseInnerFilters}
                  className="inline-flex h-8 items-center gap-1 rounded-md border border-line bg-card px-2.5 text-xs font-medium text-ink-muted transition-colors hover:border-line-strong hover:text-ink"
                >
                  <RotateCcw className="h-3 w-3" />
                  Clear Filters
                </button>
              )}
            </div>

            {/* Active Inner Filter Chips inside Franchise */}
            {activeChips.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {activeChips.map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={chip.onRemove}
                    className="inline-flex items-center gap-1 rounded-sm border border-accent/35 bg-accent-soft/60 px-2 py-0.5 text-[11px] font-medium text-accent-text transition-colors hover:bg-accent-soft"
                  >
                    <span>{chip.label}</span>
                    <X className="h-3 w-3" />
                  </button>
                ))}
              </div>
            )}
          </div>
        </>
      ) : (
        /* ====================================================================
         * TOP-LEVEL LIBRARY VIEW: Header, Search/Franchise Dropdown & Filters
         * ==================================================================== */
        <>
          <div className="flex flex-col gap-4 lg:flex-row lg:items-start lg:justify-between">
            <div className="flex items-baseline gap-2.5">
              <h1 className="font-display text-2xl font-semibold tracking-tight text-ink sm:text-[26px]">
                Library
              </h1>
              {!loading && (
                <span className="text-xs tabular-nums text-ink-subtle">
                  {items.length}{' '}
                  {displayViewMode === 'franchise' &&
                  items.length > 0 &&
                  items.every((item) => item.kind === 'franchise')
                    ? items.length === 1
                      ? 'franchise'
                      : 'franchises'
                    : items.length === 1
                      ? 'title'
                      : 'titles'}
                </span>
              )}
            </div>

            {/* Unified Search Input + Franchise Dropdown directly underneath */}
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

              {hasFranchises && (
                <div className="relative">
                  <Layers className="pointer-events-none absolute top-1/2 left-3 h-3.5 w-3.5 -translate-y-1/2 text-ink-subtle" />
                  <select
                    aria-label="Filter by franchise"
                    value=""
                    onChange={(e) => {
                      if (!e.target.value) return;
                      setYearFromInput('');
                      setYearToInput('');
                      updateParams({
                        franchise: e.target.value,
                        publisher: null,
                        yearFrom: null,
                        yearTo: null,
                      });
                    }}
                    className="h-9 w-full appearance-none rounded-md border border-line bg-card pr-8 pl-9 text-xs font-medium text-ink transition-colors focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
                  >
                    <option value="">All Franchises ({franchises.length})</option>
                    {franchises.map((f) => (
                      <option key={f.franchiseKey} value={f.name}>
                        {f.name} ({f.seriesCount})
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute top-1/2 right-2.5 h-3.5 w-3.5 -translate-y-1/2 text-ink-subtle" />
                </div>
              )}
            </div>
          </div>

          {/* Media Type Pills, Grouping Switch & Editorial Filter / Sort Bar */}
          <div className="space-y-3 border-b border-line pb-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex flex-wrap items-center gap-1" role="group" aria-label="Filter by media type">
                {MEDIA_PILLS.map((pill) => {
                  const active = mediaType === pill.value;
                  return (
                    <button
                      key={pill.value}
                      type="button"
                      onClick={() => {
                        if (pill.value === mediaType) return;
                        updateParams({
                          media: pill.value === 'ALL' ? null : pill.value,
                          franchise: null,
                          publisher: null,
                        });
                      }}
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

              <div className="flex flex-wrap items-center gap-2">
                {/* Mobile Filters Drawer Toggle */}
                <button
                  type="button"
                  onClick={() => setMobileFiltersOpen((v) => !v)}
                  aria-expanded={mobileFiltersOpen}
                  className={`inline-flex h-8 items-center gap-1.5 rounded-md border px-2.5 text-xs font-medium transition-colors md:hidden ${
                    mobileFiltersOpen || secondaryFilterCount > 0
                      ? 'border-accent/50 bg-accent-soft/60 text-accent-text'
                      : 'border-line bg-card text-ink-muted hover:text-ink'
                  }`}
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  Filters
                  {secondaryFilterCount > 0 && (
                    <span className="rounded-sm bg-accent px-1.5 py-0.2 text-[10px] font-semibold tabular-nums text-accent-fg">
                      {secondaryFilterCount}
                    </span>
                  )}
                </button>

                {/* Sort Dropdown */}
                <div className="relative">
                  <ArrowUpDown className="pointer-events-none absolute top-1/2 left-2.5 h-3 w-3 -translate-y-1/2 text-ink-subtle" />
                  <select
                    aria-label="Sort library"
                    value={activeSort}
                    onChange={(e) => {
                      const val = e.target.value as LibrarySortOption;
                      updateParams({ sort: val === 'title-asc' ? null : val });
                    }}
                    className="h-8 appearance-none rounded-md border border-line bg-card pr-7 pl-7 text-xs font-medium text-ink transition-colors focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
                  >
                    {SORT_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                  <ChevronDown className="pointer-events-none absolute top-1/2 right-2 h-3 w-3 -translate-y-1/2 text-ink-subtle" />
                </div>

                {!hasNarrowingFilters && (!filtersReady || hasFranchises) && (
                  <div
                    className="inline-flex h-8 items-center rounded-md border border-line bg-card p-0.5"
                    role="group"
                    aria-label="Browse grouping"
                  >
                    <button
                      type="button"
                      onClick={() => updateParams({ view: null })}
                      className={[
                        'inline-flex h-full items-center gap-1.5 rounded-sm px-2.5 text-xs font-medium transition-colors',
                        displayViewMode === 'franchise' ? 'bg-card-hover text-ink' : 'text-ink-muted hover:text-ink',
                      ].join(' ')}
                    >
                      <Layers className="h-3.5 w-3.5" />
                      Franchises
                    </button>
                    <button
                      type="button"
                      onClick={() => updateParams({ view: 'series' })}
                      className={[
                        'inline-flex h-full items-center gap-1.5 rounded-sm px-2.5 text-xs font-medium transition-colors',
                        displayViewMode === 'series' ? 'bg-card-hover text-ink' : 'text-ink-muted hover:text-ink',
                      ].join(' ')}
                    >
                      <LayoutGrid className="h-3.5 w-3.5" />
                      Series
                    </button>
                  </div>
                )}
              </div>
            </div>

            {/* Rich Editorial Filter Bar (inline on desktop, collapsible on mobile) */}
            <div
              className={`${
                mobileFiltersOpen ? 'flex' : 'hidden md:flex'
              } flex-wrap items-center gap-2 pt-0.5`}
            >
              {/* Publisher Filter */}
              <div className="relative min-w-[160px] flex-1 sm:flex-none">
                <select
                  aria-label="Filter by publisher"
                  value={activePublisher}
                  onChange={(e) => updateParams({ publisher: e.target.value || null })}
                  className="h-8 w-full appearance-none rounded-md border border-line bg-card pr-7 pl-2.5 text-xs font-medium text-ink transition-colors focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
                >
                  <option value="">All Publishers{publishers.length > 0 ? ` (${publishers.length})` : ''}</option>
                  {activePublisher &&
                    !publishers.some((p) => p.name.toLowerCase() === activePublisher.toLowerCase()) && (
                      <option value={activePublisher}>{activePublisher}</option>
                    )}
                  {publishers.map((p) => (
                    <option key={p.name.toLowerCase()} value={p.name}>
                      {p.name} ({p.count})
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute top-1/2 right-2 h-3 w-3 -translate-y-1/2 text-ink-subtle" />
              </div>

              {/* Status Filter */}
              <div className="relative min-w-[132px] flex-1 sm:flex-none">
                <select
                  aria-label="Filter by reading status"
                  value={activeStatus}
                  onChange={(e) => {
                    const val = e.target.value as LibraryReadStatusFilter;
                    updateParams({ status: val === 'all' ? null : val });
                  }}
                  className="h-8 w-full appearance-none rounded-md border border-line bg-card pr-7 pl-2.5 text-xs font-medium text-ink transition-colors focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
                >
                  {STATUS_OPTIONS.map((opt) => (
                    <option key={opt.value} value={opt.value}>
                      {opt.value === 'all' ? 'Status: All' : opt.label}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute top-1/2 right-2 h-3 w-3 -translate-y-1/2 text-ink-subtle" />
              </div>

              {/* Decade / Era Quick Selector */}
              <div className="relative min-w-[126px] flex-1 sm:flex-none">
                <select
                  aria-label="Filter by decade"
                  value={matchedDecadeId}
                  onChange={(e) => {
                    const id = e.target.value;
                    const preset = DECADE_PRESETS.find((p) => p.id === id);
                    if (!preset) return;
                    setYearFromInput(preset.from ? String(preset.from) : '');
                    setYearToInput(preset.to ? String(preset.to) : '');
                    updateParams({
                      yearFrom: preset.from ? String(preset.from) : null,
                      yearTo: preset.to ? String(preset.to) : null,
                    });
                  }}
                  className="h-8 w-full appearance-none rounded-md border border-line bg-card pr-7 pl-2.5 text-xs font-medium text-ink transition-colors focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
                >
                  {scopedDecadePresets.map((p) => (
                    <option key={p.id || 'any'} value={p.id}>
                      {p.label}
                    </option>
                  ))}
                  {matchedDecadeId === 'custom' && <option value="custom">Custom Range</option>}
                </select>
                <ChevronDown className="pointer-events-none absolute top-1/2 right-2 h-3 w-3 -translate-y-1/2 text-ink-subtle" />
              </div>

              {/* Debounced From–To 4-Digit Year Range Inputs */}
              <div className="flex items-center gap-1.5">
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  value={yearFromInput}
                  onChange={(e) => setYearFromInput(e.target.value.replace(/[^\d]/g, '').slice(0, 4))}
                  placeholder={yearBounds.min ? String(yearBounds.min) : 'From'}
                  aria-label="From year"
                  className="h-8 w-[68px] rounded-md border border-line bg-card px-2 text-center text-xs tabular-nums text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
                />
                <span className="text-xs text-ink-subtle">–</span>
                <input
                  type="text"
                  inputMode="numeric"
                  maxLength={4}
                  value={yearToInput}
                  onChange={(e) => setYearToInput(e.target.value.replace(/[^\d]/g, '').slice(0, 4))}
                  placeholder={yearBounds.max ? String(yearBounds.max) : 'To'}
                  aria-label="To year"
                  className="h-8 w-[68px] rounded-md border border-line bg-card px-2 text-center text-xs tabular-nums text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
                />
              </div>
            </div>

            {/* Removable Active Filter Chips */}
            {activeChips.length > 0 && (
              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                {activeChips.map((chip) => (
                  <button
                    key={chip.id}
                    type="button"
                    onClick={chip.onRemove}
                    className="inline-flex items-center gap-1 rounded-sm border border-accent/35 bg-accent-soft/60 px-2 py-0.5 text-[11px] font-medium text-accent-text transition-colors hover:bg-accent-soft"
                  >
                    <span>{chip.label}</span>
                    <X className="h-3 w-3" />
                  </button>
                ))}
                <button
                  type="button"
                  onClick={clearAllTopLevelFilters}
                  className="px-1.5 py-0.5 text-[11px] font-medium text-ink-muted transition-colors hover:text-ink"
                >
                  Clear all
                </button>
              </div>
            )}
          </div>
        </>
      )}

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
            {activeFranchise
              ? `No matching series in ${activeFranchiseInfo?.name ?? activeFranchise}`
              : hasAnyResettableFilter
                ? 'No matching titles'
                : 'Library is empty'}
          </h2>
          <p className="mt-1 max-w-sm text-xs text-ink-muted">
            {hasAnyResettableFilter
              ? 'Try adjusting or clearing your active search, publisher, year, or status filters.'
              : user?.role === 'ADMIN'
                ? 'Add a folder in Admin Settings and run Scan Now.'
                : 'Ask your administrator to add and scan a library folder.'}
          </p>
          {hasAnyResettableFilter ? (
            <button
              type="button"
              onClick={activeFranchise ? clearFranchiseInnerFilters : clearAllTopLevelFilters}
              className="mt-5 rounded-md border border-line bg-card px-3.5 py-2 text-xs font-medium text-ink transition-colors hover:bg-card-hover"
            >
              {activeFranchise ? 'Clear Filters' : 'Reset filters'}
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
          {items.map((item, idx) => {
            const staggerStyle =
              idx < 12 ? ({ '--sv-stagger': `${idx * 20}ms` } as CSSProperties) : undefined;
            const enterClass = idx < 12 ? 'sv-card-enter' : '';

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
                  style={staggerStyle}
                  className={`group relative flex flex-col ${enterClass}`}
                >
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
                    onClick={() => updateParams({ franchise: item.name })}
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
                style={staggerStyle}
                className={`group flex flex-col ${enterClass}`}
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
