import { Star } from 'lucide-react';
import { useState } from 'react';

interface StarRatingProps {
  value: number | null;
  onChange: (next: number | null) => void;
  size?: 'sm' | 'md';
  disabled?: boolean;
  label?: string;
}

export function StarRating({
  value,
  onChange,
  size = 'md',
  disabled = false,
  label = 'Rating',
}: StarRatingProps) {
  const [hover, setHover] = useState<number | null>(null);
  const [popped, setPopped] = useState<{ star: number; seq: number } | null>(null);
  const display = hover ?? value ?? 0;
  const iconClass = size === 'sm' ? 'h-3.5 w-3.5' : 'h-4 w-4';

  return (
    <div
      className="inline-flex items-center gap-0.5"
      role="group"
      aria-label={label}
      onMouseLeave={() => setHover(null)}
    >
      {[1, 2, 3, 4, 5].map((star) => {
        const filled = star <= display;
        const isPopping = popped?.star === star;
        return (
          <button
            key={star}
            type="button"
            disabled={disabled}
            onMouseEnter={() => setHover(star)}
            onClick={() => {
              setPopped((prev) => ({ star, seq: (prev?.seq ?? 0) + 1 }));
              onChange(value === star ? null : star);
            }}
            title={value === star ? `Clear ${star}-star rating` : `Rate ${star} out of 5`}
            aria-label={value === star ? `Clear rating` : `Rate ${star} stars`}
            className="rounded p-0.5 transition-transform hover:scale-110 active:scale-95 disabled:cursor-not-allowed disabled:opacity-40"
          >
            <Star
              key={isPopping ? `pop-${popped.seq}` : 'idle'}
              className={`${iconClass} transition-colors ${isPopping ? 'sv-pop' : ''} ${
                filled ? 'fill-amber-400 text-amber-400' : 'text-ink-subtle/60 hover:text-amber-300'
              }`}
            />
          </button>
        );
      })}
    </div>
  );
}
