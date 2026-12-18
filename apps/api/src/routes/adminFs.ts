import { Router } from 'express';
import { requireAdmin, requireAuth } from '../auth/middleware.js';
import { browseFilesystem } from '../services/fsBrowserService.js';

export const adminFsRouter = Router();

adminFsRouter.use(requireAuth, requireAdmin);

adminFsRouter.get('/browse', async (req, res) => {
  const rawPath = typeof req.query.path === 'string' ? req.query.path : undefined;
  const result = await browseFilesystem(rawPath);
  res.json(result);
});
