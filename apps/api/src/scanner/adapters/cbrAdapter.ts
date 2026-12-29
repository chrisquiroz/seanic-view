import fsp from 'node:fs/promises';
import { Worker } from 'node:worker_threads';
import type { IssuePageMeta } from '@seanic-view/shared';
import { ensureRuntimeDirs, tmpCacheDir } from '../../config.js';
import {
  detectNativeCbrTool,
  nativeExtractMultipleEntries,
  nativeExtractSingleEntry,
  nativeInspectCbr,
  nativeProbePageDimensions,
  type NativeCbrTool,
} from './cbrNative.js';
import type { CbrWorkerRequest, CbrWorkerResponse } from './cbrWorker.js';
import type {
  ComicContainerAdapter,
  ContainerInspectResult,
  ExtractedPage,
} from './types.js';

const DEFAULT_MAX_OPS_PER_WORKER = 40;
const LARGE_CBR_RECYCLE_BYTES = 100 * 1024 * 1024; // Recycle WASM worker immediately after >= 100 MB archives
const OP_TIMEOUT_MS = 60_000;
const PROBE_TIMEOUT_MS = 180_000;

async function isLargeCbrFile(filePath: string): Promise<boolean> {
  try {
    const stat = await fsp.stat(filePath);
    return stat.size >= LARGE_CBR_RECYCLE_BYTES;
  } catch {
    return false;
  }
}

function getMaxOpsPerWorker(): number {
  const raw = Number.parseInt(process.env.CBR_WORKER_MAX_OPS ?? String(DEFAULT_MAX_OPS_PER_WORKER), 10);
  return Number.isFinite(raw) && raw >= 1 ? raw : DEFAULT_MAX_OPS_PER_WORKER;
}

class CbrWorkerError extends Error {
  public readonly reason?: string;
  public readonly isTimeout: boolean;

  constructor(message: string, options?: { reason?: string; isTimeout?: boolean }) {
    super(message);
    this.name = 'CbrWorkerError';
    this.reason = options?.reason;
    this.isTimeout = Boolean(options?.isTimeout);
  }
}

function isMemoryOrWasmError(err: unknown): boolean {
  if (!(err instanceof Error)) return false;
  if (err instanceof CbrWorkerError && err.reason === 'ERAR_NO_MEMORY') return true;
  const msg = err.message.toLowerCase();
  return (
    msg.includes('erar_no_memory') ||
    msg.includes('not enough memory') ||
    msg.includes('out of memory') ||
    msg.includes('cannot enlarge memory') ||
    msg.includes('memory access out of bounds') ||
    msg.includes('webassembly') ||
    msg.includes('abort(')
  );
}

