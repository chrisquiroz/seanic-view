import { defineConfig } from 'drizzle-kit';
import path from 'node:path';
import { pathToFileURL } from 'node:url';

const dbPath = path.resolve(process.cwd(), '../../data/seanic-view.db');

export default defineConfig({
  schema: './src/db/schema.ts',
  out: './drizzle',
  dialect: 'sqlite',
  dbCredentials: {
    url: pathToFileURL(dbPath).href,
  },
});
