import {
  abortableSleep,
  ApiRateLimiter,
  isAbortError,
  parseRetryAfterMs,
} from '../rateLimiter.js';
import {
  dedupeStringList,
  extractSeriesNameAndYear,
  METADATA_USER_AGENT,
  normalizeIssueNumberForQuery,
  parseYearFromDate,
  ProviderHttpError,
  scoreSeriesCandidate,
  stripHtmlToText,
  type ScrapedIssueMatch,
  type ScrapedSeriesMatch,
} from './types.js';

const REQUEST_TIMEOUT_MS = 20_000;
const MAX_RETRIES = 2;

function getMinIntervalMs(): number {
  const raw = Number.parseInt(process.env.COMICVINE_MIN_INTERVAL_MS ?? '1100', 10);
  return Number.isFinite(raw) && raw >= 0 ? raw : 1100;
}

function getRetryBaseMs(): number {
  const raw = Number.parseInt(process.env.METADATA_RETRY_BASE_MS ?? '600', 10);
  return Number.isFinite(raw) && raw >= 0 ? raw : 600;
}

let cvLimiter: ApiRateLimiter | null = null;
function getLimiter(): ApiRateLimiter {
  if (!cvLimiter) {
    cvLimiter = new ApiRateLimiter({
      maxRequests: 180,
      windowMs: 3_600_000,
      minIntervalMs: getMinIntervalMs(),
    });
  }
  return cvLimiter;
}

function getBaseUrl(): string {
  return (process.env.COMICVINE_API_BASE?.trim() || 'https://comicvine.gamespot.com/api').replace(/\/+$/, '');
}

