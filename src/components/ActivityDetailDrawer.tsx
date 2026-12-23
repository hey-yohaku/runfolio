import {
  lazy,
  memo,
  Suspense,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import {
  Calendar,
  Flame,
  Footprints,
  Gauge,
  Heart,
  Mountain,
  Route,
  Timer,
  X,
} from 'lucide-react';
import type {
  RunActivity,
  RunSplit,
  RunTelemetryDetail,
  ThemeMode,
} from '../types/run';
import {
  RUN_TYPE_LABEL_ZH,
  formatDistance,
  formatDurationClock,
  formatPace,
  formatTimeOfDay,
  formatWeekdayZh,
} from '../utils/format';

const LazyRealStreetMap = lazy(() =>
  import('./RealStreetMap').then((m) => ({ default: m.RealStreetMap }))
);

export interface ActivityDetailDrawerProps {
  run: RunActivity | null;
  telemetry?: RunTelemetryDetail | null;
  isTelemetryLoading?: boolean;
  theme: ThemeMode;
  onClose: () => void;
}

type SplitIntensityKind = 'warmup' | 'active' | 'rest' | 'recovery' | 'cooldown';

type ExtendedRunSplit = RunSplit & {
  lapIndex?: number;
  distanceKm?: number;
  durationSec?: number;
  cadence?: number;
  intensity?: string;
};

const INTENSITY_LABEL_ZH: Record<SplitIntensityKind, string> = {
  warmup: '热身',
  active: '间歇',
  rest: '休息',
  recovery: '恢复',
  cooldown: '放松',
};

function normalizeSplitIntensity(raw?: string): SplitIntensityKind | null {
  if (!raw) return null;
  const v = raw.trim().toLowerCase();
  if (v === 'warmup' || v === 'warm_up') return 'warmup';
  if (v === 'active' || v === 'interval' || v === 'work') return 'active';
  if (v === 'rest') return 'rest';
  if (v === 'recovery') return 'recovery';
  if (v === 'cooldown' || v === 'cool_down') return 'cooldown';
  return null;
}

function hasStructuredIntensityList(splits: readonly ExtendedRunSplit[]): boolean {
  for (let i = 0; i < splits.length; i++) {
    const raw = splits[i].intensity?.trim().toLowerCase();
    const kind = normalizeSplitIntensity(raw);
    if (!kind) continue;
    if (kind !== 'active' || raw === 'interval') return true;
  }
  return false;
}

interface LocalTelemetrySeries {
  d: number[];
  t?: number[];
  p: number[];
  h: number[];
  c: number[];
}

type ExtendedTelemetryDetail = RunTelemetryDetail & {
  splits: ExtendedRunSplit[];
  laps?: ExtendedRunSplit[];
  series?: LocalTelemetrySeries;
};

type ExtendedRunActivity = RunActivity & {
  laps?: ExtendedRunSplit[];
  series?: LocalTelemetrySeries;
};

const EMPTY_RUNS: RunActivity[] = [];
const EXIT_DURATION_MS = 200;
const REDUCED_EXIT_DURATION_MS = 150;

const HR_ZONE_META = [
  { name: 'Z1', desc: '恢复', color: 'var(--ink-muted)' },
  { name: 'Z2', desc: '有氧', color: 'rgba(var(--iris-rgb), 0.42)' },
  { name: 'Z3', desc: '节奏', color: 'rgba(var(--iris-rgb), 0.72)' },
  { name: 'Z4', desc: '阈值', color: 'var(--iris)' },
  { name: 'Z5', desc: '无氧', color: 'var(--danger)' },
] as const;

function inferRunTypeBadge(run: RunActivity): { label: string; dotColor: string } {
  if (run.runType && RUN_TYPE_LABEL_ZH[run.runType]) {
    const label = RUN_TYPE_LABEL_ZH[run.runType];
    const dotColor =
      run.runType === 'race'
        ? 'var(--danger)'
        : run.runType === 'interval' || run.runType === 'tempo'
          ? 'var(--iris)'
          : run.runType === 'long' || run.runType === 'trail'
            ? 'var(--iris-dim)'
            : 'var(--ink-muted)';
    return { label, dotColor };
  }
  if (run.distanceKm >= 41.5) return { label: '全马', dotColor: 'var(--danger)' };
  if (run.distanceKm >= 20.8 && run.distanceKm <= 22.5) {
    return { label: '半马', dotColor: 'var(--iris)' };
  }
  if (run.distanceKm >= 16) return { label: '长距离', dotColor: 'var(--iris-dim)' };
  if (run.paceSecPerKm <= 268) return { label: '间歇跑', dotColor: 'var(--iris)' };
  if (run.paceSecPerKm <= 284) return { label: '节奏跑', dotColor: 'var(--iris)' };
  return { label: '轻松跑', dotColor: 'var(--ink-muted)' };
}

function formatRunPlace(run: RunActivity): string {
  const city = run.city?.trim() || '';
  const loc = run.location?.trim() || '';
  if (city && loc && loc !== city && loc !== `${city}市`) {
    return `${city} · ${loc}`;
  }
  return loc || city;
}

function round2(n: number): number {
  return Math.round(n * 100) / 100;
}

/**
 * Fritsch-Carlson monotone cubic Hermite spline (zero overshoot on interval HR spikes).
 */
function buildMonotoneCubicPath(pts: readonly [number, number][]): string {
  const n = pts.length;
  if (n === 0) return '';
  if (n === 1) return `M ${round2(pts[0][0])} ${round2(pts[0][1])}`;
  if (n === 2) {
    return `M ${round2(pts[0][0])} ${round2(pts[0][1])} L ${round2(pts[1][0])} ${round2(pts[1][1])}`;
  }

  const dx = new Array<number>(n - 1);
  const m = new Array<number>(n - 1);
  for (let i = 0; i < n - 1; i++) {
    const span = pts[i + 1][0] - pts[i][0];
    dx[i] = span > 0 ? span : 0.0001;
    m[i] = (pts[i + 1][1] - pts[i][1]) / dx[i];
  }

  const t = new Array<number>(n);
  t[0] = m[0];
  t[n - 1] = m[n - 2];
  for (let i = 1; i < n - 1; i++) {
    if (m[i - 1] * m[i] <= 0) {
      t[i] = 0;
    } else {
      const w1 = 2 * dx[i] + dx[i - 1];
      const w2 = dx[i] + 2 * dx[i - 1];
      t[i] = (w1 + w2) / (w1 / m[i - 1] + w2 / m[i]);
    }
  }

  for (let i = 0; i < n - 1; i++) {
    if (m[i] === 0) {
      t[i] = 0;
      t[i + 1] = 0;
      continue;
    }
    const alpha = t[i] / m[i];
    const beta = t[i + 1] / m[i];
    const mag = Math.hypot(alpha, beta);
    if (mag > 3) {
      const scale = 3 / mag;
      t[i] = scale * alpha * m[i];
      t[i + 1] = scale * beta * m[i];
    }
  }

  let d = `M ${round2(pts[0][0])} ${round2(pts[0][1])}`;
  for (let i = 0; i < n - 1; i++) {
    const h = dx[i] / 3;
    const cp1x = round2(pts[i][0] + h);
    const cp1y = round2(pts[i][1] + t[i] * h);
    const cp2x = round2(pts[i + 1][0] - h);
    const cp2y = round2(pts[i + 1][1] - t[i + 1] * h);
    const ex = round2(pts[i + 1][0]);
    const ey = round2(pts[i + 1][1]);
    d += ` C ${cp1x} ${cp1y}, ${cp2x} ${cp2y}, ${ex} ${ey}`;
  }
  return d;
}

function formatCumKmTick(km: number): string {
  const rounded = Math.round(Math.max(0, km) * 10) / 10;
  return Number.isInteger(rounded) ? `${rounded}K` : `${rounded.toFixed(1)}K`;
}

function buildXAxisTickIndices(
  cumKm: readonly number[],
  xOffsetsPx: readonly number[],
  plotW: number
): number[] {
  const n = cumKm.length;
  if (n <= 1) return n === 1 ? [0] : [];
  const minGapPx = 38;
  if (plotW < minGapPx) return [0];

  const totalSpanKm = Math.max(0, cumKm[n - 1] - cumKm[0]);
  const maxIntervals = Math.max(2, Math.floor(plotW / 44));
  const rawStep = totalSpanKm > 0 ? totalSpanKm / maxIntervals : 1;
  const niceSteps = [1, 2, 3, 5, 10, 15, 20];
  const step = niceSteps.find((s) => s >= rawStep) ?? Math.max(1, Math.ceil(rawStep));

  const indices: number[] = [0];
  if (n > 2 && totalSpanKm > 0) {
    const firstMark = Math.max(step, Math.ceil(cumKm[0] / step) * step);
    for (let m = firstMark; m < cumKm[n - 1]; m += step) {
      let bestIdx = -1;
      let bestDiff = Infinity;
      for (let i = indices[indices.length - 1] + 1; i < n - 1; i++) {
        const diff = Math.abs(cumKm[i] - m);
        if (diff < bestDiff) {
          bestDiff = diff;
          bestIdx = i;
        }
      }
      if (bestIdx > 0) {
        const xCur = xOffsetsPx[bestIdx];
        const xPrev = xOffsetsPx[indices[indices.length - 1]];
        if (xCur - xPrev >= minGapPx && plotW - xCur >= minGapPx) {
          indices.push(bestIdx);
        }
      }
    }
  }
  indices.push(n - 1);
  return indices;
}

type CurveMetricKey = 'pace' | 'hr' | 'cadence';
type CurveViewMode = 'all' | CurveMetricKey;

interface TelemetrySamplePoint {
  d: number;
  visD: number;
  t: number;
  p: number;
  h: number;
  c: number;
}

interface LapLookupRange {
  endKm: number;
  lapNum: number;
  intensity: SplitIntensityKind | null;
}

interface ResolvedCurvesData {
  samples: TelemetrySamplePoint[];
  lapsRange: LapLookupRange[];
  fastestPace: number;
  maxHrVal: number;
  maxCadenceVal: number;
}

function resolveTelemetrySamples(
  series: LocalTelemetrySeries | undefined,
  splits: readonly ExtendedRunSplit[],
  runMaxHr?: number
): ResolvedCurvesData {
  const hasStructured = hasStructuredIntensityList(splits);
  const lapsRange: LapLookupRange[] = [];
  let cumSplitKm = 0;
  for (let i = 0; i < splits.length; i++) {
    const s = splits[i];
    const dist =
      typeof s.distanceKm === 'number' && Number.isFinite(s.distanceKm)
        ? Math.max(0, s.distanceKm)
        : 1;
    cumSplitKm += dist;
    lapsRange.push({
      endKm: cumSplitKm,
      lapNum: s.lapIndex ?? s.km ?? i + 1,
      intensity: hasStructured ? normalizeSplitIntensity(s.intensity) : null,
    });
  }

  const samples: TelemetrySamplePoint[] = [];
  const hasValidSeries =
    Boolean(series) &&
    Array.isArray(series!.d) &&
    series!.d.length >= 2 &&
    Array.isArray(series!.p) &&
    series!.p.length === series!.d.length &&
    Array.isArray(series!.h) &&
    series!.h.length === series!.d.length &&
    Array.isArray(series!.c) &&
    series!.c.length === series!.d.length;

  if (hasValidSeries && series) {
    const n = series.d.length;
    const hasT = Array.isArray(series.t) && series.t.length === n;
    let prevVis = 0;
    for (let i = 0; i < n; i++) {
      const d = Number.isFinite(series.d[i]) ? Math.max(0, series.d[i]) : 0;
      const visD = i === 0 ? d : Math.max(d, prevVis + 0.002);
      prevVis = visD;
      samples.push({
        d,
        visD,
        t: hasT && Number.isFinite(series.t![i]) ? Math.max(0, series.t![i]) : 0,
        p: Number.isFinite(series.p[i]) && series.p[i] > 0 ? series.p[i] : 0,
        h: Number.isFinite(series.h[i]) && series.h[i] > 0 ? series.h[i] : 0,
        c: Number.isFinite(series.c[i]) && series.c[i] > 0 ? series.c[i] : 0,
      });
    }
  } else if (splits.length >= 2) {
    let curKm = 0;
    let curVis = 0;
    let curSec = 0;
    if (!hasStructured) {
      const s0 = splits[0];
      samples.push({
        d: 0,
        visD: 0,
        t: 0,
        p: s0.paceSec > 0 ? s0.paceSec : 0,
        h: s0.hr > 0 ? s0.hr : 0,
        c: s0.cadence && s0.cadence > 0 ? s0.cadence : 0,
      });
    }
    for (let i = 0; i < splits.length; i++) {
      const s = splits[i];
      const dist =
        typeof s.distanceKm === 'number' && Number.isFinite(s.distanceKm)
          ? Math.max(0, s.distanceKm)
          : 1;
      const dur =
        typeof s.durationSec === 'number' &&
        Number.isFinite(s.durationSec) &&
        s.durationSec > 0
          ? s.durationSec
          : s.paceSec > 0 && dist > 0
            ? Math.round(s.paceSec * dist)
            : 0;
      const p = Number.isFinite(s.paceSec) && s.paceSec > 0 ? s.paceSec : 0;
      const h = Number.isFinite(s.hr) && s.hr > 0 ? s.hr : 0;
      const c =
        typeof s.cadence === 'number' && Number.isFinite(s.cadence) && s.cadence > 0
          ? s.cadence
          : 0;

      if (hasStructured && dist > 0.02 && splits.length <= 48) {
        const marginKm = i === 0 ? 0 : Math.min(0.03, dist * 0.12);
        const startVis = i === 0 ? 0 : curVis + Math.max(0.005, marginKm);
        samples.push({
          d: round2(curKm + marginKm),
          visD: startVis,
          t: curSec,
          p,
          h,
          c,
        });
      }
      curKm += dist;
      curVis += dist > 0 ? dist : 0.05;
      curSec += dur;
      samples.push({
        d: round2(curKm),
        visD: curVis,
        t: curSec,
        p,
        h,
        c,
      });
    }
  }

  let fastestPace = Infinity;
  let maxHrVal =
    typeof runMaxHr === 'number' && Number.isFinite(runMaxHr) && runMaxHr > 0
      ? Math.round(runMaxHr)
      : 0;
  let maxCadenceVal = 0;
  for (let i = 0; i < samples.length; i++) {
    const pt = samples[i];
    if (pt.p > 0 && pt.p < fastestPace) fastestPace = pt.p;
    if (pt.h > maxHrVal) maxHrVal = Math.round(pt.h);
    if (pt.c > maxCadenceVal) maxCadenceVal = Math.round(pt.c);
  }

  return {
    samples,
    lapsRange,
    fastestPace: fastestPace === Infinity ? 0 : fastestPace,
    maxHrVal,
    maxCadenceVal,
  };
}

interface MetricLaneTick {
  y: number;
  label: string;
}

interface MetricLaneGeometry {
  key: CurveMetricKey;
  label: string;
  color: string;
  gradId: string;
  laneTop: number;
  laneBottom: number;
  ticks: MetricLaneTick[];
  segments: { line: string; area: string }[];
  soloDots: [number, number][];
  yCoords: (number | null)[];
}

const CURVE_METRIC_META: Record<
  CurveMetricKey,
  { label: string; color: string }
> = {
  pace: { label: '配速', color: 'var(--iris)' },
  hr: { label: '心率', color: 'var(--danger)' },
  cadence: { label: '步频', color: 'var(--cadence)' },
};

function buildMetricLaneGeometry(
  key: CurveMetricKey,
  samples: readonly TelemetrySamplePoint[],
  xCoords: readonly number[],
  laneTop: number,
  laneBottom: number,
  isSingleFocus: boolean,
  gradId: string
): MetricLaneGeometry {
  const n = samples.length;
  const meta = CURVE_METRIC_META[key];
  const padY = isSingleFocus ? 10 : 7;
  const plotTop = laneTop + padY;
  const plotBottom = laneBottom - padY;
  const plotH = Math.max(12, plotBottom - plotTop);

  const rawVals: number[] = [];
  for (let i = 0; i < n; i++) {
    const v =
      key === 'pace' ? samples[i].p : key === 'hr' ? samples[i].h : samples[i].c;
    if (v > 0) rawVals.push(v);
  }

  let toY: (v: number) => number;
  let ticks: MetricLaneTick[] = [];

  if (key === 'pace') {
    const fastestP = rawVals.length > 0 ? Math.min(...rawVals) : 270;
    const rawSlowestP = rawVals.length > 0 ? Math.max(...rawVals) : 360;
    const clampedSlowP = Math.max(
      fastestP + 16,
      Math.min(rawSlowestP, Math.round(fastestP * 2.1))
    );
    const span = Math.max(16, clampedSlowP - fastestP);
    const topSec = Math.max(90, fastestP - span * 0.08);
    const botSec = clampedSlowP + span * 0.08;
    const domSpan = Math.max(1, botSec - topSec);
    // Inverted Y-axis: faster pace (smaller sec/km) -> smaller SVG y (higher on chart)
    toY = (v: number) => {
      const clamped = Math.max(topSec, Math.min(botSec, v));
      return plotTop + ((clamped - topSec) / domSpan) * plotH;
    };
    const midP = Math.round((fastestP + clampedSlowP) / 2);
    ticks = isSingleFocus
      ? [
          { y: toY(fastestP), label: formatPace(fastestP) },
          { y: toY(midP), label: formatPace(midP) },
          { y: toY(clampedSlowP), label: formatPace(clampedSlowP) },
        ]
      : [
          { y: toY(fastestP), label: formatPace(fastestP) },
          { y: toY(clampedSlowP), label: formatPace(clampedSlowP) },
        ];
  } else if (key === 'hr') {
    const minVal = rawVals.length > 0 ? Math.min(...rawVals) : 120;
    const maxVal = rawVals.length > 0 ? Math.max(...rawVals) : 175;
    const low = Math.max(40, minVal - 5);
    const high = Math.max(low + 12, maxVal + 5);
    const domSpan = Math.max(1, high - low);
    toY = (v: number) => {
      const clamped = Math.max(low, Math.min(high, v));
      return plotTop + (1 - (clamped - low) / domSpan) * plotH;
    };
    const topTick = Math.max(minVal + 4, maxVal);
    const botTick = Math.min(topTick - 4, minVal);
    const midTick = Math.round((topTick + botTick) / 2);
    ticks = isSingleFocus
      ? [
          { y: toY(topTick), label: `${Math.round(topTick)}` },
          { y: toY(midTick), label: `${midTick}` },
          { y: toY(botTick), label: `${Math.round(botTick)}` },
        ]
      : [
          { y: toY(topTick), label: `${Math.round(topTick)}` },
          { y: toY(botTick), label: `${Math.round(botTick)}` },
        ];
  } else {
    const maxC = rawVals.length > 0 ? Math.max(...rawVals) : 186;
    const rawMinC = rawVals.length > 0 ? Math.min(...rawVals) : 164;
    const clampedMinC = Math.min(
      maxC - 8,
      Math.max(rawMinC, Math.round(maxC * 0.62))
    );
    const low = Math.max(60, clampedMinC - 4);
    const high = Math.max(low + 12, maxC + 4);
    const domSpan = Math.max(1, high - low);
    toY = (v: number) => {
      const clamped = Math.max(low, Math.min(high, v));
      return plotTop + (1 - (clamped - low) / domSpan) * plotH;
    };
    const topTick = maxC;
    const botTick = Math.min(maxC - 4, Math.max(clampedMinC, rawMinC));
    const midTick = Math.round((topTick + botTick) / 2);
    ticks = isSingleFocus
      ? [
          { y: toY(topTick), label: `${Math.round(topTick)}` },
          { y: toY(midTick), label: `${midTick}` },
          { y: toY(botTick), label: `${Math.round(botTick)}` },
        ]
      : [
          { y: toY(topTick), label: `${Math.round(topTick)}` },
          { y: toY(botTick), label: `${Math.round(botTick)}` },
        ];
  }

  const yCoords = new Array<number | null>(n);
  const segments: { line: string; area: string }[] = [];
  const soloDots: [number, number][] = [];
  let runPts: [number, number][] = [];
  const bY = round2(laneBottom);

  const flushRun = () => {
    if (runPts.length >= 2) {
      const line = buildMonotoneCubicPath(runPts);
      const firstX = round2(runPts[0][0]);
      const lastX = round2(runPts[runPts.length - 1][0]);
      segments.push({
        line,
        area: `${line} L ${lastX} ${bY} L ${firstX} ${bY} Z`,
      });
    } else if (runPts.length === 1) {
      soloDots.push(runPts[0]);
    }
    runPts = [];
  };

  for (let i = 0; i < n; i++) {
    const v =
      key === 'pace' ? samples[i].p : key === 'hr' ? samples[i].h : samples[i].c;
    if (v > 0) {
      const y = toY(v);
      yCoords[i] = y;
      runPts.push([xCoords[i], y]);
    } else {
      yCoords[i] = null;
      flushRun();
    }
  }
  flushRun();

  return {
    key,
    label: meta.label,
    color: meta.color,
    gradId,
    laneTop,
    laneBottom,
    ticks,
    segments,
    soloDots,
    yCoords,
  };
}

interface TelemetryCurvesChartProps {
  data: ResolvedCurvesData;
  fallbackFastestPace: number;
}

const TelemetryCurvesChart = memo(function TelemetryCurvesChart({
  data,
  fallbackFastestPace,
}: TelemetryCurvesChartProps) {
  const rawId = useId();
  const safeUid = useMemo(() => rawId.replace(/[^a-zA-Z0-9_-]/g, ''), [rawId]);
  const boxRef = useRef<HTMLDivElement | null>(null);
  const [chartW, setChartW] = useState<number>(468);
  const [mode, setMode] = useState<CurveViewMode>('all');
  const [activeIdx, setActiveIdx] = useState<number | null>(null);

  const { samples, lapsRange, fastestPace, maxHrVal, maxCadenceVal } = data;

  const availableMetrics = useMemo<CurveMetricKey[]>(() => {
    const list: CurveMetricKey[] = [];
    if (samples.some((pt) => pt.p > 0)) list.push('pace');
    if (samples.some((pt) => pt.h > 0)) list.push('hr');
    if (samples.some((pt) => pt.c > 0)) list.push('cadence');
    return list;
  }, [samples]);

  useEffect(() => {
    setActiveIdx(null);
  }, [samples]);

  useEffect(() => {
    if (mode !== 'all' && !availableMetrics.includes(mode)) {
      setMode('all');
    }
  }, [mode, availableMetrics]);

  useEffect(() => {
    const el = boxRef.current;
    if (!el || typeof ResizeObserver === 'undefined') return;
    const sync = () => {
      const w = Math.round(el.clientWidth);
      if (w >= 180) {
        setChartW((prev) => (prev === w ? prev : w));
      }
    };
    sync();
    const ro = new ResizeObserver(sync);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const effectiveMode: CurveViewMode =
    mode !== 'all' && availableMetrics.includes(mode) ? mode : 'all';

  const visibleMetrics = useMemo<CurveMetricKey[]>(() => {
    if (effectiveMode === 'all') return availableMetrics;
    return [effectiveMode];
  }, [effectiveMode, availableMetrics]);

  const padLeft = 38;
  const padRight = 6;
  const padBottom = 20;
  const isSingleFocus = visibleMetrics.length <= 1;
  const singlePlotTop = 6;
  const singlePlotH = 148;
  const stackedLaneH = 68;

  const {
    svgH,
    plotTop,
    plotBottom,
    xCoords,
    cumKm,
    xTickIndices,
    lanes,
  } = useMemo(() => {
    const n = samples.length;
    const pW = Math.max(1, chartW - padLeft - padRight);
    const minVis = n > 0 ? samples[0].visD : 0;
    const visSpan = n > 1 ? Math.max(0.0001, samples[n - 1].visD - minVis) : 1;
    const xOffsetsPx = new Array<number>(n);
    const xs = new Array<number>(n);
    const distArr = new Array<number>(n);
    for (let i = 0; i < n; i++) {
      const off = n > 1 ? ((samples[i].visD - minVis) / visSpan) * pW : pW * 0.5;
      xOffsetsPx[i] = off;
      xs[i] = padLeft + off;
      distArr[i] = samples[i].d;
    }

    const builtLanes: MetricLaneGeometry[] = [];
    if (isSingleFocus) {
      const mKey = visibleMetrics[0] ?? 'pace';
      const lTop = singlePlotTop;
      const lBot = singlePlotTop + singlePlotH;
      builtLanes.push(
        buildMetricLaneGeometry(
          mKey,
          samples,
          xs,
          lTop,
          lBot,
          true,
          `curve-grad-${mKey}-${safeUid}`
        )
      );
      return {
        svgH: lBot + padBottom,
        plotTop: lTop,
        plotBottom: lBot,
        xCoords: xs,
        cumKm: distArr,
        xTickIndices: buildXAxisTickIndices(distArr, xOffsetsPx, pW),
        lanes: builtLanes,
      };
    }

    for (let idx = 0; idx < visibleMetrics.length; idx++) {
      const mKey = visibleMetrics[idx];
      const lTop = idx * stackedLaneH;
      const lBot = (idx + 1) * stackedLaneH;
      builtLanes.push(
        buildMetricLaneGeometry(
          mKey,
          samples,
          xs,
          lTop,
          lBot,
          false,
          `curve-grad-${mKey}-${safeUid}`
        )
      );
    }
    const totalPlotBottom = visibleMetrics.length * stackedLaneH;
    return {
      svgH: totalPlotBottom + padBottom,
      plotTop: 0,
      plotBottom: totalPlotBottom,
      xCoords: xs,
      cumKm: distArr,
      xTickIndices: buildXAxisTickIndices(distArr, xOffsetsPx, pW),
      lanes: builtLanes,
    };
  }, [
    samples,
    chartW,
    isSingleFocus,
    visibleMetrics,
    safeUid,
  ]);

  const updatePointerIndex = useCallback(
    (e: ReactPointerEvent<HTMLDivElement>) => {
      const n = xCoords.length;
      if (n < 2) return;
      const rect = e.currentTarget.getBoundingClientRect();
      if (rect.width <= 0) return;
      const relX = ((e.clientX - rect.left) / rect.width) * chartW;
      let nearest = 0;
      let minDist = Math.abs(xCoords[0] - relX);
      for (let i = 1; i < n; i++) {
        const dist = Math.abs(xCoords[i] - relX);
        if (dist < minDist) {
          minDist = dist;
          nearest = i;
        }
      }
      setActiveIdx((prev) => (prev === nearest ? prev : nearest));
    },
    [xCoords, chartW]
  );

  const handlePointerLeave = useCallback((e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.pointerType !== 'touch') {
      setActiveIdx(null);
    }
  }, []);

  if (samples.length < 2 || availableMetrics.length === 0) return null;

  const safeIdx =
    activeIdx !== null && activeIdx >= 0 && activeIdx < samples.length
      ? activeIdx
      : null;
  const activePt = safeIdx !== null ? samples[safeIdx] : null;
  const activeX = safeIdx !== null ? xCoords[safeIdx] : null;

  let matchedLap: LapLookupRange | null = null;
  if (activePt && lapsRange.length > 0) {
    matchedLap = lapsRange[lapsRange.length - 1];
    for (let i = 0; i < lapsRange.length; i++) {
      if (activePt.d <= lapsRange[i].endKm + 0.005) {
        matchedLap = lapsRange[i];
        break;
      }
    }
  }

  const totalDistKm = samples[samples.length - 1]?.d ?? 0;
  const summaryFastest = fastestPace > 0 ? fastestPace : fallbackFastestPace;

  const filterPills: { key: CurveViewMode; label: string; dotColor?: string }[] =
    availableMetrics.length > 1
      ? [
          { key: 'all', label: '全部' },
          ...availableMetrics.map((k) => ({
            key: k,
            label: CURVE_METRIC_META[k].label,
            dotColor: CURVE_METRIC_META[k].color,
          })),
        ]
      : availableMetrics.map((k) => ({
          key: k,
          label: CURVE_METRIC_META[k].label,
          dotColor: CURVE_METRIC_META[k].color,
        }));

  return (
    <section className="mt-5">
      <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
        <h3
          className="text-xs font-semibold font-cjk tracking-[0.02em]"
          style={{ color: 'var(--ink-secondary)' }}
        >
          配速 · 心率 · 步频
        </h3>

        <div
          role="group"
          aria-label="切换趋势图"
          className="inline-flex items-center gap-1"
        >
          {filterPills.map((pill) => {
            const isSelected =
              availableMetrics.length <= 1 || effectiveMode === pill.key;
            return (
              <button
                key={pill.key}
                type="button"
                aria-pressed={isSelected}
                onClick={() => setMode(pill.key)}
                style={{
                  backgroundColor: isSelected
                    ? 'var(--surface-subtle)'
                    : 'transparent',
                  borderColor: isSelected ? 'var(--line-strong)' : 'var(--line)',
                  color: isSelected ? 'var(--ink)' : 'var(--ink-muted)',
                }}
                className="inline-flex items-center gap-1.5 rounded-[4px] border px-2 py-0.5 text-[11px] font-cjk font-medium leading-tight cursor-pointer transition-colors duration-100 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-[var(--surface-hover)] [@media(hover:hover)_and_(pointer:fine)]:hover:text-[var(--ink)]"
              >
                {pill.dotColor && (
                  <span
                    className="h-1.5 w-1.5 rounded-full shrink-0"
                    style={{ backgroundColor: pill.dotColor }}
                  />
                )}
                {pill.label}
              </button>
            );
          })}
        </div>
      </div>

      <div
        className="w-full rounded-[6px] border p-2.5 sm:p-3 select-none touch-pan-y"
        style={{
          borderColor: 'var(--line)',
          backgroundColor: 'var(--surface)',
        }}
      >
        {/* Top Live Telemetry Readout Bar (zero-jitter tabular DINish) */}
        <div
          className="mb-2 flex min-h-[22px] flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b pb-2 text-[11px]"
          style={{ borderColor: 'var(--line)' }}
        >
          {activePt ? (
            <>
              <div className="flex items-center gap-1.5 whitespace-nowrap leading-none">
                <span
                  className="font-din font-bold"
                  style={{ color: 'var(--ink)' }}
                >
                  {activePt.d.toFixed(2)} km
                </span>
                {activePt.t > 0 && (
                  <>
                    <span style={{ color: 'var(--ink-dimmed)' }}>·</span>
                    <span
                      className="font-din font-medium"
                      style={{ color: 'var(--ink-secondary)' }}
                    >
                      {formatDurationClock(activePt.t)}
                    </span>
                  </>
                )}
                {matchedLap && (
                  <span
                    className="inline-flex items-center gap-1 rounded-[3px] px-1.5 py-0.5 text-[10px] leading-none"
                    style={{
                      backgroundColor: 'var(--surface-subtle)',
                      color: 'var(--ink-secondary)',
                    }}
                  >
                    <span className="font-din font-semibold">
                      #{matchedLap.lapNum}
                    </span>
                    {matchedLap.intensity && (
                      <>
                        <span>·</span>
                        <span
                          className="font-cjk font-semibold"
                          style={{
                            color:
                              matchedLap.intensity === 'rest' ||
                              matchedLap.intensity === 'recovery'
                                ? 'var(--ink-muted)'
                                : 'var(--iris)',
                          }}
                        >
                          {INTENSITY_LABEL_ZH[matchedLap.intensity]}
                        </span>
                      </>
                    )}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-1.5 whitespace-nowrap font-din font-semibold leading-none">
                <span style={{ color: 'var(--iris)' }}>
                  {activePt.p > 0 ? formatPace(activePt.p) : '--'}
                </span>
                <span style={{ color: 'var(--ink-dimmed)' }}>·</span>
                <span style={{ color: 'var(--danger)' }}>
                  {activePt.h > 0 ? `${Math.round(activePt.h)} bpm` : '--'}
                </span>
                <span style={{ color: 'var(--ink-dimmed)' }}>·</span>
                <span style={{ color: 'var(--cadence)' }}>
                  {activePt.c > 0 ? `${Math.round(activePt.c)} spm` : '--'}
                </span>
              </div>
            </>
          ) : (
            <>
              <div
                className="flex items-center gap-1.5 whitespace-nowrap leading-none"
                style={{ color: 'var(--ink-muted)' }}
              >
                <span className="font-cjk">全程</span>
                <span
                  className="font-din font-medium"
                  style={{ color: 'var(--ink-secondary)' }}
                >
                  {totalDistKm.toFixed(2)} km
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 whitespace-nowrap leading-none">
                <span className="inline-flex items-baseline gap-1">
                  <span
                    className="font-cjk"
                    style={{ color: 'var(--ink-muted)' }}
                  >
                    最快
                  </span>
                  <span
                    className="font-din font-semibold"
                    style={{ color: 'var(--iris)' }}
                  >
                    {summaryFastest > 0 ? formatPace(summaryFastest) : '--'}
                  </span>
                </span>
                <span className="inline-flex items-baseline gap-1">
                  <span
                    className="font-cjk"
                    style={{ color: 'var(--ink-muted)' }}
                  >
                    最大
                  </span>
                  <span
                    className="font-din font-semibold"
                    style={{ color: 'var(--danger)' }}
                  >
                    {maxHrVal > 0 ? `${maxHrVal} bpm` : '--'}
                  </span>
                </span>
                <span className="inline-flex items-baseline gap-1">
                  <span
                    className="font-cjk"
                    style={{ color: 'var(--ink-muted)' }}
                  >
                    最大
                  </span>
                  <span
                    className="font-din font-semibold"
                    style={{ color: 'var(--cadence)' }}
                  >
                    {maxCadenceVal > 0 ? `${maxCadenceVal} spm` : '--'}
                  </span>
                </span>
              </div>
            </>
          )}
        </div>

        <div
          ref={boxRef}
          className="relative w-full"
          style={{ height: `${svgH}px` }}
          onPointerDown={updatePointerIndex}
          onPointerMove={updatePointerIndex}
          onPointerLeave={handlePointerLeave}
        >
          <svg
            viewBox={`0 0 ${chartW} ${svgH}`}
            className="block h-full w-full overflow-visible"
            role="img"
            aria-label="配速、心率与步频趋势图"
          >
            <defs>
              <linearGradient
                id={`curve-grad-pace-${safeUid}`}
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop offset="0%" stopColor="var(--iris)" stopOpacity="0.16" />
                <stop offset="100%" stopColor="var(--iris)" stopOpacity="0" />
              </linearGradient>
              <linearGradient
                id={`curve-grad-hr-${safeUid}`}
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop offset="0%" stopColor="var(--danger)" stopOpacity="0.16" />
                <stop offset="100%" stopColor="var(--danger)" stopOpacity="0" />
              </linearGradient>
              <linearGradient
                id={`curve-grad-cadence-${safeUid}`}
                x1="0"
                y1="0"
                x2="0"
                y2="1"
              >
                <stop
                  offset="0%"
                  stopColor="var(--cadence)"
                  stopOpacity="0.16"
                />
                <stop
                  offset="100%"
                  stopColor="var(--cadence)"
                  stopOpacity="0"
                />
              </linearGradient>
            </defs>

            {lanes.map((lane, laneIdx) => {
              const midY = round2((lane.laneTop + lane.laneBottom) / 2);
              return (
                <g key={lane.key}>
                  {/* Grid lines + Y-axis labels */}
                  {isSingleFocus ? (
                    lane.ticks.map((tk, tIdx) => (
                      <g key={tIdx}>
                        <line
                          x1={padLeft}
                          y1={round2(tk.y)}
                          x2={chartW - padRight}
                          y2={round2(tk.y)}
                          stroke="var(--line)"
                          strokeDasharray="3 3"
                          strokeWidth="1"
                        />
                        <text
                          x={padLeft - 6}
                          y={round2(tk.y + 3.5)}
                          textAnchor="end"
                          fontFamily="DINish, sans-serif"
                          fontSize="10.5"
                          fill="var(--ink-muted)"
                        >
                          {tk.label}
                        </text>
                      </g>
                    ))
                  ) : (
                    <>
                      <line
                        x1={padLeft}
                        y1={midY}
                        x2={chartW - padRight}
                        y2={midY}
                        stroke="var(--line)"
                        strokeDasharray="3 3"
                        strokeWidth="1"
                        opacity="0.7"
                      />
                      {lane.ticks.map((tk, tIdx) => (
                        <text
                          key={tIdx}
                          x={padLeft - 6}
                          y={round2(tk.y + 3.5)}
                          textAnchor="end"
                          fontFamily="DINish, sans-serif"
                          fontSize="10"
                          fill="var(--ink-muted)"
                        >
                          {tk.label}
                        </text>
                      ))}
                      <text
                        x={padLeft + 4}
                        y={round2(lane.laneTop + 12)}
                        fontFamily="OPPO Sans 4.0, PingFang SC, sans-serif"
                        fontSize="10"
                        fontWeight="600"
                        fill={lane.color}
                        opacity="0.88"
                      >
                        {lane.label}
                      </text>
                    </>
                  )}

                  {/* Area + Smooth Monotone Cubic Spline */}
                  {lane.segments.map((seg, sIdx) => (
                    <g key={sIdx}>
                      <path d={seg.area} fill={`url(#${lane.gradId})`} />
                      <path
                        d={seg.line}
                        fill="none"
                        stroke={lane.color}
                        strokeWidth={isSingleFocus ? '2' : '1.75'}
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                    </g>
                  ))}

                  {lane.soloDots.map((pt, dIdx) => (
                    <circle
                      key={dIdx}
                      cx={round2(pt[0])}
                      cy={round2(pt[1])}
                      r="2.6"
                      fill={lane.color}
                    />
                  ))}

                  {/* Lane separator hairline */}
                  {!isSingleFocus && laneIdx < lanes.length && (
                    <line
                      x1={padLeft}
                      y1={round2(lane.laneBottom)}
                      x2={chartW - padRight}
                      y2={round2(lane.laneBottom)}
                      stroke="var(--line)"
                      strokeWidth="1"
                    />
                  )}
                </g>
              );
            })}

            {/* Shared Bottom X-axis */}
            {xTickIndices.map((ptIdx, pos) => {
              const x = round2(xCoords[ptIdx]);
              const anchor =
                pos === 0
                  ? 'start'
                  : pos === xTickIndices.length - 1
                    ? 'end'
                    : 'middle';
              return (
                <text
                  key={ptIdx}
                  x={x}
                  y={svgH - 3}
                  textAnchor={anchor}
                  fontFamily="DINish, sans-serif"
                  fontSize="10.5"
                  fill="var(--ink-muted)"
                >
                  {formatCumKmTick(cumKm[ptIdx])}
                </text>
              );
            })}

            {/* Continuous synchronized crosshair + active dots across all lanes */}
            {activeX !== null && safeIdx !== null && (
              <g pointerEvents="none">
                <line
                  x1={round2(activeX)}
                  y1={round2(plotTop)}
                  x2={round2(activeX)}
                  y2={round2(plotBottom)}
                  stroke="var(--line-strong)"
                  strokeDasharray="3 3"
                  strokeWidth="1"
                />
                {lanes.map((lane) => {
                  const yVal = lane.yCoords[safeIdx];
                  if (yVal === null) return null;
                  return (
                    <g key={lane.key}>
                      <circle
                        cx={round2(activeX)}
                        cy={round2(yVal)}
                        r="5.5"
                        fill={lane.color}
                        opacity="0.2"
                      />
                      <circle
                        cx={round2(activeX)}
                        cy={round2(yVal)}
                        r="3.3"
                        fill={lane.color}
                        stroke="var(--surface)"
                        strokeWidth="1.5"
                      />
                    </g>
                  );
                })}
              </g>
            )}
          </svg>
        </div>
      </div>
    </section>
  );
});

export function ActivityDetailDrawer({
  run,
  telemetry,
  isTelemetryLoading = false,
  theme,
  onClose,
}: ActivityDetailDrawerProps) {
  const [latchedRun, setLatchedRun] = useState<RunActivity | null>(run);
  const [latchedTelemetry, setLatchedTelemetry] = useState<
    RunTelemetryDetail | null | undefined
  >(telemetry);

  const panelRef = useRef<HTMLElement | null>(null);
  const closeBtnRef = useRef<HTMLButtonElement | null>(null);
  const scrollBodyRef = useRef<HTMLDivElement | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const isOpen = Boolean(run);
  const hasLatchedRun = latchedRun !== null;

  useEffect(() => {
    if (run) {
      setLatchedRun(run);
      setLatchedTelemetry(telemetry);
    }
  }, [run, telemetry]);

  useEffect(() => {
    if (isOpen || !hasLatchedRun) return;
    const prefersReduced =
      typeof window !== 'undefined' &&
      (window.matchMedia?.('(prefers-reduced-motion: reduce)').matches ?? false);
    const timer = window.setTimeout(
      () => {
        setLatchedRun(null);
        setLatchedTelemetry(null);
      },
      prefersReduced ? REDUCED_EXIT_DURATION_MS : EXIT_DURATION_MS
    );
    return () => window.clearTimeout(timer);
  }, [isOpen, hasLatchedRun]);

  // Key focus-trap, Escape listener, and scrollbar-compensated scroll lock strictly on boolean isOpen
  useEffect(() => {
    if (!isOpen) return;

    const previousFocus =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const scrollbarW = Math.max(
      0,
      window.innerWidth - document.documentElement.clientWidth
    );
    const body = document.body;
    const header = document.querySelector<HTMLElement>('header');

    const prevBodyOverflow = body.style.overflow;
    const prevBodyPaddingRight = body.style.paddingRight;
    const prevHeaderPaddingRight = header ? header.style.paddingRight : '';

    if (scrollbarW > 0) {
      const baseBodyPad =
        parseFloat(window.getComputedStyle(body).paddingRight) || 0;
      body.style.paddingRight = `${baseBodyPad + scrollbarW}px`;
      if (header) {
        const baseHeaderPad =
          parseFloat(window.getComputedStyle(header).paddingRight) || 0;
        header.style.paddingRight = `${baseHeaderPad + scrollbarW}px`;
      }
    }
    body.style.overflow = 'hidden';

    closeBtnRef.current?.focus({ preventScroll: true });

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onCloseRef.current();
        return;
      }
      if (e.key === 'Tab') {
        const panel = panelRef.current;
        if (!panel) return;
        const nodes = panel.querySelectorAll<HTMLElement>(
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])'
        );
        const focusable = Array.from(nodes).filter(
          (el) => el.tabIndex >= 0 && el.getClientRects().length > 0
        );
        if (focusable.length === 0) {
          e.preventDefault();
          panel.focus({ preventScroll: true });
          return;
        }
        const first = focusable[0];
        const last = focusable[focusable.length - 1];
        const active = document.activeElement;
        if (e.shiftKey) {
          if (active === first || active === panel || !panel.contains(active)) {
            e.preventDefault();
            last.focus();
          }
        } else if (active === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };

    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      body.style.overflow = prevBodyOverflow;
      body.style.paddingRight = prevBodyPaddingRight;
      if (header) {
        header.style.paddingRight = prevHeaderPaddingRight;
      }
      if (previousFocus && previousFocus.isConnected) {
        previousFocus.focus({ preventScroll: true });
      }
    };
  }, [isOpen]);

  const activeRun = run ?? latchedRun;
  const activeTelemetry = run ? telemetry : latchedTelemetry;
  const isEffectiveLoading = Boolean(run && isTelemetryLoading);

  useEffect(() => {
    if (activeRun?.id && scrollBodyRef.current) {
      scrollBodyRef.current.scrollTop = 0;
    }
  }, [activeRun?.id]);

  const handleRequestClose = useCallback(() => {
    if (!isOpen) return;
    onCloseRef.current();
  }, [isOpen]);

  const route = useMemo(() => {
    if (!activeRun) return [];
    if (activeTelemetry?.route && activeTelemetry.route.length >= 2) {
      return activeTelemetry.route;
    }
    return activeRun.gpsPoints ?? [];
  }, [activeRun, activeTelemetry]);

  const hydratedRun = useMemo(() => {
    if (!activeRun) return null;
    if (route === activeRun.gpsPoints) return activeRun;
    return { ...activeRun, gpsPoints: route };
  }, [activeRun, route]);

  const splits = useMemo<ExtendedRunSplit[]>(() => {
    if (!activeRun) return [];
    const teleSplits = (activeTelemetry as ExtendedTelemetryDetail | null | undefined)?.splits;
    if (teleSplits?.length) return teleSplits;
    if (activeRun.splits?.length) return activeRun.splits as ExtendedRunSplit[];
    return (activeRun.paceSplits ?? []).map((p, i) => ({
      km: i + 1,
      paceSec: p,
      hr: 0,
      elevM: 0,
    }));
  }, [activeRun, activeTelemetry]);

  const laps = useMemo<ExtendedRunSplit[]>(() => {
    if (!activeRun) return [];
    const teleLaps = (activeTelemetry as ExtendedTelemetryDetail | null | undefined)?.laps;
    if (teleLaps?.length) return teleLaps;
    const runLaps = (activeRun as RunActivity & { laps?: ExtendedRunSplit[] }).laps;
    if (runLaps?.length) return runLaps;
    return [];
  }, [activeRun, activeTelemetry]);

  const displayedSplits = splits.length > 0 ? splits : laps;
  const hasStructuredIntensity = useMemo(
    () => hasStructuredIntensityList(displayedSplits),
    [displayedSplits]
  );

  const { fastest, slowest } = useMemo(() => {
    let activeMin = Infinity;
    let activeMax = 0;
    let allMin = Infinity;
    let allMax = 0;
    for (let i = 0; i < displayedSplits.length; i++) {
      const s = displayedSplits[i];
      const p = s.paceSec;
      if (!Number.isFinite(p) || p <= 0) continue;
      if (p < allMin) allMin = p;
      if (p > allMax) allMax = p;
      const kind = hasStructuredIntensity
        ? normalizeSplitIntensity(s.intensity)
        : null;
      if (kind !== 'rest' && kind !== 'recovery') {
        if (p < activeMin) activeMin = p;
        if (p > activeMax) activeMax = p;
      }
    }
    if (activeMin !== Infinity) {
      return { fastest: activeMin, slowest: activeMax };
    }
    if (allMin !== Infinity) {
      return { fastest: allMin, slowest: allMax };
    }
    return { fastest: 0, slowest: 0 };
  }, [displayedSplits, hasStructuredIntensity]);

  const hasSplitCadence = useMemo(
    () =>
      displayedSplits.some(
        (s) => typeof s.cadence === 'number' && Number.isFinite(s.cadence) && s.cadence > 0
      ),
    [displayedSplits]
  );

  const hrZones = useMemo<number[]>(() => {
    if (!activeRun) return [];
    if (activeTelemetry?.hrZones?.length) return activeTelemetry.hrZones;
    return activeRun.hrZones ?? [];
  }, [activeRun, activeTelemetry]);

  const hrZoneTotal = useMemo(() => {
    let total = 0;
    for (let i = 0; i < hrZones.length; i++) {
      const v = hrZones[i];
      if (Number.isFinite(v) && v > 0) total += v;
    }
    return total;
  }, [hrZones]);

  const curvesData = useMemo<ResolvedCurvesData>(() => {
    if (!activeRun) {
      return {
        samples: [],
        lapsRange: [],
        fastestPace: 0,
        maxHrVal: 0,
        maxCadenceVal: 0,
      };
    }
    const rawSeries =
      (activeTelemetry as ExtendedTelemetryDetail | null | undefined)?.series ??
      (activeRun as ExtendedRunActivity).series;
    return resolveTelemetrySamples(rawSeries, displayedSplits, activeRun.maxHr);
  }, [activeRun, activeTelemetry, displayedSplits]);

  if (!activeRun) return null;

  const badge = inferRunTypeBadge(activeRun);
  const place = formatRunPlace(activeRun);
  const dateDot = (activeRun.date || '').replace(/-/g, '.');
  const weekday = formatWeekdayZh(activeRun.date || '');
  const timeOfDay = formatTimeOfDay(activeRun.startedAt || '');

  const hasAvgHr =
    typeof activeRun.avgHr === 'number' &&
    Number.isFinite(activeRun.avgHr) &&
    activeRun.avgHr > 0;
  const hasMaxHr =
    typeof activeRun.maxHr === 'number' &&
    Number.isFinite(activeRun.maxHr) &&
    activeRun.maxHr > 0;
  const hasCadence =
    typeof activeRun.cadence === 'number' &&
    Number.isFinite(activeRun.cadence) &&
    activeRun.cadence > 0;
  const hasElev =
    typeof activeRun.elevationGainM === 'number' &&
    Number.isFinite(activeRun.elevationGainM);
  const hasCalories =
    typeof activeRun.calories === 'number' &&
    Number.isFinite(activeRun.calories) &&
    activeRun.calories > 0;

  const stats = [
    {
      icon: Route,
      label: '距离',
      value: formatDistance(activeRun.distanceKm, 2),
      unit: 'km',
    },
    {
      icon: Timer,
      label: '用时',
      value: formatDurationClock(activeRun.durationSec),
      unit: '',
    },
    {
      icon: Gauge,
      label: '平均配速',
      value: formatPace(activeRun.paceSecPerKm),
      unit: '/km',
    },
    {
      icon: Heart,
      label: '心率',
      value: hasAvgHr ? `${Math.round(activeRun.avgHr!)}` : '--',
      unit: hasAvgHr
        ? hasMaxHr
          ? `max ${Math.round(activeRun.maxHr!)}`
          : 'bpm'
        : '',
    },
    {
      icon: Footprints,
      label: '平均步频',
      value: hasCadence ? `${Math.round(activeRun.cadence!)}` : '--',
      unit: hasCadence ? 'spm' : '',
    },
    {
      icon: Mountain,
      label: '累计爬升',
      value: hasElev ? `${Math.round(activeRun.elevationGainM!)}` : '--',
      unit: hasElev ? 'm' : '',
    },
    {
      icon: Flame,
      label: '消耗',
      value: hasCalories
        ? `${Math.round(activeRun.calories!).toLocaleString('en-US')}`
        : '--',
      unit: hasCalories ? 'kcal' : '',
    },
    {
      icon: Calendar,
      label: '出发时间',
      value: timeOfDay || '--',
      unit: weekday,
    },
  ];

  const hasAnyHrEvidence = hasAvgHr || displayedSplits.some((s) => s.hr > 0);
  const canRenderClientMap = typeof window !== 'undefined';
  const drawerState = isOpen ? 'open' : 'closing';
  const paceSpan = slowest - fastest;

  return (
    <div
      className="fixed inset-0 z-50 flex items-end justify-center sm:px-6"
      aria-hidden={!isOpen || undefined}
    >
      <div
        data-state={drawerState}
        className="activity-drawer-backdrop absolute inset-0"
        onClick={handleRequestClose}
        aria-hidden="true"
      />

      <aside
        ref={panelRef}
        id="activity-detail-drawer"
        role="dialog"
        aria-modal="true"
        aria-labelledby="activity-drawer-title"
        tabIndex={-1}
        data-state={drawerState}
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--line)',
        }}
        className="activity-drawer-panel relative z-10 w-full sm:max-w-[780px] max-h-[90dvh] sm:max-h-[86dvh] mt-auto rounded-t-[10px] border-t sm:border-x flex flex-col shadow-2xl focus:outline-none"
      >
        {/* Top sheet drag-bar indicator */}
        <div
          className="flex justify-center pt-2.5 pb-0.5 shrink-0"
          aria-hidden="true"
        >
          <span
            className="h-1 w-9 rounded-full"
            style={{ backgroundColor: 'var(--line-strong)' }}
          />
        </div>

        {/* Sticky Sheet Header */}
        <div
          className="flex items-start justify-between gap-3 border-b px-5 sm:px-7 py-3.5 sm:py-4 shrink-0"
          style={{ borderColor: 'var(--line)' }}
        >
          <div className="min-w-0">
            <div
              className="flex flex-wrap items-center gap-2 text-[11px]"
              style={{ color: 'var(--ink-muted)' }}
            >
              <span
                className="inline-flex items-center gap-1.5 rounded-[4px] border px-2 py-0.5 font-cjk font-semibold"
                style={{
                  backgroundColor: 'var(--surface-subtle)',
                  borderColor: 'var(--line)',
                  color: 'var(--ink)',
                }}
              >
                <span
                  className="h-1.5 w-1.5 rounded-full shrink-0"
                  style={{ backgroundColor: badge.dotColor }}
                />
                {badge.label}
              </span>
              <span className="whitespace-nowrap">
                <span className="font-din">{dateDot}</span>
                {(weekday || timeOfDay) && (
                  <>
                    {' · '}
                    {weekday && <span className="font-cjk">{weekday}</span>}
                    {weekday && timeOfDay ? ' ' : ''}
                    {timeOfDay && <span className="font-din">{timeOfDay}</span>}
                  </>
                )}
              </span>
            </div>

            <h2
              id="activity-drawer-title"
              className="mt-2 truncate text-lg font-bold tracking-tight font-cjk"
              style={{ color: 'var(--ink)' }}
            >
              {activeRun.title}
            </h2>

            {place && (
              <div
                className="mt-0.5 truncate text-[11px] font-cjk"
                style={{ color: 'var(--ink-muted)' }}
              >
                {place}
              </div>
            )}
          </div>

          <button
            ref={closeBtnRef}
            type="button"
            onClick={handleRequestClose}
            aria-label="关闭详情"
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--line)',
              color: 'var(--ink-secondary)',
            }}
            className="max-sm:w-11 max-sm:h-11 sm:w-9 sm:h-9 shrink-0 inline-flex items-center justify-center rounded-[4px] border cursor-pointer transition-[transform,background-color,color] duration-150 ease-[var(--ease-out)] [@media(hover:hover)_and_(pointer:fine)]:hover:bg-[var(--surface-hover)] [@media(hover:hover)_and_(pointer:fine)]:hover:text-[var(--ink)] active:scale-[0.97] motion-reduce:active:scale-100"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Telemetry Body */}
        <div
          ref={scrollBodyRef}
          className="flex-1 overflow-y-auto overscroll-contain px-5 sm:px-7 pt-5 pb-[max(1.5rem,env(safe-area-inset-bottom))]"
        >
          {/* Primary Distance Readout */}
          <div className="flex items-baseline gap-2">
            <span
              className="font-din text-[44px] sm:text-5xl font-bold leading-none tracking-[-0.03em]"
              style={{ color: 'var(--ink)' }}
            >
              {formatDistance(activeRun.distanceKm, 2)}
            </span>
            <span
              className="font-din text-sm font-semibold tracking-[0.04em]"
              style={{ color: 'var(--ink-muted)' }}
            >
              KM
            </span>
          </div>

          {/* 8-Stat Summary Grid */}
          <div
            className="mt-4 grid grid-cols-2 gap-x-3 gap-y-3.5 border-y py-3.5 sm:grid-cols-4"
            style={{ borderColor: 'var(--line)' }}
          >
            {stats.map((s) => (
              <div key={s.label} className="min-w-0">
                <div
                  className="flex items-center gap-1 text-[11px] font-cjk"
                  style={{ color: 'var(--ink-muted)' }}
                >
                  <s.icon className="w-3 h-3 shrink-0" />
                  <span className="truncate">{s.label}</span>
                </div>
                <div
                  className="mt-1.5 font-din text-sm font-bold leading-none whitespace-nowrap"
                  style={{ color: 'var(--ink)' }}
                >
                  {s.value}
                  {s.unit && (
                    <span
                      className="ml-1 text-[11px] font-medium font-cjk"
                      style={{ color: 'var(--ink-muted)' }}
                    >
                      {s.unit}
                    </span>
                  )}
                </div>
              </div>
            ))}
          </div>

          {/* Interactive Street GPS Route */}
          <section className="mt-5">
            <h3
              className="mb-2 text-xs font-semibold font-cjk tracking-[0.02em]"
              style={{ color: 'var(--ink-secondary)' }}
            >
              GPS 轨迹
            </h3>
            <div
              className="relative isolate h-[220px] sm:h-[252px] w-full rounded-[4px] border overflow-hidden"
              style={{
                borderColor: 'var(--line)',
                backgroundColor: 'var(--surface-subtle)',
              }}
            >
              {route.length >= 2 ? (
                canRenderClientMap ? (
                  <Suspense
                    fallback={
                      <div
                        className="flex h-full w-full items-center justify-center text-xs font-cjk"
                        style={{
                          backgroundColor: 'var(--surface-subtle)',
                          color: 'var(--ink-muted)',
                        }}
                      >
                        正在加载…
                      </div>
                    }
                  >
                    <LazyRealStreetMap
                      runs={EMPTY_RUNS}
                      focusedRun={hydratedRun}
                      theme={theme}
                      mapStyle="streets"
                      interactive={true}
                      dragEnabled={true}
                      showZoomControl={true}
                      showAttribution={true}
                      leftPaddingPx={28}
                      bottomPaddingPx={28}
                    />
                  </Suspense>
                ) : (
                  <div
                    className="flex h-full w-full items-center justify-center text-xs font-cjk"
                    style={{
                      backgroundColor: 'var(--surface-subtle)',
                      color: 'var(--ink-muted)',
                    }}
                  >
                    正在加载…
                  </div>
                )
              ) : isEffectiveLoading ? (
                <div
                  role="status"
                  aria-live="polite"
                  className="flex h-full w-full items-center justify-center text-xs font-cjk"
                  style={{
                    backgroundColor: 'var(--surface-subtle)',
                    color: 'var(--ink-muted)',
                  }}
                >
                  正在加载…
                </div>
              ) : (
                <div
                  className="flex h-full w-full items-center justify-center text-xs font-cjk"
                  style={{
                    backgroundColor: 'var(--surface-subtle)',
                    color: 'var(--ink-muted)',
                  }}
                >
                  该记录没有 GPS 轨迹数据
                </div>
              )}
            </div>
          </section>

          {/* Garmin Connect Native Laps */}
          <section className="mt-5">
            <div className="mb-2.5 flex flex-wrap items-center justify-between gap-2">
              <h3
                className="text-xs font-semibold font-cjk tracking-[0.02em]"
                style={{ color: 'var(--ink-secondary)' }}
              >
                分段配速
              </h3>

              {displayedSplits.length > 0 && fastest > 0 && (
                <span
                  className="text-[11px] whitespace-nowrap"
                  style={{ color: 'var(--ink-muted)' }}
                >
                  <span className="font-cjk">最快</span>{' '}
                  <span
                    className="font-din font-semibold"
                    style={{ color: 'var(--iris)' }}
                  >
                    {formatPace(fastest)}
                  </span>
                  {' · '}
                  <span className="font-cjk">最慢</span>{' '}
                  <span className="font-din">{formatPace(slowest)}</span>
                </span>
              )}
            </div>

            {displayedSplits.length === 0 ? (
              <div
                className="rounded-[4px] border px-4 py-5 text-center text-xs font-cjk"
                style={{
                  borderColor: 'var(--line)',
                  backgroundColor: 'var(--surface-subtle)',
                  color: 'var(--ink-muted)',
                }}
              >
                {isEffectiveLoading ? '正在加载…' : '该记录暂无分段数据'}
              </div>
            ) : (
              <div
                role="table"
                aria-label="分段配速表"
                className="rounded-[6px] border overflow-hidden"
                style={{
                  borderColor: 'var(--line)',
                  backgroundColor: 'var(--surface)',
                }}
              >
                <div role="rowgroup">
                  <div
                    role="row"
                    className="flex items-center gap-1.5 sm:gap-3 border-b px-2.5 sm:px-4 py-2 text-[11px] font-cjk font-medium"
                    style={{
                      borderColor: 'var(--line)',
                      backgroundColor: 'var(--surface-subtle)',
                      color: 'var(--ink-muted)',
                    }}
                  >
                    <div
                      role="columnheader"
                      className={`${
                        hasStructuredIntensity
                          ? 'w-[52px] sm:w-[72px]'
                          : 'w-7 sm:w-10'
                      } shrink-0 whitespace-nowrap`}
                    >
                      分段
                    </div>
                    <div
                      role="columnheader"
                      className="w-[50px] sm:w-[108px] shrink-0 whitespace-nowrap"
                    >
                      <span className="sm:hidden">用时/距离</span>
                      <span className="max-sm:hidden">用时 · 距离</span>
                    </div>
                    <div
                      role="columnheader"
                      className="w-10 sm:w-12 shrink-0 whitespace-nowrap"
                    >
                      配速
                    </div>
                    <div
                      role="columnheader"
                      aria-label="配速条"
                      className="flex-1 min-w-[36px]"
                    />
                    <div
                      role="columnheader"
                      className="w-8 sm:w-14 shrink-0 text-right whitespace-nowrap"
                    >
                      心率
                    </div>
                    {hasSplitCadence && (
                      <div
                        role="columnheader"
                        className="hidden sm:block sm:w-14 shrink-0 text-right whitespace-nowrap"
                      >
                        步频
                      </div>
                    )}
                    <div
                      role="columnheader"
                      className="w-8 sm:w-11 shrink-0 text-right whitespace-nowrap"
                    >
                      爬升
                    </div>
                  </div>
                </div>

                <div
                  role="rowgroup"
                  className="divide-y"
                  style={{ borderColor: 'var(--line)' }}
                >
                  {displayedSplits.map((s, i) => {
                    const rowNum = s.lapIndex ?? s.km ?? i + 1;
                    const intensityKind = hasStructuredIntensity
                      ? normalizeSplitIntensity(s.intensity)
                      : null;
                    const isRestLap =
                      intensityKind === 'rest' || intensityKind === 'recovery';
                    const distKm =
                      typeof s.distanceKm === 'number' &&
                      Number.isFinite(s.distanceKm)
                        ? Math.max(0, s.distanceKm)
                        : 1;
                    const effectiveDurationSec =
                      typeof s.durationSec === 'number' &&
                      Number.isFinite(s.durationSec) &&
                      s.durationSec > 0
                        ? s.durationSec
                        : s.paceSec > 0 && distKm > 0
                          ? Math.round(s.paceSec * distKm)
                          : 0;

                    const isFastest =
                      !isRestLap && fastest > 0 && s.paceSec === fastest;
                    const norm =
                      s.paceSec > 0 && paceSpan > 0
                        ? (slowest - s.paceSec) / paceSpan
                        : s.paceSec > 0
                          ? 1
                          : 0;
                    const clampedNorm = Math.max(0, Math.min(1, norm));
                    const fillRatio =
                      s.paceSec > 0
                        ? isRestLap
                          ? 0.22 + clampedNorm * 0.48
                          : 0.32 + clampedNorm * 0.68
                        : 0;
                    const widthPct = Math.round(fillRatio * 1000) / 10;
                    const barColor = isFastest
                      ? 'var(--iris-bright)'
                      : isRestLap
                        ? 'var(--line)'
                        : 'rgba(var(--iris-rgb), 0.30)';

                    const elevVal = Number.isFinite(s.elevM)
                      ? Math.round(s.elevM)
                      : 0;

                    return (
                      <div
                        key={`lap-${rowNum}-${i}`}
                        role="row"
                        style={{ borderColor: 'var(--line)' }}
                        className="flex items-center gap-1.5 sm:gap-3 px-2.5 sm:px-4 py-2 transition-colors duration-100 [@media(hover:hover)_and_(pointer:fine)]:hover:bg-[var(--surface-hover)]"
                      >
                        <div
                          role="cell"
                          className={`${
                            hasStructuredIntensity
                              ? 'w-[52px] sm:w-[72px]'
                              : 'w-7 sm:w-10'
                          } shrink-0 flex items-center gap-1 leading-none`}
                        >
                          <span
                            className="font-din text-xs font-semibold"
                            style={{
                              color: isRestLap
                                ? 'var(--ink-muted)'
                                : 'var(--ink)',
                            }}
                          >
                            {rowNum}
                          </span>
                          {intensityKind && (
                            <span
                              className="rounded-[3px] px-1 py-0.5 text-[10px] font-cjk font-semibold leading-none whitespace-nowrap"
                              style={{
                                backgroundColor: isRestLap
                                  ? 'var(--surface-subtle)'
                                  : 'rgba(var(--iris-rgb), 0.14)',
                                color: isRestLap
                                  ? 'var(--ink-muted)'
                                  : 'var(--iris)',
                              }}
                            >
                              {INTENSITY_LABEL_ZH[intensityKind]}
                            </span>
                          )}
                        </div>

                        <div
                          role="cell"
                          className="w-[50px] sm:w-[108px] shrink-0 flex flex-col sm:flex-row sm:items-baseline sm:gap-2 leading-tight"
                        >
                          <span
                            className="font-din text-xs font-medium whitespace-nowrap"
                            style={{
                              color: isRestLap
                                ? 'var(--ink-muted)'
                                : 'var(--ink-secondary)',
                            }}
                          >
                            {effectiveDurationSec > 0
                              ? formatDurationClock(effectiveDurationSec)
                              : '--'}
                          </span>
                          <span
                            className="font-din text-[10px] sm:text-[11px] font-medium whitespace-nowrap"
                            style={{ color: 'var(--ink-muted)' }}
                          >
                            {distKm.toFixed(2)} km
                          </span>
                        </div>

                        <div
                          role="cell"
                          className="w-10 sm:w-12 shrink-0 font-din text-xs font-bold whitespace-nowrap"
                          style={{
                            color: isFastest
                              ? 'var(--iris)'
                              : isRestLap
                                ? 'var(--ink-muted)'
                                : 'var(--ink)',
                          }}
                        >
                          {s.paceSec > 0 ? formatPace(s.paceSec) : '--'}
                        </div>

                        <div
                          role="cell"
                          className="flex-1 min-w-[36px] flex items-center"
                        >
                          <div
                            className="h-2 sm:h-2.5 w-full overflow-hidden rounded-full"
                            style={{ backgroundColor: 'var(--surface-subtle)' }}
                          >
                            <div
                              className="h-full rounded-full"
                              style={{
                                width: `${widthPct}%`,
                                backgroundColor: barColor,
                              }}
                            />
                          </div>
                        </div>

                        <div
                          role="cell"
                          className="w-8 sm:w-14 shrink-0 text-right font-din text-xs whitespace-nowrap"
                          style={{
                            color: s.hr > 0 ? 'var(--ink)' : 'var(--ink-muted)',
                          }}
                        >
                          {s.hr > 0 ? (
                            <>
                              <span className="font-semibold">
                                {Math.round(s.hr)}
                              </span>
                              <span
                                className="max-sm:hidden ml-0.5 text-[10px] font-normal"
                                style={{ color: 'var(--ink-muted)' }}
                              >
                                bpm
                              </span>
                            </>
                          ) : (
                            '--'
                          )}
                        </div>

                        {hasSplitCadence && (
                          <div
                            role="cell"
                            className="hidden sm:block sm:w-14 shrink-0 text-right font-din text-xs whitespace-nowrap"
                            style={{
                              color:
                                s.cadence && s.cadence > 0
                                  ? 'var(--ink-secondary)'
                                  : 'var(--ink-muted)',
                            }}
                          >
                            {s.cadence && s.cadence > 0 ? (
                              <>
                                <span className="font-medium">
                                  {Math.round(s.cadence)}
                                </span>
                                <span
                                  className="ml-0.5 text-[10px] font-normal"
                                  style={{ color: 'var(--ink-muted)' }}
                                >
                                  spm
                                </span>
                              </>
                            ) : (
                              '--'
                            )}
                          </div>
                        )}

                        <div
                          role="cell"
                          className="w-8 sm:w-11 shrink-0 text-right font-din text-xs whitespace-nowrap"
                          style={{
                            color:
                              elevVal > 0
                                ? 'var(--ink-secondary)'
                                : 'var(--ink-muted)',
                          }}
                        >
                          {elevVal > 0 ? `+${elevVal}m` : '0m'}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </section>

          {/* 5-Zone HRR Distribution */}
          {(hrZones.length > 0 || !isEffectiveLoading) && (
            <section className="mt-5">
              <div className="mb-2 flex items-center justify-between gap-2">
                <h3
                  className="text-xs font-semibold font-cjk tracking-[0.02em]"
                  style={{ color: 'var(--ink-secondary)' }}
                >
                  心率区间分布
                </h3>
                {hrZoneTotal > 0 && (
                  <span
                    className="text-[11px] whitespace-nowrap"
                    style={{ color: 'var(--ink-muted)' }}
                  >
                    <span className="font-cjk">区间内</span>{' '}
                    <span className="font-din">
                      {formatDurationClock(hrZoneTotal)}
                    </span>
                  </span>
                )}
              </div>

              {hrZoneTotal > 0 ? (
                <div className="space-y-1.5">
                  {HR_ZONE_META.map((z, i) => {
                    const sec = hrZones[i] > 0 ? hrZones[i] : 0;
                    const pct = (sec / hrZoneTotal) * 100;
                    return (
                      <div key={z.name} className="flex items-center gap-2.5">
                        <span
                          className="font-din w-6 shrink-0 text-[11px] font-semibold"
                          style={{ color: 'var(--ink)' }}
                        >
                          {z.name}
                        </span>
                        <span
                          className="font-cjk w-7 shrink-0 text-[11px]"
                          style={{ color: 'var(--ink-muted)' }}
                        >
                          {z.desc}
                        </span>
                        <div
                          className="h-2 flex-1 overflow-hidden rounded-[2px]"
                          style={{ backgroundColor: 'var(--surface-subtle)' }}
                        >
                          <div
                            className="h-full rounded-[2px]"
                            style={{
                              width: `${Math.min(100, Math.max(0, pct))}%`,
                              backgroundColor: z.color,
                            }}
                          />
                        </div>
                        <span
                          className="font-din w-11 shrink-0 text-right text-[11px]"
                          style={{ color: 'var(--ink-muted)' }}
                        >
                          {pct.toFixed(1)}%
                        </span>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div
                  className="rounded-[4px] border px-3.5 py-2.5 text-[11px] font-cjk"
                  style={{
                    borderColor: 'var(--line)',
                    backgroundColor: 'var(--surface-subtle)',
                    color: 'var(--ink-muted)',
                  }}
                >
                  {hasAnyHrEvidence
                    ? '本次心率全程低于 Z1 下界，未计入心率区间。'
                    : '本次未记录到心率数据。'}
                </div>
              )}
            </section>
          )}

          {/* Synchronized Garmin FIT Telemetry Curves (Pace · HR · Cadence) */}
          <TelemetryCurvesChart
            data={curvesData}
            fallbackFastestPace={fastest}
          />

          {/* Optional Story Note */}
          {activeRun.storyNote && (
            <section
              className="mt-5 rounded-[4px] border px-3.5 py-3 text-xs leading-relaxed font-cjk"
              style={{
                borderColor: 'var(--line)',
                backgroundColor: 'var(--surface-subtle)',
                color: 'var(--ink-secondary)',
              }}
            >
              <span
                className="mr-1.5 font-semibold"
                style={{ color: 'var(--ink)' }}
              >
                备注
              </span>
              {activeRun.storyNote}
            </section>
          )}
        </div>
      </aside>
    </div>
  );
}

export default ActivityDetailDrawer;
