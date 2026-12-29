import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { parentPort } from 'node:worker_threads';
import * as mupdf from 'mupdf';
import type { IssuePageMeta } from '@seanic-view/shared';
import type { ContainerInspectResult } from './types.js';

const DEFAULT_TARGET_WIDTH = 1600;
const MIN_RENDER_SCALE = 0.5;
const MAX_RENDER_SCALE = 4.0;
const MAX_RENDER_DIMENSION_PX = 8192;
const PDF_STREAM_CHUNK_BYTES = 2 * 1024 * 1024; // 2 MB stream chunks keep V8 heap flat
const MAX_PDF_FILE_BYTES = 1536 * 1024 * 1024; // 1.5 GB guard for 32-bit WASM address space

export interface SerializedExtractedPage {
  buffer: ArrayBuffer;
  isEncodedImage: boolean;
  rawWidth?: number;
  rawHeight?: number;
  rawChannels?: 3 | 4;
}

export type PdfWorkerRequest =
  | { id: number; op: 'inspect'; filePath: string }
  | { id: number; op: 'inspectWithCover'; filePath: string; coverWidth: number }
  | { id: number; op: 'extractPage'; filePath: string; pageIndex: number; targetWidth: number }
  | { id: number; op: 'extractBatch'; filePath: string; pageIndices: number[]; targetWidth: number };

export type PdfWorkerResponse =
  | { id: number; ok: true; op: 'inspect'; result: ContainerInspectResult }
  | {
      id: number;
      ok: true;
      op: 'inspectWithCover';
      result: ContainerInspectResult;
      cover: SerializedExtractedPage | null;
      coverError?: string;
    }
  | { id: number; ok: true; op: 'extractPage'; page: SerializedExtractedPage }
  | {
      id: number;
      ok: true;
      op: 'extractBatch';
      items: Array<{ index: number; page: SerializedExtractedPage }>;
    }
  | { id: number; ok: false; message: string; reason?: string };

function toOwnedArrayBuffer(data: Uint8Array | Uint8ClampedArray): ArrayBuffer {
  const ab = new ArrayBuffer(data.byteLength);
  new Uint8Array(ab).set(data);
  return ab;
}

function computeRenderScale(boundsWidth: number, boundsHeight: number, targetWidth: number): number {
  if (!Number.isFinite(boundsWidth) || boundsWidth <= 0) {
    return 1.0;
  }
  let scale = targetWidth / boundsWidth;
  scale = Math.max(MIN_RENDER_SCALE, Math.min(MAX_RENDER_SCALE, scale));

  // Protect WASM heap against unusually large poster/banner PDF pages
  if (boundsWidth * scale > MAX_RENDER_DIMENSION_PX) {
    scale = MAX_RENDER_DIMENSION_PX / boundsWidth;
  }
  if (Number.isFinite(boundsHeight) && boundsHeight > 0 && boundsHeight * scale > MAX_RENDER_DIMENSION_PX) {
    scale = Math.min(scale, MAX_RENDER_DIMENSION_PX / boundsHeight);
  }

  return Math.max(0.1, scale);
}

/**
 * Streams a PDF file from disk in 2 MB chunks directly into a MuPDF `fz_buffer`
 * so large >150 MB omnibus/magazine PDFs are never buffered wholly into V8 heap.
 */
