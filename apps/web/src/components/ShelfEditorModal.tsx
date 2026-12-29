import { Bookmark, Loader2, Sparkles, X } from 'lucide-react';
import { useEffect, useState } from 'react';
import type {
  MediaType,
  ShelfSummary,
  ShelfType,
  SmartShelfReadStatus,
  SmartShelfRules,
  SmartShelfTarget,
} from '@seanic-view/shared';
import { api, ApiError } from '../lib/api';

interface ShelfEditorModalProps {
  open: boolean;
  editing?: ShelfSummary | null;
  onClose: () => void;
  onSaved: (shelf: ShelfSummary) => void;
}

export function ShelfEditorModal({ open, editing, onClose, onSaved }: ShelfEditorModalProps) {
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [type, setType] = useState<ShelfType>('MANUAL');

  // Smart rules
  const [target, setTarget] = useState<SmartShelfTarget>('SERIES');
  const [mediaType, setMediaType] = useState<string>('');
  const [publisher, setPublisher] = useState('');
  const [yearMin, setYearMin] = useState('');
  const [yearMax, setYearMax] = useState('');
  const [readStatus, setReadStatus] = useState<string>('');
  const [minRating, setMinRating] = useState<string>('');
  const [favoriteOnly, setFavoriteOnly] = useState(false);
  const [wantToReadOnly, setWantToReadOnly] = useState(false);
  const [query, setQuery] = useState('');

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setError(null);
    if (editing) {
      setName(editing.name);
      setDescription(editing.description ?? '');
      setType(editing.type);
      const r = editing.rules;
      setTarget(r?.target ?? 'SERIES');
      setMediaType(r?.mediaType ?? '');
      setPublisher(r?.publisher ?? '');
      setYearMin(r?.yearMin !== null && r?.yearMin !== undefined ? String(r.yearMin) : '');
      setYearMax(r?.yearMax !== null && r?.yearMax !== undefined ? String(r.yearMax) : '');
      setReadStatus(r?.readStatus ?? '');
      setMinRating(r?.minRating !== null && r?.minRating !== undefined ? String(r.minRating) : '');
      setFavoriteOnly(Boolean(r?.favoriteOnly));
      setWantToReadOnly(Boolean(r?.wantToReadOnly));
      setQuery(r?.creatorOrCharacterQuery ?? '');
    } else {
      setName('');
      setDescription('');
      setType('MANUAL');
      setTarget('SERIES');
      setMediaType('');
      setPublisher('');
      setYearMin('');
      setYearMax('');
      setReadStatus('');
      setMinRating('');
      setFavoriteOnly(false);
      setWantToReadOnly(false);
      setQuery('');
    }
  }, [open, editing]);

  if (!open) return null;

  const parseOptInt = (raw: string): number | null => {
    const trimmed = raw.trim();
    if (!trimmed) return null;
    const n = Number.parseInt(trimmed, 10);
    return Number.isFinite(n) ? n : null;
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setSaving(true);
    setError(null);

    const rules: SmartShelfRules | null =
      type === 'SMART'
        ? {
            target,
            mediaType: (mediaType || null) as MediaType | null,
            publisher: publisher.trim() || null,
            yearMin: parseOptInt(yearMin),
            yearMax: parseOptInt(yearMax),
            readStatus: (readStatus || null) as SmartShelfReadStatus | null,
            minRating: parseOptInt(minRating),
            favoriteOnly,
            wantToReadOnly: target === 'SERIES' ? wantToReadOnly : false,
            creatorOrCharacterQuery: query.trim() || null,
          }
        : null;

    try {
      const res = editing
        ? await api.shelves.update(editing.id, {
            name: name.trim(),
            description: description.trim() || null,
            rules,
          })
        : await api.shelves.create({
            name: name.trim(),
            description: description.trim() || null,
            type,
            rules,
          });
      onSaved(res.shelf);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to save shelf');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label={editing ? 'Edit shelf' : 'Create shelf'}
      onClick={onClose}
    >
      <div
        className="sv-panel sv-panel-enter flex max-h-[90vh] w-full max-w-lg flex-col overflow-hidden rounded-lg border border-line bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <h2 className="font-display text-base font-semibold text-ink">
            {editing ? 'Edit Shelf' : 'New Private Shelf'}
          </h2>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-md p-1 text-ink-muted hover:bg-card-hover hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="flex-1 space-y-4 overflow-y-auto p-5">
          {error && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              {error}
            </div>
          )}

          {!editing && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setType('MANUAL')}
                className={`flex items-center gap-2 rounded-xl border p-3 text-left transition-colors ${
                  type === 'MANUAL'
                    ? 'border-accent bg-accent-soft text-accent-hover'
                    : 'border-line bg-obsidian text-ink-muted hover:border-line-strong hover:text-ink'
                }`}
              >
                <Bookmark className="h-4 w-4 shrink-0" />
                <div>
                  <p className="text-xs font-semibold">Manual Shelf</p>
                  <p className="text-[11px] opacity-80">Pick series & issues</p>
                </div>
              </button>
              <button
                type="button"
                onClick={() => setType('SMART')}
                className={`flex items-center gap-2 rounded-xl border p-3 text-left transition-colors ${
                  type === 'SMART'
                    ? 'border-accent bg-accent-soft text-accent-hover'
                    : 'border-line bg-obsidian text-ink-muted hover:border-line-strong hover:text-ink'
                }`}
              >
                <Sparkles className="h-4 w-4 shrink-0" />
                <div>
                  <p className="text-xs font-semibold">Smart Shelf</p>
                  <p className="text-[11px] opacity-80">Auto-updates via rules</p>
                </div>
              </button>
            </div>
          )}

          <div>
            <label htmlFor="shelf-name" className="block text-xs font-medium text-ink-muted">
              Name
            </label>
            <input
              id="shelf-name"
              type="text"
              required
              maxLength={100}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={type === 'SMART' ? 'e.g. Unread 80s Marvel' : 'e.g. Weekend Reads'}
              className="mt-1 w-full rounded-lg border border-line bg-obsidian px-3 py-2 text-sm text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
            />
          </div>

          <div>
            <label htmlFor="shelf-desc" className="block text-xs font-medium text-ink-muted">
              Description (optional)
            </label>
            <textarea
              id="shelf-desc"
              rows={2}
              maxLength={400}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              className="mt-1 w-full rounded-lg border border-line bg-obsidian px-3 py-2 text-sm text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
            />
          </div>

          {type === 'SMART' && (
            <div className="space-y-3 rounded-xl border border-line bg-obsidian/50 p-4">
              <div className="flex items-center justify-between">
                <p className="text-xs font-semibold text-ink">Match Rules (all selected rules apply)</p>
                <div className="inline-flex rounded-lg border border-line bg-obsidian p-0.5 text-[11px]">
                  <button
                    type="button"
                    onClick={() => setTarget('SERIES')}
                    className={`rounded-md px-2 py-0.5 font-medium ${
                      target === 'SERIES' ? 'bg-accent text-accent-fg' : 'text-ink-muted'
                    }`}
                  >
                    Series
                  </button>
                  <button
                    type="button"
                    onClick={() => setTarget('ISSUES')}
                    className={`rounded-md px-2 py-0.5 font-medium ${
                      target === 'ISSUES' ? 'bg-accent text-accent-fg' : 'text-ink-muted'
                    }`}
                  >
                    Issues
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-3">
                <div>
                  <label className="block text-[11px] font-medium text-ink-muted">Media Type</label>
                  <select
                    value={mediaType}
                    onChange={(e) => setMediaType(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-line bg-obsidian px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
                  >
                    <option value="">Any</option>
                    <option value="COMIC">Comics</option>
                    <option value="STRIP">Comic Strips</option>
                    <option value="MAGAZINE">Magazines</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-ink-muted">Read Status</label>
                  <select
                    value={readStatus}
                    onChange={(e) => setReadStatus(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-line bg-obsidian px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
                  >
                    <option value="">Any</option>
                    <option value="UNREAD">Unread</option>
                    <option value="IN_PROGRESS">In Progress</option>
                    <option value="COMPLETED">Completed</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-ink-muted">Publisher</label>
                  <input
                    type="text"
                    value={publisher}
                    onChange={(e) => setPublisher(e.target.value)}
                    placeholder="e.g. Mirage"
                    className="mt-1 w-full rounded-lg border border-line bg-obsidian px-2.5 py-1.5 text-xs text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-ink-muted">Min Star Rating</label>
                  <select
                    value={minRating}
                    onChange={(e) => setMinRating(e.target.value)}
                    className="mt-1 w-full rounded-lg border border-line bg-obsidian px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
                  >
                    <option value="">Any</option>
                    <option value="5">5 stars</option>
                    <option value="4">4+ stars</option>
                    <option value="3">3+ stars</option>
                    <option value="2">2+ stars</option>
                    <option value="1">1+ star</option>
                  </select>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-ink-muted">Year From</label>
                  <input
                    type="number"
                    min={1800}
                    max={2150}
                    value={yearMin}
                    onChange={(e) => setYearMin(e.target.value)}
                    placeholder="1980"
                    className="mt-1 w-full rounded-lg border border-line bg-obsidian px-2.5 py-1.5 text-xs text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-ink-muted">Year To</label>
                  <input
                    type="number"
                    min={1800}
                    max={2150}
                    value={yearMax}
                    onChange={(e) => setYearMax(e.target.value)}
                    placeholder="1989"
                    className="mt-1 w-full rounded-lg border border-line bg-obsidian px-2.5 py-1.5 text-xs text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-medium text-ink-muted">
                  Creator, Character, Team, or Story Arc
                </label>
                <input
                  type="text"
                  value={query}
                  onChange={(e) => setQuery(e.target.value)}
                  placeholder="e.g. Shredder, Kevin Eastman, X-Men"
                  className="mt-1 w-full rounded-lg border border-line bg-obsidian px-2.5 py-1.5 text-xs text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none"
                />
              </div>

              <div className="flex flex-wrap items-center gap-4 pt-1">
                <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-ink">
                  <input
                    type="checkbox"
                    checked={favoriteOnly}
                    onChange={(e) => setFavoriteOnly(e.target.checked)}
                    className="h-3.5 w-3.5 rounded accent-[var(--sv-accent)]"
                  />
                  Favorites only
                </label>
                {target === 'SERIES' && (
                  <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-ink">
                    <input
                      type="checkbox"
                      checked={wantToReadOnly}
                      onChange={(e) => setWantToReadOnly(e.target.checked)}
                      className="h-3.5 w-3.5 rounded accent-[var(--sv-accent)]"
                    />
                    Want to Read only
                  </label>
                )}
              </div>
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-line bg-card px-4 py-2 text-sm font-medium text-ink-muted hover:bg-card-hover hover:text-ink"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !name.trim()}
              className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-fg hover:bg-accent-hover disabled:opacity-50"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              {editing ? 'Save Changes' : 'Create Shelf'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
