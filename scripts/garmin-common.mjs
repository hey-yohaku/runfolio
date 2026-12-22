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

export function buildSplits(route, timestamps, hrs, elevs) {
  const splits = []
  if (!timestamps || timestamps.length !== route.length) return splits
  const ELEV_HYSTERESIS = 1.5 // 米：过滤气压/GPS 海拔抖动
  let km = 1
  let distAcc = 0
  let tStart = timestamps[0]
  let hrSum = 0
  let hrCnt = 0
  let elevGain = 0
  let elevRef = elevs && Number.isFinite(elevs[0]) ? elevs[0] : null
  for (let i = 1; i < route.length; i++) {
    const seg = haversine(route[i - 1], route[i])
    distAcc += seg
    if (hrs && hrs[i]) {
      hrSum += hrs[i]
      hrCnt++
    }
    if (elevs && Number.isFinite(elevs[i])) {
      const e = elevs[i]
      if (elevRef === null) {
        elevRef = e
      } else {
        const diff = e - elevRef
        if (diff >= ELEV_HYSTERESIS) {
          elevGain += diff
          elevRef = e
        } else if (diff <= -ELEV_HYSTERESIS) {
          elevRef = e
        }
      }
    }
    while (distAcc >= km * 1000) {
      const elapsed = (new Date(timestamps[i]) - new Date(tStart)) / 1000
      const frac = (distAcc - (km - 1) * 1000) / 1000
      const paceSec = Math.round(elapsed / frac)
      if (paceSec > 120 && paceSec < 1200) {
        splits.push({
          km,
          paceSec,
          hr: hrCnt ? Math.round(hrSum / hrCnt) : 0,
          elevM: Math.round(elevGain),
        })
      }
      km++
      tStart = timestamps[i]
      hrSum = 0
      hrCnt = 0
      elevGain = 0
      if (elevs && Number.isFinite(elevs[i])) elevRef = elevs[i]
    }
  }
  return splits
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
      resolve({ session: sessions[0] || {}, activity: data.activity || {}, records: data.records || [] })
    })
  })
}

export async function parseFitBuffer(buffer, fileName) {
  const { session: s, activity, records } = await parseFitData(buffer)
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
    splits: buildSplits(route, timestamps, hrs, elevs),
    note: '',
  }
}
