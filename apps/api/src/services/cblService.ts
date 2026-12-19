import { and, eq } from 'drizzle-orm';
import { XMLParser } from 'fast-xml-parser';
import { db } from '../db/index.js';
import { issues, readingListItems, readingLists } from '../db/schema.js';
import { series } from '../db/schema.js';
import {
  extractSeriesNameAndYear,
  normalizeCompareName,
  normalizeIssueNumberForQuery,
} from './metadata/types.js';

export interface ParsedCblDatabaseRef {
  source: 'comicvine' | 'metron';
  seriesId: string | null;
  issueId: string | null;
}

export interface ParsedCblBook {
  series: string;
  number: string | null;
  volume: number | null;
  year: number | null;
  databases: ParsedCblDatabaseRef[];
}

export interface ParsedCblDocument {
  name: string | null;
  description: string | null;
  books: ParsedCblBook[];
}

// Keep parseAttributeValue & parseTagValue FALSE so "001", "0.5", "1A" stay strings
const cblParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  parseAttributeValue: false,
  parseTagValue: false,
  trimValues: true,
});

function asArray<T>(val: T | T[] | undefined | null): T[] {
  if (val === undefined || val === null) return [];
  return Array.isArray(val) ? val : [val];
}

function asStr(val: unknown): string | null {
  if (typeof val === 'string') {
    const t = val.trim();
    return t.length > 0 ? t : null;
  }
  if (typeof val === 'number' && Number.isFinite(val)) return String(val);
  return null;
}

function asOptInt(val: unknown): number | null {
  const s = asStr(val);
  if (!s) return null;
  const n = Number.parseInt(s, 10);
  return Number.isFinite(n) ? n : null;
}

function normalizeProviderName(raw: string | null): 'comicvine' | 'metron' | null {
  if (!raw) return null;
  const lower = raw.trim().toLowerCase().replace(/[\s_-]+/g, '');
  if (lower === 'cv' || lower === 'comicvine') return 'comicvine';
  if (lower === 'metron') return 'metron';
  return null;
}

function normalizeExternalId(source: 'comicvine' | 'metron', raw: string | null): string | null {
  if (!raw) return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;
  if (source === 'comicvine') {
    // Strip optional Comic Vine type prefixes like 4000-105239 or 4050-796
    return trimmed.replace(/^(?:4000|4050)-/, '');
  }
  return trimmed;
}

export function parseCblXml(xml: string): ParsedCblDocument {
  const cleaned = xml.replace(/^\uFEFF/, '').trim();
  if (!cleaned) {
    throw new Error('CBL file is empty');
  }

  let parsed: Record<string, unknown>;
  try {
    parsed = cblParser.parse(cleaned) as Record<string, unknown>;
  } catch (err) {
    throw new Error(`Invalid CBL XML: ${(err as Error).message}`);
  }

  const root = (parsed?.ReadingList ?? parsed?.readinglist) as Record<string, unknown> | undefined;
  if (!root || typeof root !== 'object') {
    throw new Error('Missing <ReadingList> root element in CBL file');
  }

  const name = asStr(root.Name ?? root.name);
  const description = asStr(root.Description ?? root.description ?? root.Notes ?? root.notes);
  const booksNode = (root.Books ?? root.books) as Record<string, unknown> | undefined;
  const rawBooks = asArray(booksNode?.Book ?? booksNode?.book);

  const books: ParsedCblBook[] = [];
  for (const item of rawBooks) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const seriesName = asStr(rec['@_Series'] ?? rec['@_series']);
    if (!seriesName) continue;

    const rawDbs = asArray(rec.Database ?? rec.database);
    const databases: ParsedCblDatabaseRef[] = [];
    for (const dbItem of rawDbs) {
      if (!dbItem || typeof dbItem !== 'object') continue;
      const d = dbItem as Record<string, unknown>;
      const source = normalizeProviderName(asStr(d['@_Name'] ?? d['@_name']));
      if (!source) continue;
      const seriesId = normalizeExternalId(source, asStr(d['@_Series'] ?? d['@_series']));
      const issueId = normalizeExternalId(source, asStr(d['@_Issue'] ?? d['@_issue']));
      if (seriesId || issueId) {
        databases.push({ source, seriesId, issueId });
      }
    }

    books.push({
      series: seriesName,
      number: asStr(rec['@_Number'] ?? rec['@_number']),
      volume: asOptInt(rec['@_Volume'] ?? rec['@_volume']),
      year: asOptInt(rec['@_Year'] ?? rec['@_year']),
      databases,
    });
  }

  return { name, description, books };
}

interface LocalSeriesIndexEntry {
  id: string;
  title: string;
  cleanNorm: string;
  startYear: number | null;
  externalSource: string | null;
  externalId: string | null;
}

interface LocalIssueIndexEntry {
  id: string;
  seriesId: string;
  issueNumberText: string | null;
  issueNumberSort: number | null;
  issueNumNorm: string | null;
  volume: number | null;
  year: number | null;
  externalSource: string | null;
  externalId: string | null;
}

