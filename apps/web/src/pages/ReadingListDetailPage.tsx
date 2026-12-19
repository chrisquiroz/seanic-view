import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowUp,
  BookOpen,
  CheckCircle2,
  Download,
  FileQuestion,
  Globe,
  GripVertical,
  Link2,
  Loader2,
  Lock,
  Pencil,
  Play,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import type { ReadingListItem, ReadingListSummary } from '@seanic-view/shared';
import { CoverImage } from '../components/CoverImage';
import { DownloadIssueButton } from '../components/DownloadIssueButton';
import { IssuePickerModal } from '../components/IssuePickerModal';
import { useAuth } from '../context/AuthContext';
import { api, ApiError, formatIssueNumber } from '../lib/api';
import { useOffline } from '../offline';

type FilterMode = 'all' | 'matched' | 'missing';

export function ReadingListDetailPage() {
  const { id } = useParams<{ id: string }>();
  const { user } = useAuth();
  const { isOnline, downloadedMap, downloadIssues } = useOffline();
  const isAdmin = user?.role === 'ADMIN';
  const navigate = useNavigate();

  const [list, setList] = useState<ReadingListSummary | null>(null);
  const [items, setItems] = useState<ReadingListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [filter, setFilter] = useState<FilterMode>('all');
  const [rematching, setRematching] = useState(false);
  const [reordering, setReordering] = useState(false);
  const [draggedItemId, setDraggedItemId] = useState<string | null>(null);
  const [dragOverItemId, setDragOverItemId] = useState<string | null>(null);

  // Picker modal state (either adding a new issue or linking/swapping an existing row)
  const [addPickerOpen, setAddPickerOpen] = useState(false);
  const [linkTarget, setLinkTarget] = useState<ReadingListItem | null>(null);

  // Edit modal state
  const [editOpen, setEditOpen] = useState(false);
  const [editName, setEditName] = useState('');
  const [editDesc, setEditDesc] = useState('');
  const [editShared, setEditShared] = useState(false);
  const [savingEdit, setSavingEdit] = useState(false);
  const [deleting, setDeleting] = useState(false);

  const load = useCallback(
    async (silent = false) => {
      if (!id) return;
      if (!silent) setLoading(true);
      setError(null);
      try {
        const res = await api.readingLists.get(id);
        setList(res.list);
        setItems(res.items);
      } catch (err) {
        setError(err instanceof ApiError ? err.message : 'Unable to load reading list');
      } finally {
        if (!silent) setLoading(false);
      }
    },
    [id]
  );

  useEffect(() => {
    void load(false);
  }, [load]);

  const showNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => {
      setNotice((prev) => (prev === msg ? null : prev));
    }, 3500);
  };

  const commitReorder = async (nextItems: ReadingListItem[]) => {
    if (!id || !list?.isOwner) return;
    const previous = items;
    setItems(nextItems.map((it, idx) => ({ ...it, sortOrder: idx })));
    setReordering(true);
    try {
      await api.readingLists.reorder(
        id,
        nextItems.map((it) => it.id)
      );
      await load(true);
    } catch (err) {
      setItems(previous);
      setError(err instanceof ApiError ? err.message : 'Failed to save new order');
    } finally {
      setReordering(false);
    }
  };

  const handleMove = (index: number, delta: -1 | 1) => {
    const target = index + delta;
    if (target < 0 || target >= items.length) return;
    const next = [...items];
    const [moved] = next.splice(index, 1);
    if (!moved) return;
    next.splice(target, 0, moved);
    void commitReorder(next);
  };

  const handleDropOn = (targetItemId: string) => {
    if (!draggedItemId || draggedItemId === targetItemId) {
      setDraggedItemId(null);
      setDragOverItemId(null);
      return;
    }
    const fromIdx = items.findIndex((i) => i.id === draggedItemId);
    const toIdx = items.findIndex((i) => i.id === targetItemId);
    setDraggedItemId(null);
    setDragOverItemId(null);
    if (fromIdx < 0 || toIdx < 0) return;
    const next = [...items];
    const [moved] = next.splice(fromIdx, 1);
    if (!moved) return;
    next.splice(toIdx, 0, moved);
    void commitReorder(next);
  };

  const handleRematch = async () => {
    if (!id) return;
    setRematching(true);
    setError(null);
    try {
      const res = await api.readingLists.rematch(id);
      await load(true);
      if (res.rematchedCount > 0) {
        showNotice(
          `Matched ${res.rematchedCount} ${res.rematchedCount === 1 ? 'issue' : 'issues'}` +
            (res.stillMissingCount > 0 ? ` (${res.stillMissingCount} still missing)` : ' — all matched!')
        );
      } else {
        showNotice(`No new matches found (${res.stillMissingCount} still missing).`);
      }
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Rematch failed');
    } finally {
      setRematching(false);
    }
  };

  const handleRemoveItem = async (item: ReadingListItem) => {
    if (!id) return;
    try {
      await api.readingLists.removeItem(id, item.id);
      await load(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to remove item');
    }
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!id || !editName.trim()) return;
    setSavingEdit(true);
    setError(null);
    try {
      await api.readingLists.update(id, {
        name: editName.trim(),
        description: editDesc.trim() || null,
        isSharedWithAll: isAdmin ? editShared : undefined,
      });
      setEditOpen(false);
      await load(true);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to update reading list');
    } finally {
      setSavingEdit(false);
    }
  };

  const handleDeleteList = async () => {
    if (!id || !list) return;
    if (!window.confirm(`Delete reading list "${list.name}"? Your comic files will not be touched.`)) {
      return;
    }
    setDeleting(true);
    try {
      await api.readingLists.delete(id);
      navigate('/reading-lists', { replace: true });
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to delete reading list');
      setDeleting(false);
    }
  };

  if (loading) {
    return (
      <div className="flex h-64 items-center justify-center gap-2 text-sm text-ink-muted">
        <Loader2 className="h-5 w-5 animate-spin text-accent" />
        Loading reading list…
      </div>
    );
  }

  if (!list) {
    return (
      <div className="space-y-4">
        <Link
          to="/reading-lists"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-muted hover:text-ink"
        >
          <ArrowLeft className="h-4 w-4" />
          Back to Reading Lists
        </Link>
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {error ?? 'Reading list not found'}
        </div>
      </div>
    );
  }

  const canReorder = list.isOwner && filter === 'all' && !reordering;
  const visibleRows = items
    .map((item, overallIdx) => ({ item, overallIdx }))
    .filter(({ item }) => {
      if (filter === 'matched') return item.matchStatus === 'MATCHED';
      if (filter === 'missing') return item.matchStatus === 'MISSING';
      return true;
    });

  const resumeLabel =
    list.readCount === 0
      ? 'Start Crossover'
      : list.readCount >= list.matchedCount
        ? 'Read Again'
        : 'Continue Crossover';

  const linkInitialQuery = linkTarget
    ? [linkTarget.cblSeries ?? linkTarget.series?.title ?? '', linkTarget.cblNumber ?? '']
        .filter(Boolean)
        .join(' ')
        .trim()
    : '';

  return (
    <div className="space-y-6">
      <Link
        to="/reading-lists"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-muted transition-colors hover:text-ink"
      >
        <ArrowLeft className="h-4 w-4" />
        Reading Lists
      </Link>

      {/* Header Card */}
      <section className="rounded-2xl border border-line bg-card p-5 sm:p-6">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-start lg:justify-between">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center gap-2">
              <h1 className="text-2xl font-semibold tracking-tight text-ink">{list.name}</h1>
              {list.isSharedWithAll ? (
                <span className="inline-flex items-center gap-1 rounded-full bg-accent-soft px-2.5 py-0.5 text-[11px] font-semibold text-accent-hover ring-1 ring-accent/30">
                  <Globe className="h-3 w-3" />
                  Shared
                </span>
              ) : (
                <span className="inline-flex items-center gap-1 rounded-full bg-obsidian px-2.5 py-0.5 text-[11px] font-medium text-ink-muted ring-1 ring-line">
                  <Lock className="h-3 w-3" />
                  Private
                </span>
              )}
            </div>

            {!list.isOwner && (
              <p className="text-xs text-ink-subtle">
                Shared by {list.ownerDisplayName ?? 'Admin'} · Read-only order — your reading progress is private.
              </p>
            )}

            {list.description && (
              <p className="max-w-3xl text-sm text-ink-muted">{list.description}</p>
            )}

            <div className="flex flex-wrap items-center gap-2 pt-1 text-xs text-ink-muted">
              <span className="rounded-md bg-obsidian px-2 py-0.5 font-medium ring-1 ring-line">
                {list.totalCount} total
              </span>
              <span className="rounded-md bg-obsidian px-2 py-0.5 font-medium text-emerald-300 ring-1 ring-line">
                {list.matchedCount} matched
              </span>
              {list.missingCount > 0 && (
                <span className="inline-flex items-center gap-1 rounded-md bg-amber-500/10 px-2 py-0.5 font-medium text-amber-300 ring-1 ring-amber-500/30">
                  <AlertTriangle className="h-3 w-3" />
                  {list.missingCount} missing
                </span>
              )}
              {list.sourceFileName && (
                <span className="truncate font-mono text-[11px] text-ink-subtle">
                  {list.sourceFileName}
                </span>
              )}
            </div>

            {/* Progress Bar */}
            <div className="max-w-md pt-2">
              <div className="mb-1 flex items-center justify-between text-xs text-ink-subtle">
                <span className="tabular-nums">
                  {list.readCount} of {list.matchedCount} matched issues read
                </span>
                <span className="font-semibold tabular-nums text-ink">{list.progressPercent}%</span>
              </div>
              <div className="h-2 w-full overflow-hidden rounded-full bg-obsidian ring-1 ring-line/60">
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

          {/* Actions */}
          <div className="flex flex-wrap items-center gap-2">
            {list.resumeIssueId && (
              <Link
                to={`/read/${encodeURIComponent(list.resumeIssueId)}?listId=${encodeURIComponent(list.id)}`}
                className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-accent-fg transition-colors hover:bg-accent-hover"
              >
                <Play className="h-4 w-4 fill-current" />
                {resumeLabel}
              </Link>
            )}

            {isOnline && list.matchedCount > 0 && (() => {
              const matchedIds = items
                .filter((it) => it.matchStatus === 'MATCHED' && it.issue)
                .map((it) => it.issue!.id);
              const next5Unread = items
                .filter(
                  (it) =>
                    it.matchStatus === 'MATCHED' &&
                    it.issue &&
                    !it.issue.progress?.isCompleted &&
                    !downloadedMap.has(it.issue.id)
                )
                .slice(0, 5)
                .map((it) => it.issue!.id);
              const allUndownloaded = matchedIds.filter((iid) => !downloadedMap.has(iid));
              return (
                <>
                  {next5Unread.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        downloadIssues(next5Unread, { listId: list.id });
                        showNotice(
                          `Queued ${next5Unread.length} unread ${next5Unread.length === 1 ? 'issue' : 'issues'} for offline download.`
                        );
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-obsidian px-3 py-2 text-xs font-semibold text-ink hover:bg-card-hover"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download Next {next5Unread.length} Unread
                    </button>
                  )}
                  {allUndownloaded.length > next5Unread.length && (
                    <button
                      type="button"
                      onClick={() => {
                        if (
                          allUndownloaded.length > 20 &&
                          !window.confirm(
                            `Download all ${allUndownloaded.length} remaining matched issues in "${list.name}"? This may use significant storage on your device.`
                          )
                        ) {
                          return;
                        }
                        downloadIssues(allUndownloaded, { listId: list.id });
                        showNotice(
                          `Queued ${allUndownloaded.length} matched issues for offline download.`
                        );
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-obsidian px-3 py-2 text-xs font-medium text-ink-muted hover:bg-card-hover hover:text-ink"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Download Arc ({allUndownloaded.length})
                    </button>
                  )}
                </>
              );
            })()}

            {list.isOwner && (
              <>
                <button
                  type="button"
                  onClick={() => setAddPickerOpen(true)}
                  className="inline-flex items-center gap-1.5 rounded-xl border border-line bg-obsidian px-3 py-2 text-xs font-semibold text-ink hover:bg-card-hover"
                >
                  <Plus className="h-3.5 w-3.5" />
                  Add Issue
                </button>
                {list.missingCount > 0 && (
                  <button
                    type="button"
                    disabled={rematching}
                    onClick={() => void handleRematch()}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2 text-xs font-semibold text-amber-200 hover:bg-amber-500/15 disabled:opacity-50"
                  >
                    <RefreshCw className={`h-3.5 w-3.5 ${rematching ? 'animate-spin' : ''}`} />
                    Re-match Missing
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    setEditName(list.name);
                    setEditDesc(list.description ?? '');
                    setEditShared(list.isSharedWithAll);
                    setEditOpen(true);
                  }}
                  title="Edit list details"
                  className="rounded-xl border border-line bg-obsidian p-2 text-ink-muted hover:bg-card-hover hover:text-ink"
                >
                  <Pencil className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  disabled={deleting}
                  onClick={() => void handleDeleteList()}
                  title="Delete list"
                  className="rounded-xl border border-line bg-obsidian p-2 text-ink-muted hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-300 disabled:opacity-40"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </>
            )}
          </div>
        </div>
      </section>

      {notice && (
        <div className="rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs font-medium text-emerald-200">
          {notice}
        </div>
      )}

      {error && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-2.5 text-xs text-red-300">
          {error}
        </div>
      )}

      {/* Filter Bar */}
      {items.length > 0 && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center rounded-xl border border-line bg-card p-1">
            {(
              [
                ['all', `All (${list.totalCount})`],
                ['matched', `Matched (${list.matchedCount})`],
                ['missing', `Missing (${list.missingCount})`],
              ] as Array<[FilterMode, string]>
            ).map(([mode, label]) => (
              <button
                key={mode}
                type="button"
                onClick={() => setFilter(mode)}
                className={`rounded-lg px-3 py-1 text-xs font-medium transition-colors ${
                  filter === mode ? 'bg-accent text-accent-fg' : 'text-ink-muted hover:text-ink'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {list.isOwner && filter !== 'all' && (
            <p className="text-[11px] text-ink-subtle">Switch to &ldquo;All&rdquo; to reorder issues.</p>
          )}
        </div>
      )}

      {/* Timeline */}
      {items.length === 0 ? (
        <div className="rounded-2xl border border-dashed border-line bg-card/50 px-6 py-12 text-center">
          <p className="text-sm font-medium text-ink">This reading list is empty</p>
          <p className="mt-1 text-xs text-ink-muted">
            {list.isOwner
              ? 'Click "Add Issue" above to start building your reading order.'
              : 'No issues have been added to this list yet.'}
          </p>
        </div>
      ) : visibleRows.length === 0 ? (
        <div className="rounded-2xl border border-line bg-card/50 px-6 py-10 text-center text-xs text-ink-muted">
          No {filter} issues in this reading list.
        </div>
      ) : (
        <ol className="space-y-2">
          {visibleRows.map(({ item, overallIdx }) => {
            const isMatched = item.matchStatus === 'MATCHED' && item.issue && item.series;
            const isDragging = draggedItemId === item.id;
            const isDragOver = dragOverItemId === item.id && draggedItemId !== item.id;

            return (
              <li
                key={item.id}
                draggable={canReorder}
                onDragStart={() => {
                  if (!canReorder) return;
                  setDraggedItemId(item.id);
                }}
                onDragOver={(e) => {
                  if (!canReorder || !draggedItemId) return;
                  e.preventDefault();
                  setDragOverItemId(item.id);
                }}
                onDragLeave={() => {
                  if (dragOverItemId === item.id) setDragOverItemId(null);
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  if (!canReorder) return;
                  handleDropOn(item.id);
                }}
                onDragEnd={() => {
                  setDraggedItemId(null);
                  setDragOverItemId(null);
                }}
                className={`flex items-center gap-3 rounded-xl border p-2.5 transition-all sm:p-3 ${
                  isMatched
                    ? 'border-line bg-card hover:border-line-strong'
                    : 'border-dashed border-amber-500/35 bg-amber-500/[0.04]'
                } ${isDragging ? 'opacity-45' : ''} ${isDragOver ? 'ring-2 ring-accent' : ''}`}
              >
                {/* Drag handle + order number */}
                <div className="flex shrink-0 items-center gap-1.5">
                  {list.isOwner && (
                    <span
                      title={canReorder ? 'Drag to reorder' : 'Show All to reorder'}
                      className={`hidden sm:inline-flex ${
                        canReorder ? 'cursor-grab text-ink-subtle hover:text-ink active:cursor-grabbing' : 'text-line-strong'
                      }`}
                    >
                      <GripVertical className="h-4 w-4" />
                    </span>
                  )}
                  <span className="w-7 text-center font-mono text-xs font-semibold tabular-nums text-ink-subtle">
                    {overallIdx + 1}
                  </span>
                </div>

                {isMatched && item.issue && item.series ? (
                  <>
                    <Link
                      to={`/read/${encodeURIComponent(item.issue.id)}?listId=${encodeURIComponent(list.id)}`}
                      className="h-16 w-11 shrink-0 overflow-hidden rounded bg-obsidian ring-1 ring-line transition-transform hover:scale-[1.03]"
                    >
                      <CoverImage issueId={item.issue.id} alt={item.issue.title} />
                    </Link>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-baseline gap-x-1.5">
                        <Link
                          to={`/series/${encodeURIComponent(item.series.id)}`}
                          className="truncate text-sm font-semibold text-ink hover:text-accent-hover"
                        >
                          {item.series.title}
                        </Link>
                        {formatIssueNumber(item.issue.issueNumberText) && (
                          <span className="text-sm font-semibold text-accent-hover">
                            {formatIssueNumber(item.issue.issueNumberText)}
                          </span>
                        )}
                      </div>
                      <p className="truncate text-xs text-ink-muted">
                        {item.issue.title !== item.series.title ? item.issue.title : item.issue.fileName}
                      </p>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px]">
                        {item.issue.progress?.isCompleted ? (
                          <span className="inline-flex items-center gap-1 rounded-md bg-emerald-500/15 px-1.5 py-0.5 font-medium text-emerald-300">
                            <CheckCircle2 className="h-2.5 w-2.5" />
                            Read
                          </span>
                        ) : item.issue.progress ? (
                          <span className="rounded-md bg-accent-soft px-1.5 py-0.5 font-medium text-accent-hover tabular-nums">
                            Page {item.issue.progress.currentPage + 1} / {item.issue.pageCount}
                          </span>
                        ) : (
                          <span className="rounded-md bg-obsidian px-1.5 py-0.5 text-ink-subtle ring-1 ring-line">
                            Unread
                          </span>
                        )}
                        {item.issue.year && <span className="text-ink-subtle">{item.issue.year}</span>}
                        <span className="text-ink-subtle">{item.issue.pageCount} pp</span>
                      </div>
                    </div>

                    <div className="flex shrink-0 items-center gap-1">
                      <DownloadIssueButton issueId={item.issue.id} listId={list.id} />
                      <Link
                        to={`/read/${encodeURIComponent(item.issue.id)}?listId=${encodeURIComponent(list.id)}`}
                        className="inline-flex items-center gap-1 rounded-lg bg-accent px-2.5 py-1.5 text-xs font-semibold text-accent-fg hover:bg-accent-hover"
                      >
                        <BookOpen className="h-3.5 w-3.5" />
                        <span className="hidden sm:inline">Read</span>
                      </Link>
                      {list.isOwner && (
                        <>
                          <button
                            type="button"
                            onClick={() => setLinkTarget(item)}
                            title="Swap linked local issue"
                            className="rounded-lg p-1.5 text-ink-muted hover:bg-card-hover hover:text-ink"
                          >
                            <Link2 className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={!canReorder || overallIdx === 0}
                            onClick={() => handleMove(overallIdx, -1)}
                            title="Move up"
                            aria-label="Move up"
                            className="rounded-lg p-1.5 text-ink-muted hover:bg-card-hover hover:text-ink disabled:opacity-25"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={!canReorder || overallIdx === items.length - 1}
                            onClick={() => handleMove(overallIdx, 1)}
                            title="Move down"
                            aria-label="Move down"
                            className="rounded-lg p-1.5 text-ink-muted hover:bg-card-hover hover:text-ink disabled:opacity-25"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => void handleRemoveItem(item)}
                            title="Remove from list"
                            aria-label="Remove from list"
                            className="rounded-lg p-1.5 text-ink-muted hover:bg-red-500/10 hover:text-red-300"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex h-16 w-11 shrink-0 items-center justify-center rounded border border-dashed border-amber-500/40 bg-amber-500/10 text-amber-300">
                      <FileQuestion className="h-5 w-5" />
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span className="truncate text-sm font-semibold text-ink">
                          {item.cblSeries ?? 'Unknown Series'}
                        </span>
                        {item.cblNumber && (
                          <span className="text-sm font-semibold text-amber-300">
                            {formatIssueNumber(item.cblNumber)}
                          </span>
                        )}
                        <span className="rounded-md bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-semibold text-amber-300 uppercase">
                          Missing
                        </span>
                      </div>
                      <div className="mt-1 flex flex-wrap items-center gap-2 text-[11px] text-ink-subtle">
                        {item.cblVolume !== null && <span>Vol. {item.cblVolume}</span>}
                        {item.cblYear !== null && <span>{item.cblYear}</span>}
                        {item.cblExternalSource && item.cblExternalIssueId && (
                          <span className="font-mono text-[10px]">
                            {item.cblExternalSource}:{item.cblExternalIssueId}
                          </span>
                        )}
                      </div>
                    </div>

                    {list.isOwner && (
                      <div className="flex shrink-0 items-center gap-1">
                        <button
                          type="button"
                          onClick={() => setLinkTarget(item)}
                          className="inline-flex items-center gap-1 rounded-lg border border-amber-500/40 bg-amber-500/10 px-2.5 py-1.5 text-xs font-semibold text-amber-200 hover:bg-amber-500/20"
                        >
                          <Link2 className="h-3.5 w-3.5" />
                          <span>Link Local Issue</span>
                        </button>
                        <button
                          type="button"
                          disabled={!canReorder || overallIdx === 0}
                          onClick={() => handleMove(overallIdx, -1)}
                          title="Move up"
                          aria-label="Move up"
                          className="rounded-lg p-1.5 text-ink-muted hover:bg-card-hover hover:text-ink disabled:opacity-25"
                        >
                          <ArrowUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={!canReorder || overallIdx === items.length - 1}
                          onClick={() => handleMove(overallIdx, 1)}
                          title="Move down"
                          aria-label="Move down"
                          className="rounded-lg p-1.5 text-ink-muted hover:bg-card-hover hover:text-ink disabled:opacity-25"
                        >
                          <ArrowDown className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleRemoveItem(item)}
                          title="Remove from list"
                          aria-label="Remove from list"
                          className="rounded-lg p-1.5 text-ink-muted hover:bg-red-500/10 hover:text-red-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    )}
                  </>
                )}
              </li>
            );
          })}
        </ol>
      )}

      {/* Add Issue Picker */}
      <IssuePickerModal
        open={addPickerOpen}
        title="Add Issue to Reading List"
        subtitle={list.name}
        onClose={() => setAddPickerOpen(false)}
        onSelect={async (issueId) => {
          await api.readingLists.addItem(list.id, issueId);
          setAddPickerOpen(false);
          await load(true);
        }}
      />

      {/* Link / Swap Local Issue Picker */}
      <IssuePickerModal
        open={Boolean(linkTarget)}
        title={linkTarget?.matchStatus === 'MISSING' ? 'Link Local Issue' : 'Swap Linked Issue'}
        subtitle={
          linkTarget
            ? `${linkTarget.cblSeries ?? linkTarget.series?.title ?? ''}${
                linkTarget.cblNumber ? ` #${linkTarget.cblNumber}` : ''
              }`
            : undefined
        }
        initialQuery={linkInitialQuery}
        onClose={() => setLinkTarget(null)}
        onSelect={async (issueId) => {
          if (!linkTarget) return;
          await api.readingLists.linkItem(list.id, linkTarget.id, issueId);
          setLinkTarget(null);
          await load(true);
        }}
      />

      {/* Edit Modal */}
      {editOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          aria-labelledby="edit-list-title"
          onClick={() => setEditOpen(false)}
        >
          <div
            className="w-full max-w-md rounded-2xl border border-line bg-card p-5 shadow-2xl sm:p-6"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between">
              <h2 id="edit-list-title" className="text-lg font-semibold text-ink">
                Edit Reading List
              </h2>
              <button
                type="button"
                onClick={() => setEditOpen(false)}
                aria-label="Close modal"
                className="rounded-lg p-1.5 text-ink-muted hover:bg-card-hover hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSaveEdit(e)} className="mt-4 space-y-4">
              <div>
                <label htmlFor="edit-list-name" className="mb-1 block text-xs font-medium text-ink-muted">
                  Name
                </label>
                <input
                  id="edit-list-name"
                  type="text"
                  required
                  maxLength={140}
                  value={editName}
                  onChange={(e) => setEditName(e.target.value)}
                  className="w-full rounded-xl border border-line bg-obsidian px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
                />
              </div>
              <div>
                <label htmlFor="edit-list-desc" className="mb-1 block text-xs font-medium text-ink-muted">
                  Description
                </label>
                <textarea
                  id="edit-list-desc"
                  rows={2}
                  maxLength={500}
                  value={editDesc}
                  onChange={(e) => setEditDesc(e.target.value)}
                  className="w-full resize-none rounded-xl border border-line bg-obsidian px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none"
                />
              </div>
              {isAdmin && (
                <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-line bg-obsidian/60 px-3.5 py-2.5">
                  <div className="flex items-start gap-2.5">
                    <Globe className="mt-0.5 h-4 w-4 shrink-0 text-accent-hover" />
                    <div>
                      <p className="text-xs font-semibold text-ink">Share with all users</p>
                      <p className="text-[11px] text-ink-subtle">
                        Members see a read-only copy while keeping private progress.
                      </p>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={editShared}
                    onChange={(e) => setEditShared(e.target.checked)}
                    className="h-4 w-4 accent-[var(--sv-accent)]"
                  />
                </label>
              )}
              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => setEditOpen(false)}
                  className="rounded-xl border border-line bg-obsidian px-4 py-2 text-xs font-semibold text-ink-muted hover:bg-card-hover hover:text-ink"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={savingEdit || !editName.trim()}
                  className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-fg hover:bg-accent-hover disabled:opacity-40"
                >
                  {savingEdit && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                  Save Changes
                </button>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
}
