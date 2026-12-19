import { Loader2 } from 'lucide-react';
import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
  useState,
} from 'react';
import type { ManifestPage, PanelBox } from '@seanic-view/shared';
import { api } from '../../lib/api';

export interface SmartPanelHandle {
  stepNext: () => void;
  stepPrev: () => void;
}

interface GuidedStep {
  kind: 'full' | 'panel';
  panelIndex?: number;
  box: PanelBox;
}

interface SmartPanelViewportProps {
  issueId: string;
  page: ManifestPage;
  totalPages: number;
  nextVisiblePageIndex?: number | null;
  enterFrom: 'start' | 'end';
  showFullFirst: boolean;
  showFullLast: boolean;
  targetWidth: number;
  autoTrim: boolean;
  filterCss?: string;
  resolvePageUrl?: (pageIndex: number, width: number, quality: number, trim: boolean) => string | null;
  resolvePanels?: (pageIndex: number) => Promise<PanelBox[] | null>;
  onPrevPage: () => void;
  onNextPage: () => void;
  onToggleHud: () => void;
  onStepHintChange: (hint: string | null) => void;
}

const FULL_BOX: PanelBox = { x: 0, y: 0, w: 1, h: 1 };
const panelMemoryCache = new Map<string, PanelBox[]>();

function cacheKey(issueId: string, pageIndex: number, trim: boolean): string {
  return `${issueId}:${pageIndex}:${trim ? 1 : 0}`;
}

