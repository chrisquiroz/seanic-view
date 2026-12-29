import { z } from 'zod';

export const THEME_IDS = [
  'modern-dark',
  'tmnt',
  'superman',
  'spider-man',
  'xmen-90s',
  'sunday-funnies',
  'gotham-noir',
  'stark-hud',
  'power-play',
  'wolverine-adamantium',
  'invincible-hero',
  'riverdale-pop',
] as const;

export const ThemeIdSchema = z.enum(THEME_IDS);
export type ThemeId = z.infer<typeof ThemeIdSchema>;

export const UserRoleSchema = z.enum(['ADMIN', 'MEMBER']);
export type UserRole = z.infer<typeof UserRoleSchema>;

export const MediaTypeSchema = z.enum(['COMIC', 'STRIP', 'MAGAZINE']);
export type MediaType = z.infer<typeof MediaTypeSchema>;

export const MediaFilterSchema = z.enum(['ALL', 'COMIC', 'STRIP', 'MAGAZINE']);
export type MediaFilter = z.infer<typeof MediaFilterSchema>;

export const LibraryViewModeSchema = z.enum(['series', 'franchise']);
export type LibraryViewMode = z.infer<typeof LibraryViewModeSchema>;

export const FileExtensionSchema = z.enum(['cbz', 'cbr', 'pdf']);
export type FileExtension = z.infer<typeof FileExtensionSchema>;

// --- Reader Preference Enums & Schema ---

export const ReadingModeSchema = z.enum(['fit', 'scroll', 'panel']);
export type ReadingMode = z.infer<typeof ReadingModeSchema>;

export const FitModeSchema = z.enum(['screen', 'width', 'height', 'original']);
export type FitMode = z.infer<typeof FitModeSchema>;

export const SpreadModeSchema = z.enum(['auto', 'single', 'double']);
export type SpreadMode = z.infer<typeof SpreadModeSchema>;

export const BackdropModeSchema = z.enum(['dark', 'oled', 'sepia', 'night']);
export type BackdropMode = z.infer<typeof BackdropModeSchema>;

export const ScanFilterPresetSchema = z.enum(['original', 'vintage-crisp', 'high-contrast']);
export type ScanFilterPreset = z.infer<typeof ScanFilterPresetSchema>;

export const ReaderPreferencesSchema = z.object({
  readingMode: ReadingModeSchema.default('fit'),
  fitMode: FitModeSchema.default('screen'),
  spreadMode: SpreadModeSchema.default('auto'),
  offsetCover: z.boolean().default(false),
  scrollPageGap: z.boolean().default(true),
  panelShowFullFirst: z.boolean().default(true),
  panelShowFullLast: z.boolean().default(false),
  autoTrim: z.boolean().default(false),
  skipCreditPages: z.boolean().default(true),
  backdrop: BackdropModeSchema.default('dark'),
  filterPreset: ScanFilterPresetSchema.default('original'),
  brightness: z.number().min(0.6).max(1.5).default(1),
  contrast: z.number().min(0.6).max(1.8).default(1),
  saturation: z.number().min(0).max(1.8).default(1),
});
export type ReaderPreferences = z.infer<typeof ReaderPreferencesSchema>;

export const DEFAULT_READER_PREFERENCES: ReaderPreferences = ReaderPreferencesSchema.parse({});

export const UpdateReaderPreferencesRequestSchema = ReaderPreferencesSchema.partial();
export type UpdateReaderPreferencesRequest = z.infer<typeof UpdateReaderPreferencesRequestSchema>;

// --- Core Entities ---

export const UserSchema = z.object({
  id: z.string(),
  username: z.string(),
  displayName: z.string(),
  role: UserRoleSchema,
  themeId: ThemeIdSchema,
  isActive: z.boolean(),
  lastActiveAt: z.number().int().nullable(),
  createdAt: z.number().int(),
});
export type User = z.infer<typeof UserSchema>;

export const InviteTokenSchema = z.object({
  id: z.string(),
  label: z.string().nullable(),
  createdByUserId: z.string(),
  usedByUserId: z.string().nullable(),
  usedByUsername: z.string().nullable().optional(),
  usedAt: z.number().int().nullable(),
  expiresAt: z.number().int().nullable(),
  createdAt: z.number().int(),
});
export type InviteToken = z.infer<typeof InviteTokenSchema>;

export const CreatedInviteResponseSchema = z.object({
  invite: InviteTokenSchema,
  token: z.string(),
  invitePath: z.string(),
  inviteUrl: z.string().nullable().optional(),
});
export type CreatedInviteResponse = z.infer<typeof CreatedInviteResponseSchema>;

export const LibraryRootSchema = z.object({
  id: z.string(),
  name: z.string(),
  path: z.string(),
  mediaType: MediaTypeSchema,
  createdAt: z.number().int(),
  seriesCount: z.number().int().optional(),
  issueCount: z.number().int().optional(),
});
export type LibraryRoot = z.infer<typeof LibraryRootSchema>;

export const ReadingProgressSchema = z.object({
  id: z.string(),
  userId: z.string(),
  issueId: z.string(),
  currentPage: z.number().int().nonnegative(),
  totalPages: z.number().int().nonnegative(),
  isCompleted: z.boolean(),
  updatedAt: z.number().int(),
});
export type ReadingProgress = z.infer<typeof ReadingProgressSchema>;

export const BookmarkSchema = z.object({
  id: z.string(),
  userId: z.string(),
  issueId: z.string(),
  pageIndex: z.number().int().nonnegative(),
  label: z.string().nullable(),
  createdAt: z.number().int(),
});
export type Bookmark = z.infer<typeof BookmarkSchema>;

export const UserSeriesMetaSchema = z.object({
  isFavorite: z.boolean(),
  wantToRead: z.boolean(),
  rating: z.number().int().min(1).max(5).nullable(),
  updatedAt: z.number().int().nullable(),
});
export type UserSeriesMeta = z.infer<typeof UserSeriesMetaSchema>;

