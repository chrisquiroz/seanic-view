import type { ManifestPage } from '@seanic-view/shared';

export interface SpreadSlot {
  index: number;
  pages: ManifestPage[];
  isDouble: boolean;
}

export interface EffectiveSpreadState {
  enabled: boolean;
  forcedSingle: boolean;
}
