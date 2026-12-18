import crypto from 'node:crypto';
import { and, eq } from 'drizzle-orm';
import type { IssuePageMeta, PanelBox } from '@seanic-view/shared';
import { db } from '../db/index.js';
import { pagePanels, type IssueRow } from '../db/schema.js';
import { extractPageFromFile } from '../scanner/adapters/index.js';
import { createOrientedSharp, TRIM_THRESHOLD } from './pageCacheService.js';

const ANALYSIS_WIDTH = 600;
const FULL_PAGE_BOX: PanelBox = { x: 0, y: 0, w: 1, h: 1 };
const MAX_RECURSION_DEPTH = 6;
const MAX_PANEL_COUNT = 14;
const MIN_PANEL_AREA_RATIO = 0.025;
const PANEL_PADDING_NORM = 0.008;

interface PixelRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

const inFlightPanels = new Map<string, Promise<PanelBox[]>>();

function sampleBorderMedian(pixels: Uint8Array, width: number, height: number): number {
  const hist = new Uint32Array(256);
  let total = 0;
  const bandX = Math.max(1, Math.min(8, Math.round(width * 0.02)));
  const bandY = Math.max(1, Math.min(8, Math.round(height * 0.02)));

  const add = (val: number) => {
    hist[val]! += 1;
    total += 1;
  };

  for (let y = 0; y < bandY; y += 1) {
    const rowTop = y * width;
    const rowBot = (height - 1 - y) * width;
    for (let x = 0; x < width; x += 2) {
      add(pixels[rowTop + x]!);
      add(pixels[rowBot + x]!);
    }
  }
  for (let y = bandY; y < height - bandY; y += 2) {
    const row = y * width;
    for (let x = 0; x < bandX; x += 1) {
      add(pixels[row + x]!);
      add(pixels[row + width - 1 - x]!);
    }
  }

  if (total === 0) return 250;
  const half = total / 2;
  let acc = 0;
  for (let i = 0; i < 256; i += 1) {
    acc += hist[i]!;
    if (acc >= half) return i;
  }
  return 250;
}

function buildCandidateGutterTones(borderMedian: number): number[] {
  // Always consider white/bright gutters and near-black gutters.
  // Only adopt the outer border tone as a gutter if it looks like paper/newsprint (>= 180)
  // or black/charcoal (<= 32) so mid-tone colored covers (blue/red/green) aren't split.
  const raw: number[] = [];
  if (borderMedian >= 180 || borderMedian <= 32) {
    raw.push(borderMedian);
  }
  raw.push(250, 8);

  const deduped: number[] = [];
  for (const tone of raw) {
    if (!deduped.some((existing) => Math.abs(existing - tone) <= 18)) {
      deduped.push(tone);
    }
  }
  return deduped;
}

/**
 * Check whether a 1D scanline is a uniform gutter matching one of the candidate tones.
 * Uses inlier-based deviation so small ink bleed / speech-bubble tips (up to maxOutlier)
 * do not artificially blow up variance and block a clean panel split.
 */
function isGutterLine(
  pixels: Uint8Array,
  startOffset: number,
  stride: number,
  length: number,
  tones: number[],
  maxOutlierRatio: number
): boolean {
  if (length <= 0) return true;
  const maxInlierMad = 12;

  for (const tone of tones) {
    // Slightly tighter tolerance on dark gutters so dark-blue night artwork isn't mistaken for black gutters
    const tolerance = tone <= 32 ? 22 : 28;
    let inliers = 0;
    let absDiffSum = 0;
    const maxOutliersAllowed = Math.floor(length * maxOutlierRatio);
    let outliers = 0;

    for (let i = 0; i < length; i += 1) {
      const val = pixels[startOffset + i * stride]!;
      const diff = Math.abs(val - tone);
      if (diff <= tolerance) {
        inliers += 1;
        absDiffSum += diff;
      } else {
        outliers += 1;
        if (outliers > maxOutliersAllowed) break;
      }
    }

    if (outliers <= maxOutliersAllowed && inliers > 0 && absDiffSum / inliers <= maxInlierMad) {
      return true;
    }
  }

  return false;
}

