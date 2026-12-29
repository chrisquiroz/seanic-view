import { useEffect, useState, type ReactNode } from 'react';
import { api } from '../lib/api';

interface CinematicHeroProps {
  /** Preferred custom cover URL (takes priority over backdropIssueId). */
  backdropSrc?: string | null;
  /** Fallback issue ID whose cover powers the blurred atmospheric backdrop. */
  backdropIssueId?: string | null;
  /** Optional foreground poster slot (typically a 2:3 CoverImage). */
  poster?: ReactNode;
  children: ReactNode;
  className?: string;
}

/**
 * Full-bleed atmospheric header with blurred cover backdrop and contrast-safe
 * gradient scrim fading into `--sv-bg`. Always `overflow-hidden` so `scale-110 blur-2xl`
 * never creates mobile horizontal scroll, with a clean gradient fallback when no art exists.
 */
export function CinematicHero({
  backdropSrc,
  backdropIssueId = null,
  poster,
  children,
  className = '',
}: CinematicHeroProps) {
  const [imgFailed, setImgFailed] = useState(false);

  const resolvedBackdrop = backdropSrc || (backdropIssueId ? api.media.coverUrl(backdropIssueId) : null);

  useEffect(() => {
    setImgFailed(false);
  }, [resolvedBackdrop]);

  return (
    <section
      className={`relative -mx-4 overflow-hidden border-b border-line/70 px-4 pt-6 pb-7 sm:-mx-6 sm:px-6 sm:pt-8 sm:pb-9 lg:-mx-8 lg:px-8 ${className}`}
    >
      {/* Atmospheric blurred cover layer (or subtle themed gradient fallback) */}
      {resolvedBackdrop && !imgFailed ? (
        <img
          key={resolvedBackdrop}
          src={resolvedBackdrop}
          alt=""
          aria-hidden="true"
          decoding="async"
          onError={() => setImgFailed(true)}
          className="sv-hero-backdrop pointer-events-none absolute inset-0 h-full w-full scale-110 object-cover object-center blur-2xl select-none"
        />
      ) : (
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 bg-gradient-to-br from-card-elevated via-card to-obsidian opacity-90"
        />
      )}

      {/* Contrast-safe gradient scrim fading smoothly into canvas (--sv-bg) */}
      <div aria-hidden="true" className="sv-hero-scrim pointer-events-none absolute inset-0" />

      {/* Foreground editorial layout */}
      <div className="sv-panel-enter relative z-10 flex flex-col gap-6 sm:flex-row sm:items-end">
        {poster && <div className="shrink-0 self-center sm:self-end">{poster}</div>}
        <div className="min-w-0 flex-1">{children}</div>
      </div>
    </section>
  );
}
