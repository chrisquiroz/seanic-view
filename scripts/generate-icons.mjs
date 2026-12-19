import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const repoRoot = path.resolve(__dirname, '..');
const outDir = path.join(repoRoot, 'apps', 'web', 'public', 'icons');

// Reuse sharp already installed in apps/api so no extra native dependency is needed
const apiRequire = createRequire(path.join(repoRoot, 'apps', 'api', 'package.json'));
const sharp = apiRequire('sharp');

/**
 * Crisp vector monogram emblem for Seanic View:
 * - Obsidian slate canvas (#0B0D12) with subtle radial indigo glow
 * - Stylized comic-panel split book emblem in electric indigo (#6366F1 -> #818CF8)
 * - Bold, legible `SV` monogram centered inside the emblem
 * When `maskable` is true, artwork sits inside the safe inner ~72% zone.
 */
function buildIconSvg(size, { maskable = false } = {}) {
  const scale = maskable ? 0.72 : 1;
  const offset = (512 * (1 - scale)) / 2;
  const outerRadius = maskable ? 0 : 112;

  return `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 512 512">
  <defs>
    <radialGradient id="bgGlow" cx="30%" cy="22%" r="78%">
      <stop offset="0%" stop-color="#1E2440" />
      <stop offset="55%" stop-color="#101420" />
      <stop offset="100%" stop-color="#0B0D12" />
    </radialGradient>
    <linearGradient id="accentGrad" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#818CF8" />
      <stop offset="55%" stop-color="#6366F1" />
      <stop offset="100%" stop-color="#4338CA" />
    </linearGradient>
    <linearGradient id="panelStroke" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" stop-color="#A5B4FC" stop-opacity="0.85" />
      <stop offset="100%" stop-color="#4F46E5" stop-opacity="0.5" />
    </linearGradient>
  </defs>

  <rect width="512" height="512" rx="${outerRadius}" fill="url(#bgGlow)" />

  <g transform="translate(${offset}, ${offset}) scale(${scale})">
    <!-- Subtle comic-panel outer border -->
    <rect x="44" y="44" width="424" height="424" rx="84" fill="#141821" stroke="#232938" stroke-width="10" />

    <!-- Comic-panel decorative grid accents (top-left & bottom-right) -->
    <rect x="78" y="78" width="166" height="92" rx="22" fill="#191F2E" stroke="#2D354B" stroke-width="5" />
    <rect x="260" y="78" width="174" height="92" rx="22" fill="url(#accentGrad)" opacity="0.22" stroke="#6366F1" stroke-opacity="0.45" stroke-width="5" />

    <!-- Primary hero panel containing crisp open-book / SV monogram -->
    <rect x="78" y="186" width="356" height="248" rx="34" fill="url(#accentGrad)" stroke="url(#panelStroke)" stroke-width="6" />

    <!-- Crisp subtle book gutter fold line -->
    <line x1="256" y1="202" x2="256" y2="418" stroke="#0B0D12" stroke-opacity="0.18" stroke-width="6" />

    <!-- Bold geometric SV letters -->
    <text
      x="256"
      y="356"
      text-anchor="middle"
      font-family="Segoe UI, Inter, Arial, Helvetica, sans-serif"
      font-size="148"
      font-weight="900"
      letter-spacing="-6"
      fill="#FFFFFF"
    >SV</text>

    <!-- Minimal top-panel page indicator bars -->
    <rect x="108" y="114" width="76" height="14" rx="7" fill="#818CF8" opacity="0.85" />
    <rect x="108" y="138" width="106" height="10" rx="5" fill="#4B5563" opacity="0.7" />
    <circle cx="394" cy="124" r="18" fill="#818CF8" />
  </g>
</svg>`;
}

const TARGETS = [
  { file: 'icon-192.png', size: 192, maskable: false },
  { file: 'icon-512.png', size: 512, maskable: false },
  { file: 'maskable-512.png', size: 512, maskable: true },
  { file: 'apple-touch-icon.png', size: 180, maskable: true },
  { file: 'favicon.png', size: 64, maskable: false },
];

await fs.mkdir(outDir, { recursive: true });

for (const target of TARGETS) {
  const svg = Buffer.from(buildIconSvg(target.size, { maskable: target.maskable }), 'utf8');
  const outPath = path.join(outDir, target.file);
  await sharp(svg, { density: 288 })
    .resize(target.size, target.size)
    .png({ compressionLevel: 9 })
    .toFile(outPath);
  const stat = await fs.stat(outPath);
  console.log(`Generated ${target.file} (${target.size}x${target.size}, ${stat.size} bytes)`);
}
