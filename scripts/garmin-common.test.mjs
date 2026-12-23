import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  extractCityFromLocation,
  inferType,
  buildSplits,
  normalizeSplitElevation,
  computeElevationGain,
  finalize,
  formatLocalIso,
  formatUtcWallClock,
  parseRecordedDateTime,
  writeJsonAtomic,
} from './garmin-common.mjs'
import { computeHrZones, computeHrReserveFloors, extractZoneThresholds, fetchGarminHrZoneConfig, isMockActivity } from './sync-garmin-api.mjs'
import { buildRouteFiles, buildSlimActivities } from './build-runtime-data.mjs'

test('extractCityFromLocation 从 Garmin locationName 提取城市', () => {
  assert.equal(extractCityFromLocation('运城市'), '运城')
  assert.equal(extractCityFromLocation('忻州市'), '忻州')
  assert.equal(extractCityFromLocation('山西省运城市'), '运城')
  assert.equal(extractCityFromLocation('北京市朝阳区'), '北京')
  assert.equal(extractCityFromLocation('NWS-3*10min'), '')
  assert.equal(extractCityFromLocation(''), '')
})

test('inferType 识别中文训练名称', () => {
  assert.equal(inferType('运城市 - 乳酸阈值', 6.5), 'tempo')
  assert.equal(inferType('运城市 - 无氧效果', 7.4), 'interval')
  assert.equal(inferType('运城市 - 冲刺训练', 6.5), 'interval')
  assert.equal(inferType('忻州市 - NWS-3*10min', 12), 'interval')
  assert.equal(inferType('运城市 - 基础训练', 6.5), 'easy')
  assert.equal(inferType('长距离拉练', 18), 'long')
  assert.equal(inferType('北京马拉松', 42.2), 'race')
})

test('finalize 优先使用 location 中的城市', () => {
  const a = finalize({
    date: '2026-12-20T13:59:41',
    name: '忻州市 跑步',
    city: '未知',
    location: '忻州市',
    distanceKm: 10,
    durationSec: 3000,
    route: [
      [38.4, 112.7],
      [38.41, 112.71],
    ],
  })
  assert.equal(a.city, '忻州')
  assert.equal(a.type, 'easy')
  assert.equal(a.note, undefined)
})

test('buildSplits 计算每公里分段与爬升', () => {
  // 约 1km 的两段（纬度差 0.009 度 ≈ 1000m）
  const route = [
    [38.0, 112.0],
    [38.0045, 112.0],
    [38.009, 112.0],
  ]
  const timestamps = [
    '2026-01-01T00:00:00Z',
    '2026-01-01T00:03:00Z',
    '2026-01-01T00:06:00Z',
  ]
  const splits = buildSplits(route, timestamps, [140, 150, 160], [1000, 1010, 1020])
  assert.equal(splits.length, 1)
  assert.equal(splits[0].km, 1)
  assert.ok(splits[0].paceSec >= 300 && splits[0].paceSec <= 360)
  assert.equal(splits[0].elevM, 20)
})

test('extractZoneThresholds 从 Garmin 心率区间配置提取 Z1-Z5 分界', () => {
  const thresholds = extractZoneThresholds({
    sport: 'RUNNING',
    zone1Floor: 100,
    zone2Floor: 120,
    zone3Floor: 140,
    zone4Floor: 160,
    zone5Floor: 180,
    maxHeartRateUsed: 200,
  })
  assert.deepEqual(thresholds, [120, 140, 160, 180])
  assert.equal(extractZoneThresholds({ zone2Floor: 120, zone3Floor: 120 }), null)
  assert.equal(extractZoneThresholds(null), null)
})

test('computeHrReserveFloors 按 Garmin GRC 储备心率百分比计算边界', () => {
  const floors = computeHrReserveFloors({
    trainingMethod: 'HR_RESERVE',
    maxHeartRateUsed: 197,
    restingHeartRateUsed: 43,
  })
  assert.deepEqual(floors, [134, 157, 172, 179, 189])
  assert.equal(computeHrReserveFloors({ trainingMethod: 'HR_MAX', maxHeartRateUsed: 197, restingHeartRateUsed: 43 }), null)
})

