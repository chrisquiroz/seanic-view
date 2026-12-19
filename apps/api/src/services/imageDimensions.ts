import fsp from 'node:fs/promises';
import sharp from 'sharp';

export interface ImageDimensions {
  width: number;
  height: number;
}

function applyExifOrientation(width: number, height: number, orientation?: number): ImageDimensions {
  if (orientation && orientation >= 5 && orientation <= 8) {
    return { width: height, height: width };
  }
  return { width, height };
}

function parseExifOrientation(buf: Buffer, tiffStart: number, end: number): number | undefined {
  if (tiffStart + 8 > end) return undefined;
  const byteOrder = buf.toString('ascii', tiffStart, tiffStart + 2);
  const littleEndian = byteOrder === 'II';
  if (!littleEndian && byteOrder !== 'MM') return undefined;

  const readU16 = (off: number) => (littleEndian ? buf.readUInt16LE(off) : buf.readUInt16BE(off));
  const readU32 = (off: number) => (littleEndian ? buf.readUInt32LE(off) : buf.readUInt32BE(off));

  if (readU16(tiffStart + 2) !== 42) return undefined;
  const ifdOffset = readU32(tiffStart + 4);
  const ifdStart = tiffStart + ifdOffset;
  if (ifdStart + 2 > end) return undefined;

  const entryCount = readU16(ifdStart);
  for (let i = 0; i < entryCount; i += 1) {
    const entry = ifdStart + 2 + i * 12;
    if (entry + 12 > end) break;
    const tag = readU16(entry);
    if (tag === 0x0112) {
      return readU16(entry + 8);
    }
  }
  return undefined;
}

/**
 * Fast binary header reader for PNG, GIF, BMP, WebP, and JPEG (including EXIF orientation).
 * Returns null if the format isn't recognized or the buffer didn't include enough bytes yet.
 */
export function readImageDimensionsFast(buf: Buffer): ImageDimensions | null {
  const len = buf.length;
  if (len < 12) return null;

  // PNG: 89 50 4E 47 0D 0A 1A 0A, IHDR at offset 16..24
  if (
    len >= 24 &&
    buf[0] === 0x89 &&
    buf[1] === 0x50 &&
    buf[2] === 0x4e &&
    buf[3] === 0x47 &&
    buf[4] === 0x0d &&
    buf[5] === 0x0a &&
    buf[6] === 0x1a &&
    buf[7] === 0x0a
  ) {
    const width = buf.readUInt32BE(16);
    const height = buf.readUInt32BE(20);
    return width > 0 && height > 0 ? { width, height } : null;
  }

  // GIF87a / GIF89a
  if (buf[0] === 0x47 && buf[1] === 0x49 && buf[2] === 0x46 && buf[3] === 0x38) {
    const width = buf.readUInt16LE(6);
    const height = buf.readUInt16LE(8);
    return width > 0 && height > 0 ? { width, height } : null;
  }

  // BMP
  if (len >= 26 && buf[0] === 0x42 && buf[1] === 0x4d) {
    const dibSize = buf.readUInt32LE(14);
    if (dibSize >= 40) {
      const width = Math.abs(buf.readInt32LE(18));
      const height = Math.abs(buf.readInt32LE(22));
      return width > 0 && height > 0 ? { width, height } : null;
    }
    if (dibSize === 12) {
      const width = buf.readUInt16LE(18);
      const height = buf.readUInt16LE(20);
      return width > 0 && height > 0 ? { width, height } : null;
    }
  }

  // WebP: RIFF....WEBP
  if (
    len >= 30 &&
    buf.toString('ascii', 0, 4) === 'RIFF' &&
    buf.toString('ascii', 8, 12) === 'WEBP'
  ) {
    const chunk = buf.toString('ascii', 12, 16);
    if (chunk === 'VP8X') {
      const width = 1 + (buf[24]! | (buf[25]! << 8) | (buf[26]! << 16));
      const height = 1 + (buf[27]! | (buf[28]! << 8) | (buf[29]! << 16));
      return { width, height };
    }
    if (chunk === 'VP8 ' && buf[23] === 0x9d && buf[24] === 0x01 && buf[25] === 0x2a) {
      const width = buf.readUInt16LE(26) & 0x3fff;
      const height = buf.readUInt16LE(28) & 0x3fff;
      return width > 0 && height > 0 ? { width, height } : null;
    }
    if (chunk === 'VP8L' && buf[20] === 0x2f) {
      const bits = buf.readUInt32LE(21);
      const width = (bits & 0x3fff) + 1;
      const height = ((bits >>> 14) & 0x3fff) + 1;
      return { width, height };
    }
  }

  // JPEG: FF D8
  if (buf[0] === 0xff && buf[1] === 0xd8) {
    let offset = 2;
    let orientation: number | undefined;
    while (offset + 4 <= len) {
      while (offset < len && buf[offset] !== 0xff) offset += 1;
      while (offset < len && buf[offset] === 0xff) offset += 1;
      if (offset >= len) break;

      const marker = buf[offset]!;
      offset += 1;

      if (marker === 0xd9 || marker === 0xda) break; // EOI / SOS
      if (marker >= 0xd0 && marker <= 0xd8) continue; // standalone restart/SOI

      if (offset + 2 > len) return null;
      const segmentLen = buf.readUInt16BE(offset);
      if (segmentLen < 2) return null;
      if (offset + segmentLen > len) return null;

      // APP1 EXIF
      if (
        marker === 0xe1 &&
        segmentLen >= 16 &&
        buf.toString('ascii', offset + 2, offset + 8) === 'Exif\0\0'
      ) {
        orientation = parseExifOrientation(buf, offset + 8, offset + segmentLen);
      }

      // SOF markers (skipping DHT 0xC4, JPG 0xC8, DAC 0xCC)
      const isSof =
        marker >= 0xc0 &&
        marker <= 0xcf &&
        marker !== 0xc4 &&
        marker !== 0xc8 &&
        marker !== 0xcc;
      if (isSof && segmentLen >= 9) {
        const height = buf.readUInt16BE(offset + 3);
        const width = buf.readUInt16BE(offset + 5);
        if (width > 0 && height > 0) {
          return applyExifOrientation(width, height, orientation);
        }
        return null;
      }

      offset += segmentLen;
    }
  }

  return null;
}

export async function readImageDimensionsWithFallback(buf: Buffer): Promise<ImageDimensions | null> {
  const fast = readImageDimensionsFast(buf);
  if (fast) return fast;

  try {
    const meta = await sharp(buf, { limitInputPixels: 268402689 * 2, failOn: 'none' }).metadata();
    if (meta.width && meta.height) {
      return applyExifOrientation(meta.width, meta.height, meta.orientation);
    }
  } catch {
    // Ignore corrupt or unsupported image bytes
  }
  return null;
}

export async function probeDiskImageDimensions(filePath: string): Promise<ImageDimensions | null> {
  try {
    const handle = await fsp.open(filePath, 'r');
    try {
      const header = Buffer.alloc(128 * 1024);
      const { bytesRead } = await handle.read(header, 0, header.length, 0);
      const fast = readImageDimensionsFast(header.subarray(0, bytesRead));
      if (fast) return fast;
    } finally {
      await handle.close();
    }

    const meta = await sharp(filePath, { limitInputPixels: 268402689 * 2, failOn: 'none' }).metadata();
    if (meta.width && meta.height) {
      return applyExifOrientation(meta.width, meta.height, meta.orientation);
    }
  } catch {
    // Ignore corrupt or unsupported image bytes
  }
  return null;
}
