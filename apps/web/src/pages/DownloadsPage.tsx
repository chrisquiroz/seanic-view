import {
  AlertCircle,
  BookOpen,
  CheckCircle2,
  CloudOff,
  Download,
  HardDrive,
  Loader2,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react';
import { useEffect, useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { formatIssueNumber } from '../lib/api';
import { formatBytes, useOffline, type DownloadedIssueRecord } from '../offline';

function OfflineCoverThumb({ blob, alt }: { blob: Blob | null; alt: string }) {
  const [url, setUrl] = useState<string | null>(null);

  useEffect(() => {
    if (!blob) {
      setUrl(null);
      return;
    }
    const objectUrl = URL.createObjectURL(blob);
    setUrl(objectUrl);
    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [blob]);

  if (!url) {
    return (
      <div className="flex h-full w-full items-center justify-center bg-card-elevated text-ink-subtle">
        <BookOpen className="h-4 w-4" />
      </div>
    );
  }

  return <img src={url} alt={alt} className="h-full w-full object-cover" />;
}

export function DownloadsPage() {
  const {
    isOnline,
    downloads,
    activeTasks,
    autoRemoveOnComplete,
    setAutoRemoveOnComplete,
    pendingSyncCount,
    syncing,
    syncAuthRequired,
    syncError,
    storage,
    cancelDownload,
    dismissTaskError,
    removeDownload,
    clearAllDownloads,
    syncPendingProgress,
    refreshDownloads,
  } = useOffline();

  const [removingId, setRemovingId] = useState<string | null>(null);
  const [clearingAll, setClearingAll] = useState(false);

  useEffect(() => {
    void refreshDownloads();
  }, [refreshDownloads]);

  const groupedBySeries = useMemo(() => {
    const groups = new Map<
      string,
      { seriesId: string; seriesTitle: string; totalBytes: number; items: DownloadedIssueRecord[] }
    >();
    for (const item of downloads) {
      const existing = groups.get(item.seriesId) ?? {
        seriesId: item.seriesId,
        seriesTitle: item.seriesTitle,
        totalBytes: 0,
        items: [],
      };
      existing.items.push(item);
      existing.totalBytes += item.sizeBytes;
      groups.set(item.seriesId, existing);
    }
    for (const g of groups.values()) {
      g.items.sort((a, b) => {
        const na = a.issue.issueNumberSort ?? Number.MAX_SAFE_INTEGER;
        const nb = b.issue.issueNumberSort ?? Number.MAX_SAFE_INTEGER;
        if (na !== nb) return na - nb;
        return a.issue.title.localeCompare(b.issue.title);
      });
    }
    return Array.from(groups.values()).sort((a, b) => a.seriesTitle.localeCompare(b.seriesTitle));
  }, [downloads]);

  const taskList = Object.values(activeTasks);
  const quotaPct =
    storage.quotaBytes && storage.quotaBytes > 0
      ? Math.min(100, Math.max(storage.usedByAppBytes > 0 ? 1 : 0, (storage.usedByAppBytes / storage.quotaBytes) * 100))
      : 0;

  const handleRemove = async (issueId: string) => {
    setRemovingId(issueId);
    try {
      await removeDownload(issueId);
    } finally {
      setRemovingId(null);
    }
  };

  const handleClearAll = async () => {
    if (
      !window.confirm(
        `Remove all ${downloads.length} downloaded ${
          downloads.length === 1 ? 'issue' : 'issues'
        } from this device? Unsynced offline reading progress will be kept and synced when online.`
      )
    ) {
      return;
    }
    setClearingAll(true);
    try {
      await clearAllDownloads();
    } finally {
      setClearingAll(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="text-2xl font-semibold tracking-tight text-ink">Downloads</h1>
          <p className="mt-1 text-sm text-ink-muted">
            Comics saved on this device for flights, commutes, and offline reading. Stored privately
            for your account and cleared automatically if you sign out.
          </p>
        </div>

        {downloads.length > 0 && (
          <button
            type="button"
            disabled={clearingAll}
            onClick={() => void handleClearAll()}
            className="inline-flex items-center gap-1.5 self-start rounded-xl border border-line bg-card px-3.5 py-2 text-xs font-semibold text-ink-muted transition-colors hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-300 disabled:opacity-40 sm:self-auto"
          >
            {clearingAll ? (
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
            ) : (
              <Trash2 className="h-3.5 w-3.5" />
            )}
            Clear All Downloads
          </button>
        )}
      </div>

      {/* Pending Progress Sync Banner */}
      {(pendingSyncCount > 0 || syncError) && (
        <div
          className={`flex flex-wrap items-center justify-between gap-3 rounded-2xl border px-4 py-3 text-xs ${
            syncAuthRequired || syncError
              ? 'border-amber-500/35 bg-amber-500/10 text-amber-200'
              : 'border-accent/35 bg-accent-soft text-accent-text'
          }`}
        >
          <div className="flex items-center gap-2">
            {isOnline ? <RefreshCw className={`h-4 w-4 ${syncing ? 'animate-spin' : ''}`} /> : <CloudOff className="h-4 w-4" />}
            <span>
              {syncError
                ? syncError
                : isOnline
                  ? `${pendingSyncCount} offline progress ${pendingSyncCount === 1 ? 'update' : 'updates'} queued to sync.`
                  : `${pendingSyncCount} offline progress ${pendingSyncCount === 1 ? 'update' : 'updates'} saved — will sync automatically when back online.`}
            </span>
          </div>
          {isOnline && (
            <button
              type="button"
              disabled={syncing}
              onClick={() => void syncPendingProgress()}
              className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-fg hover:bg-accent-hover disabled:opacity-40"
            >
              {syncing && <Loader2 className="h-3 w-3 animate-spin" />}
              Sync Now
            </button>
          )}
        </div>
      )}

      {/* Storage Meter & Auto-Remove Setting */}
      <section className="rounded-2xl border border-line bg-card p-5">
        <div className="flex flex-col gap-5 lg:flex-row lg:items-center lg:justify-between">
          <div className="min-w-0 flex-1 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
              <span className="inline-flex items-center gap-2 font-semibold text-ink">
                <HardDrive className="h-4 w-4 text-accent-text" />
                Device Storage Used
              </span>
              <span className="font-mono tabular-nums text-ink-muted">
                <strong className="text-ink">{formatBytes(storage.usedByAppBytes)}</strong>
                {storage.quotaBytes
                  ? ` of ~${formatBytes(storage.quotaBytes)} available`
                  : ''}
                {' · '}
                {downloads.length} {downloads.length === 1 ? 'issue' : 'issues'}
              </span>
            </div>
            <div className="h-2 w-full overflow-hidden rounded-full bg-obsidian ring-1 ring-line">
              <div
                className={`h-full rounded-full transition-all ${
                  quotaPct > 85 ? 'bg-amber-400' : 'bg-accent'
                }`}
                style={{ width: `${storage.quotaBytes ? quotaPct : downloads.length > 0 ? 12 : 0}%` }}
              />
            </div>
          </div>

          <label className="flex cursor-pointer items-center justify-between gap-3 rounded-xl border border-line bg-obsidian/60 px-4 py-2.5 lg:max-w-sm">
            <div className="min-w-0">
              <p className="text-xs font-semibold text-ink">Auto-remove after I finish reading</p>
              <p className="text-[11px] text-ink-subtle">
                Frees space when you exit a completed issue (after saving your progress).
              </p>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={autoRemoveOnComplete}
              onClick={() => setAutoRemoveOnComplete(!autoRemoveOnComplete)}
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                autoRemoveOnComplete ? 'bg-accent' : 'bg-line-strong'
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
                  autoRemoveOnComplete ? 'translate-x-4.5' : 'translate-x-1'
                }`}
              />
            </button>
          </label>
        </div>
      </section>

      {/* Active Queue */}
      {taskList.length > 0 && (
        <section className="rounded-2xl border border-line bg-card p-5">
          <h2 className="text-xs font-semibold tracking-wider text-ink-subtle uppercase">
            Download Queue ({taskList.length})
          </h2>
          <ul className="mt-3 space-y-2">
            {taskList.map((task) => {
              const pct =
                task.totalPages > 0
                  ? Math.min(100, Math.round((task.completedPages / task.totalPages) * 100))
                  : 0;
              return (
                <li
                  key={task.issueId}
                  className="flex items-center justify-between gap-3 rounded-xl border border-line bg-obsidian/60 px-3.5 py-2.5 text-xs"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      {task.status === 'downloading' ? (
                        <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin text-accent" />
                      ) : task.status === 'error' ? (
                        <AlertCircle className="h-3.5 w-3.5 shrink-0 text-red-400" />
                      ) : (
                        <Download className="h-3.5 w-3.5 shrink-0 text-ink-subtle" />
                      )}
                      <span className="truncate font-medium text-ink">
                        {task.status === 'downloading'
                          ? `Downloading pages (${task.completedPages} / ${task.totalPages || '?'})…`
                          : task.status === 'queued'
                            ? 'Waiting in queue…'
                            : task.error ?? 'Download failed'}
                      </span>
                    </div>
                    {task.status === 'downloading' && task.totalPages > 0 && (
                      <div className="mt-1.5 h-1.5 w-full overflow-hidden rounded-full bg-card">
                        <div className="h-full rounded-full bg-accent transition-all" style={{ width: `${pct}%` }} />
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      task.status === 'error'
                        ? dismissTaskError(task.issueId)
                        : cancelDownload(task.issueId)
                    }
                    className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1 text-[11px] font-medium text-ink-muted hover:text-ink"
                  >
                    <X className="h-3 w-3" />
                    {task.status === 'error' ? 'Dismiss' : 'Cancel'}
                  </button>
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* Downloaded Issues Grouped by Series */}
      {groupedBySeries.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-2xl border border-dashed border-line bg-card/50 px-6 py-16 text-center">
          <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-accent-soft text-accent-text ring-1 ring-accent/25">
            <Download className="h-6 w-6" />
          </div>
          <h2 className="mt-4 text-base font-semibold text-ink">No offline downloads yet</h2>
          <p className="mt-1 max-w-md text-sm text-ink-muted">
            Tap the download icon on any issue — or use <strong>Download Next 5 Unread</strong> on a
            series or crossover reading list — to save comics on this device.
          </p>
          {isOnline && (
            <Link
              to="/library"
              className="mt-5 inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2 text-sm font-semibold text-accent-fg hover:bg-accent-hover"
            >
              Browse Library
            </Link>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {groupedBySeries.map((group) => (
            <section
              key={group.seriesId}
              className="overflow-hidden rounded-2xl border border-line bg-card"
            >
              <div className="flex items-center justify-between gap-2 border-b border-line bg-obsidian/50 px-4 py-3 sm:px-5">
                {isOnline ? (
                  <Link
                    to={`/series/${encodeURIComponent(group.seriesId)}`}
                    className="truncate text-sm font-semibold text-ink hover:text-accent-text"
                  >
                    {group.seriesTitle}
                  </Link>
                ) : (
                  <h2 className="truncate text-sm font-semibold text-ink">{group.seriesTitle}</h2>
                )}
                <span className="shrink-0 text-xs tabular-nums text-ink-subtle">
                  {group.items.length} {group.items.length === 1 ? 'issue' : 'issues'} ·{' '}
                  {formatBytes(group.totalBytes)}
                </span>
              </div>

              <ul className="divide-y divide-line">
                {group.items.map((item) => {
                  const num = formatIssueNumber(item.issue.issueNumberText);
                  const prog = item.localProgress;
                  const readUrl = item.manifest.readingList
                    ? `/read/${encodeURIComponent(item.issueId)}?listId=${encodeURIComponent(item.manifest.readingList.id)}`
                    : `/read/${encodeURIComponent(item.issueId)}`;
                  return (
                    <li
                      key={item.issueId}
                      className="flex items-center gap-3 px-4 py-3 sm:px-5"
                    >
                      <Link
                        to={readUrl}
                        className="h-14 w-10 shrink-0 overflow-hidden rounded bg-obsidian ring-1 ring-line"
                      >
                        <OfflineCoverThumb blob={item.coverBlob} alt={item.issue.title} />
                      </Link>
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-sm font-semibold text-ink">
                          {item.issue.title}
                          {num ? <span className="ml-1.5 text-accent-text">{num}</span> : null}
                        </p>
                        <div className="mt-0.5 flex flex-wrap items-center gap-2 text-[11px] text-ink-subtle">
                          <span className="tabular-nums">{item.pageCount} pp</span>
                          <span>· {formatBytes(item.sizeBytes)}</span>
                          {prog?.isCompleted ? (
                            <span className="inline-flex items-center gap-0.5 font-medium text-emerald-400">
                              <CheckCircle2 className="h-3 w-3" />
                              Read
                            </span>
                          ) : prog && prog.currentPage > 0 ? (
                            <span className="font-medium text-accent-text tabular-nums">
                              Page {prog.currentPage + 1} / {item.pageCount}
                            </span>
                          ) : null}
                        </div>
                      </div>
                      <div className="flex shrink-0 items-center gap-1.5">
                        <Link
                          to={readUrl}
                          className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-fg hover:bg-accent-hover"
                        >
                          <BookOpen className="h-3.5 w-3.5" />
                          <span className="hidden sm:inline">Read Offline</span>
                          <span className="sm:hidden">Read</span>
                        </Link>
                        <button
                          type="button"
                          disabled={removingId === item.issueId}
                          onClick={() => void handleRemove(item.issueId)}
                          title="Remove from device"
                          aria-label={`Remove ${item.issue.title}`}
                          className="rounded-lg border border-line bg-obsidian p-1.5 text-ink-muted hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-300 disabled:opacity-40"
                        >
                          {removingId === item.issueId ? (
                            <Loader2 className="h-3.5 w-3.5 animate-spin" />
                          ) : (
                            <Trash2 className="h-3.5 w-3.5" />
                          )}
                        </button>
                      </div>
                    </li>
                  );
                })}
              </ul>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