export const UserIssueMetaSchema = z.object({
  isFavorite: z.boolean(),
  rating: z.number().int().min(1).max(5).nullable(),
  updatedAt: z.number().int().nullable(),
});
export type UserIssueMeta = z.infer<typeof UserIssueMetaSchema>;

export const UpdateUserSeriesMetaRequestSchema = z.object({
  isFavorite: z.boolean().optional(),
  wantToRead: z.boolean().optional(),
  rating: z.number().int().min(1).max(5).nullable().optional(),
});
export type UpdateUserSeriesMetaRequest = z.infer<typeof UpdateUserSeriesMetaRequestSchema>;

export const UpdateUserIssueMetaRequestSchema = z.object({
  isFavorite: z.boolean().optional(),
  rating: z.number().int().min(1).max(5).nullable().optional(),
});
export type UpdateUserIssueMetaRequest = z.infer<typeof UpdateUserIssueMetaRequestSchema>;

export const SeriesSchema = z.object({
  id: z.string(),
  libraryRootId: z.string(),
  mediaType: MediaTypeSchema,
  title: z.string(),
  sortTitle: z.string(),
  franchiseGroup: z.string().nullable(),
  folderPath: z.string(),
  coverIssueId: z.string().nullable(),
  customCoverUrl: z.string().nullable().optional(),
  customCoverUpdatedAt: z.number().int().nullable().optional(),
  issueCount: z.number().int(),
  summary: z.string().nullable(),
  publisher: z.string().nullable(),
  startYear: z.number().int().nullable(),
  characters: z.array(z.string()).default([]),
  teams: z.array(z.string()).default([]),
  storyArcs: z.array(z.string()).default([]),
  releaseDate: z.string().nullable().default(null),
  externalSource: z.string().nullable(),
  externalId: z.string().nullable(),
  metadataUpdatedAt: z.number().int().nullable(),
  metadataMatchedAt: z.number().int().nullable().default(null),
  metadataLocked: z.boolean().default(false),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
  readIssueCount: z.number().int().nonnegative().optional(),
  inProgressIssueCount: z.number().int().nonnegative().optional(),
  progressPercent: z.number().int().min(0).max(100).optional(),
  resumeIssueId: z.string().nullable().optional(),
  userMeta: UserSeriesMetaSchema.nullable().optional(),
});
export type Series = z.infer<typeof SeriesSchema>;

export const FranchiseGroupSchema = z.object({
  kind: z.literal('franchise'),
  name: z.string(),
  sortTitle: z.string(),
  seriesCount: z.number().int(),
  issueCount: z.number().int(),
  coverIssueId: z.string().nullable(),
  description: z.string().nullable().optional(),
  customCoverUrl: z.string().nullable().optional(),
  customCoverUpdatedAt: z.number().int().nullable().optional(),
  mediaTypes: z.array(MediaTypeSchema),
  startYear: z.number().int().nullable().optional(),
  createdAt: z.number().int().optional(),
  readIssueCount: z.number().int().nonnegative().optional(),
  inProgressIssueCount: z.number().int().nonnegative().optional(),
  progressPercent: z.number().int().min(0).max(100).optional(),
});
export type FranchiseGroup = z.infer<typeof FranchiseGroupSchema>;

export const LibraryGridItemSchema = z.discriminatedUnion('kind', [
  SeriesSchema.extend({ kind: z.literal('series') }),
  FranchiseGroupSchema,
]);
export type LibraryGridItem = z.infer<typeof LibraryGridItemSchema>;

export const IssuePageMetaSchema = z.object({
  index: z.number().int().nonnegative(),
  name: z.string(),
  width: z.number().positive().optional(),
  height: z.number().positive().optional(),
});
export type IssuePageMeta = z.infer<typeof IssuePageMetaSchema>;

export const ManifestPageSchema = z.object({
  index: z.number().int().nonnegative(),
  name: z.string(),
  width: z.number().positive().nullable(),
  height: z.number().positive().nullable(),
  isWideSpread: z.boolean(),
  isSkipped: z.boolean().default(false),
});
export type ManifestPage = z.infer<typeof ManifestPageSchema>;

export const PanelBoxSchema = z.object({
  x: z.number().min(0).max(1),
  y: z.number().min(0).max(1),
  w: z.number().positive().max(1),
  h: z.number().positive().max(1),
});
export type PanelBox = z.infer<typeof PanelBoxSchema>;

export const PagePanelsResponseSchema = z.object({
  pageIndex: z.number().int().nonnegative(),
  trimmed: z.boolean(),
  cached: z.boolean(),
  panels: z.array(PanelBoxSchema).min(1),
});
export type PagePanelsResponse = z.infer<typeof PagePanelsResponseSchema>;

export const IssueSchema = z.object({
  id: z.string(),
  seriesId: z.string(),
  libraryRootId: z.string(),
  filePath: z.string(),
  fileName: z.string(),
  fileExtension: FileExtensionSchema,
  fileSize: z.number().int().nonnegative(),
  fileMtimeMs: z.number().int(),
  title: z.string(),
  issueNumberText: z.string().nullable(),
  issueNumberSort: z.number().nullable(),
  volume: z.number().int().nullable(),
  year: z.number().int().nullable(),
  pageCount: z.number().int().nonnegative(),
  coverWidth: z.number().int().positive().nullable(),
  coverHeight: z.number().int().positive().nullable(),
  summary: z.string().nullable(),
  writer: z.string().nullable(),
  penciller: z.string().nullable(),
  publisher: z.string().nullable(),
  tags: z.array(z.string()),
  characters: z.array(z.string()).default([]),
  teams: z.array(z.string()).default([]),
  storyArcs: z.array(z.string()).default([]),
  releaseDate: z.string().nullable().default(null),
  hasComicInfo: z.boolean(),
  externalSource: z.string().nullable(),
  externalId: z.string().nullable(),
  metadataMatchedAt: z.number().int().nullable().default(null),
  metadataLocked: z.boolean().default(false),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
  progress: ReadingProgressSchema.nullable().optional(),
  userMeta: UserIssueMetaSchema.nullable().optional(),
});
export type Issue = z.infer<typeof IssueSchema>;

