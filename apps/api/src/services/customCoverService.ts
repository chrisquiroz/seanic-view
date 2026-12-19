import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import type { Request } from 'express';
import sharp from 'sharp';
import { customCoversCacheDir, ensureRuntimeDirs } from '../config.js';
import { HttpError } from '../utils/http.js';

export const MAX_CUSTOM_COVER_BYTES = 8 * 1024 * 1024; // 8 MB

export function normalizeFranchiseKey(name: string): string {
  return name.trim().toLowerCase();
}

export function hashFranchiseKey(franchiseKey: string): string {
  return crypto.createHash('sha256').update(franchiseKey).digest('hex').slice(0, 16);
}

function isSupportedImageMagic(buf: Buffer): boolean {
  if (buf.length < 12) return false;
  // JPEG: FF D8 FF
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return true;
  // PNG: 89 50 4E 47 0D 0A 1A 0A
  if (
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    return true;
  }
  // WebP: RIFF....WEBP
  if (
    buf.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buf.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return true;
  }
  return false;
}

export function extractUploadedImageBuffer(req: Request): Buffer {
  let raw: Buffer;

  if (Buffer.isBuffer(req.body)) {
    raw = req.body;
  } else if (typeof req.body === 'object' && req.body !== null && typeof (req.body as Record<string, unknown>).dataUrl === 'string') {
    const dataUrl = ((req.body as Record<string, unknown>).dataUrl as string).trim();
    const match = /^data:image\/(?:jpeg|jpg|png|webp);base64,([A-Za-z0-9+/=\s]+)$/i.exec(dataUrl);
    if (!match) {
      throw new HttpError(400, 'Invalid image data URL. Upload a JPEG, PNG, or WebP image.');
    }
    const base64Body = match[1]!.replace(/\s+/g, '');
    // Quick pre-decode upper-bound size check
    const approxBytes = Math.floor((base64Body.length * 3) / 4);
    if (approxBytes > MAX_CUSTOM_COVER_BYTES + 64) {
      throw new HttpError(413, 'Cover image exceeds the 8 MB upload limit');
    }
    raw = Buffer.from(base64Body, 'base64');
  } else {
    throw new HttpError(400, 'Expected an image upload (raw image/* or JSON { dataUrl })');
  }

  if (raw.length === 0) {
    throw new HttpError(400, 'Uploaded image is empty');
  }
  if (raw.length > MAX_CUSTOM_COVER_BYTES) {
    throw new HttpError(413, 'Cover image exceeds the 8 MB upload limit');
  }
  if (!isSupportedImageMagic(raw)) {
    throw new HttpError(400, 'Unsupported image format. Please upload a JPEG, PNG, or WebP file.');
  }

  return raw;
}

export async function processCustomCoverToWebp(inputBuf: Buffer): Promise<Buffer> {
  try {
    return await sharp(inputBuf, { failOn: 'none', limitInputPixels: 40_000_000 })
      .rotate()
      .resize({ width: 600, withoutEnlargement: true })
      .webp({ quality: 85, effort: 4 })
      .toBuffer();
  } catch (err) {
    throw new HttpError(400, `Could not decode image file: ${(err as Error).message}`);
  }
}

export async function saveCustomCoverFile(
  prefix: string,
  webpBuffer: Buffer
): Promise<{ fileName: string; timestamp: number }> {
  ensureRuntimeDirs();
  const timestamp = Date.now();
  const safePrefix = prefix.replace(/[^a-zA-Z0-9_-]/g, '_');
  const fileName = `${safePrefix}_${timestamp}.webp`;
  const targetPath = path.join(customCoversCacheDir, fileName);
  const tmpPath = `${targetPath}.${crypto.randomBytes(4).toString('hex')}.tmp`;

  await fs.writeFile(tmpPath, webpBuffer);
  await fs.rename(tmpPath, targetPath);

  return { fileName, timestamp };
}

export async function deleteCustomCoverFile(fileName: string | null | undefined): Promise<void> {
  if (!fileName) return;
  const safeName = path.basename(fileName);
  if (!safeName || safeName !== fileName) return;
  const targetPath = path.join(customCoversCacheDir, safeName);
  await fs.unlink(targetPath).catch(() => undefined);
}

export async function readCustomCoverFile(
  fileName: string
): Promise<{ buffer: Buffer; etag: string } | null> {
  const safeName = path.basename(fileName);
  if (!safeName || safeName !== fileName) return null;
  const targetPath = path.join(customCoversCacheDir, safeName);
  try {
    const [buffer, stat] = await Promise.all([fs.readFile(targetPath), fs.stat(targetPath)]);
    const etag = `"cc-${safeName}-${stat.size}-${Math.trunc(stat.mtimeMs)}"`;
    return { buffer, etag };
  } catch {
    return null;
  }
}
