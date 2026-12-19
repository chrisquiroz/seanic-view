import { Router } from 'express';
import {
  StartMetadataMatchRequestSchema,
  TestMetadataProviderRequestSchema,
  UpdateMetadataSettingsRequestSchema,
  type MetadataMatchStatus,
} from '@seanic-view/shared';
import { requireAdmin, requireAuth } from '../auth/middleware.js';
import { testComicVineConnection } from '../services/metadata/comicVineClient.js';
import { metadataScraperService } from '../services/metadata/metadataScraperService.js';
import { testMetronConnection } from '../services/metadata/metronClient.js';
import {
  getMetadataCredentials,
  getMetadataSettingsSummary,
  setMetronAuthScheme,
  updateMetadataSettings,
} from '../services/settingsService.js';
import { formatZodError, HttpError } from '../utils/http.js';

export const adminMetadataRouter = Router();

adminMetadataRouter.use(requireAuth, requireAdmin);

adminMetadataRouter.get('/settings', async (_req, res) => {
  const settings = await getMetadataSettingsSummary();
  res.json(settings);
});

adminMetadataRouter.put('/settings', async (req, res) => {
  const parsed = UpdateMetadataSettingsRequestSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    throw new HttpError(400, formatZodError(parsed.error));
  }
  const settings = await updateMetadataSettings(parsed.data);
  res.json(settings);
});

adminMetadataRouter.post('/test', async (req, res) => {
  const parsed = TestMetadataProviderRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, formatZodError(parsed.error));
  }

  const saved = await getMetadataCredentials();

  if (parsed.data.provider === 'metron') {
    const token = parsed.data.metronApiToken?.trim() || saved.metronApiToken;
    if (!token) {
      res.json({ ok: false, message: 'No Metron API token entered or saved.' });
      return;
    }
    const result = await testMetronConnection(token, saved.metronAuthScheme);
    if (result.ok && result.authScheme !== saved.metronAuthScheme) {
      await setMetronAuthScheme(result.authScheme);
    }
    res.json(result);
    return;
  }

  const apiKey = parsed.data.comicVineApiKey?.trim() || saved.comicVineApiKey;
  if (!apiKey) {
    res.json({ ok: false, message: 'No Comic Vine API key entered or saved.' });
    return;
  }
  const result = await testComicVineConnection(apiKey);
  res.json(result);
});

adminMetadataRouter.post('/match', async (req, res) => {
  const parsed = StartMetadataMatchRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, formatZodError(parsed.error));
  }

  const status = await metadataScraperService.startMatch({
    seriesId: parsed.data?.seriesId,
    overwrite: parsed.data?.overwrite,
  });

  res.status(202).json(status);
});

adminMetadataRouter.post('/cancel', (_req, res) => {
  const status = metadataScraperService.cancel();
  res.json(status);
});

adminMetadataRouter.get('/status', (req, res) => {
  const accept = req.get('accept') ?? '';
  if (accept.includes('text/event-stream')) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (snapshot: MetadataMatchStatus) => {
      res.write(`data: ${JSON.stringify(snapshot)}\n\n`);
    };

    sendEvent(metadataScraperService.getStatus());

    const unsubscribe = metadataScraperService.subscribe(sendEvent);
    const keepAlive = setInterval(() => {
      res.write(': ping\n\n');
    }, 15000);

    req.on('close', () => {
      clearInterval(keepAlive);
      unsubscribe();
      res.end();
    });
    return;
  }

  res.json(metadataScraperService.getStatus());
});
