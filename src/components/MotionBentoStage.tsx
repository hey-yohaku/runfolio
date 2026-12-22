import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
} from 'react';
import {
  Calendar,
  Footprints,
  Grid2x2,
  Heart,
  Home,
  Moon,
  Mountain,
  Shuffle,
  Sun,
} from 'lucide-react';
import type { MarathonPb, RunActivity, ThemeMode } from '../types/run';
import type { MonthlyBucket, SeasonStats } from '../utils/storyInsights';
import {
  formatDistance,
  formatDurationClock,
  formatPace,
  projectGpsToSvgPath,
} from '../utils/format';
import {
  StagePhysicsEngine,
  type PhysicsFrame,
  type PlateRect,
} from '../physics/stagePhysics';
import { MotionMark } from './MotionMark';
import { RealStreetMap } from './RealStreetMap';
import {
  PhysicsDebugOverlay,
  type PhysicsDebugOverlayHandle,
} from './PhysicsDebugOverlay';
import { generateTopoContours } from '../utils/topoContours';

const PROMO_TOPO_CONTOURS = generateTopoContours(276, 152, 14);

export interface MotionStageHandle {
  triggerBurstDropFlyin: (onEmptySwap?: () => void) => void;
}

interface MotionBentoStageProps {
  chartYear: string;
  monthlyBuckets: MonthlyBucket[];
  peakMonthIndex: number;
  athlete: string;
  runs: RunActivity[];
  stats: SeasonStats;
  marathonPb: MarathonPb | null;
  focusedRun: RunActivity | null;
  theme: ThemeMode;
  debugWireframe: boolean;
  onToggleTheme: () => void;
  onToggleDebugWireframe: () => void;
  onResetFocus: () => void;
  onSelectRecentRun: (run: RunActivity) => void;
  onRunningChange: (running: boolean) => void;
}

const RUN_TYPE_LABEL: Record<NonNullable<RunActivity['runType']>, string> = {
  easy: '轻松跑',
  tempo: '节奏跑',
  interval: '间歇跑',
  long: '长距离',
  race: '比赛',
  trail: '越野跑',
};

const PLATE_META: { id: string; label: string }[] = [
  { id: 'nav', label: 'Nav' },
  { id: 'promo', label: 'Promo' },
  { id: 'hill', label: 'Hill' },
  { id: 'hero', label: 'Hero' },
  { id: 'logo', label: 'Logo' },
  { id: 'dates', label: 'Dates' },
  { id: 'run', label: 'Run' },
  { id: 'ticket', label: 'Ticket' },
];

function formatNowClock(d: Date): string {
  const h = String(d.getHours()).padStart(2, '0');
  const m = String(d.getMinutes()).padStart(2, '0');
  const s = String(d.getSeconds()).padStart(2, '0');
  return `${h}:${m}:${s}`;
}

