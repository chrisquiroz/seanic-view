import { Bookmark, Heart, Loader2, Lock, Plus, Sparkles } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import type { QuickShelfSummary, ShelfSummary } from '@seanic-view/shared';
import { CoverImage } from '../components/CoverImage';
import { ShelfEditorModal } from '../components/ShelfEditorModal';
import { api, ApiError } from '../lib/api';

function MosaicCover({
  coverIssueIds,
  fallbackLabel,
  fallbackIcon,
}: {
  coverIssueIds: string[];
  fallbackLabel: string;
  fallbackIcon?: React.ReactNode;
}) {
  if (coverIssueIds.length === 0) {
    return (
      <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-card-elevated to-obsidian text-ink-subtle">
        {fallbackIcon ?? <Bookmark className="h-6 w-6 opacity-50" strokeWidth={1.5} />}
        <span className="text-xs font-medium text-ink-muted">{fallbackLabel}</span>
      </div>
    );
  }
  if (coverIssueIds.length === 1) {
    return (
      <div className="aspect-[4/3] w-full overflow-hidden">
        <CoverImage
          issueId={coverIssueIds[0]!}
          alt={fallbackLabel}
          imgClassName="group-hover:scale-[1.03]"
        />
      </div>
    );
  }
  const slots = [0, 1, 2, 3].map((i) => coverIssueIds[i] ?? null);
  return (
    <div className="grid aspect-[4/3] w-full grid-cols-2 grid-rows-2 gap-0.5 bg-obsidian">
      {slots.map((id, idx) =>
        id ? (
          <div key={`${id}-${idx}`} className="overflow-hidden">
            <CoverImage issueId={id} alt={fallbackLabel} />
          </div>
        ) : (
          <div key={`empty-${idx}`} className="bg-card-elevated" />
        )
      )}
    </div>
  );
}

