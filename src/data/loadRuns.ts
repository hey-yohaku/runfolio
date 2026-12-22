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
  thumb?: LatLngPoint[];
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
    thumb: Array.isArray(item.thumb) ? item.thumb : undefined,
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
  // 读取构建期生成的精简数据（dev / build 均会先执行 data:slim）
  const sources = ['/data/activities.slim.json'];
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

  if (import.meta.env.DEV) {
    console.warn('[data] 未加载到跑步数据，开发环境回退到本地示例数据');
    const { createMockDataset } = await import('./mockRuns');
    return createMockDataset();
  }
  throw new Error('无法加载跑步数据');
}

/**
 * Loads real Garmin China Personal API synced activities from /data/activities.slim.json
 * (index only — GPS polylines live in /data/routes/<id>.json and are fetched on demand).
 * Deduplicated as a single in-flight promise so React StrictMode never double-fetches.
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

const routePromises = new Map<string, Promise<LatLngPoint[]>>();

/** Lazily loads the full GPS polyline for one activity (cached, never rejects). */
export function loadRunRoute(id: string): Promise<LatLngPoint[]> {
  const cached = routePromises.get(id);
  if (cached) return cached;
  const pending = fetch(`/data/routes/${encodeURIComponent(id)}.json`)
    .then((res) => (res.ok ? res.json() : []))
    .then((raw) => (Array.isArray(raw) ? (raw as LatLngPoint[]) : []))
    .catch(() => [] as LatLngPoint[]);
  routePromises.set(id, pending);
  return pending;
}

let thumbsPromise: Promise<Record<string, LatLngPoint[]>> | null = null;

/** Lazily loads downsampled thumbnail polylines for every activity (cached, never rejects). */
export function loadRunThumbs(): Promise<Record<string, LatLngPoint[]>> {
  if (!thumbsPromise) {
    thumbsPromise = fetch('/data/thumbs.json')
      .then((res) => (res.ok ? res.json() : {}))
      .then((raw) => (raw && typeof raw === 'object' ? (raw as Record<string, LatLngPoint[]>) : {}))
      .catch(() => ({} as Record<string, LatLngPoint[]>));
  }
  return thumbsPromise;
}