class CbrWorkerClient {
  private worker: Worker | null = null;
  private opsOnCurrentWorker = 0;
  private totalOps = 0;
  private recycleCount = 0;
  private nextRequestId = 1;
  private queue: Promise<void> = Promise.resolve();
  private activeJob: {
    id: number;
    resolve: (res: CbrWorkerResponse) => void;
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
    ensureRuntimeDirs();
    const isTsSource = import.meta.url.endsWith('.ts');
    const workerUrl = new URL(isTsSource ? './cbrWorker.ts' : './cbrWorker.js', import.meta.url);
    const execArgv = isTsSource
      ? process.execArgv.length > 0
        ? [...process.execArgv]
        : ['--import', 'tsx']
      : [];

    const worker = new Worker(workerUrl, {
      workerData: { tmpCacheDir },
      execArgv,
    });

    worker.on('message', (res: CbrWorkerResponse) => {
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
        job.reject(new CbrWorkerError(err.message || 'CBR worker crashed', { reason: 'WORKER_CRASH' }));
      }
    };

    worker.on('error', (err) => handleCrash(err));
    worker.on('exit', (code) => {
      if (this.activeJob) {
        handleCrash(new Error(`CBR worker exited unexpectedly with code ${code}`));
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
    buildReq: (id: number) => CbrWorkerRequest,
    timeoutMs: number
  ): Promise<CbrWorkerResponse> {
    return new Promise<CbrWorkerResponse>((resolve, reject) => {
      const worker = this.worker ?? this.spawnWorker();
      const id = this.nextRequestId++;
      worker.ref();

      const timer = setTimeout(() => {
        if (this.activeJob?.id !== id) return;
        this.activeJob = null;
        void this.terminateWorker(true).finally(() => {
          reject(
            new CbrWorkerError(`CBR operation timed out after ${Math.round(timeoutMs / 1000)}s`, {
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

  public run<T extends CbrWorkerResponse & { ok: true }>(
    buildReq: (id: number) => CbrWorkerRequest,
    options: { timeoutMs?: number; recycleAfter?: boolean } = {}
  ): Promise<T> {
    const timeoutMs = options.timeoutMs ?? OP_TIMEOUT_MS;
    const recycleAfter = Boolean(options.recycleAfter);

    const task = this.queue.then(async (): Promise<T> => {
      const attempt = async (): Promise<T> => {
        const res = await this.executeOnce(buildReq, timeoutMs);
        this.opsOnCurrentWorker += 1;
        this.totalOps += 1;

        if (!res.ok) {
          throw new CbrWorkerError(res.message, { reason: res.reason });
        }

        if (recycleAfter || this.opsOnCurrentWorker >= getMaxOpsPerWorker()) {
          await this.terminateWorker(true);
        }

        return res as T;
      };

      try {
        return await attempt();
      } catch (err) {
        if (err instanceof CbrWorkerError && err.isTimeout) {
          throw err;
        }
        const shouldRetry =
          isMemoryOrWasmError(err) ||
          (err instanceof CbrWorkerError && err.reason === 'WORKER_CRASH');

        if (!shouldRetry) {
          // Even on non-memory errors, still honor scheduled recycle boundary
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
      job.reject(new CbrWorkerError('CBR worker shutting down'));
    }
    await this.terminateWorker(false);
  }
}

const workerClient = new CbrWorkerClient();
let loggedBackend = false;

type BackendPreference = 'auto' | 'native' | 'wasm';

function getBackendPreference(): BackendPreference {
  const raw = (process.env.CBR_BACKEND ?? 'auto').trim().toLowerCase();
  if (raw === 'native' || raw === 'wasm') return raw;
  return 'auto';
}

function resolveNativeTool(): NativeCbrTool | null {
  const pref = getBackendPreference();
  if (pref === 'wasm') {
    if (!loggedBackend) {
      loggedBackend = true;
      console.log('[cbr] Using extractor: node-unrar-js (recyclable WASM worker, CBR_BACKEND=wasm)');
    }
    return null;
  }

  const tool = detectNativeCbrTool();
  if (!loggedBackend) {
    loggedBackend = true;
    if (tool) {
      console.log(`[cbr] Using native extractor: ${tool.kind} (${tool.executable})`);
    } else {
      console.log('[cbr] Using extractor: node-unrar-js (recyclable WASM worker)');
    }
  }
  return tool;
}

export function getCbrDiagnostics() {
  const pref = getBackendPreference();
  const tool = pref === 'wasm' ? null : detectNativeCbrTool();
  return {
    backendPreference: pref,
    activeBackend: tool ? tool.kind : 'wasm',
    nativeExecutable: tool?.executable ?? null,
    worker: workerClient.getStats(),
  };
}

export async function shutdownCbrWorker(): Promise<void> {
  await workerClient.shutdown();
}

export class CbrAdapter implements ComicContainerAdapter {
  public readonly format = 'cbr' as const;

  public async inspect(filePath: string): Promise<ContainerInspectResult> {
    const tool = resolveNativeTool();
    if (tool) {
      try {
        return await nativeInspectCbr(tool, filePath);
      } catch (err) {
        if (getBackendPreference() === 'native') throw err;
        console.warn(`[cbr] Native ${tool.kind} inspect failed for ${filePath}; falling back to WASM worker:`, (err as Error).message);
      }
    }

    const recycleAfter = await isLargeCbrFile(filePath);
    const res = await workerClient.run<Extract<CbrWorkerResponse, { ok: true; op: 'inspect' }>>(
      (id) => ({ id, op: 'inspect', filePath }),
      { timeoutMs: OP_TIMEOUT_MS, recycleAfter }
    );
    return res.result;
  }

  public async extractPage(filePath: string, page: IssuePageMeta): Promise<ExtractedPage> {
    const tool = resolveNativeTool();
    if (tool) {
      try {
        const buffer = await nativeExtractSingleEntry(tool, filePath, page.name);
        return { buffer, isEncodedImage: true };
      } catch (err) {
        if (getBackendPreference() === 'native') throw err;
        console.warn(`[cbr] Native ${tool.kind} extract failed for ${filePath} (${page.name}); falling back to WASM worker:`, (err as Error).message);
      }
    }

    const recycleAfter = await isLargeCbrFile(filePath);
    const res = await workerClient.run<Extract<CbrWorkerResponse, { ok: true; op: 'extractEntry' }>>(
      (id) => ({ id, op: 'extractEntry', filePath, entryName: page.name }),
      { timeoutMs: OP_TIMEOUT_MS, recycleAfter }
    );
    return { buffer: Buffer.from(res.buffer), isEncodedImage: true };
  }

  public async extractPagesBatch(
    filePath: string,
    pages: IssuePageMeta[]
  ): Promise<Map<number, ExtractedPage>> {
    const out = new Map<number, ExtractedPage>();
    if (pages.length === 0) return out;
    if (pages.length === 1) {
      out.set(pages[0]!.index, await this.extractPage(filePath, pages[0]!));
      return out;
    }

    const tool = resolveNativeTool();
    if (tool) {
      try {
        const rawMap = await nativeExtractMultipleEntries(tool, filePath, pages);
        for (const [idx, buf] of rawMap.entries()) {
          out.set(idx, { buffer: buf, isEncodedImage: true });
        }
        return out;
      } catch (err) {
        if (getBackendPreference() === 'native') throw err;
        console.warn(
          `[cbr] Native ${tool.kind} batch extract failed for ${filePath}; falling back to WASM worker:`,
          (err as Error).message
        );
      }
    }

    const recycleAfter = (await isLargeCbrFile(filePath)) || pages.length >= 6;
    const res = await workerClient.run<Extract<CbrWorkerResponse, { ok: true; op: 'extractBatch' }>>(
      (id) => ({ id, op: 'extractBatch', filePath, pages }),
      { timeoutMs: PROBE_TIMEOUT_MS, recycleAfter }
    );
    for (const item of res.items) {
      out.set(item.index, { buffer: Buffer.from(item.buffer), isEncodedImage: true });
    }
    return out;
  }

  public async probePageDimensions(filePath: string, pages: IssuePageMeta[]): Promise<IssuePageMeta[]> {
    if (pages.length === 0 || pages.every((p) => p.width && p.height)) {
      return pages;
    }

    const tool = resolveNativeTool();
    if (tool) {
      try {
        return await nativeProbePageDimensions(tool, filePath, pages);
      } catch (err) {
        if (getBackendPreference() === 'native') throw err;
        console.warn(`[cbr] Native ${tool.kind} probe failed for ${filePath}; falling back to WASM worker:`, (err as Error).message);
      }
    }

    // Recycle the WASM worker immediately after full-archive probing to reclaim peak heap
    const res = await workerClient.run<Extract<CbrWorkerResponse, { ok: true; op: 'probeDimensions' }>>(
      (id) => ({ id, op: 'probeDimensions', filePath, pages }),
      { timeoutMs: PROBE_TIMEOUT_MS, recycleAfter: true }
    );
    return res.pages;
  }
}