export const SeriesResumeStateSchema = z.enum(['start', 'continue', 'reread']);
export type SeriesResumeState = z.infer<typeof SeriesResumeStateSchema>;

export const SeriesDetailResponseSchema = z.object({
  series: SeriesSchema,
  issues: z.array(IssueSchema),
  siblingSeries: z.array(
    z.object({
      id: z.string(),
      title: z.string(),
      issueCount: z.number().int(),
    })
  ),
  resumeIssueId: z.string().nullable(),
  resumeIssueNumberText: z.string().nullable(),
  resumeState: SeriesResumeStateSchema,
});
export type SeriesDetailResponse = z.infer<typeof SeriesDetailResponseSchema>;

export const IssueDetailResponseSchema = z.object({
  issue: IssueSchema,
  pages: z.array(IssuePageMetaSchema),
  series: z.object({
    id: z.string(),
    title: z.string(),
    mediaType: MediaTypeSchema,
    franchiseGroup: z.string().nullable(),
  }),
  prevIssueId: z.string().nullable(),
  nextIssueId: z.string().nullable(),
});
export type IssueDetailResponse = z.infer<typeof IssueDetailResponseSchema>;

export const ReadingListContextSchema = z.object({
  id: z.string(),
  name: z.string(),
  position: z.number().int().positive(),
  totalMatched: z.number().int().positive(),
  prevLabel: z.string().nullable().optional(),
  nextLabel: z.string().nullable().optional(),
});
export type ReadingListContext = z.infer<typeof ReadingListContextSchema>;

export const IssueManifestResponseSchema = z.object({
  issue: IssueSchema,
  series: z.object({
    id: z.string(),
    title: z.string(),
    mediaType: MediaTypeSchema,
    franchiseGroup: z.string().nullable(),
  }),
  prevIssueId: z.string().nullable(),
  nextIssueId: z.string().nullable(),
  readingList: ReadingListContextSchema.nullable().optional(),
  pages: z.array(ManifestPageSchema),
  progress: ReadingProgressSchema.nullable(),
  bookmarks: z.array(BookmarkSchema),
});
export type IssueManifestResponse = z.infer<typeof IssueManifestResponseSchema>;

export const ScanStateSchema = z.enum(['idle', 'scanning', 'completed', 'error']);
export type ScanState = z.infer<typeof ScanStateSchema>;

export const ScanErrorEntrySchema = z.object({
  file: z.string(),
  message: z.string(),
});
export type ScanErrorEntry = z.infer<typeof ScanErrorEntrySchema>;

export const ScanStatusSchema = z.object({
  status: ScanStateSchema,
  libraryRootId: z.string().nullable(),
  totalFiles: z.number().int().nonnegative(),
  scannedFiles: z.number().int().nonnegative(),
  addedCount: z.number().int().nonnegative(),
  updatedCount: z.number().int().nonnegative(),
  skippedCount: z.number().int().nonnegative(),
  removedCount: z.number().int().nonnegative(),
  errorCount: z.number().int().nonnegative(),
  currentFile: z.string().nullable(),
  startedAt: z.number().int().nullable(),
  finishedAt: z.number().int().nullable(),
  recentErrors: z.array(ScanErrorEntrySchema),
});
export type ScanStatus = z.infer<typeof ScanStatusSchema>;

export const BrowseEntrySchema = z.object({
  name: z.string(),
  path: z.string(),
  isDrive: z.boolean(),
});
export type BrowseEntry = z.infer<typeof BrowseEntrySchema>;

export const BrowseResponseSchema = z.object({
  currentPath: z.string().nullable(),
  parentPath: z.string().nullable(),
  entries: z.array(BrowseEntrySchema),
  supportedFileCount: z.number().int().nonnegative(),
  isDriveList: z.boolean(),
});
export type BrowseResponse = z.infer<typeof BrowseResponseSchema>;

export const AuthStatusResponseSchema = z.object({
  needsSetup: z.boolean(),
  user: UserSchema.nullable(),
});
export type AuthStatusResponse = z.infer<typeof AuthStatusResponseSchema>;

export const InviteCheckResponseSchema = z.object({
  valid: z.boolean(),
  label: z.string().nullable().optional(),
  expiresAt: z.number().int().nullable().optional(),
  reason: z.string().optional(),
});
export type InviteCheckResponse = z.infer<typeof InviteCheckResponseSchema>;

// --- Request Validation Schemas ---

const UsernameField = z
  .string()
  .trim()
  .min(2, 'Username must be at least 2 characters')
  .max(40, 'Username must be 40 characters or fewer')
  .regex(/^[a-zA-Z0-9._-]+$/, 'Username may only contain letters, numbers, dots, underscores, and hyphens');

const DisplayNameField = z
  .string()
  .trim()
  .min(1, 'Display name is required')
  .max(80, 'Display name must be 80 characters or fewer');

const PasswordField = z
  .string()
  .min(8, 'Password must be at least 8 characters')
  .max(200, 'Password is too long');

export const SetupRequestSchema = z.object({
  username: UsernameField,
  displayName: DisplayNameField,
  password: PasswordField,
});
export type SetupRequest = z.infer<typeof SetupRequestSchema>;

export const LoginRequestSchema = z.object({
  username: z.string().trim().min(1, 'Username is required').max(100),
  password: z.string().min(1, 'Password is required').max(200),
});
export type LoginRequest = z.infer<typeof LoginRequestSchema>;

