/**
 * Garmin 数据解析公共工具：供 import-garmin.mjs 与 sync-garmin-api.mjs 复用。
 */
import fs from 'node:fs'
import path from 'node:path'
import FitParserModule from 'fit-file-parser'

// 兼容 CJS / ESM 互操作：不同 Node 版本下 default 可能是构造函数或其包装对象
const FitParser = FitParserModule?.default ?? FitParserModule?.FitParser ?? FitParserModule

/* ---------------- helpers ---------------- */
export function haversine(a, b) {
  const R = 6371000
  const toRad = (x) => (x * Math.PI) / 180
  const dLat = toRad(b[0] - a[0])
  const dLng = toRad(b[1] - a[1])
  const la1 = toRad(a[0])
  const la2 = toRad(b[0])
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(la1) * Math.cos(la2) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

/** Douglas–Peucker decimation on [lat, lng] */
export function decimate(pts, tolerance = 0.00012) {
  if (pts.length <= 2) return pts
  const sqTol = tolerance * tolerance
  const sqSegDist = (p, a, b) => {
    let x = a[0]
    let y = a[1]
    let dx = b[0] - x
    let dy = b[1] - y
    if (dx !== 0 || dy !== 0) {
      const t = ((p[0] - x) * dx + (p[1] - y) * dy) / (dx * dx + dy * dy)
      if (t > 1) {
        x = b[0]
        y = b[1]
      } else if (t > 0) {
        x += dx * t
        y += dy * t
      }
    }
    dx = p[0] - x
    dy = p[1] - y
    return dx * dx + dy * dy
  }
  // iterative DP
  const keep = new Array(pts.length).fill(false)
  keep[0] = true
  keep[pts.length - 1] = true
  const stack = [[0, pts.length - 1]]
  while (stack.length) {
    const [first, last] = stack.pop()
    let maxDist = sqTol
    let index = -1
    for (let i = first + 1; i < last; i++) {
      const d = sqSegDist(pts[i], pts[first], pts[last])
      if (d > maxDist) {
        index = i
        maxDist = d
      }
    }
    if (index !== -1) {
      keep[index] = true
      stack.push([first, index], [index, last])
    }
  }
  return pts.filter((_, i) => keep[i])
}

/* 常见城市离线边界（[minLat, maxLat, minLng, maxLng]），用于从轨迹自动识别城市 */
export const CITY_BOXES = {
  北京: [39.4, 40.3, 115.7, 117.4],
  上海: [30.7, 31.9, 120.9, 122.1],
  广州: [22.9, 23.9, 112.9, 113.9],
  深圳: [22.4, 22.9, 113.7, 114.6],
  杭州: [29.9, 30.6, 119.6, 120.7],
  成都: [30.1, 31.0, 103.5, 104.9],
  南京: [31.6, 32.6, 118.3, 119.2],
  武汉: [30.2, 31.0, 113.7, 114.6],
  西安: [33.7, 34.7, 108.5, 109.5],
  重庆: [28.9, 30.2, 105.9, 107.2],
  苏州: [30.9, 31.6, 120.2, 121.0],
  天津: [38.6, 39.6, 116.8, 118.0],
  青岛: [35.9, 36.6, 119.9, 120.7],
  厦门: [24.4, 24.8, 117.9, 118.4],
  长沙: [28.0, 28.5, 112.7, 113.3],
  郑州: [34.5, 35.0, 113.3, 114.0],
  昆明: [24.7, 25.3, 102.5, 103.1],
  沈阳: [41.5, 42.1, 123.1, 123.8],
  哈尔滨: [45.4, 46.0, 126.2, 127.0],
  济南: [36.4, 37.0, 116.7, 117.4],
  福州: [25.8, 26.3, 119.1, 119.6],
  合肥: [31.6, 32.1, 117.0, 117.6],
  南昌: [28.4, 28.9, 115.7, 116.2],
  大连: [38.7, 39.2, 121.3, 121.9],
  宁波: [29.7, 30.1, 121.3, 121.9],
  无锡: [31.4, 31.8, 120.1, 120.6],
  东莞: [22.7, 23.2, 113.5, 114.2],
  佛山: [22.8, 23.3, 112.8, 113.4],
  珠海: [21.9, 22.5, 113.2, 113.6],
  海口: [19.8, 20.2, 110.1, 110.7],
  三亚: [18.1, 18.4, 109.3, 109.8],
  贵阳: [26.4, 26.8, 106.5, 107.0],
  南宁: [22.6, 23.1, 108.1, 108.6],
  兰州: [35.9, 36.3, 103.5, 104.0],
  太原: [37.7, 38.1, 112.3, 112.8],
  石家庄: [37.9, 38.3, 114.3, 114.7],
  长春: [43.7, 44.1, 125.1, 125.6],
  乌鲁木齐: [43.6, 44.0, 87.3, 87.8],
  拉萨: [29.5, 29.8, 91.0, 91.3],
  银川: [38.3, 38.7, 106.1, 106.4],
  西宁: [36.5, 36.8, 101.6, 101.9],
  呼和浩特: [40.7, 41.0, 111.5, 111.9],
  香港: [22.2, 22.5, 113.9, 114.4],
  澳门: [22.1, 22.2, 113.5, 113.6],
  台北: [25.0, 25.1, 121.5, 121.6],
}

/** 从 Garmin 的 locationName（如「忻州市」「山西省运城市」）中提取城市名 */
export function extractCityFromLocation(location) {
  const raw = String(location || '').trim()
  if (!raw) return ''
  const cleaned = raw.replace(/[（(].*?[)）]/g, '').trim()
  const matches = [...cleaned.matchAll(/([\u4e00-\u9fa5]{2,8}?)(市|地区|自治州|盟)/g)]
  if (matches.length) {
    const name = matches[matches.length - 1][1].replace(/^.*(?:省|自治区|特别行政区)/, '')
    if (name.length >= 2) return name
  }
  if (/^[\u4e00-\u9fa5]{2,6}$/.test(cleaned) && !/(区|县|镇|乡|村|街道)$/.test(cleaned)) return cleaned
  return ''
}

export function detectCity(route) {
  if (!route || route.length === 0) return '未知'
  let lat = 0
  let lng = 0
  for (const [la, ln] of route) {
    lat += la
    lng += ln
  }
  lat /= route.length
  lng /= route.length
  let nearest = null
  let nearestDist = Infinity
  for (const [name, [minLat, maxLat, minLng, maxLng]] of Object.entries(CITY_BOXES)) {
    if (lat >= minLat && lat <= maxLat && lng >= minLng && lng <= maxLng) return name
    const dist = haversine([lat, lng], [(minLat + maxLat) / 2, (minLng + maxLng) / 2]) / 1000
    if (dist < nearestDist) {
      nearestDist = dist
      nearest = name
    }
  }
  return nearestDist <= 70 ? nearest : '未知'
}

/** 按 1.5m 滞回过滤海拔抖动后计算累计爬升 */
export function computeElevationGain(elevs, hysteresis = 1.5) {
  if (!elevs || !elevs.length) return 0
  let gain = 0
  let ref = null
  for (const e of elevs) {
    if (!Number.isFinite(e)) continue
    if (ref === null) {
      ref = e
      continue
    }
    const diff = e - ref
    if (diff >= hysteresis) {
      gain += diff
      ref = e
    } else if (diff <= -hysteresis) {
      ref = e
    }
  }
  return gain
}

function extractFitCadenceSpm(rawCadence, fractional = 0) {
  const base = Number(rawCadence) || 0
  if (base <= 0) return 0
  const total = base + (Number(fractional) || 0)
  return Math.round(total > 130 ? total : total * 2)
}

export function buildSplits(route, timestamps, hrs, elevs, targetDistanceKm = 0) {
  const splits = []
  if (!route || route.length < 2 || !timestamps || timestamps.length !== route.length) return splits
  const ELEV_HYSTERESIS = 1.5 // 米：过滤气压/GPS 海拔抖动

  const cumDist = new Array(route.length).fill(0)
  for (let i = 1; i < route.length; i++) {
    cumDist[i] = cumDist[i - 1] + haversine(route[i - 1], route[i])
  }
  const rawTotalM = cumDist[route.length - 1]
  if (rawTotalM <= 0) return splits
  const targetM = Number(targetDistanceKm) > 0 ? Number(targetDistanceKm) * 1000 : rawTotalM
  const distScale = targetM / rawTotalM

  const tsMs = timestamps.map((t) => (t != null ? new Date(t).getTime() : NaN))
  if (!Number.isFinite(tsMs[0]) || !Number.isFinite(tsMs[tsMs.length - 1])) return splits

  let km = 1
  let splitStartMs = tsMs[0]
  let hrSum = 0
  let hrCnt = 0
  let elevGain = 0
  let elevRef = elevs && Number.isFinite(elevs[0]) ? elevs[0] : null

  for (let i = 1; i < route.length; i++) {
    const d0 = cumDist[i - 1] * distScale
    const d1 = cumDist[i] * distScale
    const t0 = tsMs[i - 1]
    const t1 = tsMs[i]
    if (!Number.isFinite(t0) || !Number.isFinite(t1)) continue

    let stepElev = 0
    if (elevs && Number.isFinite(elevs[i])) {
      const e = elevs[i]
      if (elevRef === null) {
        elevRef = e
      } else {
        const diff = e - elevRef
        if (diff >= ELEV_HYSTERESIS) {
          stepElev = diff
          elevRef = e
        } else if (diff <= -ELEV_HYSTERESIS) {
          elevRef = e
        }
      }
    }

    const hrVal = hrs && hrs[i] ? Number(hrs[i]) : 0
    if (hrVal > 0) {
      hrSum += hrVal
      hrCnt++
    }

    let segStartD = d0
    let segStartMs = t0
    let remElev = stepElev

    while (d1 >= km * 1000) {
      const targetD = km * 1000
      const spanD = d1 - segStartD
      const frac = spanD > 0 ? (targetD - segStartD) / spanD : 1
      const crossMs = segStartMs + frac * (t1 - segStartMs)
      elevGain += remElev * frac
      remElev *= 1 - frac

      const durationSec = Math.round((crossMs - splitStartMs) / 1000)
      const paceSec = durationSec
      if (paceSec > 90 && paceSec < 1800) {
        splits.push({
          km,
          distanceKm: 1,
          durationSec,
          paceSec,
          hr: hrCnt ? Math.round(hrSum / hrCnt) : 0,
          elevM: Math.round(elevGain),
        })
      }
      km++
      splitStartMs = crossMs
      segStartD = targetD
      segStartMs = crossMs
      hrSum = hrVal > 0 && d1 > targetD ? hrVal : 0
      hrCnt = hrVal > 0 && d1 > targetD ? 1 : 0
      elevGain = 0
    }

    elevGain += remElev
  }

  const remM = targetM - (km - 1) * 1000
  if (remM >= 50) {
    const rawDistKm = remM / 1000
    const distanceKm = Math.round(rawDistKm * 100) / 100
    const durationSec = Math.max(1, Math.round((tsMs[tsMs.length - 1] - splitStartMs) / 1000))
    const paceSec = Math.round(durationSec / rawDistKm)
    if (paceSec > 90 && paceSec < 1800) {
      splits.push({
        km,
        distanceKm,
        durationSec,
        paceSec,
        hr: hrCnt ? Math.round(hrSum / hrCnt) : 0,
        elevM: Math.round(elevGain),
      })
    }
  }
  return splits
}

function interpolateOneKmSplitsFromSamples(samples, sessionDistM = 0, sessionTimerSec = 0) {
  if (!Array.isArray(samples) || samples.length === 0) return []
  const ELEV_HYSTERESIS = 1.5
  const splits = []
  let km = 1
  let splitStartD = samples[0].d
  let splitStartT = samples[0].t
  let hrWeightedSum = 0
  let hrWeight = 0
  let cadWeightedSum = 0
  let cadWeight = 0
  let elevGain = 0
  let elevRef = samples[0].elev

  for (let k = 1; k < samples.length; k++) {
    const prev = samples[k - 1]
    const curr = samples[k]

    let stepElev = 0
    if (curr.elev !== null && Number.isFinite(curr.elev)) {
      if (elevRef === null || !Number.isFinite(elevRef)) {
        elevRef = curr.elev
      } else {
        const diff = curr.elev - elevRef
        if (diff >= ELEV_HYSTERESIS) {
          stepElev = diff
          elevRef = curr.elev
        } else if (diff <= -ELEV_HYSTERESIS) {
          elevRef = curr.elev
        }
      }
    } else if (curr.stepAscent > 0) {
      stepElev = curr.stepAscent
    }

    let segStartD = prev.d
    let segStartT = prev.t
    let remStepElev = stepElev

    while (curr.d >= km * 1000) {
      const targetD = km * 1000
      const spanD = curr.d - segStartD
      const frac = spanD > 0 ? (targetD - segStartD) / spanD : 1
      const crossT = segStartT + frac * (curr.t - segStartT)
      const dt = Math.max(0, crossT - segStartT)
      const w = dt > 0 ? dt : spanD > 0 ? frac : 1

      const segHr = curr.hr > 0 ? curr.hr : prev.hr
      if (segHr > 0) {
        hrWeightedSum += segHr * w
        hrWeight += w
      }
      const segCad = curr.cad > 0 ? curr.cad : prev.cad
      if (segCad > 0) {
        cadWeightedSum += segCad * w
        cadWeight += w
      }
      elevGain += remStepElev * frac
      remStepElev *= 1 - frac

      const durationSec = Math.max(1, Math.round(crossT - splitStartT))
      splits.push({
        km,
        distanceKm: 1,
        durationSec,
        paceSec: durationSec,
        hr: hrWeight > 0 ? Math.round(hrWeightedSum / hrWeight) : 0,
        cadence: cadWeight > 0 ? Math.round(cadWeightedSum / cadWeight) : 0,
        elevM: Math.round(elevGain),
      })

      km += 1
      splitStartD = targetD
      splitStartT = crossT
      segStartD = targetD
      segStartT = crossT
      hrWeightedSum = 0
      hrWeight = 0
      cadWeightedSum = 0
      cadWeight = 0
      elevGain = 0
    }

    const remDt = Math.max(0, curr.t - segStartT)
    if (remDt > 0 || curr.d > segStartD) {
      const w = remDt > 0 ? remDt : 1
      const segHr = curr.hr > 0 ? curr.hr : prev.hr
      if (segHr > 0) {
        hrWeightedSum += segHr * w
        hrWeight += w
      }
      const segCad = curr.cad > 0 ? curr.cad : prev.cad
      if (segCad > 0) {
        cadWeightedSum += segCad * w
        cadWeight += w
      }
      elevGain += remStepElev
    }
  }

  const last = samples[samples.length - 1]
  const endD =
    sessionDistM > last.d && sessionDistM - last.d <= 60
      ? sessionDistM
      : last.d
  const endT =
    sessionTimerSec >= last.t && sessionTimerSec - last.t <= 30
      ? sessionTimerSec
      : last.t

  const remDistM = endD - splitStartD
  if (remDistM >= 50) {
    const rawDistKm = remDistM / 1000
    const distanceKm = Math.round(rawDistKm * 100) / 100
    const durationSec = Math.max(1, Math.round(endT - splitStartT))
    const paceSec = Math.round(durationSec / rawDistKm)
    if (paceSec > 0 && Number.isFinite(paceSec)) {
      splits.push({
        km,
        distanceKm,
        durationSec,
        paceSec,
        hr: hrWeight > 0 ? Math.round(hrWeightedSum / hrWeight) : last.hr || 0,
        cadence: cadWeight > 0 ? Math.round(cadWeightedSum / cadWeight) : last.cad || 0,
        elevM: Math.round(elevGain),
      })
    }
  }

  return splits
}

/**
 * 从 Garmin 原生 FIT 数据提取 1km 分段（splits）与结构化训练分段（laps）：
 * - Case A：fitData.laps 为 Garmin 1km 自动计圈（非末圈均在 960..1040m 且末圈 <= 1040m），直接采用原生 lap 数据（末圈 >= 50m 保留）
 * - Case B：结构化间歇训练 / 手动计圈（如 NWS-10*3min），用手表校准的 rec.distance 插值生成 1km splits，并同时导出原生训练分段 laps
 * - Fallback：既无有效 laps 又无 rec.distance 时回退到 GPS 轨迹分段
 */
export function buildNativeFitSplits(fitData) {
  if (!fitData || typeof fitData !== 'object') return { splits: [], laps: [] }
  const session = fitData.session || {}
  const rawLaps = Array.isArray(fitData.laps)
    ? fitData.laps
    : Array.isArray(session.laps)
      ? session.laps
      : []
  const records = Array.isArray(fitData.records) ? fitData.records : []

  const validLaps = rawLaps.filter(
    (l) =>
      l &&
      Number(l.total_distance) > 0 &&
      (Number(l.total_timer_time) > 0 || Number(l.total_elapsed_time) > 0),
  )

  const isAutoOneKmLaps =
    validLaps.length >= 1 &&
    validLaps.slice(0, -1).every((l) => {
      const d = Number(l.total_distance) || 0
      return d >= 960 && d <= 1040
    }) &&
    Number(validLaps[validLaps.length - 1].total_distance) <= 1040

  // Case A: Garmin 1-km Auto-Lap
  if (isAutoOneKmLaps) {
    const splits = []
    for (let i = 0; i < validLaps.length; i++) {
      const lap = validLaps[i]
      const distM = Number(lap.total_distance) || 0
      const isLast = i === validLaps.length - 1
      if (isLast && distM < 50) continue
      const rawDistKm = distM / 1000
      if (rawDistKm <= 0) continue
      const distanceKm = Math.round(rawDistKm * 100) / 100
      const durationSec = Math.max(
        1,
        Math.round(Number(lap.total_timer_time || lap.total_elapsed_time) || 0),
      )
      const paceSec = Math.round(durationSec / rawDistKm)
      if (paceSec <= 0 || !Number.isFinite(paceSec)) continue
      splits.push({
        km: splits.length + 1,
        distanceKm,
        durationSec,
        paceSec,
        hr: Math.round(Number(lap.avg_heart_rate) || 0),
        cadence: extractFitCadenceSpm(
          lap.avg_running_cadence ?? lap.avg_cadence,
          lap.fractional_avg_cadence,
        ),
        elevM: Math.round(Number(lap.total_ascent) || 0),
      })
    }
    return { splits, laps: [] }
  }

  // Case B: Structured workout intervals / manual laps + watch-calibrated rec.distance
  const laps = []
  if (validLaps.length >= 2) {
    for (let i = 0; i < validLaps.length; i++) {
      const lap = validLaps[i]
      const distM = Number(lap.total_distance) || 0
      if (distM < 10) continue
      const rawDistKm = distM / 1000
      const distanceKm = Math.round(rawDistKm * 100) / 100
      if (distanceKm <= 0) continue
      const durationSec = Math.max(
        1,
        Math.round(Number(lap.total_timer_time || lap.total_elapsed_time) || 0),
      )
      const paceSec = Math.round(durationSec / rawDistKm)
      if (paceSec <= 0 || !Number.isFinite(paceSec)) continue
      const entry = {
        km: laps.length + 1,
        lapIndex: laps.length + 1,
        distanceKm,
        durationSec,
        paceSec,
        hr: Math.round(Number(lap.avg_heart_rate) || 0),
        cadence: extractFitCadenceSpm(
          lap.avg_running_cadence ?? lap.avg_cadence,
          lap.fractional_avg_cadence,
        ),
        elevM: Math.round(Number(lap.total_ascent) || 0),
      }
      if (typeof lap.intensity === 'string' && lap.intensity.trim()) {
        entry.intensity = lap.intensity.trim().toLowerCase()
      }
      laps.push(entry)
    }
  }

  // Build 1-km splits from watch-calibrated rec.distance & rec.timer_time / rec.timestamp
  const samples = []
  let firstTsMs = null
  let usedRelativeTs = false
  for (const rec of records) {
    if (!rec) continue
    const d = Number(rec.distance)
    if (!Number.isFinite(d) || d < 0) continue
    let tSec = Number(rec.timer_time)
    if (!Number.isFinite(tSec)) {
      const ms = rec.timestamp != null ? new Date(rec.timestamp).getTime() : NaN
      if (!Number.isFinite(ms)) continue
      if (firstTsMs === null) firstTsMs = ms
      tSec = (ms - firstTsMs) / 1000
      usedRelativeTs = true
    }
    const prev = samples[samples.length - 1]
    const clampedD = prev ? Math.max(prev.d, d) : d
    const clampedT = prev ? Math.max(prev.t, tSec) : Math.max(0, tSec)
    const hr = Number(rec.heart_rate) || 0
    const cad = extractFitCadenceSpm(rec.cadence ?? rec.running_cadence, rec.fractional_cadence)
    const rawElev = rec.enhanced_altitude ?? rec.altitude
    const elev =
      rawElev !== undefined && rawElev !== null && Number.isFinite(Number(rawElev))
        ? Number(rawElev)
        : null
    samples.push({ d: clampedD, t: clampedT, hr, cad, elev, stepAscent: 0 })
  }

  if (samples.length >= 2 && samples[samples.length - 1].d >= 50) {
    if (samples[0].d > 0 && samples[0].d < 100) {
      if (usedRelativeTs && samples[0].t === 0) {
        const totalSpanD = samples[samples.length - 1].d - samples[0].d
        const totalSpanT = samples[samples.length - 1].t - samples[0].t
        const v0 =
          samples[1].d > samples[0].d && samples[1].t > samples[0].t
            ? (samples[1].d - samples[0].d) / (samples[1].t - samples[0].t)
            : totalSpanD > 0 && totalSpanT > 0
              ? totalSpanD / totalSpanT
              : 0
        const dt0 = v0 > 0 ? samples[0].d / v0 : 0
        if (dt0 > 0) {
          for (const s of samples) s.t += dt0
        }
      }
      samples.unshift({
        d: 0,
        t: 0,
        hr: samples[0].hr,
        cad: samples[0].cad,
        elev: samples[0].elev,
        stepAscent: 0,
      })
    }

    const sessionDistM = Number(session.total_distance) || 0
    const sessionTimerSec = Number(session.total_timer_time || session.total_elapsed_time) || 0
    const splits = interpolateOneKmSplitsFromSamples(samples, sessionDistM, sessionTimerSec)
    if (splits.length > 0) return { splits, laps }
  }

  // Fallback when records have no rec.distance but structured validLaps exist (e.g. /splits API DTOs)
  if (validLaps.length >= 1) {
    const lapSamples = [{ d: 0, t: 0, hr: 0, cad: 0, elev: null, stepAscent: 0 }]
    let cumD = 0
    let cumT = 0
    for (const lap of validLaps) {
      const d = Number(lap.total_distance) || 0
      const t = Number(lap.total_timer_time || lap.total_elapsed_time) || 0
      if (d <= 0 || t <= 0) continue
      cumD += d
      cumT += t
      lapSamples.push({
        d: cumD,
        t: cumT,
        hr: Math.round(Number(lap.avg_heart_rate) || 0),
        cad: extractFitCadenceSpm(
          lap.avg_running_cadence ?? lap.avg_cadence,
          lap.fractional_avg_cadence,
        ),
        elev: null,
        stepAscent: Math.max(0, Number(lap.total_ascent) || 0),
      })
    }
    if (lapSamples.length >= 2 && cumD >= 50) {
      const splits = interpolateOneKmSplitsFromSamples(lapSamples, cumD, cumT)
      if (splits.length > 0) return { splits, laps }
    }
  }

  // Final fallback: GPS route haversine (plain GPX / legacy FIT without distance)
  if (records.length >= 2) {
    const route = []
    const timestamps = []
    const hrs = []
    const elevs = []
    for (const rec of records) {
      if (rec && rec.position_lat && rec.position_long) {
        route.push([Number(rec.position_lat.toFixed(5)), Number(rec.position_long.toFixed(5))])
        timestamps.push(rec.timestamp)
        hrs.push(rec.heart_rate || 0)
        elevs.push(Number(rec.enhanced_altitude ?? rec.altitude ?? 0))
      }
    }
    const targetKm = Number(session.total_distance) > 0 ? Number(session.total_distance) / 1000 : 0
    return { splits: buildSplits(route, timestamps, hrs, elevs, targetKm), laps }
  }

  return { splits: [], laps }
}

const pad2 = (n) => String(n).padStart(2, '0')

function formatDateParts(d) {
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}T${pad2(d.getHours())}:${pad2(d.getMinutes())}:${pad2(d.getSeconds())}`
}

/**
 * 解析文件里记录的运动时间，尽量保留“当时的当地时间”：
 * - 无时区或带显式偏移（如 +08:00）的字符串：保留文件字面上的日期时间（CSV / GPX 本地时间）
 * - 以 Z 结尾的 UTC 字符串：按运行环境本地时区换算（GPX 常见格式）
 * - Date 对象：按本地时区换算
 * 返回 YYYY-MM-DDTHH:mm:ss 或 null（无法解析）
 */
export function parseRecordedDateTime(value) {
  if (value === undefined || value === null || value === '') return null
  if (value instanceof Date) return Number.isNaN(value.getTime()) ? null : formatDateParts(value)
  const str = String(value).trim()
  const m = str.match(/^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})(?:[T\s]+(\d{1,2}):(\d{2})(?::(\d{2}))?)?/)
  if (m) {
    if (/z$/i.test(str)) {
      const d = new Date(str)
      return Number.isNaN(d.getTime()) ? null : formatDateParts(d)
    }
    return `${m[1]}-${pad2(m[2])}-${pad2(m[3])}T${pad2(m[4] ?? '0')}:${pad2(m[5] ?? '0')}:${pad2(m[6] ?? '0')}`
  }
  const d = new Date(str)
  return Number.isNaN(d.getTime()) ? null : formatDateParts(d)
}

/** 将时间戳/字符串统一为本地时间 YYYY-MM-DDTHH:mm:ss（无时区后缀） */
export function formatLocalIso(value) {
  return parseRecordedDateTime(value) ?? formatDateParts(new Date())
}

/**
 * FIT 的 local_timestamp 字段把“当地时间”按 UTC 纪元编码，
 * fit-file-parser 转成 Date 后需用 UTC getters 读回文件里记录的当地时间。
 */
export function formatUtcWallClock(value) {
  const d = value instanceof Date ? value : new Date(value)
  if (Number.isNaN(d.getTime())) return formatLocalIso(value)
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}T${pad2(d.getUTCHours())}:${pad2(d.getUTCMinutes())}:${pad2(d.getUTCSeconds())}`
}