export const MotionBentoStage = forwardRef<MotionStageHandle, MotionBentoStageProps>(
  function MotionBentoStage(
    {
      chartYear,
      monthlyBuckets,
      peakMonthIndex,
      athlete,
      runs,
      stats,
      marathonPb,
      focusedRun,
      theme,
      debugWireframe,
      onToggleTheme,
      onToggleDebugWireframe,
      onResetFocus,
      onSelectRecentRun,
      onRunningChange,
    },
    ref
  ) {
    const stageRef = useRef<HTMLDivElement | null>(null);
    const plateRefs = useRef<Record<string, HTMLDivElement | null>>({});
    const debugOverlayRef = useRef<PhysicsDebugOverlayHandle | null>(null);
    const engineRef = useRef<StagePhysicsEngine | null>(null);

    const [isAnimating, setIsAnimating] = useState(false);
    const [stageSize, setStageSize] = useState({ width: 1060, height: 740 });
    const [isCompactViewport, setIsCompactViewport] = useState(
      () => (typeof window !== 'undefined' ? window.innerWidth < 640 : false)
    );
    const [activeMonthBarIdx, setActiveMonthBarIdx] = useState<number>(peakMonthIndex);
    const [ticketSaved, setTicketSaved] = useState(false);
    const [nowClock, setNowClock] = useState(() => formatNowClock(new Date()));
    const [scrolled, setScrolled] = useState(false);

    useEffect(() => {
      setActiveMonthBarIdx(peakMonthIndex);
    }, [peakMonthIndex, chartYear]);

    useEffect(() => {
      const id = window.setInterval(() => {
        setNowClock(formatNowClock(new Date()));
      }, 1000);
      return () => window.clearInterval(id);
    }, []);

    useEffect(() => {
      const onScroll = () => setScrolled(window.scrollY > 12);
      onScroll();
      window.addEventListener('scroll', onScroll, { passive: true });
      return () => window.removeEventListener('scroll', onScroll);
    }, []);

    useLayoutEffect(() => {
      const el = stageRef.current;
      if (!el) return;
      const update = () => {
        const r = el.getBoundingClientRect();
        setStageSize({ width: r.width, height: r.height });
        setIsCompactViewport(window.innerWidth < 640);
      };
      update();
      const ro = new ResizeObserver(update);
      ro.observe(el);
      window.addEventListener('resize', update, { passive: true });
      return () => {
        ro.disconnect();
        window.removeEventListener('resize', update);
      };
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

    const applyPhysicsFrame = useCallback(
      (nextFrame: PhysicsFrame) => {
        debugOverlayRef.current?.drawFrame(nextFrame);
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
          el.style.pointerEvents = b.id === 'logo' || b.id === 'nav' ? '' : 'none';
        }
      },
      [clearPlateTransforms]
    );

    useEffect(() => {
      const engine = new StagePhysicsEngine({
        onFrame: (nextFrame) => applyPhysicsFrame(nextFrame),
        onComplete: () => {
          clearPlateTransforms();
          debugOverlayRef.current?.drawFrame(null);
          setIsAnimating(false);
          onRunningChange(false);
        },
      });
      engineRef.current = engine;
      return () => {
        engine.stop();
        clearPlateTransforms();
        engineRef.current = null;
      };
    }, [applyPhysicsFrame, clearPlateTransforms, onRunningChange]);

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
      (onEmptySwap?: () => void) => {
        const prefersReduced =
          window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false;
        if (prefersReduced) {
          onEmptySwap?.();
          return;
        }
        const stageEl = stageRef.current;
        const engine = engineRef.current;
        if (!stageEl || !engine) {
          onEmptySwap?.();
          return;
        }
        // Interruptible: cleanly clear any mid-flight transform before measuring rest slots
        if (engine.isRunning()) {
          engine.stop();
          clearPlateTransforms();
        }
        const stageRect = stageEl.getBoundingClientRect();
        setStageSize({ width: stageRect.width, height: stageRect.height });
        const plates = measurePlates();
        if (plates.length === 0) {
          onEmptySwap?.();
          return;
        }
        setIsAnimating(true);
        onRunningChange(true);
        engine.start(plates, stageRect.width, stageRect.height, onEmptySwap);
      },
      [clearPlateTransforms, measurePlates, onRunningChange]
    );

    useImperativeHandle(ref, () => ({ triggerBurstDropFlyin }), [triggerBurstDropFlyin]);

    const displayRun = focusedRun ?? stats.latestRun;

    // Most recent 5 runs ordered chronologically left-to-right (echoing Dribbble's `25 26 27 [28·] 29 ...`)
    const recentRuns = useMemo(() => runs.slice(0, 5).reverse(), [runs]);

    const isRandomRunActive = useMemo(
      () => Boolean(focusedRun && !recentRuns.some((r) => r.id === focusedRun.id)),
      [focusedRun, recentRuns]
    );

    const isHomeActive =
      !debugWireframe &&
      !isRandomRunActive &&
      (!focusedRun || focusedRun.id === stats.latestRun?.id);

    const handleResetHome = useCallback(() => {
      if (engineRef.current?.isRunning()) {
        engineRef.current.stop();
        clearPlateTransforms();
        debugOverlayRef.current?.drawFrame(null);
        setIsAnimating(false);
        onRunningChange(false);
      }
      onResetFocus();
      if (typeof window !== 'undefined' && window.scrollY > 40) {
        window.scrollTo({ top: 0, behavior: 'smooth' });
      }
    }, [clearPlateTransforms, onResetFocus, onRunningChange]);

    const handlePickRandomRun = useCallback(() => {
      const gpsRuns = runs.filter(
        (r) => r.gpsPoints && r.gpsPoints.length >= 2 && r.id !== displayRun?.id
      );
      if (gpsRuns.length === 0) return;
      const recentIds = new Set(recentRuns.map((r) => r.id));
      const archivePool = gpsRuns.filter((r) => !recentIds.has(r.id));
      const pool = archivePool.length > 0 ? archivePool : gpsRuns;
      const picked = pool[Math.floor(Math.random() * pool.length)];
      if (!picked) return;
      if (debugWireframe) onToggleDebugWireframe();
      onSelectRecentRun(picked);
      if (typeof window !== 'undefined' && window.innerWidth < 1100) {
        plateRefs.current.run?.scrollIntoView({ behavior: 'smooth', block: 'center' });
      }
    }, [runs, recentRuns, displayRun, debugWireframe, onToggleDebugWireframe, onSelectRecentRun]);

    const maxMonthlyKm = useMemo(
      () => Math.max(1, ...monthlyBuckets.map((m) => m.distanceKm)),
      [monthlyBuckets]
    );
    const activeBarBucket =
      monthlyBuckets[activeMonthBarIdx] ??
      monthlyBuckets[peakMonthIndex] ??
      monthlyBuckets[0];

    const displayRunType = displayRun?.runType
      ? RUN_TYPE_LABEL[displayRun.runType]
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
      const iso = marathonPb?.date ?? stats.latestRun?.date ?? '2026-11-29';
      const parts = iso.split('-');
      if (parts.length === 3) return `${parts[2]}.${parts[1]}.${parts[0]}`;
      return iso.replace(/-/g, '.');
    }, [marathonPb, stats.latestRun]);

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

    const handleExportTicketPng = async () => {
      if (document.fonts?.ready) await document.fonts.ready;
      const canvas = document.createElement('canvas');
      canvas.width = 1080;
      canvas.height = 1920;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      ctx.fillStyle = '#525bce';
      ctx.fillRect(0, 0, 1080, 1920);
      ctx.fillStyle = 'rgba(255,255,255,0.88)';
      for (let x = 24; x < 1056; x += 14) {
        ctx.fillRect(x, 26, 5, 28);
        ctx.fillRect(x, 1866, 5, 28);
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.16)';
      ctx.lineWidth = 2.5;
      for (let ring = 0; ring < 9; ring++) {
        ctx.beginPath();
        const baseY = 360 + ring * 135;
        ctx.moveTo(0, baseY);
        ctx.bezierCurveTo(320, baseY - 90, 740, baseY + 100, 1080, baseY - 40);
        ctx.stroke();
      }
      ctx.fillStyle = '#ffffff';
      ctx.font = '600 28px "DINish", sans-serif';
      ctx.fillText(`MARATHON PB · ${pbDistanceLabel}`, 84, 150);
      ctx.fillText(
        `${pbDateDot}${pbCityLabel ? ` · ${pbCityLabel}` : ''} · PACE ${pbPaceLabel}/KM`,
        84,
        196
      );
      ctx.font = '700 156px "DINish", sans-serif';
      ctx.fillText(pbTimeSpaced, 80, 420, 920);
      ctx.font = '600 34px "OPPO Sans 4.0", "DINish", sans-serif';
      ctx.fillText(
        `${marathonPb?.raceName ?? 'FULL MARATHON'}${marathonPb?.avgHr ? ` · ♥ ${marathonPb.avgHr} BPM` : ''}`,
        84,
        492,
        920
      );

      // Draw real Full Marathon PB GPS course silhouette (strictly North-Up) in center poster frame
      const posterPts = marathonPb?.gpsPoints ?? [];
      if (posterPts.length >= 2) {
        const proj = projectGpsToSvgPath(posterPts, 912, 620, 44);
        const originX = 84;
        const originY = 580;

        // Soft halo under GPS track
        ctx.strokeStyle = 'rgba(255,255,255,0.22)';
        ctx.lineWidth = 18;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.beginPath();
        proj.mapped.forEach(([px, py], i) => {
          if (i === 0) ctx.moveTo(originX + px, originY + py);
          else ctx.lineTo(originX + px, originY + py);
        });
        ctx.stroke();

        // Crisp white PB route polyline
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 8;
        ctx.beginPath();
        proj.mapped.forEach(([px, py], i) => {
          if (i === 0) ctx.moveTo(originX + px, originY + py);
          else ctx.lineTo(originX + px, originY + py);
        });
        ctx.stroke();

        // Start circle & Finish square
        ctx.fillStyle = '#525bce';
        ctx.strokeStyle = '#ffffff';
        ctx.lineWidth = 6;
        ctx.beginPath();
        ctx.arc(originX + proj.start[0], originY + proj.start[1], 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#ffffff';
        ctx.fillRect(originX + proj.end[0] - 10, originY + proj.end[1] - 10, 20, 20);
      }

      // Baseline divider above career PR grid
      ctx.strokeStyle = 'rgba(255,255,255,0.45)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(84, 1270);
      ctx.lineTo(996, 1270);
      ctx.stroke();

      stats.records.forEach((rec, i) => {
        const col = i % 2;
        const row = Math.floor(i / 2);
        const x = 84 + col * 468;
        const y = 1360 + row * 124;
        ctx.fillStyle = 'rgba(255,255,255,0.85)';
        ctx.font = '500 26px "OPPO Sans 4.0", "PingFang SC", sans-serif';
        ctx.fillText(rec.label, x, y, 420);
        ctx.fillStyle = '#ffffff';
        ctx.font = '700 48px "DINish", sans-serif';
        ctx.fillText(rec.value, x, y + 58, 420);
      });

      const link = document.createElement('a');
      link.download = `gavin-run-marathon-pb-${marathonPb?.date ?? 'ticket'}.png`;
      link.href = canvas.toDataURL('image/png');
      link.click();
      setTicketSaved(true);
      window.setTimeout(() => setTicketSaved(false), 2400);
    };

    return (
      <section
        id="motion-stage"
        className="relative w-full min-[1100px]:min-h-[calc(100svh-24px)] flex flex-col items-center justify-center px-4 sm:px-6 pt-[calc(5rem+env(safe-area-inset-top,0px))] pb-8 min-[1100px]:py-12"
      >
        {/* Fixed Top Header: transparent at top, frosted glass when scrolling */}
        <header
          className="fixed top-0 inset-x-0 z-40 h-[calc(4rem+env(safe-area-inset-top,0px))] pt-[env(safe-area-inset-top,0px)] px-4 sm:px-6 flex items-center transition-[background-color,border-color,backdrop-filter] duration-200 ease-[var(--ease-out)]"
          style={{
            backgroundColor: scrolled
              ? theme === 'light'
                ? 'rgba(245, 245, 244, 0.78)'
                : 'rgba(9, 10, 12, 0.78)'
              : 'transparent',
            backdropFilter: scrolled ? 'blur(14px) saturate(140%)' : 'none',
            WebkitBackdropFilter: scrolled ? 'blur(14px) saturate(140%)' : 'none',
            borderBottom: scrolled ? '1px solid var(--line)' : '1px solid transparent',
          }}
        >
          <div className="w-full max-[639px]:max-w-[460px] sm:max-[1099px]:max-w-[680px] mx-auto flex items-center justify-between">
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
          {/* Optional Live 120Hz Box2D Wireframe & Kinetic Energy Layer (zero-rerender imperative canvas) */}
          {debugWireframe && (
            <PhysicsDebugOverlay
              ref={debugOverlayRef}
              width={stageSize.width}
              height={stageSize.height}
            />
          )}

          {/* -----------------------------------------------------------------
              PLATE 1: NAV (3 distinct interactive icon tiles: Latest / Random Run / Wireframe)
              ----------------------------------------------------------------- */}
          <div
            ref={(el) => {
              plateRefs.current.nav = el;
            }}
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--line)',
              boxShadow: 'var(--plate-shadow)',
            }}
            className="order-8 col-span-2 sm:order-8 sm:col-span-2 min-[1100px]:order-none min-[1100px]:absolute min-[1100px]:left-[108px] min-[1100px]:top-[188px] min-[1100px]:w-[184px] min-[1100px]:h-[64px] rounded-[4px] border p-2 flex items-center justify-between gap-2"
          >
            <button
              type="button"
              onClick={handleResetHome}
              aria-pressed={isHomeActive}
              aria-label="回到默认视图并展示最新一次跑步"
              title="回到最新一次跑步"
              className={`flex-1 h-12 rounded-[4px] inline-flex items-center justify-center cursor-pointer transition-[transform,background-color,color,opacity] duration-150 ease-[var(--ease-out)] active:scale-[0.97] ${
                isHomeActive ? 'hover:opacity-95' : 'hover:bg-[var(--surface-hover)]'
              }`}
              style={{
                backgroundColor: isHomeActive ? 'var(--iris-bright)' : 'var(--surface-subtle)',
                color: isHomeActive ? '#ffffff' : 'var(--ink)',
              }}
            >
              <Home className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={handlePickRandomRun}
              aria-pressed={!debugWireframe && isRandomRunActive}
              aria-label="从历史跑步中随机漫游一条 GPS 轨迹"
              title="随机漫游一条历史跑步轨迹"
              className={`flex-1 h-12 rounded-[4px] inline-flex items-center justify-center cursor-pointer transition-[transform,background-color,color,opacity] duration-150 ease-[var(--ease-out)] active:scale-[0.97] ${
                !debugWireframe && isRandomRunActive
                  ? 'hover:opacity-95'
                  : 'hover:bg-[var(--surface-hover)]'
              }`}
              style={{
                backgroundColor:
                  !debugWireframe && isRandomRunActive
                    ? 'var(--iris-bright)'
                    : 'var(--surface-subtle)',
                color: !debugWireframe && isRandomRunActive ? '#ffffff' : 'var(--ink)',
              }}
            >
              <Shuffle className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onToggleDebugWireframe}
              aria-pressed={debugWireframe}
              aria-label="切换物理线框调试视图"
              title="物理线框调试层 (Built on Real Physics)"
              className={`flex-1 h-12 rounded-[4px] inline-flex items-center justify-center cursor-pointer transition-[transform,background-color,color,opacity] duration-150 ease-[var(--ease-out)] active:scale-[0.97] ${
                debugWireframe ? 'hover:opacity-95' : 'hover:bg-[var(--surface-hover)]'
              }`}
              style={{
                backgroundColor: debugWireframe ? 'var(--iris-bright)' : 'var(--surface-subtle)',
                color: debugWireframe ? '#ffffff' : 'var(--ink)',
              }}
            >
              <Grid2x2 className="w-4 h-4" />
            </button>
          </div>

          {/* -----------------------------------------------------------------
              PLATE 2: PROMO / MANIFEST (Left-mid horizontal plate with contours)
              ----------------------------------------------------------------- */}
          <div
            ref={(el) => {
              plateRefs.current.promo = el;
            }}
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--line)',
              boxShadow: 'var(--plate-shadow)',
            }}
            className="order-7 col-span-2 sm:order-2 sm:col-span-1 max-[639px]:min-h-[126px] sm:max-[1099px]:min-h-[188px] min-[1100px]:absolute min-[1100px]:left-[16px] min-[1100px]:top-[266px] min-[1100px]:w-[276px] min-[1100px]:h-[152px] rounded-[4px] border p-4 overflow-hidden relative flex flex-col justify-between"
          >
            {/* Unified Marching-Squares topographic contour map emerging across right & bottom-right */}
            <svg
              viewBox="0 0 276 152"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 w-full h-full"
              style={{
                maskImage:
                  'linear-gradient(106deg, transparent 0%, transparent 22%, rgba(0,0,0,0.45) 48%, black 74%)',
                WebkitMaskImage:
                  'linear-gradient(106deg, transparent 0%, transparent 22%, rgba(0,0,0,0.45) 48%, black 74%)',
              }}
              aria-hidden="true"
            >
              <g fill="none" stroke="var(--iris)" strokeLinecap="round" strokeLinejoin="round">
                {PROMO_TOPO_CONTOURS.map((c, idx) => (
                  <path
                    key={idx}
                    d={c.d}
                    strokeWidth={c.isIndex ? 1.1 : 0.72}
                    strokeOpacity={c.isIndex ? 0.34 : 0.22}
                  />
                ))}
              </g>
            </svg>

            <div className="relative z-10 max-w-[185px]">
              <div className="font-din text-xs font-bold leading-snug tracking-wide uppercase">
                GAVIN.RUN
              </div>
              <p className="mt-2 text-xs font-cjk leading-relaxed m-0" style={{ color: 'var(--ink-secondary)' }}>
                记录城市里的每一次出发。
              </p>
            </div>

            <div className="relative z-10 flex items-center">
              <MotionMark className="w-6 h-5" color="var(--iris)" animated={!isAnimating} />
            </div>
          </div>

          {/* -----------------------------------------------------------------
              PLATE 3: HILL / ELEVATION SQUARE (Left-bottom, aligned right=292)
              ----------------------------------------------------------------- */}
          <div
            ref={(el) => {
              plateRefs.current.hill = el;
            }}
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--line)',
              boxShadow: 'var(--plate-shadow)',
            }}
            className="order-5 col-span-1 sm:order-3 sm:col-span-1 max-[639px]:min-h-[152px] sm:max-[1099px]:min-h-[188px] min-[1100px]:absolute min-[1100px]:left-[112px] min-[1100px]:top-[432px] min-[1100px]:w-[180px] min-[1100px]:h-[192px] rounded-[4px] border overflow-hidden relative flex flex-col justify-between p-4"
          >
            {/* Large Periwinkle Checkered Wave rising behind a dark silhouette ridge */}
            <div className="absolute right-2 top-3 opacity-85 pointer-events-none">
              <MotionMark className="w-24 h-20" color="var(--iris)" animated={!isAnimating} />
            </div>

            <svg
              viewBox="0 0 180 96"
              preserveAspectRatio="none"
              className="pointer-events-none absolute bottom-0 left-0 w-full h-28"
              aria-hidden="true"
            >
              <path
                d="M 0 96 L 0 42 Q 48 16, 98 54 T 180 72 L 180 96 Z"
                fill={theme === 'dark' ? '#090a0c' : '#111318'}
              />
            </svg>

            <div className="relative z-10">
              <span
                className="inline-block px-1.5 py-0.5 rounded-[2px] text-[11px] font-din font-semibold"
                style={{ backgroundColor: 'var(--surface)', color: 'var(--ink)' }}
              >
                CLIMB
              </span>
            </div>

            <div
              className="relative z-10 -mx-4 -mb-4 px-4 py-3 text-white"
              style={{ backgroundColor: theme === 'dark' ? '#090a0c' : '#111318' }}
            >
              <div className="font-din text-xl font-bold leading-none">
                {stats.totalElevationM.toLocaleString('en-US')} m
              </div>
              <div className="text-[11px] font-cjk text-white/95 mt-1">
                累计爬升 · 连跑 <span className="font-din">{stats.longestStreakDays}</span> 天
              </div>
            </div>
          </div>

          {/* -----------------------------------------------------------------
              PLATE 4: TALL CENTER HERO PLATE (Sticks high above left & right!)
              Editorial monochrome motion-blur studio photo + hover 12-month
              rhythm bar + crisp 2-line greeting & total mileage lockup.
              ----------------------------------------------------------------- */}
          <div
            ref={(el) => {
              plateRefs.current.hero = el;
            }}
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--line)',
              boxShadow: 'var(--plate-shadow)',
            }}
            className="order-1 col-span-2 sm:order-1 sm:col-span-1 sm:row-span-2 max-[639px]:aspect-[4/4.35] sm:max-[1099px]:min-h-[390px] min-[1100px]:absolute min-[1100px]:left-[308px] min-[1100px]:top-[14px] min-[1100px]:w-[284px] min-[1100px]:h-[380px] rounded-[4px] border p-2.5 flex flex-col"
          >
            {/* Full-bleed inner poster frame: runner rises cleanly above, Progressive Blur melts directly behind the typography */}
            <div
              className="relative flex-1 w-full rounded-[3px] overflow-hidden flex flex-col justify-between"
              style={{ backgroundColor: '#f3f3f2' }}
            >
              <img
                src="/images/hero-runner.jpg?v=2"
                alt="黑白动感奔跑主视觉"
                fetchPriority="high"
                decoding="async"
                className="absolute inset-0 w-full h-full object-cover object-[50%_20%] -translate-y-4 scale-[1.06] hero-photo-film select-none"
              />

              {/* Multi-layer Figma-style Progressive Blur sweeping directly behind the bottom text */}
              <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden" aria-hidden="true">
                <div className="hero-progressive-layer hero-pblur-edge" />
                <div className="hero-progressive-layer hero-pblur-1" />
                <div className="hero-progressive-layer hero-pblur-2" />
                <div className="hero-progressive-layer hero-pblur-3" />
                <div className="hero-progressive-layer hero-pblur-4" />
                <div className="hero-progressive-layer hero-pblur-5" />
                <div className="hero-progressive-layer hero-pblur-6" />
                {/* Silky luminous bottom mist ensuring crisp contrast for Hi Gavin & total mileage */}
                <div
                  className="absolute inset-x-0 bottom-0 h-[44%]"
                  style={{
                    background:
                      'linear-gradient(to bottom, rgba(255,255,255,0) 0%, rgba(255,255,255,0.52) 52%, rgba(255,255,255,0.94) 100%)',
                  }}
                />
              </div>

              {/* Subtle medium-format studio edge vignette */}
              <div
                className="pointer-events-none absolute inset-0 z-10"
                style={{
                  boxShadow: 'inset 0 0 32px rgba(17, 18, 20, 0.12)',
                }}
              />

              {/* Top Bar: Live Local Clock + Animated Brand Mark */}
              <div className="relative z-20 px-3 pt-3 flex items-center justify-between">
                <span
                  className="font-din text-[11px] font-semibold tracking-[0.02em]"
                  style={{ color: '#111318' }}
                >
                  {nowClock}
                </span>
                <MotionMark className="w-5 h-4" color="#111318" animated={!isAnimating} />
              </div>

              {/* Bottom 2-Line Editorial Lockup floating directly over the Progressive Blur */}
              <div className="relative z-20 px-3.5 pb-3.5 pt-6">
                <div
                  className="text-[13px] font-din font-medium"
                  style={{ color: '#5c6169' }}
                >
                  Hi {athlete},
                </div>
                <h1
                  className="m-0 mt-1 font-din font-bold text-[38px] sm:text-[42px] leading-none tracking-[-0.03em] flex items-baseline gap-1.5"
                  style={{ color: '#111318' }}
                >
                  <span>{formatDistance(stats.totalDistanceKm, 1)}</span>
                  <span className="text-lg font-semibold" style={{ color: '#111318' }}>
                    KM
                  </span>
                </h1>
              </div>
            </div>
          </div>

          {/* -----------------------------------------------------------------
              PLATE 5: SOLID PERIWINKLE LOGO PLATE (Click to fire Planck.js!)
              ----------------------------------------------------------------- */}
          <div
            ref={(el) => {
              plateRefs.current.logo = el;
            }}
            style={{
              backgroundColor: '#525bce',
              color: '#ffffff',
              boxShadow: 'var(--plate-shadow)',
            }}
            className="order-6 col-span-1 sm:order-7 sm:col-span-1 max-[639px]:min-h-[152px] sm:max-[1099px]:min-h-[140px] min-[1100px]:absolute min-[1100px]:left-[608px] min-[1100px]:top-[164px] min-[1100px]:w-[170px] min-[1100px]:h-[114px] rounded-[4px] overflow-hidden"
          >
            <button
              type="button"
              onClick={() => triggerBurstDropFlyin()}
              aria-label="点击触发 120Hz 物理踢飞重演"
              className="w-full h-full min-h-[104px] flex flex-col items-center justify-center gap-2 cursor-pointer transition-[transform,opacity] duration-150 ease-[var(--ease-out)] hover:opacity-95 active:scale-[0.97]"
            >
              <MotionMark className="w-12 h-9" color="#ffffff" animated={!isAnimating} />
              <span className="font-din text-[11px] font-semibold tracking-wider uppercase text-white/95">
                {isAnimating ? 'SIMULATING' : 'CLICK · MOTION'}
              </span>
            </button>
          </div>

          {/* -----------------------------------------------------------------
              PLATE 6: YEARLY MONTHLY MILEAGE BAR CHART (e.g. 2026 月跑量)
              Clean 12-month Swiss vertical bar strip; hover or tap any month.
              ----------------------------------------------------------------- */}
          <div
            ref={(el) => {
              plateRefs.current.dates = el;
            }}
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--line)',
              boxShadow: 'var(--plate-shadow)',
            }}
            className="order-3 col-span-2 sm:order-5 sm:col-span-2 min-[1100px]:order-none min-[1100px]:absolute min-[1100px]:left-[608px] min-[1100px]:top-[292px] min-[1100px]:w-[270px] min-[1100px]:h-[102px] rounded-[4px] border px-3.5 py-2.5 flex flex-col justify-between gap-2 min-[1100px]:gap-0"
          >
            <div className="flex items-baseline justify-between gap-2">
              <span
                className="text-[11px] font-cjk font-semibold"
                style={{ color: 'var(--ink-secondary)' }}
              >
                <span className="font-din">{chartYear}</span> 月跑量
              </span>
              {activeBarBucket && (
                <span className="font-din text-[11px] font-semibold">
                  <span style={{ color: 'var(--iris)' }}>
                    {activeBarBucket.monthIndex + 1}
                    <span className="font-cjk">月</span>
                  </span>
                  <span className="mx-1" style={{ color: 'var(--ink-muted)' }}>
                    ·
                  </span>
                  <span style={{ color: 'var(--ink)' }}>
                    {formatDistance(activeBarBucket.distanceKm, 1)} km
                  </span>
                </span>
              )}
            </div>

            <div
              className="flex items-end justify-between gap-1 h-[52px]"
              role="group"
              aria-label={`${chartYear} 年 12 个月跑量柱状图`}
            >
              {monthlyBuckets.map((bucket) => {
                const isActive = bucket.monthIndex === activeMonthBarIdx;
                const hasRuns = bucket.distanceKm > 0;
                const scaleY = hasRuns
                  ? Math.max(0.14, Number((bucket.distanceKm / maxMonthlyKm).toFixed(3)))
                  : 0.08;
                const showTick =
                  bucket.monthIndex === 0 ||
                  bucket.monthIndex === 3 ||
                  bucket.monthIndex === 6 ||
                  bucket.monthIndex === 9 ||
                  bucket.monthIndex === 11;

                return (
                  <button
                    key={bucket.monthIndex}
                    type="button"
                    aria-pressed={isActive}
                    aria-label={`${chartYear}年${bucket.monthIndex + 1}月 ${formatDistance(bucket.distanceKm, 1)}公里 ${bucket.runCount}次`}
                    onMouseEnter={() => setActiveMonthBarIdx(bucket.monthIndex)}
                    onFocus={() => setActiveMonthBarIdx(bucket.monthIndex)}
                    onClick={() => setActiveMonthBarIdx(bucket.monthIndex)}
                    className="flex-1 h-full flex flex-col items-center justify-end gap-1 cursor-pointer group/bar focus-visible:outline-1 focus-visible:outline-[var(--iris)] rounded-[2px]"
                  >
                    <div className="w-full flex-1 flex items-end justify-center">
                      <span
                        className="w-full h-full max-[639px]:max-w-[16px] sm:max-[1099px]:max-w-[28px] min-[1100px]:max-w-[12px] origin-bottom rounded-t-[2px] transition-[transform,background-color] duration-200 ease-[var(--ease-out)]"
                        style={{
                          transform: `scaleY(${scaleY})`,
                          backgroundColor: isActive
                            ? 'var(--iris-bright)'
                            : hasRuns
                              ? 'var(--bar-idle)'
                              : 'var(--bar-empty)',
                        }}
                      />
                    </div>
                    <span
                      className={`font-din text-[11px] leading-none ${
                        showTick || isActive ? 'opacity-100' : 'opacity-100 min-[1100px]:opacity-0'
                      }`}
                      style={{
                        color: isActive ? 'var(--iris)' : 'var(--ink-muted)',
                      }}
                    >
                      {bucket.monthIndex + 1}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* -----------------------------------------------------------------
              PLATE 7: UNIFIED DUAL-PANEL RUN & REAL MAP TICKET PLATE
              Left half: Full-bleed Architectural Street Map + Horizontal Progressive Blur + DINish Metric
              Center: Top & Bottom 45° Ticket V-Notches + Tip-to-Tip Vertical Dashed Periwinkle Seam
              Right half: Connected Recent 5 Runs Date Strip (`18 19 20 21 [22·] ···`) + Run Details
              ----------------------------------------------------------------- */}
          <div
            ref={(el) => {
              plateRefs.current.run = el;
            }}
            style={{
              filter:
                theme === 'light'
                  ? 'drop-shadow(0 1px 2px rgba(16, 24, 40, 0.05))'
                  : 'drop-shadow(0 0 1px rgba(35, 39, 48, 0.95))',
            }}
            className="order-2 col-span-2 sm:order-4 sm:col-span-2 min-[1100px]:order-none min-[1100px]:absolute min-[1100px]:left-[308px] min-[1100px]:top-[410px] min-[1100px]:w-[736px] min-[1100px]:h-[176px] relative"
          >
            <div
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--line)',
              }}
              className="plate-ticket-notch relative w-full h-full rounded-[4px] border sm:border-0 overflow-hidden grid grid-cols-1 sm:grid-cols-12"
            >
              {/* Tip-to-tip Vertical Perforated Periwinkle Tear Seam connecting top & bottom V-notches */}
              <div
                className="hidden sm:block pointer-events-none absolute left-1/2 -translate-x-1/2 top-[14px] bottom-[14px] z-30 border-l-[1.5px] border-dashed"
                style={{ borderColor: 'var(--iris)' }}
                aria-hidden="true"
              />

              {/* Left Half: Full-Bleed Architectural Street Map + Left-to-Right Progressive Blur + DINish Telemetry */}
              <div className="sm:col-span-6 relative isolate z-0 max-[639px]:h-[182px] sm:max-[1099px]:min-h-[176px]">
                <div className="absolute inset-0 z-0 overflow-hidden">
                  <RealStreetMap
                    runs={displayRun ? [displayRun] : []}
                    focusedRun={displayRun}
                    theme={theme}
                    mapStyle="minimal"
                    interactive={false}
                    dragEnabled={false}
                    showZoomControl={false}
                    showAttribution={false}
                    leftPaddingPx={isCompactViewport ? 116 : 136}
                    bottomPaddingPx={22}
                  />
                </div>

                {/* Horizontal Left-to-Right 5-Layer Progressive Blur over live street blocks */}
                <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden" aria-hidden="true">
                  <div className="map-progressive-layer map-pblur-1" />
                  <div className="map-progressive-layer map-pblur-2" />
                  <div className="map-progressive-layer map-pblur-3" />
                  <div className="map-progressive-layer map-pblur-4" />
                  <div className="map-progressive-layer map-pblur-5" />
                  {/* Whisper-light translucent veil so blurred map blocks clearly show through while text stays crisp */}
                  <div
                    className="absolute inset-y-0 left-0 w-[52%]"
                    style={{
                      background:
                        theme === 'light'
                          ? 'linear-gradient(90deg, rgba(255,255,255,0.28) 0%, rgba(255,255,255,0.1) 55%, rgba(255,255,255,0) 100%)'
                          : 'linear-gradient(90deg, rgba(17,19,24,0.38) 0%, rgba(17,19,24,0.16) 55%, rgba(17,19,24,0) 100%)',
                    }}
                  />
                </div>

                <div className="relative z-20 h-full px-4 py-3.5 flex flex-col justify-between pointer-events-none">
                  {/* Top-left duration clock + muted date (echoing `00:12:48.324`) */}
                  <div className="font-din text-[11px] font-semibold tracking-[0.02em]">
                    <span style={{ color: 'var(--ink)' }}>
                      {displayRun ? formatDurationClock(displayRun.durationSec) : '00:00:00'}
                    </span>
                    {displayRun && (
                      <span className="ml-1" style={{ color: 'var(--ink-secondary)' }}>
                        · {displayRun.date.slice(5).replace('-', '.')}
                      </span>
                    )}
                  </div>

                  {/* Giant crisp single-run distance (echoing `16 mi`) */}
                  <div className="my-auto pt-1 flex items-baseline gap-1">
                    <span
                      className="font-din font-bold text-[52px] leading-[0.88] tracking-[-0.045em]"
                      style={{ color: 'var(--ink)' }}
                    >
                      {displayRun ? formatDistance(displayRun.distanceKm, 1) : formatDistance(stats.totalDistanceKm, 1)}
                    </span>
                    <span
                      className="font-din text-xs font-semibold"
                      style={{ color: 'var(--ink-secondary)' }}
                    >
                      km
                    </span>
                  </div>

                  {/* Bottom telemetry strip (echoing `♥ 155  👟 9:15 /mi  🔥 125 CAL`) */}
                  <div
                    className="flex items-center gap-3.5 font-din text-[11px] font-semibold"
                    style={{ color: 'var(--ink)' }}
                  >
                    {displayRun?.avgHr && (
                      <span className="inline-flex items-center gap-1">
                        <Heart className="w-3 h-3 fill-current" />
                        <span>{displayRun.avgHr}</span>
                      </span>
                    )}
                    {displayRun && (
                      <span className="inline-flex items-center gap-1">
                        <Footprints className="w-3 h-3" />
                        <span>{formatPace(displayRun.paceSecPerKm)} /km</span>
                      </span>
                    )}
                    {displayRun?.elevationGainM !== undefined && (
                      <span className="inline-flex items-center gap-1">
                        <Mountain className="w-3 h-3" />
                        <span>+{displayRun.elevationGainM}m</span>
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {/* Right Half: Connected Recent 5 Runs Date Strip + Selected Run Metadata */}
              <div
                className="sm:col-span-6 p-4 sm:pl-6 sm:pr-5 sm:py-4 border-t sm:border-t-0 border-dashed flex flex-col justify-between gap-3"
                style={{ borderColor: 'var(--iris)' }}
              >
                {/* Top: Recent 5 Runs Calendar Strip (`18 19 20 21 [22·] ···`) directly linked to Left Map */}
                <div
                  className="flex items-center justify-between gap-1"
                  role="group"
                  aria-label="切换最近 5 次跑步记录"
                >
                  {recentRuns.map((run) => {
                    const active = displayRun?.id === run.id;
                    const dayLabel = run.date.slice(8, 10);
                    return (
                      <button
                        key={run.id}
                        type="button"
                        aria-pressed={active}
                        aria-label={`${run.date} ${run.title} ${formatDistance(run.distanceKm, 1)}公里`}
                        title={`${run.date} · ${run.title}`}
                        onClick={() => onSelectRecentRun(run)}
                        className={`flex-1 max-w-[46px] h-12 rounded-[4px] flex flex-col items-center justify-center gap-1 cursor-pointer transition-[transform,background-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.96] ${
                          active ? '' : 'hover:bg-[var(--surface-subtle)]'
                        }`}
                        style={{
                          backgroundColor: active ? 'var(--iris-bright)' : 'transparent',
                          color: active ? '#ffffff' : 'var(--ink-secondary)',
                        }}
                      >
                        <span className="font-din text-xs font-semibold">{dayLabel}</span>
                        <span
                          className="w-1 h-1 rounded-[1px]"
                          style={{ backgroundColor: active ? '#ffffff' : 'transparent' }}
                        />
                      </button>
                    );
                  })}

                  <button
                    type="button"
                    onClick={() =>
                      document.getElementById('run-archive')?.scrollIntoView({ behavior: 'smooth' })
                    }
                    aria-label="下滑查看全部跑步记录"
                    title="查看全部跑步记录"
                    className="w-9 h-12 rounded-[4px] inline-flex items-center justify-center font-din text-xs cursor-pointer transition-[transform,background-color] duration-150 ease-[var(--ease-out)] hover:bg-[var(--surface-subtle)] active:scale-[0.96] shrink-0"
                    style={{ color: 'var(--ink-muted)' }}
                  >
                    ···
                  </button>
                </div>

                {/* Bottom: Selected Run Title + Date + Type/City/Cadence */}
                <div
                  className="pt-3 border-t flex flex-col gap-1"
                  style={{ borderColor: 'var(--line)' }}
                >
                  <div className="flex items-baseline justify-between gap-2">
                    <span
                      className="text-sm font-cjk font-bold truncate"
                      style={{ color: 'var(--ink)' }}
                    >
                      {displayRun ? displayRun.title : '最近跑步'}
                    </span>
                    <span
                      className="font-din text-xs shrink-0"
                      style={{ color: 'var(--ink-muted)' }}
                    >
                      {displayRun ? displayRun.date.replace(/-/g, '.') : ''}
                    </span>
                  </div>

                  <div
                    className="flex items-center justify-between gap-2 text-xs"
                    style={{ color: 'var(--ink-secondary)' }}
                  >
                    <span className="font-cjk truncate">
                      {displayRunType}
                      {displayRunCity ? ` · ${displayRunCity}` : ''}
                    </span>
                    <span className="font-din shrink-0" style={{ color: 'var(--ink-muted)' }}>
                      {displayRun?.cadence ? `${displayRun.cadence} spm` : ''}
                      {displayRun?.cadence && displayRun?.calories ? ' · ' : ''}
                      {displayRun?.calories ? `${displayRun.calories} kcal` : ''}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          </div>

          {/* -----------------------------------------------------------------
              PLATE 8: PERIWINKLE TOPOGRAPHIC BARCODE FULL MARATHON PB TICKET
              Exact 1:1 composition: dense barcode teeth, nested contours,
              4-column telemetry header, expressive white autograph + baseline.
              Click anywhere on ticket to export 1080×1920 PNG poster.
              ----------------------------------------------------------------- */}
          <div
            ref={(el) => {
              plateRefs.current.ticket = el;
            }}
            style={{
              backgroundColor: '#525bce',
              color: '#ffffff',
              boxShadow: 'var(--plate-shadow)',
            }}
            className="order-4 col-span-2 sm:order-6 sm:col-span-1 max-[639px]:h-[142px] sm:max-[1099px]:h-[140px] min-[1100px]:absolute min-[1100px]:left-[608px] min-[1100px]:top-[600px] min-[1100px]:w-[322px] min-[1100px]:h-[136px] rounded-[2px] overflow-hidden relative flex flex-col justify-between group"
          >
            {/* Full-bleed accessible button to export PB Ticket PNG without cluttering visual layout */}
            <button
              type="button"
              onClick={handleExportTicketPng}
              aria-label={`导出全马 PB 票根 PNG（${pbTimeSpaced}）`}
              title="点击导出全马 PB 纪念票根 PNG"
              className="absolute inset-0 z-20 cursor-pointer bg-transparent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-white"
            />

            {/* Top Barcode Teeth SVG */}
            <svg className="block w-full h-[10px] shrink-0 relative z-10" aria-hidden="true">
              <defs>
                <pattern id="motion-teeth-top" width="4" height="10" patternUnits="userSpaceOnUse">
                  <rect x="0" y="0" width="2" height="10" fill="rgba(255,255,255,0.92)" />
                </pattern>
              </defs>
              <rect width="100%" height="10" fill="url(#motion-teeth-top)" />
            </svg>

            {/* Rich Nested Topographic Contours (matching Dribbble ticket surface) */}
            <svg
              viewBox="0 0 322 136"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 w-full h-full"
              aria-hidden="true"
            >
              <g fill="none" stroke="#ffffff" strokeWidth="0.75" opacity="0.18">
                <path d="M -8 58 C 10 42, 28 48, 36 70 C 44 92, 22 118, -6 128" />
                <path d="M -8 34 C 24 20, 52 38, 60 66 C 68 96, 48 122, 18 142" />
                <path d="M -6 14 C 38 4, 72 28, 78 62 C 84 96, 70 124, 48 144" />
                <path d="M 16 -6 C 58 6, 86 30, 92 64 C 98 96, 94 120, 82 144" />
                <path d="M 48 -8 C 82 12, 98 38, 104 68 C 110 96, 114 118, 112 144" />
                <path d="M 76 -8 C 100 18, 110 46, 118 74 C 126 102, 138 122, 146 144" />
                <path d="M 96 -8 C 114 22, 122 50, 134 78 C 146 104, 168 122, 190 144" />
                <path d="M 114 -8 C 128 24, 138 54, 156 80 C 174 104, 206 116, 242 132" />
                <path d="M 134 -8 C 148 26, 162 56, 188 76 C 214 96, 248 96, 290 112 C 308 119, 318 128, 330 136" />
                <path d="M 160 -8 C 176 22, 198 48, 232 58 C 266 68, 296 64, 330 78" />
                <path d="M 192 -8 C 210 16, 236 32, 272 34 C 296 35, 314 30, 330 38" />
                <path d="M 228 -8 C 246 8, 272 16, 304 14 C 316 13, 324 12, 330 16" />
                <path d="M 262 144 C 274 118, 290 98, 316 90 L 330 88" />
                <path d="M 288 144 C 298 126, 310 112, 330 108" />
              </g>
            </svg>

            {/* Inner Ticket Body: Exact 4-Column PB Telemetry + Real Full Marathon PB GPS Track */}
            <div className="relative z-10 px-4 pt-2 pb-2 flex-1 flex flex-col justify-between pointer-events-none">
              <div className="flex items-start justify-between gap-2 text-[11px] font-din font-medium leading-[1.32] tracking-[0.02em] uppercase text-white">
                <div>
                  <div>MARATHON PB</div>
                  <div className="text-white/95">{pbDistanceLabel}</div>
                </div>
                <div>
                  <div>PB TIME</div>
                  <div className="font-semibold tracking-[0.03em]">{pbTimeSpaced}</div>
                </div>
                <div>
                  <div>PACE</div>
                  <div className="text-white/95">{pbPaceLabel}</div>
                </div>
                <div className="whitespace-nowrap text-right">
                  <div>{ticketSaved ? 'SAVED PNG' : 'DATE'}</div>
                  <div className="text-white/95">{pbDateDot}</div>
                </div>
              </div>

              {/* Real Full Marathon PB GPS Course Track + Crisp Baseline */}
              <div className="mt-auto flex items-end justify-between gap-2">
                <div className="flex-1 min-w-0">
                  {pbRouteProjection ? (
                    <svg
                      viewBox="0 0 120 58"
                      className="w-[120px] h-[58px] overflow-visible block"
                      aria-label={`全马 PB 真实 GPS 轨迹（正北朝上，${pbCityLabel || '全马'} ${pbTimeSpaced}）`}
                    >
                      {/* Soft luminous under-stroke so route pops crisply over contours */}
                      <path
                        d={pbRouteProjection.d}
                        fill="none"
                        stroke="rgba(255,255,255,0.22)"
                        strokeWidth="4.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      {/* True Full Marathon PB GPS Polyline */}
                      <path
                        d={pbRouteProjection.d}
                        fill="none"
                        stroke="#ffffff"
                        strokeWidth="1.9"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      {/* Start Ring & Finish Square Pin */}
                      <circle
                        cx={pbRouteProjection.start[0]}
                        cy={pbRouteProjection.start[1]}
                        r="2.4"
                        fill="#525bce"
                        stroke="#ffffff"
                        strokeWidth="1.4"
                      />
                      <rect
                        x={pbRouteProjection.end[0] - 2.3}
                        y={pbRouteProjection.end[1] - 2.3}
                        width="4.6"
                        height="4.6"
                        rx="0.6"
                        fill="#ffffff"
                      />
                    </svg>
                  ) : (
                    <div className="h-[54px] flex items-end pb-1 text-[11px] font-din text-white/95">
                      42.195 KM COURSE
                    </div>
                  )}
                </div>

                {/* Compact Race City & Heart Rate Record */}
                <div className="shrink-0 text-right pb-0.5 leading-tight">
                  {pbCityLabel && (
                    <div className="font-cjk text-[11px] font-medium text-white/95">
                      {pbCityLabel}
                    </div>
                  )}
                  {marathonPb?.avgHr && (
                    <div className="font-din text-[11px] text-white/95 mt-0.5">
                      ♥ {marathonPb.avgHr}
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Bottom Barcode Teeth SVG */}
            <svg className="block w-full h-[10px] shrink-0 relative z-10" aria-hidden="true">
              <defs>
                <pattern id="motion-teeth-bot" width="4" height="10" patternUnits="userSpaceOnUse">
                  <rect x="0" y="0" width="2" height="10" fill="rgba(255,255,255,0.92)" />
                </pattern>
              </defs>
              <rect width="100%" height="10" fill="url(#motion-teeth-bot)" />
            </svg>
          </div>
        </div>

        {/* Quiet Scroll Cue into Full Run Archive Below */}
        <a
          href="#run-archive"
          className="mt-6 inline-flex items-center gap-2 text-xs font-cjk"
          style={{ color: 'var(--ink-muted)' }}
        >
          <Calendar className="w-3.5 h-3.5" style={{ color: 'var(--iris)' }} />
          <span>
            查看全部 <span className="font-din font-semibold">{runs.length}</span> 条跑步记录
          </span>
        </a>
      </section>
    );
  }
);
