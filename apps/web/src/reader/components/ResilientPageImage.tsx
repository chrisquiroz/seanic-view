import { AlertCircle, RotateCw } from 'lucide-react';
import { useEffect, useRef, useState, type CSSProperties } from 'react';

export type PageImageStatus = 'waiting' | 'loading' | 'loaded' | 'error';

const AUTO_RETRY_BACKOFF_MS = [350, 900] as const;

function appendRetryNonce(src: string, nonce: number): string {
  if (nonce <= 0 || src.startsWith('blob:') || src.startsWith('data:')) {
    return src;
  }
  const sep = src.includes('?') ? '&' : '?';
  return `${src}${sep}r=${nonce}`;
}

interface ResilientPageImageProps {
  src: string | null;
  alt: string;
  pageNumberLabel: number;
  loading?: 'eager' | 'lazy';
  imgClassName?: string;
  errorClassName?: string;
  style?: CSSProperties;
  onLoaded?: (naturalWidth: number, naturalHeight: number) => void;
  onStatusChange?: (status: PageImageStatus) => void;
}

/**
 * Resilient comic page image loader:
 * - Never renders or latches errors when `src` is null/empty/transitioning
 * - Performs up to 2 automatic retries (350ms / 900ms backoff) with a safe query
 *   nonce on online URLs (never mutating `blob:` URLs) before showing an error UI
 * - Provides a 1-click "Retry Page" fallback and resets cleanly whenever `src` changes
 */
export function ResilientPageImage({
  src,
  alt,
  pageNumberLabel,
  loading = 'eager',
  imgClassName = '',
  errorClassName = '',
  style,
  onLoaded,
  onStatusChange,
}: ResilientPageImageProps) {
  const normalizedSrc = src && src.trim().length > 0 ? src : null;

  const [autoAttempt, setAutoAttempt] = useState(0);
  const [manualNonce, setManualNonce] = useState(0);
  const [status, setStatus] = useState<PageImageStatus>(() =>
    normalizedSrc ? 'loading' : 'waiting'
  );

  const retryTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const activeSrcRef = useRef<string | null>(normalizedSrc);
  const onLoadedRef = useRef(onLoaded);
  onLoadedRef.current = onLoaded;
  const onStatusChangeRef = useRef(onStatusChange);
  onStatusChangeRef.current = onStatusChange;

  useEffect(() => {
    activeSrcRef.current = normalizedSrc;
    if (retryTimerRef.current) {
      clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
    setAutoAttempt(0);
    setManualNonce(0);
    const nextStatus: PageImageStatus = normalizedSrc ? 'loading' : 'waiting';
    setStatus(nextStatus);
    onStatusChangeRef.current?.(nextStatus);

    return () => {
      if (retryTimerRef.current) {
        clearTimeout(retryTimerRef.current);
        retryTimerRef.current = null;
      }
    };
  }, [normalizedSrc]);

  if (!normalizedSrc) {
    return null;
  }

  const totalNonce = manualNonce * 10 + autoAttempt;
  const resolvedSrc = appendRetryNonce(normalizedSrc, totalNonce);
  const imgKey = `${normalizedSrc}::${totalNonce}`;

  if (status === 'error') {
    return (
      <div
        className={`flex flex-col items-center justify-center gap-3 rounded-lg border border-red-500/30 bg-card p-6 text-center ${errorClassName}`}
        onPointerDown={(e) => e.stopPropagation()}
        onPointerUp={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
      >
        <AlertCircle className="h-6 w-6 text-red-400" />
        <p className="text-sm text-red-200">Failed to load page {pageNumberLabel}</p>
        <button
          type="button"
          onClick={() => {
            if (retryTimerRef.current) {
              clearTimeout(retryTimerRef.current);
              retryTimerRef.current = null;
            }
            setAutoAttempt(0);
            setManualNonce((n) => n + 1);
            setStatus('loading');
            onStatusChangeRef.current?.('loading');
          }}
          className="inline-flex items-center gap-1.5 rounded-md bg-accent px-3 py-1.5 text-xs font-semibold text-accent-fg hover:bg-accent-hover"
        >
          <RotateCw className="h-3.5 w-3.5" />
          Retry Page
        </button>
      </div>
    );
  }

  return (
    <img
      key={imgKey}
      src={resolvedSrc}
      alt={alt}
      loading={loading}
      draggable={false}
      decoding="async"
      onLoad={(e) => {
        if (activeSrcRef.current !== normalizedSrc) return;
        if (retryTimerRef.current) {
          clearTimeout(retryTimerRef.current);
          retryTimerRef.current = null;
        }
        const img = e.currentTarget;
        setStatus('loaded');
        onStatusChangeRef.current?.('loaded');
        if (img.naturalWidth > 0 && img.naturalHeight > 0) {
          onLoadedRef.current?.(img.naturalWidth, img.naturalHeight);
        }
      }}
      onError={() => {
        if (activeSrcRef.current !== normalizedSrc) return;
        if (retryTimerRef.current) {
          clearTimeout(retryTimerRef.current);
          retryTimerRef.current = null;
        }
        if (autoAttempt < AUTO_RETRY_BACKOFF_MS.length) {
          const delay = AUTO_RETRY_BACKOFF_MS[autoAttempt]!;
          retryTimerRef.current = setTimeout(() => {
            retryTimerRef.current = null;
            if (activeSrcRef.current !== normalizedSrc) return;
            setAutoAttempt((prev) => prev + 1);
          }, delay);
          return;
        }
        setStatus('error');
        onStatusChangeRef.current?.('error');
      }}
      style={style}
      className={imgClassName}
    />
  );
}