function trimUniformEdges(
  pixels: Uint8Array,
  imgW: number,
  rect: PixelRect,
  tones: number[]
): PixelRect | null {
  const outerOutlier = 0.035;
  let top = rect.y;
  let bottom = rect.y + rect.h - 1;
  let left = rect.x;
  let right = rect.x + rect.w - 1;

  while (top <= bottom && isGutterLine(pixels, top * imgW + left, 1, right - left + 1, tones, outerOutlier)) {
    top += 1;
  }
  while (bottom >= top && isGutterLine(pixels, bottom * imgW + left, 1, right - left + 1, tones, outerOutlier)) {
    bottom -= 1;
  }
  while (left <= right && isGutterLine(pixels, top * imgW + left, imgW, bottom - top + 1, tones, outerOutlier)) {
    left += 1;
  }
  while (right >= left && isGutterLine(pixels, top * imgW + right, imgW, bottom - top + 1, tones, outerOutlier)) {
    right -= 1;
  }

  const w = right - left + 1;
  const h = bottom - top + 1;
  if (w <= 0 || h <= 0) return null;
  return { x: left, y: top, w, h };
}

function splitAlongRuns(flags: boolean[], minGutter: number, minSlice: number): Array<[number, number]> {
  const n = flags.length;
  const slices: Array<[number, number]> = [];
  let sliceStart = 0;
  let i = 0;

  while (i < n) {
    if (!flags[i]) {
      i += 1;
      continue;
    }
    const runStart = i;
    while (i < n && flags[i]) i += 1;
    const runLen = i - runStart;

    if (runLen >= minGutter) {
      if (runStart - sliceStart >= minSlice) {
        slices.push([sliceStart, runStart]);
      }
      sliceStart = i;
    }
  }

  if (n - sliceStart >= minSlice) {
    slices.push([sliceStart, n]);
  }

  return slices;
}

export function detectPanelsFromGreyscale(pixels: Uint8Array, imgW: number, imgH: number): PanelBox[] {
  if (imgW < 40 || imgH < 40) return [FULL_PAGE_BOX];

  const borderMedian = sampleBorderMedian(pixels, imgW, imgH);
  const tones = buildCandidateGutterTones(borderMedian);
  const minDim = Math.min(imgW, imgH);
  const minGutter = Math.max(3, Math.round(minDim * 0.007));
  const minSliceW = Math.max(24, Math.round(imgW * 0.12));
  const minSliceH = Math.max(24, Math.round(imgH * 0.09));
  const internalOutlier = 0.05;

  const collected: PixelRect[] = [];
  let abortedForOversplit = false;

  const recurse = (rawRect: PixelRect, depth: number): void => {
    if (abortedForOversplit) return;
    const rect = trimUniformEdges(pixels, imgW, rawRect, tones);
    if (!rect || rect.w < minSliceW || rect.h < minSliceH) return;

    if (depth >= MAX_RECURSION_DEPTH) {
      collected.push(rect);
      if (collected.length > MAX_PANEL_COUNT) abortedForOversplit = true;
      return;
    }

    // Prefer horizontal cuts (rows/tiers) before vertical cuts (columns)
    // so Western comics & multi-strip anthology pages preserve LTR, TTB reading order.
    const rowFlags = new Array<boolean>(rect.h);
    for (let dy = 0; dy < rect.h; dy += 1) {
      rowFlags[dy] = isGutterLine(pixels, (rect.y + dy) * imgW + rect.x, 1, rect.w, tones, internalOutlier);
    }
    const rowSlices = splitAlongRuns(rowFlags, minGutter, minSliceH);
    if (rowSlices.length >= 2) {
      for (const [sy, ey] of rowSlices) {
        recurse({ x: rect.x, y: rect.y + sy, w: rect.w, h: ey - sy }, depth + 1);
      }
      return;
    }

    const colFlags = new Array<boolean>(rect.w);
    for (let dx = 0; dx < rect.w; dx += 1) {
      colFlags[dx] = isGutterLine(pixels, rect.y * imgW + (rect.x + dx), imgW, rect.h, tones, internalOutlier);
    }
    const colSlices = splitAlongRuns(colFlags, minGutter, minSliceW);
    if (colSlices.length >= 2) {
      for (const [sx, ex] of colSlices) {
        recurse({ x: rect.x + sx, y: rect.y, w: ex - sx, h: rect.h }, depth + 1);
      }
      return;
    }

    collected.push(rect);
    if (collected.length > MAX_PANEL_COUNT) {
      abortedForOversplit = true;
    }
  };

  recurse({ x: 0, y: 0, w: imgW, h: imgH }, 0);

  if (abortedForOversplit) {
    return [FULL_PAGE_BOX];
  }

  const totalArea = imgW * imgH;
  const meaningful = collected.filter((r) => (r.w * r.h) / totalArea >= MIN_PANEL_AREA_RATIO);

  if (meaningful.length <= 1 || meaningful.length > MAX_PANEL_COUNT) {
    return [FULL_PAGE_BOX];
  }

  const round4 = (n: number) => Math.round(n * 10000) / 10000;

  return meaningful.map((r) => {
    const x1 = Math.max(0, r.x / imgW - PANEL_PADDING_NORM);
    const y1 = Math.max(0, r.y / imgH - PANEL_PADDING_NORM);
    const x2 = Math.min(1, (r.x + r.w) / imgW + PANEL_PADDING_NORM);
    const y2 = Math.min(1, (r.y + r.h) / imgH + PANEL_PADDING_NORM);
    return {
      x: round4(x1),
      y: round4(y1),
      w: Math.max(0.01, round4(x2 - x1)),
      h: Math.max(0.01, round4(y2 - y1)),
    };
  });
}