export const RegisterRequestSchema = z.object({
  token: z.string().trim().min(10, 'Invite token is required').max(256),
  username: UsernameField,
  displayName: DisplayNameField,
  password: PasswordField,
});
export type RegisterRequest = z.infer<typeof RegisterRequestSchema>;

export const CreateInviteRequestSchema = z.object({
  label: z.string().trim().max(100).optional(),
  expiresInDays: z.number().int().min(1).max(365).nullable().optional(),
});
export type CreateInviteRequest = z.infer<typeof CreateInviteRequestSchema>;

export const CreateLibraryRootRequestSchema = z.object({
  name: z.string().trim().min(1, 'Library name is required').max(120),
  path: z.string().trim().min(1, 'Folder path is required').max(1024),
  mediaType: MediaTypeSchema,
});
export type CreateLibraryRootRequest = z.infer<typeof CreateLibraryRootRequestSchema>;

export const StartScanRequestSchema = z
  .object({
    libraryRootId: z.string().trim().min(1).optional(),
    forceRescan: z.boolean().optional(),
  })
  .optional();
export type StartScanRequest = z.infer<typeof StartScanRequestSchema>;

export const ActivityDateSchema = z
  .string()
  .regex(/^\d{4}-\d{2}-\d{2}$/, 'activityDate must be YYYY-MM-DD');

export const UpdateProgressRequestSchema = z.object({
  currentPage: z.number().int().nonnegative(),
  totalPages: z.number().int().nonnegative(),
  isCompleted: z.boolean().optional(),
  activityDate: ActivityDateSchema.optional(),
  pagesViewedDelta: z.number().int().min(0).max(50).optional(),
});
export type UpdateProgressRequest = z.infer<typeof UpdateProgressRequestSchema>;

export const MarkProgressRequestSchema = z.object({
  isCompleted: z.boolean(),
  activityDate: ActivityDateSchema.optional(),
});
export type MarkProgressRequest = z.infer<typeof MarkProgressRequestSchema>;

export const CreateBookmarkRequestSchema = z.object({
  pageIndex: z.number().int().nonnegative(),
  label: z.string().trim().max(120).nullable().optional(),
});
export type CreateBookmarkRequest = z.infer<typeof CreateBookmarkRequestSchema>;

export const WIDE_SPREAD_RATIO = 1.15;

export function isWideSpreadDimensions(width: number | null | undefined, height: number | null | undefined): boolean {
  if (!width || !height || width <= 0 || height <= 0) return false;
  return width > height * WIDE_SPREAD_RATIO;
}

// --- Phase 3A: Home Discovery, Shelves & Metadata Scraper ---

export const CompactSeriesRefSchema = z.object({
  id: z.string(),
  title: z.string(),
  mediaType: MediaTypeSchema,
  franchiseGroup: z.string().nullable(),
  publisher: z.string().nullable().optional(),
});
export type CompactSeriesRef = z.infer<typeof CompactSeriesRefSchema>;

export const OnDeckItemSchema = z.object({
  kind: z.enum(['in_progress', 'next_up']),
  issue: IssueSchema,
  series: CompactSeriesRefSchema,
  progress: ReadingProgressSchema.nullable(),
  lastActivityAt: z.number().int(),
});
export type OnDeckItem = z.infer<typeof OnDeckItemSchema>;

export const HomeRecentIssueSchema = z.object({
  issue: IssueSchema,
  series: CompactSeriesRefSchema,
  progress: ReadingProgressSchema.nullable(),
});
export type HomeRecentIssue = z.infer<typeof HomeRecentIssueSchema>;

export const SurpriseResponseSchema = z.object({
  pick: z
    .object({
      issue: IssueSchema,
      series: CompactSeriesRefSchema,
    })
    .nullable(),
});
export type SurpriseResponse = z.infer<typeof SurpriseResponseSchema>;

export const ShelfTypeSchema = z.enum(['MANUAL', 'SMART']);
export type ShelfType = z.infer<typeof ShelfTypeSchema>;

export const SmartShelfTargetSchema = z.enum(['SERIES', 'ISSUES']);
export type SmartShelfTarget = z.infer<typeof SmartShelfTargetSchema>;

export const SmartShelfReadStatusSchema = z.enum(['UNREAD', 'IN_PROGRESS', 'COMPLETED']);
export type SmartShelfReadStatus = z.infer<typeof SmartShelfReadStatusSchema>;

export const SmartShelfRulesSchema = z.object({
  target: SmartShelfTargetSchema.default('SERIES'),
  mediaType: MediaTypeSchema.nullable().optional(),
  publisher: z.string().trim().max(120).nullable().optional(),
  yearMin: z.number().int().min(1800).max(2150).nullable().optional(),
  yearMax: z.number().int().min(1800).max(2150).nullable().optional(),
  readStatus: SmartShelfReadStatusSchema.nullable().optional(),
  minRating: z.number().int().min(1).max(5).nullable().optional(),
  favoriteOnly: z.boolean().optional(),
  wantToReadOnly: z.boolean().optional(),
  creatorOrCharacterQuery: z.string().trim().max(160).nullable().optional(),
});
export type SmartShelfRules = z.infer<typeof SmartShelfRulesSchema>;

export const ShelfSummarySchema = z.object({
  id: z.string(),
  userId: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  type: ShelfTypeSchema,
  rules: SmartShelfRulesSchema.nullable(),
  itemCount: z.number().int().nonnegative(),
  coverIssueIds: z.array(z.string()),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
});
export type ShelfSummary = z.infer<typeof ShelfSummarySchema>;

export const ShelfSeriesEntrySchema = z.object({
  kind: z.literal('series'),
  itemId: z.string().nullable(),
  series: SeriesSchema,
  addedAt: z.number().int().nullable(),
});