test('computeHrZones 不计入低于 Z1 下界的采样点', () => {
  const records = Array.from({ length: 100 }, (_, i) => ({
    timestamp: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(),
    heart_rate: i < 20 ? 120 : i < 60 ? 140 : 160,
  }))
  const zones = computeHrZones(records, 100, 197, [157, 172, 179, 189], 134)
  // 20s 低于 134 不计入；40s 140 为 Z1；40s 160 为 Z2
  assert.deepEqual(zones, [40, 40, 0, 0, 0])
})

test('fetchGarminHrZoneConfig 优先 RUNNING，其次 DEFAULT', async () => {
  const mock = async () => [
    { sport: 'DEFAULT', maxHeartRateUsed: 190 },
    { sport: 'RUNNING', maxHeartRateUsed: 200 },
  ]
  const running = await fetchGarminHrZoneConfig('token', mock)
  assert.equal(running.sport, 'RUNNING')
  const fallback = await fetchGarminHrZoneConfig('token', async () => [{ sport: 'DEFAULT', maxHeartRateUsed: 190 }])
  assert.equal(fallback.sport, 'DEFAULT')
  const none = await fetchGarminHrZoneConfig('token', async () => null)
  assert.equal(none, null)
})

test('computeHrZones 支持 Garmin 自定义区间边界', () => {
  const records = Array.from({ length: 100 }, (_, i) => ({
    timestamp: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(),
    heart_rate: 140,
  }))
  const zones = computeHrZones(records, 100, 200, [120, 150, 170, 190])
  assert.equal(zones[1], 100)
  assert.equal(zones[0] + zones[2] + zones[3] + zones[4], 0)
})

test('computeHrZones 使用个人最大心率而非单次最大心率', () => {
  const records = Array.from({ length: 100 }, (_, i) => ({
    timestamp: new Date(Date.UTC(2026, 0, 1, 0, 0, i)).toISOString(),
    heart_rate: 140,
  }))
  const zones = computeHrZones(records, 100, 200) // 阈值 120/140/160/180 -> 140 落在 Z3
  assert.equal(zones[0], 0)
  assert.equal(zones[1], 0)
  assert.equal(zones[2], 100)
  assert.equal(zones[3], 0)
  assert.equal(zones[4], 0)
})


test('computeElevationGain 按 1.5m 滞回过滤海拔抖动', () => {
  assert.equal(computeElevationGain([100, 101, 100.5, 103, 102.8, 105]), 5)
})

test('normalizeSplitElevation 把分段爬升归一到活动总爬升', () => {
  const splits = [
    { km: 1, paceSec: 300, hr: 140, elevM: 30 },
    { km: 2, paceSec: 310, hr: 145, elevM: 60 },
    { km: 3, paceSec: 320, hr: 150, elevM: 30 },
  ]
  const out = normalizeSplitElevation(splits, 25)
  assert.equal(out.reduce((s, x) => s + x.elevM, 0), 25)
  assert.deepEqual(out.map((x) => x.elevM), [6, 13, 6])
  assert.deepEqual(normalizeSplitElevation(splits, 0).map((x) => x.elevM), [0, 0, 0])
})
test('computeHrZones 无心率采样时返回全 0，不伪造分布', () => {
  const records = [{ timestamp: '2026-01-01T00:00:00Z', heart_rate: 0 }, { timestamp: '2026-01-01T00:00:01Z' }]
  assert.deepEqual(computeHrZones(records, 3600, 197, [157, 172, 179, 189], 134), [0, 0, 0, 0, 0])
})

test('finalize 缺失字段时留 0 / 全 0 区间，不伪造数据', () => {
  const a = finalize({
    date: '2026-12-20T13:59:41',
    name: '测试跑',
    city: '运城',
    distanceKm: 5,
    durationSec: 1500,
  })
  assert.equal(a.avgHr, 0)
  assert.equal(a.maxHr, 0)
  assert.equal(a.avgCadence, 0)
  assert.deepEqual(a.hrZones, [0, 0, 0, 0, 0])
})

test('finalize 缺失用时与卡路里时保持 0，不估算伪造', () => {
  const a = finalize({
    date: '2026-12-20T13:59:41',
    name: '测试跑',
    city: '运城',
    distanceKm: 5,
  })
  assert.equal(a.durationSec, 0)
  assert.equal(a.calories, 0)
  assert.equal(a.paceSecPerKm, 0)
})

