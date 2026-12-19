import { BookOpen } from 'lucide-react';
import { useEffect, useState } from 'react';
import { api } from '../lib/api';

interface CoverImageProps {
  issueId: string | null;
  src?: string | null;
  alt: string;
  className?: string;
  imgClassName?: string;
}

export function CoverImage({
  issueId,
  src,
  alt,
  className = '',
  imgClassName = '',
}: CoverImageProps) {
  const [customFailed, setCustomFailed] = useState(false);
  const [fallbackFailed, setFallbackFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);

  const usingCustom = Boolean(src && !customFailed);
  const resolvedSrc = usingCustom ? src! : issueId && !fallbackFailed ? api.media.coverUrl(issueId) : null;

  useEffect(() => {
    setCustomFailed(false);
    setFallbackFailed(false);
    setLoaded(false);
  }, [src, issueId]);

  useEffect(() => {
    setLoaded(false);
  }, [resolvedSrc]);

  if (!resolvedSrc) {
    return (
      <div
        className={`flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-card-elevated to-obsidian p-4 text-center ${className}`}
      >
        <BookOpen className="h-7 w-7 text-ink-subtle/50" strokeWidth={1.5} />
        <span className="line-clamp-3 text-xs font-medium leading-snug text-ink-muted">{alt}</span>
      </div>
    );
  }

  return (
    <div className={`relative h-full w-full overflow-hidden bg-card-elevated ${className}`}>
      {!loaded && <div className="absolute inset-0 animate-pulse bg-card-hover" />}
      <img
        key={resolvedSrc}
        src={resolvedSrc}
        alt={alt}
        loading="lazy"
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={() => {
          if (usingCustom) {
            setCustomFailed(true);
          } else {
            setFallbackFailed(true);
          }
        }}
        className={`h-full w-full object-cover transition-all duration-300 ease-out ${
          loaded ? 'opacity-100' : 'opacity-0'
        } ${imgClassName}`}
      />
    </div>
  );
}
