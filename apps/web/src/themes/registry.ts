import type { ThemeId } from '@seanic-view/shared';
import type { ThemeDefinition } from './types';

export const THEME_STORAGE_KEY = 'seanic-view-theme';
export const DEFAULT_THEME_ID: ThemeId = 'modern-dark';

/**
 * Modular theme registry. To add a new theme:
 * 1. Add its ID to `THEME_IDS` in `packages/shared/src/schemas.ts` (and `apps/api/src/db/schema.ts`).
 * 2. Append one `ThemeDefinition` entry here.
 * 3. Add a matching `[data-theme="<id>"]` CSS block in `themes.css`.
 * 4. Add its `[themeColor, isLight]` entry to the inline boot script in `apps/web/index.html`.
 */
export const THEMES: readonly ThemeDefinition[] = [
  {
    id: 'modern-dark',
    name: 'Modern Dark',
    tagline: 'Default · Obsidian Slate',
    description: 'Clean obsidian canvas, crisp slate cards, and electric indigo highlights for distraction-free browsing.',
    isLight: false,
    themeColor: '#0b0d12',
    swatches: {
      bg: '#0b0d12',
      surface: '#141821',
      surfaceElevated: '#181d28',
      border: '#232938',
      text: '#f3f4f6',
      textMuted: '#9ca3af',
      accent: '#6366f1',
      accentFg: '#ffffff',
      secondary: '#818cf8',
    },
    cardStyle: 'default',
  },
  {
    id: 'tmnt',
    name: 'Sewer Ooze',
    tagline: 'TMNT · Mutagen Neon',
    description: 'Deep sewer-slate charcoal lit with mutagen-ooze green accents and subtle four-bandana color chips.',
    isLight: false,
    themeColor: '#0c120e',
    swatches: {
      bg: '#0c120e',
      surface: '#131e17',
      surfaceElevated: '#17261d',
      border: '#213528',
      text: '#ecfdf5',
      textMuted: '#9cb8a6',
      accent: '#22c55e',
      accentFg: '#051b0b',
      secondary: '#39ff14',
    },
    chips: ['#3b82f6', '#ef4444', '#a855f7', '#f97316'],
    cardStyle: 'default',
  },
  {
    id: 'superman',
    name: 'Fortress Navy',
    tagline: 'Superman · Heroic Classic',
    description: 'Midnight Fortress navy with Kryptonian royal blue surfaces, crimson action buttons, and emblem gold highlights.',
    isLight: false,
    themeColor: '#0a1024',
    swatches: {
      bg: '#0a1024',
      surface: '#121c3a',
      surfaceElevated: '#17244a',
      border: '#223366',
      text: '#f1f5f9',
      textMuted: '#a5b4d4',
      accent: '#dc2626',
      accentFg: '#ffffff',
      secondary: '#2563eb',
      highlight: '#facc15',
    },
    chips: ['#2563eb', '#dc2626', '#facc15'],
    cardStyle: 'default',
  },
  {
    id: 'spider-man',
    name: 'Web-Slinger',
    tagline: 'Spider-Man · Crimson & Blue',
    description: 'Web-black surfaces accented with vibrant suit crimson, electric spider-blue, and a subtle halftone header.',
    isLight: false,
    themeColor: '#0d0c10',
    swatches: {
      bg: '#0d0c10',
      surface: '#18141d',
      surfaceElevated: '#201a27',
      border: '#2c2436',
      text: '#f5f3f7',
      textMuted: '#ada5b8',
      accent: '#e11d48',
      accentFg: '#ffffff',
      secondary: '#38bdf8',
    },
    chips: ['#e11d48', '#38bdf8'],
    cardStyle: 'default',
  },
  {
    id: 'xmen-90s',
    name: '90s Mutant Gold',
    tagline: 'X-Men ’90s · Comic Panel',
    description: 'Classic Jim Lee royal navy, Wolverine canary-gold highlights, crimson alerts, and bold comic-panel card borders.',
    isLight: false,
    themeColor: '#0b1633',
    swatches: {
      bg: '#0b1633',
      surface: '#13234d',
      surfaceElevated: '#192e63',
      border: '#284285',
      text: '#f8fafc',
      textMuted: '#b0c0e0',
      accent: '#facc15',
      accentFg: '#0b1633',
      secondary: '#dc2626',
      highlight: '#facc15',
    },
    chips: ['#facc15', '#2563eb', '#dc2626'],
    cardStyle: 'comic-panel',
  },
  {
    id: 'sunday-funnies',
    name: 'Sunday Funnies',
    tagline: 'Light · Vintage Newsprint',
    description: 'Warm newsprint cream, crisp comic-ink borders, and classic CMYK accents — built for Calvin & Hobbes and Archie.',
    isLight: true,
    themeColor: '#f6f1e3',
    swatches: {
      bg: '#f6f1e3',
      surface: '#fffdf7',
      surfaceElevated: '#e5dcc8',
      border: '#2a2724',
      text: '#1a1917',
      textMuted: '#4b463f',
      accent: '#c81e3a',
      accentFg: '#ffffff',
      secondary: '#0284c7',
      highlight: '#d97706',
    },
    chips: ['#00a8e8', '#e6007e', '#ffd500', '#1a1917'],
    cardStyle: 'newsprint',
  },
  {
    id: 'gotham-noir',
    name: 'Gotham Noir',
    tagline: 'Batman · Midnight Vigilante',
    description: 'Pitch-black rain-slicked slate, sharp steel hairlines, bone-white type, and Bat-Signal amber-gold highlights.',
    isLight: false,
    themeColor: '#07080b',
    swatches: {
      bg: '#07080b',
      surface: '#101218',
      surfaceElevated: '#151821',
      border: '#1f2430',
      text: '#f4f4f0',
      textMuted: '#9ea3b0',
      accent: '#f59e0b',
      accentFg: '#09090b',
      secondary: '#94a3b8',
      highlight: '#fbbf24',
    },
    chips: ['#f59e0b', '#94a3b8'],
    cardStyle: 'default',
  },
  {
    id: 'stark-hud',
    name: 'Stark HUD',
    tagline: 'Avengers · Titanium & Arc',
    description: 'Brushed graphite-titanium panels paired with armor crimson actions and arc-reactor cyan telemetry accents.',
    isLight: false,
    themeColor: '#0a0d11',
    swatches: {
      bg: '#0a0d11',
      surface: '#131820',
      surfaceElevated: '#181f2a',
      border: '#26303d',
      text: '#eef2f7',
      textMuted: '#98a6b8',
      accent: '#dc2626',
      accentFg: '#ffffff',
      secondary: '#06b6d4',
      highlight: '#22d3ee',
    },
    chips: ['#dc2626', '#06b6d4'],
    cardStyle: 'default',
  },
  {
    id: 'power-play',
    name: "Power Play '91",
    tagline: 'Nintendo Power · 90s Print Zine',
    description: 'Matte console charcoal with iconic Nintendo red controls and classic SNES violet-indigo secondary accents.',
    isLight: false,
    themeColor: '#121216',
    swatches: {
      bg: '#121216',
      surface: '#1b1b22',
      surfaceElevated: '#22222c',
      border: '#2f2f3d',
      text: '#f3f3f6',
      textMuted: '#a6a6b8',
      accent: '#e60012',
      accentFg: '#ffffff',
      secondary: '#7c6cf6',
      highlight: '#9d90ff',
    },
    chips: ['#e60012', '#7c6cf6'],
    cardStyle: 'default',
  },
] as const;

