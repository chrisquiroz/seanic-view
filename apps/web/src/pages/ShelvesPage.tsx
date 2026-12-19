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
        {fallbackIcon ?? <Bookmark className="h-7 w-7 opacity-60" strokeWidth={1.5} />}
        <span className="text-xs font-medium text-ink-muted">{fallbackLabel}</span>
      </div>
    );
  }
  if (coverIssueIds.length === 1) {
    return (
      <div className="aspect-[4/3] w-full overflow-hidden">
        <CoverImage issueId={coverIssueIds[0]!} alt={fallbackLabel} />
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
          <div key={`empty-${idx}`} className="bg-card-hover" />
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
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">My Shelves</h1>
          <p className="mt-1 inline-flex items-center gap-1.5 text-sm text-ink-muted">
            <Lock className="h-3.5 w-3.5 text-ink-subtle" />
            Private to your account — favorites, ratings, and shelves are never shared.
          </p>
        </div>
        <button
          type="button"
          onClick={() => setEditorOpen(true)}
          className="inline-flex items-center gap-2 self-start rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-accent-fg transition-colors hover:bg-accent-hover sm:self-auto"
        >
          <Plus className="h-4 w-4" />
          New Shelf
        </button>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex h-48 items-center justify-center gap-2 text-sm text-ink-muted">
          <Loader2 className="h-5 w-5 animate-spin text-accent" />
          Loading your shelves…
        </div>
      ) : (
        <>
          {/* Built-in Quick Shelves */}
          <section className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Link
              to="/shelves/quick/favorites"
              className="group overflow-hidden rounded-2xl border border-line bg-card transition-all hover:-translate-y-0.5 hover:border-rose-500/50"
            >
              <MosaicCover
                coverIssueIds={quick.favoritesCovers}
                fallbackLabel="Favorites"
                fallbackIcon={<Heart className="h-7 w-7 text-rose-400/70" />}
              />
              <div className="flex items-center justify-between p-4">
                <div>
                  <h2 className="flex items-center gap-1.5 text-sm font-semibold text-ink group-hover:text-rose-300">
                    <Heart className="h-3.5 w-3.5 fill-rose-400 text-rose-400" />
                    Favorites
                  </h2>
                  <p className="mt-0.5 text-xs text-ink-subtle">
                    {quick.favoritesCount} {quick.favoritesCount === 1 ? 'item' : 'items'}
                  </p>
                </div>
              </div>
            </Link>

            <Link
              to="/shelves/quick/want-to-read"
              className="group overflow-hidden rounded-2xl border border-line bg-card transition-all hover:-translate-y-0.5 hover:border-accent/60"
            >
              <MosaicCover
                coverIssueIds={quick.wantToReadCovers}
                fallbackLabel="Want to Read"
                fallbackIcon={<Bookmark className="h-7 w-7 text-accent/70" />}
              />
              <div className="flex items-center justify-between p-4">
                <div>
                  <h2 className="flex items-center gap-1.5 text-sm font-semibold text-ink group-hover:text-accent-hover">
                    <Bookmark className="h-3.5 w-3.5 fill-accent text-accent" />
                    Want to Read
                  </h2>
                  <p className="mt-0.5 text-xs text-ink-subtle">
                    {quick.wantToReadCount} {quick.wantToReadCount === 1 ? 'series' : 'series'}
                  </p>
                </div>
              </div>
            </Link>
          </section>

          {/* Custom Shelves */}
          <section className="space-y-4">
            <h2 className="text-base font-semibold text-ink">Custom & Smart Shelves</h2>

            {shelves.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-line bg-card/50 px-6 py-14 text-center">
                <Sparkles className="mx-auto h-8 w-8 text-ink-subtle/70" strokeWidth={1.5} />
                <h3 className="mt-3 text-sm font-semibold text-ink">No custom shelves yet</h3>
                <p className="mt-1 text-xs text-ink-muted">
                  Build a manual collection or a smart shelf powered by publisher, year, rating, or character rules.
                </p>
                <button
                  type="button"
                  onClick={() => setEditorOpen(true)}
                  className="mt-4 inline-flex items-center gap-1.5 rounded-lg bg-accent px-3.5 py-2 text-xs font-semibold text-accent-fg hover:bg-accent-hover"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Create your first shelf
                </button>
              </div>
            ) : (
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
                {shelves.map((shelf) => (
                  <Link
                    key={shelf.id}
                    to={`/shelves/${encodeURIComponent(shelf.id)}`}
                    className="group overflow-hidden rounded-2xl border border-line bg-card transition-all hover:-translate-y-0.5 hover:border-accent/60 hover:shadow-lg hover:shadow-black/40"
                  >
                    <div className="relative">
                      <MosaicCover
                        coverIssueIds={shelf.coverIssueIds}
                        fallbackLabel={shelf.name}
                        fallbackIcon={
                          shelf.type === 'SMART' ? (
                            <Sparkles className="h-7 w-7 text-accent/70" />
                          ) : undefined
                        }
                      />
                      <span
                        className={`absolute top-2.5 left-2.5 inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-semibold tracking-wide uppercase shadow ${
                          shelf.type === 'SMART'
                            ? 'bg-accent/90 text-accent-fg'
                            : 'bg-obsidian/85 text-ink-muted ring-1 ring-line'
                        }`}
                      >
                        {shelf.type === 'SMART' && <Sparkles className="h-2.5 w-2.5" />}
                        {shelf.type === 'SMART' ? 'Smart' : 'Manual'}
                      </span>
                    </div>
                    <div className="p-4">
                      <h3 className="truncate text-sm font-semibold text-ink group-hover:text-accent-hover">
                        {shelf.name}
                      </h3>
                      {shelf.description && (
                        <p className="mt-1 line-clamp-1 text-xs text-ink-muted">{shelf.description}</p>
                      )}
                      <p className="mt-1.5 text-xs text-ink-subtle">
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
