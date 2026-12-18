import { createClient } from '@libsql/client';
import { drizzle } from 'drizzle-orm/libsql';
import { dbUrl, ensureRuntimeDirs } from '../config.js';
import * as schema from './schema.js';

ensureRuntimeDirs();

export const sqliteClient = createClient({
  url: dbUrl,
});

export const db = drizzle(sqliteClient, { schema });

export async function closeDatabase(): Promise<void> {
  sqliteClient.close();
}
