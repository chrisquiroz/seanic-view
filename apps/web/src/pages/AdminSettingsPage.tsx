import {
  Check,
  Copy,
  FolderPlus,
  Loader2,
  RefreshCw,
  Ticket,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { CreatedInviteResponse, InviteToken, LibraryRoot, ScanStatus } from '@seanic-view/shared';
import { DuplicatePagesSection } from '../components/DuplicatePagesSection';
import { FolderBrowserModal } from '../components/FolderBrowserModal';
import { MetadataSettingsSection } from '../components/MetadataSettingsSection';
import { ScanProgressBanner } from '../components/ScanProgressBanner';
import { ServerSharingSection } from '../components/ServerSharingSection';
import { UsersActivitySection } from '../components/UsersActivitySection';
import { api, ApiError, formatMediaTypeLabel } from '../lib/api';

const IDLE_SCAN: ScanStatus = {
  status: 'idle',
  libraryRootId: null,
  totalFiles: 0,
  scannedFiles: 0,
  addedCount: 0,
  updatedCount: 0,
  skippedCount: 0,
  removedCount: 0,
  errorCount: 0,
  currentFile: null,
  startedAt: null,
  finishedAt: null,
  recentErrors: [],
};

function formatDateShort(ts: number | null): string {
  if (!ts) return 'Never';
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

export function AdminSettingsPage() {
  const [libraries, setLibraries] = useState<LibraryRoot[]>([]);
  const [loadingLibs, setLoadingLibs] = useState(true);
  const [publicBaseUrl, setPublicBaseUrl] = useState<string | null>(null);
  const [libError, setLibError] = useState<string | null>(null);
  const [browserOpen, setBrowserOpen] = useState(false);

  const [scanStatus, setScanStatus] = useState<ScanStatus>(IDLE_SCAN);
  const [startingScan, setStartingScan] = useState(false);
  const prevScanStateRef = useRef<ScanStatus['status']>('idle');

  const [invites, setInvites] = useState<InviteToken[]>([]);
  const [inviteLabel, setInviteLabel] = useState('');
  const [inviteDays, setInviteDays] = useState<string>('7');
  const [creatingInvite, setCreatingInvite] = useState(false);
  const [createdInvite, setCreatedInvite] = useState<CreatedInviteResponse | null>(null);
  const [copied, setCopied] = useState(false);

  const loadLibraries = useCallback(async () => {
    try {
      const res = await api.admin.listLibraries();
      setLibraries(res.libraries);
      setLibError(null);
    } catch (err) {
      setLibError(err instanceof ApiError ? err.message : 'Failed to load libraries');
    } finally {
      setLoadingLibs(false);
    }
  }, []);

  const loadInvites = useCallback(async () => {
    try {
      const res = await api.admin.listInvites();
      setInvites(res.invites);
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    void loadLibraries();
    void loadInvites();
    void api.admin
      .getScanStatus()
      .then((s) => {
        prevScanStateRef.current = s.status;
        setScanStatus(s);
      })
      .catch(() => undefined);
  }, [loadLibraries, loadInvites]);

  // Subscribe to SSE live scan status updates with automatic polling fallback
  useEffect(() => {
    let pollTimer: ReturnType<typeof setInterval> | null = null;
    let source: EventSource | null = null;

    const handleSnapshot = (next: ScanStatus) => {
      const prev = prevScanStateRef.current;
      prevScanStateRef.current = next.status;
      setScanStatus(next);
      if (prev === 'scanning' && next.status !== 'scanning') {
        void loadLibraries();
      }
    };

    try {
      source = new EventSource('/api/admin/scan/status', { withCredentials: true });
      source.onmessage = (event) => {
        try {
          handleSnapshot(JSON.parse(event.data) as ScanStatus);
        } catch {
          // Ignore malformed event
        }
      };
      source.onerror = () => {
        // EventSource auto-reconnects; keep a gentle fallback poll only while scanning
        if (!pollTimer) {
          pollTimer = setInterval(() => {
            void api.admin
              .getScanStatus()
              .then(handleSnapshot)
              .catch(() => undefined);
          }, 1500);
        }
      };
      source.onopen = () => {
        if (pollTimer) {
          clearInterval(pollTimer);
          pollTimer = null;
        }
      };
    } catch {
      pollTimer = setInterval(() => {
        void api.admin
          .getScanStatus()
          .then(handleSnapshot)
          .catch(() => undefined);
      }, 1500);
    }

    return () => {
      source?.close();
      if (pollTimer) clearInterval(pollTimer);
    };
  }, [loadLibraries]);

  const handleStartScan = async (libraryRootId?: string) => {
    setStartingScan(true);
    setLibError(null);
    try {
      const status = await api.admin.startScan(libraryRootId ? { libraryRootId } : {});
      prevScanStateRef.current = status.status;
      setScanStatus(status);
    } catch (err) {
      setLibError(err instanceof ApiError ? err.message : 'Unable to start scan');
    } finally {
      setStartingScan(false);
    }
  };

  const handleDeleteLibrary = async (root: LibraryRoot) => {
    const confirmed = window.confirm(
      `Remove "${root.name}" from Seanic View?\n\nOnly database entries and cached thumbnails will be removed. Your original files at ${root.path} will NOT be touched.`
    );
    if (!confirmed) return;

    try {
      await api.admin.deleteLibrary(root.id);
      await loadLibraries();
    } catch (err) {
      setLibError(err instanceof ApiError ? err.message : 'Failed to remove library root');
    }
  };

  const handleCreateInvite = async (e: React.FormEvent) => {
    e.preventDefault();
    setCreatingInvite(true);
    setCreatedInvite(null);
    try {
      const expiresInDays = inviteDays === 'never' ? null : Number.parseInt(inviteDays, 10);
      const created = await api.admin.createInvite({
        label: inviteLabel.trim() || undefined,
        expiresInDays: Number.isFinite(expiresInDays as number) ? expiresInDays : null,
      });
      setCreatedInvite(created);
      setInviteLabel('');
      setCopied(false);
      await loadInvites();
    } catch (err) {
      setLibError(err instanceof ApiError ? err.message : 'Failed to create invite link');
    } finally {
      setCreatingInvite(false);
    }
  };

  const handleRevokeInvite = async (id: string) => {
    try {
      await api.admin.deleteInvite(id);
      await loadInvites();
    } catch {
      // Ignore
    }
  };

  const formatInviteUrl = (invitePath: string) =>
    `${publicBaseUrl || window.location.origin}${invitePath}`;

  const handleCopyInvite = async () => {
    if (!createdInvite) return;
    const fullUrl = formatInviteUrl(createdInvite.invitePath);
    try {
      await navigator.clipboard.writeText(fullUrl);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Fallback selection handled via visible input
    }
  };

  const isScanning = scanStatus.status === 'scanning';

  return (
    <div className="mx-auto max-w-5xl space-y-8">
      <div>
        <h1 className="text-2xl font-semibold tracking-tight text-ink">Admin Settings</h1>
        <p className="mt-1 text-sm text-ink-muted">
          Manage library folders, trigger manual non-destructive scans, and generate single-use invite links.
        </p>
      </div>

      {libError && (
        <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-4 py-3 text-sm text-red-300">
          {libError}
        </div>
      )}

      {/* Library Folders & Scanner */}
      <section className="rounded-2xl border border-line bg-card p-5 sm:p-6">
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div>
            <h2 className="text-base font-semibold text-ink">Library Folders</h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              Supports <span className="font-mono">.cbz</span>, <span className="font-mono">.cbr</span>, and{' '}
              <span className="font-mono">.pdf</span>. Original files are strictly read-only.
            </p>
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setBrowserOpen(true)}
              className="inline-flex items-center gap-2 rounded-lg border border-line bg-obsidian px-3.5 py-2 text-sm font-medium text-ink transition-colors hover:bg-card-hover"
            >
              <FolderPlus className="h-4 w-4 text-accent-hover" />
              Add Folder
            </button>
            <button
              type="button"
              disabled={isScanning || startingScan || libraries.length === 0}
              onClick={() => void handleStartScan()}
              className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-fg transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              <RefreshCw className={`h-4 w-4 ${isScanning || startingScan ? 'animate-spin' : ''}`} />
              {isScanning ? 'Scanning…' : 'Scan Now'}
            </button>
          </div>
        </div>

        <div className="mt-4">
          <ScanProgressBanner status={scanStatus} />
        </div>

        <div className="mt-5">
          {loadingLibs ? (
            <div className="flex items-center gap-2 py-8 text-sm text-ink-muted">
              <Loader2 className="h-4 w-4 animate-spin text-accent" />
              Loading configured folders…
            </div>
          ) : libraries.length === 0 ? (
            <div className="rounded-xl border border-dashed border-line bg-obsidian/40 px-4 py-10 text-center">
              <p className="text-sm font-medium text-ink">No library folders added yet</p>
              <p className="mt-1 text-xs text-ink-muted">
                Click <strong className="text-ink">Add Folder</strong> to browse your Windows drives without typing paths.
              </p>
            </div>
          ) : (
            <ul className="divide-y divide-line rounded-xl border border-line bg-obsidian/40">
              {libraries.map((root) => (
                <li
                  key={root.id}
                  className="flex flex-col gap-3 px-4 py-3.5 sm:flex-row sm:items-center sm:justify-between"
                >
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="text-sm font-semibold text-ink">{root.name}</span>
                      <span className="rounded-md bg-card px-2 py-0.5 text-[11px] font-medium text-ink-muted ring-1 ring-line">
                        {formatMediaTypeLabel(root.mediaType)}
                      </span>
                      <span className="text-xs text-ink-subtle">
                        {root.seriesCount ?? 0} series · {root.issueCount ?? 0} issues
                      </span>
                    </div>
                    <p className="mt-1 truncate font-mono text-xs text-ink-subtle" title={root.path}>
                      {root.path}
                    </p>
                  </div>

                  <div className="flex shrink-0 items-center gap-1.5">
                    <button
                      type="button"
                      disabled={isScanning || startingScan}
                      onClick={() => void handleStartScan(root.id)}
                      className="inline-flex items-center gap-1.5 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs font-medium text-ink-muted transition-colors hover:bg-card-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <RefreshCw className="h-3.5 w-3.5" />
                      Scan
                    </button>
                    <button
                      type="button"
                      disabled={isScanning}
                      onClick={() => void handleDeleteLibrary(root)}
                      title="Remove library root"
                      aria-label={`Remove ${root.name}`}
                      className="rounded-lg border border-line bg-card p-1.5 text-ink-muted transition-colors hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-300 disabled:cursor-not-allowed disabled:opacity-40"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </div>
      </section>

      {/* Metadata Scraper */}
      <MetadataSettingsSection />

      {/* Duplicate Credit-Page Detector */}
      <DuplicatePagesSection />

      {/* Users & Activity Dashboard */}
      <UsersActivitySection />

      {/* Remote Sharing & Server Info */}
      <ServerSharingSection onPublicBaseUrlChange={setPublicBaseUrl} />

      {/* Invite Links */}
      <section className="rounded-2xl border border-line bg-card p-5 sm:p-6">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-hover ring-1 ring-accent/25">
            <Ticket className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-ink">Single-Use Invite Links</h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              Public sign-up is disabled. Share a single-use link to invite a member.
            </p>
          </div>
        </div>

        <form onSubmit={(e) => void handleCreateInvite(e)} className="mt-5 flex flex-col gap-3 sm:flex-row">
          <input
            type="text"
            value={inviteLabel}
            onChange={(e) => setInviteLabel(e.target.value)}
            placeholder="Optional label (e.g. Alex)"
            maxLength={100}
            className="min-w-0 flex-1 rounded-lg border border-line bg-obsidian px-3.5 py-2 text-sm text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
          />
          <select
            value={inviteDays}
            onChange={(e) => setInviteDays(e.target.value)}
            aria-label="Invite expiration"
            className="rounded-lg border border-line bg-obsidian px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
          >
            <option value="1">Expires in 1 day</option>
            <option value="7">Expires in 7 days</option>
            <option value="30">Expires in 30 days</option>
            <option value="never">No expiry</option>
          </select>
          <button
            type="submit"
            disabled={creatingInvite}
            className="inline-flex shrink-0 items-center justify-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-fg transition-colors hover:bg-accent-hover disabled:opacity-50"
          >
            {creatingInvite && <Loader2 className="h-4 w-4 animate-spin" />}
            Generate Link
          </button>
        </form>

        {createdInvite && (
          <div className="mt-4 rounded-xl border border-accent/40 bg-accent-soft p-3.5">
            <p className="text-xs font-medium text-accent-hover">
              Copy this link now — for security, the raw token is only shown once.
            </p>
            <div className="mt-2 flex items-center gap-2">
              <input
                type="text"
                readOnly
                value={formatInviteUrl(createdInvite.invitePath)}
                onFocus={(e) => e.currentTarget.select()}
                className="min-w-0 flex-1 rounded-lg border border-line bg-obsidian px-3 py-1.5 font-mono text-xs text-ink focus:outline-none"
              />
              <button
                type="button"
                onClick={() => void handleCopyInvite()}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-fg hover:bg-accent-hover"
              >
                {copied ? <Check className="h-3.5 w-3.5" /> : <Copy className="h-3.5 w-3.5" />}
                {copied ? 'Copied' : 'Copy'}
              </button>
            </div>
          </div>
        )}

        {invites.length > 0 && (
          <div className="mt-5 overflow-x-auto rounded-xl border border-line">
            <table className="w-full text-left text-xs">
              <thead className="border-b border-line bg-obsidian/70 text-ink-subtle">
                <tr>
                  <th className="px-3.5 py-2.5 font-medium">Label</th>
                  <th className="px-3.5 py-2.5 font-medium">Status</th>
                  <th className="px-3.5 py-2.5 font-medium">Expires</th>
                  <th className="px-3.5 py-2.5 text-right font-medium">Action</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line bg-obsidian/30">
                {invites.map((inv) => {
                  const isUsed = inv.usedByUserId !== null;
                  const isExpired = !isUsed && inv.expiresAt !== null && inv.expiresAt <= Date.now();
                  return (
                    <tr key={inv.id}>
                      <td className="px-3.5 py-2.5 font-medium text-ink">
                        {inv.label || <span className="text-ink-subtle">Untitled</span>}
                      </td>
                      <td className="px-3.5 py-2.5">
                        {isUsed ? (
                          <span className="rounded-md bg-emerald-500/15 px-2 py-0.5 text-[11px] font-medium text-emerald-300">
                            Used{inv.usedByUsername ? ` by @${inv.usedByUsername}` : ''}
                          </span>
                        ) : isExpired ? (
                          <span className="rounded-md bg-zinc-500/15 px-2 py-0.5 text-[11px] font-medium text-ink-subtle">
                            Expired
                          </span>
                        ) : (
                          <span className="rounded-md bg-accent-soft px-2 py-0.5 text-[11px] font-medium text-accent-hover">
                            Active
                          </span>
                        )}
                      </td>
                      <td className="px-3.5 py-2.5 text-ink-muted">{formatDateShort(inv.expiresAt)}</td>
                      <td className="px-3.5 py-2.5 text-right">
                        <button
                          type="button"
                          onClick={() => void handleRevokeInvite(inv.id)}
                          className="rounded px-2 py-1 text-[11px] font-medium text-ink-muted transition-colors hover:bg-red-500/10 hover:text-red-300"
                        >
                          {isUsed ? 'Delete' : 'Revoke'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <FolderBrowserModal
        open={browserOpen}
        onClose={() => setBrowserOpen(false)}
        onCreated={() => void loadLibraries()}
      />
    </div>
  );
}
