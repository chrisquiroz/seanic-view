import {
  CheckCircle2,
  EyeOff,
  Loader2,
  RefreshCw,
  ScanSearch,
  Square,
  Undo2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type {
  DuplicateCluster,
  DuplicateScanStatus,
  SkippedPageRule,
} from '@seanic-view/shared';
import { api, ApiError, formatIssueNumber } from '../lib/api';

const IDLE_STATUS: DuplicateScanStatus = {
  status: 'idle',
  totalIssues: 0,
  processedIssues: 0,
  pagesHashed: 0,
  pagesSkippedExisting: 0,
  rulesAppliedCount: 0,
  errorCount: 0,
  currentItem: null,
  startedAt: null,
  finishedAt: null,
  recentErrors: [],
};

export function DuplicatePagesSection() {
  const [status, setStatus] = useState<DuplicateScanStatus>(IDLE_STATUS);
  const [clusters, setClusters] = useState<DuplicateCluster[]>([]);
  const [activeRules, setActiveRules] = useState<SkippedPageRule[]>([]);
  const [loadingClusters, setLoadingClusters] = useState(true);
  const [starting, setStarting] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [labelDrafts, setLabelDrafts] = useState<Record<string, string>>({});
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [preview, setPreview] = useState<{ issueId: string; pageIndex: number; title: string } | null>(null);

  const prevStateRef = useRef<DuplicateScanStatus['status']>('idle');

  const showNotice = (msg: string) => {
    setNotice(msg);
    setTimeout(() => {
      setNotice((prev) => (prev === msg ? null : prev));
    }, 3500);
  };

  const loadClusters = useCallback(async () => {
    setLoadingClusters(true);
    try {
      const res = await api.admin.duplicates.getClusters();
      setClusters(res.clusters);
      setActiveRules(res.activeRules);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to load duplicate page clusters');
    } finally {
      setLoadingClusters(false);
    }
  }, []);

  // Subscribe to SSE status updates with automatic polling fallback
  useEffect(() => {
    let active = true;
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let es: EventSource | null = null;

    const applySnapshot = (snap: DuplicateScanStatus) => {
      if (!active) return;
      const wasScanning = prevStateRef.current === 'scanning';
      prevStateRef.current = snap.status;
      setStatus(snap);
      if (wasScanning && snap.status !== 'scanning') {
        void loadClusters();
      }
    };

    const startPolling = () => {
      if (pollTimer) return;
      pollTimer = setInterval(() => {
        void api.admin.duplicates
          .getStatus()
          .then(applySnapshot)
          .catch(() => undefined);
      }, 2000);
    };

    void api.admin.duplicates
      .getStatus()
      .then(applySnapshot)
      .catch(() => undefined);

    if (typeof EventSource !== 'undefined') {
      es = new EventSource('/api/admin/duplicates/status', { withCredentials: true });
      es.onmessage = (event) => {
        try {
          applySnapshot(JSON.parse(event.data) as DuplicateScanStatus);
        } catch {
          // Ignore malformed SSE frame
        }
      };
      es.onerror = () => {
        es?.close();
        es = null;
        startPolling();
      };
    } else {
      startPolling();
    }

    void loadClusters();

    return () => {
      active = false;
      es?.close();
      if (pollTimer) clearInterval(pollTimer);
    };
  }, [loadClusters]);

  const isScanning = status.status === 'scanning';
  const progressPct =
    status.totalIssues > 0
      ? Math.min(100, Math.round((status.processedIssues / status.totalIssues) * 100))
      : 0;

  const handleStartScan = async () => {
    setStarting(true);
    setError(null);
    try {
      const snap = await api.admin.duplicates.startScan();
      prevStateRef.current = snap.status;
      setStatus(snap);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to start duplicate page scan');
    } finally {
      setStarting(false);
    }
  };

  const handleCancel = async () => {
    try {
      const snap = await api.admin.duplicates.cancelScan();
      setStatus(snap);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to cancel scan');
    }
  };

  const handleApproveCluster = async (cluster: DuplicateCluster) => {
    const key = cluster.representativeDhash;
    const label = (labelDrafts[key] ?? `Credit Page (${key.slice(0, 6)})`).trim();
    if (!label) return;
    setBusyKey(key);
    setError(null);
    try {
      const res = await api.admin.duplicates.createRule({
        dhash: cluster.representativeDhash,
        label,
        sampleIssueId: cluster.sampleIssueId,
        samplePageIndex: cluster.samplePageIndex,
        hammingThreshold: 4,
      });
      await loadClusters();
      showNotice(
        `Rule "${res.rule.label}" active — ${res.affectedCount} ${
          res.affectedCount === 1 ? 'page' : 'pages'
        } will be auto-skipped.`
      );
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to create skip rule');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDismissCluster = async (cluster: DuplicateCluster) => {
    const key = cluster.representativeDhash;
    setBusyKey(key);
    setError(null);
    try {
      await api.admin.duplicates.dismiss(cluster.memberHashes);
      await loadClusters();
      showNotice('Dismissed candidate cluster.');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to dismiss cluster');
    } finally {
      setBusyKey(null);
    }
  };

  const handleDeleteRule = async (rule: SkippedPageRule) => {
    setBusyKey(rule.id);
    setError(null);
    try {
      await api.admin.duplicates.deleteRule(rule.id);
      await loadClusters();
      showNotice(`Removed rule "${rule.label}" — skipped pages restored.`);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to remove skip rule');
    } finally {
      setBusyKey(null);
    }
  };

  return (
    <section className="rounded-2xl border border-line bg-card p-5 sm:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-hover ring-1 ring-accent/25">
            <ScanSearch className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-ink">Duplicate Credit Pages</h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              Find recurring scan-group tag pages in the first 3 and last 3 pages of Comics &amp;
              Comic Strips (Magazines are skipped) and hide them in the reader. Original archive
              files are never modified.
            </p>
          </div>
        </div>

        <div className="flex shrink-0 flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={loadingClusters}
            onClick={() => void loadClusters()}
            title="Refresh clusters"
            className="rounded-xl border border-line bg-obsidian p-2 text-ink-muted hover:bg-card-hover hover:text-ink disabled:opacity-40"
          >
            <RefreshCw className={`h-4 w-4 ${loadingClusters ? 'animate-spin' : ''}`} />
          </button>
          {isScanning ? (
            <button
              type="button"
              onClick={() => void handleCancel()}
              className="inline-flex items-center gap-1.5 rounded-xl border border-red-500/40 bg-red-500/15 px-3.5 py-2 text-xs font-semibold text-red-200 hover:bg-red-500/25"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              Cancel
            </button>
          ) : (
            <button
              type="button"
              disabled={starting}
              onClick={() => void handleStartScan()}
              className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-3.5 py-2 text-xs font-semibold text-accent-fg hover:bg-accent-hover disabled:opacity-40"
            >
              {starting ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <ScanSearch className="h-3.5 w-3.5" />
              )}
              Scan Front/Back Pages
            </button>
          )}
        </div>
      </div>

      {/* Live Status Banner */}
      {status.status !== 'idle' && (
        <div className="mt-4 rounded-xl border border-line bg-obsidian/70 p-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="font-semibold text-ink">
              {status.status === 'scanning'
                ? 'Scanning edge pages…'
                : status.status === 'completed'
                  ? 'Scan completed'
                  : status.status === 'cancelled'
                    ? 'Scan cancelled'
                    : 'Scan finished with errors'}
            </span>
            <span className="font-mono tabular-nums text-ink-muted">
              {status.processedIssues} / {status.totalIssues} issues ({progressPct}%)
            </span>
          </div>
          <div className="mt-2 h-1.5 w-full overflow-hidden rounded-full bg-card">
            <div
              className={`h-full rounded-full transition-all ${
                status.status === 'completed'
                  ? 'bg-emerald-400'
                  : status.status === 'error'
                    ? 'bg-red-400'
                    : 'bg-accent'
              }`}
              style={{ width: `${progressPct}%` }}
            />
          </div>
          {status.currentItem && isScanning && (
            <p className="mt-1.5 truncate text-[11px] text-ink-subtle">{status.currentItem}</p>
          )}
          <div className="mt-2 flex flex-wrap gap-3 text-[11px] text-ink-muted tabular-nums">
            <span>{status.pagesHashed} newly hashed</span>
            <span>{status.pagesSkippedExisting} cached</span>
            {status.rulesAppliedCount > 0 && (
              <span className="text-emerald-300">{status.rulesAppliedCount} auto-skipped</span>
            )}
            {status.errorCount > 0 && (
              <span className="text-amber-300">{status.errorCount} errors</span>
            )}
          </div>
          {status.recentErrors.length > 0 && (
            <details className="mt-2 text-[11px] text-amber-200/90">
              <summary className="cursor-pointer font-medium">
                View recent errors ({status.recentErrors.length})
              </summary>
              <ul className="mt-1.5 max-h-32 space-y-0.5 overflow-y-auto font-mono text-[10px] text-ink-muted">
                {status.recentErrors.map((e, i) => (
                  <li key={`${e.file}-${i}`} className="truncate">
                    {e.file}: {e.message}
                  </li>
                ))}
              </ul>
            </details>
          )}
        </div>
      )}

      {notice && (
        <div className="mt-3 rounded-xl border border-emerald-500/30 bg-emerald-500/10 px-3.5 py-2 text-xs font-medium text-emerald-200">
          {notice}
        </div>
      )}

      {error && (
        <div className="mt-3 rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2 text-xs text-red-300">
          {error}
        </div>
      )}

      {/* Candidate Review Queue */}
      <div className="mt-5">
        <div className="mb-2.5 flex items-center justify-between">
          <h3 className="text-xs font-semibold tracking-wider text-ink-subtle uppercase">
            Review Queue ({clusters.length})
          </h3>
          <span className="text-[11px] text-ink-subtle">Groups of 3+ matching issues</span>
        </div>

        {loadingClusters ? (
          <div className="flex items-center justify-center gap-2 py-8 text-xs text-ink-muted">
            <Loader2 className="h-4 w-4 animate-spin text-accent" />
            Loading clusters…
          </div>
        ) : clusters.length === 0 ? (
          <div className="flex items-center gap-2.5 rounded-xl border border-line bg-obsidian/50 px-4 py-5 text-xs text-ink-muted">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-400" />
            <span>
              No recurring credit pages awaiting review. Run &ldquo;Scan Front/Back Pages&rdquo; after
              adding new comics to check for scan-group tags.
            </span>
          </div>
        ) : (
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {clusters.map((cluster) => {
              const key = cluster.representativeDhash;
              const draft = labelDrafts[key] ?? `Credit Page (${key.slice(0, 6)})`;
              const isBusy = busyKey === key;
              return (
                <div
                  key={key}
                  className="flex flex-col overflow-hidden rounded-xl border border-line bg-obsidian/80"
                >
                  <button
                    type="button"
                    onClick={() =>
                      setPreview({
                        issueId: cluster.sampleIssueId,
                        pageIndex: cluster.samplePageIndex,
                        title: `${cluster.sampleSeriesTitle} — ${cluster.sampleIssueTitle} (p.${cluster.samplePageIndex + 1})`,
                      })
                    }
                    className="group relative aspect-[3/4] max-h-64 w-full overflow-hidden bg-black/40 sv-on-dark"
                    title="Click to inspect full preview"
                  >
                    <img
                      src={api.media.pageUrl(cluster.sampleIssueId, cluster.samplePageIndex, 320, 76)}
                      alt={`Candidate duplicate page from ${cluster.sampleSeriesTitle}`}
                      loading="lazy"
                      className="h-full w-full object-contain transition-transform duration-200 group-hover:scale-[1.03]"
                    />
                    <div className="absolute top-2 left-2 flex flex-wrap gap-1">
                      <span className="rounded-md bg-obsidian/90 px-2 py-0.5 text-[11px] font-semibold text-ink ring-1 ring-line backdrop-blur-sm">
                        Found in {cluster.distinctIssueCount} issues
                      </span>
                      {cluster.edges.map((edge) => (
                        <span
                          key={edge}
                          className="rounded-md bg-accent/25 px-1.5 py-0.5 text-[10px] font-semibold text-accent-hover ring-1 ring-accent/40 backdrop-blur-sm"
                        >
                          {edge === 'FRONT' ? 'Front' : 'Back'}
                        </span>
                      ))}
                    </div>
                  </button>

                  <div className="flex flex-1 flex-col gap-2.5 p-3">
                    {cluster.totalPageCount !== cluster.distinctIssueCount && (
                      <p className="text-[11px] text-ink-subtle">
                        {cluster.totalPageCount} total matching pages across {cluster.distinctIssueCount} issues
                      </p>
                    )}

                    <ul className="space-y-0.5 text-[11px] text-ink-muted">
                      {cluster.sampleEntries.slice(0, 3).map((s) => (
                        <li key={`${s.issueId}-${s.pageIndex}`} className="truncate">
                          • {s.seriesTitle}
                          {formatIssueNumber(s.issueNumberText)
                            ? ` ${formatIssueNumber(s.issueNumberText)}`
                            : ''}{' '}
                          <span className="text-ink-subtle">(p.{s.pageIndex + 1})</span>
                        </li>
                      ))}
                      {cluster.totalPageCount > 3 && (
                        <li className="text-ink-subtle">
                          + {cluster.totalPageCount - 3} more
                        </li>
                      )}
                    </ul>

                    <input
                      type="text"
                      maxLength={120}
                      value={draft}
                      onChange={(e) =>
                        setLabelDrafts((prev) => ({ ...prev, [key]: e.target.value }))
                      }
                      aria-label="Rule label"
                      className="mt-auto rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs text-ink focus:border-accent focus:outline-none"
                    />

                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        disabled={isBusy || !draft.trim()}
                        onClick={() => void handleApproveCluster(cluster)}
                        className="inline-flex flex-1 items-center justify-center gap-1.5 rounded-lg bg-accent px-2.5 py-1.5 text-xs font-semibold text-accent-fg hover:bg-accent-hover disabled:opacity-40"
                      >
                        {isBusy ? (
                          <Loader2 className="h-3.5 w-3.5 animate-spin" />
                        ) : (
                          <EyeOff className="h-3.5 w-3.5" />
                        )}
                        Auto-Skip Across Library
                      </button>
                      <button
                        type="button"
                        disabled={isBusy}
                        onClick={() => void handleDismissCluster(cluster)}
                        className="rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs font-medium text-ink-muted hover:bg-card-hover hover:text-ink disabled:opacity-40"
                      >
                        Dismiss
                      </button>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* Active Skip Rules */}
      {activeRules.length > 0 && (
        <div className="mt-6 border-t border-line pt-5">
          <h3 className="mb-2.5 text-xs font-semibold tracking-wider text-ink-subtle uppercase">
            Active Skip Rules ({activeRules.length})
          </h3>
          <ul className="divide-y divide-line overflow-hidden rounded-xl border border-line bg-obsidian/50">
            {activeRules.map((rule) => (
              <li
                key={rule.id}
                className="flex items-center justify-between gap-3 px-3.5 py-2.5"
              >
                <div className="flex min-w-0 items-center gap-3">
                  {rule.sampleIssueId !== null && rule.samplePageIndex !== null ? (
                    <button
                      type="button"
                      onClick={() =>
                        setPreview({
                          issueId: rule.sampleIssueId!,
                          pageIndex: rule.samplePageIndex!,
                          title: rule.label,
                        })
                      }
                      className="h-12 w-9 shrink-0 overflow-hidden rounded bg-card ring-1 ring-line"
                    >
                      <img
                        src={api.media.pageUrl(rule.sampleIssueId, rule.samplePageIndex, 220, 72)}
                        alt={rule.label}
                        loading="lazy"
                        className="h-full w-full object-cover"
                      />
                    </button>
                  ) : (
                    <div className="flex h-12 w-9 shrink-0 items-center justify-center rounded bg-card text-ink-subtle ring-1 ring-line">
                      <EyeOff className="h-4 w-4" />
                    </div>
                  )}
                  <div className="min-w-0">
                    <p className="truncate text-xs font-semibold text-ink">{rule.label}</p>
                    <p className="mt-0.5 text-[11px] text-ink-subtle">
                      <span className="font-medium text-ink-muted tabular-nums">
                        {rule.affectedCount} {rule.affectedCount === 1 ? 'page' : 'pages'} skipped
                      </span>{' '}
                      · <span className="font-mono text-[10px]">{rule.dhash}</span>
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busyKey === rule.id}
                  onClick={() => void handleDeleteRule(rule)}
                  className="inline-flex shrink-0 items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs font-medium text-ink-muted hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-300 disabled:opacity-40"
                >
                  {busyKey === rule.id ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <Undo2 className="h-3.5 w-3.5" />
                  )}
                  Restore / Undo Rule
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Lightbox Preview */}
      {preview && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 p-4 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
          onClick={() => setPreview(null)}
        >
          <div
            className="relative flex max-h-[90vh] max-w-2xl flex-col overflow-hidden rounded-2xl border border-line bg-card shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            <div className="flex items-center justify-between gap-3 border-b border-line px-4 py-2.5">
              <p className="truncate text-xs font-medium text-ink">{preview.title}</p>
              <button
                type="button"
                onClick={() => setPreview(null)}
                aria-label="Close preview"
                className="rounded-lg p-1 text-ink-muted hover:bg-card-hover hover:text-ink"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="overflow-auto bg-black p-2">
              <img
                src={api.media.pageUrl(preview.issueId, preview.pageIndex, 1000, 82)}
                alt={preview.title}
                className="mx-auto max-h-[80vh] w-auto object-contain"
              />
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
