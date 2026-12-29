import type {
  AdminServerInfoResponse,
  AdminUsersActivityResponse,
  AuthStatusResponse,
  Bookmark,
  BrowseResponse,
  CreatedInviteResponse,
  CustomCoverResponse,
  DuplicateCluster,
  DuplicateScanStatus,
  FranchiseSummaryOption,
  HomeDashboardResponse,
  InviteCheckResponse,
  InviteToken,
  Issue,
  IssueDetailResponse,
  IssueManifestResponse,
  IssueSearchResult,
  LibraryFiltersResponse,
  LibraryGridItem,
  LibraryReadStatusFilter,
  LibraryRoot,
  LibrarySortOption,
  LibraryViewMode,
  MediaFilter,
  MediaType,
  MetadataMatchStatus,
  MetadataProvider,
  MetadataSettingsResponse,
  PagePanelsResponse,
  PersonalStatsResponse,
  QuickShelfSummary,
  ReaderPreferences,
  ReadingListDetailResponse,
  ReadingListSummary,
  ReadingProgress,
  RematchReadingListResponse,
  ScanStatus,
  Series,
  SeriesDetailResponse,
  ShelfDetailResponse,
  ShelfMembership,
  ShelfSummary,
  ShelfType,
  SkippedPageRule,
  SmartShelfRules,
  TestMetadataProviderResponse,
  ThemeId,
  UpdateFranchiseMetaRequest,
  UpdateIssueMetadataRequest,
  UpdateMetadataSettingsRequest,
  UpdateSeriesMetadataRequest,
  User,
  UserIssueMeta,
  UserRole,
  UserSeriesMeta,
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
  home: {
    get: () => requestJson<HomeDashboardResponse>('/api/home'),
  },
  account: {
    updateTheme: (themeId: ThemeId) =>
      requestJson<{ user: User }>('/api/me/theme', {
        method: 'PUT',
        body: JSON.stringify({ themeId }),
      }),
    updateProfile: (payload: { displayName: string }) =>
      requestJson<{ user: User }>('/api/me/profile', {
        method: 'PUT',
        body: JSON.stringify(payload),
      }),
    changePassword: (payload: { currentPassword: string; newPassword: string }) =>
      requestJson<{ ok: boolean }>('/api/me/password', {
        method: 'PUT',
        body: JSON.stringify(payload),
      }),
    getStats: () => requestJson<PersonalStatsResponse>('/api/me/stats'),
    updateOfflineDownloadsCount: (count: number) =>
      requestJson<{ offlineDownloadsCount: number }>('/api/me/offline-downloads-count', {
        method: 'PUT',
        body: JSON.stringify({ count }),
      }),
  },
  userMeta: {
    getSeries: (seriesId: string) =>
      requestJson<{ meta: UserSeriesMeta }>(`/api/me/series/${encodeURIComponent(seriesId)}/meta`),
    updateSeries: (
      seriesId: string,
      payload: { isFavorite?: boolean; wantToRead?: boolean; rating?: number | null }
    ) =>
      requestJson<{ meta: UserSeriesMeta }>(`/api/me/series/${encodeURIComponent(seriesId)}/meta`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      }),
    getIssue: (issueId: string) =>
      requestJson<{ meta: UserIssueMeta }>(`/api/me/issues/${encodeURIComponent(issueId)}/meta`),
    updateIssue: (issueId: string, payload: { isFavorite?: boolean; rating?: number | null }) =>
      requestJson<{ meta: UserIssueMeta }>(`/api/me/issues/${encodeURIComponent(issueId)}/meta`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      }),
  },
  shelves: {
    list: () => requestJson<{ shelves: ShelfSummary[]; quick: QuickShelfSummary }>('/api/me/shelves'),
    get: (id: string) => requestJson<ShelfDetailResponse>(`/api/me/shelves/${encodeURIComponent(id)}`),
    getQuick: (kind: 'favorites' | 'want-to-read') =>
      requestJson<ShelfDetailResponse>(`/api/me/shelves/quick/${encodeURIComponent(kind)}`),
    create: (payload: {
      name: string;
      description?: string | null;
      type: ShelfType;
      rules?: SmartShelfRules | null;
    }) =>
      requestJson<{ shelf: ShelfSummary }>('/api/me/shelves', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    update: (
      id: string,
      payload: { name?: string; description?: string | null; rules?: SmartShelfRules | null }
    ) =>
      requestJson<{ shelf: ShelfSummary }>(`/api/me/shelves/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      }),
    delete: (id: string) =>
      requestJson<{ ok: boolean }>(`/api/me/shelves/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    memberships: (target: { seriesId?: string; issueId?: string }) => {
      const qs = new URLSearchParams();
      if (target.seriesId) qs.set('seriesId', target.seriesId);
      if (target.issueId) qs.set('issueId', target.issueId);
      return requestJson<{ memberships: ShelfMembership[] }>(`/api/me/shelves/memberships?${qs.toString()}`);
    },
    addItem: (shelfId: string, payload: { seriesId?: string; issueId?: string }) =>
      requestJson<{ itemId: string; alreadyPresent?: boolean }>(
        `/api/me/shelves/${encodeURIComponent(shelfId)}/items`,
        {
          method: 'POST',
          body: JSON.stringify(payload),
        }
      ),
    removeItem: (shelfId: string, itemId: string) =>
      requestJson<{ ok: boolean }>(
        `/api/me/shelves/${encodeURIComponent(shelfId)}/items/${encodeURIComponent(itemId)}`,
        { method: 'DELETE' }
      ),
  },
  library: {
    list: (params: {
      mediaType: MediaFilter;
      view: LibraryViewMode;
      q?: string;
      franchise?: string | null;
      publisher?: string | null;
      yearFrom?: number | null;
      yearTo?: number | null;
      status?: LibraryReadStatusFilter;
      sort?: LibrarySortOption;
    }) => {
      const search = new URLSearchParams();
      search.set('mediaType', params.mediaType);
      search.set('view', params.view);
      if (params.q && params.q.trim()) search.set('q', params.q.trim());
      if (params.franchise) search.set('franchise', params.franchise);
      if (params.publisher) search.set('publisher', params.publisher);
      if (params.yearFrom) search.set('yearFrom', String(params.yearFrom));
      if (params.yearTo) search.set('yearTo', String(params.yearTo));
      if (params.status && params.status !== 'all') search.set('status', params.status);
      if (params.sort && params.sort !== 'title-asc') search.set('sort', params.sort);
      return requestJson<{ items: LibraryGridItem[]; total: number }>(`/api/library/series?${search.toString()}`);
    },
    getFilters: (mediaType?: MediaFilter, franchise?: string | null) => {
      const search = new URLSearchParams();
      if (mediaType && mediaType !== 'ALL') search.set('mediaType', mediaType);
      if (franchise && franchise.trim()) search.set('franchise', franchise.trim());
      const qs = search.toString();
      return requestJson<LibraryFiltersResponse>(`/api/library/filters${qs ? `?${qs}` : ''}`);
    },
    listFranchises: (mediaType?: MediaFilter) => {
      const qs = mediaType && mediaType !== 'ALL' ? `?mediaType=${encodeURIComponent(mediaType)}` : '';
      return requestJson<{ franchises: FranchiseSummaryOption[] }>(`/api/library/franchises${qs}`);
    },
    getSeries: (id: string) => requestJson<SeriesDetailResponse>(`/api/library/series/${encodeURIComponent(id)}`),
    getIssue: (id: string) => requestJson<IssueDetailResponse>(`/api/library/issues/${encodeURIComponent(id)}`),
    searchIssues: (q: string, limit = 25) => {
      const search = new URLSearchParams();
      search.set('q', q.trim());
      search.set('limit', String(limit));
      return requestJson<{ results: IssueSearchResult[] }>(`/api/library/issues/search?${search.toString()}`);
    },
  },
  readingLists: {
    list: () => requestJson<{ lists: ReadingListSummary[] }>('/api/reading-lists'),
    create: (payload: { name: string; description?: string | null; isSharedWithAll?: boolean }) =>
      requestJson<{ list: ReadingListSummary }>('/api/reading-lists', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    importCbl: (payload: {
      xml: string;
      fileName?: string;
      name?: string;
      description?: string | null;
      isSharedWithAll?: boolean;
    }) =>
      requestJson<{ list: ReadingListSummary }>('/api/reading-lists/import-cbl', {
        method: 'POST',
        body: JSON.stringify(payload),
      }),
    get: (id: string) => requestJson<ReadingListDetailResponse>(`/api/reading-lists/${encodeURIComponent(id)}`),
    update: (
      id: string,
      payload: { name?: string; description?: string | null; isSharedWithAll?: boolean }
    ) =>
      requestJson<{ list: ReadingListSummary }>(`/api/reading-lists/${encodeURIComponent(id)}`, {
        method: 'PUT',
        body: JSON.stringify(payload),
      }),
    delete: (id: string) =>
      requestJson<{ ok: boolean }>(`/api/reading-lists/${encodeURIComponent(id)}`, { method: 'DELETE' }),
    addItem: (listId: string, issueId: string) =>
      requestJson<{ itemId: string }>(`/api/reading-lists/${encodeURIComponent(listId)}/items`, {
        method: 'POST',
        body: JSON.stringify({ issueId }),
      }),
    linkItem: (listId: string, itemId: string, issueId: string | null) =>
      requestJson<{ ok: boolean }>(
        `/api/reading-lists/${encodeURIComponent(listId)}/items/${encodeURIComponent(itemId)}`,
        {
          method: 'PATCH',
          body: JSON.stringify({ issueId }),
        }
      ),
    removeItem: (listId: string, itemId: string) =>
      requestJson<{ ok: boolean }>(
        `/api/reading-lists/${encodeURIComponent(listId)}/items/${encodeURIComponent(itemId)}`,
        { method: 'DELETE' }
      ),
    reorder: (listId: string, itemIds: string[]) =>
      requestJson<{ ok: boolean }>(`/api/reading-lists/${encodeURIComponent(listId)}/reorder`, {
        method: 'PUT',
        body: JSON.stringify({ itemIds }),
      }),
    rematch: (listId: string) =>
      requestJson<RematchReadingListResponse>(
        `/api/reading-lists/${encodeURIComponent(listId)}/rematch`,
        { method: 'POST' }
      ),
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
    server: {
      getInfo: () => requestJson<AdminServerInfoResponse>('/api/admin/server/info'),
      updateSettings: (payload: {
        publicBaseUrl?: string | null;
        clearPublicBaseUrl?: boolean;
      }) =>
        requestJson<AdminServerInfoResponse>('/api/admin/server/settings', {
          method: 'PUT',
          body: JSON.stringify(payload),
        }),
    },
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
    users: {
      getActivity: () => requestJson<AdminUsersActivityResponse>('/api/admin/users/activity'),
      create: (payload: {
        username: string;
        displayName: string;
        password: string;
        role: UserRole;
      }) =>
        requestJson<{ user: User }>('/api/admin/users', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
      update: (
        id: string,
        payload: { displayName?: string; role?: UserRole; isActive?: boolean }
      ) =>
        requestJson<{ user: User }>(`/api/admin/users/${encodeURIComponent(id)}`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }),
      resetPassword: (id: string, newPassword: string) =>
        requestJson<{ ok: boolean }>(
          `/api/admin/users/${encodeURIComponent(id)}/reset-password`,
          {
            method: 'POST',
            body: JSON.stringify({ newPassword }),
          }
        ),
      delete: (id: string) =>
        requestJson<{ ok: boolean; id: string }>(`/api/admin/users/${encodeURIComponent(id)}`, {
          method: 'DELETE',
        }),
    },
    metadata: {
      getSettings: () => requestJson<MetadataSettingsResponse>('/api/admin/metadata/settings'),
      updateSettings: (payload: UpdateMetadataSettingsRequest) =>
        requestJson<MetadataSettingsResponse>('/api/admin/metadata/settings', {
          method: 'PUT',
          body: JSON.stringify(payload),
        }),
      testProvider: (payload: {
        provider: MetadataProvider;
        metronApiToken?: string;
        comicVineApiKey?: string;
      }) =>
        requestJson<TestMetadataProviderResponse>('/api/admin/metadata/test', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
      startMatch: (payload?: { seriesId?: string; overwrite?: boolean }) =>
        requestJson<MetadataMatchStatus>('/api/admin/metadata/match', {
          method: 'POST',
          body: JSON.stringify(payload ?? {}),
        }),
      cancelMatch: () =>
        requestJson<MetadataMatchStatus>('/api/admin/metadata/cancel', { method: 'POST' }),
      getStatus: () => requestJson<MetadataMatchStatus>('/api/admin/metadata/status'),
    },
    duplicates: {
      startScan: () =>
        requestJson<DuplicateScanStatus>('/api/admin/duplicates/scan', { method: 'POST' }),
      cancelScan: () =>
        requestJson<DuplicateScanStatus>('/api/admin/duplicates/cancel', { method: 'POST' }),
      getStatus: () => requestJson<DuplicateScanStatus>('/api/admin/duplicates/status'),
      getClusters: () =>
        requestJson<{ clusters: DuplicateCluster[]; activeRules: SkippedPageRule[] }>(
          '/api/admin/duplicates/clusters'
        ),
      createRule: (payload: {
        dhash: string;
        label: string;
        sampleIssueId?: string | null;
        samplePageIndex?: number | null;
        hammingThreshold?: number;
      }) =>
        requestJson<{ rule: SkippedPageRule; affectedCount: number }>('/api/admin/duplicates/rules', {
          method: 'POST',
          body: JSON.stringify(payload),
        }),
      deleteRule: (id: string) =>
        requestJson<{ ok: boolean; id: string }>(
          `/api/admin/duplicates/rules/${encodeURIComponent(id)}`,
          { method: 'DELETE' }
        ),
      dismiss: (hashes: string[]) =>
        requestJson<{ ok: boolean; dismissedCount: number }>('/api/admin/duplicates/dismiss', {
          method: 'POST',
          body: JSON.stringify({ hashes }),
        }),
    },
    catalog: {
      uploadFranchiseCover: (franchiseName: string, dataUrl: string) =>
        requestJson<CustomCoverResponse>(
          `/api/admin/franchises/${encodeURIComponent(franchiseName)}/cover`,
          {
            method: 'POST',
            body: JSON.stringify({ dataUrl }),
          }
        ),
      deleteFranchiseCover: (franchiseName: string) =>
        requestJson<CustomCoverResponse>(
          `/api/admin/franchises/${encodeURIComponent(franchiseName)}/cover`,
          { method: 'DELETE' }
        ),
      updateFranchiseMeta: (franchiseName: string, payload: UpdateFranchiseMetaRequest) =>
        requestJson<{
          franchise: {
            franchiseKey: string;
            displayName: string;
            description: string | null;
            customCoverUrl: string | null;
            customCoverUpdatedAt: number | null;
            updatedAt: number;
          };
        }>(`/api/admin/franchises/${encodeURIComponent(franchiseName)}/meta`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }),
      uploadSeriesCover: (seriesId: string, dataUrl: string) =>
        requestJson<CustomCoverResponse>(`/api/admin/series/${encodeURIComponent(seriesId)}/cover`, {
          method: 'POST',
          body: JSON.stringify({ dataUrl }),
        }),
      deleteSeriesCover: (seriesId: string) =>
        requestJson<CustomCoverResponse>(`/api/admin/series/${encodeURIComponent(seriesId)}/cover`, {
          method: 'DELETE',
        }),
      updateSeriesMetadata: (seriesId: string, payload: UpdateSeriesMetadataRequest) =>
        requestJson<{ series: Series }>(`/api/admin/series/${encodeURIComponent(seriesId)}/metadata`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }),
      updateIssueMetadata: (issueId: string, payload: UpdateIssueMetadataRequest) =>
        requestJson<{ issue: Issue }>(`/api/admin/issues/${encodeURIComponent(issueId)}/metadata`, {
          method: 'PATCH',
          body: JSON.stringify(payload),
        }),
    },
  },
  reader: {
    getManifest: (issueId: string, listId?: string | null) => {
      const qs = listId ? `?listId=${encodeURIComponent(listId)}` : '';
      return requestJson<IssueManifestResponse>(
        `/api/issues/${encodeURIComponent(issueId)}/manifest${qs}`
      );
    },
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
    savePreferences: (
      payload: Partial<ReaderPreferences>,
      options?: { keepalive?: boolean }
    ) =>
      requestJson<{ preferences: ReaderPreferences; updatedAt: number }>('/api/me/preferences', {
        method: 'PUT',
        body: JSON.stringify(payload),
        keepalive: options?.keepalive,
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