test('finalize 回退心率只统计有效分段心率', () => {
  const a = finalize({
    date: '2026-12-20T13:59:41',
    name: '测试跑',
    distanceKm: 3,
    durationSec: 900,
    splits: [
      { km: 1, paceSec: 300, hr: 150, elevM: 0 },
      { km: 2, paceSec: 300, hr: 0, elevM: 0 },
      { km: 3, paceSec: 300, hr: 170, elevM: 0 },
    ],
  })
  assert.equal(a.avgHr, 160)
})

test('writeJsonAtomic 原子写入 JSON 文件', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'runner-json-'))
  const file = path.join(dir, 'data.json')
  writeJsonAtomic(file, [{ id: 'a' }])
  assert.deepEqual(JSON.parse(fs.readFileSync(file, 'utf8')), [{ id: 'a' }])
  assert.equal(fs.readdirSync(dir).length, 1)
  fs.rmSync(dir, { recursive: true, force: true })
})

test('本地导入时间以文件记录为准并避免时区偏移', () => {
  assert.equal(formatLocalIso('2026-12-22 09:38:48'), '2026-12-22T09:38:48')
  assert.equal(formatLocalIso('2026-12-22T09:38:48'), '2026-12-22T09:38:48')
  // 带显式时区偏移的文件时间保留字面当地时间
  assert.equal(formatLocalIso('2026-12-22T09:38:48+08:00'), '2026-12-22T09:38:48')
  assert.equal(parseRecordedDateTime('2026/12/22 9:38'), '2026-12-22T09:38:00')
  const local = new Date(2026, 11, 22, 9, 38, 48)
  assert.equal(formatLocalIso(local), '2026-12-22T09:38:48')
  assert.equal(formatLocalIso(local.toISOString()), '2026-12-22T09:38:48')
  assert.match(formatLocalIso('2026-12-22T01:38:48Z'), /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}$/)
  // FIT local_timestamp：UTC getters 读回当地时间
  assert.equal(formatUtcWallClock(new Date(Date.UTC(2026, 11, 22, 9, 38, 48))), '2026-12-22T09:38:48')
})

test('isMockActivity 只移除示例数据，保留本地导入活动', () => {
  assert.equal(isMockActivity({ id: '2026-001', source: 'mock' }), true)
  assert.equal(isMockActivity({ id: 'act-123' }), true)
  assert.equal(isMockActivity({ id: 'mock-1' }), true)
  assert.equal(isMockActivity({ id: 'garmin-123' }), false)
  assert.equal(isMockActivity({ id: 'gpx-run.gpx' }), false)
  assert.equal(isMockActivity({ id: 'csv-export-2026-12-22' }), false)
  assert.equal(isMockActivity({ id: 'fit-run.fit' }), false)
})

test('buildSlimActivities 精简运行时字段并把轨迹拆分到独立文件', () => {
  const input = [
    {
      id: 'garmin-1',
      date: '2026-01-02T09:00:00',
      name: '晨跑',
      distanceKm: 10,
      route: [
        [38.123456, 112.123456],
        [38.2, 112.2],
      ],
      splits: [{ km: 1, paceSec: 300, hr: 150, elevM: 5 }],
      hrZones: [1, 2, 3, 4, 5],
      note: '状态不错',
      source: 'garmin',
    },
    { id: 'garmin-2', date: '2026-01-03T09:00:00', distanceKm: 0 },
  ]
  const out = buildSlimActivities(input)
  assert.equal(out.length, 1)
  assert.equal(out[0].route, undefined)
  assert.deepEqual(out[0].splits, [300])
  assert.equal(out[0].hrZones, undefined)
  assert.equal(out[0].note, '状态不错')

  const { routes, details, thumbs } = buildRouteFiles(input)
  assert.equal(routes.size, 1)
  assert.equal(routes.get('garmin-1')[0][0], 38.1235)
  assert.equal(routes.get('garmin-1')[0][1], 112.1235)
  assert.equal(details.size, 1)
  assert.deepEqual(details.get('garmin-1').splits, [{ km: 1, paceSec: 300, hr: 150, elevM: 5 }])
  assert.deepEqual(details.get('garmin-1').hrZones, [1, 2, 3, 4, 5])
  assert.equal(thumbs['garmin-1'].length, 2)
  assert.equal(thumbs['garmin-2'], undefined)
})
