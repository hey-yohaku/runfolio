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

function computeLongestStreak(runs: RunActivity[]): number {
  if (runs.length === 0) return 0;
  const days = Array.from(new Set(runs.map((r) => r.date))).sort();
  let best = 1;
  let cur = 1;
  for (let i = 1; i < days.length; i++) {
    const prev = Date.parse(`${days[i - 1]}T00:00:00Z`);
    const next = Date.parse(`${days[i]}T00:00:00Z`);
    if (Math.round((next - prev) / 86400000) === 1) {
      cur += 1;
      if (cur > best) best = cur;
    } else {
      cur = 1;
    }
  }
  return best;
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
      city: matched?.city || matched?.location?.split(' · ')[0],
      paceSecPerKm: matched?.paceSecPerKm ?? Math.round(override.timeSec / 42.195),
      avgHr: matched?.avgHr,
      gpsPoints: matched?.gpsPoints,
      ...override,
    };
  }
  let best: RunActivity | null = null;
  for (const run of runs) {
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
    city: best.city || best.location.split(' · ')[0],
    paceSecPerKm: best.paceSecPerKm || Math.round(best.durationSec / 42.195),
    avgHr: best.avgHr,
    runId: best.id,
    gpsPoints: best.gpsPoints,
  };
}

export function extractAvailableYears(runs: RunActivity[]): string[] {
  const set = new Set<string>();
  for (const r of runs) {
    const y = r.date.slice(0, 4);
    if (/^\d{4}$/.test(y)) set.add(y);
  }
  return Array.from(set).sort((a, b) => b.localeCompare(a));
}

export function computeSeasonStats(runs: RunActivity[]): SeasonStats {
  let totalDistanceKm = 0;
  let totalDurationSec = 0;
  let totalElevationM = 0;
  let hrSum = 0;
  let hrCount = 0;
  let cadSum = 0;
  let cadCount = 0;

  const months: MonthlyBucket[] = Array.from({ length: 12 }, (_, idx) => {
    const labels = getMonthLabels(idx);
    return {
      monthIndex: idx,
      zh: labels.zh,
      en: labels.en,
      distanceKm: 0,
      runCount: 0,
      avgPaceSec: null,
      topRun: null,
    };
  });
  const monthDur = new Array<number>(12).fill(0);

  let longestRun: RunActivity | null = null;

  for (const run of runs) {
    totalDistanceKm += run.distanceKm;
    totalDurationSec += run.durationSec;
    totalElevationM += run.elevationGainM ?? 0;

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

    const rawMonth = parseInt(run.date.slice(5, 7), 10);
    if (Number.isFinite(rawMonth)) {
      const mIdx = Math.max(0, Math.min(11, rawMonth - 1));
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
    longestStreakDays: computeLongestStreak(runs),
    months,
    peakMonthIndex,
    longestRun,
    latestRun: runs[0] ?? null,
  };
}
