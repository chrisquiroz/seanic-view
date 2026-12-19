import type {
  Bookmark,
  Issue,
  IssuePageMeta,
  ReadingProgress,
  Series,
  UserIssueMeta,
  UserSeriesMeta,
} from '@seanic-view/shared';
import type {
  BookmarkRow,
  IssueRow,
  ReadingProgressRow,
  SeriesRow,
  UserIssueMetaRow,
  UserSeriesMetaRow,
} from './schema.js';

export function parseTagsJson(raw: string | null | undefined): string[] {
  if (!raw) return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter((item): item is string => typeof item === 'string' && item.trim().length > 0)
      .map((s) => s.trim());
  } catch {
    return [];
  }
}

export function extractCoverVersion(fileName: string | null | undefined, fallbackTs: number): number | null {
  if (!fileName) return null;
  const match = /_(\d{10,})\.webp$/i.exec(fileName);
  if (match && match[1]) {
    const parsed = Number.parseInt(match[1], 10);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return fallbackTs;
}

export function buildSeriesCoverUrl(
  seriesId: string,
  customCoverPath: string | null | undefined,
  fallbackTs: number
): { customCoverUrl: string | null; customCoverUpdatedAt: number | null } {
  if (!customCoverPath) {
    return { customCoverUrl: null, customCoverUpdatedAt: null };
  }
  const version = extractCoverVersion(customCoverPath, fallbackTs);
  return {
    customCoverUrl: `/api/series/${encodeURIComponent(seriesId)}/cover?v=${version ?? fallbackTs}`,
    customCoverUpdatedAt: version,
  };
}

export function buildFranchiseCoverUrl(
  displayName: string,
  customCoverPath: string | null | undefined,
  fallbackTs: number
): { customCoverUrl: string | null; customCoverUpdatedAt: number | null } {
  if (!customCoverPath) {
    return { customCoverUrl: null, customCoverUpdatedAt: null };
  }
  const version = extractCoverVersion(customCoverPath, fallbackTs);
  return {
    customCoverUrl: `/api/franchises/${encodeURIComponent(displayName)}/cover?v=${version ?? fallbackTs}`,
    customCoverUpdatedAt: version,
  };
}

export function toSeriesDto(row: SeriesRow): Series {
  const { customCoverUrl, customCoverUpdatedAt } = buildSeriesCoverUrl(
    row.id,
    row.customCoverPath,
    row.updatedAt
  );
  return {
    id: row.id,
    libraryRootId: row.libraryRootId,
    mediaType: row.mediaType,
    title: row.title,
    sortTitle: row.sortTitle,
    franchiseGroup: row.franchiseGroup ?? null,
    folderPath: row.folderPath,
    coverIssueId: row.coverIssueId ?? null,
    customCoverUrl,
    customCoverUpdatedAt,
    issueCount: row.issueCount,
    summary: row.summary ?? null,
    publisher: row.publisher ?? null,
    startYear: row.startYear ?? null,
    characters: parseTagsJson(row.characters),
    teams: parseTagsJson(row.teams),
    storyArcs: parseTagsJson(row.storyArcs),
    releaseDate: row.releaseDate ?? null,
    externalSource: row.externalSource ?? null,
    externalId: row.externalId ?? null,
    metadataUpdatedAt: row.metadataUpdatedAt ?? null,
    metadataMatchedAt: row.metadataMatchedAt ?? null,
    metadataLocked: Boolean(row.metadataLocked),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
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

export type IssueSummaryRow = Omit<IssueRow, 'pagesJson' | 'dimensionsProbed'>;

export function toIssueDto(row: IssueSummaryRow): Issue {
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
    characters: parseTagsJson(row.characters),
    teams: parseTagsJson(row.teams),
    storyArcs: parseTagsJson(row.storyArcs),
    releaseDate: row.releaseDate ?? null,
    hasComicInfo: row.hasComicInfo,
    externalSource: row.externalSource ?? null,
    externalId: row.externalId ?? null,
    metadataMatchedAt: row.metadataMatchedAt ?? null,
    metadataLocked: Boolean(row.metadataLocked),
    createdAt: row.createdAt,
    updatedAt: row.updatedAt,
  };
}

export function toUserSeriesMetaDto(row: UserSeriesMetaRow | undefined | null): UserSeriesMeta {
  return {
    isFavorite: Boolean(row?.isFavorite),
    wantToRead: Boolean(row?.wantToRead),
    rating: row?.rating ?? null,
    updatedAt: row?.updatedAt ?? null,
  };
}

export function toUserIssueMetaDto(row: UserIssueMetaRow | undefined | null): UserIssueMeta {
  return {
    isFavorite: Boolean(row?.isFavorite),
    rating: row?.rating ?? null,
    updatedAt: row?.updatedAt ?? null,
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
