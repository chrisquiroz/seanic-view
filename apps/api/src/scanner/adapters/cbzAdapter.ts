import yauzl, { type Entry, type ZipFile } from 'yauzl';
import type { IssuePageMeta } from '@seanic-view/shared';
import {
  readImageDimensionsFast,
  readImageDimensionsWithFallback,
  type ImageDimensions,
} from '../../services/imageDimensions.js';
import {
  isComicInfoEntry,
  isImageArchiveEntry,
  normalizeArchiveEntryName,
  pickPreferredComicInfo,
  sortArchiveEntryNames,
  type ComicContainerAdapter,
  type ContainerInspectResult,
  type ExtractedPage,
} from './types.js';

const HEADER_PROBE_LIMIT_BYTES = 128 * 1024;
const MAX_PAGE_ENTRY_BYTES = 100 * 1024 * 1024; // 100 MB cap per decompressed image entry
const MAX_XML_ENTRY_BYTES = 10 * 1024 * 1024; // 10 MB cap for ComicInfo.xml

/**
 * Tracks the currently active error callback for an open ZipFile so a persistent
 * `zipfile.on('error')` listener ALWAYS absorbs EventEmitter errors instead of
 * letting a malformed ZIP crash the Node.js process with an unhandled error event.
 */
const activeZipErrorHandlers = new WeakMap<ZipFile, (err: Error) => void>();

function openZip(filePath: string): Promise<ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.open(filePath, { lazyEntries: true, autoClose: false, decodeStrings: true }, (err, zipfile) => {
      if (err || !zipfile) {
        reject(err ?? new Error('Failed to open ZIP archive'));
        return;
      }

      // Permanent error listener prevents unhandled EventEmitter exceptions on corrupt ZIPs
      zipfile.on('error', (zipErr: Error) => {
        const handler = activeZipErrorHandlers.get(zipfile);
        if (handler) {
          handler(zipErr);
        }
      });

      resolve(zipfile);
    });
  });
}

function safeCloseZip(zipfile: ZipFile): void {
  activeZipErrorHandlers.delete(zipfile);
  try {
    zipfile.close();
  } catch {
    // Ignore close errors on malformed archives
  }
}

function readZipEntryBuffer(zipfile: ZipFile, entry: Entry, maxBytes: number): Promise<Buffer> {
  if (entry.uncompressedSize > maxBytes) {
    return Promise.reject(
      new Error(
        `ZIP entry "${entry.fileName}" exceeds size limit (${Math.round(entry.uncompressedSize / (1024 * 1024))} MB > ${Math.round(maxBytes / (1024 * 1024))} MB)`
      )
    );
  }

  return new Promise((resolve, reject) => {
    let settled = false;
    let activeStream: NodeJS.ReadableStream & { destroy?: () => void } | null = null;

    const cleanup = () => {
      if (activeZipErrorHandlers.get(zipfile) === onFail) {
        activeZipErrorHandlers.delete(zipfile);
      }
    };

    const onFail = (err: unknown) => {
      if (settled) return;
      settled = true;
      cleanup();
      try {
        activeStream?.destroy?.();
      } catch {
        // Ignore stream destroy errors
      }
      reject(err instanceof Error ? err : new Error(String(err)));
    };

    activeZipErrorHandlers.set(zipfile, onFail);

    try {
      zipfile.openReadStream(entry, (err, stream) => {
        if (settled) {
          try {
            stream?.destroy();
          } catch {
            // Ignore
          }
          return;
        }
        if (err || !stream) {
          onFail(err ?? new Error(`Failed to open ZIP entry: ${entry.fileName}`));
          return;
        }

        activeStream = stream;
        const chunks: Buffer[] = [];
        let totalBytes = 0;

        stream.on('data', (chunk: Buffer | string) => {
          if (settled) return;
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          totalBytes += buf.length;
          if (totalBytes > maxBytes) {
            onFail(
              new Error(
                `ZIP entry "${entry.fileName}" decompressed beyond size limit (${Math.round(maxBytes / (1024 * 1024))} MB)`
              )
            );
            return;
          }
          chunks.push(buf);
        });

        stream.on('error', onFail);

        stream.on('end', () => {
          if (settled) return;
          settled = true;
          cleanup();
          resolve(chunks.length === 1 ? chunks[0]! : Buffer.concat(chunks, totalBytes));
        });
      });
    } catch (syncErr) {
      onFail(syncErr);
    }
  });
}

