import {
  AlertTriangle,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Database,
  Loader2,
  Sparkles,
  Square,
  Trash2,
} from 'lucide-react';
import { useCallback, useEffect, useState } from 'react';
import type { MetadataMatchStatus, MetadataSettingsResponse } from '@seanic-view/shared';
import { api, ApiError } from '../lib/api';

const IDLE_STATUS: MetadataMatchStatus = {
  status: 'idle',
  seriesId: null,
  totalSeries: 0,
  processedSeries: 0,
  totalIssues: 0,
  processedIssues: 0,
  matchedCount: 0,
  unmatchedCount: 0,
  skippedCount: 0,
  skippedMagazines: 0,
  errorCount: 0,
  currentItem: null,
  activeProvider: null,
  rateLimitMessage: null,
  startedAt: null,
  finishedAt: null,
  recentErrors: [],
};

export function MetadataSettingsSection() {
  const [settings, setSettings] = useState<MetadataSettingsResponse | null>(null);
  const [metronToken, setMetronToken] = useState('');
  const [comicVineKey, setComicVineKey] = useState('');
  const [saving, setSaving] = useState(false);
  const [feedback, setFeedback] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);
  const [testing, setTesting] = useState<'metron' | 'comicvine' | null>(null);

  const [overwrite, setOverwrite] = useState(false);
  const [starting, setStarting] = useState(false);
  const [status, setStatus] = useState<MetadataMatchStatus>(IDLE_STATUS);
  const [showErrors, setShowErrors] = useState(false);

  const loadSettings = useCallback(async () => {
    try {
      const res = await api.admin.metadata.getSettings();
      setSettings(res);
    } catch {
      // Non-fatal
    }
  }, []);

  useEffect(() => {
    void loadSettings();
    void api.admin.metadata.getStatus().then(setStatus).catch(() => undefined);
  }, [loadSettings]);

  // Live SSE metadata match status with polling fallback
  useEffect(() => {
    let source: EventSource | null = null;
    let pollTimer: ReturnType<typeof setInterval> | null = null;

    const handleSnapshot = (next: MetadataMatchStatus) => {
      setStatus((prev) => {
        if (prev.status === 'running' && next.status !== 'running') {
          void loadSettings();
        }
        return next;
      });
    };

    try {
      source = new EventSource('/api/admin/metadata/status', { withCredentials: true });
      source.onmessage = (ev) => {
        try {
          handleSnapshot(JSON.parse(ev.data) as MetadataMatchStatus);
        } catch {}
      };
      source.onerror = () => {
        if (!pollTimer) {
          pollTimer = setInterval(() => {
            void api.admin.metadata.getStatus().then(handleSnapshot).catch(() => undefined);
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
        void api.admin.metadata.getStatus().then(handleSnapshot).catch(() => undefined);
      }, 1500);
    }

    return () => {
      source?.close();
      if (pollTimer) clearInterval(pollTimer);
    };
  }, [loadSettings]);

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!metronToken.trim() && !comicVineKey.trim()) return;
    setSaving(true);
    setFeedback(null);
    try {
      const updated = await api.admin.metadata.updateSettings({
        metronApiToken: metronToken.trim() || undefined,
        comicVineApiKey: comicVineKey.trim() || undefined,
      });
      setSettings(updated);
      setMetronToken('');
      setComicVineKey('');
      setFeedback({ kind: 'ok', text: 'API credentials saved and encrypted.' });
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof ApiError ? err.message : 'Failed to save credentials' });
    } finally {
      setSaving(false);
    }
  };

  const handleClear = async (provider: 'metron' | 'comicvine') => {
    setFeedback(null);
    try {
      const updated = await api.admin.metadata.updateSettings(
        provider === 'metron' ? { clearMetron: true } : { clearComicVine: true }
      );
      setSettings(updated);
      setFeedback({
        kind: 'ok',
        text: provider === 'metron' ? 'Metron API token cleared.' : 'Comic Vine API key cleared.',
      });
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof ApiError ? err.message : 'Failed to clear credential' });
    }
  };

  const handleTest = async (provider: 'metron' | 'comicvine') => {
    setTesting(provider);
    setFeedback(null);
    try {
      const res = await api.admin.metadata.testProvider({
        provider,
        metronApiToken: provider === 'metron' ? metronToken.trim() || undefined : undefined,
        comicVineApiKey: provider === 'comicvine' ? comicVineKey.trim() || undefined : undefined,
      });
      setFeedback({ kind: res.ok ? 'ok' : 'err', text: res.message });
      await loadSettings();
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof ApiError ? err.message : 'Connection test failed' });
    } finally {
      setTesting(null);
    }
  };

  const handleStartMatch = async () => {
    setStarting(true);
    setFeedback(null);
    try {
      const next = await api.admin.metadata.startMatch({ overwrite });
      setStatus(next);
    } catch (err) {
      setFeedback({ kind: 'err', text: err instanceof ApiError ? err.message : 'Unable to start matching' });
    } finally {
      setStarting(false);
    }
  };

  const handleCancel = async () => {
    try {
      const next = await api.admin.metadata.cancelMatch();
      setStatus(next);
    } catch {}
  };

  const isRunning = status.status === 'running';
  const hasAnyProvider = Boolean(settings?.hasMetronApiToken || settings?.hasComicVineApiKey);
  const percent =
    status.totalIssues > 0
      ? Math.min(100, Math.round((status.processedIssues / status.totalIssues) * 100))
      : isRunning
        ? 0
        : 100;

  return (
    <section className="rounded-2xl border border-line bg-card p-5 sm:p-6">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-hover ring-1 ring-accent/25">
            <Database className="h-4 w-4" />
          </div>
          <div>
            <h2 className="text-base font-semibold text-ink">Metadata Scraper</h2>
            <p className="mt-0.5 text-xs text-ink-muted">
              Waterfall order: <strong className="text-ink">ComicInfo.xml → Metron → Comic Vine</strong>.
              Magazines are automatically skipped.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          {isRunning ? (
            <button
              type="button"
              onClick={() => void handleCancel()}
              className="inline-flex items-center gap-1.5 rounded-lg border border-red-500/40 bg-red-500/15 px-3.5 py-2 text-xs font-semibold text-red-200 hover:bg-red-500/25"
            >
              <Square className="h-3.5 w-3.5 fill-current" />
              Cancel
            </button>
          ) : (
            <button
              type="button"
              disabled={!hasAnyProvider || starting}
              onClick={() => void handleStartMatch()}
              className="inline-flex items-center gap-2 rounded-lg bg-accent px-4 py-2 text-sm font-semibold text-accent-fg transition-colors hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-50"
            >
              {starting ? <Loader2 className="h-4 w-4 animate-spin" /> : <Sparkles className="h-4 w-4" />}
              Match Unmatched Comics
            </button>
          )}
        </div>
      </div>

      {feedback && (
        <div
          className={`mt-4 rounded-xl border px-3.5 py-2.5 text-xs ${
            feedback.kind === 'ok'
              ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-200'
              : 'border-red-500/30 bg-red-500/10 text-red-300'
          }`}
        >
          {feedback.text}
        </div>
      )}

      {/* Credentials Form */}
      <form onSubmit={(e) => void handleSave(e)} className="mt-5 grid gap-4 md:grid-cols-2">
        {/* Metron */}
        <div className="space-y-2.5 rounded-xl border border-line bg-obsidian/50 p-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-ink">Metron API</p>
              <p className="text-[11px] text-ink-subtle">Account → API Tokens · ≤18/min, ≤4,800/day</p>
            </div>
            {settings?.hasMetronApiToken ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 ring-1 ring-emerald-500/30">
                <CheckCircle2 className="h-3 w-3" />
                Configured
              </span>
            ) : (
              <span className="rounded-full bg-card px-2 py-0.5 text-[10px] font-medium text-ink-subtle ring-1 ring-line">
                Not set
              </span>
            )}
          </div>

          <input
            type="password"
            value={metronToken}
            onChange={(e) => setMetronToken(e.target.value)}
            placeholder={settings?.hasMetronApiToken ? '•••••••• (enter new token to replace)' : 'Paste Metron API token'}
            autoComplete="off"
            className="w-full rounded-lg border border-line bg-obsidian px-3 py-2 text-xs text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
          />

          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                disabled={testing !== null || (!metronToken.trim() && !settings?.hasMetronApiToken)}
                onClick={() => void handleTest('metron')}
                className="inline-flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1 text-[11px] font-medium text-ink hover:bg-card-hover disabled:opacity-40"
              >
                {testing === 'metron' && <Loader2 className="h-3 w-3 animate-spin" />}
                Test
              </button>
              {settings?.hasMetronApiToken && (
                <button
                  type="button"
                  onClick={() => void handleClear('metron')}
                  className="inline-flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1 text-[11px] font-medium text-ink-muted hover:border-red-500/40 hover:text-red-300"
                >
                  <Trash2 className="h-3 w-3" />
                  Clear
                </button>
              )}
            </div>
            {settings?.hasMetronApiToken && (
              <span className="text-[11px] tabular-nums text-ink-subtle">
                {settings.metronSustainedRemaining !== null
                  ? `${settings.metronSustainedRemaining.toLocaleString()} remaining`
                  : `${settings.metronDailyUsed.toLocaleString()} / ${settings.metronDailyLimit.toLocaleString()} today`}
              </span>
            )}
          </div>
        </div>

        {/* Comic Vine */}
        <div className="space-y-2.5 rounded-xl border border-line bg-obsidian/50 p-4">
          <div className="flex items-center justify-between gap-2">
            <div>
              <p className="text-sm font-semibold text-ink">Comic Vine API</p>
              <p className="text-[11px] text-ink-subtle">Fallback · ≤180/hr (non-commercial free key)</p>
            </div>
            {settings?.hasComicVineApiKey ? (
              <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-300 ring-1 ring-emerald-500/30">
                <CheckCircle2 className="h-3 w-3" />
                Configured
              </span>
            ) : (
              <span className="rounded-full bg-card px-2 py-0.5 text-[10px] font-medium text-ink-subtle ring-1 ring-line">
                Not set
              </span>
            )}
          </div>

          <input
            type="password"
            value={comicVineKey}
            onChange={(e) => setComicVineKey(e.target.value)}
            placeholder={settings?.hasComicVineApiKey ? '•••••••• (enter new key to replace)' : 'Paste Comic Vine API key'}
            autoComplete="off"
            className="w-full rounded-lg border border-line bg-obsidian px-3 py-2 text-xs text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none focus:ring-1 focus:ring-accent"
          />

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              disabled={testing !== null || (!comicVineKey.trim() && !settings?.hasComicVineApiKey)}
              onClick={() => void handleTest('comicvine')}
              className="inline-flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1 text-[11px] font-medium text-ink hover:bg-card-hover disabled:opacity-40"
            >
              {testing === 'comicvine' && <Loader2 className="h-3 w-3 animate-spin" />}
              Test
            </button>
            {settings?.hasComicVineApiKey && (
              <button
                type="button"
                onClick={() => void handleClear('comicvine')}
                className="inline-flex items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1 text-[11px] font-medium text-ink-muted hover:border-red-500/40 hover:text-red-300"
              >
                <Trash2 className="h-3 w-3" />
                Clear
              </button>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center justify-between gap-3 md:col-span-2">
          <label className="inline-flex cursor-pointer items-center gap-2 text-xs text-ink-muted">
            <input
              type="checkbox"
              checked={overwrite}
              onChange={(e) => setOverwrite(e.target.checked)}
              className="h-3.5 w-3.5 rounded accent-[var(--sv-accent)]"
            />
            Overwrite existing metadata (including ComicInfo.xml fields)
          </label>
          <button
            type="submit"
            disabled={saving || (!metronToken.trim() && !comicVineKey.trim())}
            className="inline-flex items-center gap-2 rounded-lg border border-line bg-obsidian px-4 py-1.5 text-xs font-semibold text-ink hover:bg-card-hover disabled:cursor-not-allowed disabled:opacity-40"
          >
            {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
            Save Keys
          </button>
        </div>
      </form>

      {/* Live Progress */}
      {status.status !== 'idle' && (
        <div className="mt-5 rounded-xl border border-line bg-obsidian/70 p-4">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <div className="flex items-center gap-2 font-medium">
              {isRunning ? (
                <>
                  <Loader2 className="h-4 w-4 animate-spin text-accent" />
                  <span className="text-ink">
                    Matching ({status.processedIssues} / {status.totalIssues})
                    {status.activeProvider ? ` · ${status.activeProvider === 'metron' ? 'Metron' : 'Comic Vine'}` : ''}
                  </span>
                </>
              ) : status.status === 'cancelled' ? (
                <span className="text-amber-300">Matching cancelled</span>
              ) : status.status === 'error' ? (
                <span className="inline-flex items-center gap-1.5 text-red-300">
                  <AlertTriangle className="h-4 w-4" />
                  Matching ended with an error
                </span>
              ) : (
                <span className="inline-flex items-center gap-1.5 text-emerald-300">
                  <CheckCircle2 className="h-4 w-4" />
                  Metadata matching complete
                </span>
              )}
            </div>
            <span className="font-semibold tabular-nums text-ink-muted">{percent}%</span>
          </div>

          <div className="mt-2.5 h-2 w-full overflow-hidden rounded-full bg-card-hover">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                status.status === 'error'
                  ? 'bg-red-500'
                  : status.status === 'cancelled'
                    ? 'bg-amber-500'
                    : isRunning
                      ? 'bg-accent'
                      : 'bg-emerald-500'
              }`}
              style={{ width: `${isRunning && status.totalIssues === 0 ? 12 : percent}%` }}
            />
          </div>

          <div className="mt-2.5 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ink-muted">
            <span>
              Matched: <strong className="text-ink">{status.matchedCount}</strong>
            </span>
            <span>
              Unmatched: <strong className="text-ink">{status.unmatchedCount}</strong>
            </span>
            <span>
              Skipped: <strong className="text-ink">{status.skippedCount}</strong>
            </span>
            {status.skippedMagazines > 0 && (
              <span>
                Magazines skipped: <strong className="text-ink">{status.skippedMagazines}</strong>
              </span>
            )}
            <span className={status.errorCount > 0 ? 'text-amber-300' : ''}>
              Errors: <strong>{status.errorCount}</strong>
            </span>
          </div>

          {status.rateLimitMessage && (
            <p className="mt-2 text-xs text-amber-300">{status.rateLimitMessage}</p>
          )}
          {isRunning && status.currentItem && (
            <p className="mt-1 truncate text-[11px] text-ink-subtle">{status.currentItem}</p>
          )}

          {status.recentErrors.length > 0 && (
            <div className="mt-3 border-t border-line pt-2">
              <button
                type="button"
                onClick={() => setShowErrors((v) => !v)}
                className="inline-flex items-center gap-1 text-xs font-medium text-amber-300 hover:text-amber-200"
              >
                {showErrors ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                {showErrors ? 'Hide' : 'Show'} errors ({status.recentErrors.length})
              </button>
              {showErrors && (
                <ul className="mt-2 max-h-36 space-y-1 overflow-y-auto rounded-lg bg-card p-2.5 text-[11px]">
                  {status.recentErrors.map((err, idx) => (
                    <li key={`${err.file}-${idx}`} className="text-ink-muted">
                      <span className="text-amber-200/90">{err.file}</span>: {err.message}
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      )}
    </section>
  );
}
