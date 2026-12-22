import type { LatLngPoint } from '../types/run';

const MONTHS_ZH = [
  '1月', '2月', '3月', '4月', '5月', '6月',
  '7月', '8月', '9月', '10月', '11月', '12月',
];

const MONTHS_EN = [
  'JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN',
  'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC',
];

export function formatPace(paceSecPerKm: number): string {
  if (!Number.isFinite(paceSecPerKm) || paceSecPerKm <= 0) return "--'--\"";
  const rounded = Math.round(paceSecPerKm);
  const mins = Math.floor(rounded / 60);
  const secs = rounded % 60;
  return `${mins}'${String(secs).padStart(2, '0')}"`;
}

export function formatDurationZh(durationSec: number): string {
  const total = Math.max(0, Math.round(durationSec));
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  if (hours > 0) return `${hours}h ${String(mins).padStart(2, '0')}m`;
  return `${mins} min`;
}

export function formatDurationClock(durationSec: number): string {
  const total = Math.max(0, Math.round(durationSec));
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) {
    return `${hours}:${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
  }
  return `${String(mins).padStart(2, '0')}:${String(secs).padStart(2, '0')}`;
}

export function formatDistance(km: number, decimals = 1): string {
  return km.toLocaleString('en-US', {
    minimumFractionDigits: decimals,
    maximumFractionDigits: decimals,
  });
}

export function formatDateBilingual(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const monthIdx = Math.max(0, Math.min(11, parseInt(parts[1], 10) - 1));
  const day = parseInt(parts[2], 10);
  return `${MONTHS_EN[monthIdx]} ${String(day).padStart(2, '0')}`;
}

export function formatDateFullZh(isoDate: string): string {
  const parts = isoDate.split('-');
  if (parts.length !== 3) return isoDate;
  const monthIdx = Math.max(0, Math.min(11, parseInt(parts[1], 10) - 1));
  const day = parseInt(parts[2], 10);
  return `${parts[0]}年${MONTHS_ZH[monthIdx]}${day}日`;
}

const WEEKDAYS_ZH = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export function formatWeekdayZh(isoDate: string): string {
  const parts = isoDate.split('-').map((n) => parseInt(n, 10));
  if (parts.length !== 3 || parts.some((n) => Number.isNaN(n))) return '';
  const d = new Date(Date.UTC(parts[0], parts[1] - 1, parts[2]));
  return WEEKDAYS_ZH[d.getUTCDay()] ?? '';
}

export function formatTimeOfDay(startedAt: string): string {
  const match = startedAt.match(/T(\d{2}:\d{2})/);
  return match ? match[1] : '06:30';
}

export function getMonthLabels(monthIndex: number): { zh: string; en: string } {
  const idx = Math.max(0, Math.min(11, monthIndex));
  return { zh: MONTHS_ZH[idx], en: MONTHS_EN[idx] };
}

/**
 * Projects WGS-84 [lat, lng] coordinates into a clean normalized SVG path
 * for crisp mini route silhouettes on story cards & exportable posters.
 */
export function projectGpsToSvgPath(
  points: LatLngPoint[],
  width = 120,
  height = 80,
  padding = 8,
  options?: { autoLandscape?: boolean; alignLeft?: boolean }
): {
  d: string;
  start: [number, number];
  end: [number, number];
  mapped: [number, number][];
  rotated: boolean;
} {
  if (points.length === 0) {
    return { d: '', start: [0, 0], end: [0, 0], mapped: [], rotated: false };
  }

  // Mercator-like longitudinal correction at the route's mean latitude
  const avgLatRad =
    (points.reduce((sum, p) => sum + p[0], 0) / points.length) * (Math.PI / 180);
  const cosLat = Math.cos(avgLatRad);

  let projected = points.map(([lat, lng]) => [lng * cosLat, -lat] as [number, number]);

  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  for (const [x, y] of projected) {
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
  }

  let rotated = false;
  if (options?.autoLandscape && maxY - minY > (maxX - minX) * 1.15) {
    // Pure rigid 90° clockwise rotation (no mirroring) so south-to-north courses flow left-to-right
    projected = projected.map(([x, y]) => [-y, x] as [number, number]);
    rotated = true;
    minX = Infinity;
    maxX = -Infinity;
    minY = Infinity;
    maxY = -Infinity;
    for (const [x, y] of projected) {
      if (x < minX) minX = x;
      if (x > maxX) maxX = x;
      if (y < minY) minY = y;
      if (y > maxY) maxY = y;
    }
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

  const mapped: [number, number][] = projected.map(([x, y]) => [
    Number((offsetX + (x - minX) * scale).toFixed(2)),
    Number((offsetY + (y - minY) * scale).toFixed(2)),
  ]);

  let d = `M ${mapped[0][0]} ${mapped[0][1]}`;
  for (let i = 1; i < mapped.length; i++) {
    d += ` L ${mapped[i][0]} ${mapped[i][1]}`;
  }

  return { d, start: mapped[0], end: mapped[mapped.length - 1], mapped, rotated };
}