/** 将每公里爬升按比例归一到 Garmin 统计的总爬升，避免分段累加虚高 */
export function normalizeSplitElevation(splits, targetM) {
  if (!splits || splits.length === 0) return splits || []
  const target = Math.max(0, Math.round(Number(targetM) || 0))
  const values = splits.map((sp) => Math.max(0, Number(sp.elevM) || 0))
  const sum = values.reduce((a, b) => a + b, 0)
  if (target === 0) return splits.map((sp) => ({ ...sp, elevM: 0 }))
  if (sum <= 0) return splits
  const raw = values.map((v) => (v / sum) * target)
  const floors = raw.map((v) => Math.floor(v))
  let remainder = target - floors.reduce((a, b) => a + b, 0)
  const order = raw
    .map((v, i) => ({ i, frac: v - Math.floor(v) }))
    .sort((a, b) => b.frac - a.frac)
  const result = [...floors]
  for (let k = 0; k < order.length && remainder > 0; k++, remainder--) result[order[k].i] += 1
  return splits.map((sp, i) => ({ ...sp, elevM: result[i] }))
}

/**
 * 修正历史由 GPS haversine 产生的分段溢出（如 12.86km 生成完整 13K 分段）并对齐 Garmin 距离与用时：
 * - 完整公里 1..floor(distanceKm) 标记 distanceKm: 1
 * - 末尾余量 >= 0.05 km 时生成单个末尾分段（distanceKm = remKm），余量 < 0.05 km 时移除多余溢出分段
 */
