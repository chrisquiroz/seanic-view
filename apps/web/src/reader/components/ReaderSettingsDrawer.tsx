import { Check, RotateCcw, X } from 'lucide-react';
import type {
  FitMode,
  MediaType,
  ReaderPreferences,
  SpreadMode,
} from '@seanic-view/shared';
import { BACKDROP_OPTIONS, FILTER_PRESET_OPTIONS } from '../filterStyles';
import type { EffectiveSpreadState } from '../types';

interface ReaderSettingsDrawerProps {
  open: boolean;
  prefs: ReaderPreferences;
  mediaType: MediaType;
  spreadState: EffectiveSpreadState;
  hiddenPageCount?: number;
  saveStatus?: 'idle' | 'saving' | 'saved' | 'offline';
  onUpdate: (patch: Partial<ReaderPreferences>) => void;
  onClose: () => void;
}

const FIT_OPTIONS: Array<{ value: FitMode; label: string }> = [
  { value: 'screen', label: 'Screen' },
  { value: 'width', label: 'Width' },
  { value: 'height', label: 'Height' },
  { value: 'original', label: 'Original' },
];

const SPREAD_OPTIONS: Array<{ value: SpreadMode; label: string }> = [
  { value: 'auto', label: 'Auto' },
  { value: 'single', label: 'Single' },
  { value: 'double', label: 'Double' },
];

function ToggleRow({
  label,
  hint,
  checked,
  onChange,
}: {
  label: string;
  hint?: string;
  checked: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <label className="flex cursor-pointer items-center justify-between gap-3 py-1.5">
      <div className="min-w-0">
        <p className="text-xs font-medium text-ink">{label}</p>
        {hint && <p className="text-[11px] text-ink-subtle">{hint}</p>}
      </div>
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
          checked ? 'bg-accent' : 'bg-line-strong'
        }`}
      >
        <span
          className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white transition-transform ${
            checked ? 'translate-x-4.5' : 'translate-x-1'
          }`}
        />
      </button>
    </label>
  );
}

