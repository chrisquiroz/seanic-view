import { Check, Loader2, Plus, X } from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { ShelfMembership } from '@seanic-view/shared';
import { api, ApiError } from '../lib/api';

interface AddToShelfModalProps {
  open: boolean;
  title: string;
  seriesId?: string;
  issueId?: string;
  onClose: () => void;
}

export function AddToShelfModal({ open, title, seriesId, issueId, onClose }: AddToShelfModalProps) {
  const [memberships, setMemberships] = useState<ShelfMembership[]>([]);
  const [loading, setLoading] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [creating, setCreating] = useState(false);

  const load = useCallback(async () => {
    if (!seriesId && !issueId) return;
    setLoading(true);
    setError(null);
    try {
      const res = await api.shelves.memberships({ seriesId, issueId });
      setMemberships(res.memberships);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load shelves');
    } finally {
      setLoading(false);
    }
  }, [seriesId, issueId]);

  useEffect(() => {
    if (!open) return;
    setNewName('');
    void load();
  }, [open, load]);

  if (!open) return null;

  const handleToggle = async (m: ShelfMembership) => {
    if (busyId) return;
    setBusyId(m.shelfId);
    setError(null);
    try {
      if (m.contains && m.itemId) {
        await api.shelves.removeItem(m.shelfId, m.itemId);
        setMemberships((prev) =>
          prev.map((row) => (row.shelfId === m.shelfId ? { ...row, contains: false, itemId: null } : row))
        );
      } else {
        const res = await api.shelves.addItem(m.shelfId, { seriesId, issueId });
        setMemberships((prev) =>
          prev.map((row) =>
            row.shelfId === m.shelfId ? { ...row, contains: true, itemId: res.itemId } : row
          )
        );
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update shelf');
    } finally {
      setBusyId(null);
    }
  };

  const handleQuickCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = newName.trim();
    if (!trimmed || creating) return;
    setCreating(true);
    setError(null);
    try {
      const { shelf } = await api.shelves.create({ name: trimmed, type: 'MANUAL' });
      const added = await api.shelves.addItem(shelf.id, { seriesId, issueId });
      setMemberships((prev) =>
        [...prev, { shelfId: shelf.id, name: shelf.name, contains: true, itemId: added.itemId }].sort(
          (a, b) => a.name.localeCompare(b.name)
        )
      );
      setNewName('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to create shelf');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-label="Add to shelf"
      onClick={onClose}
    >
      <div
        className="sv-panel sv-panel-enter w-full max-w-sm overflow-hidden rounded-lg border border-line bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-2 border-b border-line px-4 py-3.5">
          <div className="min-w-0">
            <h2 className="font-display text-sm font-semibold text-ink">Add to Shelf</h2>
            <p className="mt-0.5 truncate text-xs text-ink-muted" title={title}>
              {title}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-md p-1 text-ink-muted hover:bg-card-hover hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="max-h-72 overflow-y-auto p-3">
          {error && (
            <div className="mb-2 rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              {error}
            </div>
          )}

          {loading ? (
            <div className="flex items-center justify-center gap-2 py-8 text-xs text-ink-muted">
              <Loader2 className="h-4 w-4 animate-spin text-accent" />
              Loading shelves…
            </div>
          ) : memberships.length === 0 ? (
            <p className="py-6 text-center text-xs text-ink-muted">
              No manual shelves yet. Create one below.
            </p>
          ) : (
            <ul className="space-y-1">
              {memberships.map((m) => (
                <li key={m.shelfId}>
                  <button
                    type="button"
                    disabled={busyId === m.shelfId}
                    onClick={() => void handleToggle(m)}
                    className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition-colors ${
                      m.contains
                        ? 'bg-accent-soft text-accent-hover ring-1 ring-inset ring-accent/30'
                        : 'text-ink hover:bg-card-hover'
                    }`}
                  >
                    <span className="truncate font-medium">{m.name}</span>
                    {busyId === m.shelfId ? (
                      <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
                    ) : m.contains ? (
                      <Check className="h-4 w-4 shrink-0 text-accent-hover" />
                    ) : (
                      <span className="h-4 w-4 shrink-0 rounded border border-line-strong" />
                    )}
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>

        <form onSubmit={(e) => void handleQuickCreate(e)} className="flex gap-2 border-t border-line bg-obsidian/50 p-3">
          <input
            type="text"
            value={newName}
            onChange={(e) => setNewName(e.target.value)}
            placeholder="New shelf name…"
            maxLength={100}
            className="min-w-0 flex-1 rounded-lg border border-line bg-obsidian px-3 py-1.5 text-xs text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
          />
          <button
            type="submit"
            disabled={!newName.trim() || creating}
            className="inline-flex shrink-0 items-center gap-1 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-fg hover:bg-accent-hover disabled:opacity-50"
          >
            {creating ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Plus className="h-3.5 w-3.5" />}
            Create
          </button>
        </form>
      </div>
    </div>
  );
}
