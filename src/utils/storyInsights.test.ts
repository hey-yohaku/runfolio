import test from 'node:test';
import assert from 'node:assert/strict';
import {
  computeMarathonPb,
  computeSeasonStats,
  extractAvailableYears,
} from './storyInsights.ts';
import type { RunActivity } from '../types/run.ts';

function run(partial: Partial<RunActivity> & Pick<RunActivity, 'id' | 'date'>): RunActivity {
  return {
    startedAt: `${partial.date}T09:00:00`,
    title: '跑步',
    distanceKm: 10,
    durationSec: 3000,
    paceSecPerKm: 300,
    location: '忻州',
    gpsPoints: [],
    source: 'garmin',
    ...partial,
  };
}

test('extractAvailableYears 去重并按年份倒序', () => {
  const runs = [run({ id: 'a', date: '2025-01-01' }), run({ id: 'b', date: '2026-05-01' }), run({ id: 'c', date: '2026-06-01' })];
  assert.deepEqual(extractAvailableYears(runs), ['2026', '2025']);
});

test('computeSeasonStats 汇总跑量、月桶、爬升与连续天数', () => {
  const runs = [
    run({ id: '1', date: '2026-01-01', distanceKm: 10, durationSec: 3000, elevationGainM: 100, avgHr: 150, cadence: 180 }),
    run({ id: '2', date: '2026-01-02', distanceKm: 20, durationSec: 6000, elevationGainM: 200, avgHr: 160, cadence: 184 }),
    run({ id: '3', date: '2026-03-05', distanceKm: 5, durationSec: 1500, elevationGainM: 50 }),
  ];
  const stats = computeSeasonStats(runs);
  assert.equal(stats.totalRuns, 3);
  assert.equal(stats.totalDistanceKm, 35);
  assert.equal(stats.totalElevationM, 350);
  assert.equal(stats.longestStreakDays, 2);
  assert.equal(stats.months[0].distanceKm, 30);
  assert.equal(stats.months[2].distanceKm, 5);
  assert.equal(stats.peakMonthIndex, 0);
  assert.equal(stats.avgHr, 155);
  assert.equal(stats.avgCadence, 182);
  assert.equal(stats.avgPaceSec, Math.round(10500 / 35));
});

test('computeSeasonStats 空数据不伪造统计', () => {
  const stats = computeSeasonStats([]);
  assert.equal(stats.totalRuns, 0);
  assert.equal(stats.totalDistanceKm, 0);
  assert.equal(stats.avgPaceSec, null);
  assert.equal(stats.avgHr, null);
  assert.equal(stats.longestStreakDays, 0);
});

test('computeMarathonPb 自动挑选最快全马并支持 override', () => {
  const runs = [
    run({ id: 'm1', date: '2026-11-01', distanceKm: 42.195, durationSec: 13000, city: '北京' }),
    run({ id: 'm2', date: '2026-11-29', distanceKm: 42.195, durationSec: 12363, city: '西安', avgHr: 171 }),
    run({ id: 'h1', date: '2026-10-01', distanceKm: 21.1, durationSec: 5400 }),
  ];
  const pb = computeMarathonPb(runs);
  assert.equal(pb?.timeSec, 12363);
  assert.equal(pb?.city, '西安');
  assert.equal(pb?.avgHr, 171);
  const override = computeMarathonPb(runs, {
    timeSec: 11904,
    date: '2026-11-29',
    raceName: 'SHANGHAI MARATHON',
  });
  assert.equal(override?.timeSec, 11904);
  assert.equal(override?.city, '西安');
  assert.equal(override?.raceName, 'SHANGHAI MARATHON');
  assert.equal(computeMarathonPb([]), null);
});