export interface LocalLibraryMatchIndex {
  issueByExternalKey: Map<string, LocalIssueIndexEntry>;
  seriesByExternalKey: Map<string, LocalSeriesIndexEntry>;
  seriesByNormTitle: Map<string, LocalSeriesIndexEntry[]>;
  seriesById: Map<string, LocalSeriesIndexEntry>;
  issuesBySeriesId: Map<string, LocalIssueIndexEntry[]>;
}

function canonicalIssueNum(raw: string | null): string | null {
  const norm = normalizeIssueNumberForQuery(raw);
  if (!norm) return null;
  const lower = norm.toLowerCase();
  if (lower === '1/2' || lower === '½') return '0.5';
  return lower;
}

function parseIssueNumSort(raw: string | null): number | null {
  const c = canonicalIssueNum(raw);
  if (!c) return null;
  const n = Number.parseFloat(c);
  return Number.isFinite(n) ? n : null;
}

export async function buildLocalLibraryMatchIndex(): Promise<LocalLibraryMatchIndex> {
  const [seriesRows, issueRows] = await Promise.all([
    db
      .select({
        id: series.id,
        title: series.title,
        startYear: series.startYear,
        externalSource: series.externalSource,
        externalId: series.externalId,
      })
      .from(series),
    db
      .select({
        id: issues.id,
        seriesId: issues.seriesId,
        issueNumberText: issues.issueNumberText,
        issueNumberSort: issues.issueNumberSort,
        volume: issues.volume,
        year: issues.year,
        externalSource: issues.externalSource,
        externalId: issues.externalId,
      })
      .from(issues),
  ]);

  const seriesById = new Map<string, LocalSeriesIndexEntry>();
  const seriesByExternalKey = new Map<string, LocalSeriesIndexEntry>();
  const seriesByNormTitle = new Map<string, LocalSeriesIndexEntry[]>();

  for (const s of seriesRows) {
    const { cleanName, year } = extractSeriesNameAndYear(s.title, s.startYear);
    const cleanNorm = normalizeCompareName(cleanName);
    const entry: LocalSeriesIndexEntry = {
      id: s.id,
      title: s.title,
      cleanNorm,
      startYear: s.startYear ?? year,
      externalSource: s.externalSource ?? null,
      externalId: s.externalId ?? null,
    };
    seriesById.set(s.id, entry);

    if (entry.externalSource && entry.externalId) {
      const src = normalizeProviderName(entry.externalSource);
      if (src) {
        const eid = normalizeExternalId(src, entry.externalId);
        if (eid) seriesByExternalKey.set(`${src}:${eid}`, entry);
      }
    }

    if (cleanNorm) {
      const list = seriesByNormTitle.get(cleanNorm) ?? [];
      list.push(entry);
      seriesByNormTitle.set(cleanNorm, list);
    }
  }

  const issueByExternalKey = new Map<string, LocalIssueIndexEntry>();
  const issuesBySeriesId = new Map<string, LocalIssueIndexEntry[]>();

  for (const iss of issueRows) {
    const entry: LocalIssueIndexEntry = {
      id: iss.id,
      seriesId: iss.seriesId,
      issueNumberText: iss.issueNumberText ?? null,
      issueNumberSort: iss.issueNumberSort ?? null,
      issueNumNorm: canonicalIssueNum(iss.issueNumberText),
      volume: iss.volume ?? null,
      year: iss.year ?? null,
      externalSource: iss.externalSource ?? null,
      externalId: iss.externalId ?? null,
    };

    if (entry.externalSource && entry.externalId) {
      const src = normalizeProviderName(entry.externalSource);
      if (src) {
        const eid = normalizeExternalId(src, entry.externalId);
        if (eid) issueByExternalKey.set(`${src}:${eid}`, entry);
      }
    }

    const list = issuesBySeriesId.get(iss.seriesId) ?? [];
    list.push(entry);
    issuesBySeriesId.set(iss.seriesId, list);
  }

  return {
    issueByExternalKey,
    seriesByExternalKey,
    seriesByNormTitle,
    seriesById,
    issuesBySeriesId,
  };
}

function issueMatchesNumber(
  iss: LocalIssueIndexEntry,
  targetNorm: string | null,
  targetSort: number | null
): number {
  if (!targetNorm) return 0;
  if (iss.issueNumNorm && iss.issueNumNorm === targetNorm) return 100;
  if (
    targetSort !== null &&
    iss.issueNumberSort !== null &&
    Math.abs(iss.issueNumberSort - targetSort) < 0.0001
  ) {
    return 95;
  }
  return 0;
}

