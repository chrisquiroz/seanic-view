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
        <ListOrdered className="h-7 w-7 opacity-60" strokeWidth={1.5} />
        <span className="max-w-[80%] truncate text-xs font-medium text-ink-muted">{name}</span>
      </div>
    );
  }
  if (coverIssueIds.length === 1) {
    return (
      <div className="aspect-[4/3] w-full overflow-hidden">
        <CoverImage issueId={coverIssueIds[0]!} alt={name} />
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
          <div key={`empty-${idx}`} className="bg-card-hover" />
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
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Reading Lists</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Build crossover orders or import ComicRack <code className="rounded bg-card px-1.5 py-0.5 text-xs ring-1 ring-line">.cbl</code> files.
            Your reading progress is always private.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setImportOpen(true)}
            className="inline-flex items-center gap-2 rounded-xl border border-line bg-card px-3.5 py-2 text-sm font-semibold text-ink transition-colors hover:bg-card-hover"
          >
            <Upload className="h-4 w-4 text-accent-hover" />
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
            className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-accent-fg transition-colors hover:bg-accent-hover"
          >
            <Plus className="h-4 w-4" />
            New List
          </button>
        </div>
      </div>

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error}
        </div>
      )}

      {loading ? (
        <div className="flex h-48 items-center justify-center gap-2 text-sm text-ink-muted">
          <Loader2 className="h-5 w-5 animate-spin text-accent" />
          Loading reading lists…
        </div>
      ) : lists.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-line bg-card/50 px-6 py-16 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent-hover ring-1 ring-accent/25">
            <ListOrdered className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-ink">No reading lists yet</h2>
          <p className="mt-1 max-w-md text-sm text-ink-muted">
            Import a <code className="text-xs text-ink">.cbl</code> crossover order like <em>Civil War</em> or create a custom list to step seamlessly across multiple series in the reader.
          </p>
          <div className="mt-5 flex flex-wrap items-center justify-center gap-2.5">
            <button
              type="button"
              onClick={() => setImportOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-accent-fg hover:bg-accent-hover"
            >
              <Upload className="h-4 w-4" />
              Import .cbl
            </button>
            <button
              type="button"
              onClick={() => setCreateOpen(true)}
              className="inline-flex items-center gap-2 rounded-xl border border-line bg-card px-4 py-2 text-sm font-semibold text-ink hover:bg-card-hover"
            >
              <Plus className="h-4 w-4" />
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
              className="group flex flex-col overflow-hidden rounded-2xl border border-line bg-card transition-all hover:-translate-y-0.5 hover:border-accent/50"
            >
              <div className="relative">
                <ListMosaicCover coverIssueIds={list.coverIssueIds} name={list.name} />
                <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5">
                  {list.isSharedWithAll ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-obsidian/85 px-2 py-0.5 text-[10px] font-semibold text-accent-hover ring-1 ring-accent/40 backdrop-blur-sm">
                      <Globe className="h-2.5 w-2.5" />
                      Shared
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-obsidian/85 px-2 py-0.5 text-[10px] font-medium text-ink-muted ring-1 ring-line backdrop-blur-sm">
                      <Lock className="h-2.5 w-2.5" />
                      Private
                    </span>
                  )}
                </div>
              </div>

              <div className="flex flex-1 flex-col p-4">
                <h2 className="truncate text-sm font-semibold text-ink group-hover:text-accent-hover">
                  {list.name}
                </h2>
                {list.description ? (
                  <p className="mt-1 line-clamp-2 text-xs text-ink-muted">{list.description}</p>
                ) : !list.isOwner && list.ownerDisplayName ? (
                  <p className="mt-1 text-xs text-ink-subtle">By {list.ownerDisplayName}</p>
                ) : null}

                <div className="mt-3 flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="rounded-md bg-obsidian px-2 py-0.5 font-medium text-ink-muted ring-1 ring-line">
                    {list.matchedCount} matched
                  </span>
                  {list.missingCount > 0 && (
                    <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/10 px-2 py-0.5 font-medium text-amber-300 ring-1 ring-amber-500/30">
                      <AlertTriangle className="h-2.5 w-2.5" />
                      {list.missingCount} missing
                    </span>
                  )}
                </div>

                <div className="mt-auto pt-3.5">
                  <div className="mb-1 flex items-center justify-between text-[11px] text-ink-subtle">
                    <span className="tabular-nums">
                      {list.readCount} / {list.matchedCount} read
                    </span>
                    <span className="font-semibold tabular-nums text-ink-muted">
                      {list.progressPercent}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-obsidian ring-1 ring-line/60">
                    <div
                      className={`h-full rounded-full transition-all ${
                        list.progressPercent === 100 && list.matchedCount > 0
                          ? 'bg-emerald-400'
                          : 'bg-accent'
                      }`}
                      style={{ width: `${list.progressPercent}%` }}
                    />
                  </div>
                </div>
              </div>
            </Link>
          ))}
        </div>
      )}

      {/* New Reading List Modal */}
      {createOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="new-list-title"
          onClick={() => setCreateOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-line bg-card p-5 shadow-2xl sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 id="new-list-title" className="text-lg font-semibold text-ink">
                New Reading List
              </h2>
              <button
                type="button"
                onClick={() => setCreateOpen(false)}
                aria-label="Close modal"
                className="rounded-lg p-1.5 text-ink-muted hover:bg-card-hover hover:text-ink"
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
                  className="w-full rounded-xl border border-line bg-obsidian px-3 py-2 text-sm text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none"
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
                  className="w-full resize-none rounded-xl border border-line bg-obsidian px-3 py-2 text-sm text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none"
                />
              </div>

              {isAdmin && (
                <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-line bg-obsidian/60 px-3.5 py-2.5">
                  <div className="flex items-start gap-2.5">
                    <Globe className="mt-0.5 h-4 w-4 shrink-0 text-accent-hover" />
                    <div>
                      <p className="text-xs font-semibold text-ink">Share with all users</p>
                      <p className="text-[11px] text-ink-subtle">
                        Read-only for other members; everyone&rsquo;s progress stays private.
                      </p>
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

              {createError && (
                <p className="text-xs text-red-300">{createError}</p>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setCreateOpen(false)}
                  className="rounded-xl border border-line bg-obsidian px-4 py-2 text-xs font-semibold text-ink-muted hover:bg-card-hover hover:text-ink"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={creating || !newName.trim()}
                  className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-fg hover:bg-accent-hover disabled:opacity-40"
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
