import { z } from 'zod';

export const ThemeIdSchema = z.enum(['modern-dark']);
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

export const SeriesSchema = z.object({
  id: z.string(),
  libraryRootId: z.string(),
  mediaType: MediaTypeSchema,
  title: z.string(),
  sortTitle: z.string(),
  franchiseGroup: z.string().nullable(),
  folderPath: z.string(),
  coverIssueId: z.string().nullable(),
  issueCount: z.number().int(),
  summary: z.string().nullable(),
  publisher: z.string().nullable(),
  startYear: z.number().int().nullable(),
  externalSource: z.string().nullable(),
  externalId: z.string().nullable(),
  metadataUpdatedAt: z.number().int().nullable(),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
});
export type Series = z.infer<typeof SeriesSchema>;

export const FranchiseGroupSchema = z.object({
  kind: z.literal('franchise'),
  name: z.string(),
  sortTitle: z.string(),
  seriesCount: z.number().int(),
  issueCount: z.number().int(),
  coverIssueId: z.string().nullable(),
  mediaTypes: z.array(MediaTypeSchema),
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
  hasComicInfo: z.boolean(),
  externalSource: z.string().nullable(),
  externalId: z.string().nullable(),
  createdAt: z.number().int(),
  updatedAt: z.number().int(),
});
export type Issue = z.infer<typeof IssueSchema>;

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