export const ShelfIssueEntrySchema = z.object({
  kind: z.literal('issue'),
  itemId: z.string().nullable(),
  issue: IssueSchema,
  series: CompactSeriesRefSchema,
  addedAt: z.number().int().nullable(),
});

export const ShelfEntrySchema = z.discriminatedUnion('kind', [
  ShelfSeriesEntrySchema,
  ShelfIssueEntrySchema,
]);
export type ShelfEntry = z.infer<typeof ShelfEntrySchema>;

export const ShelfDetailResponseSchema = z.object({
  shelf: ShelfSummarySchema,
  items: z.array(ShelfEntrySchema),
});
export type ShelfDetailResponse = z.infer<typeof ShelfDetailResponseSchema>;

export const ShelfMembershipSchema = z.object({
  shelfId: z.string(),
  name: z.string(),
  contains: z.boolean(),
  itemId: z.string().nullable(),
});
export type ShelfMembership = z.infer<typeof ShelfMembershipSchema>;

export const QuickShelfSummarySchema = z.object({
  favoritesCount: z.number().int().nonnegative(),
  favoritesCovers: z.array(z.string()),
  wantToReadCount: z.number().int().nonnegative(),
  wantToReadCovers: z.array(z.string()),
});
export type QuickShelfSummary = z.infer<typeof QuickShelfSummarySchema>;

export const CreateShelfRequestSchema = z.object({
  name: z.string().trim().min(1, 'Shelf name is required').max(100),
  description: z.string().trim().max(400).nullable().optional(),
  type: ShelfTypeSchema,
  rules: SmartShelfRulesSchema.nullable().optional(),
});
export type CreateShelfRequest = z.infer<typeof CreateShelfRequestSchema>;

export const UpdateShelfRequestSchema = z.object({
  name: z.string().trim().min(1, 'Shelf name is required').max(100).optional(),
  description: z.string().trim().max(400).nullable().optional(),
  rules: SmartShelfRulesSchema.nullable().optional(),
});
export type UpdateShelfRequest = z.infer<typeof UpdateShelfRequestSchema>;

export const AddShelfItemRequestSchema = z
  .object({
    seriesId: z.string().trim().min(1).optional(),
    issueId: z.string().trim().min(1).optional(),
  })
  .refine((v) => Boolean(v.seriesId) !== Boolean(v.issueId), {
    message: 'Provide exactly one of seriesId or issueId',
  });
export type AddShelfItemRequest = z.infer<typeof AddShelfItemRequestSchema>;

export const MetadataProviderSchema = z.enum(['metron', 'comicvine']);
export type MetadataProvider = z.infer<typeof MetadataProviderSchema>;

export const MetronAuthSchemeSchema = z.enum(['Token', 'Bearer']);
export type MetronAuthScheme = z.infer<typeof MetronAuthSchemeSchema>;

export const MetadataSettingsResponseSchema = z.object({
  hasMetronApiToken: z.boolean(),
  metronAuthScheme: MetronAuthSchemeSchema,
  hasComicVineApiKey: z.boolean(),
  metronDailyUsed: z.number().int().nonnegative(),
  metronDailyLimit: z.number().int().positive(),
  metronSustainedRemaining: z.number().int().nonnegative().nullable(),
  metronSustainedResetAt: z.number().int().nullable(),
  updatedAt: z.number().int().nullable(),
});
export type MetadataSettingsResponse = z.infer<typeof MetadataSettingsResponseSchema>;

export const UpdateMetadataSettingsRequestSchema = z.object({
  metronApiToken: z.string().trim().max(512).optional(),
  metronAuthScheme: MetronAuthSchemeSchema.optional(),
  clearMetron: z.boolean().optional(),
  comicVineApiKey: z.string().trim().max(512).optional(),
  clearComicVine: z.boolean().optional(),
});
export type UpdateMetadataSettingsRequest = z.infer<typeof UpdateMetadataSettingsRequestSchema>;

export const TestMetadataProviderRequestSchema = z.object({
  provider: MetadataProviderSchema,
  metronApiToken: z.string().trim().max(512).optional(),
  comicVineApiKey: z.string().trim().max(512).optional(),
});
export type TestMetadataProviderRequest = z.infer<typeof TestMetadataProviderRequestSchema>;

export const TestMetadataProviderResponseSchema = z.object({
  ok: z.boolean(),
  message: z.string(),
  authScheme: MetronAuthSchemeSchema.optional(),
});
export type TestMetadataProviderResponse = z.infer<typeof TestMetadataProviderResponseSchema>;

export const StartMetadataMatchRequestSchema = z
  .object({
    seriesId: z.string().trim().min(1).optional(),
    overwrite: z.boolean().optional(),
  })
  .optional();
export type StartMetadataMatchRequest = z.infer<typeof StartMetadataMatchRequestSchema>;

export const MetadataMatchStateSchema = z.enum(['idle', 'running', 'completed', 'cancelled', 'error']);
export type MetadataMatchState = z.infer<typeof MetadataMatchStateSchema>;

export const MetadataMatchStatusSchema = z.object({
  status: MetadataMatchStateSchema,
  seriesId: z.string().nullable(),
  totalSeries: z.number().int().nonnegative(),
  processedSeries: z.number().int().nonnegative(),
  totalIssues: z.number().int().nonnegative(),
  processedIssues: z.number().int().nonnegative(),
  matchedCount: z.number().int().nonnegative(),
  unmatchedCount: z.number().int().nonnegative(),
  skippedCount: z.number().int().nonnegative(),
  skippedMagazines: z.number().int().nonnegative(),
  errorCount: z.number().int().nonnegative(),
  currentItem: z.string().nullable(),
  activeProvider: MetadataProviderSchema.nullable(),
  rateLimitMessage: z.string().nullable(),
  startedAt: z.number().int().nullable(),
  finishedAt: z.number().int().nullable(),
  recentErrors: z.array(ScanErrorEntrySchema),
});
export type MetadataMatchStatus = z.infer<typeof MetadataMatchStatusSchema>;