export const THEME_MAP: Record<ThemeId, ThemeDefinition> = Object.fromEntries(
  THEMES.map((t) => [t.id, t])
) as Record<ThemeId, ThemeDefinition>;

export function isValidThemeId(value: unknown): value is ThemeId {
  return typeof value === 'string' && Object.prototype.hasOwnProperty.call(THEME_MAP, value);
}

export function getThemeDefinition(id: ThemeId | string | null | undefined): ThemeDefinition {
  if (isValidThemeId(id)) {
    return THEME_MAP[id];
  }
  return THEME_MAP[DEFAULT_THEME_ID];
}

export function getStoredThemeId(): ThemeId {
  if (typeof window === 'undefined') return DEFAULT_THEME_ID;
  try {
    const raw = window.localStorage.getItem(THEME_STORAGE_KEY);
    return isValidThemeId(raw) ? raw : DEFAULT_THEME_ID;
  } catch {
    return DEFAULT_THEME_ID;
  }
}

export function applyThemeToDocument(themeId: ThemeId | string, persist = true): ThemeDefinition {
  const def = getThemeDefinition(themeId);
  if (typeof document !== 'undefined') {
    const root = document.documentElement;
    root.setAttribute('data-theme', def.id);
    root.setAttribute('data-theme-mode', def.isLight ? 'light' : 'dark');
    root.classList.toggle('dark', !def.isLight);
    root.style.colorScheme = def.isLight ? 'light' : 'dark';

    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', def.themeColor);
    }
  }

  if (persist && typeof window !== 'undefined') {
    try {
      window.localStorage.setItem(THEME_STORAGE_KEY, def.id);
    } catch {
      // Ignore storage quota / private-mode errors
    }
  }

  return def;
}
