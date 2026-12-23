import type { MarathonPb, RunActivity } from '../types/run';
import { getMonthLabels } from './format.ts';

export interface MonthlyBucket {
  monthIndex: number;
  zh: string;
  en: string;
  distanceKm: number;
  runCount: number;
  avgPaceSec: number | null;
  topRun: RunActivity | null;
}

export interface SeasonStats {
  totalDistanceKm: number;
  totalRuns: number;
  totalDurationSec: number;
  avgPaceSec: number | null;
  totalElevationM: number;
  avgHr: number | null;
  avgCadence: number | null;
  longestStreakDays: number;
  months: MonthlyBucket[];
  peakMonthIndex: number;
  longestRun: RunActivity | null;
  latestRun: RunActivity | null;
}

const YEAR_RE = /^\d{4}$/;
const MS_PER_DAY = 86_400_000;

function extractPrimaryCity(location?: string): string | undefined {
  if (!location) return undefined;
  const sep = location.indexOf(' · ');
  return sep >= 0 ? location.slice(0, sep) : location;
}

function isoDateToEpochDay(iso: string): number {
  if (iso.length === 10 && iso.charCodeAt(4) === 45 && iso.charCodeAt(7) === 45) {
    const y = parseInt(iso.slice(0, 4), 10);
    const m = parseInt(iso.slice(5, 7), 10);
    const d = parseInt(iso.slice(8, 10), 10);
    const ms = Date.UTC(y, m - 1, d);
    return Number.isNaN(ms) ? NaN : Math.round(ms / MS_PER_DAY);
  }
  const ms = Date.parse(`${iso}T00:00:00Z`);
  return Number.isNaN(ms) ? NaN : Math.round(ms / MS_PER_DAY);
}

function computeLongestStreakFromDaySet(daySet: Set<string>): number {
  if (daySet.size === 0) return 0;
  if (daySet.size === 1) return 1;

  const epochDays = new Int32Array(daySet.size);
  let validCount = 0;
  for (const iso of daySet) {
    const dayNum = isoDateToEpochDay(iso);
    if (Number.isFinite(dayNum)) {
      epochDays[validCount++] = dayNum;
    }
  }
  if (validCount === 0) return 0;

  const sorted = validCount === epochDays.length ? epochDays : epochDays.subarray(0, validCount);
  sorted.sort();

  let best = 1;
  let cur = 1;
  for (let i = 1; i < sorted.length; i++) {
    const diff = sorted[i] - sorted[i - 1];
    if (diff === 1) {
      cur += 1;
      if (cur > best) best = cur;
    } else if (diff > 1) {
      cur = 1;
    }
  }
  return best;
}

function parseMonthZeroIndexed(isoDate: string): number {
  if (isoDate.length >= 7 && isoDate.charCodeAt(4) === 45) {
    const d0 = isoDate.charCodeAt(5) - 48;
    const d1 = isoDate.charCodeAt(6) - 48;
    if (d0 >= 0 && d0 <= 9 && d1 >= 0 && d1 <= 9) {
      const m = d0 * 10 + d1;
      return Math.max(0, Math.min(11, m - 1));
    }
  }
  const rawMonth = parseInt(isoDate.slice(5, 7), 10);
  if (!Number.isFinite(rawMonth)) return -1;
  return Math.max(0, Math.min(11, rawMonth - 1));
}

export function computeMarathonPb(
  runs: RunActivity[],
  override?: MarathonPb
): MarathonPb | null {
  if (override && override.timeSec > 0) {
    const matched =
      (override.runId ? runs.find((r) => r.id === override.runId) : undefined) ??
      runs.find((r) => r.date === override.date && r.distanceKm >= 41.5);
    return {
      distanceKm: 42.195,
      city: matched?.city || extractPrimaryCity(matched?.location),
      paceSecPerKm: matched?.paceSecPerKm ?? Math.round(override.timeSec / 42.195),
      avgHr: matched?.avgHr,
      gpsPoints: matched?.gpsPoints,
      ...override,
    };
  }
  let best: RunActivity | null = null;
  for (let i = 0; i < runs.length; i++) {
    const run = runs[i];
    if (run.distanceKm < 41.8) continue;
    if (!best || run.durationSec < best.durationSec) {
      best = run;
    }
  }
  if (!best) return null;
  return {
    timeSec: best.durationSec,
    date: best.date,
    distanceKm: 42.195,
    raceName: best.title,
    city: best.city || extractPrimaryCity(best.location),
    paceSecPerKm: best.paceSecPerKm || Math.round(best.durationSec / 42.195),
    avgHr: best.avgHr,
    runId: best.id,
    gpsPoints: best.gpsPoints,
  };
}

