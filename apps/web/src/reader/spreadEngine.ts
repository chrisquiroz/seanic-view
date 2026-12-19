import type { ManifestPage, MediaType, SpreadMode } from '@seanic-view/shared';
import type { EffectiveSpreadState, SpreadSlot } from './types';

export function resolveEffectiveDoublePage(
  spreadMode: SpreadMode,
  mediaType: MediaType,
  viewportWidth: number,
  viewportHeight: number
): EffectiveSpreadState {
  const isNarrowOrPortraitPhone =
    viewportWidth < 768 || (viewportWidth < 900 && viewportHeight > viewportWidth);

  if (isNarrowOrPortraitPhone) {
    return { enabled: false, forcedSingle: spreadMode === 'double' };
  }
  if (spreadMode === 'single') {
    return { enabled: false, forcedSingle: false };
  }
  if (spreadMode === 'double') {
    return { enabled: true, forcedSingle: false };
  }
  // Auto default: magazines open in double-page spread on desktop >= 1024px
  return {
    enabled: mediaType === 'MAGAZINE' && viewportWidth >= 1024,
    forcedSingle: false,
  };
}

export function buildReadingSpreads(
  pages: ManifestPage[],
  isDoublePage: boolean,
  offsetCover: boolean
): SpreadSlot[] {
  if (pages.length === 0) return [];

  if (!isDoublePage) {
    return pages.map((page, index) => ({
      index,
      pages: [page],
      isDouble: false,
    }));
  }

  const slots: SpreadSlot[] = [];
  let i = 0;

  if (!offsetCover && i < pages.length) {
    slots.push({ index: slots.length, pages: [pages[0]!], isDouble: false });
    i = 1;
  }

  while (i < pages.length) {
    const current = pages[i]!;
    if (current.isWideSpread) {
      slots.push({ index: slots.length, pages: [current], isDouble: false });
      i += 1;
      continue;
    }

    const next = pages[i + 1];
    if (next && !next.isWideSpread) {
      slots.push({ index: slots.length, pages: [current, next], isDouble: true });
      i += 2;
      continue;
    }

    slots.push({ index: slots.length, pages: [current], isDouble: false });
    i += 1;
  }

  return slots;
}

export function findSpreadIndexForPage(slots: SpreadSlot[], pageIndex: number): number {
  if (slots.length === 0) return 0;
  const found = slots.findIndex((slot) => slot.pages.some((p) => p.index === pageIndex));
  if (found >= 0) return found;
  const after = slots.findIndex((slot) => slot.pages.some((p) => p.index > pageIndex));
  if (after >= 0) return after;
  return slots.length - 1;
}

export function getHighestPageIndex(slot: SpreadSlot | undefined): number {
  if (!slot || slot.pages.length === 0) return 0;
  return slot.pages[slot.pages.length - 1]!.index;
}

export function formatSpreadLabel(
  slot: SpreadSlot | undefined,
  totalPages: number,
  visiblePosByIndex?: Map<number, number>
): string {
  if (!slot || slot.pages.length === 0 || totalPages === 0) return '0 / 0';
  const displayNum = (rawIdx: number) => {
    const pos = visiblePosByIndex?.get(rawIdx);
    return (pos !== undefined ? pos : rawIdx) + 1;
  };
  if (slot.pages.length === 2) {
    return `${displayNum(slot.pages[0]!.index)}–${displayNum(slot.pages[1]!.index)} / ${totalPages}`;
  }
  return `${displayNum(slot.pages[0]!.index)} / ${totalPages}`;
}
