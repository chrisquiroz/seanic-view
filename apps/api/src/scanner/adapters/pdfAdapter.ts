import fsp from 'node:fs/promises';
import { Worker } from 'node:worker_threads';
import type { IssuePageMeta } from '@seanic-view/shared';
import type {
  PdfWorkerRequest,
  PdfWorkerResponse,
  SerializedExtractedPage,
} from './pdfWorker.js';
import type {
  ComicContainerAdapter,
  ContainerInspectResult,
  ContainerInspectWithCoverResult,
  ExtractedPage,
  ExtractPageOptions,
} from './types.js';

const DEFAULT_TARGET_WIDTH = 1600;
const DEFAULT_MAX_OPS_PER_WORKER = 15;
const LARGE_PDF_RECYCLE_BYTES = 50 * 1024 * 1024; // Immediately recycle WASM worker after >= 50 MB PDFs
const INSPECT_TIMEOUT_MS = 60_000;
const EXTRACT_TIMEOUT_MS = 90_000;
const BATCH_TIMEOUT_MS = 120_000;

function getMaxOpsPerWorker(): number {
  const raw = Number.parseInt(process.env.PDF_WORKER_MAX_OPS ?? String(DEFAULT_MAX_OPS_PER_WORKER), 10);
  return Number.isFinite(raw) && raw >= 1 ? raw : DEFAULT_MAX_OPS_PER_WORKER;
}

class PdfWorkerError extends Error {
  public readonly reason?: string;
  public readonly isTimeout: boolean;

  constructor(message: string, options?: { reason?: string; isTimeout?: boolean }) {
    super(message);
    this.name = 'PdfWorkerError';
    this.reason = options?.reason;
    this.isTimeout = Boolean(options?.isTimeout);
  }
}

function isMemoryOrWasmError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  const msg = err.message.toLowerCase();
  return (
    msg.includes('out of memory') ||
    msg.includes('not enough memory') ||
    msg.includes('cannot enlarge memory') ||
    msg.includes('memory access out of bounds') ||
    msg.includes('webassembly') ||
    msg.includes('abort(') ||
    msg.includes('wasm')
  );
}

function deserializePage(serialized: SerializedExtractedPage): ExtractedPage {
  return {
    buffer: Buffer.from(serialized.buffer),
    isEncodedImage: serialized.isEncodedImage,
    rawWidth: serialized.rawWidth,
    rawHeight: serialized.rawHeight,
    rawChannels: serialized.rawChannels,
  };
}

async function shouldRecycleForFileSize(filePath: string): Promise<boolean> {
  try {
    const stat = await fsp.stat(filePath);
    return stat.size >= LARGE_PDF_RECYCLE_BYTES;
  } catch {
    return false;
  }
}

class PdfWorkerClient {
  private worker: Worker | null = null;
  private opsOnCurrentWorker = 0;
  private totalOps = 0;
  private recycleCount = 0;
  private nextRequestId = 1;
  private queue: Promise<void> = Promise.resolve();
  private activeJob: {
    id: number;
    resolve: (res: PdfWorkerResponse) => void;
    reject: (err: Error) => void;
    timer: ReturnType<typeof setTimeout>;
  } | null = null;

  public getStats() {
    return {
      totalOps: this.totalOps,
      opsOnCurrentWorker: this.opsOnCurrentWorker,
      recycleCount: this.recycleCount,
      workerAlive: this.worker !== null,
    };
  }

  private spawnWorker(): Worker {
    const isTsSource = import.meta.url.endsWith('.ts');
    const workerUrl = new URL(isTsSource ? './pdfWorker.ts' : './pdfWorker.js', import.meta.url);
    const execArgv = isTsSource
      ? process.execArgv.length > 0
        ? [...process.execArgv]
        : ['--import', 'tsx']
      : [];

    const worker = new Worker(workerUrl, { execArgv });

    worker.on('message', (res: PdfWorkerResponse) => {
      const job = this.activeJob;
      if (!job || job.id !== res.id) return;
      clearTimeout(job.timer);
      this.activeJob = null;
      worker.unref();
      job.resolve(res);
    });

    const handleCrash = (err: Error) => {
      if (this.worker === worker) {
        this.worker = null;
        this.opsOnCurrentWorker = 0;
      }
      const job = this.activeJob;
      if (job) {
        clearTimeout(job.timer);
        this.activeJob = null;
        job.reject(new PdfWorkerError(err.message || 'PDF worker crashed', { reason: 'WORKER_CRASH' }));
      }
    };

    worker.on('error', (err) => handleCrash(err));
    worker.on('exit', (code) => {
      if (this.activeJob) {
        handleCrash(new Error(`PDF worker exited unexpectedly with code ${code}`));
      } else if (this.worker === worker) {
        this.worker = null;
        this.opsOnCurrentWorker = 0;
      }
    });

    worker.unref();
    this.worker = worker;
    this.opsOnCurrentWorker = 0;
    return worker;
  }

