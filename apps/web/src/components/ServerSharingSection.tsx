import { Check, Copy, Globe, Loader2, Trash2, Wifi } from 'lucide-react';
import { useEffect, useState } from 'react';
import type { AdminServerInfoResponse } from '@seanic-view/shared';
import { api, ApiError } from '../lib/api';

interface ServerSharingSectionProps {
  onPublicBaseUrlChange?: (url: string | null) => void;
}

export function ServerSharingSection({ onPublicBaseUrlChange }: ServerSharingSectionProps) {
  const [info, setInfo] = useState<AdminServerInfoResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [draftUrl, setDraftUrl] = useState('');
  const [saving, setSaving] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState<string | null>(null);
  const [message, setMessage] = useState<{ kind: 'ok' | 'err'; text: string } | null>(null);

  useEffect(() => {
    let active = true;
    api.admin.server
      .getInfo()
      .then((res) => {
        if (!active) return;
        setInfo(res);
        setDraftUrl(res.publicBaseUrl ?? '');
        onPublicBaseUrlChange?.(res.publicBaseUrl);
      })
      .catch(() => undefined)
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [onPublicBaseUrlChange]);

  const handleCopy = async (value: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedUrl(value);
      setTimeout(() => setCopiedUrl((prev) => (prev === value ? null : prev)), 1800);
    } catch {
      // Ignore clipboard permission denial
    }
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setMessage(null);
    try {
      const trimmed = draftUrl.trim();
      const updated = await api.admin.server.updateSettings(
        trimmed ? { publicBaseUrl: trimmed } : { clearPublicBaseUrl: true }
      );
      setInfo(updated);
      setDraftUrl(updated.publicBaseUrl ?? '');
      onPublicBaseUrlChange?.(updated.publicBaseUrl);
      setMessage({
        kind: 'ok',
        text: updated.publicBaseUrl
          ? `Saved ${updated.publicBaseUrl} — new and copied invite links will use it automatically.`
          : 'Cleared Public Base URL. Invite links will use the current browser origin.',
      });
    } catch (err) {
      setMessage({
        kind: 'err',
        text: err instanceof ApiError ? err.message : 'Unable to save Public Base URL.',
      });
    } finally {
      setSaving(false);
    }
  };

  const handleClear = async () => {
    setSaving(true);
    setMessage(null);
    try {
      const updated = await api.admin.server.updateSettings({ clearPublicBaseUrl: true });
      setInfo(updated);
      setDraftUrl('');
      onPublicBaseUrlChange?.(null);
      setMessage({ kind: 'ok', text: 'Cleared Public Base URL.' });
    } catch (err) {
      setMessage({
        kind: 'err',
        text: err instanceof ApiError ? err.message : 'Unable to clear Public Base URL.',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <section className="rounded-2xl border border-line bg-card p-5 sm:p-6">
      <div className="flex items-start gap-3">
        <div className="mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-accent-soft text-accent-text ring-1 ring-accent/25">
          <Globe className="h-4 w-4" />
        </div>
        <div>
          <h2 className="text-base font-semibold text-ink">Remote Sharing &amp; Server Info</h2>
          <p className="mt-0.5 text-xs text-ink-muted">
            Access on home Wi-Fi or share securely over HTTPS with Tailscale Funnel (
            <code className="rounded bg-obsidian px-1.5 py-0.5 font-mono text-[11px] ring-1 ring-line">
              tailscale funnel --bg {info?.port ?? 3456}
            </code>
            ).
          </p>
        </div>
      </div>

      {loading ? (
        <div className="mt-4 flex items-center gap-2 text-xs text-ink-muted">
          <Loader2 className="h-3.5 w-3.5 animate-spin text-accent" />
          Detecting local addresses…
        </div>
      ) : (
        <div className="mt-5 grid gap-5 lg:grid-cols-2">
          {/* Detected LAN URLs */}
          <div className="space-y-2 rounded-xl border border-line bg-obsidian/60 p-4">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-ink">
              <Wifi className="h-3.5 w-3.5 text-emerald-400" />
              Local Network (Wi-Fi)
            </div>
            {info && info.lanUrls.length > 0 ? (
              <ul className="space-y-1.5">
                {info.lanUrls.map((url) => (
                  <li key={url} className="flex items-center justify-between gap-2">
                    <code className="min-w-0 truncate rounded-lg border border-line bg-card px-2.5 py-1 font-mono text-xs text-ink">
                      {url}
                    </code>
                    <button
                      type="button"
                      onClick={() => void handleCopy(url)}
                      className="inline-flex shrink-0 items-center gap-1 rounded-lg border border-line bg-card px-2.5 py-1 text-[11px] font-medium text-ink-muted hover:bg-card-hover hover:text-ink"
                    >
                      {copiedUrl === url ? (
                        <>
                          <Check className="h-3 w-3 text-emerald-400" />
                          Copied
                        </>
                      ) : (
                        <>
                          <Copy className="h-3 w-3" />
                          Copy
                        </>
                      )}
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-xs text-ink-subtle">
                No LAN IPv4 address detected. Open{' '}
                <code className="font-mono text-ink">http://localhost:{info?.port ?? 3456}</code> on
                this machine.
              </p>
            )}
            <p className="pt-1 text-[11px] text-ink-subtle">
              Note: Installing as a PWA on mobile requires HTTPS (such as Tailscale Funnel).
            </p>
          </div>

          {/* Public Base URL */}
          <form onSubmit={(e) => void handleSave(e)} className="space-y-2.5 rounded-xl border border-line bg-obsidian/60 p-4">
            <label htmlFor="public-base-url" className="block text-xs font-semibold text-ink">
              Public Base URL <span className="font-normal text-ink-subtle">(optional)</span>
            </label>
            <p className="text-[11px] text-ink-muted">
              When set, Admin invite links automatically copy with this HTTPS origin (any trailing
              slash or path is stripped).
            </p>
            <div className="flex flex-wrap items-center gap-2 pt-0.5">
              <input
                id="public-base-url"
                type="url"
                value={draftUrl}
                onChange={(e) => setDraftUrl(e.target.value)}
                placeholder="https://my-pc.tail1234.ts.net"
                className="min-w-0 flex-1 rounded-lg border border-line bg-card px-3 py-1.5 font-mono text-xs text-ink placeholder:text-ink-subtle focus:border-accent focus:outline-none"
              />
              <button
                type="submit"
                disabled={saving}
                className="inline-flex shrink-0 items-center gap-1.5 rounded-lg bg-accent px-3 py-1.5 text-xs font-semibold text-accent-fg hover:bg-accent-hover disabled:opacity-40"
              >
                {saving && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                Save
              </button>
              {info?.publicBaseUrl && (
                <button
                  type="button"
                  disabled={saving}
                  onClick={() => void handleClear()}
                  title="Clear Public Base URL"
                  className="rounded-lg border border-line bg-card p-1.5 text-ink-muted hover:border-red-500/40 hover:bg-red-500/10 hover:text-red-300 disabled:opacity-40"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
            {message && (
              <p
                className={`rounded-lg border px-2.5 py-1.5 text-[11px] ${
                  message.kind === 'ok'
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                    : 'border-red-500/30 bg-red-500/10 text-red-300'
                }`}
              >
                {message.text}
              </p>
            )}
          </form>
        </div>
      )}
    </section>
  );
}
