import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import { Moon, Sun } from 'lucide-react';
import type { MarathonPb, RunActivity, ThemeMode } from '../types/run';
import type { MonthlyBucket, SeasonStats } from '../utils/storyInsights';
import {
  RUN_TYPE_LABEL_ZH,
  formatPace,
  projectGpsToSvgPath,
} from '../utils/format';
import type {
  PhysicsFrame,
  PlateRect,
  StagePhysicsEngine,
} from '../physics/stagePhysics';
import { MotionMark } from './MotionMark';
import { IdentityHighlightCard } from './IdentityHighlightCard';
import type { PhysicsDebugOverlayHandle } from './PhysicsDebugOverlay';
import { PromoPlate } from './plates/PromoPlate';
import { ClimbPlate } from './plates/ClimbPlate';
import { HeroPlate } from './plates/HeroPlate';
import { MotionPlate } from './plates/MotionPlate';
import { MonthlyMileagePlate } from './plates/MonthlyMileagePlate';
import { RunTicketPlate } from './plates/RunTicketPlate';
import { MarathonPbPlate } from './plates/MarathonPbPlate';

const DESKTOP_STAGE_MIN_WIDTH = 1100;
const TABLET_MIN_WIDTH = 640;
const PHONE_BODY_SCALE = 0.66;
const TABLET_BODY_SCALE = 0.74;
const DESKTOP_BODY_SCALE = 1.0;
const MOBILE_TOP_WALL_Y = 68;
const MOBILE_BOTTOM_FLOOR_OFFSET = 12;
const DESKTOP_BOTTOM_FLOOR_OFFSET = 2;
const VIEWPORT_CHAMBER_MARGIN_Y = 120;
const WIDTH_RESIZE_STOP_THRESHOLD = 24;
const REDUCED_MOTION_FEEDBACK_MS = 360;

let debugOverlayModulePromise: Promise<typeof import('./PhysicsDebugOverlay')> | null = null;
function loadDebugOverlayModule() {
  if (!debugOverlayModulePromise) {
    debugOverlayModulePromise = import('./PhysicsDebugOverlay').catch((err) => {
      debugOverlayModulePromise = null;
      throw err;
    });
  }
  return debugOverlayModulePromise;
}

const LazyPhysicsDebugOverlay = lazy(() =>
  loadDebugOverlayModule().then((m) => ({ default: m.PhysicsDebugOverlay }))
);

let physicsModulePromise: Promise<typeof import('../physics/stagePhysics')> | null = null;
function loadPhysicsModule() {
  if (!physicsModulePromise) {
    physicsModulePromise = import('../physics/stagePhysics').catch((err) => {
      physicsModulePromise = null;
      throw err;
    });
  }
  return physicsModulePromise;
}

interface MotionBentoStageProps {
  chartYear: string;
  monthlyBuckets: MonthlyBucket[];
  defaultMonthIndex: number;
  athlete: string;
  runs: RunActivity[];
  stats: SeasonStats;
  marathonPb: MarathonPb | null;
  focusedRun: RunActivity | null;
  isLoading?: boolean;
  theme: ThemeMode;
  onToggleTheme: () => void;
  onSelectRecentRun: (run: RunActivity) => void;
  onOpenRunDetail?: (run: RunActivity) => void;
  onPrefetchRun?: (runId: string) => void;
}

const PLATE_META: { id: string; label: string }[] = [
  { id: 'nav', label: 'Card' },
  { id: 'promo', label: 'Brand' },
  { id: 'hill', label: 'Climb' },
  { id: 'hero', label: 'Hero' },
  { id: 'logo', label: 'Motion' },
  { id: 'dates', label: 'Monthly' },
  { id: 'run', label: 'Route' },
  { id: 'ticket', label: 'PB' },
];

