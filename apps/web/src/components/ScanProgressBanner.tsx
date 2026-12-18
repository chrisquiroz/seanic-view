import { AlertTriangle, CheckCircle2, ChevronDown, ChevronUp, Loader2 } from 'lucide-react';
import { useState } from 'react';
import type { ScanStatus } from '@seanic-view/shared';

export function ScanProgressBanner({ status }: { status: ScanStatus }) {
  const [showErrors, setShowErrors] = useState(false);

  if (status.status === 'idle') return null;

  const isScanning = status.status === 'scanning';
  const isError = status.status === 'error';
  const percent =
    status.totalFiles > 0 ? Math.min(100, Math.round((status.scannedFiles / status.totalFiles) * 100)) : isScanning ? 0 : 100;

  return (
    <div className="rounded-xl border border-line bg-obsidian/70 p-4">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-medium">
          {isScanning ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin text-accent" />
              <span className="text-ink">
                Scanning library… ({status.scannedFiles.toLocaleString()} / {status.totalFiles.toLocaleString()})
              </span>
            </>
          ) : isError ? (
            <>
              <AlertTriangle className="h-4 w-4 text-red-400" />
              <span className="text-red-300">Scan ended with errors</span>
            </>
          ) : (
            <>
              <CheckCircle2 className="h-4 w-4 text-emerald-400" />
              <span className="text-ink">
                Scan complete — {status.scannedFiles.toLocaleString()} file
                {status.scannedFiles === 1 ? '' : 's'} checked
              </span>
            </>
          )}
        </div>
        <span className="text-xs font-semibold tabular-nums text-ink-muted">{percent}%</span>
      </div>

      {/* Progress Bar */}
      <div className="mt-3 h-2 w-full overflow-hidden rounded-full bg-card-hover">
        <div
          className={`h-full rounded-full transition-all duration-300 ${
            isError ? 'bg-red-500' : isScanning ? 'bg-accent' : 'bg-emerald-500'
          }`}
          style={{ width: `${isScanning && status.totalFiles === 0 ? 15 : percent}%` }}
        />
      </div>

      {/* Stats */}
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-muted">
        <span>
          Added: <strong className="font-semibold text-ink">{status.addedCount}</strong>
        </span>
        <span>
          Updated: <strong className="font-semibold text-ink">{status.updatedCount}</strong>
        </span>
        <span>
          Unchanged: <strong className="font-semibold text-ink">{status.skippedCount}</strong>
        </span>
        {status.removedCount > 0 && (
          <span>
            Removed: <strong className="font-semibold text-ink">{status.removedCount}</strong>
          </span>
        )}
        <span className={status.errorCount > 0 ? 'text-amber-300' : ''}>
          Errors: <strong className="font-semibold">{status.errorCount}</strong>
        </span>
      </div>

      {isScanning && status.currentFile && (
        <p className="mt-2 truncate font-mono text-[11px] text-ink-subtle" title={status.currentFile}>
          {status.currentFile}
        </p>
      )}

      {status.recentErrors.length > 0 && (
        <div className="mt-3 border-t border-line pt-2">
          <button
            type="button"
            onClick={() => setShowErrors((v) => !v)}
            className="inline-flex items-center gap-1 text-xs font-medium text-amber-300 hover:text-amber-200"
          >
            {showErrors ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
            {showErrors ? 'Hide' : 'Show'} scan issues ({status.recentErrors.length})
          </button>
          {showErrors && (
            <ul className="mt-2 max-h-40 space-y-1 overflow-y-auto rounded-lg bg-card p-2.5 text-[11px]">
              {status.recentErrors.map((err, idx) => (
                <li key={`${err.file}-${idx}`} className="text-ink-muted">
                  <span className="font-mono text-amber-200/90">{err.file}</span>: {err.message}
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
    </div>
  );
}
