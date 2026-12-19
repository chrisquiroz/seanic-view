import {
  AlertTriangle,
  Globe,
  ListOrdered,
  Loader2,
  Lock,
  Plus,
  Upload,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import type { ReadingListSummary } from '@seanic-view/shared';
import { CoverImage } from '../components/CoverImage';
import { ImportCblModal } from '../components/ImportCblModal';
import { useAuth } from '../context/AuthContext';
import { api, ApiError } from '../lib/api';

function ListMosaicCover({ coverIssueIds, name }: { coverIssueIds: string[]; name: string }) {
  if (coverIssueIds.length === 0) {
    return (
      <div className="flex aspect-[4/3] w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-card-elevated to-obsidian text-ink-subtle">
        <ListOrdered className="h-6 w-6 opacity-50" strokeWidth={1.5} />
        <span className="max-w-[80%] truncate text-xs font-medium text-ink-muted">{name}</span>
      </div>
    );
  }
  if (coverIssueIds.length === 1) {
    return (
      <div className="aspect-[4/3] w-full overflow-hidden">
        <CoverImage
          issueId={coverIssueIds[0]!}
          alt={name}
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
            <CoverImage issueId={id} alt={name} />
          </div>
        ) : (
          <div key={`empty-${idx}`} className="bg-card-elevated" />
        )
      )}
    </div>
  );
}