export function normalizeActivitySplitsToDistance(activity) {
  if (!activity || typeof activity !== 'object') return []
  const distKm = Number(activity.distanceKm) || 0
  const totalDur = Math.round(Number(activity.durationSec) || 0)
  const elevGainM = Math.round(Number(activity.elevationGainM) || 0)
  const src = Array.isArray(activity.splits) ? activity.splits : []
  if (src.length === 0 || distKm <= 0) return src

  const fullKm = Math.floor(distKm + 1e-9)
  const remKm = Math.round((distKm - fullKm) * 100) / 100
  const hasPartial = remKm >= 0.05

  if (fullKm === 0) {
    if (!hasPartial) return []
    const durationSec = totalDur > 0 ? totalDur : Math.max(1, Math.round((Number(src[0].paceSec) || 300) * remKm))
    const paceSec = Math.round(durationSec / remKm)
    return normalizeSplitElevation(
      [
        {
          km: 1,
          distanceKm: remKm,
          durationSec,
          paceSec,
          hr: Math.round(Number(src[0].hr) || 0),
          ...(Number(src[0].cadence) > 0 ? { cadence: Math.round(Number(src[0].cadence)) } : {}),
          elevM: Math.round(Number(src[0].elevM) || 0),
        },
      ],
      elevGainM,
    )
  }

  const fullSplits = src.slice(0, fullKm).map((s, idx) => ({
    km: idx + 1,
    distanceKm: 1,
    paceSec: Math.max(1, Math.round(Number(s.paceSec) || 0)),
    hr: Math.max(0, Math.round(Number(s.hr) || 0)),
    ...(Number(s.cadence) > 0 ? { cadence: Math.round(Number(s.cadence)) } : {}),
    elevM: Math.max(0, Math.round(Number(s.elevM) || 0)),
  }))

  let partialBase = null
  if (hasPartial) {
    if (src.length >= fullKm + 1) {
      const extras = src.slice(fullKm)
      const avgExtraPace = Math.max(
        1,
        Math.round(extras.reduce((sum, x) => sum + (Number(x.paceSec) || 0), 0) / extras.length),
      )
      const validHrs = extras.filter((x) => Number(x.hr) > 0)
      const avgExtraHr = validHrs.length
        ? Math.round(validHrs.reduce((sum, x) => sum + Number(x.hr), 0) / validHrs.length)
        : 0
      const validCads = extras.filter((x) => Number(x.cadence) > 0)
      const avgExtraCad = validCads.length
        ? Math.round(validCads.reduce((sum, x) => sum + Number(x.cadence), 0) / validCads.length)
        : 0
      const sumExtraElev = extras.reduce((sum, x) => sum + Math.max(0, Number(x.elevM) || 0), 0)
      partialBase = {
        km: fullKm + 1,
        distanceKm: remKm,
        paceSec: avgExtraPace,
        hr: avgExtraHr,
        ...(avgExtraCad > 0 ? { cadence: avgExtraCad } : {}),
        elevM: sumExtraElev,
      }
    } else if (fullSplits.length > 0) {
      const last = fullSplits[fullSplits.length - 1]
      partialBase = {
        km: fullKm + 1,
        distanceKm: remKm,
        paceSec: last.paceSec,
        hr: last.hr,
        ...(last.cadence ? { cadence: last.cadence } : {}),
        elevM: 0,
      }
    }
  } else if (src.length > fullKm && fullSplits.length > 0) {
    const extraElev = src.slice(fullKm).reduce((sum, x) => sum + Math.max(0, Number(x.elevM) || 0), 0)
    fullSplits[fullSplits.length - 1].elevM += extraElev
  }

  const all = partialBase ? [...fullSplits, partialBase] : fullSplits
  const rawDurModel = all.reduce((sum, s) => sum + s.paceSec * s.distanceKm, 0)
  const targetDur =
    totalDur > 0
      ? hasPartial
        ? totalDur
        : Math.round(totalDur * (fullKm / distKm))
      : 0
  const scale = rawDurModel > 0 && targetDur > 0 ? targetDur / rawDurModel : 1

  let timed
  if (targetDur > 0 && scale >= 0.95 && scale <= 1.8) {
    const exactDurs = all.map((s) => s.paceSec * s.distanceKm * scale)
    const rounded = exactDurs.map((d) => Math.max(1, Math.round(d)))
    let diff = targetDur - rounded.reduce((x, y) => x + y, 0)
    const order = exactDurs
      .map((d, i) => ({ i, frac: diff > 0 ? d - Math.floor(d) : Math.ceil(d) - d }))
      .sort((x, y) => y.frac - x.frac)
    for (let k = 0; k < order.length && diff !== 0; k++) {
      const idx = order[k].i
      if (diff > 0) {
        rounded[idx] += 1
        diff -= 1
      } else if (rounded[idx] > 1) {
        rounded[idx] -= 1
        diff += 1
      }
    }
    timed = all.map((s, i) => {
      const durationSec = rounded[i]
      const paceSec = s.distanceKm === 1 ? durationSec : Math.round(durationSec / s.distanceKm)
      return { ...s, durationSec, paceSec }
    })
  } else {
    timed = all.map((s) => {
      const durationSec = Math.max(1, Math.round(s.paceSec * s.distanceKm))
      const paceSec = s.distanceKm === 1 ? durationSec : Math.round(durationSec / s.distanceKm)
      return { ...s, durationSec, paceSec }
    })
  }

  return normalizeSplitElevation(timed, elevGainM)
}

