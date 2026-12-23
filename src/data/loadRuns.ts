import type {
  LatLngPoint,
  RunActivity,
  RunSplit,
  RunTelemetryDetail,
  RunTelemetrySeries,
  RunsDataset,
  SplitIntensity,
} from '../types/run';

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

const EMPTY_GPS_POINTS: LatLngPoint[] = [];

function extractPaceSplits(
  rawSplits: GarminActivityRecord['splits']
): number[] | undefined {
  if (!Array.isArray(rawSplits) || rawSplits.length === 0) return undefined;
  const out: number[] = [];
  for (let i = 0; i < rawSplits.length; i++) {
    const s = rawSplits[i];
    const paceSec = typeof s === 'number' ? s : s?.paceSec;
    if (typeof paceSec === 'number' && Number.isFinite(paceSec) && paceSec > 0) {
      out.push(paceSec);
    }
  }
  return out.length > 0 ? out : undefined;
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
    gpsPoints: Array.isArray(item.route) && item.route.length > 0 ? item.route : EMPTY_GPS_POINTS,
    thumb: Array.isArray(item.thumb) && item.thumb.length > 0 ? item.thumb : undefined,
    paceSplits: extractPaceSplits(item.splits),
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

      const runs: RunActivity[] = [];
      let isSortedDesc = true;
      for (let i = 0; i < raw.length; i++) {
        const item = raw[i];
        if (!item || !(Number(item.distanceKm) > 0)) continue;
        const adapted = adaptGarminActivity(item);
        if (runs.length > 0 && adapted.startedAt > runs[runs.length - 1].startedAt) {
          isSortedDesc = false;
        }
        runs.push(adapted);
      }

      if (runs.length === 0) continue;
      if (!isSortedDesc) {
        runs.sort((a, b) => (a.startedAt < b.startedAt ? 1 : a.startedAt > b.startedAt ? -1 : 0));
      }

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
    const mockDataset = createMockDataset();
    for (let i = 0; i < mockDataset.runs.length; i++) {
      const r = mockDataset.runs[i];
      resolvedTelemetry.set(r.id, {
        route: r.gpsPoints,
        splits: r.splits ?? [],
        ...(r.laps && r.laps.length > 0 ? { laps: r.laps } : {}),
        hrZones: r.hrZones ?? [],
        ...(r.series && r.series.d.length >= 2 ? { series: r.series } : {}),
      });
    }
    return mockDataset;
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

const EMPTY_TELEMETRY: RunTelemetryDetail = {
  route: EMPTY_GPS_POINTS,
  splits: [],
  hrZones: [],
};

const telemetryPromises = new Map<string, Promise<RunTelemetryDetail>>();
const resolvedTelemetry = new Map<string, RunTelemetryDetail>();

const VALID_INTENSITIES = new Set<SplitIntensity>([
  'warmup',
  'active',
  'rest',
  'recovery',
  'cooldown',
]);

function normalizeIntensity(raw: unknown): SplitIntensity | undefined {
  if (typeof raw !== 'string') return undefined;
  const v = raw.trim().toLowerCase();
  if (v === 'interval') return 'active';
  return VALID_INTENSITIES.has(v as SplitIntensity) ? (v as SplitIntensity) : undefined;
}

function parseSplitList(rawList: unknown): RunSplit[] {
  if (!Array.isArray(rawList)) return [];
  const out: RunSplit[] = [];
  for (let i = 0; i < rawList.length; i++) {
    const s = rawList[i] as (Partial<RunSplit> & { lapIndex?: number }) | number | null;
    if (typeof s === 'number') {
      if (Number.isFinite(s) && s > 0) {
        out.push({ km: i + 1, paceSec: Math.round(s), hr: 0, elevM: 0 });
      }
      continue;
    }
    if (!s || typeof s !== 'object') continue;
    const paceSec = Math.max(0, Math.round(Number(s.paceSec) || 0));
    const rawDuration = Number(s.durationSec);
    const durationSec =
      Number.isFinite(rawDuration) && rawDuration > 0 ? Math.round(rawDuration) : 0;
    if (paceSec <= 0 && durationSec <= 0) continue;
    const item: RunSplit = {
      km: Math.max(1, Math.round(Number(s.km ?? s.lapIndex) || i + 1)),
      paceSec,
      hr: Math.max(0, Math.round(Number(s.hr) || 0)),
      elevM: Math.round(Number(s.elevM) || 0),
    };
    if (s.distanceKm !== undefined && s.distanceKm !== null) {
      const distanceKm = Number(s.distanceKm);
      if (Number.isFinite(distanceKm) && distanceKm >= 0) {
        item.distanceKm = Math.round(distanceKm * 100) / 100;
      }
    }
    if (durationSec > 0) {
      item.durationSec = durationSec;
    }
    const cadence = Number(s.cadence);
    if (Number.isFinite(cadence) && cadence > 0) {
      item.cadence = Math.round(cadence);
    }
    const intensity = normalizeIntensity(s.intensity);
    if (intensity) {
      item.intensity = intensity;
    }
    out.push(item);
  }
  return out;
}

function parseTelemetrySeries(raw: unknown): RunTelemetrySeries | undefined {
  if (!raw || typeof raw !== 'object') return undefined;
  const s = raw as {
    d?: unknown;
    t?: unknown;
    p?: unknown;
    h?: unknown;
    c?: unknown;
  };
  if (!Array.isArray(s.d) || !Array.isArray(s.p) || !Array.isArray(s.h) || !Array.isArray(s.c)) {
    return undefined;
  }
  const len = s.d.length;
  if (len < 2 || s.p.length !== len || s.h.length !== len || s.c.length !== len) {
    return undefined;
  }
  let t: number[] | undefined;
  if (s.t !== undefined && s.t !== null) {
    if (!Array.isArray(s.t) || s.t.length !== len) return undefined;
    t = s.t.map((n) => Math.max(0, Math.round(Number(n) || 0)));
  }
  return {
    d: s.d.map((n) => Math.max(0, Math.round((Number(n) || 0) * 100) / 100)),
    ...(t ? { t } : {}),
    p: s.p.map((n) => Math.max(0, Math.round(Number(n) || 0))),
    h: s.h.map((n) => Math.max(0, Math.round(Number(n) || 0))),
    c: s.c.map((n) => Math.max(0, Math.round(Number(n) || 0))),
  };
}

function parseTelemetryPayload(raw: unknown): RunTelemetryDetail {
  if (Array.isArray(raw)) {
    return {
      route: raw as LatLngPoint[],
      splits: [],
      hrZones: [],
    };
  }
  if (!raw || typeof raw !== 'object') return EMPTY_TELEMETRY;
  const obj = raw as {
    route?: unknown;
    splits?: unknown;
    laps?: unknown;
    hrZones?: unknown;
    series?: unknown;
  };
  const route = Array.isArray(obj.route) ? (obj.route as LatLngPoint[]) : EMPTY_GPS_POINTS;
  const parsedSplits = parseSplitList(obj.splits);
  const splits = parsedSplits.length > 0 ? parsedSplits : parseSplitList(obj.laps);
  const hrZones = Array.isArray(obj.hrZones)
    ? obj.hrZones.slice(0, 5).map((n) => Math.max(0, Math.round(Number(n) || 0)))
    : [];
  const series = parseTelemetrySeries(obj.series);
  return { route, splits, hrZones, ...(series ? { series } : {}) };
}

/** Returns synchronously cached per-run telemetry if already loaded. */
export function getCachedRunTelemetry(id: string): RunTelemetryDetail | undefined {
  return resolvedTelemetry.get(id);
}

/** Lazily loads full GPS polyline + native Garmin splits + 5-zone HR distribution (cached, never rejects). */
export function loadRunTelemetry(id: string): Promise<RunTelemetryDetail> {
  if (!id) return Promise.resolve(EMPTY_TELEMETRY);
  const hit = resolvedTelemetry.get(id);
  if (hit) return Promise.resolve(hit);
  const cached = telemetryPromises.get(id);
  if (cached) return cached;
  const pending = fetch(`/data/routes/${encodeURIComponent(id)}.json?v=5`)
    .then((res) => (res.ok ? res.json() : EMPTY_TELEMETRY))
    .then((raw) => {
      const parsed = parseTelemetryPayload(raw);
      resolvedTelemetry.set(id, parsed);
      return parsed;
    })
    .catch(() => EMPTY_TELEMETRY);
  telemetryPromises.set(id, pending);
  return pending;
}

/** Lazily loads the full GPS polyline for one activity (shares single fetch with loadRunTelemetry). */
export function loadRunRoute(id: string): Promise<LatLngPoint[]> {
  return loadRunTelemetry(id).then((detail) => detail.route);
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
