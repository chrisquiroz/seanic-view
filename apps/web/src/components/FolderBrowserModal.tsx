import {
  ArrowUp,
  Check,
  ChevronRight,
  Folder,
  HardDrive,
  Loader2,
  X,
} from 'lucide-react';
import { useCallback, useEffect, useMemo, useState } from 'react';
import type { BrowseResponse, MediaType } from '@seanic-view/shared';
import { api, ApiError } from '../lib/api';

interface FolderBrowserModalProps {
  open: boolean;
  onClose: () => void;
  onCreated: () => void;
}

const MEDIA_OPTIONS: Array<{ value: MediaType; label: string; hint: string }> = [
  { value: 'COMIC', label: 'Comics', hint: 'Single issues, trades, graphic novels' },
  { value: 'STRIP', label: 'Comic Strips', hint: 'Newspaper strips, collections' },
  { value: 'MAGAZINE', label: 'Magazines', hint: 'Periodicals, PDFs, gaming mags' },
];

function extractFolderDisplayName(folderPath: string): string {
  const cleaned = folderPath.replace(/[\\/]+$/, '');
  const parts = cleaned.split(/[\\/]/).filter(Boolean);
  if (parts.length === 0) return 'Library';
  if (parts.length === 1 && /^[a-zA-Z]:$/.test(parts[0]!)) {
    return `Drive ${parts[0]!.slice(0, 1).toUpperCase()}`;
  }
  return parts[parts.length - 1]!;
}

function buildBreadcrumbs(currentPath: string | null): Array<{ label: string; path: string | null }> {
  const crumbs: Array<{ label: string; path: string | null }> = [{ label: 'Drives', path: null }];
  if (!currentPath) return crumbs;

  // Windows path e.g. D:\Media\Comics
  const winDrive = /^([a-zA-Z]:\\)(.*)$/.exec(currentPath);
  if (winDrive) {
    const root = winDrive[1]!;
    crumbs.push({ label: root.slice(0, 2), path: root });
    const rest = winDrive[2]!.split('\\').filter(Boolean);
    let acc = root;
    for (const segment of rest) {
      acc = acc.endsWith('\\') ? `${acc}${segment}` : `${acc}\\${segment}`;
      crumbs.push({ label: segment, path: acc });
    }
    return crumbs;
  }

  // Fallback POSIX path
  const parts = currentPath.split('/').filter(Boolean);
  let acc = '';
  for (const segment of parts) {
    acc = `${acc}/${segment}`;
    crumbs.push({ label: segment, path: acc });
  }
  return crumbs;
}