export function MotionBentoStage({
  chartYear,
  monthlyBuckets,
  defaultMonthIndex,
  athlete,
  runs,
  stats,
  marathonPb,
  focusedRun,
  isLoading = false,
  theme,
  onToggleTheme,
  onSelectRecentRun,
  onOpenRunDetail,
  onPrefetchRun,
}: MotionBentoStageProps) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const plateRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const debugOverlayRef = useRef<PhysicsDebugOverlayHandle | null>(null);
  const engineRef = useRef<StagePhysicsEngine | null>(null);
  const wireframeVisibleRef = useRef(false);
  const triggerGenRef = useRef(0);
  const plateOutStateRef = useRef<Record<string, boolean>>({});
  const runModeRef = useRef<'idle' | 'desktop' | 'chamber'>('idle');
  const startScrollYRef = useRef(0);
  const startVwRef = useRef(0);
  const reducedMotionTimerRef = useRef(0);

  const scrolledRef = useRef(false);
  const lastViewportWidthRef = useRef(
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );
  const lastViewportHeightRef = useRef(
    typeof window !== 'undefined' ? window.innerHeight : 860
  );

  const [isAnimating, setIsAnimating] = useState(false);
  const [isPhysicsActive, setIsPhysicsActive] = useState(false);
  const [showWireframe, setShowWireframe] = useState(false);
  const [stageSize, setStageSize] = useState({ width: 1060, height: 740 });
  const [isCompactViewport, setIsCompactViewport] = useState(
    () => (typeof window !== 'undefined' ? window.innerWidth < TABLET_MIN_WIDTH : false)
  );
  const [isDesktopStage, setIsDesktopStage] = useState(
    () => (typeof window !== 'undefined' ? window.innerWidth >= DESKTOP_STAGE_MIN_WIDTH : true)
  );
  const [activeMonthBarIdx, setActiveMonthBarIdx] = useState<number>(defaultMonthIndex);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    setActiveMonthBarIdx(defaultMonthIndex);
  }, [defaultMonthIndex, chartYear]);

  // rAF-coalesced passive scroll observer with ref bailout (zero per-tick state churn)
  useEffect(() => {
    let rafId = 0;
    const syncScroll = () => {
      rafId = 0;
      const next = window.scrollY > 12;
      if (next !== scrolledRef.current) {
        scrolledRef.current = next;
        setScrolled(next);
      }
    };
    syncScroll();
    const onScroll = () => {
      if (rafId !== 0) return;
      rafId = window.requestAnimationFrame(syncScroll);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      if (rafId !== 0) window.cancelAnimationFrame(rafId);
      window.removeEventListener('scroll', onScroll);
    };
  }, []);

  const clearPlateTransforms = useCallback(() => {
    plateOutStateRef.current = {};
    for (let i = 0; i < PLATE_META.length; i++) {
      const id = PLATE_META[i].id;
      const el = plateRefs.current[id];
      if (!el) continue;
      el.style.transform = '';
      el.style.opacity = '';
      el.style.willChange = '';
      el.style.pointerEvents = '';
      el.style.zIndex = '';
    }
  }, []);

  const stopAllMotion = useCallback(() => {
    triggerGenRef.current += 1;
    runModeRef.current = 'idle';
    if (engineRef.current?.isRunning()) {
      engineRef.current.stop();
    }
    if (reducedMotionTimerRef.current !== 0) {
      window.clearTimeout(reducedMotionTimerRef.current);
      reducedMotionTimerRef.current = 0;
    }
    debugOverlayRef.current?.drawFrame(null);
    clearPlateTransforms();
    if (wireframeVisibleRef.current) {
      wireframeVisibleRef.current = false;
      setShowWireframe(false);
    }
    setIsPhysicsActive((prev) => (prev ? false : prev));
    setIsAnimating((prev) => (prev ? false : prev));
  }, [clearPlateTransforms]);

  useLayoutEffect(() => {
    let resizeRaf = 0;
    const syncViewport = () => {
      resizeRaf = 0;
      const w = window.innerWidth;
      const h = window.innerHeight;
      const nextCompact = w < TABLET_MIN_WIDTH;
      const nextDesktop = w >= DESKTOP_STAGE_MIN_WIDTH;

      setIsCompactViewport((prev) => (prev === nextCompact ? prev : nextCompact));
      setIsDesktopStage((prev) => (prev === nextDesktop ? prev : nextDesktop));

      const prevW = lastViewportWidthRef.current;
      const prevH = lastViewportHeightRef.current;
      lastViewportWidthRef.current = w;
      lastViewportHeightRef.current = h;

      const crossedStageMode = (prevW >= DESKTOP_STAGE_MIN_WIDTH) !== nextDesktop;
      const crossedCompactMode = (prevW < TABLET_MIN_WIDTH) !== nextCompact;
      const desktopSizeChanged =
        nextDesktop && (Math.abs(w - prevW) >= 2 || Math.abs(h - prevH) >= 8);
      const chamberWidthChanged =
        !nextDesktop &&
        runModeRef.current === 'chamber' &&
        Math.abs(w - startVwRef.current) > WIDTH_RESIZE_STOP_THRESHOLD;

      // Ignore minor iOS Safari URL-bar height-only shifts on < 1100px so scrolling never aborts physics;
      // cleanly stop & clear inline styles on width changes > 24px, orientation flips, or breakpoint crossings.
      if (
        crossedStageMode ||
        crossedCompactMode ||
        desktopSizeChanged ||
        chamberWidthChanged
      ) {
        if (engineRef.current?.isRunning() || reducedMotionTimerRef.current !== 0) {
          stopAllMotion();
        }
      }
    };

    syncViewport();
    const onResize = () => {
      if (resizeRaf !== 0) return;
      resizeRaf = window.requestAnimationFrame(syncViewport);
    };
    window.addEventListener('resize', onResize, { passive: true });
    return () => {
      if (resizeRaf !== 0) window.cancelAnimationFrame(resizeRaf);
      window.removeEventListener('resize', onResize);
    };
  }, [stopAllMotion]);

  const applyPhysicsFrame = useCallback(
    (nextFrame: PhysicsFrame) => {
      const isChamber = runModeRef.current === 'chamber';

      if (isChamber) {
        // Keep Viewport Blueprint Chamber overlay visible through burst, drop, empty, and flyin,
        // fading out smoothly over the final ~200ms after cards lock & flash solid-iris in their CAD slots.
        const allNearlyLocked =
          nextFrame.phase === 'flyin' &&
          nextFrame.bodies.length > 0 &&
          nextFrame.bodies.every((b) => b.flyProgress >= 0.92);
        const shouldShowWireframe =
          nextFrame.phase === 'burst' ||
          nextFrame.phase === 'drop' ||
          nextFrame.phase === 'empty' ||
          (nextFrame.phase === 'flyin' && !allNearlyLocked);

        if (shouldShowWireframe !== wireframeVisibleRef.current) {
          wireframeVisibleRef.current = shouldShowWireframe;
          setShowWireframe(shouldShowWireframe);
        }
        if (nextFrame.phase !== 'rest') {
          debugOverlayRef.current?.drawFrame(nextFrame);
        }
      } else {
        // Desktop (>= 1100px): exact original wireframe phase behavior
        const shouldShowWireframe =
          nextFrame.phase === 'burst' ||
          nextFrame.phase === 'drop' ||
          nextFrame.phase === 'empty';
        if (shouldShowWireframe !== wireframeVisibleRef.current) {
          wireframeVisibleRef.current = shouldShowWireframe;
          setShowWireframe(shouldShowWireframe);
        }
        if (shouldShowWireframe) {
          debugOverlayRef.current?.drawFrame(nextFrame);
        } else if (nextFrame.phase === 'flyin') {
          debugOverlayRef.current?.drawFrame(null);
        }
      }

      if (nextFrame.phase === 'rest') {
        clearPlateTransforms();
        return;
      }

      const scrollDy = isChamber ? nextFrame.scrollDy : 0;
      for (let i = 0; i < nextFrame.bodies.length; i++) {
        const b = nextFrame.bodies[i];
        const el = plateRefs.current[b.id];
        if (!el) continue;
        const dx = b.x - b.restX;
        const dy = b.y - b.restY + scrollDy;
        el.style.transform = isChamber
          ? `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) rotate(${b.angle.toFixed(4)}rad) scale(${b.scale.toFixed(4)})`
          : `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) rotate(${b.angle.toFixed(4)}rad)`;
        const isOut = b.state === 'out';
        if (plateOutStateRef.current[b.id] !== isOut) {
          plateOutStateRef.current[b.id] = isOut;
          el.style.opacity = isOut ? '0' : '1';
        }
      }
    },
    [clearPlateTransforms]
  );

  useEffect(() => {
    return () => {
      stopAllMotion();
      engineRef.current = null;
    };
  }, [stopAllMotion]);

  // Prefetch Planck.js & DebugOverlay on demand (pointer enter, touch start, or focus on MotionPlate)
  const prefetchPhysics = useCallback(() => {
    if (typeof window === 'undefined') return;
    const prefersReduced =
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    if (prefersReduced) return;
    void loadPhysicsModule().catch(() => {});
    void loadDebugOverlayModule().catch(() => {});
  }, []);

  const ensurePhysicsEngine = useCallback(async (): Promise<StagePhysicsEngine | null> => {
    let mod: typeof import('../physics/stagePhysics');
    try {
      [mod] = await Promise.all([loadPhysicsModule(), loadDebugOverlayModule()]);
    } catch {
      return null;
    }
    if (!stageRef.current) return null;
    if (!engineRef.current) {
      engineRef.current = new mod.StagePhysicsEngine({
        onFrame: (nextFrame) => applyPhysicsFrame(nextFrame),
        onComplete: () => {
          runModeRef.current = 'idle';
          debugOverlayRef.current?.drawFrame(null);
          clearPlateTransforms();
          wireframeVisibleRef.current = false;
          setShowWireframe(false);
          setIsPhysicsActive(false);
          setIsAnimating(false);
        },
      });
    }
    return engineRef.current;
  }, [applyPhysicsFrame, clearPlateTransforms]);

  const measureDesktopPlates = useCallback((stageRect: DOMRect): PlateRect[] => {
    const out: PlateRect[] = [];
    for (let i = 0; i < PLATE_META.length; i++) {
      const meta = PLATE_META[i];
      const el = plateRefs.current[meta.id];
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      out.push({
        id: meta.id,
        label: meta.label,
        x: r.left - stageRect.left,
        y: r.top - stageRect.top,
        width: r.width,
        height: r.height,
        bodyScale: DESKTOP_BODY_SCALE,
      });
    }
    return out;
  }, []);

  const measureChamberPlates = useCallback((vh: number, bodyScale: number): PlateRect[] => {
    const out: PlateRect[] = [];
    for (let i = 0; i < PLATE_META.length; i++) {
      const meta = PLATE_META[i];
      const el = plateRefs.current[meta.id];
      if (!el) continue;
      const r = el.getBoundingClientRect();
      if (r.width <= 0 || r.height <= 0) continue;
      const intersectsNearViewport =
        r.bottom >= -VIEWPORT_CHAMBER_MARGIN_Y && r.top <= vh + VIEWPORT_CHAMBER_MARGIN_Y;
      if (meta.id !== 'logo' && !intersectsNearViewport) continue;
      out.push({
        id: meta.id,
        label: meta.label,
        x: r.left,
        y: r.top,
        width: r.width,
        height: r.height,
        bodyScale,
      });
    }
    return out;
  }, []);

  const triggerBurstDropFlyin = useCallback(
    async (onEmptySwap?: () => void) => {
      const prefersReduced =
        window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
      if (prefersReduced) {
        onEmptySwap?.();
        // Calm opacity-only status confirmation on MotionPlate without spatial motion
        if (reducedMotionTimerRef.current !== 0) {
          window.clearTimeout(reducedMotionTimerRef.current);
        }
        setIsAnimating(true);
        reducedMotionTimerRef.current = window.setTimeout(() => {
          reducedMotionTimerRef.current = 0;
          setIsAnimating(false);
        }, REDUCED_MOTION_FEEDBACK_MS);
        return;
      }

      if (!stageRef.current) {
        onEmptySwap?.();
        return;
      }

      const myGen = ++triggerGenRef.current;
      const engine = await ensurePhysicsEngine();
      if (myGen !== triggerGenRef.current || !engine || !stageRef.current) {
        onEmptySwap?.();
        return;
      }

      // Interruptible: cleanly stop & clear any mid-flight inline styles before measuring rest slots
      if (engine.isRunning()) {
        engine.stop();
      }
      clearPlateTransforms();

      const vw = window.innerWidth;
      if (vw < DESKTOP_STAGE_MIN_WIDTH) {
        // Mobile & Tablet (< 1100px): Viewport Blueprint Chamber
        const vh = Math.round(window.visualViewport?.height || window.innerHeight);
        const bodyScale = vw < TABLET_MIN_WIDTH ? PHONE_BODY_SCALE : TABLET_BODY_SCALE;
        startScrollYRef.current = window.scrollY;
        startVwRef.current = vw;

        const plates = measureChamberPlates(vh, bodyScale);
        if (plates.length === 0) {
          onEmptySwap?.();
          return;
        }

        runModeRef.current = 'chamber';
        setIsDesktopStage(false);
        setStageSize((prev) =>
          prev.width === vw && prev.height === vh ? prev : { width: vw, height: vh }
        );

        // Prime z-20 stacking & GPU layers on selected chamber plates, and isolate unselected plates at z-0
        // so inner z-30 ornaments (e.g. RunTicketPlate V-notches) never bleed above tumbling cards.
        const selectedIds = new Set<string>();
        for (let i = 0; i < plates.length; i++) {
          selectedIds.add(plates[i].id);
        }
        for (let i = 0; i < PLATE_META.length; i++) {
          const id = PLATE_META[i].id;
          const el = plateRefs.current[id];
          if (!el) continue;
          if (selectedIds.has(id)) {
            el.style.willChange = 'transform, opacity';
            el.style.pointerEvents = id === 'logo' ? '' : 'none';
            el.style.zIndex = '20';
            plateOutStateRef.current[id] = false;
          } else {
            el.style.zIndex = '0';
          }
        }

        wireframeVisibleRef.current = true;
        setShowWireframe(true);
        setIsPhysicsActive(true);
        setIsAnimating(true);
        engine.start(plates, vw, vh, onEmptySwap, {
          bodyScale,
          topWallY: MOBILE_TOP_WALL_Y,
          bottomFloorOffset: MOBILE_BOTTOM_FLOOR_OFFSET,
          isViewportChamber: true,
          getScrollOffset: () => window.scrollY - startScrollYRef.current,
        });
        return;
      }

      // Desktop (>= 1100px): Exact 1060x740 stage-local 120Hz Planck.js arena
      const stageRect = stageRef.current.getBoundingClientRect();
      const plates = measureDesktopPlates(stageRect);
      if (plates.length === 0) {
        onEmptySwap?.();
        return;
      }

      runModeRef.current = 'desktop';
      startVwRef.current = vw;
      startScrollYRef.current = window.scrollY;
      setIsDesktopStage(true);
      setStageSize((prev) =>
        prev.width === stageRect.width && prev.height === stageRect.height
          ? prev
          : { width: stageRect.width, height: stageRect.height }
      );

      for (let i = 0; i < PLATE_META.length; i++) {
        const id = PLATE_META[i].id;
        const el = plateRefs.current[id];
        if (!el) continue;
        el.style.willChange = 'transform, opacity';
        el.style.pointerEvents = id === 'logo' ? '' : 'none';
        plateOutStateRef.current[id] = false;
      }

      wireframeVisibleRef.current = true;
      setShowWireframe(true);
      setIsPhysicsActive(true);
      setIsAnimating(true);
      engine.start(plates, stageRect.width, stageRect.height, onEmptySwap, {
        bodyScale: DESKTOP_BODY_SCALE,
        topWallY: 0,
        bottomFloorOffset: DESKTOP_BOTTOM_FLOOR_OFFSET,
        isViewportChamber: false,
      });
    },
    [clearPlateTransforms, ensurePhysicsEngine, measureChamberPlates, measureDesktopPlates]
  );

  const plateRefSetters = useMemo(() => {
    const make = (id: string) => (el: HTMLDivElement | null) => {
      plateRefs.current[id] = el;
    };
    return {
      nav: make('nav'),
      promo: make('promo'),
      hill: make('hill'),
      hero: make('hero'),
      logo: make('logo'),
      dates: make('dates'),
      run: make('run'),
      ticket: make('ticket'),
    };
  }, []);

  const handleTriggerMotion = useCallback(() => {
    void triggerBurstDropFlyin();
  }, [triggerBurstDropFlyin]);

  const displayRun = focusedRun ?? stats.latestRun;
  const mapRuns = useMemo(() => (displayRun ? [displayRun] : []), [displayRun]);

  // Most recent 5 runs ordered chronologically left-to-right (echoing Dribbble's `25 26 27 [28·] 29 ...`)
  const recentRuns = useMemo(() => runs.slice(0, 5).reverse(), [runs]);

  const maxMonthlyKm = useMemo(
    () => Math.max(1, ...monthlyBuckets.map((m) => m.distanceKm)),
    [monthlyBuckets]
  );
  const activeBarBucket =
    monthlyBuckets[activeMonthBarIdx] ??
    monthlyBuckets[defaultMonthIndex] ??
    monthlyBuckets[0];

  const displayRunType = displayRun?.runType
    ? RUN_TYPE_LABEL_ZH[displayRun.runType]
    : displayRun && displayRun.distanceKm >= 16
      ? '长距离'
      : '跑步';
  const displayRunCity = displayRun
    ? (displayRun.city || displayRun.location.split(' · ')[0]).trim()
    : '';

  const pbTimeSpaced = useMemo(() => {
    if (!marathonPb) return '-- : -- : --';
    const total = Math.max(0, Math.round(marathonPb.timeSec));
    const h = Math.floor(total / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    return `${String(h).padStart(2, '0')} : ${String(m).padStart(2, '0')} : ${String(s).padStart(2, '0')}`;
  }, [marathonPb]);

  const pbDateDot = useMemo(() => {
    if (isLoading || !marathonPb?.date) return '--.--.----';
    const iso = marathonPb.date;
    const parts = iso.split('-');
    if (parts.length === 3) return `${parts[2]}.${parts[1]}.${parts[0]}`;
    return iso.replace(/-/g, '.');
  }, [isLoading, marathonPb]);

  const pbDistanceLabel = marathonPb?.distanceKm
    ? `${marathonPb.distanceKm.toFixed(3)} KM`
    : '42.195 KM';

  const pbPaceLabel = useMemo(() => {
    if (!marathonPb) return "--'--\"";
    const pace = marathonPb.paceSecPerKm ?? Math.round(marathonPb.timeSec / 42.195);
    return formatPace(pace);
  }, [marathonPb]);

  const pbCityLabel = marathonPb?.city?.trim() || '';

  const pbRouteProjection = useMemo(() => {
    const pts = marathonPb?.gpsPoints ?? [];
    if (pts.length < 2) return null;
    return projectGpsToSvgPath(pts, 120, 58, 3, { alignLeft: true });
  }, [marathonPb]);

  const scrollToArchive = useCallback(() => {
    const el = document.getElementById('run-archive');
    if (!el) return;
    const prefersReduced =
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
    el.scrollIntoView({ behavior: prefersReduced ? 'auto' : 'smooth', block: 'start' });
  }, []);

  return (
    <section
      id="motion-stage"
      className="relative w-full min-[1100px]:min-h-[calc(100svh-24px)] flex flex-col items-center justify-center px-4 sm:px-6 pt-[calc(5rem+env(safe-area-inset-top,0px))] pb-8 min-[1100px]:py-12"
    >
      {/* Fixed Top Header: transparent at top, frosted glass fades in via GPU-composited opacity */}
      <header className="fixed top-0 inset-x-0 z-40 h-[calc(4rem+env(safe-area-inset-top,0px))] pt-[env(safe-area-inset-top,0px)] px-4 sm:px-6 flex items-center">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 transition-opacity duration-200 ease-[var(--ease-out)] border-b"
          style={{
            opacity: scrolled ? 1 : 0,
            backgroundColor: 'var(--header-bg)',
            backdropFilter: 'blur(14px) saturate(140%)',
            WebkitBackdropFilter: 'blur(14px) saturate(140%)',
            borderColor: 'var(--line)',
          }}
        />
        <div className="relative z-10 w-full max-sm:max-w-[460px] sm:max-[1100px]:max-w-[680px] min-[1100px]:max-w-[1060px] mx-auto flex items-center justify-between">
          <a
            href="#motion-stage"
            aria-label="Runfolio 回到顶部"
            className="min-w-11 h-11 min-[1100px]:min-w-10 min-[1100px]:h-10 -ml-2 px-2 inline-flex items-center opacity-95 [@media(hover:hover)_and_(pointer:fine)]:hover:opacity-100 transition-opacity duration-150 rounded-[4px]"
          >
            <MotionMark className="w-6 h-5" color="var(--iris)" animated={false} />
          </a>

          <button
            type="button"
            onClick={onToggleTheme}
            aria-label={theme === 'light' ? '切换到深色模式' : '切换到浅色模式'}
            title={theme === 'light' ? '切换到深色模式' : '切换到浅色模式'}
            className="w-10 h-10 max-[1100px]:w-11 max-[1100px]:h-11 rounded-[4px] border inline-flex items-center justify-center cursor-pointer transition-[scale,background-color] duration-150 ease-[var(--ease-out)] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-[var(--surface-hover)] active:scale-[0.97] motion-reduce:active:scale-100"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--line)',
              color: 'var(--ink)',
              boxShadow: 'var(--plate-shadow)',
            }}
          >
            {theme === 'light' ? <Moon className="w-4 h-4" /> : <Sun className="w-4 h-4" />}
          </button>
        </div>
      </header>

      {/* Mobile & Tablet (< 1100px) Viewport Blueprint Chamber CAD Overlay:
          fixed inset-0 z-30 above z-20 tumbling plates and below z-40 top header */}
      {isPhysicsActive && !isDesktopStage && (
        <div
          className="fixed inset-0 z-30 pointer-events-none"
          style={{ width: stageSize.width, height: stageSize.height }}
        >
          <Suspense fallback={null}>
            <LazyPhysicsDebugOverlay
              ref={debugOverlayRef}
              width={stageSize.width}
              height={stageSize.height}
              theme={theme}
              visible={showWireframe}
            />
          </Suspense>
        </div>
      )}

      {/* =====================================================================
          THE EXACT 8-PLATE SCULPTURAL ASYMMETRIC DRIBBBLE ARTBOARD
          Desktop (≥1100px): Exact 1060×740 floating collage on open #EAEAE8 canvas
          Tablet (640–1099px): Curated 2-column magazine grid (max-w-680px)
          Mobile (<640px): Story-first visual priority (Hero -> Dates+Map -> PB -> 2-col Climb+Motion -> Brand -> Nav)
          ===================================================================== */}
      <div
        ref={stageRef}
        style={isPhysicsActive && !isDesktopStage ? { zIndex: 25 } : undefined}
        className="relative w-full max-sm:max-w-[460px] sm:max-[1100px]:max-w-[680px] max-[1100px]:grid max-[1100px]:grid-cols-2 max-[1100px]:gap-3 sm:max-[1100px]:gap-3.5 min-[1100px]:w-[1060px] min-[1100px]:h-[740px] min-[1100px]:block overflow-visible"
      >
        {/* Desktop (>= 1100px) Stage-Local 120Hz Box2D Wireframe Layer */}
        {isPhysicsActive && isDesktopStage && (
          <Suspense fallback={null}>
            <LazyPhysicsDebugOverlay
              ref={debugOverlayRef}
              width={stageSize.width}
              height={stageSize.height}
              theme={theme}
              visible={showWireframe}
            />
          </Suspense>
        )}

        {/* -----------------------------------------------------------------
            PLATE 1: INTERACTIVE IDENTITY CARD (Plan A: 244×88px, top-aligned with CLICK · MOTION)
            ----------------------------------------------------------------- */}
        <div
          ref={plateRefSetters.nav}
          style={{
            backgroundColor: 'var(--surface)',
            borderColor: 'var(--line)',
            boxShadow: 'var(--plate-shadow)',
          }}
          className="order-8 col-span-2 sm:order-8 sm:col-span-2 max-sm:min-h-[124px] sm:max-[1100px]:min-h-[104px] min-[1100px]:order-none min-[1100px]:absolute min-[1100px]:left-[48px] min-[1100px]:top-[164px] min-[1100px]:w-[244px] min-[1100px]:h-[88px] rounded-[4px] border overflow-visible"
        >
          <IdentityHighlightCard />
        </div>

        <PromoPlate
          plateRef={plateRefSetters.promo}
          isAnimating={isAnimating}
        />

        <ClimbPlate
          plateRef={plateRefSetters.hill}
          isAnimating={isAnimating}
          isLoading={isLoading}
          stats={stats}
        />

        <HeroPlate
          plateRef={plateRefSetters.hero}
          isAnimating={isAnimating}
          athlete={athlete}
          isLoading={isLoading}
          stats={stats}
        />

        <MotionPlate
          plateRef={plateRefSetters.logo}
          isAnimating={isAnimating}
          prefetchPhysics={prefetchPhysics}
          onTrigger={handleTriggerMotion}
        />

        <MonthlyMileagePlate
          plateRef={plateRefSetters.dates}
          chartYear={chartYear}
          isLoading={isLoading}
          activeBarBucket={activeBarBucket}
          monthlyBuckets={monthlyBuckets}
          maxMonthlyKm={maxMonthlyKm}
          activeMonthBarIdx={activeMonthBarIdx}
          setActiveMonthBarIdx={setActiveMonthBarIdx}
        />

        <RunTicketPlate
          plateRef={plateRefSetters.run}
          theme={theme}
          isCompactViewport={isCompactViewport}
          mapRuns={mapRuns}
          displayRun={displayRun}
          isLoading={isLoading}
          stats={stats}
          recentRuns={recentRuns}
          onSelectRecentRun={onSelectRecentRun}
          onOpenRunDetail={onOpenRunDetail}
          onPrefetchRun={onPrefetchRun}
          scrollToArchive={scrollToArchive}
          displayRunType={displayRunType}
          displayRunCity={displayRunCity}
        />

        <MarathonPbPlate
          plateRef={plateRefSetters.ticket}
          isLoading={isLoading}
          marathonPb={marathonPb}
          pbDistanceLabel={pbDistanceLabel}
          pbTimeSpaced={pbTimeSpaced}
          pbPaceLabel={pbPaceLabel}
          pbDateDot={pbDateDot}
          pbRouteProjection={pbRouteProjection}
          pbCityLabel={pbCityLabel}
        />
      </div>
    </section>
  );
}
