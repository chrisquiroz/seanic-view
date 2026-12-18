import type { BackdropMode, ReaderPreferences, ScanFilterPreset } from '@seanic-view/shared';

export interface BackdropMeta {
  id: BackdropMode;
  label: string;
  swatch: string;
  bgClass: string;
  hasNightOverlay: boolean;
}

export const BACKDROP_OPTIONS: BackdropMeta[] = [
  { id: 'dark', label: 'Dark', swatch: '#0B0D12', bgClass: 'bg-[#0B0D12]', hasNightOverlay: false },
  { id: 'oled', label: 'OLED Black', swatch: '#000000', bgClass: 'bg-[#000000]', hasNightOverlay: false },
  { id: 'sepia', label: 'Sepia', swatch: '#1C1812', bgClass: 'bg-[#1C1812]', hasNightOverlay: false },
  { id: 'night', label: 'Night Comfort', swatch: '#2A1E12', bgClass: 'bg-[#14100B]', hasNightOverlay: true },
];

export const FILTER_PRESET_OPTIONS: Array<{
  id: ScanFilterPreset;
  label: string;
  description: string;
}> = [
  { id: 'original', label: 'Original', description: 'Unmodified scan colors' },
  { id: 'vintage-crisp', label: 'Vintage Crisp', description: 'De-yellows aged 70s/80s paper' },
  { id: 'high-contrast', label: 'High Contrast', description: 'Punches blacks & faded strips' },
];

export function getBackdropMeta(backdrop: BackdropMode): BackdropMeta {
  return BACKDROP_OPTIONS.find((b) => b.id === backdrop) ?? BACKDROP_OPTIONS[0]!;
}

export function buildImageFilterCss(prefs: ReaderPreferences): string | undefined {
  let baseBrightness = 1;
  let baseContrast = 1;
  let baseSaturation = 1;
  let useDeyellowSvg = false;

  if (prefs.filterPreset === 'vintage-crisp') {
    useDeyellowSvg = true;
    baseBrightness = 1.04;
    baseContrast = 1.14;
    baseSaturation = 1.1;
  } else if (prefs.filterPreset === 'high-contrast') {
    baseBrightness = 1.05;
    baseContrast = 1.3;
    baseSaturation = 1.06;
  }

  const b = Number((baseBrightness * prefs.brightness).toFixed(3));
  const c = Number((baseContrast * prefs.contrast).toFixed(3));
  const s = Number((baseSaturation * prefs.saturation).toFixed(3));

  if (!useDeyellowSvg && b === 1 && c === 1 && s === 1) {
    return undefined;
  }

  const parts: string[] = [];
  if (useDeyellowSvg) parts.push('url(#sv-deyellow)');
  if (b !== 1) parts.push(`brightness(${b})`);
  if (c !== 1) parts.push(`contrast(${c})`);
  if (s !== 1) parts.push(`saturate(${s})`);

  return parts.length > 0 ? parts.join(' ') : undefined;
}

/**
 * Rendered visually hidden without `display: none` or `hidden` so iPhone Safari
 * reliably keeps the SVG `<filter>` definition available to CSS `url(#sv-deyellow)`.
 */
export function ScanFilterSvgDefs() {
  return (
    <svg
      aria-hidden="true"
      focusable="false"
      style={{
        position: 'absolute',
        width: 0,
        height: 0,
        overflow: 'hidden',
        pointerEvents: 'none',
      }}
    >
      <defs>
        <filter id="sv-deyellow" colorInterpolationFilters="sRGB">
          <feColorMatrix
            type="matrix"
            values="1.02 -0.02 -0.02 0 -0.01 -0.01 1.03 -0.01 0 0 -0.04 -0.02 1.14 0 0.02 0 0 0 1 0"
          />
        </filter>
      </defs>
    </svg>
  );
}
