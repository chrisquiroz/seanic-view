import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { parentPort, workerData } from 'node:worker_threads';
import { createExtractorFromFile } from 'node-unrar-js';
import type { IssuePageMeta } from '@seanic-view/shared';
import { probeDiskImageDimensions, type ImageDimensions } from '../../services/imageDimensions.js';
import {
  isComicInfoEntry,
  isImageArchiveEntry,
  normalizeArchiveEntryName,
  pickPreferredComicInfo,
  sortArchiveEntryNames,
  type ContainerInspectResult,
} from './types.js';

export type CbrWorkerRequest =
  | { id: number; op: 'inspect'; filePath: string }
  | { id: number; op: 'extractEntry'; filePath: string; entryName: string }
  | { id: number; op: 'extractBatch'; filePath: string; pages: IssuePageMeta[] }
  | { id: number; op: 'probeDimensions'; filePath: string; pages: IssuePageMeta[] };

export type CbrWorkerResponse =
  | { id: number; ok: true; op: 'inspect'; result: ContainerInspectResult }
  | { id: number; ok: true; op: 'extractEntry'; buffer: ArrayBuffer }
  | { id: number; ok: true; op: 'extractBatch'; items: Array<{ index: number; buffer: ArrayBuffer }> }
  | { id: number; ok: true; op: 'probeDimensions'; pages: IssuePageMeta[] }
  | { id: number; ok: false; message: string; reason?: string };

const require = createRequire(import.meta.url);
const MAX_SINGLE_ENTRY_BYTES = 100 * 1024 * 1024; // 100 MB cap per extracted page entry
const tmpDir: string = (workerData as { tmpCacheDir?: string } | undefined)?.tmpCacheDir
  ? (workerData as { tmpCacheDir: string }).tmpCacheDir
  : path.resolve(process.cwd(), 'data', 'cache', 'tmp');

let cachedWasmBinary: ArrayBuffer | null = null;

function toOwnedArrayBuffer(buf: Buffer): ArrayBuffer {
  const ab = new ArrayBuffer(buf.byteLength);
  new Uint8Array(ab).set(buf);
  return ab;
}

function getUnrarWasmBinary(): ArrayBuffer {
  if (cachedWasmBinary) return cachedWasmBinary;
  const pkgPath = require.resolve('node-unrar-js/package.json');
  const pkgDir = path.dirname(pkgPath);
  const candidates = [
    path.join(pkgDir, 'esm', 'js', 'unrar.wasm'),
    path.join(pkgDir, 'dist', 'js', 'unrar.wasm'),
  ];
  for (const candidate of candidates) {
    if (fs.existsSync(candidate)) {
      const buf = fs.readFileSync(candidate);
      cachedWasmBinary = toOwnedArrayBuffer(buf);
      return cachedWasmBinary;
    }
  }
  throw new Error('Could not locate node-unrar-js unrar.wasm binary');
}

/**
 * `node-unrar-js`'s Extractor.getFileList()/extract() generators call `this.closeArc()`
 * ONLY after their while-loop exits normally (not inside a `try/finally`). Explicitly
 * closing any lingering `_archive` and open file descriptors prevents leaking C++
 * `RarArchive` objects and Windows FDs on errors or interrupted iteration.
 */
function safeCloseExtractor(extractor: unknown): void {
  const ext = extractor as {
    _archive?: { delete?: () => void } | null;
    closeArc?: () => void;
    fileMap?: Record<string, unknown>;
    closeFile?: (fd: number) => void;
  };
  try {
    if (ext._archive) {
      if (typeof ext.closeArc === 'function') {
        ext.closeArc();
      } else {
        ext._archive.delete?.();
        ext._archive = null;
      }
    }
  } catch {
    // Best-effort cleanup
  }
  if (ext.fileMap && typeof ext.closeFile === 'function') {
    for (const fdStr of Object.keys(ext.fileMap)) {
      try {
        ext.closeFile(Number(fdStr));
      } catch {
        // Best-effort cleanup
      }
    }
  }
}

