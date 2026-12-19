import path from 'node:path';
import { XMLParser } from 'fast-xml-parser';

export interface ParsedIssueMetadata {
  title: string;
  issueNumberText: string | null;
  issueNumberSort: number | null;
  volume: number | null;
  year: number | null;
  summary: string | null;
  writer: string | null;
  penciller: string | null;
  publisher: string | null;
  tags: string[];
  characters: string[];
  teams: string[];
  storyArcs: string[];
  releaseDate: string | null;
  hasComicInfo: boolean;
  coverPageIndex: number | null;
}

const xmlParser = new XMLParser({
  ignoreAttributes: false,
  attributeNamePrefix: '@_',
  trimValues: true,
  parseTagValue: false,
  parseAttributeValue: false,
});

function asCleanString(value: unknown): string | null {
  if (typeof value === 'string') {
    const trimmed = value.trim();
    return trimmed.length > 0 ? trimmed : null;
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return String(value);
  }
  return null;
}

function asInt(value: unknown, min: number, max: number): number | null {
  const str = asCleanString(value);
  if (!str) return null;
  const num = Number.parseInt(str, 10);
  if (!Number.isFinite(num) || num < min || num > max) return null;
  return num;
}

export function parseIssueNumberSort(text: string): number | null {
  const cleaned = text.trim().replace(/^#/, '');
  if (!cleaned) return null;

  // Handle "12.5", "001", "0.5", "1A" -> 1, "1B" -> 1.001
  const match = /^(-?\d+(?:\.\d+)?)([a-zA-Z])?$/.exec(cleaned);
  if (match) {
    const base = Number.parseFloat(match[1]!);
    if (!Number.isFinite(base)) return null;
    const suffix = match[2];
    if (suffix) {
      const offset = (suffix.toUpperCase().charCodeAt(0) - 64) * 0.001;
      return base + offset;
    }
    return base;
  }

  // Handle "1/2"
  if (cleaned === '1/2' || cleaned === '½') return 0.5;

  // Handle "Annual 1" -> place cleanly after standard numbers? Keep numeric extraction if needed
  const annualMatch = /^annual\s*#?(\d+(?:\.\d+)?)$/i.exec(cleaned);
  if (annualMatch) {
    const base = Number.parseFloat(annualMatch[1]!);
    return Number.isFinite(base) ? 100000 + base : null;
  }

  const specialMatch = /^(?:special|extra)\s*#?(\d+(?:\.\d+)?)$/i.exec(cleaned);
  if (specialMatch) {
    const base = Number.parseFloat(specialMatch[1]!);
    return Number.isFinite(base) ? 200000 + base : null;
  }

  return null;
}

function normalizeIssueNumberDisplay(raw: string): string {
  const trimmed = raw.trim().replace(/^#/, '');
  // Strip leading zeros on pure integer/decimal tokens: "001" -> "1", "001.5" -> "1.5", "000" -> "0"
  const numMatch = /^0+(\d+(?:\.\d+)?[a-zA-Z]?)$/.exec(trimmed);
  return numMatch ? numMatch[1]! : trimmed;
}

function parseFromFilename(fileName: string): {
  title: string;
  issueNumberText: string | null;
  issueNumberSort: number | null;
  volume: number | null;
  year: number | null;
} {
  const ext = path.extname(fileName);
  const rawBase = fileName.slice(0, fileName.length - ext.length);
  const normalized = rawBase.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();

  // Extract 4-digit year in parentheses/brackets first
  let year: number | null = null;
  const yearParenMatches = [...normalized.matchAll(/[\(\[](\d{4})[\)\]]/g)];
  for (const m of yearParenMatches) {
    const candidate = Number.parseInt(m[1]!, 10);
    if (candidate >= 1880 && candidate <= 2100) {
      year = candidate;
      break;
    }
  }

  // Strip parenthetical and bracketed tags for number/volume parsing
  const stripped = normalized
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\[[^\]]*\]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  // Extract volume (e.g., v1, v02, Vol. 3, Volume 4)
  let volume: number | null = null;
  const volRegex = /\b(?:v|vol\.?|volume)\s*(\d{1,3})\b/i;
  const volMatch = volRegex.exec(stripped);
  let withoutVol = stripped;
  if (volMatch) {
    const parsedVol = Number.parseInt(volMatch[1]!, 10);
    if (Number.isFinite(parsedVol) && parsedVol >= 0 && parsedVol <= 999) {
      volume = parsedVol;
      withoutVol = `${stripped.slice(0, volMatch.index)} ${stripped.slice(volMatch.index + volMatch[0].length)}`
        .replace(/\s+/g, ' ')
        .trim();
    }
  }

  // Remove "of NN" suffix before checking issue numbers
  const withoutOfTotal = withoutVol.replace(/\bof\s+\d+\b/gi, '').replace(/\s+/g, ' ').trim();

  let issueNumberText: string | null = null;

  // Priority 1: Explicit `#` token (e.g. "TMNT #001", "Batman #12.5", "X-Men #1A")
  const hashMatch = /#\s*(\d+(?:\.\d+)?[a-zA-Z]?)\b/.exec(withoutOfTotal);
  if (hashMatch) {
    issueNumberText = normalizeIssueNumberDisplay(hashMatch[1]!);
  }

  // Priority 2: Annual / Special
  if (!issueNumberText) {
    const annualMatch = /\b(annual|special|extra)\s*#?\s*(\d+(?:\.\d+)?)\b/i.exec(withoutOfTotal);
    if (annualMatch) {
      const kind = annualMatch[1]!.charAt(0).toUpperCase() + annualMatch[1]!.slice(1).toLowerCase();
      issueNumberText = `${kind} ${normalizeIssueNumberDisplay(annualMatch[2]!)}`;
    }
  }

  // Priority 3: "Issue 05" / "No. 5" / "Iss. 5"
  if (!issueNumberText) {
    const issueWordMatch = /\b(?:issue|iss\.?|no\.?)\s*(\d+(?:\.\d+)?[a-zA-Z]?)\b/i.exec(withoutOfTotal);
    if (issueWordMatch) {
      issueNumberText = normalizeIssueNumberDisplay(issueWordMatch[1]!);
    }
  }

  // Priority 4: Trailing standalone number (e.g. "TMNT 001", "strip-01", "Nintendo Power 042")
  if (!issueNumberText) {
    const trailingMatch = /(?:^|[\s\-–—])(\d+(?:\.\d+)?)(?:\s*$)/.exec(withoutOfTotal);
    if (trailingMatch) {
      const candidate = trailingMatch[1]!;
      const numeric = Number.parseFloat(candidate);
      // Avoid misreading a bare 4-digit year as issue # when no other year was found
      const looksLikeYear = /^\d{4}$/.test(candidate) && numeric >= 1900 && numeric <= 2100 && year === null;
      if (looksLikeYear) {
        year = numeric;
      } else {
        issueNumberText = normalizeIssueNumberDisplay(candidate);
      }
    }
  }

  // Priority 5: Leading number (e.g. "01 - The Beginning.cbz")
  if (!issueNumberText) {
    const leadingMatch = /^(\d{1,4}(?:\.\d+)?)\s*[-–—.\s]+/.exec(withoutOfTotal);
    if (leadingMatch) {
      issueNumberText = normalizeIssueNumberDisplay(leadingMatch[1]!);
    }
  }

  const issueNumberSort = issueNumberText ? parseIssueNumberSort(issueNumberText) : null;
  const title = stripped.length > 0 ? stripped : normalized || fileName;

  return {
    title,
    issueNumberText,
    issueNumberSort,
    volume,
    year,
  };
}

function splitTagList(value: unknown): string[] {
  const str = asCleanString(value);
  if (!str) return [];
  return str
    .split(/[,;]/)
    .map((part) => part.trim())
    .filter((part) => part.length > 0);
}

function extractFrontCoverIndex(comicInfo: Record<string, unknown>): number | null {
  const pagesNode = comicInfo.Pages;
  if (!pagesNode || typeof pagesNode !== 'object') return null;
  const rawPage = (pagesNode as Record<string, unknown>).Page;
  const pageList = Array.isArray(rawPage) ? rawPage : rawPage ? [rawPage] : [];

  for (const item of pageList) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const type = asCleanString(rec['@_Type'])?.toLowerCase();
    if (type === 'frontcover') {
      const idx = asInt(rec['@_Image'], 0, 100000);
      if (idx !== null) return idx;
    }
  }
  return null;
}

