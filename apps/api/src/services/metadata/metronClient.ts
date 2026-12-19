import type { MetronAuthScheme } from '@seanic-view/shared';
import {
  abortableSleep,
  ApiRateLimiter,
  isAbortError,
  parseRetryAfterMs,
} from '../rateLimiter.js';
import {
  getMetronQuotaState,
  METRON_DAILY_LIMIT,
  recordMetronRequest,
} from '../settingsService.js';
import {
  dedupeStringList,
  extractSeriesNameAndYear,
  METADATA_USER_AGENT,
  normalizeIssueNumberForQuery,
  parseYearFromDate,
  ProviderHttpError,
  QuotaExceededError,
  scoreSeriesCandidate,
  type ScrapedIssueMatch,
  type ScrapedSeriesMatch,
} from './types.js';

const REQUEST_TIMEOUT_MS = 20_000;
const MAX_RETRIES = 2;

const metronLimiter = new ApiRateLimiter({
  maxRequests: 18,
  windowMs: 60_000,
});

function getBaseUrl(): string {
  return (process.env.METRON_API_BASE?.trim() || 'https://metron.cloud/api').replace(/\/+$/, '');
}

function getRetryBaseMs(): number {
  const raw = Number.parseInt(process.env.METADATA_RETRY_BASE_MS ?? '600', 10);
  return Number.isFinite(raw) && raw >= 0 ? raw : 600;
}

function parseIntHeader(headers: Headers, name: string): number | null {
  const raw = headers.get(name);
  if (!raw) return null;
  const n = Number.parseInt(raw.trim(), 10);
  return Number.isFinite(n) ? n : null;
}

function parseResetEpochMs(headers: Headers, name: string): number | null {
  const raw = parseIntHeader(headers, name);
  if (raw === null || raw < 0) return null;
  // Treat values > 1e9 as Unix epoch seconds, otherwise relative seconds from now
  return raw > 1_000_000_000 ? raw * 1000 : Date.now() + raw * 1000;
}

async function applyMetronRateLimitHeaders(headers: Headers): Promise<{
  sustainedRemaining: number | null;
  sustainedResetAt: number | null;
}> {
  const burstRemaining = parseIntHeader(headers, 'x-ratelimit-burst-remaining');
  const burstResetAt = parseResetEpochMs(headers, 'x-ratelimit-burst-reset');
  const sustainedRemaining = parseIntHeader(headers, 'x-ratelimit-sustained-remaining');
  const sustainedResetAt = parseResetEpochMs(headers, 'x-ratelimit-sustained-reset');

  if (burstRemaining !== null && burstRemaining <= 1 && burstResetAt !== null && burstResetAt > Date.now()) {
    const capped = Math.min(burstResetAt + 250, Date.now() + 120_000);
    metronLimiter.pauseUntil(capped);
  }

  await recordMetronRequest({ sustainedRemaining, sustainedResetAt });
  return { sustainedRemaining, sustainedResetAt };
}

function combineSignals(parent?: AbortSignal, timeoutMs = REQUEST_TIMEOUT_MS): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const onParentAbort = () => controller.abort();
  if (parent) {
    if (parent.aborted) {
      controller.abort();
    } else {
      parent.addEventListener('abort', onParentAbort, { once: true });
    }
  }
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  return {
    signal: controller.signal,
    cleanup: () => {
      clearTimeout(timer);
      parent?.removeEventListener('abort', onParentAbort);
    },
  };
}