export function ShelvesPage() {
  const [shelves, setShelves] = useState<ShelfSummary[]>([]);
  const [quick, setQuick] = useState<QuickShelfSummary>({
    favoritesCount: 0,
    favoritesCovers: [],
    wantToReadCount: 0,
    wantToReadCovers: [],
  });
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.shelves.list();
      setShelves(res.shelves);
      setQuick(res.quick);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load shelves');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="space-y-8">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-ink sm:text-[26px]">
            Shelves
          </h1>
          <span className="inline-flex items-center gap-1 rounded-sm border border-line bg-card px-2 py-0.5 text-[10px] font-medium text-ink-subtle">
            <Lock className="h-2.5 w-2.5" />
            Private
          </span>
        </div>
        <button
          type="button"
          onClick={() => setEditorOpen(true)}
          className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3.5 py-2 text-xs font-semibold text-accent-fg transition-colors hover:bg-accent-hover"
        >
          <Plus className="h-3.5 w-3.5" />
          New Shelf
        </button>
      </div>

      {error && (
        <div className="rounded-md border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex h-48 items-center justify-center gap-2 text-xs text-ink-muted">
          <Loader2 className="h-4 w-4 animate-spin text-accent" />
          Loading shelves…
        </div>
      ) : (
        <>
          {/* Built-in Quick Shelves */}
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Link
              to="/shelves/quick/favorites"
              className="sv-panel group overflow-hidden rounded-lg border border-line bg-card transition-colors hover:border-line-strong"
            >
              <MosaicCover
                coverIssueIds={quick.favoritesCovers}
                fallbackLabel="Favorites"
                fallbackIcon={<Heart className="h-6 w-6 text-rose-400/70" />}
              />
              <div className="flex items-center justify-between px-3.5 py-3">
                <div>
                  <h2 className="flex items-center gap-1.5 font-display text-sm font-semibold text-ink group-hover:text-rose-300">
                    <Heart className="h-3.5 w-3.5 fill-rose-400 text-rose-400" />
                    Favorites
                  </h2>
                  <p className="mt-0.5 text-[11px] tabular-nums text-ink-subtle">
                    {quick.favoritesCount} {quick.favoritesCount === 1 ? 'item' : 'items'}
                  </p>
                </div>
              </div>
            </Link>

            <Link
              to="/shelves/quick/want-to-read"
              className="sv-panel group overflow-hidden rounded-lg border border-line bg-card transition-colors hover:border-line-strong"
            >
              <MosaicCover
                coverIssueIds={quick.wantToReadCovers}
                fallbackLabel="Want to Read"
                fallbackIcon={<Bookmark className="h-6 w-6 text-accent/70" />}
              />
              <div className="flex items-center justify-between px-3.5 py-3">
                <div>
                  <h2 className="flex items-center gap-1.5 font-display text-sm font-semibold text-ink group-hover:text-accent-text">
                    <Bookmark className="h-3.5 w-3.5 fill-accent text-accent" />
                    Want to Read
                  </h2>
                  <p className="mt-0.5 text-[11px] tabular-nums text-ink-subtle">
                    {quick.wantToReadCount} series
                  </p>
                </div>
              </div>
            </Link>
          </section>

          {/* Custom & Smart Shelves */}
          <section className="space-y-4">
            <div className="flex items-baseline gap-2.5 border-b border-line/70 pb-2.5">
              <h2 className="font-display text-base font-semibold text-ink">Custom &amp; Smart Shelves</h2>
              {shelves.length > 0 && (
                <span className="text-xs tabular-nums text-ink-subtle">{shelves.length}</span>
              )}
            </div>

            {shelves.length === 0 ? (
              <div className="sv-panel rounded-lg border border-dashed border-line bg-card/50 px-6 py-14 text-center">
                <Sparkles className="mx-auto h-7 w-7 text-ink-subtle/60" strokeWidth={1.5} />
                <h3 className="mt-3 font-display text-sm font-semibold text-ink">No custom shelves yet</h3>
                <p className="mt-1 text-xs text-ink-muted">
                  Create a manual collection or a rule-based smart shelf.
                </p>
                <button
                  type="button"
                  onClick={() => setEditorOpen(true)}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-md bg-accent px-3.5 py-2 text-xs font-semibold text-accent-fg hover:bg-accent-hover"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Create Shelf
                </button>
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {shelves.map((shelf) => (
                  <Link
                    key={shelf.id}
                    to={`/shelves/${encodeURIComponent(shelf.id)}`}
                    className="sv-panel group overflow-hidden rounded-lg border border-line bg-card transition-colors hover:border-line-strong"
                  >
                    <div className="relative">
                      <MosaicCover
                        coverIssueIds={shelf.coverIssueIds}
                        fallbackLabel={shelf.name}
                        fallbackIcon={
                          shelf.type === 'SMART' ? (
                            <Sparkles className="h-6 w-6 text-accent/70" />
                          ) : undefined
                        }
                      />
                      <span
                        className={`absolute top-2 left-2 inline-flex items-center gap-1 rounded-sm px-1.5 py-0.5 text-[10px] font-semibold tracking-wide uppercase ${
                          shelf.type === 'SMART'
                            ? 'bg-accent/95 text-accent-fg'
                            : 'sv-on-dark bg-black/75 text-white backdrop-blur-xs'
                        }`}
                      >
                        {shelf.type === 'SMART' ? 'Smart' : 'Manual'}
                      </span>
                    </div>
                    <div className="px-3.5 py-3">
                      <h3 className="truncate font-display text-sm font-semibold text-ink group-hover:text-accent-text">
                        {shelf.name}
                      </h3>
                      {shelf.description && (
                        <p className="mt-0.5 line-clamp-1 text-xs text-ink-muted">{shelf.description}</p>
                      )}
                      <p className="mt-1 text-[11px] tabular-nums text-ink-subtle">
                        {shelf.itemCount} {shelf.itemCount === 1 ? 'item' : 'items'}
                      </p>
                    </div>
                  </Link>
                ))}
              </div>
            )}
          </section>
        </>
      )}

      <ShelfEditorModal
        open={editorOpen}
        onClose={() => setEditorOpen(false)}
        onSaved={() => void load()}
      />
    </div>
  );
}
