export function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 select-none">
      {/* Crisp 3-panel comic page monogram */}
      <svg
        viewBox="0 0 22 22"
        className="h-5 w-5 shrink-0 text-accent"
        fill="none"
        aria-hidden="true"
      >
        <rect x="1.5" y="1.5" width="8" height="19" rx="1" fill="currentColor" />
        <rect x="12" y="1.5" width="8.5" height="8.5" rx="1" fill="currentColor" opacity="0.55" />
        <rect x="12" y="12" width="8.5" height="8.5" rx="1" fill="currentColor" opacity="0.85" />
      </svg>
      {!compact && (
        <span className="font-display text-[15px] font-bold tracking-[0.1em] text-ink uppercase">
          Seanic View
        </span>
      )}
    </div>
  );
}
