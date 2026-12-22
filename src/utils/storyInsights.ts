import type { MarathonPb, RunActivity } from '../types/run';
import { getMonthLabels } from './format';

export interface SectorSummary {
  code: string;
  key: string;
  name: string;
  runCount: number;
  totalKm: number;
  bestRun: RunActivity;
}

export interface MonthlyBucket {
  monthIndex: number;
  zh: string;
  en: string;
  distanceKm: number;
  runCount: number;
  avgPaceSec: number | null;
  topRun: RunActivity | null;
}

export interface PersonalRecordItem {
  rank: string;
  label: string;
  value: string;
  run: RunActivity | null;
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
  sectors: SectorSummary[];
  months: MonthlyBucket[];
  peakMonthIndex: number;
  records: PersonalRecordItem[];
  longestRun: RunActivity | null;
  latestRun: RunActivity | null;
}

function formatClock(sec: number): string {
  const total = Math.max(0, Math.round(sec));
  const h = Math.floor(total / 3600);
  const m = Math.floor((total % 3600) / 60);
  const s = total % 60;
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
  }
  return `${m}'${String(s).padStart(2, '0')}"`;
}

function computeBestWindowSec(runs: RunActivity[], targetKm: number): { sec: number; run: RunActivity } | null {
  let bestSec = Infinity;
  let bestRun: RunActivity | null = null;

  for (const run of runs) {
    if (run.distanceKm < targetKm - 0.15) continue;

    // Prefer genuine consecutive km split window when splits exist
    const splits = run.paceSplits;
    const windowSize = Math.round(targetKm);
    if (splits && splits.length >= windowSize && windowSize <= 12) {
      let sum = 0;
      for (let i = 0; i < windowSize; i++) sum += splits[i];
      if (sum < bestSec) {
        bestSec = sum;
        bestRun = run;
      }
      for (let i = windowSize; i < splits.length; i++) {
        sum += splits[i] - splits[i - windowSize];
        if (sum < bestSec) {
          bestSec = sum;
          bestRun = run;
        }
      }
    } else {
      // Honest actual full-run pace scaled to exact distance (never artificial flattering multipliers)
      const est = Math.round(run.paceSecPerKm * targetKm);
      if (est < bestSec) {
        bestSec = est;
        bestRun = run;
      }
    }
  }

  return bestRun && Number.isFinite(bestSec) ? { sec: bestSec, run: bestRun } : null;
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

  const sectorMap = new Map<
    string,
    { name: string; runCount: number; totalKm: number; bestRun: RunActivity }
  >();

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

    const mIdx = Math.max(0, Math.min(11, parseInt(run.date.slice(5, 7), 10) - 1));
    const bucket = months[mIdx];
    bucket.distanceKm += run.distanceKm;
    bucket.runCount += 1;
    monthDur[mIdx] += run.durationSec;
    if (!bucket.topRun || run.distanceKm > bucket.topRun.distanceKm) {
      bucket.topRun = run;
    }

    // Group clean primary Chinese city / corridor label
    const shortName = (run.city || run.location.split(' · ')[0]).trim();
    if (shortName && shortName !== '未知' && shortName !== '户外') {
      const prev = sectorMap.get(shortName);
      if (!prev) {
        sectorMap.set(shortName, {
          name: shortName,
          runCount: 1,
          totalKm: run.distanceKm,
          bestRun: run,
        });
      } else {
        prev.runCount += 1;
        prev.totalKm += run.distanceKm;
        const prevHasGps = prev.bestRun.gpsPoints.length >= 2;
        const curHasGps = run.gpsPoints.length >= 2;
        if ((curHasGps && !prevHasGps) || (curHasGps === prevHasGps && run.distanceKm > prev.bestRun.distanceKm)) {
          prev.bestRun = run;
        }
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

  const sectors: SectorSummary[] = Array.from(sectorMap.values())
    .sort((a, b) => b.totalKm - a.totalKm)
    .slice(0, 4)
    .map((s, idx) => ({
      code: String(idx + 1).padStart(2, '0'),
      key: s.name,
      name: s.name,
      runCount: s.runCount,
      totalKm: Number(s.totalKm.toFixed(1)),
      bestRun: s.bestRun,
    }));

  const pb5k = computeBestWindowSec(runs, 5);
  const pb10k = computeBestWindowSec(runs, 10);
  const pbHalf = computeBestWindowSec(runs, 21.0975);

  const records: PersonalRecordItem[] = [
    {
      rank: '01',
      label: '5K 最佳',
      value: pb5k ? formatClock(pb5k.sec) : '—',
      run: pb5k?.run ?? null,
    },
    {
      rank: '02',
      label: '10K 最佳',
      value: pb10k ? formatClock(pb10k.sec) : '—',
      run: pb10k?.run ?? null,
    },
    {
      rank: '03',
      label: '半马 21.1K',
      value: pbHalf ? formatClock(pbHalf.sec) : '—',
      run: pbHalf?.run ?? null,
    },
    {
      rank: '04',
      label: '最长单次',
      value: longestRun ? `${longestRun.distanceKm.toFixed(1)} KM` : '—',
      run: longestRun,
    },
  ];

  return {
    totalDistanceKm: Number(totalDistanceKm.toFixed(1)),
    totalRuns: runs.length,
    totalDurationSec,
    avgPaceSec: totalDistanceKm > 0 ? Math.round(totalDurationSec / totalDistanceKm) : null,
    totalElevationM: Math.round(totalElevationM),
    avgHr: hrCount > 0 ? Math.round(hrSum / hrCount) : null,
    avgCadence: cadCount > 0 ? Math.round(cadSum / cadCount) : null,
    longestStreakDays: computeLongestStreak(runs),
    sectors,
    months,
    peakMonthIndex,
    records,
    longestRun,
    latestRun: runs[0] ?? null,
  };
}
