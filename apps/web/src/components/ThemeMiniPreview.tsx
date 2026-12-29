import type { ThemeDefinition } from '../themes';

export function ThemeMiniPreview({ theme }: { theme: ThemeDefinition }) {
  const s = theme.swatches;

  return (
    <div
      data-theme={theme.id}
      data-theme-mode={theme.isLight ? 'light' : 'dark'}
      className="sv-canvas relative overflow-hidden rounded-md"
      style={{
        backgroundColor: 'var(--sv-bg)',
        borderStyle: 'solid',
        borderWidth: 'var(--sv-card-border-width)',
        borderColor: 'var(--sv-card-border-color)',
        boxShadow: 'var(--sv-card-shadow)',
      }}
      aria-hidden="true"
    >
      <div className="sv-accent-strip w-full" />

      <div className="flex h-24">
        {/* Mini textured navigation rail */}
        <div
          className="sv-chrome flex w-14 shrink-0 flex-col border-r"
          style={{
            backgroundColor: 'var(--sv-surface)',
            borderColor: 'var(--sv-border)',
          }}
        >
          <div
            className="sv-themed-header flex h-5 items-center justify-between border-b px-1.5"
            style={{ borderColor: 'var(--sv-border)' }}
          >
            <div className="h-1.5 w-6 rounded-[2px]" style={{ backgroundColor: 'var(--sv-accent)' }} />
          </div>
          <div className="flex flex-1 flex-col gap-1.5 p-1.5">
            <div
              className="h-1.5 w-8 border-l-2 pl-1"
              style={{ borderColor: 'var(--sv-accent)', backgroundColor: 'var(--sv-text)', opacity: 0.78 }}
            />
            <div className="h-1.5 w-6" style={{ backgroundColor: 'var(--sv-text-muted)', opacity: 0.45 }} />
            <div className="h-1.5 w-7" style={{ backgroundColor: 'var(--sv-text-muted)', opacity: 0.35 }} />
            {theme.chips && (
              <div className="mt-auto flex items-center gap-1">
                {theme.chips.map((chip) => (
                  <span
                    key={chip}
                    className="h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: chip }}
                  />
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Mini textured canvas + tactile surface panel & mini poster shelf */}
        <div className="flex flex-1 flex-col justify-between p-2">
          <div
            className="sv-panel flex items-center justify-between gap-2 rounded-[4px] border px-2 py-1.5"
            style={{
              backgroundColor: 'var(--sv-surface)',
              borderColor: 'var(--sv-border)',
            }}
          >
            <div className="space-y-1">
              <div className="h-1.5 w-12 rounded-[1px]" style={{ backgroundColor: 'var(--sv-text)' }} />
              <div
                className="h-1 w-8 rounded-[1px]"
                style={{ backgroundColor: 'var(--sv-text-muted)', opacity: 0.65 }}
              />
            </div>
            <div
              className="sv-accent-surface rounded-sm px-1.5 py-0.5 text-[8px] font-bold tracking-wide uppercase"
              style={{ backgroundColor: 'var(--sv-accent)', color: 'var(--sv-accent-fg)' }}
            >
              Read
            </div>
          </div>

          <div className="grid grid-cols-3 gap-1.5">
            {[s.secondary, s.accent, s.highlight ?? s.surfaceElevated].map((bar, idx) => (
              <div
                key={idx}
                className="sv-poster sv-poster-mini sv-chrome flex h-9 flex-col justify-end overflow-hidden rounded-[3px] border"
                style={{
                  backgroundColor: 'var(--sv-surface-elevated)',
                  borderColor: 'var(--sv-card-border-color)',
                }}
              >
                <div className="h-[2px] w-full" style={{ backgroundColor: bar, opacity: 0.92 }} />
              </div>
            ))}
          </div>
        </div>
      </div>
    </div>
  );
}