export function matchCblBook(
  book: ParsedCblBook,
  index: LocalLibraryMatchIndex
): { issueId: string | null; matchedSource: string | null; matchedExternalId: string | null } {
  const primaryDb = book.databases[0] ?? null;

  // Priority 1: Exact external issue ID match
  for (const ref of book.databases) {
    if (!ref.issueId) continue;
    const hit = index.issueByExternalKey.get(`${ref.source}:${ref.issueId}`);
    if (hit) {
      return { issueId: hit.id, matchedSource: ref.source, matchedExternalId: ref.issueId };
    }
  }

  const targetNumNorm = canonicalIssueNum(book.number);
  const targetNumSort = parseIssueNumSort(book.number);

  // Priority 2: Exact external series ID + issue number
  for (const ref of book.databases) {
    if (!ref.seriesId || !targetNumNorm) continue;
    const localSeries = index.seriesByExternalKey.get(`${ref.source}:${ref.seriesId}`);
    if (!localSeries) continue;
    const candidates = index.issuesBySeriesId.get(localSeries.id) ?? [];
    let best: LocalIssueIndexEntry | null = null;
    let bestScore = 0;
    for (const iss of candidates) {
      const score = issueMatchesNumber(iss, targetNumNorm, targetNumSort);
      if (score > bestScore) {
        bestScore = score;
        best = iss;
      }
    }
    if (best) {
      return {
        issueId: best.id,
        matchedSource: ref.source,
        matchedExternalId: ref.issueId ?? primaryDb?.issueId ?? null,
      };
    }
  }

  // Priority 3: Normalized series title + issue number + volume/year tie-breaking
  const { cleanName, year: embeddedYear } = extractSeriesNameAndYear(book.series, null);
  const targetSeriesNorm = normalizeCompareName(cleanName);
  const candidateSeries = targetSeriesNorm ? index.seriesByNormTitle.get(targetSeriesNorm) ?? [] : [];

  if (candidateSeries.length > 0 && targetNumNorm) {
    const bookVolYear =
      book.volume !== null && book.volume >= 1900 && book.volume <= 2100 ? book.volume : null;
    const bookVolNum =
      book.volume !== null && book.volume > 0 && book.volume < 1000 ? book.volume : null;
    const desiredStartYear = bookVolYear ?? embeddedYear;

    let bestIssue: LocalIssueIndexEntry | null = null;
    let bestScore = -Infinity;

    for (const s of candidateSeries) {
      const sIssues = index.issuesBySeriesId.get(s.id) ?? [];
      for (const iss of sIssues) {
        const numScore = issueMatchesNumber(iss, targetNumNorm, targetNumSort);
        if (numScore <= 0) continue;

        let score = numScore;
        if (bookVolNum !== null && iss.volume !== null) {
          score += iss.volume === bookVolNum ? 30 : -10;
        }
        if (desiredStartYear !== null && s.startYear !== null) {
          const diff = Math.abs(desiredStartYear - s.startYear);
          if (diff === 0) score += 30;
          else if (diff === 1) score += 15;
          else score -= Math.min(25, diff);
        }
        if (book.year !== null && iss.year !== null) {
          const diff = Math.abs(book.year - iss.year);
          if (diff === 0) score += 25;
          else if (diff === 1) score += 10;
          else score -= Math.min(20, diff);
        }

        if (score > bestScore) {
          bestScore = score;
          bestIssue = iss;
        }
      }
    }

    if (bestIssue) {
      return {
        issueId: bestIssue.id,
        matchedSource: primaryDb?.source ?? null,
        matchedExternalId: primaryDb?.issueId ?? null,
      };
    }
  }

  return {
    issueId: null,
    matchedSource: primaryDb?.source ?? null,
    matchedExternalId: primaryDb?.issueId ?? null,
  };
}

export async function rematchMissingReadingListItems(
  readingListId: string
): Promise<{ rematchedCount: number; stillMissingCount: number }> {
  const missingItems = await db
    .select()
    .from(readingListItems)
    .where(and(eq(readingListItems.readingListId, readingListId), eq(readingListItems.matchStatus, 'MISSING')));

  if (missingItems.length === 0) {
    return { rematchedCount: 0, stillMissingCount: 0 };
  }

  const index = await buildLocalLibraryMatchIndex();
  let rematchedCount = 0;

  for (const item of missingItems) {
    if (!item.cblSeries) continue;
    const dbs: ParsedCblDatabaseRef[] = [];
    const src = normalizeProviderName(item.cblExternalSource);
    if (src && item.cblExternalIssueId) {
      dbs.push({ source: src, seriesId: null, issueId: item.cblExternalIssueId });
    }
    const result = matchCblBook(
      {
        series: item.cblSeries,
        number: item.cblNumber ?? null,
        volume: item.cblVolume ?? null,
        year: item.cblYear ?? null,
        databases: dbs,
      },
      index
    );

    if (result.issueId) {
      await db
        .update(readingListItems)
        .set({ issueId: result.issueId, matchStatus: 'MATCHED' })
        .where(eq(readingListItems.id, item.id));
      rematchedCount += 1;
    }
  }

  if (rematchedCount > 0) {
    await db
      .update(readingLists)
      .set({ updatedAt: Date.now() })
      .where(eq(readingLists.id, readingListId));
  }

  return {
    rematchedCount,
    stillMissingCount: missingItems.length - rematchedCount,
  };
}