function combineSignals(parent?: AbortSignal, timeoutMs = REQUEST_TIMEOUT_MS): {
  signal: AbortSignal;
  cleanup: () => void;
} {
  const controller = new AbortController();
  const onParentAbort = () => controller.abort();
  if (parent) {
    if (parent.aborted) controller.abort();
    else parent.addEventListener('abort', onParentAbort, { once: true });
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

interface ComicVineEnvelope<T> {
  status_code?: number;
  error?: string;
  results?: T;
}

async function comicVineFetch<T>(
  endpoint: string,
  apiKey: string,
  queryParams: Record<string, string>,
  options: { signal?: AbortSignal; onRateLimit?: (msg: string | null) => void } = {}
): Promise<T> {
  const qs = new URLSearchParams({
    api_key: apiKey,
    format: 'json',
    ...queryParams,
  });
  const url = `${getBaseUrl()}${endpoint.startsWith('/') ? '' : '/'}${endpoint}?${qs.toString()}`;
  const limiter = getLimiter();

  let attempt = 0;
  while (true) {
    await limiter.waitUntilAllowed(options.signal, (waitMs) => {
      if (waitMs >= 1500) {
        options.onRateLimit?.(`Comic Vine rate-limit pacing (${Math.ceil(waitMs / 1000)}s)…`);
      }
    });
    options.onRateLimit?.(null);

    const { signal, cleanup } = combineSignals(options.signal);
    let res: Response;
    try {
      res = await fetch(url, {
        method: 'GET',
        headers: {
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
      throw new Error(`Comic Vine network error: ${(err as Error).message}`);
    } finally {
      cleanup();
    }

    if (res.status === 429 || res.status === 420) {
      if (attempt >= MAX_RETRIES) {
        throw new ProviderHttpError('comicvine', res.status, `Comic Vine HTTP ${res.status} rate limit`);
      }
      const waitMs = parseRetryAfterMs(res.headers.get('retry-after'), 20_000, 120_000);
      limiter.pauseFor(waitMs);
      options.onRateLimit?.(`Comic Vine rate limit — retrying in ${Math.ceil(waitMs / 1000)}s…`);
      attempt += 1;
      await abortableSleep(waitMs, options.signal);
      continue;
    }

    // Never retry 4xx client/auth/not-found errors
    if (res.status >= 400 && res.status < 500) {
      throw new ProviderHttpError('comicvine', res.status, `Comic Vine HTTP ${res.status}`);
    }

    if (res.status >= 500) {
      if (attempt >= MAX_RETRIES) {
        throw new ProviderHttpError('comicvine', res.status, `Comic Vine HTTP ${res.status}`);
      }
      attempt += 1;
      await abortableSleep(getRetryBaseMs() * Math.pow(2, attempt - 1), options.signal);
      continue;
    }

    const body = (await res.json()) as ComicVineEnvelope<T>;
    // Comic Vine returns JSON status_code 107 for rate limits inside HTTP 200
    if (body.status_code === 107) {
      if (attempt >= MAX_RETRIES) {
        throw new ProviderHttpError('comicvine', 429, 'Comic Vine rate limit exceeded (status 107)');
      }
      const waitMs = parseRetryAfterMs(res.headers.get('retry-after'), 20_000, 120_000);
      limiter.pauseFor(waitMs);
      options.onRateLimit?.(`Comic Vine rate limit — retrying in ${Math.ceil(waitMs / 1000)}s…`);
      attempt += 1;
      await abortableSleep(waitMs, options.signal);
      continue;
    }

    if (body.status_code === 100) {
      throw new ProviderHttpError('comicvine', 401, 'Invalid Comic Vine API key');
    }

    if (body.status_code !== undefined && body.status_code !== 1) {
      throw new ProviderHttpError(
        'comicvine',
        400,
        `Comic Vine error (${body.status_code}): ${body.error ?? 'Unknown error'}`
      );
    }

    return body.results as T;
  }
}

interface ComicVineVolume {
  id: number;
  name?: string;
  start_year?: string | number | null;
  deck?: string | null;
  description?: string | null;
  publisher?: { name?: string | null } | null;
}

interface ComicVineIssue {
  id: number;
  name?: string | null;
  issue_number?: string | number | null;
  cover_date?: string | null;
  store_date?: string | null;
  deck?: string | null;
  description?: string | null;
  volume?: { name?: string | null; publisher?: { name?: string | null } | null } | null;
  person_credits?: Array<{ name?: string | null; role?: string | null }> | null;
  character_credits?: Array<{ name?: string | null }> | null;
  team_credits?: Array<{ name?: string | null }> | null;
  story_arc_credits?: Array<{ name?: string | null }> | null;
}

function parseStartYear(raw: string | number | null | undefined): number | null {
  if (raw === null || raw === undefined) return null;
  const n = Number.parseInt(String(raw).trim(), 10);
  return Number.isFinite(n) && n >= 1800 && n <= 2150 ? n : null;
}

export async function testComicVineConnection(
  apiKey: string
): Promise<{ ok: boolean; message: string }> {
  try {
    await comicVineFetch('/types/', apiKey, { limit: '1' });
    return { ok: true, message: 'Connected to Comic Vine.' };
  } catch (err) {
    if (isAbortError(err)) {
      return { ok: false, message: 'Comic Vine request timed out.' };
    }
    return { ok: false, message: `Comic Vine test failed: ${(err as Error).message}` };
  }
}

export async function searchComicVineSeries(
  rawTitle: string,
  fallbackYear: number | null,
  apiKey: string,
  options: { signal?: AbortSignal; onRateLimit?: (msg: string | null) => void } = {}
): Promise<ScrapedSeriesMatch | null> {
  const { cleanName, year } = extractSeriesNameAndYear(rawTitle, fallbackYear);
  if (!cleanName) return null;

  const results = await comicVineFetch<ComicVineVolume[]>(
    '/search/',
    apiKey,
    {
      resources: 'volume',
      query: cleanName,
      limit: '15',
      field_list: 'id,name,start_year,publisher,deck,description',
    },
    options
  );

  if (!Array.isArray(results) || results.length === 0) return null;

  let best: ComicVineVolume | null = null;
  let bestScore = -Infinity;
  for (const vol of results) {
    const score = scoreSeriesCandidate(cleanName, year, vol.name ?? '', parseStartYear(vol.start_year));
    if (score > bestScore) {
      bestScore = score;
      best = vol;
    }
  }

  if (!best || bestScore < 45) return null;

  const startYear = parseStartYear(best.start_year);
  return {
    provider: 'comicvine',
    externalId: String(best.id),
    name: best.name?.trim() || cleanName,
    startYear,
    publisher: best.publisher?.name?.trim() || null,
    summary: stripHtmlToText(best.description) ?? stripHtmlToText(best.deck),
    releaseDate: startYear ? String(startYear) : null,
  };
}

export async function findComicVineIssue(
  params: {
    volumeId: string;
    issueNumberText: string | null;
  },
  apiKey: string,
  options: { signal?: AbortSignal; onRateLimit?: (msg: string | null) => void } = {}
): Promise<ScrapedIssueMatch | null> {
  const num = normalizeIssueNumberForQuery(params.issueNumberText);
  if (!num) return null;

  const list = await comicVineFetch<ComicVineIssue[]>(
    '/issues/',
    apiKey,
    {
      filter: `volume:${params.volumeId},issue_number:${num}`,
      limit: '5',
      field_list: 'id,name,issue_number,cover_date,store_date',
    },
    options
  );

  if (!Array.isArray(list) || list.length === 0) return null;

  const exact =
    list.find(
      (item) =>
        normalizeIssueNumberForQuery(
          item.issue_number !== undefined && item.issue_number !== null ? String(item.issue_number) : null
        )?.toLowerCase() === num.toLowerCase()
    ) ?? list[0];

  if (!exact) return null;

  const detail = await comicVineFetch<ComicVineIssue>(
    `/issue/4000-${exact.id}/`,
    apiKey,
    {
      field_list:
        'id,name,issue_number,cover_date,store_date,deck,description,person_credits,character_credits,team_credits,story_arc_credits,volume',
    },
    options
  );

  const writers: string[] = [];
  const pencillers: string[] = [];
  for (const person of detail.person_credits ?? []) {
    const name = person.name?.trim();
    if (!name) continue;
    const role = (person.role ?? '').toLowerCase();
    if (role.includes('writer') || role.includes('script') || role.includes('story')) {
      writers.push(name);
    }
    if (/pencill?er|artist/.test(role)) {
      pencillers.push(name);
    }
  }

  const releaseDate = detail.store_date?.trim() || detail.cover_date?.trim() || null;

  return {
    provider: 'comicvine',
    externalId: String(detail.id),
    title: detail.name?.trim() || null,
    summary: stripHtmlToText(detail.description) ?? stripHtmlToText(detail.deck),
    writer: dedupeStringList(writers).join(', ') || null,
    penciller: dedupeStringList(pencillers).join(', ') || null,
    publisher: detail.volume?.publisher?.name?.trim() || null,
    characters: dedupeStringList((detail.character_credits ?? []).map((c) => c.name ?? '')),
    teams: dedupeStringList((detail.team_credits ?? []).map((t) => t.name ?? '')),
    storyArcs: dedupeStringList((detail.story_arc_credits ?? []).map((a) => a.name ?? '')),
    releaseDate,
    year: parseYearFromDate(releaseDate),
  };
}