export function extractAvailableYears(runs: RunActivity[]): string[] {
  const set = new Set<string>();
  for (let i = 0; i < runs.length; i++) {
    const y = runs[i].date.slice(0, 4);
    if (y.length === 4 && !set.has(y) && YEAR_RE.test(y)) {
      set.add(y);
    }
  }
  return Array.from(set).sort((a, b) => (a < b ? 1 : a > b ? -1 : 0));
}

export function resolveChartYear(
  availableYears: readonly string[],
  currentYear: string
): string {
  return availableYears.length > 0 && !availableYears.includes(currentYear)
    ? availableYears[0]
    : currentYear;
}

export function resolveDefaultMonthIndex(
  chartYear: string,
  currentYear: string,
  currentMonthIndex: number,
  months: readonly MonthlyBucket[],
  peakMonthIndex: number
): number {
  if (chartYear === currentYear) {
    return Math.max(0, Math.min(11, currentMonthIndex));
  }
  for (let i = months.length - 1; i >= 0; i--) {
    if (months[i] && months[i].distanceKm > 0) {
      return i;
    }
  }
  return Math.max(0, Math.min(11, peakMonthIndex));
}

export function computeSeasonStats(runs: RunActivity[]): SeasonStats {
  let totalDistanceKm = 0;
  let totalDurationSec = 0;
  let totalElevationM = 0;
  let hrSum = 0;
  let hrCount = 0;
  let cadSum = 0;
  let cadCount = 0;

  const months: MonthlyBucket[] = new Array<MonthlyBucket>(12);
  for (let idx = 0; idx < 12; idx++) {
    const labels = getMonthLabels(idx);
    months[idx] = {
      monthIndex: idx,
      zh: labels.zh,
      en: labels.en,
      distanceKm: 0,
      runCount: 0,
      avgPaceSec: null,
      topRun: null,
    };
  }
  const monthDur = new Float64Array(12);
  const daySet = new Set<string>();

  let longestRun: RunActivity | null = null;

  for (let i = 0; i < runs.length; i++) {
    const run = runs[i];
    totalDistanceKm += run.distanceKm;
    totalDurationSec += run.durationSec;
    totalElevationM += run.elevationGainM ?? 0;

    if (run.date) daySet.add(run.date);

    if (run.avgHr) {
      hrSum += run.avgHr;
      hrCount += 1;
    }
    if (run.cadence) {
      cadSum += run.cadence;
      cadCount += 1;
    }

    if (!longestRun || run.distanceKm > longestRun.distanceKm) {
      longestRun = run;
    }

    const mIdx = parseMonthZeroIndexed(run.date);
    if (mIdx >= 0) {
      const bucket = months[mIdx];
      bucket.distanceKm += run.distanceKm;
      bucket.runCount += 1;
      monthDur[mIdx] += run.durationSec;
      if (!bucket.topRun || run.distanceKm > bucket.topRun.distanceKm) {
        bucket.topRun = run;
      }
    }
  }

  let peakMonthIndex = 0;
  for (let i = 0; i < 12; i++) {
    months[i].distanceKm = Number(months[i].distanceKm.toFixed(1));
    months[i].avgPaceSec =
      months[i].distanceKm > 0 ? Math.round(monthDur[i] / months[i].distanceKm) : null;
    if (months[i].distanceKm > months[peakMonthIndex].distanceKm) {
      peakMonthIndex = i;
    }
  }

  return {
    totalDistanceKm: Number(totalDistanceKm.toFixed(1)),
    totalRuns: runs.length,
    totalDurationSec,
    avgPaceSec: totalDistanceKm > 0 ? Math.round(totalDurationSec / totalDistanceKm) : null,
    totalElevationM: Math.round(totalElevationM),
    avgHr: hrCount > 0 ? Math.round(hrSum / hrCount) : null,
    avgCadence: cadCount > 0 ? Math.round(cadSum / cadCount) : null,
    longestStreakDays: computeLongestStreakFromDaySet(daySet),
    months,
    peakMonthIndex,
    longestRun,
    latestRun: runs[0] ?? null,
  };
}
