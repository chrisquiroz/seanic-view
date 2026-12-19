export class AbortError extends Error {
  constructor(message = 'Operation cancelled') {
    super(message);
    this.name = 'AbortError';
  }
}

export function isAbortError(err: unknown): boolean {
  return (
    err instanceof AbortError ||
    (err instanceof Error && (err.name === 'AbortError' || err.name === 'TimeoutError'))
  );
}

export function abortableSleep(ms: number, signal?: AbortSignal): Promise<void> {
  const duration = Math.max(0, Math.ceil(ms));
  if (duration === 0) return Promise.resolve();
  if (signal?.aborted) return Promise.reject(new AbortError());

  return new Promise<void>((resolve, reject) => {
    const onAbort = () => {
      clearTimeout(timer);
      reject(new AbortError());
    };
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, duration);
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export function parseRetryAfterMs(headerValue: string | null, fallbackMs = 30_000, maxMs = 180_000): number {
  if (!headerValue) return fallbackMs;
  const trimmed = headerValue.trim();
  const seconds = Number(trimmed);
  if (Number.isFinite(seconds) && seconds >= 0) {
    return Math.min(maxMs, Math.max(0, Math.ceil(seconds * 1000)));
  }
  const parsedDate = Date.parse(trimmed);
  if (Number.isFinite(parsedDate)) {
    return Math.min(maxMs, Math.max(0, parsedDate - Date.now()));
  }
  return fallbackMs;
}

export interface ApiRateLimiterOptions {
  maxRequests: number;
  windowMs: number;
  minIntervalMs?: number;
}

export class ApiRateLimiter {
  private readonly maxRequests: number;
  private readonly windowMs: number;
  private readonly minIntervalMs: number;
  private timestamps: number[] = [];
  private pausedUntil = 0;

  constructor(options: ApiRateLimiterOptions) {
    this.maxRequests = Math.max(1, options.maxRequests);
    this.windowMs = Math.max(100, options.windowMs);
    this.minIntervalMs = Math.max(0, options.minIntervalMs ?? 0);
  }

  public pauseUntil(epochMs: number): void {
    if (Number.isFinite(epochMs) && epochMs > this.pausedUntil) {
      this.pausedUntil = epochMs;
    }
  }

  public pauseFor(ms: number): void {
    if (Number.isFinite(ms) && ms > 0) {
      this.pauseUntil(Date.now() + ms);
    }
  }

  public async waitUntilAllowed(
    signal?: AbortSignal,
    onWait?: (waitMs: number) => void
  ): Promise<void> {
    while (true) {
      if (signal?.aborted) throw new AbortError();

      const now = Date.now();
      const cutoff = now - this.windowMs;
      while (this.timestamps.length > 0 && this.timestamps[0]! <= cutoff) {
        this.timestamps.shift();
      }

      let waitMs = 0;

      if (this.pausedUntil > now) {
        waitMs = Math.max(waitMs, this.pausedUntil - now);
      }

      if (this.timestamps.length >= this.maxRequests) {
        const oldest = this.timestamps[0]!;
        waitMs = Math.max(waitMs, oldest + this.windowMs - now + 50);
      }

      if (this.minIntervalMs > 0 && this.timestamps.length > 0) {
        const newest = this.timestamps[this.timestamps.length - 1]!;
        const gap = newest + this.minIntervalMs - now;
        if (gap > 0) {
          waitMs = Math.max(waitMs, gap);
        }
      }

      if (waitMs <= 0) {
        this.timestamps.push(now);
        return;
      }

      onWait?.(waitMs);
      await abortableSleep(waitMs, signal);
    }
  }
}
