import type { LatLngPoint, RunActivity, RunsDataset } from '../types/run';

interface GarminActivityRecord {
  id: string;
  date: string;
  name?: string;
  type?: 'easy' | 'tempo' | 'interval' | 'long' | 'race' | 'trail';
  city?: string;
  location?: string;
  distanceKm: number;
  durationSec: number;
  paceSecPerKm: number;
  avgHr?: number;
  maxHr?: number;
  avgCadence?: number;
  elevationGainM?: number;
  calories?: number;
  route?: LatLngPoint[];
  splits?: { km: number; paceSec: number; hr?: number; elevM?: number }[];
  note?: string;
}

function adaptGarminActivity(item: GarminActivityRecord): RunActivity {
  const startedAt = item.date || new Date().toISOString().slice(0, 19);
  const isoDate = startedAt.slice(0, 10);
  const city = item.city && item.city !== '未知' ? item.city : undefined;
  const location = city || item.location?.trim() || '户外';
  const distanceKm = Number(item.distanceKm) || 0;
  const durationSec = Math.round(Number(item.durationSec) || 0);
  const paceSecPerKm =
    Math.round(Number(item.paceSecPerKm) || 0) ||
    (distanceKm > 0 && durationSec > 0 ? Math.round(durationSec / distanceKm) : 0);

  return {
    id: item.id,
    date: isoDate,
    startedAt,
    title: item.name?.trim() || '跑步',
    distanceKm,
    durationSec,
    paceSecPerKm,
    avgHr: item.avgHr && item.avgHr > 0 ? Math.round(item.avgHr) : undefined,
    maxHr: item.maxHr && item.maxHr > 0 ? Math.round(item.maxHr) : undefined,
    cadence: item.avgCadence && item.avgCadence > 0 ? Math.round(item.avgCadence) : undefined,
    elevationGainM:
      item.elevationGainM != null && Number.isFinite(Number(item.elevationGainM))
        ? Math.round(Number(item.elevationGainM))
        : undefined,
    calories: item.calories && item.calories > 0 ? Math.round(item.calories) : undefined,
    runType: item.type,
    city,
    location,
    gpsPoints: Array.isArray(item.route) ? item.route : [],
    paceSplits: Array.isArray(item.splits)
      ? item.splits.map((s) => s.paceSec).filter((n) => Number.isFinite(n) && n > 0)
      : undefined,
    storyNote: item.note?.trim() || undefined,
    source: 'garmin',
  };
}

let datasetPromise: Promise<RunsDataset> | null = null;

async function fetchRunsDataset(): Promise<RunsDataset> {
  try {
    const res = await fetch('/data/activities.json');
    if (res.ok) {
      const raw = (await res.json()) as GarminActivityRecord[];
      if (Array.isArray(raw) && raw.length > 0) {
        const runs = raw
          .filter((a) => a && Number(a.distanceKm) > 0)
          .map(adaptGarminActivity)
          .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
        return {
          version: 2,
          athlete: 'Gavin',
          city: runs[0]?.city ?? '中国',
          updatedAt: runs[0]?.startedAt ?? new Date().toISOString(),
          source: 'garmin',
          deviceDefault: 'Garmin',
          runs,
        };
      }
    }
  } catch {
    // Fall through to legacy runs.json or mock fallback
  }

  try {
    const res = await fetch('/data/runs.json');
    if (res.ok) {
      const data = (await res.json()) as Partial<RunsDataset>;
      if (Array.isArray(data.runs) && data.runs.length > 0) {
        return {
          version: 2,
          athlete: data.athlete ?? 'Gavin',
          city: data.city ?? '上海 · Shanghai',
          updatedAt: data.updatedAt ?? new Date().toISOString(),
          source: data.source ?? 'garmin',
          deviceDefault: data.deviceDefault ?? 'Garmin',
          marathonPb: data.marathonPb,
          runs: [...data.runs].sort((a, b) => b.startedAt.localeCompare(a.startedAt)),
        };
      }
    }
  } catch {
    // Fallback to mock archive when no synced data exists yet
  }

  const { createMockDataset } = await import('./mockRuns');
  return createMockDataset();
}

/**
 * Loads real Garmin China Personal API synced activities from /data/activities.json
 * (the exact format written by scripts/sync-garmin-api.mjs & scripts/import-garmin.mjs),
 * deduplicated as a single in-flight promise so React StrictMode never double-fetches.
 */
export function loadRunsDataset(): Promise<RunsDataset> {
  if (!datasetPromise) {
    datasetPromise = fetchRunsDataset().catch((err) => {
      datasetPromise = null;
      throw err;
    });
  }
  return datasetPromise;
}
