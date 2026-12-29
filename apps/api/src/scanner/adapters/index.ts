import fs from 'node:fs/promises';
import path from 'node:path';
import type { IssuePageMeta } from '@seanic-view/shared';
import { CbrAdapter } from './cbrAdapter.js';
import { CbzAdapter } from './cbzAdapter.js';
import { PdfAdapter } from './pdfAdapter.js';
import type {
  ComicContainerAdapter,
  ContainerInspectResult,
  ContainerInspectWithCoverResult,
  DetectedFormat,
  ExtractedPage,
  ExtractPageOptions,
} from './types.js';

const cbzAdapter = new CbzAdapter();
const cbrAdapter = new CbrAdapter();
const pdfAdapter = new PdfAdapter();

const ADAPTERS: Record<DetectedFormat, ComicContainerAdapter> = {
  cbz: cbzAdapter,
  cbr: cbrAdapter,
  pdf: pdfAdapter,
};

const MAGIC_READ_BYTES = 16;

function startsWithBytes(buf: Buffer, bytesRead: number, signature: number[]): boolean {
  if (bytesRead < signature.length) return false;
  for (let i = 0; i < signature.length; i += 1) {
    if (buf[i] !== signature[i]) return false;
  }
  return true;
}

/**
 * Inspect magic bytes for all supported formats before falling back to extension:
 * - ZIP:      PK\x03\x04 (local header), PK\x05\x06 (empty), PK\x07\x08 (spanned)
 * - RAR4/5:   Rar!\x1a\x07 (covers both RAR4 `0x00` and RAR5 `0x01 0x00`)
 * - PDF:      %PDF-
 */
export async function detectContainerFormat(filePath: string): Promise<DetectedFormat> {
  const handle = await fs.open(filePath, 'r');
  try {
    const header = Buffer.alloc(MAGIC_READ_BYTES);
    const { bytesRead } = await handle.read(header, 0, MAGIC_READ_BYTES, 0);

    // ZIP: PK\x03\x04 | PK\x05\x06 | PK\x07\x08
    if (
      startsWithBytes(header, bytesRead, [0x50, 0x4b, 0x03, 0x04]) ||
      startsWithBytes(header, bytesRead, [0x50, 0x4b, 0x05, 0x06]) ||
      startsWithBytes(header, bytesRead, [0x50, 0x4b, 0x07, 0x08])
    ) {
      return 'cbz';
    }

    // RAR4 / RAR5: Rar!\x1a\x07
    if (startsWithBytes(header, bytesRead, [0x52, 0x61, 0x72, 0x21, 0x1a, 0x07])) {
      return 'cbr';
    }

    // PDF: %PDF-
    if (startsWithBytes(header, bytesRead, [0x25, 0x50, 0x44, 0x46, 0x2d])) {
      return 'pdf';
    }
  } finally {
    await handle.close();
  }

  // Fallback to file extension if header didn't match (e.g. PDF with leading whitespace)
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.cbz') return 'cbz';
  if (ext === '.cbr') return 'cbr';
  if (ext === '.pdf') return 'pdf';

  throw new Error(`Unsupported file format: ${path.basename(filePath)}`);
}

export async function inspectComicFile(filePath: string): Promise<ContainerInspectResult> {
  const format = await detectContainerFormat(filePath);
  return ADAPTERS[format].inspect(filePath);
}

/**
 * Inspects a comic/magazine container and, when the adapter supports single-pass
 * cover rendering (e.g. PDFs via the isolated MuPDF worker), also returns page 0
 * in the same open handle so large PDFs are never streamed/opened twice.
 */
export async function inspectComicFileWithOptionalCover(
  filePath: string,
  coverWidth?: number
): Promise<ContainerInspectWithCoverResult> {
  const format = await detectContainerFormat(filePath);
  const adapter = ADAPTERS[format];
  if (adapter.inspectWithCover && coverWidth && coverWidth > 0) {
    return adapter.inspectWithCover(filePath, { targetWidth: coverWidth });
  }
  return adapter.inspect(filePath);
}

export async function extractPageFromFile(
  filePath: string,
  page: IssuePageMeta,
  options?: ExtractPageOptions,
  knownFormat?: DetectedFormat
): Promise<ExtractedPage> {
  const format = knownFormat ?? (await detectContainerFormat(filePath));
  return ADAPTERS[format].extractPage(filePath, page, options);
}

export async function extractPagesBatchFromFile(
  filePath: string,
  pages: IssuePageMeta[],
  options?: ExtractPageOptions,
  knownFormat?: DetectedFormat
): Promise<Map<number, ExtractedPage>> {
  const format = knownFormat ?? (await detectContainerFormat(filePath));
  const adapter = ADAPTERS[format];
  if (adapter.extractPagesBatch) {
    return adapter.extractPagesBatch(filePath, pages, options);
  }
  const out = new Map<number, ExtractedPage>();
  for (const page of pages) {
    out.set(page.index, await adapter.extractPage(filePath, page, options));
  }
  return out;
}

export { getCbrDiagnostics, shutdownCbrWorker } from './cbrAdapter.js';
export { getPdfDiagnostics, shutdownPdfWorker } from './pdfAdapter.js';

export async function probePageDimensionsForFile(
  filePath: string,
  pages: IssuePageMeta[]
): Promise<IssuePageMeta[]> {
  const format = await detectContainerFormat(filePath);
  const adapter = ADAPTERS[format];
  if (adapter.probePageDimensions) {
    return adapter.probePageDimensions(filePath, pages);
  }
  return pages;
}
