import type {
  Issue,
  IssueManifestResponse,
  ManifestPage,
  MediaType,
  PanelBox,
  ReadingListContext,
  ReadingProgress,
} from '@seanic-view/shared';

export const OFFLINE_PAGE_WIDTH = 1400;
export const OFFLINE_PAGE_QUALITY = 80;
export const MIN_FREE_QUOTA_BYTES = 30 * 1024 * 1024; // 30 MB safety headroom

export interface CachedManifestSnapshot {
  prevIssueId: string | null;
  nextIssueId: string | null;
  readingList: ReadingListContext | null;
  pages: ManifestPage[];
}

export interface DownloadedIssueRecord {
  issueId: string;
  userId: string;
  seriesId: string;
  seriesTitle: string;
  mediaType: MediaType;
  issue: Issue;
  series: IssueManifestResponse['series'];
  manifest: CachedManifestSnapshot;
  coverBlob: Blob | null;
  sizeBytes: number;
  pageCount: number;
  downloadedAt: number;
  width: number;
  quality: number;
  trim: boolean;
  localProgress: ReadingProgress | null;
}

export interface DownloadedPageRecord {
  issueId: string;
  pageIndex: number;
  blob: Blob;
  sizeBytes: number;
  panels?: PanelBox[] | null;
}

export interface PendingProgressRecord {
  issueId: string;
  currentPage: number;
  totalPages: number;
  isCompleted: boolean;
  activityDate: string;
  pagesViewedDelta: number;
  updatedAt: number;
}

export interface DownloadTaskState {
  issueId: string;
  status: 'queued' | 'downloading' | 'error';
  completedPages: number;
  totalPages: number;
  error?: string;
}

export interface StorageEstimateInfo {
  usedByAppBytes: number;
  quotaBytes: number | null;
  usageBytes: number | null;
}

export function formatBytes(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 MB';
  const kb = bytes / 1024;
  if (kb < 1024) return `${Math.max(1, Math.round(kb))} KB`;
  const mb = kb / 1024;
  if (mb < 1024) return `${mb >= 100 ? Math.round(mb) : mb.toFixed(1)} MB`;
  const gb = mb / 1024;
  return `${gb.toFixed(2)} GB`;
}
