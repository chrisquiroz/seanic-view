import type { IssuePageMeta } from '@seanic-view/shared';
import { compareNatural } from '../../utils/paths.js';

export type DetectedFormat = 'cbz' | 'cbr' | 'pdf';

export interface ContainerInspectResult {
  format: DetectedFormat;
  pages: IssuePageMeta[];
  comicInfoXml: string | null;
}

export interface ContainerInspectWithCoverResult extends ContainerInspectResult {
  coverPage?: ExtractedPage | null;
  coverError?: string;
}

export interface ExtractPageOptions {
  targetWidth?: number;
}

export interface ExtractedPage {
  buffer: Buffer;
  /** True when buffer is already PNG/JPEG/WebP/etc. encoded image bytes; false when raw RGBA/RGB pixels */
  isEncodedImage: boolean;
  rawWidth?: number;
  rawHeight?: number;
  rawChannels?: 3 | 4;
}

export interface ComicContainerAdapter {
  readonly format: DetectedFormat;
  inspect(filePath: string): Promise<ContainerInspectResult>;
  inspectWithCover?(
    filePath: string,
    options?: ExtractPageOptions
  ): Promise<ContainerInspectWithCoverResult>;
  extractPage(filePath: string, page: IssuePageMeta, options?: ExtractPageOptions): Promise<ExtractedPage>;
  extractPagesBatch?(
    filePath: string,
    pages: IssuePageMeta[],
    options?: ExtractPageOptions
  ): Promise<Map<number, ExtractedPage>>;
  probePageDimensions?(filePath: string, pages: IssuePageMeta[]): Promise<IssuePageMeta[]>;
}

const IMAGE_EXTENSIONS = new Set([
  '.jpg',
  '.jpeg',
  '.png',
  '.webp',
  '.gif',
  '.bmp',
  '.avif',
  '.tif',
  '.tiff',
]);

const JUNK_FILENAMES = new Set(['.ds_store', 'thumbs.db', 'desktop.ini', 'ehthumbs.db', 'icon\r']);

export function normalizeArchiveEntryName(name: string): string {
  return name.replace(/\\/g, '/').replace(/^\/+/, '');
}

export function isJunkArchiveEntry(rawName: string): boolean {
  const normalized = normalizeArchiveEntryName(rawName);
  if (!normalized || normalized.endsWith('/')) return true;

  const segments = normalized.split('/');
  for (const segment of segments) {
    if (!segment) continue;
    const lower = segment.toLowerCase();
    if (lower === '__macosx') return true;
    if (lower.startsWith('._')) return true; // AppleDouble resource fork
    if (JUNK_FILENAMES.has(lower)) return true;
    if (segment.startsWith('.')) return true;
  }

  return false;
}

export function isComicInfoEntry(rawName: string): boolean {
  if (isJunkArchiveEntry(rawName)) return false;
  const normalized = normalizeArchiveEntryName(rawName);
  const base = normalized.slice(normalized.lastIndexOf('/') + 1).toLowerCase();
  return base === 'comicinfo.xml';
}

export function isImageArchiveEntry(rawName: string): boolean {
  if (isJunkArchiveEntry(rawName)) return false;
  const normalized = normalizeArchiveEntryName(rawName);
  const dot = normalized.lastIndexOf('.');
  if (dot < 0) return false;
  const ext = normalized.slice(dot).toLowerCase();
  return IMAGE_EXTENSIONS.has(ext);
}

export function sortArchiveEntryNames(names: string[]): string[] {
  return [...names].sort((a, b) => compareNatural(normalizeArchiveEntryName(a), normalizeArchiveEntryName(b)));
}

export function pickPreferredComicInfo(candidates: string[]): string | null {
  if (candidates.length === 0) return null;
  // Prefer shallowest ComicInfo.xml (e.g. root ComicInfo.xml over nested copy)
  return [...candidates].sort((a, b) => {
    const depthA = normalizeArchiveEntryName(a).split('/').length;
    const depthB = normalizeArchiveEntryName(b).split('/').length;
    if (depthA !== depthB) return depthA - depthB;
    return compareNatural(a, b);
  })[0] ?? null;
}
