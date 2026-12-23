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

const FIT_INTENSITY_BY_CODE = {
  0: 'active',
  1: 'rest',
  2: 'warmup',
  3: 'cooldown',
  4: 'recovery',
  5: 'interval',
  6: 'other',
}

const VALID_SPLIT_INTENSITIES = new Set(['warmup', 'active', 'rest', 'recovery', 'cooldown'])

function decodeFitLapIntensity(raw) {
  if (raw === undefined || raw === null || raw === '') return undefined
  const key =
    typeof raw === 'number'
      ? FIT_INTENSITY_BY_CODE[raw]
      : /^\d+$/.test(String(raw).trim())
        ? FIT_INTENSITY_BY_CODE[Number(raw)]
        : String(raw).trim().toLowerCase()
  if (!key) return undefined
  if (key === 'warm_up') return 'warmup'
  if (key === 'cool_down') return 'cooldown'
  if (key === 'interval') return 'active'
  if (key === 'other') return 'other'
  return VALID_SPLIT_INTENSITIES.has(key) ? key : undefined
}

function hasValidWorkoutStepIndex(raw) {
  if (raw === undefined || raw === null || raw === '') return false
  const n = Number(raw)
  return Number.isInteger(n) && n >= 0 && n < 1000
}

/**
 * 从 Garmin 原生 FIT 数据 1:1 提取分段（splits）：
 * - 只要 fitData.laps 存在有效计圈（distM > 0 || timerSec > 0，仅过滤 <1s 且 <5m 的停表误触微圈及末尾 <20m 且 <=12s 的按停表延迟微圈），
 *   无论 1km 自动计圈、3min 间歇、800m 间歇、原地休息还是手动按圈，均 1:1 原样映射为 splits；
 * - 结构化训练（任一 lap 含有效 wkt_step_index < 1000 或非 active 的强度标签）保留每圈 intensity；
 * - 仅当 fitData.laps 为空时，才回退到手表校准 rec.distance 或 GPS 轨迹 1km 分段。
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

  const validLaps = rawLaps.filter((l) => {
    if (!l || typeof l !== 'object') return false
    const distM = Math.max(0, Number(l.total_distance) || 0)
    const timerSec = Math.max(0, Number(l.total_timer_time ?? l.total_elapsed_time) || 0)
    if (distM <= 0 && timerSec <= 0) return false
    if (timerSec < 1 && distM < 5) return false
    return true
  })
  while (validLaps.length > 1) {
    const tail = validLaps[validLaps.length - 1]
    const tailDistM = Math.max(0, Number(tail.total_distance) || 0)
    const tailTimerSec = Math.max(0, Number(tail.total_timer_time ?? tail.total_elapsed_time) || 0)
    if (tailDistM < 20 && tailTimerSec <= 12) {
      validLaps.pop()
    } else {
      break
    }
  }

  if (validLaps.length > 0) {
    const isStructured = validLaps.some((l) => {
      if (hasValidWorkoutStepIndex(l.wkt_step_index)) return true
      const rawInt = l.intensity
      if (rawInt === 5 || String(rawInt || '').trim().toLowerCase() === 'interval') return true
      const decoded = decodeFitLapIntensity(rawInt)
      return Boolean(decoded && decoded !== 'active' && decoded !== 'other')
    })

    const splits = []
    for (let i = 0; i < validLaps.length; i++) {
      const lap = validLaps[i]
      const distM = Math.max(0, Number(lap.total_distance) || 0)
      const timerSec = Math.max(
        0,
        Number(lap.total_timer_time) || Number(lap.total_elapsed_time) || 0,
      )
      const distanceKm = Math.round((distM / 1000) * 100) / 100
      const durationSec = timerSec > 0 ? Math.max(1, Math.round(timerSec)) : 0
      const paceSec = distM >= 20 && timerSec > 0 ? Math.round(timerSec / (distM / 1000)) : 0
      if (paceSec <= 0 && durationSec <= 0) continue

      const cad = extractFitCadenceSpm(
        lap.avg_running_cadence ?? lap.avg_cadence,
        lap.avg_fractional_cadence ?? lap.fractional_avg_cadence,
      )
      const entry = {
        km: splits.length + 1,
        distanceKm,
        durationSec,
        paceSec,
        hr: Math.max(0, Math.round(Number(lap.avg_heart_rate) || 0)),
        ...(cad > 0 ? { cadence: cad } : {}),
        elevM: Math.max(0, Math.round(Number(lap.total_ascent) || 0)),
      }
      if (isStructured) {
        const decoded = decodeFitLapIntensity(lap.intensity)
        if (decoded && VALID_SPLIT_INTENSITIES.has(decoded)) {
          entry.intensity = decoded
        } else if (hasValidWorkoutStepIndex(lap.wkt_step_index) && decoded !== 'other') {
          entry.intensity = 'active'
        }
      }
      splits.push(entry)
    }
    if (splits.length > 0) return { splits, laps: [] }
  }

  // Fallback 1: fitData.laps 为空时，从手表校准 rec.distance 插值生成 1-km splits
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
    if (splits.length > 0) return { splits, laps: [] }
  }

  // Final fallback: GPS route haversine (plain GPX / legacy FIT without laps or distance)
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
    return { splits: buildSplits(route, timestamps, hrs, elevs, targetKm), laps: [] }
  }

  return { splits: [], laps: [] }
}

/**
 * 从原生 FIT records 提取高真实感紧凑遥测时间序列（≤maxPoints 点）：
 * - 使用 ~12s（或 ≥25m）滑动窗口计算平滑真实配速，消除单秒 GPS 跳点同时保留 3:00 间歇 / 1:00 恢复陡峭台阶；
 * - 合理跑步/慢跑配速钳制在 135..960 sec/km（2'15"..16'00"/km），速度 < 0.5 m/s 记为 0（原地休息）；
 * - 按距离均匀分桶抽稀到 ≤120 点，桶内对有效速度求调和平均配速、对有效心率/步频求均值。
 */
