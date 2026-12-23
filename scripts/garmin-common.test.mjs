import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  extractCityFromLocation,
  inferType,
  buildSplits,
  buildNativeFitSplits,
  normalizeActivitySplitsToDistance,
  normalizeSplitElevation,
  computeElevationGain,
  finalize,
  formatLocalIso,
  formatUtcWallClock,
  parseRecordedDateTime,
  writeJsonAtomic,
} from './garmin-common.mjs'
import {
  computeHrZones,
  computeHrReserveFloors,
  extractZoneThresholds,
  fetchGarminHrZoneConfig,
  isMockActivity,
  parseGarminApiSplits,
} from './sync-garmin-api.mjs'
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
  assert.equal(details.get('garmin-1').laps, undefined)
  assert.equal(thumbs['garmin-1'].length, 2)
  assert.equal(thumbs['garmin-2'], undefined)
})

test('buildNativeFitSplits 处理 Garmin 1km 自动计圈与末尾不足 1km 分段 (Case A)', () => {
  const fitData = {
    session: { total_distance: 3860, total_timer_time: 1158, total_ascent: 18 },
    laps: [
      {
        total_distance: 1000,
        total_timer_time: 302.4,
        avg_heart_rate: 145,
        avg_running_cadence: 90,
        total_ascent: 6,
      },
      {
        total_distance: 1000,
        total_timer_time: 295.1,
        avg_heart_rate: 152,
        avg_running_cadence: 92,
        total_ascent: 8,
      },
      {
        total_distance: 1000,
        total_timer_time: 288.6,
        avg_heart_rate: 158,
        avg_running_cadence: 93,
        total_ascent: 4,
      },
      {
        total_distance: 860,
        total_timer_time: 272.2,
        avg_heart_rate: 148,
        avg_running_cadence: 89,
        total_ascent: 0,
      },
    ],
    records: [],
  }

  const { splits, laps } = buildNativeFitSplits(fitData)
  assert.equal(laps.length, 0)
  assert.equal(splits.length, 4)
  assert.deepEqual(splits[0], {
    km: 1,
    distanceKm: 1,
    durationSec: 302,
    paceSec: 302,
    hr: 145,
    cadence: 180,
    elevM: 6,
  })
  assert.deepEqual(splits[3], {
    km: 4,
    distanceKm: 0.86,
    durationSec: 272,
    paceSec: Math.round(272 / 0.86),
    hr: 148,
    cadence: 178,
    elevM: 0,
  })

  // 末圈 < 50m（如 10.01km 按停表）不产生多余碎片分段
  const tinyTail = buildNativeFitSplits({
    laps: [
      { total_distance: 1000, total_timer_time: 300, avg_heart_rate: 150, avg_running_cadence: 90 },
      { total_distance: 12, total_timer_time: 4, avg_heart_rate: 148, avg_running_cadence: 88 },
    ],
    records: [],
  })
  assert.equal(tinyTail.splits.length, 1)
  assert.equal(tinyTail.splits[0].km, 1)
  assert.equal(tinyTail.splits[0].distanceKm, 1)
})

test('buildNativeFitSplits 处理结构化间歇训练并从 rec.distance 插值 1km 分段 + 原生 laps (Case B)', () => {
  // 模拟热身 600m (330s/km -> 198s) + 2 组 (700m 间歇 @250s/km=175s + 200m 慢跑 @400s/km=80s) + 冷身 460m (@350s/km=161s)
  // 总距离 = 600 + 700 + 200 + 700 + 200 + 460 = 2860m (2.86 km)
  const segments = [
    { dist: 600, dur: 198, hr: 136, cad: 88, elev: 4, intensity: 'warmup' },
    { dist: 700, dur: 175, hr: 172, cad: 95, elev: 2, intensity: 'active' },
    { dist: 200, dur: 80, hr: 154, cad: 84, elev: 0, intensity: 'rest' },
    { dist: 700, dur: 175, hr: 175, cad: 96, elev: 3, intensity: 'active' },
    { dist: 200, dur: 80, hr: 156, cad: 84, elev: 0, intensity: 'rest' },
    { dist: 460, dur: 161, hr: 142, cad: 87, elev: 1, intensity: 'cooldown' },
  ]

  const fitLaps = segments.map((seg) => ({
    total_distance: seg.dist,
    total_timer_time: seg.dur,
    avg_heart_rate: seg.hr,
    avg_running_cadence: seg.cad,
    total_ascent: seg.elev,
    intensity: seg.intensity,
  }))

  const records = [{ distance: 0, timer_time: 0, timestamp: '2026-12-22T01:38:48Z', heart_rate: 130, cadence: 88, enhanced_altitude: 800 }]
  let cumD = 0
  let cumT = 0
  let alt = 800
  for (const seg of segments) {
    const steps = 10
    for (let k = 1; k <= steps; k++) {
      cumD += seg.dist / steps
      cumT += seg.dur / steps
      alt += seg.elev / steps
      records.push({
        distance: Number(cumD.toFixed(2)),
        timer_time: Number(cumT.toFixed(2)),
        timestamp: new Date(Date.parse('2026-12-22T01:38:48Z') + cumT * 1000).toISOString(),
        heart_rate: seg.hr,
        cadence: seg.cad,
        enhanced_altitude: Number(alt.toFixed(2)),
      })
    }
  }

  const { splits, laps } = buildNativeFitSplits({
    session: { total_distance: 2860, total_timer_time: 869, total_ascent: 10 },
    laps: fitLaps,
    records,
  })

  // 1-km splits: 1K, 2K, 3K(0.86km)
  assert.equal(splits.length, 3)
  assert.equal(splits[0].km, 1)
  assert.equal(splits[0].distanceKm, 1)
  // 1st km = 600m warmup (198s) + 400m of 1st active (400/700 * 175s = 100s) = 298s
  assert.equal(splits[0].durationSec, 298)
  assert.equal(splits[0].paceSec, 298)
  assert.ok(splits[0].hr >= 145 && splits[0].hr <= 160)
  assert.ok(splits[0].cadence >= 180 && splits[0].cadence <= 186)

  // 2nd km = remaining 300m active (75s) + 200m rest (80s) + 500m of 2nd active (500/700 * 175 = 125s) = 280s
  assert.equal(splits[1].km, 2)
  assert.equal(splits[1].distanceKm, 1)
  assert.equal(splits[1].durationSec, 280)
  assert.equal(splits[1].paceSec, 280)

  // Final 0.86km = remaining 200m active (50s) + 200m rest (80s) + 460m cooldown (161s) = 291s
  assert.equal(splits[2].km, 3)
  assert.equal(splits[2].distanceKm, 0.86)
  assert.equal(splits[2].durationSec, 291)
  assert.equal(splits[2].paceSec, Math.round(291 / 0.86))

  // Structured workout laps preserved alongside 1km splits
  assert.equal(laps.length, 6)
  assert.equal(laps[0].lapIndex, 1)
  assert.equal(laps[0].km, 1)
  assert.equal(laps[0].distanceKm, 0.6)
  assert.equal(laps[0].intensity, 'warmup')
  assert.equal(laps[1].lapIndex, 2)
  assert.equal(laps[1].distanceKm, 0.7)
  assert.equal(laps[1].durationSec, 175)
  assert.equal(laps[1].paceSec, 250)
  assert.equal(laps[1].cadence, 190)
  assert.equal(laps[1].intensity, 'active')
})

