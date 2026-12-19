import { BookOpen } from 'lucide-react';
import { useState } from 'react';
import { api } from '../lib/api';

interface CoverImageProps {
  issueId: string | null;
  alt: string;
  className?: string;
}

export function CoverImage({ issueId, alt, className = '' }: CoverImageProps) {
  const [failed, setFailed] = useState(false);
  const [loaded, setLoaded] = useState(false);

  if (!issueId || failed) {
    return (
      <div
        className={`flex h-full w-full flex-col items-center justify-center gap-2 bg-gradient-to-br from-card-elevated to-obsidian p-4 text-center ${className}`}
      >
        <BookOpen className="h-8 w-8 text-ink-subtle/60" strokeWidth={1.5} />
        <span className="line-clamp-3 text-xs font-medium leading-snug text-ink-muted">{alt}</span>
      </div>
    );
  }

  return (
    <div className={`relative h-full w-full overflow-hidden bg-obsidian ${className}`}>
      {!loaded && <div className="absolute inset-0 animate-pulse bg-card-hover" />}
      <img
        src={api.media.coverUrl(issueId)}
        alt={alt}
        loading="lazy"
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
        className={`h-full w-full object-cover transition-opacity duration-300 ${
          loaded ? 'opacity-100' : 'opacity-0'
        }`}
      />
    </div>
  );
}