function collectZipEntries(zipfile: ZipFile): Promise<Entry[]> {
  return new Promise((resolve, reject) => {
    const entries: Entry[] = [];
    let settled = false;

    const cleanup = () => {
      zipfile.off('entry', onEntry);
      zipfile.off('end', onEnd);
      if (activeZipErrorHandlers.get(zipfile) === onError) {
        activeZipErrorHandlers.delete(zipfile);
      }
    };

    const onEntry = (entry: Entry) => {
      if (settled) return;
      entries.push(entry);
      try {
        zipfile.readEntry();
      } catch (err) {
        onError(err instanceof Error ? err : new Error(String(err)));
      }
    };

    const onEnd = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(entries);
    };

    const onError = (err: Error) => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(err);
    };

    activeZipErrorHandlers.set(zipfile, onError);
    zipfile.on('entry', onEntry);
    zipfile.on('end', onEnd);
    try {
      zipfile.readEntry();
    } catch (err) {
      onError(err instanceof Error ? err : new Error(String(err)));
    }
  });
}

function probeZipEntryDimensions(zipfile: ZipFile, entry: Entry): Promise<ImageDimensions | null> {
  if (entry.uncompressedSize > MAX_PAGE_ENTRY_BYTES) {
    return Promise.resolve(null);
  }

  return new Promise((resolve) => {
    let settled = false;
    let activeStream: (NodeJS.ReadableStream & { destroy?: () => void }) | null = null;

    const cleanup = () => {
      if (activeZipErrorHandlers.get(zipfile) === onZipError) {
        activeZipErrorHandlers.delete(zipfile);
      }
    };

    const finish = (dims: ImageDimensions | null) => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve(dims);
    };

    const onZipError = () => {
      try {
        activeStream?.destroy?.();
      } catch {
        // Ignore
      }
      finish(null);
    };

    activeZipErrorHandlers.set(zipfile, onZipError);

    try {
      zipfile.openReadStream(entry, (err, stream) => {
        if (settled) {
          try {
            stream?.destroy();
          } catch {
            // Ignore
          }
          return;
        }
        if (err || !stream) {
          finish(null);
          return;
        }

        activeStream = stream;
        const chunks: Buffer[] = [];
        let total = 0;

        stream.on('data', (chunk: Buffer | string) => {
          if (settled) return;
          const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
          total += buf.length;
          if (total > MAX_PAGE_ENTRY_BYTES) {
            finish(null);
            try {
              stream.destroy();
            } catch {
              // Ignore
            }
            return;
          }
          chunks.push(buf);

          if (total <= HEADER_PROBE_LIMIT_BYTES) {
            const combined = chunks.length === 1 ? chunks[0]! : Buffer.concat(chunks, total);
            const fast = readImageDimensionsFast(combined);
            if (fast) {
              finish(fast);
              try {
                stream.destroy();
              } catch {
                // Ignore
              }
            }
          }
        });

        stream.on('error', () => {
          finish(null);
        });

        stream.on('end', () => {
          if (settled) return;
          const full = chunks.length === 1 ? chunks[0]! : Buffer.concat(chunks, total);
          void readImageDimensionsWithFallback(full).then(finish, () => finish(null));
        });
      });
    } catch {
      finish(null);
    }
  });
}

export class CbzAdapter implements ComicContainerAdapter {
  public readonly format = 'cbz' as const;

