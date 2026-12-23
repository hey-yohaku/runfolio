export type RunSource = 'mock' | 'garmin' | 'gpx' | 'strava';

/** Real-world WGS-84 coordinate pair [latitude, longitude] */
export type LatLngPoint = [number, number];

export interface RunSplit {
  km: number;
  /** Exact split distance in km (1.00 for full km, e.g. 0.86 for final partial lap, or interval lap distance) */
  distanceKm?: number;
  /** Exact split moving time in seconds */
  durationSec?: number;
  paceSec: number;
  hr: number;
  /** Average running cadence in spm if recorded */
  cadence?: number;
  elevM: number;
  /** Optional workout step intensity (e.g. active, rest, warmup, cooldown) */
  intensity?: string;
}

export interface RunTelemetryDetail {
  route: LatLngPoint[];
  splits: RunSplit[];
  /** Native Garmin workout/manual laps when distinct from 1-km splits (e.g. NWS-10*3min intervals) */
  laps?: RunSplit[];
  hrZones: number[];
}

export interface RunActivity {
  id: string;
  /** Sequential index within the year */
  yearIndex?: number;
  /** Local date in YYYY-MM-DD */
  date: string;
  /** ISO-8601 start timestamp with timezone */
  startedAt: string;
  /** Bilingual or Chinese display title */
  title: string;
  /** Optional subtitle / English tag */
  subtitle?: string;
  /** Distance in kilometers */
  distanceKm: number;
  /** Moving duration in seconds */
  durationSec: number;
  /** Average pace in seconds per kilometer */
  paceSecPerKm: number;
  /** Garmin heart rate average (bpm) */
  avgHr?: number;
  /** Garmin max heart rate (bpm) */
  maxHr?: number;
  /** Total elevation gain (meters) */
  elevationGainM?: number;
  /** Garmin average running cadence (spm) */
  cadence?: number;
  /** Garmin estimated VO2 Max at time of run */
  vo2Max?: number;
  /** Calories burned */
  calories?: number;
  /** Normalized run workout category from Garmin sync */
  runType?: 'easy' | 'tempo' | 'interval' | 'long' | 'race' | 'trail';
  /** Parsed city name */
  city?: string;
  /** City / district / corridor name */
  location: string;
  /** Street-level real GPS polyline [lat, lng][] (loaded on demand for the displayed run) */
  gpsPoints: LatLngPoint[];
  /** Downsampled polyline (≤10 pts) for tiny list thumbnails */
  thumb?: LatLngPoint[];
  /** Simplified elevation profile samples (meters) */
  elevationProfile?: number[];
  /** Per-kilometer pace splits (seconds/km) */
  paceSplits?: number[];
  /** Detailed per-kilometer splits (pace, heart rate, elevation gain) */
  splits?: RunSplit[];
  /** Native Garmin workout/manual laps when distinct from 1-km splits */
  laps?: RunSplit[];
  /** 5-zone heart rate reserve durations (seconds) */
  hrZones?: number[];
  /** Short personal story caption */
  storyNote?: string;
  /** Weather tag if available */
  weather?: string;
  /** Garmin device name */
  device?: string;
  /** Data source */
  source: RunSource;
}

export interface MarathonPb {
  /** Official full marathon chip time in seconds (e.g. 11904 = 03:18:24) */
  timeSec: number;
  /** Race date in YYYY-MM-DD */
  date: string;
  /** Distance in km (defaults to 42.195) */
  distanceKm?: number;
  /** Optional race or city label */
  raceName?: string;
  /** Parsed city name of the PB marathon */
  city?: string;
  /** Average pace in seconds per kilometer */
  paceSecPerKm?: number;
  /** Average heart rate (bpm) */
  avgHr?: number;
  /** Optional linked activity ID */
  runId?: string;
  /** Real GPS polyline of the Full Marathon PB activity */
  gpsPoints?: LatLngPoint[];
}

export interface RunsDataset {
  version: 2;
  athlete: string;
  city: string;
  updatedAt: string;
  source: RunSource | 'mixed';
  deviceDefault?: string;
  /** Explicit Full Marathon PB (overrides auto-detection from 42.195 km runs) */
  marathonPb?: MarathonPb;
  runs: RunActivity[];
}

export type ThemeMode = 'dark' | 'light';
