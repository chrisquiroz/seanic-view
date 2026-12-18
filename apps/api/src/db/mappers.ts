import type { Bookmark, Issue, IssuePageMeta, ReadingProgress, Series } from '@seanic-view/shared';
import type { BookmarkRow, IssueRow, ReadingProgressRow, SeriesRow } from './schema.js';

export function toSeriesDto(row: SeriesRow): Series {
  return {
    id: row.id,
    libraryRootId: row.libraryRootId,
    mediaType: row.mediaType,
    title: row.title,
    sortTitle: row.sortTitle,
    franchiseGroup: row.franchiseGroup ?? null,
    folderPath: row.folderPath,
    coverIssueId: row.coverIssueId ?? null,
    issueCount: row.issueCount,
    summary: row.summary ?? null,
    publisher: row.publisher ?? null,
    startYear: row.startYear ?? null,
    externalSource: row.externalSource ?? null,
    externalId: row.externalId ?? null,
    metadataUpdatedAt: row.metadataUpdatedAt ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function parseTagsJson(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((item): item is string => typeof item === 'string' && item.trim().length > 0);
  } catch {
    return [];
  }
}

export function parsePagesJson(raw: string): IssuePageMeta[] {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: IssuePageMeta[] = [];
    for (const item of parsed) {
      if (typeof item !== 'object' || item === null) continue;
      const rec = item as Record<string, unknown>;
      if (typeof rec.index === 'number' && typeof rec.name === 'string') {
        const entry: IssuePageMeta = { index: rec.index, name: rec.name };
        if (typeof rec.width === 'number' && rec.width > 0) entry.width = rec.width;
        if (typeof rec.height === 'number' && rec.height > 0) entry.height = rec.height;
        out.push(entry);
      }
    }
    return out;
  } catch {
    return [];
  }
}

export function toIssueDto(row: IssueRow): Issue {
  return {
    id: row.id,
    seriesId: row.seriesId,
    libraryRootId: row.libraryRootId,
    filePath: row.filePath,
    fileName: row.fileName,
    fileExtension: row.fileExtension,
    fileSize: row.fileSize,
    fileMtimeMs: row.fileMtimeMs,
    title: row.title,
    issueNumberText: row.issueNumberText ?? null,
    issueNumberSort: row.issueNumberSort ?? null,
    volume: row.volume ?? null,
    year: row.year ?? null,
    pageCount: row.pageCount,
    coverWidth: row.coverWidth ?? null,
    coverHeight: row.coverHeight ?? null,
    summary: row.summary ?? null,
    writer: row.writer ?? null,
    penciller: row.penciller ?? null,
    publisher: row.publisher ?? null,
    tags: parseTagsJson(row.tags),
    hasComicInfo: row.hasComicInfo,
    externalSource: row.externalSource ?? null,
    externalId: row.externalId ?? null,
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function toProgressDto(row: ReadingProgressRow): ReadingProgress {
  return {
    id: row.id,
    userId: row.userId,
    issueId: row.issueId,
    currentPage: row.currentPage,
    totalPages: row.totalPages,
    isCompleted: row.isCompleted,
    updatedAt: row.updatedAt,
  };
}

export function toBookmarkDto(row: BookmarkRow): Bookmark {
  return {
    id: row.id,
    userId: row.userId,
    issueId: row.issueId,
    pageIndex: row.pageIndex,
    label: row.label ?? null,
    createdAt: row.createdAt,
  };
}

export function compareIssues(a: Pick<IssueRow, 'issueNumberSort' | 'volume' | 'fileName'>, b: Pick<IssueRow, 'issueNumberSort' | 'volume' | 'fileName'>): number {
  const aHasNum = a.issueNumberSort !== null && a.issueNumberSort !== undefined && Number.isFinite(a.issueNumberSort);
  const bHasNum = b.issueNumberSort !== null && b.issueNumberSort !== undefined && Number.isFinite(b.issueNumberSort);

  if (aHasNum && bHasNum) {
    if (a.issueNumberSort! !== b.issueNumberSort!) {
      return a.issueNumberSort! - b.issueNumberSort!;
    }
  } else if (aHasNum) {
    return -1;
  } else if (bHasNum) {
    return 1;
  }

  const aVol = a.volume ?? Number.MAX_SAFE_INTEGER;
  const bVol = b.volume ?? Number.MAX_SAFE_INTEGER;
  if (aVol !== bVol) return aVol - bVol;

  return a.fileName.localeCompare(b.fileName, 'en', { numeric: true, sensitivity: 'base' });
}