export function buildTelemetrySeries(fitData, maxPoints = 120) {
  const empty = { d: [], t: [], p: [], h: [], c: [] }
  if (!fitData || typeof fitData !== 'object') return empty
  const rawRecords =
    Array.isArray(fitData.records) && fitData.records.length > 0
      ? fitData.records
      : (Array.isArray(fitData.laps)
          ? fitData.laps
          : Array.isArray(fitData.session?.laps)
            ? fitData.session.laps
            : []
        ).flatMap((l) => (Array.isArray(l?.records) ? l.records : []))
  if (rawRecords.length < 2) return empty

  const samples = []
  let firstTsMs = null
  let usedRelativeTs = false
  let gpsCumDistM = 0
  let prevGps = null

  for (const rec of rawRecords) {
    if (!rec || typeof rec !== 'object') continue
    let tSec = Number(rec.timer_time)
    if (!Number.isFinite(tSec)) tSec = Number(rec.elapsed_time)
    if (!Number.isFinite(tSec)) {
      const ms = rec.timestamp != null ? new Date(rec.timestamp).getTime() : NaN
      if (!Number.isFinite(ms)) continue
      if (firstTsMs === null) firstTsMs = ms
      tSec = (ms - firstTsMs) / 1000
      usedRelativeTs = true
    }

    let dM = Number(rec.distance)
    if (!(rec.distance !== undefined && rec.distance !== null && Number.isFinite(dM) && dM >= 0)) {
      const lat = Number(rec.position_lat)
      const lng = Number(rec.position_long)
      if (Number.isFinite(lat) && Number.isFinite(lng) && (lat !== 0 || lng !== 0)) {
        const pt = [lat, lng]
        if (prevGps) gpsCumDistM += haversine(prevGps, pt)
        prevGps = pt
        dM = gpsCumDistM
      } else {
        continue
      }
    }

    const prev = samples[samples.length - 1]
    const d = prev ? Math.max(prev.d, dM) : Math.max(0, dM)
    const t = prev ? Math.max(prev.t, tSec) : Math.max(0, tSec)
    const rawSpeed = rec.enhanced_speed ?? rec.speed
    const speed =
      rawSpeed !== undefined &&
      rawSpeed !== null &&
      Number.isFinite(Number(rawSpeed)) &&
      Number(rawSpeed) >= 0
        ? Number(rawSpeed)
        : null
    const hr = Math.max(0, Math.round(Number(rec.heart_rate) || 0))
    const cad = extractFitCadenceSpm(rec.cadence ?? rec.running_cadence, rec.fractional_cadence)
    samples.push({ d, t, speed, hr, cad, pace: 0, effSpeed: 0 })
  }

  if (samples.length < 2) return empty
  const startD = samples[0].d
  const endD = samples[samples.length - 1].d
  const spanD = endD - startD
  if (endD < 50 || spanD <= 0) return empty

  if (usedRelativeTs && samples[0].d > 0 && samples[0].d < 100 && samples[0].t === 0) {
    const dt1 = samples[1].t - samples[0].t
    const dd1 = samples[1].d - samples[0].d
    const totalT = samples[samples.length - 1].t - samples[0].t
    const v0 = dd1 > 0 && dt1 > 0 ? dd1 / dt1 : totalT > 0 ? spanD / totalT : 0
    if (v0 > 0) {
      const offsetT = samples[0].d / v0
      for (const s of samples) s.t += offsetT
    }
  }

  const n = samples.length
  for (let i = 0; i < n; i++) {
    let lo = i
    let hi = i
    while (lo > 0 && samples[i].t - samples[lo - 1].t <= 6) lo--
    while (hi < n - 1 && samples[hi + 1].t - samples[i].t <= 6) hi++
    while (samples[hi].d - samples[lo].d < 25 && samples[hi].t - samples[lo].t < 12) {
      const canLo = lo > 0 && samples[i].t - samples[lo - 1].t <= 12
      const canHi = hi < n - 1 && samples[hi + 1].t - samples[i].t <= 12
      if (!canLo && !canHi) break
      if (canLo) lo--
      if (canHi) hi++
    }

    let v = NaN
    const winDt = samples[hi].t - samples[lo].t
    if (lo < hi && winDt > 0) {
      v = (samples[hi].d - samples[lo].d) / winDt
    } else if (samples[i].speed !== null) {
      v = samples[i].speed
    } else if (i > 0 && samples[i].t > samples[i - 1].t) {
      v = (samples[i].d - samples[i - 1].d) / (samples[i].t - samples[i - 1].t)
    } else if (i + 1 < n && samples[i + 1].t > samples[i].t) {
      v = (samples[i + 1].d - samples[i].d) / (samples[i + 1].t - samples[i].t)
    }

    if (!Number.isFinite(v) || v < 0.5) {
      samples[i].pace = 0
      samples[i].effSpeed = 0
    } else {
      const clampedPace = Math.min(960, Math.max(135, 1000 / v))
      samples[i].pace = Math.round(clampedPace)
      samples[i].effSpeed = 1000 / clampedPace
    }
  }

  const cap = Math.max(2, Math.floor(Number(maxPoints) || 120))
  const maxByResolution = Math.max(2, Math.round(spanD / 10) + 1)
  const bucketCount = Math.min(cap, samples.length, maxByResolution)
  const buckets = Array.from({ length: bucketCount }, () => [])
  for (let i = 0; i < n; i++) {
    const s = samples[i]
    const ratio = (s.d - startD) / spanD
    const idx = Math.min(bucketCount - 1, Math.max(0, Math.floor(ratio * bucketCount)))
    buckets[idx].push(s)
  }

  const nonEmpty = buckets.filter((b) => b.length > 0)
  if (nonEmpty.length < 2) return empty

  const round2 = (x) => Math.round(x * 100) / 100
  const outD = []
  const outT = []
  const outP = []
  const outH = []
  const outC = []

  for (let k = 0; k < nonEmpty.length; k++) {
    const grp = nonEmpty[k]
    const isFirst = k === 0
    const isLast = k === nonEmpty.length - 1
    const repD = isFirst
      ? grp[0].d
      : isLast
        ? grp[grp.length - 1].d
        : grp.reduce((sum, x) => sum + x.d, 0) / grp.length
    const repT = isFirst
      ? grp[0].t
      : isLast
        ? grp[grp.length - 1].t
        : grp.reduce((sum, x) => sum + x.t, 0) / grp.length

    const meanSpeed = grp.reduce((sum, x) => sum + x.effSpeed, 0) / grp.length
    const pVal =
      meanSpeed >= 0.5 ? Math.min(960, Math.max(135, Math.round(1000 / meanSpeed))) : 0

    const validHr = grp.filter((x) => x.hr > 0)
    const hVal =
      validHr.length > 0
        ? Math.round(validHr.reduce((sum, x) => sum + x.hr, 0) / validHr.length)
        : 0

    const validCad = grp.filter((x) => x.cad > 0)
    const cVal =
      validCad.length > 0
        ? Math.round(validCad.reduce((sum, x) => sum + x.cad, 0) / validCad.length)
        : 0

    outD.push(round2(repD / 1000))
    outT.push(Math.max(0, Math.round(repT)))
    outP.push(pVal)
    outH.push(hVal)
    outC.push(cVal)
  }

  return { d: outD, t: outT, p: outP, h: outH, c: outC }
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
  const hasNativeNonKmLaps = src.some(
    (s, idx) =>
      s &&
      typeof s === 'object' &&
      (Boolean(s.intensity) ||
        (idx < src.length - 1 &&
          s.distanceKm !== undefined &&
          Math.abs(Number(s.distanceKm) - 1) > 0.05)),
  )
  if (hasNativeNonKmLaps) {
    return normalizeSplitElevation(src, elevGainM)
  }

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
    hrZones: a.hrZones || [0, 0, 0, 0, 0],
    ...(a.series && Array.isArray(a.series.d) && a.series.d.length >= 2 ? { series: a.series } : {}),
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
      const fitData = {
        session: sessions[0] || {},
        activity: data.activity || {},
        laps: data.laps || sessions[0]?.laps || [],
        records: data.records || [],
      }
      fitData.series = buildTelemetrySeries(fitData)
      resolve(fitData)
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
  const series = fitData.series?.d?.length >= 2 ? fitData.series : buildTelemetrySeries(fitData)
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
    ...(series.d.length >= 2 ? { series } : {}),
    note: '',
  }
}
