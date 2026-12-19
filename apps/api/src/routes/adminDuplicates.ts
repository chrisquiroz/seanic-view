import { Router } from 'express';
import {
  CreateSkippedPageRuleRequestSchema,
  DismissDuplicateHashesRequestSchema,
  type DuplicateScanStatus,
} from '@seanic-view/shared';
import { requireAdmin, requireAuth } from '../auth/middleware.js';
import { duplicatePageService } from '../services/duplicatePageService.js';
import { formatZodError, getParam, HttpError } from '../utils/http.js';

export const adminDuplicatesRouter = Router();

adminDuplicatesRouter.use(requireAuth, requireAdmin);

adminDuplicatesRouter.post('/scan', async (_req, res) => {
  const status = await duplicatePageService.startScan();
  res.status(202).json(status);
});

adminDuplicatesRouter.post('/cancel', (_req, res) => {
  const status = duplicatePageService.cancel();
  res.json(status);
});

adminDuplicatesRouter.get('/status', (req, res) => {
  const accept = req.get('accept') ?? '';
  if (accept.includes('text/event-stream')) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (snapshot: DuplicateScanStatus) => {
      res.write(`data: ${JSON.stringify(snapshot)}\n\n`);
    };

    sendEvent(duplicatePageService.getStatus());

    const unsubscribe = duplicatePageService.subscribe(sendEvent);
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

  res.json(duplicatePageService.getStatus());
});

adminDuplicatesRouter.get('/clusters', async (_req, res) => {
  const result = await duplicatePageService.getClustersAndRules();
  res.json(result);
});

adminDuplicatesRouter.post('/rules', async (req, res) => {
  const parsed = CreateSkippedPageRuleRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, formatZodError(parsed.error));
  }

  const result = await duplicatePageService.createRule({
    dhash: parsed.data.dhash,
    label: parsed.data.label,
    sampleIssueId: parsed.data.sampleIssueId ?? null,
    samplePageIndex: parsed.data.samplePageIndex ?? null,
    hammingThreshold: parsed.data.hammingThreshold,
    createdByUserId: req.user!.id,
  });

  res.status(201).json(result);
});

adminDuplicatesRouter.delete('/rules/:id', async (req, res) => {
  const id = getParam(req.params.id, 'id');
  await duplicatePageService.deleteRule(id);
  res.json({ ok: true, id });
});

adminDuplicatesRouter.post('/dismiss', async (req, res) => {
  const parsed = DismissDuplicateHashesRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, formatZodError(parsed.error));
  }

  const dismissedCount = await duplicatePageService.dismissHashes(parsed.data.hashes);
  res.json({ ok: true, dismissedCount });
});
