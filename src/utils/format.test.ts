import test from 'node:test';
import assert from 'node:assert/strict';
import {
  formatPace,
  formatDurationClock,
  formatDistance,
  formatWeekdayZh,
  formatTimeOfDay,
  getMonthLabels,
  projectGpsToSvgPath,
} from './format.ts';

test('formatPace / formatDurationClock 处理有效值与缺失值', () => {
  assert.equal(formatPace(300), "5'00\"");
  assert.equal(formatPace(0), "--'--\"");
  assert.equal(formatPace(Number.NaN), "--'--\"");
  assert.equal(formatDurationClock(3000), '50:00');
  assert.equal(formatDurationClock(3725), '1:02:05');
});

test('formatDistance / formatWeekdayZh / formatTimeOfDay', () => {
  assert.equal(formatDistance(5539.84, 1), '5,539.8');
  assert.equal(formatDistance(12.864, 2), '12.86');
  assert.equal(formatWeekdayZh('2026-12-22'), '周二');
  assert.equal(formatWeekdayZh('bad-date'), '');
  assert.equal(formatTimeOfDay('2026-12-22T09:38:48'), '09:38');
  assert.equal(formatTimeOfDay(''), '');
});

test('getMonthLabels 限制在 1-12 月范围', () => {
  assert.deepEqual(getMonthLabels(0), { zh: '1月', en: 'JAN' });
  assert.deepEqual(getMonthLabels(11), { zh: '12月', en: 'DEC' });
  assert.deepEqual(getMonthLabels(99), { zh: '12月', en: 'DEC' });
  assert.deepEqual(getMonthLabels(-5), { zh: '1月', en: 'JAN' });
});

test('projectGpsToSvgPath 生成北朝上 SVG 路径并支持左对齐', () => {
  const empty = projectGpsToSvgPath([], 120, 80, 8);
  assert.equal(empty.d, '');
  const route: [number, number][] = [
    [31.2, 121.4],
    [31.21, 121.41],
    [31.2, 121.42],
  ];
  const centered = projectGpsToSvgPath(route, 120, 80, 8);
  assert.match(centered.d, /^M [\d.]+ [\d.]+( L [\d.]+ [\d.]+)+$/);
  assert.equal(centered.mapped.length, 3);
  const left = projectGpsToSvgPath(route, 120, 80, 8, { alignLeft: true });
  assert.equal(Math.min(...left.mapped.map(([x]) => x)), 8);
});
