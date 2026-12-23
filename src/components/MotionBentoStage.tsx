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
  onPrefetchRun,
}: MotionBentoStageProps) {
    const stageRef = useRef<HTMLDivElement | null>(null);
    const plateRefs = useRef<Record<string, HTMLDivElement | null>>({});
    const debugOverlayRef = useRef<PhysicsDebugOverlayHandle | null>(null);
    const engineRef = useRef<StagePhysicsEngine | null>(null);
    const wireframeVisibleRef = useRef(false);
    const triggerGenRef = useRef(0);

    const [isAnimating, setIsAnimating] = useState(false);
    const [showWireframe, setShowWireframe] = useState(false);
    const [stageSize, setStageSize] = useState({ width: 1060, height: 740 });
    const [isCompactViewport, setIsCompactViewport] = useState(
      () => (typeof window !== 'undefined' ? window.innerWidth < 640 : false)
    );
    const [activeMonthBarIdx, setActiveMonthBarIdx] = useState<number>(defaultMonthIndex);
    const [scrolled, setScrolled] = useState(false);

    useEffect(() => {
      setActiveMonthBarIdx(defaultMonthIndex);
    }, [defaultMonthIndex, chartYear]);

    useEffect(() => {
      const onScroll = () => setScrolled(window.scrollY > 12);
      onScroll();
      window.addEventListener('scroll', onScroll, { passive: true });
      return () => window.removeEventListener('scroll', onScroll);
    }, []);

    const clearPlateTransforms = useCallback(() => {
      for (const meta of PLATE_META) {
        const el = plateRefs.current[meta.id];
        if (!el) continue;
        el.style.transform = '';
        el.style.opacity = '';
        el.style.willChange = '';
        el.style.pointerEvents = '';
      }
    }, []);

    useLayoutEffect(() => {
      const update = () => {
        setIsCompactViewport(window.innerWidth < 640);
        // Stop active rigid-body flight on viewport resize so plates never snap to stale pre-resize coordinates
        if (engineRef.current?.isRunning()) {
          triggerGenRef.current += 1;
          engineRef.current.stop();
          clearPlateTransforms();
          wireframeVisibleRef.current = false;
          setShowWireframe(false);
          setIsAnimating(false);
        }
      };
      update();
      window.addEventListener('resize', update, { passive: true });
      return () => {
        window.removeEventListener('resize', update);
      };
    }, [clearPlateTransforms]);

    const applyPhysicsFrame = useCallback(
      (nextFrame: PhysicsFrame) => {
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
        }
        if (nextFrame.phase === 'rest') {
          clearPlateTransforms();
          return;
        }
        for (const b of nextFrame.bodies) {
          const el = plateRefs.current[b.id];
          if (!el) continue;
          const dx = b.x - b.restX;
          const dy = b.y - b.restY;
          el.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) rotate(${b.angle.toFixed(4)}rad)`;
          el.style.opacity = b.state === 'out' ? '0' : '1';
          el.style.willChange = 'transform, opacity';
          el.style.pointerEvents = b.id === 'logo' ? '' : 'none';
        }
      },
      [clearPlateTransforms]
    );

    useEffect(() => {
      return () => {
        engineRef.current?.stop();
        clearPlateTransforms();
        engineRef.current = null;
      };
    }, [clearPlateTransforms]);

    const prefetchPhysics = useCallback(() => {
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
            clearPlateTransforms();
            wireframeVisibleRef.current = false;
            setShowWireframe(false);
            setIsAnimating(false);
          },
        });
      }
      return engineRef.current;
    }, [applyPhysicsFrame, clearPlateTransforms]);

    const measurePlates = useCallback((): PlateRect[] => {
      const stageEl = stageRef.current;
      if (!stageEl) return [];
      const stageRect = stageEl.getBoundingClientRect();
      const out: PlateRect[] = [];

      for (const meta of PLATE_META) {
        const el = plateRefs.current[meta.id];
        if (!el) continue;
        const r = el.getBoundingClientRect();
        out.push({
          id: meta.id,
          label: meta.label,
          x: r.left - stageRect.left,
          y: r.top - stageRect.top,
          width: r.width,
          height: r.height,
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
          return;
        }
        const stageEl = stageRef.current;
        if (!stageEl) {
          onEmptySwap?.();
          return;
        }
        const myGen = ++triggerGenRef.current;
        const engine = await ensurePhysicsEngine();
        if (myGen !== triggerGenRef.current || !engine || !stageRef.current) {
          onEmptySwap?.();
          return;
        }
        // Interruptible: cleanly clear any mid-flight transform before measuring rest slots
        if (engine.isRunning()) {
          engine.stop();
          clearPlateTransforms();
        }
        const stageRect = stageRef.current.getBoundingClientRect();
        setStageSize({ width: stageRect.width, height: stageRect.height });
        const plates = measurePlates();
        if (plates.length === 0) {
          onEmptySwap?.();
          return;
        }
        wireframeVisibleRef.current = true;
        setShowWireframe(true);
        setIsAnimating(true);
        engine.start(plates, stageRect.width, stageRect.height, onEmptySwap);
      },
      [clearPlateTransforms, ensurePhysicsEngine, measurePlates]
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
      if (isLoading) return '--.--.----';
      const iso = marathonPb?.date ?? stats.latestRun?.date;
      if (!iso) return '--.--.----';
      const parts = iso.split('-');
      if (parts.length === 3) return `${parts[2]}.${parts[1]}.${parts[0]}`;
      return iso.replace(/-/g, '.');
    }, [isLoading, marathonPb, stats.latestRun]);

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
          <div className="relative z-10 w-full max-[639px]:max-w-[460px] sm:max-[1099px]:max-w-[680px] mx-auto flex items-center justify-between">
            <a
              href="#motion-stage"
              aria-label="Runfolio 回到顶部"
              className="h-10 inline-flex items-center opacity-95 hover:opacity-100 transition-opacity duration-150"
            >
              <MotionMark className="w-6 h-5" color="var(--iris)" animated={false} />
            </a>

            <button
              type="button"
              onClick={onToggleTheme}
              aria-label={theme === 'light' ? '切换到深色模式' : '切换到浅色模式'}
              title={theme === 'light' ? '切换到深色模式' : '切换到浅色模式'}
              className="w-10 h-10 rounded-[4px] border inline-flex items-center justify-center cursor-pointer transition-[transform,background-color] duration-150 ease-[var(--ease-out)] hover:bg-[var(--surface-hover)] active:scale-[0.97]"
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

        {/* =====================================================================
            THE EXACT 8-PLATE SCULPTURAL ASYMMETRIC DRIBBBLE ARTBOARD
            Desktop (≥1100px): Exact 1060×740 floating collage on open #EAEAE8 canvas
            Tablet (640–1099px): Curated 2-column magazine grid (max-w-680px)
            Mobile (<640px): Story-first visual priority (Hero -> Dates+Map -> PB -> 2-col Climb+Motion -> Brand -> Nav)
            ===================================================================== */}
        <div
          ref={stageRef}
          className="relative w-full max-[639px]:max-w-[460px] sm:max-[1099px]:max-w-[680px] max-[1099px]:grid max-[1099px]:grid-cols-2 max-[1099px]:gap-3 sm:max-[1099px]:gap-3.5 min-[1100px]:w-[1060px] min-[1100px]:h-[740px] min-[1100px]:block overflow-visible"
        >
          {/* Live 120Hz Box2D Wireframe Layer: lazy-loaded only on CLICK · MOTION burst/drop */}
          {isAnimating && (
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
            className="order-8 col-span-2 sm:order-8 sm:col-span-2 max-[639px]:min-h-[124px] sm:max-[1099px]:min-h-[104px] min-[1100px]:order-none min-[1100px]:absolute min-[1100px]:left-[48px] min-[1100px]:top-[164px] min-[1100px]:w-[244px] min-[1100px]:h-[88px] rounded-[4px] border overflow-visible"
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
