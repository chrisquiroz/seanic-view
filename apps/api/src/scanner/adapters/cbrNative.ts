import { execFile } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { promisify } from 'node:util';
import type { IssuePageMeta } from '@seanic-view/shared';
import { tmpCacheDir } from '../../config.js';
import { probeDiskImageDimensions } from '../../services/imageDimensions.js';
import {
  isComicInfoEntry,
  isImageArchiveEntry,
  normalizeArchiveEntryName,
  pickPreferredComicInfo,
  sortArchiveEntryNames,
  type ContainerInspectResult,
} from './types.js';

const execFileAsync = promisify(execFile);

const MAX_EXEC_BUFFER_BYTES = 16 * 1024 * 1024; // 16 MB
const MAX_SINGLE_ENTRY_BYTES = 100 * 1024 * 1024; // 100 MB cap per extracted page entry
const LIST_OR_EXTRACT_TIMEOUT_MS = 60_000;
const PROBE_TIMEOUT_MS = 180_000;

export type NativeCbrKind = '7z' | 'unrar';

export interface NativeCbrTool {
  kind: NativeCbrKind;
  executable: string;
}

interface ListedRarEntry {
  name: string;
  isDirectory: boolean;
  isEncrypted: boolean;
  size: number;
}

let probedNativeTool = false;
let cachedNativeTool: NativeCbrTool | null = null;

function findInPath(binaryNames: string[]): string | null {
  const pathEnv = process.env.PATH ?? process.env.Path ?? '';
  const dirs = pathEnv.split(path.delimiter).filter(Boolean);
  for (const dir of dirs) {
    for (const bin of binaryNames) {
      const candidate = path.join(dir, bin);
      try {
        if (fs.existsSync(candidate) && fs.statSync(candidate).isFile()) {
          return candidate;
        }
      } catch {
        // Ignore unreadable PATH entries
      }
    }
  }
  return null;
}

export function detectNativeCbrTool(): NativeCbrTool | null {
  if (probedNativeTool) return cachedNativeTool;
  probedNativeTool = true;

  if (process.platform === 'win32') {
    const sevenZipCandidates = [
      'C:\\Program Files\\7-Zip\\7z.exe',
      'C:\\Program Files (x86)\\7-Zip\\7z.exe',
    ];
    for (const candidate of sevenZipCandidates) {
      if (fs.existsSync(candidate)) {
        cachedNativeTool = { kind: '7z', executable: candidate };
        return cachedNativeTool;
      }
    }
    const sevenZipPath = findInPath(['7z.exe']);
    if (sevenZipPath) {
      cachedNativeTool = { kind: '7z', executable: sevenZipPath };
      return cachedNativeTool;
    }

    const unrarCandidates = [
      'C:\\Program Files\\WinRAR\\UnRAR.exe',
      'C:\\Program Files (x86)\\WinRAR\\UnRAR.exe',
    ];
    for (const candidate of unrarCandidates) {
      if (fs.existsSync(candidate)) {
        cachedNativeTool = { kind: 'unrar', executable: candidate };
        return cachedNativeTool;
      }
    }
    const unrarPath = findInPath(['UnRAR.exe', 'unrar.exe']);
    if (unrarPath) {
      cachedNativeTool = { kind: 'unrar', executable: unrarPath };
      return cachedNativeTool;
    }
  } else {
    const sevenZip = findInPath(['7z', '7zz']);
    if (sevenZip) {
      cachedNativeTool = { kind: '7z', executable: sevenZip };
      return cachedNativeTool;
    }
    const unrar = findInPath(['unrar']);
    if (unrar) {
      cachedNativeTool = { kind: 'unrar', executable: unrar };
      return cachedNativeTool;
    }
  }

  cachedNativeTool = null;
  return null;
}

function isUnsafeFor7zArg(entryName: string): boolean {
  // 7-Zip treats arguments starting with `@` as listfiles even with -spd
  return entryName.startsWith('@') || entryName.includes('\0');
}

