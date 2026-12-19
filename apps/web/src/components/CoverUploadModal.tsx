import { ImagePlus, Loader2, RotateCcw, Upload, X } from 'lucide-react';
import { useEffect, useRef, useState, type DragEvent } from 'react';
import { ApiError } from '../lib/api';
import { CoverImage } from './CoverImage';

const MAX_FILE_BYTES = 8 * 1024 * 1024;
const ALLOWED_MIME = new Set(['image/jpeg', 'image/png', 'image/webp']);

interface CoverUploadModalProps {
  open: boolean;
  title: string;
  subtitle?: string;
  currentCustomCoverUrl?: string | null;
  fallbackIssueId?: string | null;
  onUpload: (dataUrl: string) => Promise<void>;
  onReset?: () => Promise<void>;
  onClose: () => void;
}

export function CoverUploadModal({
  open,
  title,
  subtitle,
  currentCustomCoverUrl,
  fallbackIssueId = null,
  onUpload,
  onReset,
  onClose,
}: CoverUploadModalProps) {
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [previewDataUrl, setPreviewDataUrl] = useState<string | null>(null);
  const [fileName, setFileName] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [saving, setSaving] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!open) return;
    setPreviewDataUrl(null);
    setFileName(null);
    setDragActive(false);
    setError(null);
  }, [open, title]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving && !resetting) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, saving, resetting, onClose]);

  if (!open) return null;

  const busy = saving || resetting;

  const handleFile = (file: File | null | undefined) => {
    if (!file) return;
    setError(null);
    if (!ALLOWED_MIME.has(file.type)) {
      setError('Please choose a JPEG, PNG, or WebP image file.');
      return;
    }
    if (file.size > MAX_FILE_BYTES) {
      setError('Image must be 8 MB or smaller.');
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setPreviewDataUrl(reader.result);
        setFileName(file.name);
      } else {
        setError('Could not read the selected image file.');
      }
    };
    reader.onerror = () => {
      setError('Could not read the selected image file.');
    };
    reader.readAsDataURL(file);
  };

  const handleDrop = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (busy) return;
    handleFile(e.dataTransfer.files?.[0]);
  };

  const handleSave = async () => {
    if (!previewDataUrl || busy) return;
    setSaving(true);
    setError(null);
    try {
      await onUpload(previewDataUrl);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to upload custom cover');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = async () => {
    if (!onReset || busy) return;
    setResetting(true);
    setError(null);
    try {
      await onReset();
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Failed to reset custom cover');
    } finally {
      setResetting(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-xs"
      onClick={() => !busy && onClose()}
      role="dialog"
      aria-modal="true"
      aria-label={`Change cover for ${title}`}
    >
      <div
        className="w-full max-w-lg overflow-hidden rounded-2xl border border-line bg-card shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line px-5 py-4">
          <div className="min-w-0">
            <h2 className="truncate text-base font-semibold text-ink">Change Cover Art</h2>
            <p className="truncate text-xs text-ink-muted">
              {subtitle ? `${title} · ${subtitle}` : title}
            </p>
          </div>
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            aria-label="Close modal"
            className="rounded-lg p-1.5 text-ink-muted hover:bg-card-hover hover:text-ink disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-4 p-5">
          {error && (
            <div className="rounded-xl border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-400">
              {error}
            </div>
          )}

          <div className="grid gap-4 sm:grid-cols-[144px_1fr]">
            {/* Live 2:3 preview */}
            <div className="mx-auto w-36 shrink-0">
              <div className="aspect-[2/3] overflow-hidden rounded-xl border border-line bg-obsidian shadow-lg">
                {previewDataUrl ? (
                  <img
                    src={previewDataUrl}
                    alt="Selected cover preview"
                    className="h-full w-full object-cover"
                  />
                ) : (
                  <CoverImage
                    issueId={fallbackIssueId}
                    src={currentCustomCoverUrl}
                    alt={title}
                  />
                )}
              </div>
              <p className="mt-1.5 text-center text-[11px] text-ink-subtle">
                {previewDataUrl
                  ? 'New cover preview'
                  : currentCustomCoverUrl
                    ? 'Current custom cover'
                    : 'Default archive cover'}
              </p>
            </div>

            {/* Drop zone & picker */}
            <div className="flex flex-col justify-between gap-3">
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  setDragActive(true);
                }}
                onDragLeave={() => setDragActive(false)}
                onDrop={handleDrop}
                onClick={() => !busy && inputRef.current?.click()}
                className={`flex flex-1 cursor-pointer flex-col items-center justify-center rounded-xl border-2 border-dashed px-4 py-6 text-center transition-colors ${
                  dragActive
                    ? 'border-accent bg-accent-soft/50'
                    : 'border-line bg-obsidian/60 hover:border-accent/60 hover:bg-card-hover/50'
                }`}
              >
                <ImagePlus className="mb-2 h-7 w-7 text-accent-text" />
                <p className="text-xs font-semibold text-ink">
                  {fileName ? fileName : 'Drop an image here or click to browse'}
                </p>
                <p className="mt-1 text-[11px] text-ink-subtle">
                  JPEG, PNG, or WebP up to 8 MB. Converted to crisp 600px WebP without modifying your
                  original archives.
                </p>
                <input
                  ref={inputRef}
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  onChange={(e) => handleFile(e.target.files?.[0])}
                  className="hidden"
                />
              </div>

              {currentCustomCoverUrl && onReset && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleReset()}
                  className="inline-flex items-center justify-center gap-1.5 rounded-xl border border-line bg-obsidian px-3 py-2 text-xs font-medium text-ink-muted transition-colors hover:border-red-500/40 hover:text-red-400 disabled:opacity-50"
                >
                  {resetting ? (
                    <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  ) : (
                    <RotateCcw className="h-3.5 w-3.5" />
                  )}
                  Reset to Default Cover
                </button>
              )}
            </div>
          </div>
        </div>

        <div className="flex items-center justify-end gap-2 border-t border-line bg-obsidian/50 px-5 py-3.5">
          <button
            type="button"
            disabled={busy}
            onClick={onClose}
            className="rounded-xl border border-line bg-card px-4 py-2 text-xs font-medium text-ink-muted hover:text-ink disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={!previewDataUrl || busy}
            onClick={() => void handleSave()}
            className="inline-flex items-center gap-1.5 rounded-xl bg-accent px-4 py-2 text-xs font-semibold text-accent-fg shadow-sm transition-colors hover:bg-accent-hover disabled:opacity-50"
          >
            {saving ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Upload className="h-3.5 w-3.5" />}
            Save Cover
          </button>
        </div>
      </div>
    </div>
  );
}
