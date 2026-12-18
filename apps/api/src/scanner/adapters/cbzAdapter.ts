import yauzl, { type Entry, type ZipFile } from 'yauzl';
import type { IssuePageMeta } from '@seanic-view/shared';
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

function openZip(filePath: string): Promise<ZipFile> {
  return new Promise((resolve, reject) => {
    yauzl.open(filePath, { lazyEntries: true, autoClose: false, decodeStrings: true }, (err, zipfile) => {
      if (err || !zipfile) {
        reject(err ?? new Error('Failed to open ZIP archive'));
        return;
      }
      resolve(zipfile);
    });
  });
}

function readZipEntryBuffer(zipfile: ZipFile, entry: Entry): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    zipfile.openReadStream(entry, (err, stream) => {
      if (err || !stream) {
        reject(err ?? new Error(`Failed to open ZIP entry: ${entry.fileName}`));
        return;
      }
      const chunks: Buffer[] = [];
      stream.on('data', (chunk: Buffer | string) => {
        chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk));
      });
      stream.on('error', reject);
      stream.on('end', () => resolve(Buffer.concat(chunks)));
    });
  });
}

function collectZipEntries(zipfile: ZipFile): Promise<Entry[]> {
  return new Promise((resolve, reject) => {
    const entries: Entry[] = [];
    const onEntry = (entry: Entry) => {
      entries.push(entry);
      zipfile.readEntry();
    };
    const onEnd = () => {
      cleanup();
      resolve(entries);
    };
    const onError = (err: Error) => {
      cleanup();
      reject(err);
    };
    const cleanup = () => {
      zipfile.off('entry', onEntry);
      zipfile.off('end', onEnd);
      zipfile.off('error', onError);
    };
    zipfile.on('entry', onEntry);
    zipfile.on('end', onEnd);
    zipfile.on('error', onError);
    zipfile.readEntry();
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
          const buf = await readZipEntryBuffer(zipfile, xmlEntry);
          comicInfoXml = buf.toString('utf8');
        }
      }

      return {
        format: 'cbz',
        pages,
        comicInfoXml,
      };
    } finally {
      zipfile.close();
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

      const buffer = await readZipEntryBuffer(zipfile, match);
      return { buffer, isEncodedImage: true };
    } finally {
      zipfile.close();
    }
  }
}
