import { sqliteClient } from './index.js';

const INIT_STATEMENTS: string[] = [
  `PRAGMA journal_mode = WAL`,
  `PRAGMA synchronous = NORMAL`,
  `PRAGMA foreign_keys = ON`,
  `PRAGMA busy_timeout = 5000`,
  `CREATE TABLE IF NOT EXISTS users (
    id TEXT PRIMARY KEY NOT NULL,
    username TEXT NOT NULL UNIQUE,
    display_name TEXT NOT NULL,
    password_hash TEXT NOT NULL,
    role TEXT NOT NULL CHECK (role IN ('ADMIN', 'MEMBER')),
    theme_id TEXT NOT NULL DEFAULT 'modern-dark',
    is_active INTEGER NOT NULL DEFAULT 1,
    token_version INTEGER NOT NULL DEFAULT 1,
    offline_downloads_count INTEGER NOT NULL DEFAULT 0,
    last_active_at INTEGER,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS invite_tokens (
    id TEXT PRIMARY KEY NOT NULL,
    token_hash TEXT NOT NULL UNIQUE,
    label TEXT,
    created_by_user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    used_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    used_at INTEGER,
    expires_at INTEGER,
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_invite_tokens_created_by ON invite_tokens(created_by_user_id)`,
  `CREATE TABLE IF NOT EXISTS library_roots (
    id TEXT PRIMARY KEY NOT NULL,
    name TEXT NOT NULL,
    path TEXT NOT NULL UNIQUE,
    media_type TEXT NOT NULL CHECK (media_type IN ('COMIC', 'STRIP', 'MAGAZINE')),
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS series (
    id TEXT PRIMARY KEY NOT NULL,
    library_root_id TEXT NOT NULL REFERENCES library_roots(id) ON DELETE CASCADE,
    media_type TEXT NOT NULL CHECK (media_type IN ('COMIC', 'STRIP', 'MAGAZINE')),
    title TEXT NOT NULL,
    sort_title TEXT NOT NULL,
    franchise_group TEXT,
    folder_path TEXT NOT NULL UNIQUE,
    cover_issue_id TEXT,
    custom_cover_path TEXT,
    issue_count INTEGER NOT NULL DEFAULT 0,
    summary TEXT,
    publisher TEXT,
    start_year INTEGER,
    characters TEXT NOT NULL DEFAULT '[]',
    teams TEXT NOT NULL DEFAULT '[]',
    story_arcs TEXT NOT NULL DEFAULT '[]',
    release_date TEXT,
    external_source TEXT,
    external_id TEXT,
    metadata_updated_at INTEGER,
    metadata_matched_at INTEGER,
    metadata_locked INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_series_library_root ON series(library_root_id)`,
  `CREATE INDEX IF NOT EXISTS idx_series_media_type ON series(media_type)`,
  `CREATE INDEX IF NOT EXISTS idx_series_franchise_group ON series(franchise_group)`,
  `CREATE INDEX IF NOT EXISTS idx_series_sort_title ON series(sort_title)`,
  `CREATE TABLE IF NOT EXISTS issues (
    id TEXT PRIMARY KEY NOT NULL,
    series_id TEXT NOT NULL REFERENCES series(id) ON DELETE CASCADE,
    library_root_id TEXT NOT NULL REFERENCES library_roots(id) ON DELETE CASCADE,
    file_path TEXT NOT NULL UNIQUE,
    file_name TEXT NOT NULL,
    file_extension TEXT NOT NULL CHECK (file_extension IN ('cbz', 'cbr', 'pdf')),
    file_size INTEGER NOT NULL,
    file_mtime_ms INTEGER NOT NULL,
    title TEXT NOT NULL,
    issue_number_text TEXT,
    issue_number_sort REAL,
    volume INTEGER,
    year INTEGER,
    page_count INTEGER NOT NULL DEFAULT 0,
    pages_json TEXT NOT NULL DEFAULT '[]',
    dimensions_probed INTEGER NOT NULL DEFAULT 0,
    cover_path TEXT,
    cover_width INTEGER,
    cover_height INTEGER,
    summary TEXT,
    writer TEXT,
    penciller TEXT,
    publisher TEXT,
    tags TEXT NOT NULL DEFAULT '[]',
    characters TEXT NOT NULL DEFAULT '[]',
    teams TEXT NOT NULL DEFAULT '[]',
    story_arcs TEXT NOT NULL DEFAULT '[]',
    release_date TEXT,
    has_comic_info INTEGER NOT NULL DEFAULT 0,
    external_source TEXT,
    external_id TEXT,
    metadata_matched_at INTEGER,
    metadata_locked INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_issues_series ON issues(series_id)`,
  `CREATE INDEX IF NOT EXISTS idx_issues_library_root ON issues(library_root_id)`,
  `CREATE INDEX IF NOT EXISTS idx_issues_series_order ON issues(series_id, issue_number_sort)`,
  `CREATE TABLE IF NOT EXISTS reading_progress (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
    current_page INTEGER NOT NULL DEFAULT 0,
    total_pages INTEGER NOT NULL DEFAULT 0,
    is_completed INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_reading_progress_user_issue ON reading_progress(user_id, issue_id)`,
  `CREATE TABLE IF NOT EXISTS bookmarks (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
    page_index INTEGER NOT NULL,
    label TEXT,
    created_at INTEGER NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_bookmarks_user_issue_page ON bookmarks(user_id, issue_id, page_index)`,
  `CREATE INDEX IF NOT EXISTS idx_bookmarks_user_issue ON bookmarks(user_id, issue_id)`,
  `CREATE TABLE IF NOT EXISTS user_reading_activity (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    issue_id TEXT REFERENCES issues(id) ON DELETE SET NULL,
    activity_date TEXT NOT NULL,
    pages_viewed INTEGER NOT NULL DEFAULT 0,
    completed_issue INTEGER NOT NULL DEFAULT 0,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_user_reading_activity_unique ON user_reading_activity(user_id, issue_id, activity_date)`,
  `CREATE INDEX IF NOT EXISTS idx_user_reading_activity_user_date ON user_reading_activity(user_id, activity_date)`,
  `CREATE TABLE IF NOT EXISTS user_preferences (
    user_id TEXT PRIMARY KEY NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    preferences_json TEXT NOT NULL DEFAULT '{}',
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS page_panels (
    id TEXT PRIMARY KEY NOT NULL,
    issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
    page_index INTEGER NOT NULL,
    file_mtime_ms INTEGER NOT NULL,
    trimmed INTEGER NOT NULL DEFAULT 0,
    panels_json TEXT NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_page_panels_key ON page_panels(issue_id, page_index, file_mtime_ms, trimmed)`,
  `CREATE INDEX IF NOT EXISTS idx_page_panels_issue ON page_panels(issue_id)`,
  `CREATE TABLE IF NOT EXISTS user_series_meta (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    series_id TEXT NOT NULL REFERENCES series(id) ON DELETE CASCADE,
    is_favorite INTEGER NOT NULL DEFAULT 0,
    want_to_read INTEGER NOT NULL DEFAULT 0,
    rating INTEGER CHECK (rating IS NULL OR (rating >= 1 AND rating <= 5)),
    updated_at INTEGER NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_user_series_meta_unique ON user_series_meta(user_id, series_id)`,
  `CREATE INDEX IF NOT EXISTS idx_user_series_meta_user ON user_series_meta(user_id)`,
  `CREATE TABLE IF NOT EXISTS user_issue_meta (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
    is_favorite INTEGER NOT NULL DEFAULT 0,
    rating INTEGER CHECK (rating IS NULL OR (rating >= 1 AND rating <= 5)),
    updated_at INTEGER NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_user_issue_meta_unique ON user_issue_meta(user_id, issue_id)`,
  `CREATE INDEX IF NOT EXISTS idx_user_issue_meta_user ON user_issue_meta(user_id)`,
  `CREATE TABLE IF NOT EXISTS user_collections (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT,
    type TEXT NOT NULL CHECK (type IN ('MANUAL', 'SMART')),
    rules_json TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_user_collections_user ON user_collections(user_id)`,
  `CREATE TABLE IF NOT EXISTS user_collection_items (
    id TEXT PRIMARY KEY NOT NULL,
    collection_id TEXT NOT NULL REFERENCES user_collections(id) ON DELETE CASCADE,
    series_id TEXT REFERENCES series(id) ON DELETE CASCADE,
    issue_id TEXT REFERENCES issues(id) ON DELETE CASCADE,
    sort_order INTEGER NOT NULL DEFAULT 0,
    added_at INTEGER NOT NULL,
    CHECK (series_id IS NOT NULL OR issue_id IS NOT NULL)
  )`,
  `CREATE INDEX IF NOT EXISTS idx_user_collection_items_collection ON user_collection_items(collection_id)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_user_collection_items_series ON user_collection_items(collection_id, series_id) WHERE series_id IS NOT NULL`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_user_collection_items_issue ON user_collection_items(collection_id, issue_id) WHERE issue_id IS NOT NULL`,
  `CREATE TABLE IF NOT EXISTS app_settings (
    key TEXT PRIMARY KEY NOT NULL,
    value TEXT NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS reading_lists (
    id TEXT PRIMARY KEY NOT NULL,
    user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    description TEXT,
    is_shared_with_all INTEGER NOT NULL DEFAULT 0,
    source_file_name TEXT,
    created_at INTEGER NOT NULL,
    updated_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_reading_lists_user ON reading_lists(user_id)`,
  `CREATE INDEX IF NOT EXISTS idx_reading_lists_shared ON reading_lists(is_shared_with_all)`,
  `CREATE TABLE IF NOT EXISTS reading_list_items (
    id TEXT PRIMARY KEY NOT NULL,
    reading_list_id TEXT NOT NULL REFERENCES reading_lists(id) ON DELETE CASCADE,
    sort_order INTEGER NOT NULL DEFAULT 0,
    issue_id TEXT REFERENCES issues(id) ON DELETE SET NULL,
    cbl_series TEXT,
    cbl_number TEXT,
    cbl_volume INTEGER,
    cbl_year INTEGER,
    cbl_external_source TEXT,
    cbl_external_issue_id TEXT,
    match_status TEXT NOT NULL CHECK (match_status IN ('MATCHED', 'MISSING')),
    created_at INTEGER NOT NULL
  )`,
  `CREATE INDEX IF NOT EXISTS idx_reading_list_items_list ON reading_list_items(reading_list_id, sort_order)`,
  `CREATE INDEX IF NOT EXISTS idx_reading_list_items_issue ON reading_list_items(issue_id)`,
  `CREATE TABLE IF NOT EXISTS page_hashes (
    id TEXT PRIMARY KEY NOT NULL,
    issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
    page_index INTEGER NOT NULL,
    file_mtime_ms INTEGER NOT NULL,
    dhash TEXT NOT NULL,
    edge TEXT NOT NULL CHECK (edge IN ('FRONT', 'BACK')),
    is_blank INTEGER NOT NULL DEFAULT 0,
    created_at INTEGER NOT NULL
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_page_hashes_unique ON page_hashes(issue_id, page_index, file_mtime_ms)`,
  `CREATE INDEX IF NOT EXISTS idx_page_hashes_dhash ON page_hashes(dhash)`,
  `CREATE INDEX IF NOT EXISTS idx_page_hashes_issue ON page_hashes(issue_id)`,
  `CREATE TABLE IF NOT EXISTS skipped_page_rules (
    id TEXT PRIMARY KEY NOT NULL,
    dhash TEXT NOT NULL UNIQUE,
    label TEXT NOT NULL,
    sample_issue_id TEXT REFERENCES issues(id) ON DELETE SET NULL,
    sample_page_index INTEGER,
    hamming_threshold INTEGER NOT NULL DEFAULT 4,
    created_by_user_id TEXT REFERENCES users(id) ON DELETE SET NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS dismissed_duplicate_hashes (
    dhash TEXT PRIMARY KEY NOT NULL,
    created_at INTEGER NOT NULL
  )`,
  `CREATE TABLE IF NOT EXISTS issue_skipped_pages (
    id TEXT PRIMARY KEY NOT NULL,
    issue_id TEXT NOT NULL REFERENCES issues(id) ON DELETE CASCADE,
    page_index INTEGER NOT NULL,
    rule_id TEXT NOT NULL REFERENCES skipped_page_rules(id) ON DELETE CASCADE
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS idx_issue_skipped_pages_unique ON issue_skipped_pages(issue_id, page_index)`,
  `CREATE INDEX IF NOT EXISTS idx_issue_skipped_pages_rule ON issue_skipped_pages(rule_id)`,
  `CREATE TABLE IF NOT EXISTS franchise_meta (
    franchise_key TEXT PRIMARY KEY NOT NULL,
    display_name TEXT NOT NULL,
    description TEXT,
    custom_cover_path TEXT,
    updated_at INTEGER NOT NULL
  )`,
];

async function ensureColumn(tableName: string, columnName: string, definitionSql: string): Promise<boolean> {
  const info = await sqliteClient.execute(`PRAGMA table_info(${tableName})`);
  const exists = info.rows.some((row) => String(row.name ?? row[1] ?? '').toLowerCase() === columnName.toLowerCase());
  if (exists) return false;
  await sqliteClient.execute(`ALTER TABLE ${tableName} ADD COLUMN ${columnName} ${definitionSql}`);
  return true;
}

export async function initializeDatabase(): Promise<void> {
  for (const sql of INIT_STATEMENTS) {
    await sqliteClient.execute(sql);
  }

  // Upgrade existing Phase 1 databases seamlessly
  const addedDimensionsFlag = await ensureColumn(
    'issues',
    'dimensions_probed',
    'INTEGER NOT NULL DEFAULT 0'
  );
  if (addedDimensionsFlag) {
    await sqliteClient.execute(`UPDATE issues SET dimensions_probed = 1 WHERE file_extension = 'pdf'`);
  }

  // Upgrade existing Phase 1/2 databases with Phase 3A rich metadata columns
  for (const table of ['series', 'issues'] as const) {
    await ensureColumn(table, 'characters', "TEXT NOT NULL DEFAULT '[]'");
    await ensureColumn(table, 'teams', "TEXT NOT NULL DEFAULT '[]'");
    await ensureColumn(table, 'story_arcs', "TEXT NOT NULL DEFAULT '[]'");
    await ensureColumn(table, 'release_date', 'TEXT');
    await ensureColumn(table, 'metadata_matched_at', 'INTEGER');
  }

  await sqliteClient.execute(
    `CREATE INDEX IF NOT EXISTS idx_issues_metadata_matched ON issues(metadata_matched_at)`
  );

  // Ensure is_blank exists if an earlier dev DB had page_hashes without it
  await ensureColumn('page_hashes', 'is_blank', 'INTEGER NOT NULL DEFAULT 0');

  // Phase 4 user columns (session invalidation on password change/reset + Phase 5 offline counter)
  await ensureColumn('users', 'token_version', 'INTEGER NOT NULL DEFAULT 1');
  await ensureColumn('users', 'offline_downloads_count', 'INTEGER NOT NULL DEFAULT 0');

  // Functional Polish Pack A columns (custom covers + metadata locks)
  await ensureColumn('series', 'custom_cover_path', 'TEXT');
  await ensureColumn('series', 'metadata_locked', 'INTEGER NOT NULL DEFAULT 0');
  await ensureColumn('issues', 'metadata_locked', 'INTEGER NOT NULL DEFAULT 0');
}