async function metronFetchJson<T>(
  pathWithQuery: string,
  auth: { token: string; scheme: MetronAuthScheme },
  options: { signal?: AbortSignal; onRateLimit?: (msg: string | null) => void; skipQuotaCheck?: boolean } = {}
): Promise<T> {
  if (!options.skipQuotaCheck) {
    const quota = await getMetronQuotaState();
    if (quota.dailyUsed >= METRON_DAILY_LIMIT) {
      throw new QuotaExceededError(
        'metron',
        `Metron daily quota reached (${quota.dailyUsed}/${METRON_DAILY_LIMIT})`
      );
    }
    if (quota.sustainedRemaining !== null && quota.sustainedRemaining <= 0) {
      if (!quota.sustainedResetAt || quota.sustainedResetAt > Date.now()) {
        throw new QuotaExceededError(
          'metron',
          'Metron sustained daily rate limit exhausted',
          quota.sustainedResetAt
        );
      }
    }
  }

  const url = pathWithQuery.startsWith('http://') || pathWithQuery.startsWith('https://')
    ? pathWithQuery
    : `${getBaseUrl()}${pathWithQuery.startsWith('/') ? '' : '/'}${pathWithQuery}`;

  let attempt = 0;
  while (true) {
    await metronLimiter.waitUntilAllowed(options.signal, (waitMs) => {
      if (waitMs >= 1000) {
        options.onRateLimit?.(`Metron rate-limit pacing (${Math.ceil(waitMs / 1000)}s)…`);
      }
    });
    options.onRateLimit?.(null);

    const { signal, cleanup } = combineSignals(options.signal);
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'GET',
        headers: {
          Authorization: `${auth.scheme} ${auth.token}`,
          'User-Agent': METADATA_USER_AGENT,
          Accept: 'application/json',
        },
        signal,
      });
    } catch (err) {
      cleanup();
      if (options.signal?.aborted) throw err;
      if (attempt < MAX_RETRIES) {
        attempt += 1;
        await abortableSleep(getRetryBaseMs() * attempt, options.signal);
        continue;
      }
      throw new Error(`Metron network error: ${(err as Error).message}`);
    } finally {
      cleanup();
    }

    const rateInfo = await applyMetronRateLimitHeaders(res.headers);

    if (res.status === 429) {
      if (rateInfo.sustainedRemaining !== null && rateInfo.sustainedRemaining <= 0) {
        throw new QuotaExceededError(
          'metron',
          'Metron sustained daily rate limit exhausted (HTTP 429)',
          rateInfo.sustainedResetAt
        );
      }
      if (attempt >= MAX_RETRIES) {
        throw new ProviderHttpError('metron', 429, 'Metron HTTP 429 rate limit exceeded');
      }
      const waitMs = parseRetryAfterMs(res.headers.get('retry-after'), 15_000, 120_000);
      metronLimiter.pauseFor(waitMs);
      options.onRateLimit?.(`Metron HTTP 429 — retrying in ${Math.ceil(waitMs / 1000)}s…`);
      attempt += 1;
      await abortableSleep(waitMs, options.signal);
      continue;
    }

    // Never retry 4xx client/auth/not-found errors
    if (res.status >= 400 && res.status < 500) {
      throw new ProviderHttpError('metron', res.status, `Metron HTTP ${res.status}`);
    }

    // Retry transient 5xx server errors
    if (res.status >= 500) {
      if (attempt >= MAX_RETRIES) {
        throw new ProviderHttpError('metron', res.status, `Metron HTTP ${res.status}`);
      }
      attempt += 1;
      await abortableSleep(getRetryBaseMs() * Math.pow(2, attempt - 1), options.signal);
      continue;
    }

    return (await res.json()) as T;
  }
}

interface MetronSeriesListItem {
  id: number;
  series?: string;
  name?: string;
  year_began?: number | null;
}

interface MetronSeriesDetail {
  id: number;
  name?: string;
  year_began?: number | null;
  desc?: string | null;
  publisher?: { id?: number; name?: string | null } | null;
}

interface MetronIssueListItem {
  id: number;
  number?: string | number | null;
}

interface MetronIssueDetail {
  id: number;
  number?: string | number | null;
  title?: string[] | string | null;
  desc?: string | null;
  cover_date?: string | null;
  store_date?: string | null;
  publisher?: { name?: string | null } | null;
  credits?: Array<{
    creator?: string | null;
    role?: Array<{ name?: string | null }> | null;
  }> | null;
  characters?: Array<{ name?: string | null }> | null;
  teams?: Array<{ name?: string | null }> | null;
  arcs?: Array<{ name?: string | null }> | null;
}

interface MetronPagedResponse<T> {
  count?: number;
  next?: string | null;
  results?: T[];
}

export async function testMetronConnection(
  token: string,
  preferredScheme: MetronAuthScheme = 'Token'
): Promise<{ ok: boolean; message: string; authScheme: MetronAuthScheme }> {
  const tryScheme = async (scheme: MetronAuthScheme) => {
    await metronFetchJson('/publisher/?page=1', { token, scheme }, { skipQuotaCheck: true });
    return scheme;
  };

  try {
    const scheme = await tryScheme(preferredScheme);
    return { ok: true, message: `Connected to Metron (${scheme} auth).`, authScheme: scheme };
  } catch (err) {
    if (err instanceof ProviderHttpError && err.statusCode === 401 && preferredScheme === 'Token') {
      try {
        const fallbackScheme = await tryScheme('Bearer');
        return {
          ok: true,
          message: 'Connected to Metron (Bearer auth).',
          authScheme: fallbackScheme,
        };
      } catch (err2) {
        return {
          ok: false,
          message: `Metron authentication failed (${(err2 as Error).message}).`,
          authScheme: 'Token',
        };
      }
    }
    if (isAbortError(err)) {
      return { ok: false, message: 'Metron request timed out.', authScheme: preferredScheme };
    }
    return {
      ok: false,
      message: `Metron test failed: ${(err as Error).message}`,
      authScheme: preferredScheme,
    };
  }
}

