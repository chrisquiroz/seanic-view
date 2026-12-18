import type {
  AuthStatusResponse,
  BrowseResponse,
  CreatedInviteResponse,
  InviteCheckResponse,
  InviteToken,
  IssueDetailResponse,
  LibraryGridItem,
  LibraryRoot,
  LibraryViewMode,
  MediaFilter,
  MediaType,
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
  media: {
    coverUrl: (issueId: string) => `/api/issues/${encodeURIComponent(issueId)}/cover`,
    pageUrl: (issueId: string, pageIndex: number, width = 1600, quality = 82) =>
      `/api/issues/${encodeURIComponent(issueId)}/pages/${pageIndex}?width=${width}&quality=${quality}`,
  },
};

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
