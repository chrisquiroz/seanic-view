import fs from 'node:fs';
import path from 'node:path';
import cookieParser from 'cookie-parser';
import express, { type NextFunction, type Request, type Response } from 'express';
import { webDistDir } from './config.js';
import { accountRouter } from './routes/account.js';
import { adminCatalogRouter } from './routes/adminCatalog.js';
import { adminDuplicatesRouter } from './routes/adminDuplicates.js';
import { adminFsRouter } from './routes/adminFs.js';
import { adminInvitesRouter } from './routes/adminInvites.js';
import { adminLibrariesRouter } from './routes/adminLibraries.js';
import { adminMetadataRouter } from './routes/adminMetadata.js';
import { adminScanRouter } from './routes/adminScan.js';
import { adminServerRouter } from './routes/adminServer.js';
import { adminUsersRouter } from './routes/adminUsers.js';
import { authRouter } from './routes/auth.js';
import { customCoversRouter } from './routes/customCovers.js';
import { homeRouter } from './routes/home.js';
import { libraryRouter } from './routes/library.js';
import { mediaRouter } from './routes/media.js';
import { preferencesRouter } from './routes/preferences.js';
import { bookmarksRouter, issueProgressRouter } from './routes/progress.js';
import { readingListsRouter } from './routes/readingLists.js';
import { shelvesRouter } from './routes/shelves.js';
import { HttpError, sendError } from './utils/http.js';

export function createApp(): express.Express {
  const app = express();

  // Trust loopback reverse proxies (e.g., Tailscale Funnel) for X-Forwarded-Proto and req.ip
  app.set('trust proxy', 'loopback');
  app.disable('x-powered-by');

  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('X-Frame-Options', 'SAMEORIGIN');
    res.setHeader('Referrer-Policy', 'same-origin');
    next();
  });

  // Allow larger .cbl XML import and custom cover image upload payloads before the global JSON cap
  app.use('/api/reading-lists/import-cbl', express.json({ limit: '5mb' }));
  for (const coverPath of ['/api/admin/franchises/:franchiseName/cover', '/api/admin/series/:id/cover']) {
    app.use(coverPath, express.raw({ type: 'image/*', limit: '8mb' }));
    app.use(coverPath, express.json({ limit: '12mb' }));
  }
  app.use(express.json({ limit: '1mb' }));
  app.use(cookieParser());

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, service: 'seanic-view' });
  });

  app.use('/api/auth', authRouter);
  app.use('/api/admin/fs', adminFsRouter);
  app.use('/api/admin/libraries', adminLibrariesRouter);
  app.use('/api/admin/invites', adminInvitesRouter);
  app.use('/api/admin/users', adminUsersRouter);
  app.use('/api/admin/scan', adminScanRouter);
  app.use('/api/admin/server', adminServerRouter);
  app.use('/api/admin/metadata', adminMetadataRouter);
  app.use('/api/admin/duplicates', adminDuplicatesRouter);
  app.use('/api/admin', adminCatalogRouter);
  app.use('/api/home', homeRouter);
  app.use('/api/library', libraryRouter);
  app.use('/api/reading-lists', readingListsRouter);
  app.use('/api/issues', issueProgressRouter);
  app.use('/api/issues', mediaRouter);
  app.use('/api/bookmarks', bookmarksRouter);
  app.use('/api/me', accountRouter);
  app.use('/api/me', preferencesRouter);
  app.use('/api/me', shelvesRouter);
  app.use('/api', customCoversRouter);

  // Return JSON 404 for unknown API routes instead of falling through to SPA HTML
  app.all('/api/{*splat}', (_req, res) => {
    sendError(res, 404, 'API endpoint not found');
  });

  const indexHtmlPath = path.join(webDistDir, 'index.html');
  if (fs.existsSync(indexHtmlPath)) {
    app.use(
      express.static(webDistDir, {
        index: false,
        maxAge: '7d',
        setHeaders(res, filePath) {
          const base = path.basename(filePath).toLowerCase();
          if (base.endsWith('.webmanifest')) {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
          }
          if (
            base.endsWith('.html') ||
            base === 'sw.js' ||
            base === 'registersw.js' ||
            base.endsWith('.webmanifest')
          ) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );

    app.get('/{*splat}', (_req, res) => {
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(indexHtmlPath);
    });
  } else {
    app.get('/', (_req, res) => {
      res
        .status(200)
        .type('text/plain')
        .send('Seanic View API is running. Build the web app with `npm run build` to serve the UI here.');
    });
  }

  app.use((err: unknown, _req: Request, res: Response, _next: NextFunction) => {
    if (err instanceof HttpError) {
      sendError(res, err.statusCode, err.message, err.details);
      return;
    }

    if (err instanceof SyntaxError && 'status' in err && (err as { status?: number }).status === 400) {
      sendError(res, 400, 'Malformed JSON request body');
      return;
    }

    if (typeof err === 'object' && err !== null && 'status' in err && (err as { status?: number }).status === 413) {
      sendError(res, 413, 'Request payload is too large');
      return;
    }

    console.error('[api] Unhandled error:', err);
    sendError(res, 500, 'Internal server error');
  });

  return app;
}
