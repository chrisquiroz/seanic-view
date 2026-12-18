import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { createExtractorFromFile } from 'node-unrar-js';
import type { IssuePageMeta } from '@seanic-view/shared';
import { tmpCacheDir } from '../../config.js';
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

const require = createRequire(import.meta.url);
let cachedWasmBinary: ArrayBuffer | null = null;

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
      cachedWasmBinary = buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
      return cachedWasmBinary;
    }
  }
  throw new Error('Could not locate node-unrar-js unrar.wasm binary');
}

async function extractSingleEntry(filePath: string, entryName: string): Promise<Buffer> {
  const workDir = path.join(tmpCacheDir, `cbr-${crypto.randomUUID()}`);
  await fsp.mkdir(workDir, { recursive: true });
  const targetNorm = normalizeArchiveEntryName(entryName);
  const outFileName = 'entry.bin';
  const outFilePath = path.join(workDir, outFileName);

  try {
    const extractor = await createExtractorFromFile({
      wasmBinary: getUnrarWasmBinary(),
      filepath: filePath,
      targetPath: workDir,
      filenameTransform: () => outFileName,
    });

    const { files } = extractor.extract({
      files: (header) =>
        !header.flags.directory &&
        (header.name === entryName || normalizeArchiveEntryName(header.name) === targetNorm),
    });

    let extracted = false;
    for (const file of files) {
      if (
        !file.fileHeader.flags.directory &&
        (file.fileHeader.name === entryName ||
          normalizeArchiveEntryName(file.fileHeader.name) === targetNorm)
      ) {
        extracted = true;
        break;
      }
    }

    if (!extracted) {
      throw new Error(`Page entry not found in CBR: ${entryName}`);
    }

    return await fsp.readFile(outFilePath);
  } finally {
    await fsp.rm(workDir, { recursive: true, force: true }).catch((err) => {
      console.warn(`[cbr] Failed to clean temp folder ${workDir}:`, err);
    });
  }
}

export class CbrAdapter implements ComicContainerAdapter {
  public readonly format = 'cbr' as const;

  public async inspect(filePath: string): Promise<ContainerInspectResult> {
    const extractor = await createExtractorFromFile({
      wasmBinary: getUnrarWasmBinary(),
      filepath: filePath,
    });

    const { fileHeaders } = extractor.getFileList();
    const imageNames: string[] = [];
    const comicInfoNames: string[] = [];

    for (const header of fileHeaders) {
      if (header.flags.directory || header.unpSize === 0) continue;
      if (header.flags.encrypted) continue;
      if (isComicInfoEntry(header.name)) {
        comicInfoNames.push(header.name);
      } else if (isImageArchiveEntry(header.name)) {
        imageNames.push(header.name);
      }
    }

    const sortedImages = sortArchiveEntryNames(imageNames);
    const pages: IssuePageMeta[] = sortedImages.map((name, index) => ({ index, name }));

    let comicInfoXml: string | null = null;
    const preferredXml = pickPreferredComicInfo(comicInfoNames);
    if (preferredXml) {
      const xmlBuffer = await extractSingleEntry(filePath, preferredXml);
      comicInfoXml = xmlBuffer.toString('utf8');
    }

    return {
      format: 'cbr',
      pages,
      comicInfoXml,
    };
  }

  public async extractPage(filePath: string, page: IssuePageMeta): Promise<ExtractedPage> {
    const buffer = await extractSingleEntry(filePath, page.name);
    return { buffer, isEncodedImage: true };
  }
}