// --- Phase 3B: Crossover Reading Lists & Duplicate Credit-Page Detector ---

export const ReadingListMatchStatusSchema = z.enum(['MATCHED', 'MISSING']);
export type ReadingListMatchStatus = z.infer<typeof ReadingListMatchStatusSchema>;

export const ReadingListSummarySchema = z.object({
  id: z.string(),
  userId: z.string(),
  name: z.string(),
  description: z.string().nullable(),
  isSharedWithAll: z.boolean(),
  sourceFileName: z.string().nullable(),
  totalCount: z.number().int().nonnegative(),
  matchedCount: z.number().int().nonnegative(),
  missingCount: z.number().int().nonnegative(),
  readCount: z.number().int().nonnegative(),
  progressPercent: z.number().int().min(0).max(100),
  coverIssueIds: z.array(z.string()),
  isOwner: z.boolean(),
  ownerDisplayName: z.string().nullable(),
  resumeIssueId: z.string().nullable(),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
});
export type ReadingListSummary = z.infer<typeof ReadingListSummarySchema>;

export const ReadingListItemSchema = z.object({
  id: z.string(),
  readingListId: z.string(),
  sortOrder: z.number().int(),
  issueId: z.string().nullable(),
  cblSeries: z.string().nullable(),
  cblNumber: z.string().nullable(),
  cblVolume: z.number().int().nullable(),
  cblYear: z.number().int().nullable(),
  cblExternalSource: z.string().nullable(),
  cblExternalIssueId: z.string().nullable(),
  matchStatus: ReadingListMatchStatusSchema,
  issue: IssueSchema.nullable(),
  series: CompactSeriesRefSchema.nullable(),
  createdAt: z.number().int(),
});
export type ReadingListItem = z.infer<typeof ReadingListItemSchema>;

export const ReadingListDetailResponseSchema = z.object({
  list: ReadingListSummarySchema,
  items: z.array(ReadingListItemSchema),
});
export type ReadingListDetailResponse = z.infer<typeof ReadingListDetailResponseSchema>;

export const CreateReadingListRequestSchema = z.object({
  name: z.string().trim().min(1, 'Reading list name is required').max(140),
  description: z.string().trim().max(500).nullable().optional(),
  isSharedWithAll: z.boolean().optional(),
});
export type CreateReadingListRequest = z.infer<typeof CreateReadingListRequestSchema>;

export const UpdateReadingListRequestSchema = z.object({
  name: z.string().trim().min(1, 'Reading list name is required').max(140).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  isSharedWithAll: z.boolean().optional(),
});
export type UpdateReadingListRequest = z.infer<typeof UpdateReadingListRequestSchema>;

export const ImportCblRequestSchema = z.object({
  xml: z.string().min(1, 'CBL XML content is required').max(5 * 1024 * 1024),
  fileName: z.string().trim().max(260).optional(),
  name: z.string().trim().max(140).optional(),
  description: z.string().trim().max(500).nullable().optional(),
  isSharedWithAll: z.boolean().optional(),
});
export type ImportCblRequest = z.infer<typeof ImportCblRequestSchema>;

export const AddReadingListItemRequestSchema = z.object({
  issueId: z.string().trim().min(1),
});
export type AddReadingListItemRequest = z.infer<typeof AddReadingListItemRequestSchema>;

export const LinkReadingListItemRequestSchema = z.object({
  issueId: z.string().trim().min(1).nullable(),
});
export type LinkReadingListItemRequest = z.infer<typeof LinkReadingListItemRequestSchema>;

export const ReorderReadingListRequestSchema = z.object({
  itemIds: z.array(z.string().trim().min(1)).min(1),
});
export type ReorderReadingListRequest = z.infer<typeof ReorderReadingListRequestSchema>;

export const RematchReadingListResponseSchema = z.object({
  rematchedCount: z.number().int().nonnegative(),
  stillMissingCount: z.number().int().nonnegative(),
});
export type RematchReadingListResponse = z.infer<typeof RematchReadingListResponseSchema>;

export const IssueSearchResultSchema = z.object({
  issue: IssueSchema,
  series: CompactSeriesRefSchema,
});
export type IssueSearchResult = z.infer<typeof IssueSearchResultSchema>;

export const PageEdgeSchema = z.enum(['FRONT', 'BACK']);
export type PageEdge = z.infer<typeof PageEdgeSchema>;

export const DuplicateScanStateSchema = z.enum(['idle', 'scanning', 'completed', 'cancelled', 'error']);
export type DuplicateScanState = z.infer<typeof DuplicateScanStateSchema>;

export const DuplicateScanStatusSchema = z.object({
  status: DuplicateScanStateSchema,
  totalIssues: z.number().int().nonnegative(),
  processedIssues: z.number().int().nonnegative(),
  pagesHashed: z.number().int().nonnegative(),
  pagesSkippedExisting: z.number().int().nonnegative(),
  rulesAppliedCount: z.number().int().nonnegative(),
  errorCount: z.number().int().nonnegative(),
  currentItem: z.string().nullable(),
  startedAt: z.number().int().nullable(),
  finishedAt: z.number().int().nullable(),
  recentErrors: z.array(ScanErrorEntrySchema),
});
export type DuplicateScanStatus = z.infer<typeof DuplicateScanStatusSchema>;

export const DuplicateClusterSampleSchema = z.object({
  issueId: z.string(),
  pageIndex: z.number().int().nonnegative(),
  issueTitle: z.string(),
  issueNumberText: z.string().nullable(),
  seriesTitle: z.string(),
  edge: PageEdgeSchema,
});
export type DuplicateClusterSample = z.infer<typeof DuplicateClusterSampleSchema>;