async function listHeaderNames(filePath: string): Promise<Array<{
  rawName: string;
  normName: string;
  isDirectory: boolean;
  isEncrypted: boolean;
  size: number;
}>> {
  const extractor = await createExtractorFromFile({
    wasmBinary: getUnrarWasmBinary(),
    filepath: filePath,
  });

  const out: Array<{
    rawName: string;
    normName: string;
    isDirectory: boolean;
    isEncrypted: boolean;
    size: number;
  }> = [];

  let iterator: Generator<any> | null = null;
  try {
    const { fileHeaders } = extractor.getFileList();
    iterator = fileHeaders;
    // Fully exhaust generator without early `break`
    for (const header of fileHeaders) {
      out.push({
        rawName: header.name,
        normName: normalizeArchiveEntryName(header.name),
        isDirectory: Boolean(header.flags.directory),
        isEncrypted: Boolean(header.flags.encrypted),
        size: Number(header.unpSize) || 0,
      });
    }
  } finally {
    try {
      iterator?.return?.(undefined);
    } catch {
      // Ignore
    }
    safeCloseExtractor(extractor);
  }

  return out;
}

async function extractExactEntryToBuffer(filePath: string, exactName: string): Promise<Buffer | null> {
  const workDir = path.join(tmpDir, `cbr-w-${crypto.randomUUID()}`);
  await fsp.mkdir(workDir, { recursive: true });
  const outFileName = 'entry.bin';
  const outFilePath = path.join(workDir, outFileName);

  try {
    const extractor = await createExtractorFromFile({
      wasmBinary: getUnrarWasmBinary(),
      filepath: filePath,
      targetPath: workDir,
      filenameTransform: () => outFileName,
    });

    let extracted = false;
    let iterator: Generator<any> | null = null;
    try {
      // Pass an array (NOT a predicate) and do NOT break early so node-unrar-js
      // hits `if (count === files.length) break; this.closeArc();` naturally.
      const { files } = extractor.extract({ files: [exactName] });
      iterator = files;
      for (const file of files) {
        if (!file.fileHeader.flags.directory && file.fileHeader.name === exactName) {
          extracted = true;
        }
      }
    } finally {
      try {
        iterator?.return?.(undefined);
      } catch {
        // Ignore
      }
      safeCloseExtractor(extractor);
    }

    if (!extracted) return null;
    const stat = await fsp.stat(outFilePath);
    if (stat.size > MAX_SINGLE_ENTRY_BYTES) {
      throw new Error(
        `Extracted CBR entry "${exactName}" exceeds size limit (${Math.round(stat.size / (1024 * 1024))} MB > 100 MB)`
      );
    }
    return await fsp.readFile(outFilePath);
  } finally {
    await fsp.rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function handleExtractEntry(filePath: string, entryName: string): Promise<ArrayBuffer> {
  const direct = await extractExactEntryToBuffer(filePath, entryName);
  if (direct) {
    return toOwnedArrayBuffer(direct);
  }

  // Fallback for separator differences (e.g. stored `sub/01.jpg` vs RAR header `sub\01.jpg`)
  const targetNorm = normalizeArchiveEntryName(entryName);
  const headers = await listHeaderNames(filePath);
  const match =
    headers.find((h) => !h.isDirectory && h.normName === targetNorm) ??
    headers.find((h) => !h.isDirectory && h.normName.toLowerCase() === targetNorm.toLowerCase());

  if (match && match.rawName !== entryName) {
    const resolved = await extractExactEntryToBuffer(filePath, match.rawName);
    if (resolved) {
      return toOwnedArrayBuffer(resolved);
    }
  }

  throw new Error(`Page entry not found in CBR: ${entryName}`);
}

async function handleInspect(filePath: string): Promise<ContainerInspectResult> {
  const headers = await listHeaderNames(filePath);
  const imageNorms: string[] = [];
  const comicInfoNorms: string[] = [];
  const rawByNorm = new Map<string, string>();

  for (const h of headers) {
    if (h.isDirectory || h.isEncrypted || h.size === 0) continue;
    rawByNorm.set(h.normName, h.rawName);
    if (isComicInfoEntry(h.normName)) {
      comicInfoNorms.push(h.normName);
    } else if (isImageArchiveEntry(h.normName)) {
      imageNorms.push(h.normName);
    }
  }

  const sortedImages = sortArchiveEntryNames(imageNorms);
  const pages: IssuePageMeta[] = sortedImages.map((name, index) => ({ index, name }));

  let comicInfoXml: string | null = null;
  const preferredXml = pickPreferredComicInfo(comicInfoNorms);
  if (preferredXml) {
    const rawName = rawByNorm.get(preferredXml) ?? preferredXml;
    const xmlBuf = await extractExactEntryToBuffer(filePath, rawName);
    if (xmlBuf) {
      comicInfoXml = xmlBuf.toString('utf8');
    }
  }

  return {
    format: 'cbr',
    pages,
    comicInfoXml,
  };
}

async function handleProbeDimensions(
  filePath: string,
  pages: IssuePageMeta[]
): Promise<IssuePageMeta[]> {
  if (pages.length === 0 || pages.every((p) => p.width && p.height)) {
    return pages;
  }

  const neededByNorm = new Map<string, number>();
  for (const page of pages) {
    if (!page.width || !page.height) {
      neededByNorm.set(normalizeArchiveEntryName(page.name), page.index);
    }
  }
  if (neededByNorm.size === 0) return pages;

  const headers = await listHeaderNames(filePath);
  const targetRawNames: string[] = [];
  const pageIndexByRaw = new Map<string, number>();
  for (const h of headers) {
    if (h.isDirectory || h.isEncrypted) continue;
    const idx = neededByNorm.get(h.normName);
    if (idx !== undefined && !pageIndexByRaw.has(h.rawName)) {
      targetRawNames.push(h.rawName);
      pageIndexByRaw.set(h.rawName, idx);
    }
  }
  if (targetRawNames.length === 0) return pages;

  const workDir = path.join(tmpDir, `cbr-wp-${crypto.randomUUID()}`);
  await fsp.mkdir(workDir, { recursive: true });

  const dimsByIndex = new Map<number, ImageDimensions>();
  const outNameByNorm = new Map<string, string>();
  let counter = 0;

  try {
    const extractor = await createExtractorFromFile({
      wasmBinary: getUnrarWasmBinary(),
      filepath: filePath,
      targetPath: workDir,
      filenameTransform: (rawName) => {
        const norm = normalizeArchiveEntryName(rawName);
        const existing = outNameByNorm.get(norm);
        if (existing) return existing;
        counter += 1;
        const flat = `p-${counter}.bin`;
        outNameByNorm.set(norm, flat);
        return flat;
      },
    });

    let iterator: Generator<any> | null = null;
    try {
      const { files } = extractor.extract({ files: targetRawNames });
      iterator = files;
      for (const file of files) {
        const rawName = file.fileHeader.name;
        const pageIndex = pageIndexByRaw.get(rawName);
        const flatName = outNameByNorm.get(normalizeArchiveEntryName(rawName));
        if (pageIndex === undefined || !flatName) continue;

        const extractedPath = path.join(workDir, flatName);
        try {
          const dims = await probeDiskImageDimensions(extractedPath);
          if (dims) dimsByIndex.set(pageIndex, dims);
        } finally {
          await fsp.unlink(extractedPath).catch(() => undefined);
        }
      }
    } finally {
      try {
        iterator?.return?.(undefined);
      } catch {
        // Ignore
      }
      safeCloseExtractor(extractor);
    }
  } finally {
    await fsp.rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }

  return pages.map((page) => {
    const dims = dimsByIndex.get(page.index);
    return dims ? { ...page, width: dims.width, height: dims.height } : page;
  });
}

async function handleExtractBatch(
  filePath: string,
  pages: IssuePageMeta[]
): Promise<Array<{ index: number; buffer: ArrayBuffer }>> {
  if (pages.length === 0) return [];

  const neededByNorm = new Map<string, number>();
  const neededByLower = new Map<string, number>();
  for (const page of pages) {
    const norm = normalizeArchiveEntryName(page.name);
    neededByNorm.set(norm, page.index);
    neededByLower.set(norm.toLowerCase(), page.index);
  }

  const headers = await listHeaderNames(filePath);
  const targetRawNames: string[] = [];
  const pageIndexByRaw = new Map<string, number>();
  for (const h of headers) {
    if (h.isDirectory || h.isEncrypted) continue;
    const idx = neededByNorm.get(h.normName) ?? neededByLower.get(h.normName.toLowerCase());
    if (idx !== undefined && !pageIndexByRaw.has(h.rawName)) {
      targetRawNames.push(h.rawName);
      pageIndexByRaw.set(h.rawName, idx);
    }
  }
  if (targetRawNames.length === 0) return [];

  const workDir = path.join(tmpDir, `cbr-wb-${crypto.randomUUID()}`);
  await fsp.mkdir(workDir, { recursive: true });

  const items: Array<{ index: number; buffer: ArrayBuffer }> = [];
  const outNameByRaw = new Map<string, string>();
  let counter = 0;

  try {
    const extractor = await createExtractorFromFile({
      wasmBinary: getUnrarWasmBinary(),
      filepath: filePath,
      targetPath: workDir,
      filenameTransform: (rawName) => {
        const existing = outNameByRaw.get(rawName);
        if (existing) return existing;
        counter += 1;
        const flat = `b-${counter}.bin`;
        outNameByRaw.set(rawName, flat);
        return flat;
      },
    });

    let iterator: Generator<any> | null = null;
    try {
      const { files } = extractor.extract({ files: targetRawNames });
      iterator = files;
      for (const file of files) {
        const rawName = file.fileHeader.name;
        const pageIndex = pageIndexByRaw.get(rawName);
        const flatName = outNameByRaw.get(rawName);
        if (pageIndex === undefined || !flatName) continue;

        const extractedPath = path.join(workDir, flatName);
        try {
          const stat = await fsp.stat(extractedPath);
          if (stat.size <= MAX_SINGLE_ENTRY_BYTES) {
            const buf = await fsp.readFile(extractedPath);
            items.push({ index: pageIndex, buffer: toOwnedArrayBuffer(buf) });
          }
        } finally {
          await fsp.unlink(extractedPath).catch(() => undefined);
        }
      }
    } finally {
      try {
        iterator?.return?.(undefined);
      } catch {
        // Ignore
      }
      safeCloseExtractor(extractor);
    }
  } finally {
    await fsp.rm(workDir, { recursive: true, force: true }).catch(() => undefined);
  }

  return items;
}

if (parentPort) {
  const port = parentPort;
  port.on('message', (msg: CbrWorkerRequest) => {
    void (async () => {
      try {
        if (msg.op === 'inspect') {
          const result = await handleInspect(msg.filePath);
          const response: CbrWorkerResponse = { id: msg.id, ok: true, op: 'inspect', result };
          port.postMessage(response);
        } else if (msg.op === 'extractEntry') {
          const buffer = await handleExtractEntry(msg.filePath, msg.entryName);
          const response: CbrWorkerResponse = { id: msg.id, ok: true, op: 'extractEntry', buffer };
          port.postMessage(response, [buffer]);
        } else if (msg.op === 'extractBatch') {
          const items = await handleExtractBatch(msg.filePath, msg.pages);
          const response: CbrWorkerResponse = { id: msg.id, ok: true, op: 'extractBatch', items };
          port.postMessage(
            response,
            items.map((it) => it.buffer)
          );
        } else if (msg.op === 'probeDimensions') {
          const pages = await handleProbeDimensions(msg.filePath, msg.pages);
          const response: CbrWorkerResponse = { id: msg.id, ok: true, op: 'probeDimensions', pages };
          port.postMessage(response);
        }
      } catch (err) {
        const errorObj = err as { message?: string; reason?: string };
        const response: CbrWorkerResponse = {
          id: msg.id,
          ok: false,
          message: errorObj?.message || 'CBR worker operation failed',
          reason: typeof errorObj?.reason === 'string' ? errorObj.reason : undefined,
        };
        port.postMessage(response);
      }
    })();
  });
}