function toToolEntryArg(entryName: string): string {
  const norm = normalizeArchiveEntryName(entryName);
  return process.platform === 'win32' ? norm.replace(/\//g, '\\') : norm;
}

async function runTool(
  executable: string,
  args: string[],
  timeoutMs: number
): Promise<string> {
  const { stdout } = await execFileAsync(executable, args, {
    encoding: 'utf8',
    windowsHide: true,
    maxBuffer: MAX_EXEC_BUFFER_BYTES,
    timeout: timeoutMs,
  });
  return stdout;
}

function parse7zSltOutput(stdout: string): ListedRarEntry[] {
  const entries: ListedRarEntry[] = [];
  const blocks = stdout.replace(/\r\n/g, '\n').split(/\n{2,}/);

  for (const block of blocks) {
    let rawPath: string | null = null;
    let isDirectory = false;
    let isEncrypted = false;
    let size = 0;

    for (const line of block.split('\n')) {
      const eq = line.indexOf(' = ');
      if (eq < 0) continue;
      const key = line.slice(0, eq).trim();
      const val = line.slice(eq + 3);
      if (key === 'Path') rawPath = val;
      else if (key === 'Folder') isDirectory = val.trim() === '+';
      else if (key === 'Encrypted') isEncrypted = val.trim() === '+';
      else if (key === 'Size') {
        const parsed = Number.parseInt(val.trim(), 10);
        if (Number.isFinite(parsed) && parsed >= 0) size = parsed;
      } else if (key === 'Attributes' && val.includes('D')) {
        isDirectory = true;
      }
    }

    if (rawPath !== null && rawPath.length > 0) {
      entries.push({
        name: normalizeArchiveEntryName(rawPath),
        isDirectory,
        isEncrypted,
        size,
      });
    }
  }

  return entries;
}

function parseUnrarVtOutput(stdout: string): ListedRarEntry[] {
  const entries: ListedRarEntry[] = [];
  const blocks = stdout.replace(/\r\n/g, '\n').split(/\n{2,}/);

  for (const block of blocks) {
    let rawName: string | null = null;
    let isDirectory = false;
    let isEncrypted = false;
    let size = 0;

    for (const line of block.split('\n')) {
      const match = /^\s*([^:]+):\s*(.*)$/.exec(line);
      if (!match) continue;
      const key = match[1]!.trim().toLowerCase();
      const val = match[2]!.trim();
      if (key === 'name') rawName = val;
      else if (key === 'type') isDirectory = val.toLowerCase() === 'directory';
      else if (key === 'size') {
        const parsed = Number.parseInt(val.replace(/,/g, ''), 10);
        if (Number.isFinite(parsed) && parsed >= 0) size = parsed;
      } else if (key === 'flags' && val.toLowerCase().includes('encrypted')) {
        isEncrypted = true;
      }
    }

    if (rawName !== null && rawName.length > 0) {
      entries.push({
        name: normalizeArchiveEntryName(rawName),
        isDirectory,
        isEncrypted,
        size,
      });
    }
  }

  return entries;
}

async function listEntriesNative(tool: NativeCbrTool, filePath: string): Promise<ListedRarEntry[]> {
  if (tool.kind === '7z') {
    const out = await runTool(
      tool.executable,
      ['l', '-slt', '-ba', '-sccUTF-8', '-p', '-y', '--', filePath],
      LIST_OR_EXTRACT_TIMEOUT_MS
    );
    return parse7zSltOutput(out);
  }

  const out = await runTool(
    tool.executable,
    ['vt', '-p-', '-y', '--', filePath],
    LIST_OR_EXTRACT_TIMEOUT_MS
  );
  return parseUnrarVtOutput(out);
}

async function findFirstFileInDir(dir: string): Promise<string | null> {
  const entries = await fsp.readdir(dir, { withFileTypes: true });
  const resolvedRoot = path.resolve(dir);
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const candidate = path.resolve(dir, entry.name);
    if (path.dirname(candidate) === resolvedRoot) {
      return candidate;
    }
  }
  return null;
}

