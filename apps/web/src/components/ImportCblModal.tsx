import { FileCode2, Globe, Loader2, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import type { ReadingListSummary } from '@seanic-view/shared';
import { api, ApiError } from '../lib/api';

const MAX_CBL_BYTES = Math.floor(4.5 * 1024 * 1024);

interface ImportCblModalProps {
  open: boolean;
  isAdmin: boolean;
  onClose: () => void;
  onImported: (list: ReadingListSummary) => void;
}

export function ImportCblModal({ open, isAdmin, onClose, onImported }: ImportCblModalProps) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [fileName, setFileName] = useState<string>('');
  const [xmlContent, setXmlContent] = useState<string>('');
  const [name, setName] = useState<string>('');
  const [description, setDescription] = useState<string>('');
  const [isSharedWithAll, setIsSharedWithAll] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setFileName('');
    setXmlContent('');
    setName('');
    setDescription('');
    setIsSharedWithAll(false);
    setDragging(false);
    setSubmitting(false);
    setError(null);
  }, [open]);

  if (!open) return null;

  const loadFile = async (file: File) => {
    setError(null);
    if (file.size === 0) {
      setError('The selected file is empty.');
      return;
    }
    if (file.size > MAX_CBL_BYTES) {
      setError('CBL file is too large (maximum 4.5 MB).');
      return;
    }
    try {
      const text = await file.text();
      setFileName(file.name);
      setXmlContent(text);
    } catch {
      setError('Unable to read the selected file.');
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!xmlContent.trim()) {
      setError('Choose a .cbl reading list file first.');
      return;
    }
    setSubmitting(true);
    setError(null);
    try {
      const { list } = await api.readingLists.importCbl({
        xml: xmlContent,
        fileName: fileName || undefined,
        name: name.trim() || undefined,
        description: description.trim() ? description.trim() : undefined,
        isSharedWithAll: isAdmin ? isSharedWithAll : false,
      });
      onImported(list);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to import .cbl file');
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm"
      role="dialog"
      aria-modal="true"
      aria-labelledby="import-cbl-title"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border border-line bg-card p-5 shadow-2xl sm:p-6"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <h2 id="import-cbl-title" className="text-lg font-semibold text-ink">
              Import Reading List (.cbl)
            </h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              Supports ComicRack and ComicBookLover XML reading orders. Missing issues are tracked so
              you can link or rematch them later.
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-ink-muted hover:bg-card-hover hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <form onSubmit={(e) => void handleSubmit(e)} className="mt-5 space-y-4">
          <input
            ref={fileInputRef}
            type="file"
            accept=".cbl,.xml,text/xml,application/xml"
            className="hidden"
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void loadFile(file);
              e.target.value = '';
            }}
          />

          <button
            type="button"
            onClick={() => fileInputRef.current?.click()}
            onDragOver={(e) => {
              e.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={(e) => {
              e.preventDefault();
              setDragging(false);
              const file = e.dataTransfer.files?.[0];
              if (file) void loadFile(file);
            }}
            className={`flex w-full flex-col items-center justify-center gap-2 rounded-xl border-2 border-dashed px-4 py-7 text-center transition-colors ${
              dragging
                ? 'border-accent bg-accent-soft'
                : fileName
                  ? 'border-emerald-500/40 bg-emerald-500/5'
                  : 'border-line bg-obsidian/60 hover:border-line-strong hover:bg-obsidian'
            }`}
          >
            {fileName ? (
              <>
                <FileCode2 className="h-7 w-7 text-emerald-400" />
                <p className="max-w-full truncate text-sm font-semibold text-ink">{fileName}</p>
                <p className="text-[11px] text-ink-muted">
                  {(xmlContent.length / 1024).toFixed(1)} KB loaded · Click or drop to replace
                </p>
              </>
            ) : (
              <>
                <Upload className="h-7 w-7 text-ink-subtle" />
                <p className="text-sm font-medium text-ink">Drop a .cbl file here, or click to browse</p>
                <p className="text-[11px] text-ink-subtle">ComicRack / ComicBookLover XML (up to 4.5 MB)</p>
              </>
            )}
          </button>

          <div>
            <label htmlFor="cbl-name" className="mb-1 block text-xs font-medium text-ink-muted">
              List Name <span className="text-ink-subtle">(optional override)</span>
            </label>
            <input
              id="cbl-name"
              type="text"
              maxLength={140}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={
                fileName
                  ? fileName.replace(/\.cbl$/i, '')
                  : 'Uses <Name> from the .cbl file by default'
              }
              className="w-full rounded-xl border border-line bg-obsidian px-3 py-2 text-sm text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none"
            />
          </div>

          <div>
            <label htmlFor="cbl-desc" className="mb-1 block text-xs font-medium text-ink-muted">
              Description <span className="text-ink-subtle">(optional)</span>
            </label>
            <textarea
              id="cbl-desc"
              rows={2}
              maxLength={500}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="e.g. Complete 2006 Marvel crossover event order"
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
                    Members can follow this read-only order while their progress stays private.
                  </p>
                </div>
              </div>
              <input
                type="checkbox"
                checked={isSharedWithAll}
                onChange={(e) => setIsSharedWithAll(e.target.checked)}
                className="h-4 w-4 accent-[var(--sv-accent)]"
              />
            </label>
          )}

          {error && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
              {error}
            </div>
          )}

          <div className="flex items-center justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              disabled={submitting}
              className="rounded-xl border border-line bg-obsidian px-4 py-2 text-xs font-semibold text-ink-muted hover:bg-card-hover hover:text-ink disabled:opacity-40"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={submitting || !xmlContent}
              className="inline-flex items-center gap-2 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-fg hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-40"
            >
              {submitting && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
              Import & Match
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}
