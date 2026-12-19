import { ArrowLeft, Loader2, Pencil, Sparkles, Trash2, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { ShelfDetailResponse, SmartShelfRules } from '@seanic-view/shared';
import { CoverImage } from '../components/CoverImage';
import { ShelfEditorModal } from '../components/ShelfEditorModal';
import { api, ApiError, formatIssueNumber, formatMediaTypeLabel, formatMediaTypeShort } from '../lib/api';

function describeSmartRules(rules: SmartShelfRules): string[] {
  const chips: string[] = [];
  if (rules.target === 'ISSUES') chips.push('Issues');
  else chips.push('Series');
  if (rules.mediaType) chips.push(formatMediaTypeLabel(rules.mediaType));
  if (rules.publisher) chips.push(`Publisher: ${rules.publisher}`);
  if (rules.yearMin || rules.yearMax) {
    chips.push(`Years: ${rules.yearMin ?? '…'}–${rules.yearMax ?? '…'}`);
  }
  if (rules.readStatus) {
    chips.push(
      rules.readStatus === 'UNREAD'
        ? 'Unread'
        : rules.readStatus === 'IN_PROGRESS'
          ? 'In Progress'
          : 'Completed'
    );
  }
  if (rules.minRating) chips.push(`${rules.minRating}+ stars`);
  if (rules.favoriteOnly) chips.push('Favorites');
  if (rules.wantToReadOnly) chips.push('Want to Read');
  if (rules.creatorOrCharacterQuery) chips.push(`Matches "${rules.creatorOrCharacterQuery}"`);
  return chips;
}

export function ShelfDetailPage({ quickKind }: { quickKind?: 'favorites' | 'want-to-read' }) {
  const { id } = useParams<{ id: string }>();
  const navigate = useNavigate();

  const [data, setData] = useState<ShelfDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [editorOpen, setEditorOpen] = useState(false);

  const isQuick = Boolean(quickKind);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = quickKind ? await api.shelves.getQuick(quickKind) : await api.shelves.get(id!);
      setData(res);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load shelf');
    } finally {
      setLoading(false);
    }
  }, [quickKind, id]);

  useEffect(() => {
    if (!quickKind && !id) return;
    void load();
  }, [quickKind, id, load]);

  const handleDelete = async () => {
    if (!data || isQuick) return;
    if (!window.confirm(`Delete shelf "${data.shelf.name}"? Your comic files will not be affected.`)) {
      return;
    }
    try {
      await api.shelves.delete(data.shelf.id);
      navigate('/shelves', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to delete shelf');
    }
  };

  const handleRemoveItem = async (itemId: string) => {
    if (!data || isQuick) return;
    try {
      await api.shelves.removeItem(data.shelf.id, itemId);
      setData((prev) =>
        prev
          ? {
              ...prev,
              shelf: { ...prev.shelf, itemCount: Math.max(0, prev.shelf.itemCount - 1) },
              items: prev.items.filter((it) => it.itemId !== itemId),
            }
          : null
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to remove item');
    }
  };

  if (loading) {
    return (
      <div className="flex h-48 items-center justify-center gap-2 text-sm text-ink-muted">
        <Loader2 className="h-5 w-5 animate-spin text-accent" />
        Loading shelf…
      </div>
    );
  }

  if (error && !data) {
    return (
      <div className="space-y-4">
        <Link to="/shelves" className="inline-flex items-center gap-1.5 text-sm text-ink-muted hover:text-ink">
          <ArrowLeft className="h-4 w-4" />
          Back to Shelves
        </Link>
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 p-4 text-sm text-red-300">
          {error}
        </div>
      </div>
    );
  }

  if (!data) return null;

  const { shelf, items } = data;
  const ruleChips = shelf.type === 'SMART' && shelf.rules ? describeSmartRules(shelf.rules) : [];

  return (
    <div className="space-y-6">
      <div>
        <Link to="/shelves" className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted hover:text-ink">
          <ArrowLeft className="h-3.5 w-3.5" />
          My Shelves
        </Link>

        <div className="mt-3 flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
          <div>
            <div className="flex items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight text-ink">{shelf.name}</h1>
              {!isQuick && shelf.type === 'SMART' && (
                <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-semibold text-accent-hover ring-1 ring-accent/30">
                  <Sparkles className="h-3 w-3" />
                  Smart
                </span>
              )}
            </div>
            {shelf.description && <p className="mt-1 text-sm text-ink-muted">{shelf.description}</p>}
            <p className="mt-1 text-xs text-ink-subtle">
              {items.length} {items.length === 1 ? 'item' : 'items'}
            </p>
            {ruleChips.length > 0 && (
              <div className="mt-3 flex flex-wrap gap-1.5">
                {ruleChips.map((chip) => (
                  <span
                    key={chip}
                    className="rounded-md border border-line bg-card px-2 py-0.5 text-[11px] text-ink-muted"
                  >
                    {chip}
                  </span>
                ))}
              </div>
            )}
          </div>

          {!isQuick && (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setEditorOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-medium text-ink hover:bg-card-hover"
              >
                <Pencil className="h-3.5 w-3.5" />
                Edit
              </button>
              <button
                type="button"
                onClick={() => void handleDelete()}
                className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-3 py-1.5 text-xs font-medium text-ink-muted hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-300"
              >
                <Trash2 className="h-3.5 w-3.5" />
                Delete
              </button>
            </div>
          )}
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line bg-card/50 px-6 py-16 text-center text-sm text-ink-muted">
          {shelf.type === 'SMART'
            ? 'No titles currently match these rules.'
            : 'This shelf is empty. Use "+ Shelf" on any series or issue to add it here.'}
        </div>
      ) : (
        <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6">
          {items.map((entry) => {
            if (entry.kind === 'series') {
              const s = entry.series;
              return (
                <div
                  key={`s-${s.id}`}
                  className="group relative flex flex-col overflow-hidden rounded-xl border border-line bg-card transition-all hover:-translate-y-0.5 hover:border-accent/60"
                >
                  {!isQuick && shelf.type === 'MANUAL' && entry.itemId && (
                    <button
                      type="button"
                      onClick={() => void handleRemoveItem(entry.itemId!)}
                      title="Remove from shelf"
                      aria-label={`Remove ${s.title}`}
                      className="absolute top-2 right-2 z-10 sv-on-dark rounded-full bg-black/75 p-1 text-white/85 opacity-0 backdrop-blur-sm transition-opacity group-hover:opacity-100 hover:bg-red-600 hover:text-white"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                  <Link to={`/series/${encodeURIComponent(s.id)}`} className="flex flex-1 flex-col">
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
                    <div className="p-3">
                      <p className="line-clamp-2 text-xs font-semibold text-ink group-hover:text-accent-hover sm:text-sm">
                        {s.title}
                      </p>
                      <p className="mt-1 truncate text-[11px] text-ink-subtle">
                        {s.publisher ?? `${s.issueCount} issues`}
                      </p>
                    </div>
                  </Link>
                </div>
              );
            }

            const iss = entry.issue;
            const num = formatIssueNumber(iss.issueNumberText);
            return (
              <div
                key={`i-${iss.id}`}
                className="group relative flex flex-col overflow-hidden rounded-xl border border-line bg-card transition-all hover:-translate-y-0.5 hover:border-accent/60"
              >
                {!isQuick && shelf.type === 'MANUAL' && entry.itemId && (
                  <button
                    type="button"
                    onClick={() => void handleRemoveItem(entry.itemId!)}
                    title="Remove from shelf"
                    aria-label={`Remove ${iss.title}`}
                    className="absolute top-2 right-2 z-10 sv-on-dark rounded-full bg-black/75 p-1 text-white/85 opacity-0 backdrop-blur-sm transition-opacity group-hover:opacity-100 hover:bg-red-600 hover:text-white"
                  >
                    <X className="h-3 w-3" />
                  </button>
                )}
                <Link to={`/read/${encodeURIComponent(iss.id)}`} className="flex flex-1 flex-col">
                  <div className="relative aspect-[2/3] w-full overflow-hidden">
                    <CoverImage issueId={iss.id} alt={iss.title} />
                    {num && (
                      <span className="absolute top-2 left-2 rounded-md bg-accent/90 px-1.5 py-0.5 text-[10px] font-semibold text-accent-fg">
                        {num}
                      </span>
                    )}
                    <span className="absolute right-2 bottom-2 rounded-md bg-obsidian/85 px-1.5 py-0.5 text-[10px] tabular-nums text-ink ring-1 ring-line">
                      {iss.pageCount}p
                    </span>
                  </div>
                  <div className="p-3">
                    <p className="truncate text-xs font-semibold text-ink group-hover:text-accent-hover">
                      {entry.series.title}
                    </p>
                    <p className="mt-0.5 truncate text-[11px] text-ink-subtle" title={iss.title}>
                      {iss.title}
                    </p>
                  </div>
                </Link>
              </div>
            );
          })}
        </div>
      )}

      {!isQuick && (
        <ShelfEditorModal
          open={editorOpen}
          editing={shelf}
          onClose={() => setEditorOpen(false)}
          onSaved={() => void load()}
        />
      )}
    </div>
  );
}
