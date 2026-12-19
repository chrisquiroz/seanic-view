import { AlertCircle, CheckCircle2, Clock, Download, X } from 'lucide-react';
import { useOffline } from '../offline';

interface DownloadIssueButtonProps {
  issueId: string;
  listId?: string | null;
  className?: string;
}

export function DownloadIssueButton({ issueId, listId, className = '' }: DownloadIssueButtonProps) {
  const {
    isOnline,
    downloadedMap,
    activeTasks,
    downloadIssue,
    cancelDownload,
    dismissTaskError,
  } = useOffline();

  const downloaded = downloadedMap.get(issueId);
  const task = activeTasks[issueId];

  if (downloaded) {
    return (
      <span
        title="Downloaded for offline reading"
        aria-label="Downloaded for offline reading"
        className={`inline-flex items-center justify-center rounded-md p-1 text-emerald-400 ${className}`}
      >
        <CheckCircle2 className="h-3.5 w-3.5" />
      </span>
    );
  }

  if (task?.status === 'downloading') {
    const pct =
      task.totalPages > 0 ? Math.min(100, Math.round((task.completedPages / task.totalPages) * 100)) : 0;
    const radius = 6;
    const circumference = 2 * Math.PI * radius;
    const offset = circumference - (pct / 100) * circumference;

    return (
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          cancelDownload(issueId);
        }}
        title={`Downloading ${task.completedPages}/${task.totalPages || '?'} — click to cancel`}
        aria-label={`Cancel download (${pct}%)`}
        className={`group/dl relative inline-flex h-6 w-6 items-center justify-center rounded-md text-accent-text hover:bg-red-500/10 hover:text-red-300 ${className}`}
      >
        <svg className="h-4 w-4 -rotate-90 group-hover/dl:opacity-20" viewBox="0 0 16 16" aria-hidden="true">
          <circle
            cx="8"
            cy="8"
            r={radius}
            fill="none"
            stroke="currentColor"
            strokeOpacity="0.25"
            strokeWidth="2"
          />
          <circle
            cx="8"
            cy="8"
            r={radius}
            fill="none"
            stroke="currentColor"
            strokeWidth="2"
            strokeDasharray={circumference}
            strokeDashoffset={offset}
            strokeLinecap="round"
          />
        </svg>
        <X className="absolute h-2.5 w-2.5 opacity-0 group-hover/dl:opacity-100" />
      </button>
    );
  }

  if (task?.status === 'queued') {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          cancelDownload(issueId);
        }}
        title="Queued for download — click to cancel"
        aria-label="Cancel queued download"
        className={`inline-flex items-center justify-center rounded-md p-1 text-ink-subtle hover:bg-card-hover hover:text-red-300 ${className}`}
      >
        <Clock className="h-3.5 w-3.5" />
      </button>
    );
  }

  if (task?.status === 'error') {
    return (
      <button
        type="button"
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          dismissTaskError(issueId);
          if (isOnline) downloadIssue(issueId, { listId });
        }}
        title={`${task.error ?? 'Download failed'} — click to retry`}
        aria-label="Download failed, click to retry"
        className={`inline-flex items-center justify-center rounded-md p-1 text-red-400 hover:bg-red-500/10 ${className}`}
      >
        <AlertCircle className="h-3.5 w-3.5" />
      </button>
    );
  }

  return (
    <button
      type="button"
      disabled={!isOnline}
      onClick={(e) => {
        e.preventDefault();
        e.stopPropagation();
        downloadIssue(issueId, { listId });
      }}
      title={isOnline ? 'Download for offline reading' : 'Connect to download'}
      aria-label="Download for offline reading"
      className={`inline-flex items-center justify-center rounded-md p-1 text-ink-subtle transition-colors hover:bg-card-hover hover:text-ink disabled:cursor-not-allowed disabled:opacity-35 ${className}`}
    >
      <Download className="h-3.5 w-3.5" />
    </button>
  );
}
