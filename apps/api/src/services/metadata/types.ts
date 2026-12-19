import type { MetadataProvider } from '@seanic-view/shared';

export const METADATA_USER_AGENT = 'SeanicView/1.0';

export class ProviderHttpError extends Error {
  public readonly provider: MetadataProvider;
  public readonly statusCode: number;

  constructor(provider: MetadataProvider, statusCode: number, message: string) {
    super(message);
    this.name = 'ProviderHttpError';
    this.provider = provider;
    this.statusCode = statusCode;
  }
}

export class QuotaExceededError extends Error {
  public readonly provider: MetadataProvider;
  public readonly resetAt: number | null;

  constructor(provider: MetadataProvider, message: string, resetAt: number | null = null) {
    super(message);
    this.name = 'QuotaExceededError';
    this.provider = provider;
    this.resetAt = resetAt;
  }
}

export interface ScrapedSeriesMatch {
  provider: MetadataProvider;
  externalId: string;
  name: string;
  startYear: number | null;
  publisher: string | null;
  summary: string | null;
  releaseDate: string | null;
}

export interface ScrapedIssueMatch {
  provider: MetadataProvider;
  externalId: string;
  title: string | null;
  summary: string | null;
  writer: string | null;
  penciller: string | null;
  publisher: string | null;
  characters: string[];
  teams: string[];
  storyArcs: string[];
  releaseDate: string | null;
  year: number | null;
}

export function normalizeCompareName(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/['’`]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, ' ')
    .replace(/\bthe\b/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * Extract an embedded start year from a series title (e.g. `"Invincible (2003)"` or
 * `"TMNT (1984-1993)"`), returning a clean search name and year.
 */
export function extractSeriesNameAndYear(
  rawTitle: string,
  fallbackYear: number | null
): { cleanName: string; year: number | null } {
  let clean = rawTitle.trim();
  let extractedYear: number | null = null;

  const yearMatch = /[\(\[]\s*(?:(?:v|vol\.?)\s*\d+\s+)?(18\d{2}|19\d{2}|20\d{2})(?:\s*[-–—]\s*(?:\d{4}|present)?)?\s*[\)\]]\s*$/i.exec(
    clean
  );
  if (yearMatch) {
    const candidate = Number.parseInt(yearMatch[1]!, 10);
    if (candidate >= 1880 && candidate <= 2100) {
      extractedYear = candidate;
      clean = clean.slice(0, yearMatch.index).trim();
    }
  }

  // Strip trailing volume marker like "v2" / "Vol. 2" / "Volume 3" for cleaner search queries
  clean = clean.replace(/\s*[-–—]?\s*\b(?:v|vol\.?|volume)\s*\d+\s*$/i, '').trim();
  if (!clean) clean = rawTitle.trim();

  return {
    cleanName: clean,
    year: extractedYear ?? fallbackYear,
  };
}

export function scoreSeriesCandidate(
  queryClean: string,
  queryYear: number | null,
  candidateName: string,
  candidateYear: number | null
): number {
  const { cleanName: candClean, year: candEmbeddedYear } = extractSeriesNameAndYear(
    candidateName,
    candidateYear
  );
  const qNorm = normalizeCompareName(queryClean);
  const cNorm = normalizeCompareName(candClean);
  if (!qNorm || !cNorm) return 0;

  let score = 0;
  if (qNorm === cNorm) score += 100;
  else if (cNorm.startsWith(`${qNorm} `) || qNorm.startsWith(`${cNorm} `)) score += 65;
  else if (cNorm.includes(qNorm) || qNorm.includes(cNorm)) score += 45;
  else {
    const qTokens = new Set(qNorm.split(' '));
    const cTokens = new Set(cNorm.split(' '));
    let overlap = 0;
    for (const t of qTokens) {
      if (cTokens.has(t)) overlap += 1;
    }
    const ratio = overlap / Math.max(qTokens.size, cTokens.size);
    score += Math.round(ratio * 40);
  }

  const effectiveYear = candidateYear ?? candEmbeddedYear;
  if (queryYear !== null && effectiveYear !== null) {
    const diff = Math.abs(queryYear - effectiveYear);
    if (diff === 0) score += 35;
    else if (diff === 1) score += 20;
    else if (diff <= 3) score += 8;
    else score -= Math.min(20, diff);
  }

  return score;
}

export function dedupeStringList(values: string[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const val of values) {
    const trimmed = val.trim();
    if (!trimmed) continue;
    const key = trimmed.toLowerCase();
    if (!seen.has(key)) {
      seen.add(key);
      out.push(trimmed);
    }
  }
  return out;
}

export function stripHtmlToText(html: string | null | undefined): string | null {
  if (!html) return null;
  const text = html
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<\/p>/gi, '\n\n')
    .replace(/<\/li>/gi, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&#(\d+);/g, (_m, code) => {
      const n = Number.parseInt(code, 10);
      return Number.isFinite(n) ? String.fromCharCode(n) : '';
    })
    .replace(/[ \t]+\n/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
  return text.length > 0 ? text : null;
}

export function parseYearFromDate(dateStr: string | null | undefined): number | null {
  if (!dateStr) return null;
  const m = /^(\d{4})/.exec(dateStr.trim());
  if (!m) return null;
  const y = Number.parseInt(m[1]!, 10);
  return y >= 1800 && y <= 2150 ? y : null;
}

export function normalizeIssueNumberForQuery(raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim().replace(/^#/, '');
  if (!trimmed) return null;
  const stripped = /^0+(\d+(?:\.\d+)?[a-zA-Z]?)$/.exec(trimmed);
  return stripped ? stripped[1]! : trimmed;
}
