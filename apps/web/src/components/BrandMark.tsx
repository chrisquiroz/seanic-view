import { BookOpen } from 'lucide-react';

export function BrandMark({ compact = false }: { compact?: boolean }) {
  return (
    <div className="flex items-center gap-2.5 select-none">
      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-accent/15 text-accent ring-1 ring-accent/30">
        <BookOpen className="h-5 w-5" strokeWidth={2} />
      </div>
      {!compact && (
        <div className="leading-tight">
          <div className="text-[15px] font-semibold tracking-tight text-ink">Seanic View</div>
          <div className="text-[11px] font-medium tracking-wide text-ink-subtle uppercase">
            Personal Library
          </div>
        </div>
      )}
    </div>
  );
}