async function openPdfDocumentStreamed(filePath: string): Promise<mupdf.Document> {
  const stat = await fsp.stat(filePath);
  if (stat.size <= 0) {
    throw new Error('PDF file is empty');
  }
  if (stat.size > MAX_PDF_FILE_BYTES) {
    throw new Error(
      `PDF file exceeds maximum supported size (${Math.round(stat.size / (1024 * 1024))} MB > ${Math.round(MAX_PDF_FILE_BYTES / (1024 * 1024))} MB)`
    );
  }

  const pdfBuf = new mupdf.Buffer();
  try {
    await new Promise<void>((resolve, reject) => {
      const stream = fs.createReadStream(filePath, { highWaterMark: PDF_STREAM_CHUNK_BYTES });
      let settled = false;

      const fail = (err: unknown) => {
        if (settled) return;
        settled = true;
        try {
          stream.destroy();
        } catch {
          // Ignore
        }
        reject(err instanceof Error ? err : new Error(String(err)));
      };

      stream.on('data', (chunk: Buffer | string) => {
        if (settled) return;
        let chunkBuf: mupdf.Buffer | null = null;
        try {
          const bytes = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          chunkBuf = new mupdf.Buffer(bytes);
          pdfBuf.writeBuffer(chunkBuf);
        } catch (err) {
          fail(err);
        } finally {
          try {
            chunkBuf?.destroy();
          } catch {
            // Ignore
          }
        }
      });

      stream.on('error', fail);

      stream.on('end', () => {
        if (!settled) {
          settled = true;
          resolve();
        }
      });
    });

    return mupdf.Document.openDocument(pdfBuf, 'application/pdf');
  } finally {
    try {
      pdfBuf.destroy();
    } catch {
      // Ignore
    }
  }
}

function renderLoadedPage(page: mupdf.Page, targetWidth: number): SerializedExtractedPage {
  const [x0, y0, x1, y1] = page.getBounds();
  const boundsWidth = x1 - x0;
  const boundsHeight = y1 - y0;
  const scale = computeRenderScale(boundsWidth, boundsHeight, targetWidth);
  const matrix = mupdf.Matrix.scale(scale, scale);
  const pixmap = page.toPixmap(matrix, mupdf.ColorSpace.DeviceRGB, false, true);
  try {
    const width = pixmap.getWidth();
    const height = pixmap.getHeight();
    const channels = pixmap.getNumberOfComponents();
    const stride = pixmap.getStride();

    if ((channels === 3 || channels === 4) && stride === width * channels) {
      const pixels = pixmap.getPixels();
      return {
        buffer: toOwnedArrayBuffer(pixels),
        isEncodedImage: false,
        rawWidth: width,
        rawHeight: height,
        rawChannels: channels,
      };
    }

    const png = pixmap.asPNG();
    return {
      buffer: toOwnedArrayBuffer(png),
      isEncodedImage: true,
    };
  } finally {
    pixmap.destroy();
  }
}

async function handleInspect(filePath: string): Promise<ContainerInspectResult> {
  const doc = await openPdfDocumentStreamed(filePath);
  try {
    if (doc.needsPassword()) {
      throw new Error('PDF is password-protected');
    }

    const pageCount = doc.countPages();
    const pages: IssuePageMeta[] = [];

    for (let i = 0; i < pageCount; i += 1) {
      const page = doc.loadPage(i);
      try {
        const [x0, y0, x1, y1] = page.getBounds();
        const width = Math.round(Math.max(0, x1 - x0));
        const height = Math.round(Math.max(0, y1 - y0));
        const meta: IssuePageMeta = {
          index: i,
          name: `page-${String(i + 1).padStart(4, '0')}.pdf`,
        };
        if (width > 0) meta.width = width;
        if (height > 0) meta.height = height;
        pages.push(meta);
      } finally {
        page.destroy();
      }
    }

    return {
      format: 'pdf',
      pages,
      comicInfoXml: null,
    };
  } finally {
    doc.destroy();
  }
}

async function handleInspectWithCover(
  filePath: string,
  coverWidth: number
): Promise<{
  result: ContainerInspectResult;
  cover: SerializedExtractedPage | null;
  coverError?: string;
}> {
  const doc = await openPdfDocumentStreamed(filePath);
  try {
    if (doc.needsPassword()) {
      throw new Error('PDF is password-protected');
    }

    const pageCount = doc.countPages();
    const pages: IssuePageMeta[] = [];
    let cover: SerializedExtractedPage | null = null;
    let coverError: string | undefined;

    for (let i = 0; i < pageCount; i += 1) {
      const page = doc.loadPage(i);
      try {
        const [x0, y0, x1, y1] = page.getBounds();
        const width = Math.round(Math.max(0, x1 - x0));
        const height = Math.round(Math.max(0, y1 - y0));
        const meta: IssuePageMeta = {
          index: i,
          name: `page-${String(i + 1).padStart(4, '0')}.pdf`,
        };
        if (width > 0) meta.width = width;
        if (height > 0) meta.height = height;
        pages.push(meta);

        if (i === 0) {
          try {
            cover = renderLoadedPage(page, coverWidth > 0 ? coverWidth : 420);
          } catch (err) {
            coverError = err instanceof Error ? err.message : String(err);
          }
        }
      } finally {
        page.destroy();
      }
    }

    return {
      result: {
        format: 'pdf',
        pages,
        comicInfoXml: null,
      },
      cover,
      coverError,
    };
  } finally {
    doc.destroy();
  }
}