export function inferType(name, distKm) {
  const n = (name || '').toLowerCase()
  if (/marathon|马拉松|半马|全马|race|比赛/.test(n)) return 'race'
  if (/interval|间歇|track|sprint|冲刺|无氧|速度|fartlek|法特莱克|\d+\s*[x×*]\s*\d+/.test(n)) return 'interval'
  if (/tempo|节奏|threshold|乳酸阈值|阈值/.test(n)) return 'tempo'
  if (/trail|越野/.test(n)) return 'trail'
  if (distKm >= 15) return 'long'
  return 'easy'
}

export function finalize(a) {
  const distKm = a.distanceKm || 0
  const elevationGainM = Math.round(a.elevationGainM || 0)
  const splits = normalizeSplitElevation(a.splits || [], elevationGainM)
  const validHrSplits = splits.filter((x) => (x.hr || 0) > 0)
  const avgHr =
    a.avgHr || (validHrSplits.length ? Math.round(validHrSplits.reduce((s, x) => s + x.hr, 0) / validHrSplits.length) : 0)
  const route = decimate(a.route || [])
  return {
    id: a.id || `garmin-${(a.date || '').replace(/[^0-9]/g, '').slice(0, 12)}`,
    date: a.date,
    name: a.name || '跑步',
    type: a.type || inferType(a.name, distKm),
    city:
      a.city && a.city !== '未知'
        ? a.city
        : extractCityFromLocation(a.location) || detectCity(route),
    location: a.location || '',
    distanceKm: Number(distKm.toFixed(2)),
    durationSec: Math.round(a.durationSec || 0),
    paceSecPerKm: a.paceSecPerKm || (a.durationSec && distKm > 0 ? Math.round(a.durationSec / distKm) : 0),
    avgHr: Math.round(avgHr),
    maxHr: Math.round(a.maxHr || 0),
    avgCadence: Math.round(a.avgCadence || 0),
    elevationGainM,
    calories: Math.round(a.calories || 0),
    route,
    splits,
    ...(Array.isArray(a.laps) && a.laps.length > 0
      ? { laps: normalizeSplitElevation(a.laps, elevationGainM) }
      : {}),
    hrZones: a.hrZones || [0, 0, 0, 0, 0],
    ...(a.note ? { note: a.note } : {}),
  }
}

