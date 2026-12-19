import { eq } from 'drizzle-orm';
import {
  isWideSpreadDimensions,
  type IssuePageMeta,
  type ManifestPage,
} from '@seanic-view/shared';
import { db } from '../db/index.js';
import { parsePagesJson } from '../db/mappers.js';
import { issues, type IssueRow } from '../db/schema.js';
import { probePageDimensionsForFile } from '../scanner/adapters/index.js';

const inFlightProbes = new Map<string, Promise<IssuePageMeta[]>>();

function toManifestPages(pages: IssuePageMeta[], skippedSet?: Set<number>): ManifestPage[] {
  return pages.map((p) => {
    const width = typeof p.width === 'number' && p.width > 0 ? p.width : null;
    const height = typeof p.height === 'number' && p.height > 0 ? p.height : null;
    return {
      index: p.index,
      name: p.name,
      width,
      height,
      isWideSpread: isWideSpreadDimensions(width, height),
      isSkipped: Boolean(skippedSet?.has(p.index)),
    };
  });
}

export async function getOrProbeManifestPages(
  issueRow: IssueRow,
  skippedSet?: Set<number>
): Promise<ManifestPage[]> {
  const pages = parsePagesJson(issueRow.pagesJson);
  if (pages.length === 0) return [];

  const allHaveDims = pages.every((p) => Boolean(p.width && p.height));
  if (issueRow.dimensionsProbed || allHaveDims) {
    if (allHaveDims && !issueRow.dimensionsProbed) {
      await db
        .update(issues)
        .set({ dimensionsProbed: true })
        .where(eq(issues.id, issueRow.id))
        .catch(() => undefined);
    }
    return toManifestPages(pages, skippedSet);
  }

  let pending = inFlightProbes.get(issueRow.id);
  if (!pending) {
    pending = (async () => {
      try {
        const probed = await probePageDimensionsForFile(issueRow.filePath, pages);
        await db
          .update(issues)
          .set({
            pagesJson: JSON.stringify(probed),
            dimensionsProbed: true,
            updatedAt: Date.now(),
          })
          .where(eq(issues.id, issueRow.id));
        return probed;
      } catch (err) {
        console.warn(`[manifest] Failed probing dimensions for issue ${issueRow.id}:`, err);
        return pages;
      }
    })().finally(() => {
      inFlightProbes.delete(issueRow.id);
    });
    inFlightProbes.set(issueRow.id, pending);
  }

  const resolved = await pending;
  return toManifestPages(resolved, skippedSet);
}
