import type { LatLngPoint, RunActivity } from '../types/run';

export const RUN_TYPE_LABEL_ZH: Record<NonNullable<RunActivity['runType']>, string> = {
  easy: '轻松跑',
  tempo: '节奏跑',
  interval: '间歇跑',
  long: '长距离',
  race: '比赛',
  trail: '越野跑',
};

const MONTHS_ZH = [
  '1月', '2月', '3月', '4月', '5月', '6月',
  '7月', '8月', '9月', '10月', '11月', '12月',
];

const MONTHS_EN = [
  'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
  'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC',
];

const MONTH_LABEL_PAIRS: readonly { zh: string; en: string }[] = MONTHS_ZH.map((zh, idx) => ({
  zh,
  en: MONTHS_EN[idx],
}));

function pad2(n: number): string {
  return n < 10 ? `0${n}` : `${n}`;
}

export function formatPace(paceSecPerKm: number): string {
  if (!Number.isFinite(paceSecPerKm) || paceSecPerKm <= 0) return "--'--\"";
  const rounded = Math.round(paceSecPerKm);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}'${pad2(secs)}"`;
}

export function formatDurationClock(durationSec: number): string {
  if (!Number.isFinite(durationSec) || durationSec <= 0) return '00:00';
  const total = Math.max(0, Math.round(durationSec));
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) {
    return `${hours}:${pad2(mins)}:${pad2(secs)}`;
  }
  return `${pad2(mins)}:${pad2(secs)}`;
}

const distanceFormatters = new Map<number, Intl.NumberFormat>();

function getDistanceFormatter(decimals: number): Intl.NumberFormat {
  let formatter = distanceFormatters.get(decimals);
  if (!formatter) {
    formatter = new Intl.NumberFormat('en-US', {
      minimumFractionDigits: decimals,
      maximumFractionDigits: decimals,
    });
    distanceFormatters.set(decimals, formatter);
  }
  return formatter;
}

export function formatDistance(km: number, decimals = 1): string {
  const safeKm = Number.isFinite(km) ? km : 0;
  return getDistanceFormatter(decimals).format(safeKm);
}

const WEEKDAYS_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
const weekdayCache = new Map<string, string>();
const MAX_WEEKDAY_CACHE = 1024;

export function formatWeekdayZh(isoDate: string): string {
  if (!isoDate) return '';
  const cached = weekdayCache.get(isoDate);
  if (cached !== undefined) return cached;

  let y = NaN;
  let m = NaN;
  let day = NaN;

  if (
    isoDate.length === 10 &&
    isoDate.charCodeAt(4) === 45 &&
    isoDate.charCodeAt(7) === 45
  ) {
    y = parseInt(isoDate.slice(0, 4), 10);
    m = parseInt(isoDate.slice(5, 7), 10);
    day = parseInt(isoDate.slice(8, 10), 10);
  } else {
    const parts = isoDate.split('-');
    if (parts.length === 3) {
      y = parseInt(parts[0], 10);
      m = parseInt(parts[1], 10);
      day = parseInt(parts[2], 10);
    }
  }

  if (Number.isNaN(y) || Number.isNaN(m) || Number.isNaN(day)) return '';
  const utcMs = Date.UTC(y, m - 1, day);
  if (Number.isNaN(utcMs)) return '';

  const result = WEEKDAYS_ZH[new Date(utcMs).getUTCDay()] ?? '';
  if (weekdayCache.size >= MAX_WEEKDAY_CACHE) weekdayCache.clear();
  weekdayCache.set(isoDate, result);
  return result;
}

const TIME_OF_DAY_RE = /T(\d{2}:\d{2})/;

function isAsciiDigit(code: number): boolean {
  return code >= 48 && code <= 57;
}

export function formatTimeOfDay(startedAt: string): string {
  if (!startedAt) return '';
  if (
    startedAt.length >= 16 &&
    startedAt.charCodeAt(10) === 84 &&
    startedAt.charCodeAt(13) === 58 &&
    isAsciiDigit(startedAt.charCodeAt(11)) &&
    isAsciiDigit(startedAt.charCodeAt(12)) &&
    isAsciiDigit(startedAt.charCodeAt(14)) &&
    isAsciiDigit(startedAt.charCodeAt(15))
  ) {
    return startedAt.slice(11, 16);
  }
  const match = TIME_OF_DAY_RE.exec(startedAt);
  return match ? match[1] : '';
}

export function getMonthLabels(monthIndex: number): { zh: string; en: string } {
  const idx = Math.max(0, Math.min(11, monthIndex));
  return MONTH_LABEL_PAIRS[idx];
}

/**
 * Projects WGS-84 [lat, lng] coordinates into a clean normalized North-Up SVG path
 * for crisp mini route silhouettes on story cards & activity rows.
 */
export function projectGpsToSvgPath(
  points: LatLngPoint[],
  width = 120,
  height = 80,
  padding = 8,
  options?: { alignLeft?: boolean }
): {
  d: string;
  start: [number, number];
  end: [number, number];
  mapped: [number, number][];
} {
  const len = points.length;
  if (len === 0) {
    return { d: '', start: [0, 0], end: [0, 0], mapped: [] };
  }

  let latSum = 0;
  for (let i = 0; i < len; i++) {
    latSum += points[i][0];
  }
  // Mercator-like longitudinal correction at the route's mean latitude
  const cosLat = Math.cos((latSum / len) * (Math.PI / 180));

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (let i = 0; i < len; i++) {
    const p = points[i];
    const x = p[1] * cosLat;
    const y = -p[0];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  const spanX = Math.max(maxX - minX, 0.0001);
  const spanY = Math.max(maxY - minY, 0.0001);
  const availW = width - padding * 2;
  const availH = height - padding * 2;
  const scale = Math.min(availW / spanX, availH / spanY);

  const offsetX = options?.alignLeft
    ? padding
    : padding + (availW - spanX * scale) / 2;
  const offsetY = padding + (availH - spanY * scale) / 2;

  const mapped = new Array<[number, number]>(len);
  let d = '';

  for (let i = 0; i < len; i++) {
    const p = points[i];
    const mx = Math.round((offsetX + (p[1] * cosLat - minX) * scale) * 100) / 100;
    const my = Math.round((offsetY + (-p[0] - minY) * scale) * 100) / 100;
    mapped[i] = [mx, my];
    d += i === 0 ? `M ${mx} ${my}` : ` L ${mx} ${my}`;
  }

  return { d, start: mapped[0], end: mapped[len - 1], mapped };
}