/** 原子写入 JSON：先写临时文件再重命名，避免中断留下截断文件 */
export function writeJsonAtomic(file, data) {
  fs.mkdirSync(path.dirname(file), { recursive: true })
  const tmp = `${file}.${process.pid}.tmp`
  try {
    fs.writeFileSync(tmp, JSON.stringify(data))
    fs.renameSync(tmp, file)
  } catch (e) {
    try {
      fs.rmSync(tmp, { force: true })
    } catch {
      /* ignore */
    }
    throw e
  }
}

/* ---------------- FIT ---------------- */
export function parseFitData(buffer) {
  return new Promise((resolve, reject) => {
    const parser = new FitParser({ force: true, speedUnit: 'm/s', lengthUnit: 'm', elapsedRecordField: true, mode: 'both' })
    parser.parse(buffer, (err, data) => {
      if (err) return reject(err)
      const sessions = data.sessions || []
      resolve({
        session: sessions[0] || {},
        activity: data.activity || {},
        laps: data.laps || sessions[0]?.laps || [],
        records: data.records || [],
      })
    })
  })
}

export async function parseFitBuffer(buffer, fileName) {
  const fitData = await parseFitData(buffer)
  const { session: s, activity, records } = fitData
  const route = []
  const timestamps = []
  const hrs = []
  const elevs = []
  for (const rec of records) {
    if (rec.position_lat && rec.position_long) {
      route.push([Number(rec.position_lat.toFixed(5)), Number(rec.position_long.toFixed(5))])
      timestamps.push(rec.timestamp)
      hrs.push(rec.heart_rate || 0)
      elevs.push(Number(rec.enhanced_altitude ?? rec.altitude ?? 0))
    }
  }
  const fitLocalTimestamp = activity?.local_timestamp || s.local_timestamp
  const date = fitLocalTimestamp
    ? formatUtcWallClock(fitLocalTimestamp)
    : formatLocalIso(s.start_time || new Date())
  const distanceKm = (s.total_distance || 0) / 1000
  const native = buildNativeFitSplits(fitData)
  const splits =
    native.splits.length > 0 ? native.splits : buildSplits(route, timestamps, hrs, elevs, distanceKm)
  return {
    id: `fit-${path.basename(fileName)}`,
    date,
    name: s.sport ? `${s.sport} · FIT` : 'Garmin 跑步',
    type: inferType('', distanceKm),
    city: '未知',
    location: '',
    distanceKm,
    durationSec: Math.round(s.total_elapsed_time || s.total_timer_time || 0),
    paceSecPerKm: distanceKm > 0 ? Math.round((s.total_timer_time || 0) / distanceKm) : 0,
    avgHr: s.avg_heart_rate || 0,
    maxHr: s.max_heart_rate || 0,
    avgCadence: s.avg_running_cadence ? Math.round(s.avg_running_cadence * 2) : 0,
    elevationGainM: s.total_ascent || 0,
    calories: s.total_calories || 0,
    route,
    splits,
    ...(native.laps.length > 0 ? { laps: native.laps } : {}),
    note: '',
  }
}