export function ReadingListsPage() {
  const { user } = useAuth();
  const isAdmin = user?.role === 'ADMIN';
  const navigate = useNavigate();

  const [lists, setLists] = useState<ReadingListSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);

  const [importOpen, setImportOpen] = useState(false);
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newDesc, setNewDesc] = useState('');
  const [newShared, setNewShared] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      const res = await api.readingLists.list();
      setLists(res.lists);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load reading lists');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newName.trim()) {
      setCreateError('Reading list name is required.');
      return;
    }
    setCreating(true);
    setCreateError(null);
    try {
      const { list } = await api.readingLists.create({
        name: newName.trim(),
        description: newDesc.trim() || null,
        isSharedWithAll: isAdmin ? newShared : false,
      });
      setCreateOpen(false);
      navigate(`/reading-lists/${encodeURIComponent(list.id)}`);
    } catch (err) {
      setCreateError(err instanceof ApiError ? err.message : 'Unable to create reading list');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-baseline gap-2.5">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-ink sm:text-[26px]">
            Reading Lists
          </h1>
          {!loading && (
            <span className="text-xs tabular-nums text-ink-subtle">{lists.length}</span>
          )}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-md border border-line bg-card px-3 py-2 text-xs font-medium text-ink transition-colors hover:bg-card-hover"
          >
            <Upload className="h-3.5 w-3.5 text-accent-text" />
            Import .cbl
          </button>
          <button
            type="button"
            onClick={() => {
              setNewName('');
              setNewDesc('');
              setNewShared(false);
              setCreateError(null);
              setCreateOpen(true);
            }}
            className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3.5 py-2 text-xs font-semibold text-accent-fg transition-colors hover:bg-accent-hover"
          >
            <Plus className="h-3.5 w-3.5" />
            New List
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-md border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex h-48 items-center justify-center gap-2 text-xs text-ink-muted">
          <Loader2 className="h-4 w-4 animate-spin text-accent" />
          Loading reading lists…
        </div>
      ) : lists.length === 0 ? (
        <div className="sv-panel flex flex-col items-center justify-center rounded-lg border border-dashed border-line bg-card/50 px-6 py-16 text-center">
          <ListOrdered className="h-8 w-8 text-ink-subtle/60" strokeWidth={1.5} />
          <h2 className="mt-3 font-display text-base font-semibold text-ink">No reading lists yet</h2>
          <p className="mt-1 max-w-sm text-xs text-ink-muted">
            Import a <code className="font-mono text-ink">.cbl</code> crossover order or create a manual list.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3.5 py-2 text-xs font-semibold text-accent-fg hover:bg-accent-hover"
            >
              <Upload className="h-3.5 w-3.5" />
              Import .cbl
            </button>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-1.5 rounded-md border border-line bg-card px-3.5 py-2 text-xs font-medium text-ink hover:bg-card-hover"
            >
              <Plus className="h-3.5 w-3.5" />
              New List
            </button>
          </div>
        </div>
      ) : (
        <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          {lists.map((list) => (
            <Link
              key={list.id}
              to={`/reading-lists/${encodeURIComponent(list.id)}`}
              className="sv-panel group flex flex-col overflow-hidden rounded-lg border border-line bg-card transition-colors hover:border-line-strong"
            >
              <div className="relative">
                <ListMosaicCover coverIssueIds={list.coverIssueIds} name={list.name} />
                <div className="absolute top-2 left-2">
                  {list.isSharedWithAll ? (
                    <span className="sv-on-dark inline-flex items-center gap-1 rounded-sm bg-black/75 px-1.5 py-0.5 text-[10px] font-semibold text-white backdrop-blur-xs">
                      <Globe className="h-2.5 w-2.5" />
                      Shared
                    </span>
                  ) : (
                    <span className="sv-on-dark inline-flex items-center gap-1 rounded-sm bg-black/75 px-1.5 py-0.5 text-[10px] font-medium text-white/85 backdrop-blur-xs">
                      <Lock className="h-2.5 w-2.5" />
                      Private
                    </span>
                  )}
                </div>
                <div className="absolute inset-x-0 bottom-0 h-[2px] bg-black/50">
                  <div
                    className={`h-full transition-all ${
                      list.progressPercent === 100 && list.matchedCount > 0
                        ? 'bg-emerald-500'
                        : 'bg-accent'
                    }`}
                    style={{ width: `${list.progressPercent}%` }}
                  />
                </div>
              </div>

              <div className="flex flex-1 flex-col p-3.5">
                <h2 className="truncate font-display text-sm font-semibold text-ink group-hover:text-accent-text">
                  {list.name}
                </h2>
                {list.description ? (
                  <p className="mt-0.5 line-clamp-2 text-xs text-ink-muted">{list.description}</p>
                ) : !list.isOwner && list.ownerDisplayName ? (
                  <p className="mt-0.5 text-xs text-ink-subtle">By {list.ownerDisplayName}</p>
                ) : null}

                <div className="mt-auto flex items-center justify-between gap-2 pt-3 text-[11px] tabular-nums text-ink-subtle">
                  <span>
                    {list.readCount}/{list.matchedCount} read
                    {list.missingCount > 0 ? (
                      <span className="ml-1.5 inline-flex items-center gap-0.5 text-amber-300">
                        <AlertTriangle className="h-2.5 w-2.5" />
                        {list.missingCount} missing
                      </span>
                    ) : null}
                  </span>
                  <span className="font-semibold text-ink-muted">{list.progressPercent}%</span>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}

      {/* New Reading List Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-xs"
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-list-title"
          onClick={() => setCreateOpen(false)}
        >
          <div
            className="sv-panel w-full max-w-md rounded-lg border border-line bg-card p-5 shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between border-b border-line pb-3">
              <h2 id="new-list-title" className="font-display text-base font-semibold text-ink">
                New Reading List
              </h2>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="Close modal"
                className="rounded-md p-1 text-ink-muted hover:bg-card-hover hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>

            <form onSubmit={(e) => void handleCreate(e)} className="mt-4 space-y-4">
              <div>
                <label htmlFor="new-list-name" className="mb-1 block text-xs font-medium text-ink-muted">
                  Name
                </label>
                <input
                  id="new-list-name"
                  type="text"
                  required
                  maxLength={140}
                  autoFocus
                  value={newName}
                  onChange={(e) => setNewName(e.target.value)}
                  placeholder="e.g. Spider-Verse Marathon"
                  className="w-full rounded-md border border-line bg-obsidian px-3 py-2 text-xs text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none"
                />
              </div>

              <div>
                <label htmlFor="new-list-desc" className="mb-1 block text-xs font-medium text-ink-muted">
                  Description <span className="text-ink-subtle">(optional)</span>
                </label>
                <textarea
                  id="new-list-desc"
                  rows={2}
                  maxLength={500}
                  value={newDesc}
                  onChange={(e) => setNewDesc(e.target.value)}
                  className="w-full resize-none rounded-md border border-line bg-obsidian px-3 py-2 text-xs text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none"
                />
              </div>

              {isAdmin && (
                <label className="flex cursor-pointer items-center justify-between gap-3 rounded-md border border-line bg-obsidian/60 px-3 py-2.5">
                  <div className="flex items-start gap-2">
                    <Globe className="mt-0.5 h-3.5 w-3.5 shrink-0 text-accent-text" />
                    <div>
                      <p className="text-xs font-medium text-ink">Share with all users</p>
                      <p className="text-[11px] text-ink-subtle">Read-only order; progress stays private.</p>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={newShared}
                    onChange={(e) => setNewShared(e.target.checked)}
                    className="h-4 w-4 accent-[var(--sv-accent)]"
                  />
                </label>
              )}

              {createError && <p className="text-xs text-red-300">{createError}</p>}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="rounded-md border border-line bg-obsidian px-3.5 py-2 text-xs font-medium text-ink-muted hover:bg-card-hover hover:text-ink"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating || !newName.trim()}
                  className="inline-flex items-center gap-1.5 rounded-md bg-accent px-4 py-2 text-xs font-semibold text-accent-fg hover:bg-accent-hover disabled:opacity-40"
                >
                  {creating && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Create List
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      <ImportCblModal
        open={importOpen}
        isAdmin={isAdmin}
        onClose={() => setImportOpen(false)}
        onImported={(list) => {
          setImportOpen(false);
          navigate(`/reading-lists/${encodeURIComponent(list.id)}`);
        }}
      />
    </div>
  );
}
