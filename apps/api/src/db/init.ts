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
    issue_count INTEGER NOT NULL DEFAULT 0,
    summary TEXT,
    publisher TEXT,
    start_year INTEGER,
    external_source TEXT,
    external_id TEXT,
    metadata_updated_at INTEGER,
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
    has_comic_info INTEGER NOT NULL DEFAULT 0,
    external_source TEXT,
    external_id TEXT,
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
}