  private async terminateWorker(countAsRecycle: boolean): Promise<void> {
    const worker = this.worker;
    this.worker = null;
    this.opsOnCurrentWorker = 0;
    if (!worker) return;
    if (countAsRecycle) {
      this.recycleCount += 1;
    }
    try {
      await worker.terminate();
    } catch {
      // Ignore termination errors
    }
  }

  private executeOnce(
    buildReq: (id: number) => PdfWorkerRequest,
    timeoutMs: number
  ): Promise<PdfWorkerResponse> {
    return new Promise<PdfWorkerResponse>((resolve, reject) => {
      const worker = this.worker ?? this.spawnWorker();
      const id = this.nextRequestId++;
      worker.ref();

      const timer = setTimeout(() => {
        if (this.activeJob?.id !== id) return;
        this.activeJob = null;
        void this.terminateWorker(true).finally(() => {
          reject(
            new PdfWorkerError(`PDF operation timed out after ${Math.round(timeoutMs / 1000)}s`, {
              reason: 'TIMEOUT',
              isTimeout: true,
            })
          );
        });
      }, timeoutMs);

      this.activeJob = { id, resolve, reject, timer };
      try {
        worker.postMessage(buildReq(id));
      } catch (err) {
        clearTimeout(timer);
        this.activeJob = null;
        worker.unref();
        reject(err instanceof Error ? err : new Error(String(err)));
      }
    });
  }

  public run<T extends PdfWorkerResponse & { ok: true }>(
    buildReq: (id: number) => PdfWorkerRequest,
    options: { timeoutMs?: number; recycleAfter?: boolean } = {}
  ): Promise<T> {
    const timeoutMs = options.timeoutMs ?? EXTRACT_TIMEOUT_MS;
    const recycleAfter = Boolean(options.recycleAfter);

    const task = this.queue.then(async (): Promise<T> => {
      const attempt = async (): Promise<T> => {
        const res = await this.executeOnce(buildReq, timeoutMs);
        this.opsOnCurrentWorker += 1;
        this.totalOps += 1;

        if (!res.ok) {
          throw new PdfWorkerError(res.message, { reason: res.reason });
        }

        if (recycleAfter || this.opsOnCurrentWorker >= getMaxOpsPerWorker()) {
          await this.terminateWorker(true);
        }

        return res as T;
      };

      try {
        return await attempt();
      } catch (err) {
        if (err instanceof PdfWorkerError && err.isTimeout) {
          throw err;
        }
        const shouldRetry =
          isMemoryOrWasmError(err) ||
          (err instanceof PdfWorkerError && err.reason === 'WORKER_CRASH');

        if (!shouldRetry) {
          if (recycleAfter || this.opsOnCurrentWorker >= getMaxOpsPerWorker()) {
            await this.terminateWorker(true);
          }
          throw err;
        }

        await this.terminateWorker(true);
        return await attempt();
      }
    });

    this.queue = task.then(
      () => undefined,
      () => undefined
    );
    return task;
  }

  public async shutdown(): Promise<void> {
    if (this.activeJob) {
      clearTimeout(this.activeJob.timer);
      const job = this.activeJob;
      this.activeJob = null;
      job.reject(new PdfWorkerError('PDF worker shutting down'));
    }
    await this.terminateWorker(false);
  }
}

const pdfWorkerClient = new PdfWorkerClient();

export function getPdfDiagnostics() {
  return {
    worker: pdfWorkerClient.getStats(),
  };
}