export const SmartPanelViewport = forwardRef<SmartPanelHandle, SmartPanelViewportProps>(
  function SmartPanelViewport(
    {
      issueId,
      page,
      totalPages,
      nextVisiblePageIndex,
      enterFrom,
      showFullFirst,
      showFullLast,
      targetWidth,
      autoTrim,
      filterCss,
      resolvePageUrl,
      resolvePanels,
      onPrevPage,
      onNextPage,
      onToggleHud,
      onStepHintChange,
    },
    ref
  ) {
    const stageRef = useRef<HTMLDivElement | null>(null);
    const [stageSize, setStageSize] = useState({ w: 1280, h: 800 });
    const [imgDims, setImgDims] = useState<{ w: number; h: number }>({
      w: page.width ?? 1000,
      h: page.height ?? 1500,
    });
    const [imgLoaded, setImgLoaded] = useState(false);

    const key = cacheKey(issueId, page.index, autoTrim);
    const [panels, setPanels] = useState<PanelBox[] | null>(() => panelMemoryCache.get(key) ?? null);
    const [detecting, setDetecting] = useState(() => !panelMemoryCache.has(key));

    const [stepIndex, setStepIndex] = useState(0);
    const [fullOverride, setFullOverride] = useState(false);
    const [animate, setAnimate] = useState(false);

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

    // Reset view cleanly when changing page or trim (non-blocking image render!)
    useEffect(() => {
      setImgLoaded(false);
      setImgDims({ w: page.width ?? 1000, h: page.height ?? 1500 });
      setAnimate(false);
      setFullOverride(false);

      const cached = panelMemoryCache.get(key);
      if (cached) {
        setPanels(cached);
        setDetecting(false);
      } else {
        setPanels(null);
        setDetecting(true);
        let active = true;
        const fetcher = resolvePanels
          ? resolvePanels(page.index).then((p) => p ?? [FULL_BOX])
          : api.reader.getPanels(issueId, page.index, autoTrim).then((res) => res.panels);
        fetcher
          .then((resolved) => {
            panelMemoryCache.set(key, resolved);
            if (active) {
              setPanels(resolved);
              setDetecting(false);
              setAnimate(true);
            }
          })
          .catch(() => {
            if (active) {
              setPanels([FULL_BOX]);
              setDetecting(false);
            }
          });
        return () => {
          active = false;
        };
      }
    }, [issueId, page.index, page.width, page.height, autoTrim, key, resolvePanels]);

    // Prefetch next visible page's panels quietly
    useEffect(() => {
      const nextIdx =
        nextVisiblePageIndex !== undefined ? nextVisiblePageIndex : page.index + 1;
      if (nextIdx === null || nextIdx < 0 || nextIdx >= totalPages) return;
      const nextKey = cacheKey(issueId, nextIdx, autoTrim);
      if (panelMemoryCache.has(nextKey)) return;
      const timer = setTimeout(() => {
        const fetcher = resolvePanels
          ? resolvePanels(nextIdx).then((p) => p ?? [FULL_BOX])
          : api.reader.getPanels(issueId, nextIdx, autoTrim).then((res) => res.panels);
        void fetcher
          .then((resolved) => panelMemoryCache.set(nextKey, resolved))
          .catch(() => undefined);
      }, 250);
      return () => clearTimeout(timer);
    }, [issueId, page.index, nextVisiblePageIndex, totalPages, autoTrim, resolvePanels]);

    const steps = useMemo<GuidedStep[]>(() => {
      if (!panels || panels.length <= 1) {
        return [{ kind: 'full', box: FULL_BOX }];
      }
      const list: GuidedStep[] = [];
      if (showFullFirst) list.push({ kind: 'full', box: FULL_BOX });
      panels.forEach((box, idx) => list.push({ kind: 'panel', panelIndex: idx, box }));
      if (showFullLast) list.push({ kind: 'full', box: FULL_BOX });
      return list.length > 0 ? list : [{ kind: 'full', box: FULL_BOX }];
    }, [panels, showFullFirst, showFullLast]);

    // Initialize starting step once panels arrive for this page
    const initializedForKeyRef = useRef<string | null>(null);
    useEffect(() => {
      if (!panels) {
        setStepIndex(0);
        initializedForKeyRef.current = null;
        return;
      }
      const sig = `${key}:${enterFrom}`;
      if (initializedForKeyRef.current !== sig) {
        initializedForKeyRef.current = sig;
        setStepIndex(enterFrom === 'end' ? Math.max(0, steps.length - 1) : 0);
      } else {
        setStepIndex((prev) => Math.max(0, Math.min(steps.length - 1, prev)));
      }
    }, [panels, key, enterFrom, steps.length]);

    const activeStep: GuidedStep = fullOverride
      ? { kind: 'full', box: FULL_BOX }
      : steps[Math.max(0, Math.min(steps.length - 1, stepIndex))] ?? { kind: 'full', box: FULL_BOX };

    const isMultiPanel = Boolean(panels && panels.length > 1);

    useEffect(() => {
      if (detecting) {
        onStepHintChange('Full Page');
      } else if (!isMultiPanel) {
        onStepHintChange('Full Page');
      } else if (activeStep.kind === 'full') {
        onStepHintChange(`Full · ${panels!.length} panels`);
      } else {
        onStepHintChange(`Panel ${(activeStep.panelIndex ?? 0) + 1} / ${panels!.length}`);
      }
      return () => onStepHintChange(null);
    }, [detecting, isMultiPanel, activeStep, panels, onStepHintChange]);

    const stepNext = useCallback(() => {
      if (fullOverride) {
        setFullOverride(false);
        setAnimate(true);
        return;
      }
      if (stepIndex < steps.length - 1) {
        setAnimate(true);
        setStepIndex((i) => i + 1);
      } else {
        onNextPage();
      }
    }, [fullOverride, stepIndex, steps.length, onNextPage]);

    const stepPrev = useCallback(() => {
      if (fullOverride) {
        setFullOverride(false);
        setAnimate(true);
        return;
      }
      if (stepIndex > 0) {
        setAnimate(true);
        setStepIndex((i) => i - 1);
      } else {
        onPrevPage();
      }
    }, [fullOverride, stepIndex, onPrevPage]);

    useImperativeHandle(ref, () => ({ stepNext, stepPrev }), [stepNext, stepPrev]);

    // Base fit-to-screen image box inside stage
    const baseSize = useMemo(() => {
      const ratio = Math.min(stageSize.w / Math.max(1, imgDims.w), stageSize.h / Math.max(1, imgDims.h));
      return { w: imgDims.w * ratio, h: imgDims.h * ratio };
    }, [stageSize.w, stageSize.h, imgDims.w, imgDims.h]);

    // Camera transform framing the active panel box
    const camera = useMemo(() => {
      if (activeStep.kind === 'full' || !panels || panels.length <= 1) {
        return { scale: 1, tx: 0, ty: 0 };
      }
      const { x, y, w, h } = activeStep.box;
      const bw = Math.max(10, w * baseSize.w);
      const bh = Math.max(10, h * baseSize.h);
      const scale = Math.min((stageSize.w * 0.94) / bw, (stageSize.h * 0.94) / bh, 4.5);
      const clampedScale = Math.max(1, scale);

      const cx = (x + w / 2) * baseSize.w - baseSize.w / 2;
      const cy = (y + h / 2) * baseSize.h - baseSize.h / 2;
      return {
        scale: clampedScale,
        tx: -cx * clampedScale,
        ty: -cy * clampedScale,
      };
    }, [activeStep, panels, baseSize.w, baseSize.h, stageSize.w, stageSize.h]);

    // Pointer gestures: swipe left/right, single-tap edges/center, double-tap panel jump-in/out
    const startRef = useRef<{ x: number; y: number } | null>(null);
    const lastTapRef = useRef<{ time: number; x: number; y: number } | null>(null);
    const tapTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

    useEffect(() => {
      return () => {
        if (tapTimerRef.current) clearTimeout(tapTimerRef.current);
      };
    }, []);

    const handleDoubleTap = (clientX: number, clientY: number) => {
      if (!isMultiPanel || !panels) {
        onToggleHud();
        return;
      }
      setAnimate(true);
      if (activeStep.kind === 'panel') {
        setFullOverride(true);
        return;
      }

      // From full page: find tapped panel (or nearest center) and jump straight into it
      const el = stageRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const imgLeft = rect.left + (rect.width - baseSize.w) / 2;
      const imgTop = rect.top + (rect.height - baseSize.h) / 2;
      const nx = Math.max(0, Math.min(1, (clientX - imgLeft) / Math.max(1, baseSize.w)));
      const ny = Math.max(0, Math.min(1, (clientY - imgTop) / Math.max(1, baseSize.h)));

      let chosenPanelIdx = panels.findIndex(
        (b) => nx >= b.x && nx <= b.x + b.w && ny >= b.y && ny <= b.y + b.h
      );
      if (chosenPanelIdx < 0) {
        let bestDist = Infinity;
        panels.forEach((b, idx) => {
          const dist = Math.hypot(nx - (b.x + b.w / 2), ny - (b.y + b.h / 2));
          if (dist < bestDist) {
            bestDist = dist;
            chosenPanelIdx = idx;
          }
        });
      }

      const targetStep = steps.findIndex(
        (s) => s.kind === 'panel' && s.panelIndex === chosenPanelIdx
      );
      if (targetStep >= 0) {
        setFullOverride(false);
        setStepIndex(targetStep);
      }
    };

    const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      startRef.current = { x: e.clientX, y: e.clientY };
    };

    const handlePointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
      const start = startRef.current;
      startRef.current = null;
      if (!start) return;

      const dx = e.clientX - start.x;
      const dy = e.clientY - start.y;
      if (Math.abs(dx) > 44 && Math.abs(dx) > Math.abs(dy) * 1.35) {
        if (dx < 0) stepNext();
        else stepPrev();
        return;
      }

      if (Math.hypot(dx, dy) > 12) return;

      const now = Date.now();
      const prev = lastTapRef.current;
      if (prev && now - prev.time < 280 && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 36) {
        if (tapTimerRef.current) {
          clearTimeout(tapTimerRef.current);
          tapTimerRef.current = null;
        }
        lastTapRef.current = null;
        handleDoubleTap(e.clientX, e.clientY);
        return;
      }

      lastTapRef.current = { time: now, x: e.clientX, y: e.clientY };
      const rect = e.currentTarget.getBoundingClientRect();
      const relX = (e.clientX - rect.left) / Math.max(1, rect.width);
      tapTimerRef.current = setTimeout(() => {
        tapTimerRef.current = null;
        if (relX < 0.28) stepPrev();
        else if (relX > 0.72) stepNext();
        else onToggleHud();
      }, 240);
    };

    // Use slightly sharper fetch width so zoomed-in comic lettering stays crisp
    const fetchWidth = Math.min(2400, Math.max(targetWidth, 2000));
    const pageUrl = resolvePageUrl
      ? resolvePageUrl(page.index, fetchWidth, 84, autoTrim)
      : api.media.pageUrl(issueId, page.index, fetchWidth, 84, autoTrim);

    return (
      <div
        ref={stageRef}
        onPointerDown={handlePointerDown}
        onPointerUp={handlePointerUp}
        style={{ touchAction: 'none', overscrollBehavior: 'none' }}
        className="relative flex h-full w-full cursor-pointer items-center justify-center overflow-hidden select-none"
      >
        {!imgLoaded && (
          <div className="pointer-events-none absolute inset-0 z-10 flex items-center justify-center">
            <Loader2 className="h-7 w-7 animate-spin text-accent" />
          </div>
        )}

        <div
          style={{
            width: `${baseSize.w}px`,
            height: `${baseSize.h}px`,
            transform: `translate3d(${camera.tx}px, ${camera.ty}px, 0) scale(${camera.scale})`,
            transformOrigin: 'center center',
            transition: animate ? 'transform 380ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none',
            willChange: 'transform',
          }}
          className="relative shrink-0"
        >
          {pageUrl && (
            <img
              key={`${page.index}-${autoTrim ? 1 : 0}`}
              src={pageUrl}
              alt={`Page ${page.index + 1}`}
              draggable={false}
              decoding="async"
              onLoad={(e) => {
                const img = e.currentTarget;
                if (img.naturalWidth > 0 && img.naturalHeight > 0) {
                  setImgDims({ w: img.naturalWidth, h: img.naturalHeight });
                }
                setImgLoaded(true);
              }}
              style={{ filter: filterCss }}
              className={`h-full w-full object-contain transition-opacity duration-150 ${
                imgLoaded ? 'opacity-100' : 'opacity-20'
              }`}
            />
          )}

          {/* Subtle dim mask around non-active panels when zoomed in */}
          {activeStep.kind === 'panel' && isMultiPanel && (
            <div
              className="pointer-events-none absolute inset-0"
              style={{
                background: 'rgba(0, 0, 0, 0.55)',
                clipPath: `polygon(
                  0% 0%, 100% 0%, 100% 100%, 0% 100%,
                  0% ${activeStep.box.y * 100}%,
                  ${activeStep.box.x * 100}% ${activeStep.box.y * 100}%,
                  ${activeStep.box.x * 100}% ${(activeStep.box.y + activeStep.box.h) * 100}%,
                  ${(activeStep.box.x + activeStep.box.w) * 100}% ${(activeStep.box.y + activeStep.box.h) * 100}%,
                  ${(activeStep.box.x + activeStep.box.w) * 100}% ${activeStep.box.y * 100}%,
                  0% ${activeStep.box.y * 100}%
                )`,
              }}
            />
          )}
        </div>
      </div>
    );
  }
);