async function handleExtractPage(
  filePath: string,
  pageIndex: number,
  targetWidth: number
): Promise<SerializedExtractedPage> {
  const effectiveWidth = targetWidth > 0 ? targetWidth : DEFAULT_TARGET_WIDTH;
  const doc = await openPdfDocumentStreamed(filePath);
  try {
    if (doc.needsPassword()) {
      throw new Error('PDF is password-protected');
    }
    const pageCount = doc.countPages();
    if (pageIndex < 0 || pageIndex >= pageCount) {
      throw new Error(`PDF page index ${pageIndex} out of range (0..${Math.max(0, pageCount - 1)})`);
    }

    const page = doc.loadPage(pageIndex);
    try {
      return renderLoadedPage(page, effectiveWidth);
    } finally {
      page.destroy();
    }
  } finally {
    doc.destroy();
  }
}

async function handleExtractBatch(
  filePath: string,
  pageIndices: number[],
  targetWidth: number
): Promise<Array<{ index: number; page: SerializedExtractedPage }>> {
  if (pageIndices.length === 0) return [];
  const effectiveWidth = targetWidth > 0 ? targetWidth : DEFAULT_TARGET_WIDTH;
  const doc = await openPdfDocumentStreamed(filePath);
  try {
    if (doc.needsPassword()) {
      throw new Error('PDF is password-protected');
    }
    const pageCount = doc.countPages();
    const items: Array<{ index: number; page: SerializedExtractedPage }> = [];

    for (const pageIndex of pageIndices) {
      if (pageIndex < 0 || pageIndex >= pageCount) continue;
      const page = doc.loadPage(pageIndex);
      try {
        items.push({ index: pageIndex, page: renderLoadedPage(page, effectiveWidth) });
      } finally {
        page.destroy();
      }
    }

    return items;
  } finally {
    doc.destroy();
  }
}

if (parentPort) {
  const port = parentPort;
  port.on('message', (msg: PdfWorkerRequest) => {
    void (async () => {
      try {
        if (msg.op === 'inspect') {
          const result = await handleInspect(msg.filePath);
          const response: PdfWorkerResponse = { id: msg.id, ok: true, op: 'inspect', result };
          port.postMessage(response);
        } else if (msg.op === 'inspectWithCover') {
          const { result, cover, coverError } = await handleInspectWithCover(
            msg.filePath,
            msg.coverWidth
          );
          const response: PdfWorkerResponse = {
            id: msg.id,
            ok: true,
            op: 'inspectWithCover',
            result,
            cover,
            coverError,
          };
          if (cover) {
            port.postMessage(response, [cover.buffer]);
          } else {
            port.postMessage(response);
          }
        } else if (msg.op === 'extractPage') {
          const page = await handleExtractPage(msg.filePath, msg.pageIndex, msg.targetWidth);
          const response: PdfWorkerResponse = { id: msg.id, ok: true, op: 'extractPage', page };
          port.postMessage(response, [page.buffer]);
        } else if (msg.op === 'extractBatch') {
          const items = await handleExtractBatch(msg.filePath, msg.pageIndices, msg.targetWidth);
          const response: PdfWorkerResponse = { id: msg.id, ok: true, op: 'extractBatch', items };
          port.postMessage(
            response,
            items.map((it) => it.page.buffer)
          );
        }
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        const response: PdfWorkerResponse = {
          id: msg.id,
          ok: false,
          message: message || 'PDF worker operation failed',
        };
        port.postMessage(response);
      }
    })();
  });
}
