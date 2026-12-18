import type {
  AuthStatusResponse,
  Bookmark,
  BrowseResponse,
  CreatedInviteResponse,
  InviteCheckResponse,
  InviteToken,
  IssueDetailResponse,
  IssueManifestResponse,
  LibraryGridItem,
  LibraryRoot,
  LibraryViewMode,
  MediaFilter,
  MediaType,
  PagePanelsResponse,
  ReaderPreferences,
  ReadingProgress,
  ScanStatus,
  SeriesDetailResponse,
  User,
} from '@seanic-view/shared';

export class ApiError extends Error {
  public readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

async function requestJson<T>(url: string, init?: RequestInit): Promise<T> {
  const headers = new Headers(init?.headers);
  if (init?.body !== undefined && !headers.has('Content-Type')) {
    headers.set('Content-Type', 'application/json');
  }

  const res = await fetch(url, {
    ...init,
    headers,
    credentials: 'include',
  });

  if (!res.ok) {
    let message = `Request failed (${res.status})`;
    try {
      const data = (await res.json()) as { error?: string };
      if (data?.error) message = data.error;
    } catch {
      // Ignore non-JSON error bodies
    }
    throw new ApiError(res.status, message);
  }

  return (await res.json()) as T;
}

export const api = {
  auth: {
    status: () => requestJson<AuthStatusResponse>('/api/auth/status'),
    setup: (payload: { username: string; displayName: string; password: string }) =>
      requestJson<{ user: User }>('/api/auth/setup', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    login: (payload: { username: string; password: string }) =>
      requestJson<{ user: User }>('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    logout: () => requestJson<{ ok: boolean }>('/api/auth/logout', { method: 'POST' }),
    checkInvite: (token: string) =>
      requestJson<InviteCheckResponse>(`/api/auth/invite/${encodeURIComponent(token)}`),
    register: (payload: { token: string; username: string; displayName: string; password: string }) =>
      requestJson<{ user: User }>('/api/auth/register', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
  },
  library: {
    list: (params: {
      mediaType: MediaFilter;
      view: LibraryViewMode;
      q?: string;
      franchise?: string | null;
    }) => {
      const search = new URLSearchParams();
      search.set('mediaType', params.mediaType);
      search.set('view', params.view);
      if (params.q && params.q.trim()) search.set('q', params.q.trim());
      if (params.franchise) search.set('franchise', params.franchise);
      return requestJson<{ items: LibraryGridItem[]; total: number }>(`/api/library/series?${search.toString()}`);
    },
    getSeries: (id: string) => requestJson<SeriesDetailResponse>(`/api/library/series/${encodeURIComponent(id)}`),
    getIssue: (id: string) => requestJson<IssueDetailResponse>(`/api/library/issues/${encodeURIComponent(id)}`),
  },
  admin: {
    browseFs: (folderPath?: string | null) => {
      const search = folderPath ? `?path=${encodeURIComponent(folderPath)}` : '';
      return requestJson<BrowseResponse>(`/api/admin/fs/browse${search}`);
    },
    listLibraries: () => requestJson<{ libraries: LibraryRoot[] }>('/api/admin/libraries'),
    createLibrary: (payload: { name: string; path: string; mediaType: MediaType }) =>
      requestJson<{ library: LibraryRoot }>('/api/admin/libraries', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    deleteLibrary: (id: string) =>
      requestJson<{ ok: boolean }>(`/api/admin/libraries/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }),
    startScan: (payload?: { libraryRootId?: string; forceRescan?: boolean }) =>
      requestJson<ScanStatus>('/api/admin/scan', {
        method: 'POST',
        body: JSON.stringify(payload ?? {}),
      }),
    getScanStatus: () => requestJson<ScanStatus>('/api/admin/scan/status'),
    listInvites: () => requestJson<{ invites: InviteToken[] }>('/api/admin/invites'),
    createInvite: (payload: { label?: string; expiresInDays?: number | null }) =>
      requestJson<CreatedInviteResponse>('/api/admin/invites', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    deleteInvite: (id: string) =>
      requestJson<{ ok: boolean }>(`/api/admin/invites/${encodeURIComponent(id)}`, {
        method: 'DELETE',
      }),
  },
  reader: {
    getManifest: (issueId: string) =>
      requestJson<IssueManifestResponse>(`/api/issues/${encodeURIComponent(issueId)}/manifest`),
    getPanels: (issueId: string, pageIndex: number, trim = false) =>
      requestJson<PagePanelsResponse>(
        `/api/issues/${encodeURIComponent(issueId)}/pages/${pageIndex}/panels?trim=${trim ? 1 : 0}`
      ),
    getProgress: (issueId: string) =>
      requestJson<{ progress: ReadingProgress | null }>(`/api/issues/${encodeURIComponent(issueId)}/progress`),
    saveProgress: (
      issueId: string,
      payload: {
        currentPage: number;
        totalPages: number;
        isCompleted?: boolean;
        activityDate?: string;
        pagesViewedDelta?: number;
      },
      options?: { keepalive?: boolean }
    ) =>
      requestJson<{ progress: ReadingProgress }>(`/api/issues/${encodeURIComponent(issueId)}/progress`, {
        method: 'PUT',
        body: JSON.stringify(payload),
        keepalive: options?.keepalive,
      }),
    markProgress: (issueId: string, isCompleted: boolean, activityDate?: string) =>
      requestJson<{ progress: ReadingProgress | null }>(
        `/api/issues/${encodeURIComponent(issueId)}/progress/mark`,
        {
          method: 'POST',
          body: JSON.stringify({ isCompleted, activityDate }),
        }
      ),
    listBookmarks: (issueId: string) =>
      requestJson<{ bookmarks: Bookmark[] }>(`/api/issues/${encodeURIComponent(issueId)}/bookmarks`),
    saveBookmark: (issueId: string, pageIndex: number, label?: string | null) =>
      requestJson<{ bookmark: Bookmark }>(`/api/issues/${encodeURIComponent(issueId)}/bookmarks`, {
        method: 'POST',
        body: JSON.stringify({ pageIndex, label: label ?? null }),
      }),
    deleteBookmark: (bookmarkId: string) =>
      requestJson<{ ok: boolean }>(`/api/bookmarks/${encodeURIComponent(bookmarkId)}`, {
        method: 'DELETE',
      }),
    getPreferences: () =>
      requestJson<{ preferences: ReaderPreferences; updatedAt: number | null }>('/api/me/preferences'),
    savePreferences: (payload: Partial<ReaderPreferences>) =>
      requestJson<{ preferences: ReaderPreferences; updatedAt: number }>('/api/me/preferences', {
        method: 'PUT',
        body: JSON.stringify(payload),
      }),
  },
  media: {
    coverUrl: (issueId: string) => `/api/issues/${encodeURIComponent(issueId)}/cover`,
    pageUrl: (issueId: string, pageIndex: number, width = 1600, quality = 82, trim = false) =>
      `/api/issues/${encodeURIComponent(issueId)}/pages/${pageIndex}?width=${width}&quality=${quality}${trim ? '&trim=1' : ''}`,
  },
};

export function getLocalActivityDate(): string {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, '0');
  const d = String(now.getDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

export function formatMediaTypeLabel(mediaType: MediaType): string {
  switch (mediaType) {
    case 'COMIC':
      return 'Comic';
    case 'STRIP':
      return 'Comic Strip';
    case 'MAGAZINE':
      return 'Magazine';
  }
}

export function formatMediaTypeShort(mediaType: MediaType): string {
  switch (mediaType) {
    case 'COMIC':
      return 'Comic';
    case 'STRIP':
      return 'Strip';
    case 'MAGAZINE':
      return 'Magazine';
  }
}

export function formatIssueNumber(text: string | null): string | null {
  if (!text) return null;
  if (/^(annual|special|extra)\b/i.test(text)) return text;
  return `#${text}`;
}
