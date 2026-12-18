import fs from 'node:fs/promises';
import path from 'node:path';
import type { BrowseEntry, BrowseResponse } from '@seanic-view/shared';
import { HttpError } from '../utils/http.js';
import { compareNatural, normalizeFsPath } from '../utils/paths.js';

export const SUPPORTED_EXTENSIONS = new Set(['.cbz', '.cbr', '.pdf']);

const IGNORED_WIN_DIRS = new Set([
  '$recycle.bin',
  '$windows.~bt',
  '$windows.~ws',
  'system volume information',
  'config.msi',
  'recovery',
  'msocache',
]);

async function listWindowsDrives(): Promise<BrowseEntry[]> {
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ'.split('');
  const checks = await Promise.all(
    letters.map(async (letter): Promise<BrowseEntry | null> => {
      const drivePath = `${letter}:\\`;
      try {
        await fs.access(drivePath);
        const stat = await fs.stat(drivePath);
        if (!stat.isDirectory()) return null;
        return { name: drivePath, path: drivePath, isDrive: true };
      } catch {
        return null;
      }
    })
  );
  return checks.filter((entry): entry is BrowseEntry => entry !== null);
}

export async function browseFilesystem(rawPath?: string): Promise<BrowseResponse> {
  const trimmed = rawPath?.trim() ?? '';

  if (trimmed.length === 0) {
    if (process.platform === 'win32') {
      const drives = await listWindowsDrives();
      return {
        currentPath: null,
        parentPath: null,
        entries: drives,
        supportedFileCount: 0,
        isDriveList: true,
      };
    }
    return browseFilesystem('/');
  }

  let targetPath: string;
  try {
    // Ensure bare Windows drive letter like "C:" resolves to "C:\"
    const prepared = process.platform === 'win32' && /^[a-zA-Z]:$/.test(trimmed) ? `${trimmed}\\` : trimmed;
    targetPath = normalizeFsPath(prepared);
  } catch {
    throw new HttpError(400, 'Invalid folder path');
  }

  let stat: Awaited<ReturnType<typeof fs.stat>>;
  try {
    stat = await fs.stat(targetPath);
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'ENOENT' || code === 'ENOTDIR') {
      throw new HttpError(404, 'Folder does not exist');
    }
    if (code === 'EACCES' || code === 'EPERM') {
      throw new HttpError(403, 'Permission denied reading folder');
    }
    throw new HttpError(400, 'Unable to access folder');
  }

  if (!stat.isDirectory()) {
    throw new HttpError(400, 'Specified path is not a folder');
  }

  let dirEntries;
  try {
    dirEntries = await fs.readdir(targetPath, { withFileTypes: true });
  } catch (err) {
    const code = (err as NodeJS.ErrnoException).code;
    if (code === 'EACCES' || code === 'EPERM') {
      throw new HttpError(403, 'Permission denied listing folder contents');
    }
    throw new HttpError(400, 'Unable to read folder contents');
  }

  const folders: BrowseEntry[] = [];
  let supportedFileCount = 0;

  for (const entry of dirEntries) {
    const name = entry.name;
    const lower = name.toLowerCase();

    if (entry.isDirectory()) {
      if (process.platform === 'win32' && IGNORED_WIN_DIRS.has(lower)) {
        continue;
      }
      if (name.startsWith('.') && name !== '..') {
        continue;
      }
      folders.push({
        name,
        path: path.join(targetPath, name),
        isDrive: false,
      });
    } else if (entry.isFile()) {
      const ext = path.extname(lower);
      if (SUPPORTED_EXTENSIONS.has(ext)) {
        supportedFileCount += 1;
      }
    } else if (entry.isSymbolicLink()) {
      // Follow symlink safely to check whether it points to a directory
      const fullPath = path.join(targetPath, name);
      try {
        const linkedStat = await fs.stat(fullPath);
        if (linkedStat.isDirectory()) {
          folders.push({ name, path: fullPath, isDrive: false });
        } else if (linkedStat.isFile() && SUPPORTED_EXTENSIONS.has(path.extname(lower))) {
          supportedFileCount += 1;
        }
      } catch {
        // Ignore broken or inaccessible symlinks/junctions
      }
    }
  }

  folders.sort((a, b) => compareNatural(a.name, b.name));

  const parsed = path.parse(targetPath);
  const parentPath = targetPath === parsed.root ? null : path.dirname(targetPath);

  return {
    currentPath: targetPath,
    parentPath,
    entries: folders,
    supportedFileCount,
    isDriveList: false,
  };
}