async function computePagePanels(filePath: string, page: IssuePageMeta, trimmed: boolean): Promise<PanelBox[]> {
  const extracted = await extractPageFromFile(filePath, page, { targetWidth: ANALYSIS_WIDTH });

  const toGreyscale = async (applyTrim: boolean) => {
    let pipeline = createOrientedSharp(extracted);
    if (applyTrim) {
      pipeline = pipeline.trim({ threshold: TRIM_THRESHOLD });
    }
    return pipeline
      .resize({ width: ANALYSIS_WIDTH, withoutEnlargement: true })
      .removeAlpha()
      .greyscale()
      .raw()
      .toBuffer({ resolveWithObject: true });
  };

  let rawResult: { data: Buffer; info: { width: number; height: number } };
  if (trimmed) {
    try {
      const candidate = await toGreyscale(true);
      if (candidate.info.width <= 4 || candidate.info.height <= 4) {
        rawResult = await toGreyscale(false);
      } else {
        rawResult = candidate;
      }
    } catch {
      rawResult = await toGreyscale(false);
    }
  } else {
    rawResult = await toGreyscale(false);
  }

  return detectPanelsFromGreyscale(rawResult.data, rawResult.info.width, rawResult.info.height);
}

function parseCachedPanels(raw: string): PanelBox[] | null {
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed) || parsed.length === 0) return null;
    const valid = parsed.every(
      (item) =>
        typeof item === 'object' &&
        item !== null &&
        typeof (item as PanelBox).x === 'number' &&
        typeof (item as PanelBox).y === 'number' &&
        typeof (item as PanelBox).w === 'number' &&
        typeof (item as PanelBox).h === 'number'
    );
    return valid ? (parsed as PanelBox[]) : null;
  } catch {
    return null;
  }
}

export async function getOrDetectPagePanels(params: {
  issue: IssueRow;
  page: IssuePageMeta;
  trimmed: boolean;
}): Promise<{ panels: PanelBox[]; cached: boolean }> {
  const { issue, page, trimmed } = params;
  const mtime = Math.trunc(issue.fileMtimeMs);

  const [existing] = await db
    .select()
    .from(pagePanels)
    .where(
      and(
        eq(pagePanels.issueId, issue.id),
        eq(pagePanels.pageIndex, page.index),
        eq(pagePanels.fileMtimeMs, mtime),
        eq(pagePanels.trimmed, trimmed)
      )
    )
    .limit(1);

  if (existing) {
    const parsed = parseCachedPanels(existing.panelsJson);
    if (parsed) {
      return { panels: parsed, cached: true };
    }
  }

  const key = `${issue.id}:${mtime}:${page.index}:${trimmed ? 1 : 0}`;
  let pending = inFlightPanels.get(key);
  if (!pending) {
    pending = (async () => {
      const panels = await computePagePanels(issue.filePath, page, trimmed);
      try {
        await db
          .insert(pagePanels)
          .values({
            id: crypto.randomUUID(),
            issueId: issue.id,
            pageIndex: page.index,
            fileMtimeMs: mtime,
            trimmed,
            panelsJson: JSON.stringify(panels),
            createdAt: Date.now(),
          })
          .onConflictDoUpdate({
            target: [
              pagePanels.issueId,
              pagePanels.pageIndex,
              pagePanels.fileMtimeMs,
              pagePanels.trimmed,
            ],
            set: {
              panelsJson: JSON.stringify(panels),
              createdAt: Date.now(),
            },
          });
      } catch (err) {
        console.warn(`[panels] Failed caching panels for ${key}:`, err);
      }
      return panels;
    })().finally(() => {
      inFlightPanels.delete(key);
    });
    inFlightPanels.set(key, pending);
  }

  const panels = await pending;
  return { panels, cached: false };
}
