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
const MOBILE_RESIDUAL_DECAY_SEC = 0.16;
const MOBILE_ORIGIN_DURATION_SEC = 0.45;
const MOBILE_CARD_DURATION_SEC = 0.5;
const REDUCED_MOTION_FEEDBACK_MS = 360;

interface MobilePlatePose {
  tx: number;
  ty: number;
  scaleDelta: number;
  rotateDeg: number;
}

interface MobileRiffleTarget {
  id: string;
  isOrigin: boolean;
  delaySec: number;
  durationSec: number;
  dipY: number;
  dipScaleDelta: number;
  liftY: number;
  liftScaleDelta: number;
  pushX: number;
  tiltDeg: number;
  residual: MobilePlatePose;
}

function clamp01(v: number): number {
  return v <= 0 ? 0 : v >= 1 ? 1 : v;
}

/** Strong ease-out (quartic) for immediate responsiveness & seamless interruption blend */
function easeOutQuart(t: number): number {
  const inv = 1 - clamp01(t);
  return 1 - inv * inv * inv * inv;
}

/**
 * C1/C2-smooth crest-to-slot magnetic settle with strictly zero bounce/overshoot:
 * H(0) = 1, H'(0) = 0, H(1) = 0, H'(1) = 0, H''(1) = 0.
 */
function magneticSettle(t: number): number {
  const p = clamp01(t);
  const inv = 1 - p;
  return inv * inv * inv * (1 + 3 * p);
}