export const DuplicateClusterSchema = z.object({
  representativeDhash: z.string(),
  memberHashes: z.array(z.string()),
  distinctIssueCount: z.number().int().positive(),
  totalPageCount: z.number().int().positive(),
  sampleIssueId: z.string(),
  samplePageIndex: z.number().int().nonnegative(),
  sampleIssueTitle: z.string(),
  sampleSeriesTitle: z.string(),
  sampleEntries: z.array(DuplicateClusterSampleSchema),
  edges: z.array(PageEdgeSchema),
});
export type DuplicateCluster = z.infer<typeof DuplicateClusterSchema>;

export const SkippedPageRuleSchema = z.object({
  id: z.string(),
  dhash: z.string(),
  label: z.string(),
  sampleIssueId: z.string().nullable(),
  samplePageIndex: z.number().int().nonnegative().nullable(),
  hammingThreshold: z.number().int().min(0).max(16),
  affectedCount: z.number().int().nonnegative(),
  createdAt: z.number().int(),
});
export type SkippedPageRule = z.infer<typeof SkippedPageRuleSchema>;

export const CreateSkippedPageRuleRequestSchema = z.object({
  dhash: z
    .string()
    .trim()
    .toLowerCase()
    .regex(/^[0-9a-f]{16}$/, 'dhash must be a 16-character hex string'),
  label: z.string().trim().min(1, 'Label is required').max(120),
  sampleIssueId: z.string().trim().min(1).nullable().optional(),
  samplePageIndex: z.number().int().nonnegative().nullable().optional(),
  hammingThreshold: z.number().int().min(0).max(12).optional(),
});
export type CreateSkippedPageRuleRequest = z.infer<typeof CreateSkippedPageRuleRequestSchema>;

export const DismissDuplicateHashesRequestSchema = z.object({
  hashes: z
    .array(
      z
        .string()
        .trim()
        .toLowerCase()
        .regex(/^[0-9a-f]{16}$/)
    )
    .min(1)
    .max(500),
});
export type DismissDuplicateHashesRequest = z.infer<typeof DismissDuplicateHashesRequestSchema>;

// --- Phase 4: Themes, Account, Personal Stats & Admin User Activity ---

export const UpdateThemeRequestSchema = z.object({
  themeId: ThemeIdSchema,
});
export type UpdateThemeRequest = z.infer<typeof UpdateThemeRequestSchema>;

export const UpdateProfileRequestSchema = z.object({
  displayName: DisplayNameField,
});
export type UpdateProfileRequest = z.infer<typeof UpdateProfileRequestSchema>;

export const ChangePasswordRequestSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required').max(200),
  newPassword: PasswordField,
});
export type ChangePasswordRequest = z.infer<typeof ChangePasswordRequestSchema>;

export const PersonalStatsResponseSchema = z.object({
  totalIssuesCompleted: z.number().int().nonnegative(),
  pagesReadLast7Days: z.number().int().nonnegative(),
  pagesReadLast30Days: z.number().int().nonnegative(),
  totalFavorites: z.number().int().nonnegative(),
  activeReadingListsCount: z.number().int().nonnegative(),
});
export type PersonalStatsResponse = z.infer<typeof PersonalStatsResponseSchema>;

export const AdminUserActivityItemSchema = z.object({
  id: z.string(),
  username: z.string(),
  displayName: z.string(),
  role: UserRoleSchema,
  themeId: ThemeIdSchema,
  isActive: z.boolean(),
  createdAt: z.number().int(),
  lastActiveAt: z.number().int().nullable(),
  totalIssuesRead: z.number().int().nonnegative(),
  inProgressIssuesCount: z.number().int().nonnegative(),
  pagesReadLast7Days: z.number().int().nonnegative(),
  pagesReadLast30Days: z.number().int().nonnegative(),
  offlineDownloadsCount: z.number().int().nonnegative(),
});
export type AdminUserActivityItem = z.infer<typeof AdminUserActivityItemSchema>;

export const AdminActivitySummarySchema = z.object({
  activeUsersLast7Days: z.number().int().nonnegative(),
  totalPagesReadLast7Days: z.number().int().nonnegative(),
  totalIssuesCompleted: z.number().int().nonnegative(),
  totalUsers: z.number().int().nonnegative(),
});
export type AdminActivitySummary = z.infer<typeof AdminActivitySummarySchema>;

export const AdminUsersActivityResponseSchema = z.object({
  summary: AdminActivitySummarySchema,
  users: z.array(AdminUserActivityItemSchema),
});
export type AdminUsersActivityResponse = z.infer<typeof AdminUsersActivityResponseSchema>;

export const AdminCreateUserRequestSchema = z.object({
  username: UsernameField,
  displayName: DisplayNameField,
  password: PasswordField,
  role: UserRoleSchema.default('MEMBER'),
});
export type AdminCreateUserRequest = z.infer<typeof AdminCreateUserRequestSchema>;

export const AdminUpdateUserRequestSchema = z
  .object({
    displayName: DisplayNameField.optional(),
    role: UserRoleSchema.optional(),
    isActive: z.boolean().optional(),
  })
  .refine(
    (v) => v.displayName !== undefined || v.role !== undefined || v.isActive !== undefined,
    { message: 'Provide at least one field to update' }
  );
export type AdminUpdateUserRequest = z.infer<typeof AdminUpdateUserRequestSchema>;

export const AdminResetPasswordRequestSchema = z.object({
  newPassword: PasswordField,
});
export type AdminResetPasswordRequest = z.infer<typeof AdminResetPasswordRequestSchema>;

// --- Phase 5: PWA Offline Downloads & Remote Sharing ---

export const UpdateOfflineDownloadsCountRequestSchema = z.object({
  count: z.number().int().min(0).max(10000),
});
export type UpdateOfflineDownloadsCountRequest = z.infer<
  typeof UpdateOfflineDownloadsCountRequestSchema