  public async inspect(filePath: string): Promise<ContainerInspectResult> {
    const zipfile = await openZip(filePath);
    try {
      const entries = await collectZipEntries(zipfile);
      const entryByName = new Map<string, Entry>();
      const imageNames: string[] = [];
      const comicInfoNames: string[] = [];

      for (const entry of entries) {
        if (entry.uncompressedSize === 0 && entry.fileName.endsWith('/')) continue;
        entryByName.set(entry.fileName, entry);
        if (isComicInfoEntry(entry.fileName) && entry.uncompressedSize > 0) {
          comicInfoNames.push(entry.fileName);
        } else if (isImageArchiveEntry(entry.fileName) && entry.uncompressedSize > 0) {
          imageNames.push(entry.fileName);
        }
      }

      const sortedImages = sortArchiveEntryNames(imageNames);
      const pages: IssuePageMeta[] = sortedImages.map((name, index) => ({ index, name }));

      let comicInfoXml: string | null = null;
      const preferredXml = pickPreferredComicInfo(comicInfoNames);
      if (preferredXml) {
        const xmlEntry = entryByName.get(preferredXml);
        if (xmlEntry) {
          try {
            const buf = await readZipEntryBuffer(zipfile, xmlEntry, MAX_XML_ENTRY_BYTES);
            comicInfoXml = buf.toString('utf8');
          } catch {
            // Malformed/oversized ComicInfo.xml shouldn't block indexing the comic pages
            comicInfoXml = null;
          }
        }
      }

      return {
        format: 'cbz',
        pages,
        comicInfoXml,
      };
    } finally {
      safeCloseZip(zipfile);
    }
  }

  public async extractPage(filePath: string, page: IssuePageMeta): Promise<ExtractedPage> {
    const zipfile = await openZip(filePath);
    try {
      const entries = await collectZipEntries(zipfile);
      const targetNorm = normalizeArchiveEntryName(page.name);
      const match =
        entries.find((e) => e.fileName === page.name) ??
        entries.find((e) => normalizeArchiveEntryName(e.fileName) === targetNorm);

      if (!match) {
        throw new Error(`Page entry not found in CBZ: ${page.name}`);
      }

      const buffer = await readZipEntryBuffer(zipfile, match, MAX_PAGE_ENTRY_BYTES);
      return { buffer, isEncodedImage: true };
    } finally {
      safeCloseZip(zipfile);
    }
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

    const zipfile = await openZip(filePath);
    try {
      const entries = await collectZipEntries(zipfile);
      const exactMap = new Map<string, Entry>();
      const normMap = new Map<string, Entry>();
      for (const entry of entries) {
        exactMap.set(entry.fileName, entry);
        normMap.set(normalizeArchiveEntryName(entry.fileName), entry);
      }

      for (const page of pages) {
        const entry = exactMap.get(page.name) ?? normMap.get(normalizeArchiveEntryName(page.name));
        if (!entry) continue;
        try {
          const buffer = await readZipEntryBuffer(zipfile, entry, MAX_PAGE_ENTRY_BYTES);
          out.set(page.index, { buffer, isEncodedImage: true });
        } catch {
          // Leave unreadable page absent so caller can record a per-page warning
        }
      }
      return out;
    } finally {
      safeCloseZip(zipfile);
    }
  }

  public async probePageDimensions(filePath: string, pages: IssuePageMeta[]): Promise<IssuePageMeta[]> {
    if (pages.length === 0 || pages.every((p) => p.width && p.height)) {
      return pages;
    }

    const zipfile = await openZip(filePath);
    try {
      const entries = await collectZipEntries(zipfile);
      const exactMap = new Map<string, Entry>();
      const normMap = new Map<string, Entry>();
      for (const entry of entries) {
        exactMap.set(entry.fileName, entry);
        normMap.set(normalizeArchiveEntryName(entry.fileName), entry);
      }

      const updated: IssuePageMeta[] = [];
      for (const page of pages) {
        if (page.width && page.height) {
          updated.push(page);
          continue;
        }
        const entry = exactMap.get(page.name) ?? normMap.get(normalizeArchiveEntryName(page.name));
        if (!entry) {
          updated.push(page);
          continue;
        }
        const dims = await probeZipEntryDimensions(zipfile, entry);
        if (dims) {
          updated.push({ ...page, width: dims.width, height: dims.height });
        } else {
          updated.push(page);
        }
      }
      return updated;
    } finally {
      safeCloseZip(zipfile);
    }
  }
}