export async function searchMetronSeries(
  rawTitle: string,
  fallbackYear: number | null,
  auth: { token: string; scheme: MetronAuthScheme },
  options: { signal?: AbortSignal; onRateLimit?: (msg: string | null) => void } = {}
): Promise<ScrapedSeriesMatch | null> {
  const { cleanName, year } = extractSeriesNameAndYear(rawTitle, fallbackYear);
  if (!cleanName) return null;

  const query = async (includeYear: boolean) => {
    const params = new URLSearchParams({ name: cleanName });
    if (includeYear && year !== null) params.set('year_began', String(year));
    const data = await metronFetchJson<MetronPagedResponse<MetronSeriesListItem>>(
      `/series/?${params.toString()}`,
      auth,
      options
    );
    return data.results ?? [];
  };

  let results = await query(year !== null);
  if (results.length === 0 && year !== null) {
    results = await query(false);
  }
  if (results.length === 0) return null;

  let best: MetronSeriesListItem | null = null;
  let bestScore = -Infinity;
  for (const item of results) {
    const label = item.name ?? item.series ?? '';
    const score = scoreSeriesCandidate(cleanName, year, label, item.year_began ?? null);
    if (score > bestScore) {
      bestScore = score;
      best = item;
    }
  }

  if (!best || bestScore < 45) return null;

  const detail = await metronFetchJson<MetronSeriesDetail>(`/series/${best.id}/`, auth, options);
  return {
    provider: 'metron',
    externalId: String(detail.id),
    name: detail.name ?? best.name ?? best.series ?? cleanName,
    startYear: detail.year_began ?? best.year_began ?? null,
    publisher: detail.publisher?.name?.trim() || null,
    summary: detail.desc?.trim() || null,
    releaseDate: detail.year_began ? `${detail.year_began}` : null,
  };
}

export async function findMetronIssue(
  params: {
    seriesExternalId: string | null;
    seriesTitle: string;
    seriesYear: number | null;
    issueNumberText: string | null;
  },
  auth: { token: string; scheme: MetronAuthScheme },
  options: { signal?: AbortSignal; onRateLimit?: (msg: string | null) => void } = {}
): Promise<ScrapedIssueMatch | null> {
  const num = normalizeIssueNumberForQuery(params.issueNumberText);
  if (!num) return null;

  const { cleanName, year } = extractSeriesNameAndYear(params.seriesTitle, params.seriesYear);

  const search = async (includeYear: boolean): Promise<MetronIssueListItem[]> => {
    const qs = new URLSearchParams({ number: num });
    if (params.seriesExternalId) {
      qs.set('series_id', params.seriesExternalId);
    } else {
      qs.set('series_name', cleanName);
    }
    if (includeYear && year !== null) {
      qs.set('series_year_began', String(year));
    }
    const data = await metronFetchJson<MetronPagedResponse<MetronIssueListItem>>(
      `/issue/?${qs.toString()}`,
      auth,
      options
    );
    return data.results ?? [];
  };

  let results = await search(year !== null);
  if (results.length === 0 && year !== null) {
    results = await search(false);
  }
  if (results.length === 0) return null;

  const exact =
    results.find(
      (r) =>
        normalizeIssueNumberForQuery(r.number !== undefined && r.number !== null ? String(r.number) : null)?.toLowerCase() ===
        num.toLowerCase()
    ) ?? results[0];

  if (!exact) return null;

  const detail = await metronFetchJson<MetronIssueDetail>(`/issue/${exact.id}/`, auth, options);

  const writers: string[] = [];
  const pencillers: string[] = [];
  for (const credit of detail.credits ?? []) {
    const creator = credit.creator?.trim();
    if (!creator) continue;
    const roleNames = (credit.role ?? []).map((r) => r.name?.toLowerCase() ?? '');
    if (roleNames.some((r) => r.includes('writer') || r.includes('script') || r.includes('story'))) {
      writers.push(creator);
    }
    if (roleNames.some((r) => /pencill?er|artist/.test(r))) {
      pencillers.push(creator);
    }
  }

  let title: string | null = null;
  if (Array.isArray(detail.title)) {
    const parts = detail.title.map((t) => t.trim()).filter(Boolean);
    if (parts.length > 0) title = parts.join(' / ');
  } else if (typeof detail.title === 'string' && detail.title.trim()) {
    title = detail.title.trim();
  }

  const releaseDate = detail.store_date?.trim() || detail.cover_date?.trim() || null;

  return {
    provider: 'metron',
    externalId: String(detail.id),
    title,
    summary: detail.desc?.trim() || null,
    writer: dedupeStringList(writers).join(', ') || null,
    penciller: dedupeStringList(pencillers).join(', ') || null,
    publisher: detail.publisher?.name?.trim() || null,
    characters: dedupeStringList((detail.characters ?? []).map((c) => c.name ?? '')),
    teams: dedupeStringList((detail.teams ?? []).map((t) => t.name ?? '')),
    storyArcs: dedupeStringList((detail.arcs ?? []).map((a) => a.name ?? '')),
    releaseDate,
    year: parseYearFromDate(releaseDate),
  };
}