export async function nativeExtractSingleEntry(
  tool: NativeCbrTool,
  filePath: string,
  entryName: string
): Promise<Buffer> {
  const toolArg = toToolEntryArg(entryName);
  if (tool.kind === '7z' && isUnsafeFor7zArg(toolArg)) {
    throw new Error(`Entry name unsupported by 7z CLI argument syntax: ${entryName}`);
  }

  const workDir = path.join(tmpCacheDir, `cbr-nat-${crypto.randomUUID()}`);
  await fsp.mkdir(workDir, { recursive: true });

  try {
    if (tool.kind === '7z') {
      await runTool(
        tool.executable,
        ['e', '-y', '-p', '-spd', '-aoa', '-sccUTF-8', `-o${workDir}`, '--', filePath, toolArg],
        LIST_OR_EXTRACT_TIMEOUT_MS
      );
    } else {
      await runTool(
        tool.executable,
        ['e', '-p-', '-o+', '-y', '--', filePath, toolArg, `${workDir}${path.sep}`],
        LIST_OR_EXTRACT_TIMEOUT_MS
      );
    }

    const extractedFile = await findFirstFileInDir(workDir);
    if (!extractedFile) {
      throw new Error(`Native ${tool.kind} extracted 0 files for entry: ${entryName}`);
    }

    const stat = await fsp.stat(extractedFile);
    if (stat.size > MAX_SINGLE_ENTRY_BYTES) {
      throw new Error(
        `Extracted CBR entry "${entryName}" exceeds size limit (${Math.round(stat.size / (1024 * 1024))} MB > 100 MB)`
      );
    }

    return await fsp.readFile(extractedFile);
  } finally {
    await fsp.rm(workDir, { recursive: true, force: true }).catch((err) => {
      console.warn(`[cbr] Failed to clean native temp folder ${workDir}:`, err);
    });
  }
}

export async function nativeInspectCbr(
  tool: NativeCbrTool,
  filePath: string
): Promise<ContainerInspectResult> {
  const entries = await listEntriesNative(tool, filePath);
  const imageNames: string[] = [];
  const comicInfoNames: string[] = [];

  for (const entry of entries) {
    if (entry.isDirectory || entry.isEncrypted || entry.size === 0) continue;
    if (isComicInfoEntry(entry.name)) {
      comicInfoNames.push(entry.name);
    } else if (isImageArchiveEntry(entry.name)) {
      imageNames.push(entry.name);
    }
  }

  const sortedImages = sortArchiveEntryNames(imageNames);
  const pages: IssuePageMeta[] = sortedImages.map((name, index) => ({ index, name }));

  let comicInfoXml: string | null = null;
  const preferredXml = pickPreferredComicInfo(comicInfoNames);
  if (preferredXml) {
    const xmlBuf = await nativeExtractSingleEntry(tool, filePath, preferredXml);
    comicInfoXml = xmlBuf.toString('utf8');
  }

  return {
    format: 'cbr',
    pages,
    comicInfoXml,
  };
}

async function collectExtractedFilesMap(
  rootDir: string,
  currentDir: string,
  out: Map<string, string>
): Promise<void> {
  const entries = await fsp.readdir(currentDir, { withFileTypes: true });
  for (const entry of entries) {
    const full = path.join(currentDir, entry.name);
    if (entry.isDirectory()) {
      await collectExtractedFilesMap(rootDir, full, out);
    } else if (entry.isFile()) {
      const rel = normalizeArchiveEntryName(path.relative(rootDir, full));
      out.set(rel, full);
      out.set(rel.toLowerCase(), full);
    }
  }
}