export function parseIssueMetadata(fileName: string, comicInfoXml: string | null): ParsedIssueMetadata {
  const fromFile = parseFromFilename(fileName);

  const result: ParsedIssueMetadata = {
    title: fromFile.title,
    issueNumberText: fromFile.issueNumberText,
    issueNumberSort: fromFile.issueNumberSort,
    volume: fromFile.volume,
    year: fromFile.year,
    summary: null,
    writer: null,
    penciller: null,
    publisher: null,
    tags: [],
    characters: [],
    teams: [],
    storyArcs: [],
    releaseDate: null,
    hasComicInfo: false,
    coverPageIndex: null,
  };

  if (!comicInfoXml) return result;

  try {
    const cleanedXml = comicInfoXml.replace(/^\uFEFF/, '');
    const parsed = xmlParser.parse(cleanedXml) as Record<string, unknown> | undefined;
    const root = parsed?.ComicInfo;
    if (!root || typeof root !== 'object') {
      return result;
    }

    const ci = root as Record<string, unknown>;
    result.hasComicInfo = true;

    const ciTitle = asCleanString(ci.Title);
    const ciNumber = asCleanString(ci.Number);
    const ciVolume = asInt(ci.Volume, 0, 9999);
    const ciYear = asInt(ci.Year, 1800, 2150);

    if (ciTitle) result.title = ciTitle;
    if (ciNumber) {
      result.issueNumberText = normalizeIssueNumberDisplay(ciNumber);
      result.issueNumberSort = parseIssueNumberSort(result.issueNumberText);
    }
    if (ciVolume !== null) result.volume = ciVolume;
    if (ciYear !== null) result.year = ciYear;

    result.summary = asCleanString(ci.Summary);
    result.writer = asCleanString(ci.Writer);
    result.penciller = asCleanString(ci.Penciller);
    result.publisher = asCleanString(ci.Publisher);

    const tagSet = new Set<string>();
    for (const tag of [...splitTagList(ci.Genre), ...splitTagList(ci.Tags)]) {
      tagSet.add(tag);
    }
    result.tags = [...tagSet];

    result.characters = [...new Set(splitTagList(ci.Characters))];
    result.teams = [...new Set(splitTagList(ci.Teams))];
    result.storyArcs = [...new Set(splitTagList(ci.StoryArc))];

    const ciMonth = asInt(ci.Month, 1, 12);
    const ciDay = asInt(ci.Day, 1, 31);
    if (ciYear !== null) {
      if (ciMonth !== null && ciDay !== null) {
        result.releaseDate = `${ciYear}-${String(ciMonth).padStart(2, '0')}-${String(ciDay).padStart(2, '0')}`;
      } else if (ciMonth !== null) {
        result.releaseDate = `${ciYear}-${String(ciMonth).padStart(2, '0')}`;
      } else {
        result.releaseDate = String(ciYear);
      }
    }

    result.coverPageIndex = extractFrontCoverIndex(ci);
  } catch (err) {
    console.warn(`[scanner] Failed to parse ComicInfo.xml for ${fileName}:`, err);
  }

  return result;
}
