import { index, integer, real, sqliteTable, text, uniqueIndex } from 'drizzle-orm/sqlite-core';

export const users = sqliteTable('users', {
  id: text('id').primaryKey(),
  username: text('username').notNull().unique(),
  displayName: text('display_name').notNull(),
  passwordHash: text('password_hash').notNull(),
  role: text('role', { enum: ['ADMIN', 'MEMBER'] }).notNull(),
  themeId: text('theme_id', { enum: ['modern-dark'] }).notNull().default('modern-dark'),
  isActive: integer('is_active', { mode: 'boolean' }).notNull().default(true),
  lastActiveAt: integer('last_active_at'),
  createdAt: integer('created_at').notNull(),
});

export const inviteTokens = sqliteTable(
  'invite_tokens',
  {
    id: text('id').primaryKey(),
    tokenHash: text('token_hash').notNull().unique(),
    label: text('label'),
    createdByUserId: text('created_by_user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    usedByUserId: text('used_by_user_id').references(() => users.id, { onDelete: 'set null' }),
    usedAt: integer('used_at'),
    expiresAt: integer('expires_at'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [index('idx_invite_tokens_created_by').on(table.createdByUserId)]
);

export const libraryRoots = sqliteTable('library_roots', {
  id: text('id').primaryKey(),
  name: text('name').notNull(),
  path: text('path').notNull().unique(),
  mediaType: text('media_type', { enum: ['COMIC', 'STRIP', 'MAGAZINE'] }).notNull(),
  createdAt: integer('created_at').notNull(),
});

export const series = sqliteTable(
  'series',
  {
    id: text('id').primaryKey(),
    libraryRootId: text('library_root_id')
      .notNull()
      .references(() => libraryRoots.id, { onDelete: 'cascade' }),
    mediaType: text('media_type', { enum: ['COMIC', 'STRIP', 'MAGAZINE'] }).notNull(),
    title: text('title').notNull(),
    sortTitle: text('sort_title').notNull(),
    franchiseGroup: text('franchise_group'),
    folderPath: text('folder_path').notNull().unique(),
    coverIssueId: text('cover_issue_id'),
    issueCount: integer('issue_count').notNull().default(0),
    summary: text('summary'),
    publisher: text('publisher'),
    startYear: integer('start_year'),
    externalSource: text('external_source'),
    externalId: text('external_id'),
    metadataUpdatedAt: integer('metadata_updated_at'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('idx_series_library_root').on(table.libraryRootId),
    index('idx_series_media_type').on(table.mediaType),
    index('idx_series_franchise_group').on(table.franchiseGroup),
    index('idx_series_sort_title').on(table.sortTitle),
  ]
);

export const issues = sqliteTable(
  'issues',
  {
    id: text('id').primaryKey(),
    seriesId: text('series_id')
      .notNull()
      .references(() => series.id, { onDelete: 'cascade' }),
    libraryRootId: text('library_root_id')
      .notNull()
      .references(() => libraryRoots.id, { onDelete: 'cascade' }),
    filePath: text('file_path').notNull().unique(),
    fileName: text('file_name').notNull(),
    fileExtension: text('file_extension', { enum: ['cbz', 'cbr', 'pdf'] }).notNull(),
    fileSize: integer('file_size').notNull(),
    fileMtimeMs: integer('file_mtime_ms').notNull(),
    title: text('title').notNull(),
    issueNumberText: text('issue_number_text'),
    issueNumberSort: real('issue_number_sort'),
    volume: integer('volume'),
    year: integer('year'),
    pageCount: integer('page_count').notNull().default(0),
    pagesJson: text('pages_json').notNull().default('[]'),
    dimensionsProbed: integer('dimensions_probed', { mode: 'boolean' }).notNull().default(false),
    coverPath: text('cover_path'),
    coverWidth: integer('cover_width'),
    coverHeight: integer('cover_height'),
    summary: text('summary'),
    writer: text('writer'),
    penciller: text('penciller'),
    publisher: text('publisher'),
    tags: text('tags').notNull().default('[]'),
    hasComicInfo: integer('has_comic_info', { mode: 'boolean' }).notNull().default(false),
    externalSource: text('external_source'),
    externalId: text('external_id'),
    createdAt: integer('created_at').notNull(),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    index('idx_issues_series').on(table.seriesId),
    index('idx_issues_library_root').on(table.libraryRootId),
    index('idx_issues_series_order').on(table.seriesId, table.issueNumberSort),
  ]
);

export const readingProgress = sqliteTable(
  'reading_progress',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    issueId: text('issue_id')
      .notNull()
      .references(() => issues.id, { onDelete: 'cascade' }),
    currentPage: integer('current_page').notNull().default(0),
    totalPages: integer('total_pages').notNull().default(0),
    isCompleted: integer('is_completed', { mode: 'boolean' }).notNull().default(false),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [uniqueIndex('idx_reading_progress_user_issue').on(table.userId, table.issueId)]
);

export const bookmarks = sqliteTable(
  'bookmarks',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    issueId: text('issue_id')
      .notNull()
      .references(() => issues.id, { onDelete: 'cascade' }),
    pageIndex: integer('page_index').notNull(),
    label: text('label'),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('idx_bookmarks_user_issue_page').on(table.userId, table.issueId, table.pageIndex),
    index('idx_bookmarks_user_issue').on(table.userId, table.issueId),
  ]
);

export const userReadingActivity = sqliteTable(
  'user_reading_activity',
  {
    id: text('id').primaryKey(),
    userId: text('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),
    issueId: text('issue_id').references(() => issues.id, { onDelete: 'set null' }),
    activityDate: text('activity_date').notNull(),
    pagesViewed: integer('pages_viewed').notNull().default(0),
    completedIssue: integer('completed_issue', { mode: 'boolean' }).notNull().default(false),
    updatedAt: integer('updated_at').notNull(),
  },
  (table) => [
    uniqueIndex('idx_user_reading_activity_unique').on(table.userId, table.issueId, table.activityDate),
    index('idx_user_reading_activity_user_date').on(table.userId, table.activityDate),
  ]
);

export const userPreferences = sqliteTable('user_preferences', {
  userId: text('user_id')
    .primaryKey()
    .references(() => users.id, { onDelete: 'cascade' }),
  preferencesJson: text('preferences_json').notNull().default('{}'),
  updatedAt: integer('updated_at').notNull(),
});

export const pagePanels = sqliteTable(
  'page_panels',
  {
    id: text('id').primaryKey(),
    issueId: text('issue_id')
      .notNull()
      .references(() => issues.id, { onDelete: 'cascade' }),
    pageIndex: integer('page_index').notNull(),
    fileMtimeMs: integer('file_mtime_ms').notNull(),
    trimmed: integer('trimmed', { mode: 'boolean' }).notNull().default(false),
    panelsJson: text('panels_json').notNull(),
    createdAt: integer('created_at').notNull(),
  },
  (table) => [
    uniqueIndex('idx_page_panels_key').on(
      table.issueId,
      table.pageIndex,
      table.fileMtimeMs,
      table.trimmed
    ),
    index('idx_page_panels_issue').on(table.issueId),
  ]
);

export type UserRow = typeof users.$inferSelect;
export type LibraryRootRow = typeof libraryRoots.$inferSelect;
export type SeriesRow = typeof series.$inferSelect;
export type IssueRow = typeof issues.$inferSelect;
export type ReadingProgressRow = typeof readingProgress.$inferSelect;
export type BookmarkRow = typeof bookmarks.$inferSelect;
