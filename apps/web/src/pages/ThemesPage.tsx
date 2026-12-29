import { Check, Loader2, Moon, Sun } from 'lucide-react';
import { useState, type CSSProperties } from 'react';
import type { ThemeId } from '@seanic-view/shared';
import { ThemeMiniPreview } from '../components/ThemeMiniPreview';
import { useAuth } from '../context/AuthContext';
import { api, ApiError } from '../lib/api';
import { applyThemeToDocument, getThemeDefinition, THEMES } from '../themes';

type ToneFilter = 'all' | 'dark' | 'light';

export function ThemesPage() {
  const { user, setUser } = useAuth();
  const [toneFilter, setToneFilter] = useState<ToneFilter>('all');
  const [savingThemeId, setSavingThemeId] = useState<ThemeId | null>(null);
  const [themeError, setThemeError] = useState<string | null>(null);

  if (!user) return null;

  const activeTheme = getThemeDefinition(user.themeId);
  const darkCount = THEMES.filter((t) => !t.isLight).length;
  const lightCount = THEMES.filter((t) => t.isLight).length;

  const visibleThemes = THEMES.filter((t) => {
    if (toneFilter === 'dark') return !t.isLight;
    if (toneFilter === 'light') return t.isLight;
    return true;
  });

  const handleSelectTheme = async (themeId: ThemeId) => {
    if (themeId === user.themeId || savingThemeId) return;
    const previousUser = user;
    setThemeError(null);
    setSavingThemeId(themeId);

    applyThemeToDocument(themeId, true);
    setUser({ ...user, themeId });

    try {
      const { user: updated } = await api.account.updateTheme(themeId);
      setUser(updated);
    } catch (err) {
      applyThemeToDocument(previousUser.themeId, true);
      setUser(previousUser);
      setThemeError(err instanceof ApiError ? err.message : 'Unable to save theme preference');
    } finally {
      setSavingThemeId(null);
    }
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-wrap items-baseline justify-between gap-3 border-b border-line/70 pb-4">
        <div className="flex flex-wrap items-baseline gap-2.5">
          <h1 className="font-display text-2xl font-semibold tracking-tight text-ink sm:text-[26px]">
            Themes
          </h1>
          <span className="text-xs tabular-nums text-ink-subtle">
            {THEMES.length} tactile palettes · Active: <strong className="text-ink">{activeTheme.name}</strong>
          </span>
        </div>

        <div className="flex flex-wrap items-center gap-3">
          <span className="hidden text-[11px] text-ink-subtle sm:inline">
            Reader stage stays dark-room independent
          </span>
          <div className="inline-flex rounded-md border border-line bg-card p-0.5" role="group" aria-label="Filter themes">
            {(
              [
                { id: 'all', label: `All (${THEMES.length})` },
                { id: 'dark', label: `Dark (${darkCount})` },
                { id: 'light', label: `Light (${lightCount})` },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => setToneFilter(opt.id)}
                className={`rounded-sm px-2.5 py-1 text-xs font-medium tabular-nums transition-colors ${
                  toneFilter === opt.id
                    ? 'bg-card-hover text-ink'
                    : 'text-ink-muted hover:text-ink'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>
      </div>

      {themeError && (
        <div className="rounded-md border border-red-500/30 bg-red-500/10 px-3.5 py-2.5 text-xs text-red-300">
          {themeError}
        </div>
      )}

      {/* 4×3 Theme Gallery */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {visibleThemes.map((theme, idx) => {
          const isActive = user.themeId === theme.id;
          const isSaving = savingThemeId === theme.id;
          const staggerStyle = { '--sv-stagger': `${Math.min(idx, 11) * 20}ms` } as CSSProperties;
          return (
            <button
              key={theme.id}
              type="button"
              disabled={savingThemeId !== null}
              onClick={() => void handleSelectTheme(theme.id)}
              aria-pressed={isActive}
              style={staggerStyle}
              className={`sv-panel sv-card-enter group flex flex-col rounded-lg border p-3 text-left transition-all active:scale-[0.985] disabled:cursor-wait ${
                isActive
                  ? 'border-accent bg-accent-soft/45 ring-1 ring-accent'
                  : 'border-line bg-card hover:border-line-strong hover:bg-card-hover/60'
              }`}
            >
              <ThemeMiniPreview theme={theme} />

              <div className="mt-3 flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-1.5">
                    <span className="font-display text-sm font-semibold text-ink">
                      {theme.name}
                    </span>
                    <span className="inline-flex items-center gap-0.5 rounded-sm bg-obsidian px-1.5 py-0.5 text-[10px] font-medium text-ink-muted ring-1 ring-line">
                      {theme.isLight ? <Sun className="h-2.5 w-2.5" /> : <Moon className="h-2.5 w-2.5" />}
                      {theme.isLight ? 'Light' : 'Dark'}
                    </span>
                  </div>
                  <p className="mt-0.5 text-[11px] font-medium text-ink-subtle">
                    {theme.tagline} · <span className="text-ink-muted">{theme.material}</span>
                  </p>
                </div>

                {isSaving ? (
                  <span className="inline-flex shrink-0 items-center gap-1 rounded-sm bg-accent px-1.5 py-0.5 text-[10px] font-semibold text-accent-fg">
                    <Loader2 className="h-2.5 w-2.5 animate-spin" />
                    Saving
                  </span>
                ) : isActive ? (
                  <span className="sv-pop inline-flex shrink-0 items-center gap-1 rounded-sm bg-accent px-1.5 py-0.5 text-[10px] font-semibold text-accent-fg">
                    <Check className="h-2.5 w-2.5" />
                    Active
                  </span>
                ) : null}
              </div>

              <p className="mt-1.5 text-xs leading-relaxed text-ink-muted">{theme.description}</p>
            </button>
          );
        })}
      </div>
    </div>
  );
}