export function ReaderSettingsDrawer({
  open,
  prefs,
  mediaType,
  spreadState,
  hiddenPageCount = 0,
  saveStatus = 'idle',
  onUpdate,
  onClose,
}: ReaderSettingsDrawerProps) {
  if (!open) return null;

  const slidersModified = prefs.brightness !== 1 || prefs.contrast !== 1 || prefs.saturation !== 1;

  return (
    <div
      className="fixed inset-0 z-40 flex justify-end bg-black/50 backdrop-blur-[2px]"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Reader settings"
    >
      <aside
        className="flex h-full w-full max-w-[340px] flex-col border-l border-line bg-card-elevated shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between border-b border-line px-4 py-3.5">
          <div>
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-semibold text-ink">Reader Settings</h2>
              {saveStatus === 'saved' && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/15 px-2 py-0.5 text-[10px] font-semibold text-emerald-400">
                  <Check className="h-3 w-3" />
                  Saved
                </span>
              )}
              {saveStatus === 'saving' && (
                <span className="text-[10px] font-medium text-ink-subtle">Saving…</span>
              )}
              {saveStatus === 'offline' && (
                <span className="rounded-full bg-amber-500/15 px-2 py-0.5 text-[10px] font-medium text-amber-300">
                  Saved locally
                </span>
              )}
            </div>
            <p className="text-[11px] text-ink-subtle">Synced across your devices</p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close settings"
            className="rounded-lg p-1.5 text-ink-muted hover:bg-card-hover hover:text-ink"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 space-y-6 overflow-y-auto px-4 py-4">
          {/* Fit & Layout (Mode 1) */}
          {prefs.readingMode === 'fit' && (
            <section className="space-y-3">
              <h3 className="text-[11px] font-semibold tracking-wider text-ink-subtle uppercase">
                Fit & Spread
              </h3>
              <div>
                <p className="mb-1.5 text-xs font-medium text-ink-muted">Page Fit</p>
                <div className="grid grid-cols-4 gap-1 rounded-xl border border-line bg-obsidian p-1">
                  {FIT_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => onUpdate({ fitMode: opt.value })}
                      className={`rounded-lg py-1.5 text-[11px] font-medium transition-colors ${
                        prefs.fitMode === opt.value
                          ? 'bg-accent text-accent-fg'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              <div>
                <p className="mb-1.5 text-xs font-medium text-ink-muted">Spread Pairing</p>
                <div className="grid grid-cols-3 gap-1 rounded-xl border border-line bg-obsidian p-1">
                  {SPREAD_OPTIONS.map((opt) => (
                    <button
                      key={opt.value}
                      type="button"
                      onClick={() => onUpdate({ spreadMode: opt.value })}
                      className={`rounded-lg py-1.5 text-[11px] font-medium transition-colors ${
                        prefs.spreadMode === opt.value
                          ? 'bg-accent text-accent-fg'
                          : 'text-ink-muted hover:text-ink'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                <p className="mt-1 text-[11px] text-ink-subtle">
                  {spreadState.forcedSingle
                    ? 'Screen is too narrow for double-page; showing single page.'
                    : prefs.spreadMode === 'auto'
                      ? mediaType === 'MAGAZINE'
                        ? 'Auto uses double-page for magazines on desktop screens.'
                        : 'Auto uses single-page for comics & strips.'
                      : 'Wide splashes automatically display solo full-width.'}
                </p>
              </div>

              {spreadState.enabled && (
                <ToggleRow
                  label="Offset Cover Pairing"
                  hint="Pair from page 1 instead of keeping cover solo"
                  checked={prefs.offsetCover}
                  onChange={(offsetCover) => onUpdate({ offsetCover })}
                />
              )}
            </section>
          )}

          {/* Vertical Scroll options (Mode 2) */}
          {prefs.readingMode === 'scroll' && (
            <section className="space-y-2">
              <h3 className="text-[11px] font-semibold tracking-wider text-ink-subtle uppercase">
                Vertical Scroll
              </h3>
              <ToggleRow
                label="Page Gap"
                hint="Subtle spacing between consecutive pages"
                checked={prefs.scrollPageGap}
                onChange={(scrollPageGap) => onUpdate({ scrollPageGap })}
              />
            </section>
          )}

          {/* Smart Panel options (Mode 3) */}
          {prefs.readingMode === 'panel' && (
            <section className="space-y-2">
              <h3 className="text-[11px] font-semibold tracking-wider text-ink-subtle uppercase">
                Smart Panel (Guided View)
              </h3>
              <ToggleRow
                label="Show Full Page First"
                hint="Preview entire page before zooming to panel 1"
                checked={prefs.panelShowFullFirst}
                onChange={(panelShowFullFirst) => onUpdate({ panelShowFullFirst })}
              />
              <ToggleRow
                label="Show Full Page Last"
                hint="Zoom back out to full page before flipping"
                checked={prefs.panelShowFullLast}
                onChange={(panelShowFullLast) => onUpdate({ panelShowFullLast })}
              />
              <p className="text-[11px] text-ink-subtle">
                Tip: Double-tap any panel to jump straight into or out of Guided View.
              </p>
            </section>
          )}

          {/* Margin Trim */}
          <section className="space-y-2 border-t border-line pt-4">
            <h3 className="text-[11px] font-semibold tracking-wider text-ink-subtle uppercase">
              Framing
            </h3>
            <ToggleRow
              label="Auto Margin-Trim"
              hint="Crops uniform outer scanner borders on the fly"
              checked={prefs.autoTrim}
              onChange={(autoTrim) => onUpdate({ autoTrim })}
            />
            <ToggleRow
              label="Skip Credit Pages"
              hint={
                hiddenPageCount > 0
                  ? prefs.skipCreditPages
                    ? `${hiddenPageCount} credit ${hiddenPageCount === 1 ? 'page' : 'pages'} hidden in this issue`
                    : `${hiddenPageCount} credit ${hiddenPageCount === 1 ? 'page' : 'pages'} detected (shown)`
                  : 'Hide admin-flagged scan-group credit pages'
              }
              checked={prefs.skipCreditPages}
              onChange={(skipCreditPages) => onUpdate({ skipCreditPages })}
            />
          </section>

          {/* Backdrop */}
          <section className="space-y-2.5 border-t border-line pt-4">
            <h3 className="text-[11px] font-semibold tracking-wider text-ink-subtle uppercase">
              Backdrop
            </h3>
            <div className="grid grid-cols-2 gap-2">
              {BACKDROP_OPTIONS.map((opt) => {
                const active = prefs.backdrop === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdate({ backdrop: opt.id })}
                    className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-left text-xs font-medium transition-colors ${
                      active
                        ? 'border-accent bg-accent-soft text-accent-hover'
                        : 'border-line bg-obsidian text-ink-muted hover:border-line-strong hover:text-ink'
                    }`}
                  >
                    <span
                      className="h-4 w-4 shrink-0 rounded-full ring-1 ring-white/25"
                      style={{ backgroundColor: opt.swatch }}
                    />
                    <span className="truncate">{opt.label}</span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Old-Scan Restoration Filters */}
          <section className="space-y-3 border-t border-line pt-4">
            <div className="flex items-center justify-between">
              <h3 className="text-[11px] font-semibold tracking-wider text-ink-subtle uppercase">
                Scan Restoration
              </h3>
              {(slidersModified || prefs.filterPreset !== 'original') && (
                <button
                  type="button"
                  onClick={() =>
                    onUpdate({
                      filterPreset: 'original',
                      brightness: 1,
                      contrast: 1,
                      saturation: 1,
                    })
                  }
                  className="inline-flex items-center gap-1 text-[11px] font-medium text-accent-hover hover:text-ink"
                >
                  <RotateCcw className="h-3 w-3" />
                  Reset
                </button>
              )}
            </div>

            <div className="space-y-1.5">
              {FILTER_PRESET_OPTIONS.map((opt) => {
                const active = prefs.filterPreset === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => onUpdate({ filterPreset: opt.id })}
                    className={`flex w-full flex-col rounded-xl border px-3 py-2 text-left transition-colors ${
                      active
                        ? 'border-accent bg-accent-soft'
                        : 'border-line bg-obsidian hover:border-line-strong'
                    }`}
                  >
                    <span className={`text-xs font-semibold ${active ? 'text-accent-hover' : 'text-ink'}`}>
                      {opt.label}
                    </span>
                    <span className="text-[11px] text-ink-subtle">{opt.description}</span>
                  </button>
                );
              })}
            </div>

            <div className="space-y-2.5 pt-1">
              <SliderRow
                label="Brightness"
                value={prefs.brightness}
                min={0.7}
                max={1.4}
                onChange={(brightness) => onUpdate({ brightness })}
              />
              <SliderRow
                label="Contrast"
                value={prefs.contrast}
                min={0.7}
                max={1.6}
                onChange={(contrast) => onUpdate({ contrast })}
              />
              <SliderRow
                label="Saturation"
                value={prefs.saturation}
                min={0}
                max={1.6}
                onChange={(saturation) => onUpdate({ saturation })}
              />
            </div>
          </section>

          {/* Keyboard Shortcuts */}
          <section className="hidden space-y-2 border-t border-line pt-4 sm:block">
            <h3 className="text-[11px] font-semibold tracking-wider text-ink-subtle uppercase">
              Shortcuts
            </h3>
            <dl className="grid grid-cols-2 gap-x-3 gap-y-1 text-[11px]">
              {[
                ['← / → / Space', 'Turn page'],
                ['1 / 2 / 3', 'Reading mode'],
                ['D', 'Double spread'],
                ['M', 'Margin trim'],
                ['B', 'Bookmark'],
                ['S', 'Settings'],
                ['F', 'Fullscreen'],
                ['Esc', 'Exit reader'],
              ].map(([key, desc]) => (
                <div key={key} className="flex items-center justify-between gap-1 text-ink-muted">
                  <dt className="font-mono text-[10px] text-ink">{key}</dt>
                  <dd className="text-ink-subtle">{desc}</dd>
                </div>
              ))}
            </dl>
          </section>
        </div>
      </aside>
    </div>
  );
}

function SliderRow({
  label,
  value,
  min,
  max,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  onChange: (val: number) => void;
}) {
  return (
    <div>
      <div className="mb-1 flex items-center justify-between text-[11px]">
        <span className="text-ink-muted">{label}</span>
        <span className="font-mono tabular-nums text-ink">{Math.round(value * 100)}%</span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={0.02}
        value={value}
        onChange={(e) => onChange(Number.parseFloat(e.target.value))}
        className="h-1.5 w-full cursor-pointer accent-[var(--sv-accent)]"
      />
    </div>
  );
}