export async function nativeProbePageDimensions(
  tool: NativeCbrTool,
  filePath: string,
  pages: IssuePageMeta[]
): Promise<IssuePageMeta[]> {
  if (pages.length === 0 || pages.every((p) => p.width && p.height)) {
    return pages;
  }

  const needed = pages.filter((p) => !p.width || !p.height);
  if (needed.length === 0) return pages;

  if (tool.kind === '7z' && needed.some((p) => isUnsafeFor7zArg(toToolEntryArg(p.name)))) {
    throw new Error('Archive contains @-prefixed entry name; falling back to WASM probe');
  }

  const workDir = path.join(tmpCacheDir, `cbr-nat-probe-${crypto.randomUUID()}`);
  await fsp.mkdir(workDir, { recursive: true });

  try {
    // Extract full archive in one pass with relative paths preserved (handles solid RARs O(N)
    // and avoids Windows command-line length limits on 300+ page omnibuses)
    if (tool.kind === '7z') {
      await runTool(
        tool.executable,
        ['x', '-y', '-p', '-aoa', '-sccUTF-8', `-o${workDir}`, '--', filePath],
        PROBE_TIMEOUT_MS
      );
    } else {
      await runTool(
        tool.executable,
        ['x', '-p-', '-o+', '-y', '--', filePath, `${workDir}${path.sep}`],
        PROBE_TIMEOUT_MS
      );
    }

    const fileMap = new Map<string, string>();
    await collectExtractedFilesMap(workDir, workDir, fileMap);

    const updated: IssuePageMeta[] = [];
    for (const page of pages) {
      if (page.width && page.height) {
        updated.push(page);
        continue;
      }
      const norm = normalizeArchiveEntryName(page.name);
      const extractedPath = fileMap.get(norm) ?? fileMap.get(norm.toLowerCase());
      if (!extractedPath) {
        updated.push(page);
        continue;
      }
      const dims = await probeDiskImageDimensions(extractedPath);
      updated.push(dims ? { ...page, width: dims.width, height: dims.height } : page);
    }

    return updated;
  } finally {
    await fsp.rm(workDir, { recursive: true, force: true }).catch((err) => {
      console.warn(`[cbr] Failed to clean native probe temp folder ${workDir}:`, err);
    });
  }
}

/**
 * Single-pass extraction of a small batch of entries (e.g., front/back 3 edge pages)
 * into a temporary scratch dir cleaned in `finally`.
 */
export async function nativeExtractMultipleEntries(
  tool: NativeCbrTool,
  filePath: string,
  pages: IssuePageMeta[]
): Promise<Map<number, Buffer>> {
  const out = new Map<number, Buffer>();
  if (pages.length === 0) return out;

  const toolArgs: string[] = [];
  const seenArgs = new Set<string>();
  for (const page of pages) {
    const arg = toToolEntryArg(page.name);
    if (tool.kind === '7z' && isUnsafeFor7zArg(arg)) {
      throw new Error(`Entry name unsupported by 7z CLI argument syntax: ${page.name}`);
    }
    if (!seenArgs.has(arg)) {
      seenArgs.add(arg);
      toolArgs.push(arg);
    }
  }

  const workDir = path.join(tmpCacheDir, `cbr-nat-batch-${crypto.randomUUID()}`);
  await fsp.mkdir(workDir, { recursive: true });

  try {
    if (tool.kind === '7z') {
      await runTool(
        tool.executable,
        ['x', '-y', '-p', '-spd', '-aoa', '-sccUTF-8', `-o${workDir}`, '--', filePath, ...toolArgs],
        PROBE_TIMEOUT_MS
      );
    } else {
      await runTool(
        tool.executable,
        ['x', '-p-', '-o+', '-y', '--', filePath, ...toolArgs, `${workDir}${path.sep}`],
        PROBE_TIMEOUT_MS
      );
    }

    const fileMap = new Map<string, string>();
    await collectExtractedFilesMap(workDir, workDir, fileMap);

    for (const page of pages) {
      const norm = normalizeArchiveEntryName(page.name);
      const extractedPath = fileMap.get(norm) ?? fileMap.get(norm.toLowerCase());
      if (!extractedPath) continue;
      const stat = await fsp.stat(extractedPath);
      if (stat.size > MAX_SINGLE_ENTRY_BYTES) continue;
      out.set(page.index, await fsp.readFile(extractedPath));
    }

    if (out.size === 0) {
      throw new Error(`Native ${tool.kind} batch extracted 0 of ${pages.length} entries`);
    }

    return out;
  } finally {
    await fsp.rm(workDir, { recursive: true, force: true }).catch((err) => {
      console.warn(`[cbr] Failed to clean native batch temp folder ${workDir}:`, err);
    });
  }
}