export function FolderBrowserModal({ open, onClose, onCreated }: FolderBrowserModalProps) {
  const [browse, setBrowse] = useState<BrowseResponse | null>(null);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const [selectedPath, setSelectedPath] = useState<string | null>(null);
  const [name, setName] = useState('');
  const [nameEdited, setNameEdited] = useState(false);
  const [mediaType, setMediaType] = useState<MediaType>('COMIC');
  const [saving, setSaving] = useState(false);

  const loadPath = useCallback(async (targetPath: string | null) => {
    setLoading(true);
    setError(null);
    try {
      const data = await api.admin.browseFs(targetPath);
      setBrowse(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to browse folder');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    setSelectedPath(null);
    setName('');
    setNameEdited(false);
    setMediaType('COMIC');
    setError(null);
    void loadPath(null);
  }, [open, loadPath]);

  const breadcrumbs = useMemo(() => buildBreadcrumbs(browse?.currentPath ?? null), [browse?.currentPath]);

  if (!open) return null;

  const handleSelectCurrent = () => {
    if (!browse?.currentPath) return;
    setSelectedPath(browse.currentPath);
    if (!nameEdited || !name.trim()) {
      setName(extractFolderDisplayName(browse.currentPath));
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const chosen = selectedPath ?? browse?.currentPath;
    if (!chosen) {
      setError('Navigate into a folder and click "Select This Folder" first.');
      return;
    }
    const finalName = name.trim() || extractFolderDisplayName(chosen);

    setSaving(true);
    setError(null);
    try {
      await api.admin.createLibrary({ name: finalName, path: chosen, mediaType });
      onCreated();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to add library root');
    } finally {
      setSaving(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="folder-browser-title"
    >
      <div className="sv-panel sv-panel-enter flex max-h-[90vh] w-full max-w-2xl flex-col overflow-hidden rounded-lg border border-line bg-card shadow-2xl">
        {/* Header */}
        <div className="flex items-center justify-between border-b border-line px-5 py-3.5">
          <div>
            <h2 id="folder-browser-title" className="font-display text-base font-semibold text-ink">
              Add Library Folder
            </h2>
            <p className="mt-0.5 text-xs text-ink-subtle">
              Browse drives on the host PC · original files stay strictly read-only
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="rounded-md p-1 text-ink-muted transition-colors hover:bg-card-hover hover:text-ink"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Navigation Toolbar */}
        <div className="flex flex-wrap items-center gap-2 border-b border-line bg-obsidian/50 px-5 py-2.5">
          <button
            type="button"
            disabled={!browse || browse.isDriveList || loading}
            onClick={() => void loadPath(browse?.parentPath ?? null)}
            className="inline-flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1.5 text-xs font-medium text-ink-muted transition-colors hover:bg-card-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-40"
          >
            <ArrowUp className="h-3.5 w-3.5" />
            Up
          </button>

          <div className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto text-xs">
            {breadcrumbs.map((crumb, idx) => (
              <div key={`${crumb.path ?? 'root'}-${idx}`} className="flex shrink-0 items-center gap-1">
                {idx > 0 && <ChevronRight className="h-3.5 w-3.5 text-ink-subtle" />}
                <button
                  type="button"
                  onClick={() => void loadPath(crumb.path)}
                  className={`rounded px-1.5 py-0.5 transition-colors hover:bg-card-hover hover:text-ink ${
                    idx === breadcrumbs.length - 1 ? 'font-medium text-ink' : 'text-ink-muted'
                  }`}
                >
                  {crumb.label}
                </button>
              </div>
            ))}
          </div>

          {browse?.currentPath && (
            <button
              type="button"
              onClick={handleSelectCurrent}
              className="inline-flex items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-accent-fg transition-colors hover:bg-accent-hover"
            >
              <Check className="h-3.5 w-3.5" />
              Select This Folder
            </button>
          )}
        </div>

        {/* Directory List */}
        <div className="min-h-[220px] flex-1 overflow-y-auto px-3 py-2">
          {loading ? (
            <div className="flex h-48 items-center justify-center gap-2 text-sm text-ink-muted">
              <Loader2 className="h-4 w-4 animate-spin text-accent" />
              Reading folder…
            </div>
          ) : browse && browse.entries.length > 0 ? (
            <ul className="divide-y divide-line/50">
              {browse.entries.map((entry) => (
                <li key={entry.path}>
                  <button
                    type="button"
                    onClick={() => void loadPath(entry.path)}
                    className="flex w-full items-center gap-3 rounded-lg px-3 py-2.5 text-left text-sm text-ink transition-colors hover:bg-card-hover"
                  >
                    {entry.isDrive ? (
                      <HardDrive className="h-4 w-4 shrink-0 text-accent" />
                    ) : (
                      <Folder className="h-4 w-4 shrink-0 text-ink-muted" />
                    )}
                    <span className="truncate">{entry.name}</span>
                  </button>
                </li>
              ))}
            </ul>
          ) : (
            <div className="flex h-48 flex-col items-center justify-center gap-1 text-center text-sm text-ink-muted">
              <Folder className="h-7 w-7 text-ink-subtle/60" />
              <p>No subfolders here</p>
              {browse && browse.supportedFileCount > 0 && (
                <p className="text-xs text-accent-hover">
                  {browse.supportedFileCount} supported comic/PDF file
                  {browse.supportedFileCount === 1 ? '' : 's'} found in this folder
                </p>
              )}
            </div>
          )}
        </div>

        {browse && !browse.isDriveList && (
          <div className="flex items-center justify-between border-t border-line/70 bg-obsidian/40 px-5 py-1.5 text-[11px] text-ink-subtle">
            <span className="truncate font-mono">{browse.currentPath}</span>
            <span className="ml-3 shrink-0">
              {browse.supportedFileCount} direct file{browse.supportedFileCount === 1 ? '' : 's'}
            </span>
          </div>
        )}

        {/* Selection Form */}
        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4 border-t border-line bg-card-elevated px-5 py-4">
          {error && (
            <div className="rounded-lg border border-red-500/30 bg-red-500/10 px-3 py-2 text-xs text-red-300">
              {error}
            </div>
          )}

          <div>
            <label className="block text-xs font-medium text-ink-muted">Selected Folder</label>
            <div className="mt-1 truncate rounded-lg border border-line bg-obsidian px-3 py-2 font-mono text-xs text-ink">
              {selectedPath ?? (
                <span className="font-sans text-ink-subtle">
                  {browse?.currentPath
                    ? `Click "Select This Folder" to pick ${browse.currentPath}`
                    : 'Choose a drive and folder above'}
                </span>
              )}
            </div>
          </div>

          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label htmlFor="lib-name" className="block text-xs font-medium text-ink-muted">
                Display Name
              </label>
              <input
                id="lib-name"
                type="text"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  setNameEdited(true);
                }}
                placeholder="e.g. Comics"
                required
                className="mt-1 w-full rounded-lg border border-line bg-obsidian px-3 py-2 text-sm text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
              />
            </div>

            <div>
              <label htmlFor="lib-type" className="block text-xs font-medium text-ink-muted">
                Media Type
              </label>
              <select
                id="lib-type"
                value={mediaType}
                onChange={(e) => setMediaType(e.target.value as MediaType)}
                className="mt-1 w-full rounded-lg border border-line bg-obsidian px-3 py-2 text-sm text-ink focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
              >
                {MEDIA_OPTIONS.map((opt) => (
                  <option key={opt.value} value={opt.value}>
                    {opt.label}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="rounded-lg border border-line bg-card px-4 py-2 text-sm font-medium text-ink-muted transition-colors hover:bg-card-hover hover:text-ink"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={saving || !selectedPath}
              className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-medium text-accent-fg transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              {saving && <Loader2 className="h-4 w-4 animate-spin" />}
              Add Library
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
