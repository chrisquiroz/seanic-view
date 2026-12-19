import os from 'node:os';
import { Router } from 'express';
import { UpdateServerSettingsRequestSchema } from '@seanic-view/shared';
import { requireAdmin, requireAuth } from '../auth/middleware.js';
import { port } from '../config.js';
import {
  getPublicBaseUrlSetting,
  setPublicBaseUrlSetting,
} from '../services/settingsService.js';
import { formatZodError, HttpError } from '../utils/http.js';

export const adminServerRouter = Router();

adminServerRouter.use(requireAuth, requireAdmin);

function detectLanUrls(): string[] {
  const interfaces = os.networkInterfaces();
  const seen = new Set<string>();
  const urls: string[] = [];

  for (const entries of Object.values(interfaces)) {
    if (!entries) continue;
    for (const info of entries) {
      if (info.family !== 'IPv4' || info.internal || !info.address) continue;
      if (seen.has(info.address)) continue;
      seen.add(info.address);
      urls.push(`http://${info.address}:${port}`);
    }
  }

  return urls.sort();
}

adminServerRouter.get('/info', async (_req, res) => {
  const { publicBaseUrl, updatedAt } = await getPublicBaseUrlSetting();
  res.json({
    port,
    lanUrls: detectLanUrls(),
    publicBaseUrl,
    updatedAt,
  });
});

adminServerRouter.put('/settings', async (req, res) => {
  const parsed = UpdateServerSettingsRequestSchema.safeParse(req.body ?? {});
  if (!parsed.success) {
    throw new HttpError(400, formatZodError(parsed.error));
  }

  const nextValue = parsed.data.clearPublicBaseUrl
    ? null
    : parsed.data.publicBaseUrl !== undefined
      ? parsed.data.publicBaseUrl
      : undefined;

  if (nextValue === undefined) {
    const current = await getPublicBaseUrlSetting();
    res.json({
      port,
      lanUrls: detectLanUrls(),
      publicBaseUrl: current.publicBaseUrl,
      updatedAt: current.updatedAt,
    });
    return;
  }

  try {
    const saved = await setPublicBaseUrlSetting(nextValue);
    res.json({
      port,
      lanUrls: detectLanUrls(),
      publicBaseUrl: saved.publicBaseUrl,
      updatedAt: saved.updatedAt,
    });
  } catch (err) {
    throw new HttpError(400, err instanceof Error ? err.message : 'Invalid Public Base URL');
  }
});
