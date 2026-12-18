import path from 'node:path';

export const naturalCollator = new Intl.Collator('en', {
  numeric: true,
  sensitivity: 'base',
});

export function compareNatural(a: string, b: string): number {
  return naturalCollator.compare(a, b);
}

/**
 * Resolve a filesystem path to an absolute normalized path, stripping trailing
 * slashes except for root paths (e.g. `D:\`, `\\server\share\`, `/`).
 */
export function normalizeFsPath(inputPath: string): string {
  const trimmed = inputPath.trim();
  const resolved = path.resolve(trimmed);
  const { root } = path.parse(resolved);

  if (resolved === root) {
    return resolved;
  }

  return resolved.replace(/[\\/]+$/, '');
}

/**
 * Canonical comparison key for filesystem paths (case-insensitive on Windows).
 */
export function pathKey(fsPath: string): string {
  const normalized = normalizeFsPath(fsPath);
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}