export async function shutdownPdfWorker(): Promise<void> {
  await pdfWorkerClient.shutdown();
}

export class PdfAdapter implements ComicContainerAdapter {
  public readonly format = 'pdf' as const;

  public async inspect(filePath: string): Promise<ContainerInspectResult> {
    const recycleAfter = await shouldRecycleForFileSize(filePath);
    const res = await pdfWorkerClient.run<Extract<PdfWorkerResponse, { ok: true; op: 'inspect' }>>(
      (id) => ({ id, op: 'inspect', filePath }),
      { timeoutMs: INSPECT_TIMEOUT_MS, recycleAfter }
    );
    return res.result;
  }

  /**
   * Streams and opens a PDF once inside the isolated MuPDF worker, returning page bounds
   * AND the rendered cover page in a single pass so scanning large PDF magazines avoids
   * opening them twice.
   */
  public async inspectWithCover(
    filePath: string,
    options?: ExtractPageOptions
  ): Promise<ContainerInspectWithCoverResult> {
    const coverWidth = options?.targetWidth && options.targetWidth > 0 ? options.targetWidth : 420;
    const recycleAfter = await shouldRecycleForFileSize(filePath);
    const res = await pdfWorkerClient.run<
      Extract<PdfWorkerResponse, { ok: true; op: 'inspectWithCover' }>
    >((id) => ({ id, op: 'inspectWithCover', filePath, coverWidth }), {
      timeoutMs: BATCH_TIMEOUT_MS,
      recycleAfter,
    });

    return {
      ...res.result,
      coverPage: res.cover ? deserializePage(res.cover) : null,
      coverError: res.coverError,
    };
  }

  public async extractPage(
    filePath: string,
    pageMeta: IssuePageMeta,
    options?: ExtractPageOptions
  ): Promise<ExtractedPage> {
    const targetWidth =
      options?.targetWidth && options.targetWidth > 0 ? options.targetWidth : DEFAULT_TARGET_WIDTH;
    const recycleAfter = await shouldRecycleForFileSize(filePath);
    const res = await pdfWorkerClient.run<
      Extract<PdfWorkerResponse, { ok: true; op: 'extractPage' }>
    >((id) => ({ id, op: 'extractPage', filePath, pageIndex: pageMeta.index, targetWidth }), {
      timeoutMs: EXTRACT_TIMEOUT_MS,
      recycleAfter,
    });
    return deserializePage(res.page);
  }

  public async extractPagesBatch(
    filePath: string,
    pages: IssuePageMeta[],
    options?: ExtractPageOptions
  ): Promise<Map<number, ExtractedPage>> {
    const out = new Map<number, ExtractedPage>();
    if (pages.length === 0) return out;
    if (pages.length === 1) {
      out.set(pages[0]!.index, await this.extractPage(filePath, pages[0]!, options));
      return out;
    }

    const targetWidth =
      options?.targetWidth && options.targetWidth > 0 ? options.targetWidth : DEFAULT_TARGET_WIDTH;
    const recycleAfter = (await shouldRecycleForFileSize(filePath)) || pages.length >= 6;
    const res = await pdfWorkerClient.run<
      Extract<PdfWorkerResponse, { ok: true; op: 'extractBatch' }>
    >(
      (id) => ({
        id,
        op: 'extractBatch',
        filePath,
        pageIndices: pages.map((p) => p.index),
        targetWidth,
      }),
      { timeoutMs: BATCH_TIMEOUT_MS, recycleAfter }
    );

    for (const item of res.items) {
      out.set(item.index, deserializePage(item.page));
    }
    return out;
  }

  public async probePageDimensions(filePath: string, pages: IssuePageMeta[]): Promise<IssuePageMeta[]> {
    if (pages.length === 0 || pages.every((p) => p.width && p.height)) {
      return pages;
    }
    const inspected = await this.inspect(filePath);
    const byIndex = new Map(inspected.pages.map((p) => [p.index, p]));
    return pages.map((page) => {
      if (page.width && page.height) return page;
      const found = byIndex.get(page.index);
      return found?.width && found?.height ? { ...page, width: found.width, height: found.height } : page;
    });
  }
}
