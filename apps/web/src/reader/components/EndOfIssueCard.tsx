import { ArrowLeft, ArrowRight, CheckCircle2, RotateCcw } from 'lucide-react';
import { Link } from 'react-router-dom';
import { formatIssueNumber } from '../../lib/api';

interface EndOfIssueCardProps {
  issueTitle: string;
  issueNumberText: string | null;
  seriesId: string;
  seriesTitle: string;
  nextIssueId: string | null;
  onDismiss: () => void;
  onRestart: () => void;
}

export function EndOfIssueCard({
  issueTitle,
  issueNumberText,
  seriesId,
  seriesTitle,
  nextIssueId,
  onDismiss,
  onRestart,
}: EndOfIssueCardProps) {
  const num = formatIssueNumber(issueNumberText);

  return (
    <div
      className="fixed inset-0 z-40 flex items-center justify-center bg-black/80 p-4 backdrop-blur-md"
      role="dialog"
      aria-modal="true"
      aria-labelledby="end-of-issue-title"
      onClick={onDismiss}
    >
      <div
        className="w-full max-w-md rounded-2xl border border-line bg-card p-6 text-center shadow-2xl sm:p-8"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mx-auto flex h-12 w-12 items-center justify-center rounded-full bg-emerald-500/15 text-emerald-400 ring-1 ring-emerald-500/30">
          <CheckCircle2 className="h-6 w-6" />
        </div>

        <p className="mt-4 text-xs font-semibold tracking-wider text-emerald-400 uppercase">
          Issue Completed
        </p>
        <h2 id="end-of-issue-title" className="mt-1.5 text-xl font-semibold tracking-tight text-ink">
          Finished {issueTitle}
          {num ? <span className="ml-1.5 text-accent-hover">{num}</span> : null}
        </h2>
        <p className="mt-1 text-sm text-ink-muted">{seriesTitle}</p>

        <div className="mt-6 flex flex-col gap-2.5">
          {nextIssueId && (
            <Link
              to={`/read/${encodeURIComponent(nextIssueId)}`}
              className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-white transition-colors hover:bg-accent-hover"
            >
              Next Issue
              <ArrowRight className="h-4 w-4" />
            </Link>
          )}

          <Link
            to={`/series/${encodeURIComponent(seriesId)}`}
            className={`inline-flex w-full items-center justify-center gap-2 rounded-xl px-4 py-3 text-sm font-semibold transition-colors ${
              nextIssueId
                ? 'border border-line bg-obsidian text-ink hover:bg-card-hover'
                : 'bg-accent text-white hover:bg-accent-hover'
            }`}
          >
            <ArrowLeft className="h-4 w-4" />
            Back to Series
          </Link>

          <div className="mt-1 flex items-center justify-center gap-4">
            <button
              type="button"
              onClick={onDismiss}
              className="text-xs font-medium text-ink-muted transition-colors hover:text-ink"
            >
              Stay on last page
            </button>
            <span className="text-line-strong">·</span>
            <button
              type="button"
              onClick={onRestart}
              className="inline-flex items-center gap-1 text-xs font-medium text-ink-muted transition-colors hover:text-ink"
            >
              <RotateCcw className="h-3 w-3" />
              Read again
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