>;

export const AdminServerInfoResponseSchema = z.object({
  port: z.number().int().positive(),
  lanUrls: z.array(z.string()),
  publicBaseUrl: z.string().nullable(),
  updatedAt: z.number().int().nullable(),
});
export type AdminServerInfoResponse = z.infer<typeof AdminServerInfoResponseSchema>;

export const UpdateServerSettingsRequestSchema = z.object({
  publicBaseUrl: z.string().trim().max(500).nullable().optional(),
  clearPublicBaseUrl: z.boolean().optional(),
});
export type UpdateServerSettingsRequest = z.infer<typeof UpdateServerSettingsRequestSchema>;

// --- Functional Polish Pack A: Custom Covers, Franchise Filter, Editable Metadata & Rich Home ---

export const FranchiseSummaryOptionSchema = z.object({
  name: z.string(),
  franchiseKey: z.string(),
  seriesCount: z.number().int().nonnegative(),
  issueCount: z.number().int().nonnegative(),
  coverIssueId: z.string().nullable(),
  mediaTypes: z.array(MediaTypeSchema),
  description: z.string().nullable(),
  customCoverUrl: z.string().nullable(),
  customCoverUpdatedAt: z.number().int().nullable(),
});
export type FranchiseSummaryOption = z.infer<typeof FranchiseSummaryOptionSchema>;

export const RecommendedSeriesItemSchema = z.object({
  series: SeriesSchema,
  reason: z.string(),
});
export type RecommendedSeriesItem = z.infer<typeof RecommendedSeriesItemSchema>;

export const HomeDashboardResponseSchema = z.object({
  onDeck: z.array(OnDeckItemSchema),
  recommended: z.array(RecommendedSeriesItemSchema),
  franchises: z.array(FranchiseSummaryOptionSchema),
  unreadRuns: z.array(SeriesSchema),
  activeReadingLists: z.array(ReadingListSummarySchema),
  recentIssues: z.array(HomeRecentIssueSchema),
  recentSeries: z.array(SeriesSchema),
});
export type HomeDashboardResponse = z.infer<typeof HomeDashboardResponseSchema>;

const MetadataTagArrayField = z.array(z.string().trim().min(1).max(120)).max(200);

export const UpdateSeriesMetadataRequestSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(200).optional(),
  sortTitle: z.string().trim().min(1).max(200).optional(),
  franchiseGroup: z.string().trim().max(160).nullable().optional(),
  mediaType: MediaTypeSchema.optional(),
  publisher: z.string().trim().max(160).nullable().optional(),
  startYear: z.number().int().min(1800).max(2150).nullable().optional(),
  summary: z.string().trim().max(8000).nullable().optional(),
  characters: MetadataTagArrayField.optional(),
  teams: MetadataTagArrayField.optional(),
  storyArcs: MetadataTagArrayField.optional(),
  releaseDate: z.string().trim().max(40).nullable().optional(),
  metadataLocked: z.boolean().optional(),
});
export type UpdateSeriesMetadataRequest = z.infer<typeof UpdateSeriesMetadataRequestSchema>;

export const UpdateIssueMetadataRequestSchema = z.object({
  title: z.string().trim().min(1, 'Title is required').max(240).optional(),
  issueNumberText: z.string().trim().max(40).nullable().optional(),
  issueNumberSort: z.number().finite().nullable().optional(),
  volume: z.number().int().min(0).max(10000).nullable().optional(),
  year: z.number().int().min(1800).max(2150).nullable().optional(),
  releaseDate: z.string().trim().max(40).nullable().optional(),
  writer: z.string().trim().max(300).nullable().optional(),
  penciller: z.string().trim().max(300).nullable().optional(),
  publisher: z.string().trim().max(160).nullable().optional(),
  summary: z.string().trim().max(8000).nullable().optional(),
  characters: MetadataTagArrayField.optional(),
  teams: MetadataTagArrayField.optional(),
  storyArcs: MetadataTagArrayField.optional(),
  tags: MetadataTagArrayField.optional(),
  metadataLocked: z.boolean().optional(),
});
export type UpdateIssueMetadataRequest = z.infer<typeof UpdateIssueMetadataRequestSchema>;

export const UpdateFranchiseMetaRequestSchema = z.object({
  description: z.string().trim().max(4000).nullable().optional(),
});
export type UpdateFranchiseMetaRequest = z.infer<typeof UpdateFranchiseMetaRequestSchema>;

export const CustomCoverResponseSchema = z.object({
  customCoverUrl: z.string().nullable(),
  customCoverUpdatedAt: z.number().int().nullable(),
});
export type CustomCoverResponse = z.infer<typeof CustomCoverResponseSchema>;

// --- Rich Library Filtering & Sorting ---

export const LibraryReadStatusFilterSchema = z.enum(['all', 'unread', 'in-progress', 'completed']);
export type LibraryReadStatusFilter = z.infer<typeof LibraryReadStatusFilterSchema>;

export const LibrarySortOptionSchema = z.enum([
  'title-asc',
  'title-desc',
  'year-desc',
  'year-asc',
  'recent',
  'issues-desc',
]);
export type LibrarySortOption = z.infer<typeof LibrarySortOptionSchema>;

export const LibraryPublisherOptionSchema = z.object({
  name: z.string(),
  count: z.number().int().nonnegative(),
});
export type LibraryPublisherOption = z.infer<typeof LibraryPublisherOptionSchema>;

export const LibraryFiltersResponseSchema = z.object({
  publishers: z.array(LibraryPublisherOptionSchema),
  years: z.array(z.number().int()),
  minYear: z.number().int().nullable(),
  maxYear: z.number().int().nullable(),
  franchises: z.array(FranchiseSummaryOptionSchema),
});
export type LibraryFiltersResponse = z.infer<typeof LibraryFiltersResponseSchema>;