test('parseGarminApiSplits 与 buildRouteFiles 支持距离、用时、步频与间歇分段 laps', () => {
  const apiParsed = parseGarminApiSplits({
    lapDTOs: [
      { distance: 700, movingDuration: 175, averageHR: 172, averageRunCadence: 190, elevationGain: 2, intensityType: 'ACTIVE' },
      { distance: 500, movingDuration: 175, averageHR: 148, averageRunCadence: 174, elevationGain: 1, intensityType: 'REST' },
    ],
  })
  assert.equal(apiParsed.laps.length, 2)
  assert.equal(apiParsed.laps[0].cadence, 190)
  assert.equal(apiParsed.laps[0].intensity, 'active')
  assert.equal(apiParsed.splits.length, 2)
  assert.equal(apiParsed.splits[0].distanceKm, 1)
  assert.equal(apiParsed.splits[1].distanceKm, 0.2)

  const { details } = buildRouteFiles([
    {
      id: 'garmin-interval',
      date: '2026-12-22T09:38:48',
      distanceKm: 1.2,
      route: [
        [38.4, 112.7],
        [38.41, 112.71],
      ],
      splits: apiParsed.splits,
      laps: apiParsed.laps,
      hrZones: [10, 20, 30, 40, 50],
    },
  ])
  const detail = details.get('garmin-interval')
  assert.equal(detail.splits.length, 2)
  assert.equal(detail.splits[1].distanceKm, 0.2)
  assert.ok(detail.splits[0].durationSec > 0)
  assert.equal(detail.laps.length, 2)
  assert.equal(detail.laps[0].distanceKm, 0.7)
  assert.equal(detail.laps[0].cadence, 190)
  assert.equal(detail.laps[0].intensity, 'active')
})

test('normalizeActivitySplitsToDistance 消除 GPS 溢出第 13K 并恢复 0.86km 末尾分段', () => {
  const normalized = normalizeActivitySplitsToDistance({
    id: 'garmin-674502366',
    distanceKm: 12.86,
    durationSec: 3846,
    elevationGainM: 26,
    splits: [
      { km: 1, paceSec: 346, hr: 128, elevM: 11 },
      { km: 2, paceSec: 341, hr: 135, elevM: 6 },
      { km: 3, paceSec: 307, hr: 144, elevM: 0 },
      { km: 4, paceSec: 266, hr: 170, elevM: 0 },
      { km: 5, paceSec: 262, hr: 172, elevM: 0 },
      { km: 6, paceSec: 265, hr: 173, elevM: 0 },
      { km: 7, paceSec: 276, hr: 173, elevM: 3 },
      { km: 8, paceSec: 278, hr: 172, elevM: 0 },
      { km: 9, paceSec: 267, hr: 173, elevM: 0 },
      { km: 10, paceSec: 267, hr: 173, elevM: 2 },
      { km: 11, paceSec: 269, hr: 173, elevM: 2 },
      { km: 12, paceSec: 324, hr: 160, elevM: 0 },
      { km: 13, paceSec: 367, hr: 142, elevM: 2 },
    ],
  })
  assert.equal(normalized.length, 13)
  assert.ok(normalized.slice(0, 12).every((s) => s.distanceKm === 1))
  assert.equal(normalized[12].km, 13)
  assert.equal(normalized[12].distanceKm, 0.86)
  assert.equal(
    normalized.reduce((sum, s) => sum + s.durationSec, 0),
    3846,
  )
  assert.equal(
    normalized.reduce((sum, s) => sum + s.elevM, 0),
    26,
  )
})