function evalMobileWave(target: MobileRiffleTarget, localSec: number): MobilePlatePose {
  if (localSec <= 0 || localSec >= target.durationSec) {
    return { tx: 0, ty: 0, scaleDelta: 0, rotateDeg: 0 };
  }

  const u = localSec / target.durationSec;

  if (target.isOrigin) {
    // Tactile launch pulse on MotionPlate itself: brisk detent -> upward release -> magnetic lock
    if (u <= 0.16) {
      const s = Math.sin(((u / 0.16) * Math.PI) / 2);
      return {
        tx: 0,
        ty: target.dipY * s,
        scaleDelta: target.dipScaleDelta * s,
        rotateDeg: -target.tiltDeg * 0.35 * s,
      };
    }
    if (u <= 0.46) {
      const p = (u - 0.16) / 0.3;
      const s = 0.5 - 0.5 * Math.cos(Math.PI * Math.pow(p, 0.82));
      return {
        tx: 0,
        ty: target.dipY + (target.liftY - target.dipY) * s,
        scaleDelta: target.dipScaleDelta + (target.liftScaleDelta - target.dipScaleDelta) * s,
        rotateDeg: -target.tiltDeg * 0.35 + target.tiltDeg * 1.35 * s,
      };
    }
    const h = magneticSettle((u - 0.46) / 0.54);
    return {
      tx: 0,
      ty: target.liftY * h,
      scaleDelta: target.liftScaleDelta * h,
      rotateDeg: target.tiltDeg * h,
    };
  }

  // Neighbor cards: cushion dip (scale 0.965) -> crisp Swiss-editorial lift & riffle -> magnetic settle
  if (u <= 0.21) {
    const s = Math.sin(((u / 0.21) * Math.PI) / 2);
    return {
      tx: -target.pushX * 0.18 * s,
      ty: target.dipY * s,
      scaleDelta: target.dipScaleDelta * s,
      rotateDeg: -target.tiltDeg * 0.24 * s,
    };
  }
  if (u <= 0.51) {
    const p = (u - 0.21) / 0.3;
    const s = 0.5 - 0.5 * Math.cos(Math.PI * Math.pow(p, 0.84));
    const startX = -target.pushX * 0.18;
    const startDeg = -target.tiltDeg * 0.24;
    return {
      tx: startX + (target.pushX - startX) * s,
      ty: target.dipY + (target.liftY - target.dipY) * s,
      scaleDelta: target.dipScaleDelta + (target.liftScaleDelta - target.dipScaleDelta) * s,
      rotateDeg: startDeg + (target.tiltDeg - startDeg) * s,
    };
  }

  const h = magneticSettle((u - 0.51) / 0.49);
  return {
    tx: target.pushX * h,
    ty: target.liftY * h,
    scaleDelta: target.liftScaleDelta * h,
    rotateDeg: target.tiltDeg * h,
  };
}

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
  const plateOutStateRef = useRef<Record<string, boolean>>({});

  // Mobile (< 1100px) radial riffle choreography state (pure rAF, zero planck.js)
  const mobileRafRef = useRef(0);
  const mobileTargetsRef = useRef<MobileRiffleTarget[]>([]);
  const mobilePoseRef = useRef<Record<string, MobilePlatePose>>({});
  const reducedMotionTimerRef = useRef(0);

  const scrolledRef = useRef(false);
  const lastViewportWidthRef = useRef(
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );
  const lastViewportHeightRef = useRef(
    typeof window !== 'undefined' ? window.innerHeight : 860
  );

  const [isAnimating, setIsAnimating] = useState(false);
  const [showWireframe, setShowWireframe] = useState(false);
  const [stageSize, setStageSize] = useState({ width: 1060, height: 740 });
  const [isCompactViewport, setIsCompactViewport] = useState(
    () => (typeof window !== 'undefined' ? window.innerWidth < 640 : false)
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
    if (engineRef.current?.isRunning()) {
      engineRef.current.stop();
    }
    if (mobileRafRef.current !== 0) {
      window.cancelAnimationFrame(mobileRafRef.current);
      mobileRafRef.current = 0;
    }
    if (reducedMotionTimerRef.current !== 0) {
      window.clearTimeout(reducedMotionTimerRef.current);
      reducedMotionTimerRef.current = 0;
    }
    mobileTargetsRef.current = [];
    mobilePoseRef.current = {};
    debugOverlayRef.current?.drawFrame(null);
    clearPlateTransforms();
    if (wireframeVisibleRef.current) {
      wireframeVisibleRef.current = false;
      setShowWireframe(false);
    }
    setIsAnimating((prev) => (prev ? false : prev));
  }, [clearPlateTransforms]);

  useLayoutEffect(() => {
    let resizeRaf = 0;
    const syncViewport = () => {
      resizeRaf = 0;
      const w = window.innerWidth;
      const h = window.innerHeight;
      const nextCompact = w < 640;
      const nextDesktop = w >= DESKTOP_STAGE_MIN_WIDTH;

      setIsCompactViewport((prev) => (prev === nextCompact ? prev : nextCompact));
      setIsDesktopStage((prev) => (prev === nextDesktop ? prev : nextDesktop));

      const widthChanged = Math.abs(w - lastViewportWidthRef.current) >= 2;
      const crossedStageMode =
        (lastViewportWidthRef.current >= DESKTOP_STAGE_MIN_WIDTH) !== nextDesktop;
      const desktopHeightChanged =
        nextDesktop && Math.abs(h - lastViewportHeightRef.current) >= 8;

      lastViewportWidthRef.current = w;
      lastViewportHeightRef.current = h;

      // Ignore mobile browser URL-bar height-only shifts so vertical scroll never aborts active riffle;
      // immediately clean up on genuine width changes, rotation, or <1100px <-> >=1100px crossings.
      if (widthChanged || crossedStageMode || desktopHeightChanged) {
        if (
          engineRef.current?.isRunning() ||
          mobileRafRef.current !== 0 ||
          reducedMotionTimerRef.current !== 0
        ) {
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
      if (nextFrame.phase === 'rest') {
        clearPlateTransforms();
        return;
      }
      for (let i = 0; i < nextFrame.bodies.length; i++) {
        const b = nextFrame.bodies[i];
        const el = plateRefs.current[b.id];
        if (!el) continue;
        const dx = b.x - b.restX;
        const dy = b.y - b.restY;
        el.style.transform = `translate3d(${dx.toFixed(1)}px, ${dy.toFixed(1)}px, 0) rotate(${b.angle.toFixed(4)}rad)`;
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

  // Prefetch Planck.js & DebugOverlay ONLY on >= 1100px desktop with motion enabled
  const prefetchPhysics = useCallback(() => {
    if (typeof window === 'undefined' || window.innerWidth < DESKTOP_STAGE_MIN_WIDTH) {
      return;
    }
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

    for (let i = 0; i < PLATE_META.length; i++) {
      const meta = PLATE_META[i];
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

  /**
   * Signature < 1100px Tactile Telemetry Riffle / Radial Wave Choreography.
   * Pure GPU-composited transform wave radiating from MotionPlate's layout center,
   * 100% velocity/pose-interruptible without loading Planck.js or PhysicsDebugOverlay.
   */
  const startMobileRiffle = useCallback(
    (onMidSwap?: () => void) => {
      if (engineRef.current?.isRunning()) {
        engineRef.current.stop();
        clearPlateTransforms();
      }
      if (wireframeVisibleRef.current) {
        wireframeVisibleRef.current = false;
        setShowWireframe(false);
      }
      if (mobileRafRef.current !== 0) {
        window.cancelAnimationFrame(mobileRafRef.current);
        mobileRafRef.current = 0;
      }
      if (reducedMotionTimerRef.current !== 0) {
        window.clearTimeout(reducedMotionTimerRef.current);
        reducedMotionTimerRef.current = 0;
      }

      // Measure untransformed layout slots via offsetLeft/offsetTop so mid-wave re-taps
      // never strip transforms or cause a single-frame jump.
      interface MeasuredSlot {
        id: string;
        cx: number;
        cy: number;
        width: number;
        height: number;
        el: HTMLDivElement;
      }
      const slots: MeasuredSlot[] = [];
      let originSlot: MeasuredSlot | null = null;

      for (let i = 0; i < PLATE_META.length; i++) {
        const id = PLATE_META[i].id;
        const el = plateRefs.current[id];
        if (!el) continue;
        const width = el.offsetWidth;
        const height = el.offsetHeight;
        if (width <= 0 || height <= 0) continue;
        const slot: MeasuredSlot = {
          id,
          cx: el.offsetLeft + width / 2,
          cy: el.offsetTop + height / 2,
          width,
          height,
          el,
        };
        slots.push(slot);
        if (id === 'logo') originSlot = slot;
      }

      if (slots.length === 0) {
        onMidSwap?.();
        return;
      }

      const originX = originSlot ? originSlot.cx : slots[0].cx;
      const originY = originSlot ? originSlot.cy : slots[0].cy;

      const neighbors = slots
        .filter((s) => s.id !== 'logo')
        .map((s) => {
          const dx = s.cx - originX;
          const dy = s.cy - originY;
          return {
            ...s,
            dx,
            dy,
            dist: Math.hypot(dx, dy),
          };
        })
        .sort((a, b) => a.dist - b.dist || a.cy - b.cy || a.cx - b.cx);

      const maxDist = Math.max(1, neighbors[neighbors.length - 1]?.dist ?? 1);
      const targets: MobileRiffleTarget[] = [];

      if (originSlot) {
        const prevPose = mobilePoseRef.current[originSlot.id] ?? {
          tx: 0,
          ty: 0,
          scaleDelta: 0,
          rotateDeg: 0,
        };
        originSlot.el.style.willChange = 'transform';
        originSlot.el.style.zIndex = '6';
        targets.push({
          id: originSlot.id,
          isOrigin: true,
          delaySec: 0,
          durationSec: MOBILE_ORIGIN_DURATION_SEC,
          dipY: 2.2,
          dipScaleDelta: -0.024,
          liftY: -7.5,
          liftScaleDelta: 0.02,
          pushX: 0,
          tiltDeg: 0.95,
          residual: { ...prevPose },
        });
      }

      for (let idx = 0; idx < neighbors.length; idx++) {
        const n = neighbors[idx];
        const rank = idx + 1;
        const distRatio = n.dist / maxDist;
        // ~32-38ms radial stagger per card; farthest card starts at ~240ms, settles by ~740ms
        const delaySec = rank * 0.031 + distRatio * 0.023;
        const massFactor = clamp01((n.height - 130) / 260);
        const distAttenuation = 1 - 0.16 * distRatio;

        // Crisp vertical lift (-10.5px on heavy hero/ticket up to -17px on compact telemetry cards)
        const liftY = -(17.0 - massFactor * 4.6) * distAttenuation;
        const ux = n.dist > 1 ? n.dx / n.dist : 0;
        const pushX = ux * 4.8 * distAttenuation;

        // Gentle architectural Swiss-editorial tilt (±1.28° to ±2.05°), fanning outward when lateral
        const tiltMagnitude = (2.05 - massFactor * 0.68) * (1 - 0.08 * distRatio);
        const tiltSign =
          Math.abs(n.dx) > 36 ? (n.dx < 0 ? -1 : 1) : rank % 2 === 1 ? -1 : 1;

        const prevPose = mobilePoseRef.current[n.id] ?? {
          tx: 0,
          ty: 0,
          scaleDelta: 0,
          rotateDeg: 0,
        };
        n.el.style.willChange = 'transform';

        targets.push({
          id: n.id,
          isOrigin: false,
          delaySec,
          durationSec: MOBILE_CARD_DURATION_SEC,
          dipY: 3.2,
          dipScaleDelta: -0.035, // Exact scale(0.965) tactile cushion dip
          liftY,
          liftScaleDelta: 0.018, // Exact scale(1.018) architectural lift
          pushX,
          tiltDeg: tiltSign * tiltMagnitude,
          residual: { ...prevPose },
        });
      }

      mobileTargetsRef.current = targets;
      const totalDurationSec = targets.reduce(
        (max, t) => Math.max(max, t.delaySec + t.durationSec),
        MOBILE_ORIGIN_DURATION_SEC
      );

      const myGen = ++triggerGenRef.current;
      const startTs = performance.now();
      let swapped = false;
      setIsAnimating(true);

      const step = (now: number) => {
        if (myGen !== triggerGenRef.current) return;
        const elapsedSec = Math.max(0, (now - startTs) / 1000);

        if (!swapped && elapsedSec >= 0.22) {
          swapped = true;
          onMidSwap?.();
        }

        if (elapsedSec >= totalDurationSec) {
          if (!swapped) {
            swapped = true;
            onMidSwap?.();
          }
          mobileRafRef.current = 0;
          mobileTargetsRef.current = [];
          mobilePoseRef.current = {};
          clearPlateTransforms();
          setIsAnimating(false);
          return;
        }

        const residualWeight =
          elapsedSec >= MOBILE_RESIDUAL_DECAY_SEC
            ? 0
            : 1 - easeOutQuart(elapsedSec / MOBILE_RESIDUAL_DECAY_SEC);

        const activeTargets = mobileTargetsRef.current;
        for (let i = 0; i < activeTargets.length; i++) {
          const t = activeTargets[i];
          const el = plateRefs.current[t.id];
          if (!el) continue;

          const wave = evalMobileWave(t, elapsedSec - t.delaySec);
          const tx = t.residual.tx * residualWeight + wave.tx;
          const ty = t.residual.ty * residualWeight + wave.ty;
          const scaleDelta = t.residual.scaleDelta * residualWeight + wave.scaleDelta;
          const rotateDeg = t.residual.rotateDeg * residualWeight + wave.rotateDeg;

          let pose = mobilePoseRef.current[t.id];
          if (!pose) {
            pose = { tx, ty, scaleDelta, rotateDeg };
            mobilePoseRef.current[t.id] = pose;
          } else {
            pose.tx = tx;
            pose.ty = ty;
            pose.scaleDelta = scaleDelta;
            pose.rotateDeg = rotateDeg;
          }

          const scale = 1 + scaleDelta;
          el.style.transform = `translate3d(${tx.toFixed(2)}px, ${ty.toFixed(2)}px, 0) scale(${scale.toFixed(4)}) rotate(${rotateDeg.toFixed(3)}deg)`;
        }

        mobileRafRef.current = window.requestAnimationFrame(step);
      };

      mobileRafRef.current = window.requestAnimationFrame(step);
    },
    [clearPlateTransforms]
  );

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

      const stageEl = stageRef.current;
      if (!stageEl) {
        onEmptySwap?.();
        return;
      }

      // Mobile & Tablet (< 1100px): Tactile Telemetry Riffle without Planck.js or DebugOverlay
      if (window.innerWidth < DESKTOP_STAGE_MIN_WIDTH) {
        startMobileRiffle(onEmptySwap);
        return;
      }

      // Desktop (>= 1100px): 120Hz Planck.js rigid-body Burst -> Drop -> Fly-in + Wireframe
      if (mobileRafRef.current !== 0) {
        window.cancelAnimationFrame(mobileRafRef.current);
        mobileRafRef.current = 0;
        mobileTargetsRef.current = [];
        mobilePoseRef.current = {};
        clearPlateTransforms();
      }

      const myGen = ++triggerGenRef.current;
      const engine = await ensurePhysicsEngine();
      if (
        myGen !== triggerGenRef.current ||
        !engine ||
        !stageRef.current ||
        window.innerWidth < DESKTOP_STAGE_MIN_WIDTH
      ) {
        onEmptySwap?.();
        return;
      }

      // Interruptible: cleanly clear any mid-flight transform before measuring rest slots
      if (engine.isRunning()) {
        engine.stop();
        clearPlateTransforms();
      }
      const stageRect = stageRef.current.getBoundingClientRect();
      setStageSize((prev) =>
        prev.width === stageRect.width && prev.height === stageRect.height
          ? prev
          : { width: stageRect.width, height: stageRect.height }
      );
      const plates = measurePlates();
      if (plates.length === 0) {
        onEmptySwap?.();
        return;
      }

      // Prime GPU layers & pointer-events once per run rather than re-dirtying every frame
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
      setIsAnimating(true);
      engine.start(plates, stageRect.width, stageRect.height, onEmptySwap);
    },
    [clearPlateTransforms, ensurePhysicsEngine, measurePlates, startMobileRiffle]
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

      {/* =====================================================================
          THE EXACT 8-PLATE SCULPTURAL ASYMMETRIC DRIBBBLE ARTBOARD
          Desktop (≥1100px): Exact 1060×740 floating collage on open #EAEAE8 canvas
          Tablet (640–1099px): Curated 2-column magazine grid (max-w-680px)
          Mobile (<640px): Story-first visual priority (Hero -> Dates+Map -> PB -> 2-col Climb+Motion -> Brand -> Nav)
          ===================================================================== */}
      <div
        ref={stageRef}
        className="relative w-full max-sm:max-w-[460px] sm:max-[1100px]:max-w-[680px] max-[1100px]:grid max-[1100px]:grid-cols-2 max-[1100px]:gap-3 sm:max-[1100px]:gap-3.5 min-[1100px]:w-[1060px] min-[1100px]:h-[740px] min-[1100px]:block overflow-visible"
      >
        {/* Live 120Hz Box2D Wireframe Layer: lazy-loaded strictly on >= 1100px desktop */}
        {isAnimating && isDesktopStage && (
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
