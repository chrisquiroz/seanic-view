import { AlertCircle, Loader2 } from 'lucide-react';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FitMode } from '@seanic-view/shared';
import { api } from '../../lib/api';
import type { SpreadSlot } from '../types';

interface FitZoomViewportProps {
  issueId: string;
  slot: SpreadSlot;
  fitMode: FitMode;
  targetWidth: number;
  autoTrim: boolean;
  filterCss?: string;
  resolvePageUrl?: (pageIndex: number, width: number, quality: number, trim: boolean) => string | null;
  onPrev: () => void;
  onNext: () => void;
  onToggleHud: () => void;
}

interface TransformState {
  scale: number;
  x: number;
  y: number;
}

interface LoadedDims {
  w: number;
  h: number;
}

const MIN_SCALE = 1;
const MAX_SCALE = 4.5;
const DOUBLE_TAP_SCALE = 2.25;

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

export function FitZoomViewport({
  issueId,
  slot,
  fitMode,
  targetWidth,
  autoTrim,
  filterCss,
  resolvePageUrl,
  onPrev,
  onNext,
  onToggleHud,
}: FitZoomViewportProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const [stageSize, setStageSize] = useState({ w: 1280, h: 800 });
  const [loadedDims, setLoadedDims] = useState<Record<number, LoadedDims>>({});
  const [failedPages, setFailedPages] = useState<Record<number, boolean>>({});
  const [retryNonce, setRetryNonce] = useState(0);

  const [transform, setTransform] = useState<TransformState>({ scale: 1, x: 0, y: 0 });
  const [animateTransform, setAnimateTransform] = useState(false);
  const transformRef = useRef<TransformState>(transform);
  transformRef.current = transform;

  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const gestureRef = useRef<{
    startX: number;
    startY: number;
    startTx: number;
    startTy: number;
    moved: boolean;
    wasPinch: boolean;
    pinchDist: number;
    pinchScale: number;
    pinchMidX: number;
    pinchMidY: number;
  }>({
    startX: 0,
    startY: 0,
    startTx: 0,
    startTy: 0,
    moved: false,
    wasPinch: false,
    pinchDist: 0,
    pinchScale: 1,
    pinchMidX: 0,
    pinchMidY: 0,
  });

  const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
  const singleTapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => {
      setStageSize({ w: Math.max(1, el.clientWidth), h: Math.max(1, el.clientHeight) });
    };
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // Compute unified base dimensions for the single page or side-by-side spread
  const contentDims = useMemo(() => {
    const raw = slot.pages.map((p) => {
      const loaded = loadedDims[p.index];
      if (loaded) return loaded;
      return { w: p.width ?? 1000, h: p.height ?? 1500 };
    });
    if (raw.length === 1) {
      return raw[0]!;
    }
    // Scale both paired pages to match the taller natural height so spread alignment is exact
    const targetH = Math.max(raw[0]!.h, raw[1]!.h);
    const w0 = raw[0]!.w * (targetH / raw[0]!.h);
    const w1 = raw[1]!.w * (targetH / raw[1]!.h);
    return { w: w0 + w1, h: targetH };
  }, [slot.pages, loadedDims]);

  const baseSize = useMemo(() => {
    const { w: sw, h: sh } = stageSize;
    const { w: cw, h: ch } = contentDims;
    if (cw <= 0 || ch <= 0) return { w: sw, h: sh };

    let ratio = 1;
    if (fitMode === 'screen') {
      ratio = Math.min(sw / cw, sh / ch);
    } else if (fitMode === 'width') {
      ratio = sw / cw;
    } else if (fitMode === 'height') {
      ratio = sh / ch;
    } else {
      ratio = 1;
    }
    return { w: cw * ratio, h: ch * ratio };
  }, [stageSize, contentDims, fitMode]);

  const clampTransform = useCallback(
    (next: TransformState): TransformState => {
      const scale = clamp(next.scale, MIN_SCALE, MAX_SCALE);
      const scaledW = baseSize.w * scale;
      const scaledH = baseSize.h * scale;
      const maxX = Math.max(0, (scaledW - stageSize.w) / 2);
      const maxY = Math.max(0, (scaledH - stageSize.h) / 2);
      return {
        scale,
        x: maxX === 0 ? 0 : clamp(next.x, -maxX, maxX),
        y: maxY === 0 ? 0 : clamp(next.y, -maxY, maxY),
      };
    },
    [baseSize.w, baseSize.h, stageSize.w, stageSize.h]
  );

  // Start at top of tall pages (e.g. Fit-to-Width / Original), centered otherwise
  const defaultTransform = useCallback((): TransformState => {
    const maxY = Math.max(0, (baseSize.h - stageSize.h) / 2);
    const alignTop = (fitMode === 'width' || fitMode === 'original') && maxY > 0;
    return { scale: 1, x: 0, y: alignTop ? maxY : 0 };
  }, [baseSize.h, stageSize.h, fitMode]);

  const slotKey = `${issueId}:${slot.index}:${slot.pages.map((p) => p.index).join('-')}:${fitMode}:${autoTrim ? 1 : 0}`;
  const prevSlotKeyRef = useRef(slotKey);

  // Reset zoom/pan cleanly whenever navigating to a new page/spread or changing fit/trim
  useEffect(() => {
    if (prevSlotKeyRef.current !== slotKey) {
      prevSlotKeyRef.current = slotKey;
      setAnimateTransform(false);
      setTransform(defaultTransform());
      setFailedPages({});
    }
  }, [slotKey, defaultTransform]);

  // Keep pan clamped on window resize without discarding active zoom
  useEffect(() => {
    setTransform((prev) => clampTransform(prev));
  }, [clampTransform]);

  // Re-align initial top offset on Fit-to-Width once image dimensions settle at 1x
  useEffect(() => {
    setLoadedDims({});
  }, [issueId, autoTrim, retryNonce]);

  useEffect(() => {
    return () => {
      if (singleTapTimerRef.current) clearTimeout(singleTapTimerRef.current);
    };
  }, []);

  const zoomAroundPoint = useCallback(
    (clientX: number, clientY: number, nextScaleRaw: number, animate: boolean) => {
      const el = stageRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const px = clientX - rect.left - rect.width / 2;
      const py = clientY - rect.top - rect.height / 2;

      const cur = transformRef.current;
      const nextScale = clamp(nextScaleRaw, MIN_SCALE, MAX_SCALE);
      const factor = nextScale / cur.scale;
      const nextX = px - (px - cur.x) * factor;
      const nextY = py - (py - cur.y) * factor;

      setAnimateTransform(animate);
      setTransform(clampTransform({ scale: nextScale, x: nextX, y: nextY }));
    },
    [clampTransform]
  );

  // Desktop Ctrl+wheel zoom & vertical wheel pan when taller than viewport
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const factor = e.deltaY < 0 ? 1.15 : 1 / 1.15;
        zoomAroundPoint(e.clientX, e.clientY, transformRef.current.scale * factor, false);
        return;
      }

      const cur = transformRef.current;
      const scaledW = baseSize.w * cur.scale;
      const scaledH = baseSize.h * cur.scale;
      if (scaledH > stageSize.h + 2 || scaledW > stageSize.w + 2) {
        e.preventDefault();
        setAnimateTransform(false);
        setTransform(
          clampTransform({
            scale: cur.scale,
            x: cur.x - e.deltaX,
            y: cur.y - e.deltaY,
          })
        );
      }
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [zoomAroundPoint, clampTransform, baseSize.w, baseSize.h, stageSize.w, stageSize.h]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    setAnimateTransform(false);

    const pts = [...pointersRef.current.values()];
    if (pts.length === 1) {
      gestureRef.current = {
        startX: e.clientX,
        startY: e.clientY,
        startTx: transformRef.current.x,
        startTy: transformRef.current.y,
        moved: false,
        wasPinch: false,
        pinchDist: 0,
        pinchScale: transformRef.current.scale,
        pinchMidX: e.clientX,
        pinchMidY: e.clientY,
      };
    } else if (pts.length === 2) {
      const a = pts[0]!;
      const b = pts[1]!;
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2;
      gestureRef.current.wasPinch = true;
      gestureRef.current.moved = true;
      gestureRef.current.pinchDist = Math.max(1, dist);
      gestureRef.current.pinchScale = transformRef.current.scale;
      gestureRef.current.pinchMidX = midX;
      gestureRef.current.pinchMidY = midY;
      gestureRef.current.startTx = transformRef.current.x;
      gestureRef.current.startTy = transformRef.current.y;
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = [...pointersRef.current.values()];
    const g = gestureRef.current;

    if (pts.length === 2) {
      const el = stageRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const a = pts[0]!;
      const b = pts[1]!;
      const dist = Math.hypot(b.x - a.x, b.y - a.y);
      const midX = (a.x + b.x) / 2;
      const midY = (a.y + b.y) / 2;

      const nextScale = clamp(g.pinchScale * (dist / g.pinchDist), MIN_SCALE, MAX_SCALE);
      const factor = nextScale / g.pinchScale;
      const startPx = g.pinchMidX - rect.left - rect.width / 2;
      const startPy = g.pinchMidY - rect.top - rect.height / 2;
      const curPx = midX - rect.left - rect.width / 2;
      const curPy = midY - rect.top - rect.height / 2;

      const nextX = curPx - (startPx - g.startTx) * factor;
      const nextY = curPy - (startPy - g.startTy) * factor;
      setTransform(clampTransform({ scale: nextScale, x: nextX, y: nextY }));
      return;
    }

    if (pts.length === 1 && !g.wasPinch) {
      const dx = e.clientX - g.startX;
      const dy = e.clientY - g.startY;
      if (Math.hypot(dx, dy) > 8) {
        g.moved = true;
      }

      const cur = transformRef.current;
      const canPanX = baseSize.w * cur.scale > stageSize.w + 2;
      const canPanY = baseSize.h * cur.scale > stageSize.h + 2;
      if (cur.scale > 1.02 || canPanX || canPanY) {
        setTransform(
          clampTransform({
            scale: cur.scale,
            x: canPanX ? g.startTx + dx : cur.x,
            y: canPanY ? g.startTy + dy : cur.y,
          })
        );
      }
    }
  };

  const handlePointerEnd = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.delete(e.pointerId);
    const g = gestureRef.current;

    if (pointersRef.current.size === 0) {
      const dx = e.clientX - g.startX;
      const dy = e.clientY - g.startY;
      const cur = transformRef.current;

      if (!g.wasPinch && g.moved) {
        // Horizontal swipe turns page ONLY when at 1x zoom (blocks swipe while zoomed/panning)
        const canPanX = baseSize.w * cur.scale > stageSize.w + 4;
        if (cur.scale <= 1.02 && !canPanX && Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.35) {
          if (dx < 0) onNext();
          else onPrev();
        }
      } else if (!g.wasPinch && !g.moved) {
        const now = Date.now();
        const prevTap = lastTapRef.current;
        if (prevTap && now - prevTap.time < 280 && Math.hypot(e.clientX - prevTap.x, e.clientY - prevTap.y) < 36) {
          // Double-tap zoom toggle
          if (singleTapTimerRef.current) {
            clearTimeout(singleTapTimerRef.current);
            singleTapTimerRef.current = null;
          }
          lastTapRef.current = null;
          if (cur.scale > 1.1) {
            setAnimateTransform(true);
            setTransform(defaultTransform());
          } else {
            zoomAroundPoint(e.clientX, e.clientY, DOUBLE_TAP_SCALE, true);
          }
        } else {
          lastTapRef.current = { time: now, x: e.clientX, y: e.clientY };
          const clickX = e.clientX;
          const rect = e.currentTarget.getBoundingClientRect();
          const relX = (clickX - rect.left) / Math.max(1, rect.width);
          singleTapTimerRef.current = setTimeout(() => {
            singleTapTimerRef.current = null;
            if (transformRef.current.scale <= 1.02) {
              if (relX < 0.28) onPrev();
              else if (relX > 0.72) onNext();
              else onToggleHud();
            } else {
              onToggleHud();
            }
          }, 240);
        }
      }

      if (cur.scale < 1.01) {
        setAnimateTransform(true);
        setTransform(clampTransform({ scale: 1, x: cur.x, y: cur.y }));
      }
    } else if (pointersRef.current.size === 1) {
      // Transition cleanly from 2-finger pinch to 1-finger pan
      const remaining = [...pointersRef.current.values()][0]!;
      g.startX = remaining.x;
      g.startY = remaining.y;
      g.startTx = transformRef.current.x;
      g.startTy = transformRef.current.y;
    }
  };

  const allLoaded = slot.pages.every((p) => Boolean(loadedDims[p.index]) || Boolean(failedPages[p.index]));
  const perPageWidth = slot.isDouble ? Math.min(1400, Math.max(900, Math.round(targetWidth * 0.75))) : targetWidth;
  const isInteractivePan = transform.scale > 1.02 || baseSize.h > stageSize.h + 2 || baseSize.w > stageSize.w + 2;

  return (
    <div
      ref={stageRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerEnd}
      onPointerCancel={handlePointerEnd}
      style={{ touchAction: 'none', overscrollBehavior: 'none' }}
      className={`relative flex h-full w-full items-center justify-center overflow-hidden select-none ${
        isInteractivePan ? 'cursor-grab active:cursor-grabbing' : 'cursor-pointer'
      }`}
    >
      {!allLoaded && (
        <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
          <Loader2 className="h-7 w-7 animate-spin text-accent" />
        </div>
      )}

      <div
        style={{
          width: `${baseSize.w}px`,
          height: `${baseSize.h}px`,
          transform: `translate3d(${transform.x}px, ${transform.y}px, 0) scale(${transform.scale})`,
          transformOrigin: 'center center',
          transition: animateTransform ? 'transform 220ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
          willChange: 'transform',
        }}
        className="flex shrink-0 items-center justify-center"
      >
        {slot.pages.map((page) => {
          const baseUrl = resolvePageUrl
            ? resolvePageUrl(page.index, perPageWidth, 82, autoTrim)
            : api.media.pageUrl(issueId, page.index, perPageWidth, 82, autoTrim);
          const url =
            baseUrl === null
              ? null
              : retryNonce > 0 && !baseUrl.startsWith('blob:')
                ? `${baseUrl}&r=${retryNonce}`
                : baseUrl;
          const failed = failedPages[page.index];
          const isLoaded = Boolean(loadedDims[page.index]);

          if (url === null) {
            return (
              <div
                key={page.index}
                className="flex h-full min-w-[200px] flex-1 items-center justify-center"
              />
            );
          }

          if (failed) {
            return (
              <div
                key={page.index}
                className="flex h-full min-w-[240px] flex-1 flex-col items-center justify-center gap-3 rounded-xl border border-red-500/30 bg-card p-6 text-center"
                onPointerDown={(e) => e.stopPropagation()}
              >
                <AlertCircle className="h-6 w-6 text-red-400" />
                <p className="text-sm text-red-200">Failed to load page {page.index + 1}</p>
                <button
                  type="button"
                  onClick={() => {
                    setFailedPages((prev) => ({ ...prev, [page.index]: false }));
                    setRetryNonce((n) => n + 1);
                  }}
                  className="rounded-lg bg-accent px-3 py-1.5 text-xs font-medium text-accent-fg hover:bg-accent-hover"
                >
                  Retry
                </button>
              </div>
            );
          }

          return (
            <img
              key={`${page.index}-${autoTrim ? 1 : 0}-${retryNonce}`}
              src={url}
              alt={`Page ${page.index + 1}`}
              draggable={false}
              decoding="async"
              onLoad={(e) => {
                const img = e.currentTarget;
                if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                  setLoadedDims((prev) => {
                    const existing = prev[page.index];
                    if (existing && existing.w === img.naturalWidth && existing.h === img.naturalHeight) {
                      return prev;
                    }
                    return { ...prev, [page.index]: { w: img.naturalWidth, h: img.naturalHeight } };
                  });
                }
              }}
              onError={() => setFailedPages((prev) => ({ ...prev, [page.index]: true }))}
              style={{ filter: filterCss }}
              className={`h-full object-contain transition-opacity duration-150 ${
                slot.isDouble ? 'w-auto max-w-[50%]' : 'w-full'
              } ${isLoaded ? 'opacity-100' : 'opacity-20'}`}
            />
          );
        })}
      </div>

      {transform.scale > 1.05 && (
        <div className="pointer-events-none fixed top-16 left-1/2 z-20 -translate-x-1/2 rounded-full bg-obsidian/85 px-2.5 py-0.5 text-[11px] font-semibold tabular-nums text-ink ring-1 ring-line backdrop-blur-sm">
          {Math.round(transform.scale * 100)}%
        </div>
      )}
    </div>
  );
}
