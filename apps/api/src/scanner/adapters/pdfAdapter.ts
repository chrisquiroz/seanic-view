import fs from 'node:fs/promises';
import * as mupdf from 'mupdf';
import type { IssuePageMeta } from '@seanic-view/shared';
import type {
  ComicContainerAdapter,
  ContainerInspectResult,
  ExtractedPage,
  ExtractPageOptions,
} from './types.js';

const DEFAULT_TARGET_WIDTH = 1600;
const MIN_RENDER_SCALE = 0.5;
const MAX_RENDER_SCALE = 4.0;
const MAX_RENDER_DIMENSION_PX = 8192;

function computeRenderScale(boundsWidth: number, boundsHeight: number, targetWidth: number): number {
  if (!Number.isFinite(boundsWidth) || boundsWidth <= 0) {
    return 1.0;
  }
  let scale = targetWidth / boundsWidth;
  scale = Math.max(MIN_RENDER_SCALE, Math.min(MAX_RENDER_SCALE, scale));

  // Protect WASM heap against unusually large poster/banner PDF pages
  if (boundsWidth * scale > MAX_RENDER_DIMENSION_PX) {
    scale = MAX_RENDER_DIMENSION_PX / boundsWidth;
  }
  if (Number.isFinite(boundsHeight) && boundsHeight > 0 && boundsHeight * scale > MAX_RENDER_DIMENSION_PX) {
    scale = Math.min(scale, MAX_RENDER_DIMENSION_PX / boundsHeight);
  }

  return Math.max(0.1, scale);
}

export class PdfAdapter implements ComicContainerAdapter {
  public readonly format = 'pdf' as const;

  public async inspect(filePath: string): Promise<ContainerInspectResult> {
    let fileData: Buffer | null = await fs.readFile(filePath);
    const doc = mupdf.Document.openDocument(fileData, 'application/pdf');
    // Release the Node Buffer immediately once MuPDF copies it into WASM memory
    fileData = null;
    try {
      if (doc.needsPassword()) {
        throw new Error('PDF is password-protected');
      }

      const pageCount = doc.countPages();
      const pages: IssuePageMeta[] = [];

      for (let i = 0; i < pageCount; i += 1) {
        const page = doc.loadPage(i);
        try {
          const [x0, y0, x1, y1] = page.getBounds();
          const width = Math.round(Math.max(0, x1 - x0));
          const height = Math.round(Math.max(0, y1 - y0));
          const meta: IssuePageMeta = {
            index: i,
            name: `page-${String(i + 1).padStart(4, '0')}.pdf`,
          };
          if (width > 0) meta.width = width;
          if (height > 0) meta.height = height;
          pages.push(meta);
        } finally {
          page.destroy();
        }
      }

      return {
        format: 'pdf',
        pages,
        comicInfoXml: null,
      };
    } finally {
      doc.destroy();
    }
  }

  public async extractPage(
    filePath: string,
    pageMeta: IssuePageMeta,
    options?: ExtractPageOptions
  ): Promise<ExtractedPage> {
    const targetWidth =
      options?.targetWidth && options.targetWidth > 0 ? options.targetWidth : DEFAULT_TARGET_WIDTH;

    let fileData: Buffer | null = await fs.readFile(filePath);
    const doc = mupdf.Document.openDocument(fileData, 'application/pdf');
    // Release the Node Buffer immediately once MuPDF copies it into WASM memory
    fileData = null;
    try {
      if (doc.needsPassword()) {
        throw new Error('PDF is password-protected');
      }

      const pageCount = doc.countPages();
      if (pageMeta.index < 0 || pageMeta.index >= pageCount) {
        throw new Error(`PDF page index ${pageMeta.index} out of range (0..${Math.max(0, pageCount - 1)})`);
      }

      const page = doc.loadPage(pageMeta.index);
      try {
        const [x0, y0, x1, y1] = page.getBounds();
        const boundsWidth = x1 - x0;
        const boundsHeight = y1 - y0;
        const scale = computeRenderScale(boundsWidth, boundsHeight, targetWidth);
        const matrix = mupdf.Matrix.scale(scale, scale);
        const pixmap = page.toPixmap(matrix, mupdf.ColorSpace.DeviceRGB, false, true);
        try {
          const width = pixmap.getWidth();
          const height = pixmap.getHeight();
          const channels = pixmap.getNumberOfComponents();
          const stride = pixmap.getStride();

          if ((channels === 3 || channels === 4) && stride === width * channels) {
            const pixels = pixmap.getPixels();
            // Copy out of WASM linear memory before destroying pixmap
            return {
              buffer: Buffer.from(pixels),
              isEncodedImage: false,
              rawWidth: width,
              rawHeight: height,
              rawChannels: channels,
            };
          }

          const png = pixmap.asPNG();
          return {
            buffer: Buffer.from(png),
            isEncodedImage: true,
          };
        } finally {
          pixmap.destroy();
        }
      } finally {
        page.destroy();
      }
    } finally {
      doc.destroy();
    }
  }

  public async extractPagesBatch(
    filePath: string,
    pages: IssuePageMeta[],
    options?: ExtractPageOptions
  ): Promise<Map<number, ExtractedPage>> {
    const out = new Map<number, ExtractedPage>();
    if (pages.length === 0) return out;
    if (pages.length === 1) {
      out.set(pages[0]!.index, await this.extractPage(filePath, pages[0]!, options));
      return out;
    }

    const targetWidth =
      options?.targetWidth && options.targetWidth > 0 ? options.targetWidth : DEFAULT_TARGET_WIDTH;

    let fileData: Buffer | null = await fs.readFile(filePath);
    const doc = mupdf.Document.openDocument(fileData, 'application/pdf');
    fileData = null;
    try {
      if (doc.needsPassword()) {
        throw new Error('PDF is password-protected');
      }
      const pageCount = doc.countPages();
      for (const pageMeta of pages) {
        if (pageMeta.index < 0 || pageMeta.index >= pageCount) continue;
        const page = doc.loadPage(pageMeta.index);
        try {
          const [x0, y0, x1, y1] = page.getBounds();
          const scale = computeRenderScale(x1 - x0, y1 - y0, targetWidth);
          const pixmap = page.toPixmap(mupdf.Matrix.scale(scale, scale), mupdf.ColorSpace.DeviceRGB, false, true);
          try {
            const width = pixmap.getWidth();
            const height = pixmap.getHeight();
            const channels = pixmap.getNumberOfComponents();
            const stride = pixmap.getStride();
            if ((channels === 3 || channels === 4) && stride === width * channels) {
              out.set(pageMeta.index, {
                buffer: Buffer.from(pixmap.getPixels()),
                isEncodedImage: false,
                rawWidth: width,
                rawHeight: height,
                rawChannels: channels,
              });
            } else {
              out.set(pageMeta.index, {
                buffer: Buffer.from(pixmap.asPNG()),
                isEncodedImage: true,
              });
            }
          } finally {
            pixmap.destroy();
          }
        } finally {
          page.destroy();
        }
      }
      return out;
    } finally {
      doc.destroy();
    }
  }

  public async probePageDimensions(filePath: string, pages: IssuePageMeta[]): Promise<IssuePageMeta[]> {
    if (pages.length === 0 || pages.every((p) => p.width && p.height)) {
      return pages;
    }
    const inspected = await this.inspect(filePath);
    const byIndex = new Map(inspected.pages.map((p) => [p.index, p]));
    return pages.map((page) => {
      if (page.width && page.height) return page;
      const found = byIndex.get(page.index);
      return found?.width && found?.height ? { ...page, width: found.width, height: found.height } : page;
    });
  }
}
