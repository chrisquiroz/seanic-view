import path from 'node:path';
import { normalizeFsPath, pathKey } from '../utils/paths.js';

/**
 * Remove trailing collection range tags such as `(001 - 107 + extras)`, `(1-50)`,
 * `(v1-v3)`, `[Complete]`, or `(001-012 + Annuals)` while keeping meaningful titles.
 */
export function cleanSeriesDisplayTitle(rawFolderName: string): string {
  let cleaned = rawFolderName.replace(/_/g, ' ').replace(/\s+/g, ' ').trim();

  const trailingRangePatterns: RegExp[] = [
    // e.g. (001 - 107 + extras), (1-50 + Annuals), (001-012), (#1-#24)
    /\s*[\(\[]\s*#?\d+\s*[-–—]\s*#?\d+(?:\s*(?:\+|&|and|,)\s*[^)\]]+)?\s*[\)\]]\s*$/i,
    // e.g. (v1-v3), (Vol. 1 - Vol. 5), (TPB 1-4)
    /\s*[\(\[]\s*(?:v|vol\.?|volume|tpb)\s*\d+\s*[-–—]\s*(?:(?:v|vol\.?|volume|tpb)\s*)?\d+(?:\s*(?:\+|&|and|,)\s*[^)\]]+)?\s*[\)\]]\s*$/i,
    // e.g. [Complete], (Complete), (Complete Series), (Ongoing), (Digital), (Scanlation)
    /\s*[\(\[]\s*(?:complete(?:\s+series|\s+run)?|ongoing|digital|c2c|noads)\s*[\)\]]\s*$/i,
    // e.g. (+ extras) left after another strip
    /\s*[\(\[]\s*\+\s*extras?\s*[\)\]]\s*$/i,
  ];

  let changed = true;
  while (changed) {
    changed = false;
    for (const pattern of trailingRangePatterns) {
      const next = cleaned.replace(pattern, '').trim();
      if (next.length > 0 && next !== cleaned) {
        cleaned = next;
        changed = true;
      }
    }
  }

  return cleaned.length > 0 ? cleaned : rawFolderName.trim();
}

export function buildSortTitle(title: string): string {
  const lower = title.trim().toLowerCase();
  const stripped = lower.replace(/^(?:the|an|a)\s+/i, '');
  return stripped.length > 0 ? stripped : lower;
}

export interface FolderSeriesPlan {
  folderPath: string;
  folderKey: string;
  title: string;
  sortTitle: string;
  franchiseGroup: string | null;
}

/**
 * Given a library root and all folder paths inside it that directly contain at least
 * one supported file, compute the Series display title and optional Franchise group.
 *
 * Rules:
 * - Files sitting directly in the library root -> title = rootName, franchiseGroup = null.
 * - Top-level folder with NO descendant folders containing files -> franchiseGroup = null.
 * - Top-level folder that has BOTH direct files AND nested series folders ->
 *   direct files stay as the parent series, each nested folder is its own series,
 *   and all of them share `franchiseGroup = cleaned(topLevelFolder)`.
 * - Container folder with NO direct files and nested series folders ->
 *   each nested folder is its own series sharing `franchiseGroup = cleaned(topLevelFolder)`.
 */
export function buildHybridSeriesPlans(
  libraryRootPath: string,
  libraryRootName: string,
  foldersWithFiles: string[]
): Map<string, FolderSeriesPlan> {
  const normalizedRoot = normalizeFsPath(libraryRootPath);
  const rootKey = pathKey(normalizedRoot);

  // Deduplicate by platform-aware pathKey while preserving original casing
  const uniqueFolders = new Map<string, string>();
  for (const folder of foldersWithFiles) {
    const norm = normalizeFsPath(folder);
    const key = pathKey(norm);
    if (!uniqueFolders.has(key)) {
      uniqueFolders.set(key, norm);
    }
  }

  interface FolderSegments {
    folderPath: string;
    folderKey: string;
    segments: string[];
  }

  const parsed: FolderSegments[] = [];
  const topLevelCounts = new Map<string, { displayName: string; hasNested: boolean; count: number }>();

  for (const [folderKey, folderPath] of uniqueFolders.entries()) {
    if (folderKey === rootKey) {
      parsed.push({ folderPath, folderKey, segments: [] });
      continue;
    }

    const rel = path.relative(normalizedRoot, folderPath);
    const segments = rel.split(/[\\/]+/).filter(Boolean);
    parsed.push({ folderPath, folderKey, segments });

    const top = segments[0];
    if (top) {
      const topKey = process.platform === 'win32' ? top.toLowerCase() : top;
      const info = topLevelCounts.get(topKey) ?? {
        displayName: cleanSeriesDisplayTitle(top),
        hasNested: false,
        count: 0,
      };
      info.count += 1;
      if (segments.length > 1) {
        info.hasNested = true;
      }
      topLevelCounts.set(topKey, info);
    }
  }

  const plans = new Map<string, FolderSeriesPlan>();

  for (const item of parsed) {
    if (item.segments.length === 0) {
      const title = libraryRootName.trim() || path.basename(normalizedRoot) || 'Library';
      plans.set(item.folderKey, {
        folderPath: item.folderPath,
        folderKey: item.folderKey,
        title,
        sortTitle: buildSortTitle(title),
        franchiseGroup: null,
      });
      continue;
    }

    const leaf = item.segments[item.segments.length - 1]!;
    const top = item.segments[0]!;
    const topKey = process.platform === 'win32' ? top.toLowerCase() : top;
    const topInfo = topLevelCounts.get(topKey);

    const title = cleanSeriesDisplayTitle(leaf);
    const franchiseGroup = topInfo && topInfo.hasNested ? topInfo.displayName : null;

    plans.set(item.folderKey, {
      folderPath: item.folderPath,
      folderKey: item.folderKey,
      title,
      sortTitle: buildSortTitle(title),
      franchiseGroup,
    });
  }

  return plans;
}
