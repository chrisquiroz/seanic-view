import type { ThemeId } from '@seanic-view/shared';

export interface ThemeSwatches {
  bg: string;
  surface: string;
  surfaceElevated: string;
  border: string;
  text: string;
  textMuted: string;
  accent: string;
  accentFg: string;
  secondary: string;
  highlight?: string;
}

export interface ThemeDefinition {
  id: ThemeId;
  name: string;
  tagline: string;
  material: string;
  description: string;
  isLight: boolean;
  themeColor: string;
  swatches: ThemeSwatches;
  /** Optional multi-color accent chips (e.g., TMNT bandanas or Sunday Funnies CMYK) */
  chips?: string[];
  cardStyle?: 'default' | 'comic-panel' | 'newsprint';
}
