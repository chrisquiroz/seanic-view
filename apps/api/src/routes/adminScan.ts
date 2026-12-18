import { Router } from 'express';
import { StartScanRequestSchema, type ScanStatus } from '@seanic-view/shared';
import { requireAdmin, requireAuth } from '../auth/middleware.js';
import { scannerService } from '../scanner/scannerService.js';
import { formatZodError, HttpError } from '../utils/http.js';

export const adminScanRouter = Router();

adminScanRouter.use(requireAuth, requireAdmin);

adminScanRouter.post('/', async (req, res) => {
  const parsed = StartScanRequestSchema.safeParse(req.body);
  if (!parsed.success) {
    throw new HttpError(400, formatZodError(parsed.error));
  }

  const status = await scannerService.startScan({
    libraryRootId: parsed.data?.libraryRootId,
    forceRescan: parsed.data?.forceRescan,
  });

  res.status(202).json(status);
});

adminScanRouter.get('/status', (req, res) => {
  const accept = req.get('accept') ?? '';
  if (accept.includes('text/event-stream')) {
    res.setHeader('Content-Type', 'text/event-stream');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.flushHeaders?.();

    const sendEvent = (snapshot: ScanStatus) => {
      res.write(`data: ${JSON.stringify(snapshot)}\n\n`);
    };

    sendEvent(scannerService.getStatus());

    const unsubscribe = scannerService.subscribe(sendEvent);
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

  res.json(scannerService.getStatus());
});
