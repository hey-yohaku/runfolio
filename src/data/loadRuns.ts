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
  splits?: (number | { km?: number; paceSec: number; hr?: number; elevM?: number })[];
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
      ? item.splits
          .map((s) => (typeof s === 'number' ? s : s?.paceSec))
          .filter((n): n is number => Number.isFinite(n) && n > 0)
      : undefined,
    storyNote: item.note?.trim() || undefined,
    source: 'garmin',
  };
}

let datasetPromise: Promise<RunsDataset> | null = null;

async function fetchRunsDataset(): Promise<RunsDataset> {
  // 生产环境优先读取构建期生成的精简数据，开发环境直接读取完整 activities.json
  const sources = import.meta.env.DEV
    ? ['/data/activities.json']
    : ['/data/activities.slim.json', '/data/activities.json'];
  for (const url of sources) {
    try {
      const res = await fetch(url);
      if (!res.ok) continue;
      const raw = (await res.json()) as GarminActivityRecord[];
      if (!Array.isArray(raw) || raw.length === 0) continue;
      const runs = raw
        .filter((a) => a && Number(a.distanceKm) > 0)
        .map(adaptGarminActivity)
        .sort((a, b) => b.startedAt.localeCompare(a.startedAt));
      if (runs.length === 0) continue;
      return {
        version: 2,
        athlete: 'Gavin',
        city: runs[0]?.city ?? '中国',
        updatedAt: runs[0]?.startedAt ?? new Date().toISOString(),
        source: 'garmin',
        deviceDefault: 'Garmin',
        runs,
      };
    } catch {
      // 尝试下一个数据源
    }
  }

  console.warn('[data] 未加载到跑步数据，回退到本地示例数据');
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
