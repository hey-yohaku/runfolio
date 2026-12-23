#!/usr/bin/env node
/**
 * 生成前端运行时数据（拆分为三份，避免首屏一次下载全部 GPS 轨迹）：
 *   1. public/data/activities.slim.json —— 活动索引（无轨迹，~145KB）
 *   2. public/data/thumbs.json          —— 列表缩略轨迹（Douglas-Peucker 保形抽稀到 ≤48 点，4 位小数，空闲时预取）
 *   3. public/data/routes/<id>.json     —— 单条活动的按需遥测详情（完整轨迹 route + 逐公里 splits + 心率区间 hrZones）
 * 原始 data/activities.json 保持不变，供同步脚本增量合并使用。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SRC = path.join(ROOT, 'data/activities.json')
const OUT_DIR = path.join(ROOT, 'public/data')
const OUT = path.join(OUT_DIR, 'activities.slim.json')
const OUT_THUMBS = path.join(OUT_DIR, 'thumbs.json')
const OUT_ROUTES_DIR = path.join(OUT_DIR, 'routes')

const THUMB_POINTS = 48

const round4 = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n) * 1e4) / 1e4 : 0)

function dpKeepCount(pts, epsSq) {
  const n = pts.length
  const keep = new Uint8Array(n)
  keep[0] = 1
  keep[n - 1] = 1
  const stack = [[0, n - 1]]
  let kept = 2
  while (stack.length > 0) {
    const [s, e] = stack.pop()
    if (e - s <= 1) continue
    const ax = pts[s][0]
    const ay = pts[s][1]
    const dx = pts[e][0] - ax
    const dy = pts[e][1] - ay
    const lenSq = dx * dx + dy * dy
    let maxDistSq = -1
    let maxIdx = s
    for (let i = s + 1; i < e; i += 1) {
      const px = pts[i][0] - ax
      const py = pts[i][1] - ay
      let t = lenSq > 0 ? (px * dx + py * dy) / lenSq : 0
      if (t < 0) t = 0
      else if (t > 1) t = 1
      const ex = px - t * dx
      const ey = py - t * dy
      const dSq = ex * ex + ey * ey
      if (dSq > maxDistSq) {
        maxDistSq = dSq
        maxIdx = i
      }
    }
    if (maxDistSq > epsSq) {
      keep[maxIdx] = 1
      kept += 1
      stack.push([s, maxIdx], [maxIdx, e])
    }
  }
  return { keep, kept }
}

/**
 * Douglas-Peucker 保形抽稀到 ≤count 个点（保留首尾与所有关键弯道/折返点），
 * 使用 4 位小数（~11m 精度），保证 46×32 缩略轨迹清晰可辨认。
 */
export function downsampleRoute(route, count = THUMB_POINTS) {
  if (!Array.isArray(route) || route.length < 2) return []
  const maxPts = Math.max(2, count)
  if (route.length <= maxPts) {
    return route.map(([lat, lng]) => [round4(lat), round4(lng)])
  }

  // Mercator longitudinal correction so east-west vs north-south turns weigh equally
  const avgLatRad = (route.reduce((sum, p) => sum + p[0], 0) / route.length) * (Math.PI / 180)
  const cosLat = Math.cos(avgLatRad)
  const pts = route.map(([lat, lng]) => [lng * cosLat, lat])

  let minX = Infinity
  let maxX = -Infinity
  let minY = Infinity
  let maxY = -Infinity
  for (const [x, y] of pts) {
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }

  const maxSpan = Math.hypot(maxX - minX, maxY - minY) || 1
  let lo = 0
  let hi = maxSpan
  let bestKeep = null

  for (let iter = 0; iter < 18; iter += 1) {
    const mid = (lo + hi) * 0.5
    const { keep, kept } = dpKeepCount(pts, mid * mid)
    if (kept <= maxPts) {
      bestKeep = keep
      hi = mid
    } else {
      lo = mid
    }
  }

  if (!bestKeep) {
    bestKeep = dpKeepCount(pts, hi * hi).keep
  }

  const out = []
  for (let i = 0; i < route.length; i += 1) {
    if (bestKeep[i]) {
      const [lat, lng] = route[i]
      out.push([round4(lat), round4(lng)])
    }
  }
  return out
}

export function buildSlimActivities(input) {
  if (!Array.isArray(input)) return []
  return input
    .filter((a) => a && Number(a.distanceKm) > 0)
    .map((a) => {
      const out = {
        id: a.id,
        date: a.date,
        name: a.name,
        type: a.type,
        city: a.city,
        location: a.location,
        distanceKm: a.distanceKm,
        durationSec: a.durationSec,
        paceSecPerKm: a.paceSecPerKm,
        avgHr: a.avgHr,
        maxHr: a.maxHr,
        avgCadence: a.avgCadence,
        elevationGainM: a.elevationGainM,
        calories: a.calories,
        splits: Array.isArray(a.splits)
          ? a.splits.map((s) => (typeof s === 'number' ? s : s?.paceSec)).filter((n) => Number.isFinite(n) && n > 0)
          : [],
      }
      if (a.note) out.note = a.note
      return out
    })
    .sort((a, b) => String(b.date).localeCompare(String(a.date)))
}

const VALID_INTENSITIES = new Set(['warmup', 'active', 'rest', 'recovery', 'cooldown'])

function normalizeSplitIntensity(raw) {
  if (typeof raw !== 'string') return undefined
  const v = raw.trim().toLowerCase()
  if (v === 'interval') return 'active'
  return VALID_INTENSITIES.has(v) ? v : undefined
}

function normalizeDetailSplits(splits) {
  if (!Array.isArray(splits)) return []
  const out = []
  for (let i = 0; i < splits.length; i += 1) {
    const s = splits[i]
    if (typeof s === 'number') {
      if (Number.isFinite(s) && s > 0) {
        out.push({ km: i + 1, paceSec: Math.round(s), hr: 0, elevM: 0 })
      }
      continue
    }
    if (!s || typeof s !== 'object') continue
    const paceSec = Math.max(0, Math.round(Number(s.paceSec) || 0))
    const rawDur = Number(s.durationSec)
    const durationSec = Number.isFinite(rawDur) && rawDur > 0 ? Math.round(rawDur) : 0
    if (paceSec <= 0 && durationSec <= 0) continue
    const item = {
      km: Math.max(1, Math.round(Number(s.km ?? s.lapIndex) || i + 1)),
      paceSec,
      hr: Math.max(0, Math.round(Number(s.hr) || 0)),
      elevM: Math.round(Number(s.elevM) || 0),
    }
    if (s.distanceKm !== undefined && s.distanceKm !== null) {
      const distanceKm = Number(s.distanceKm)
      if (Number.isFinite(distanceKm) && distanceKm >= 0) {
        item.distanceKm = Math.round(distanceKm * 100) / 100
      }
    }
    if (durationSec > 0) {
      item.durationSec = durationSec
    }
    const cadence = Number(s.cadence)
    if (Number.isFinite(cadence) && cadence > 0) {
      item.cadence = Math.round(cadence)
    }
    const intensity = normalizeSplitIntensity(s.intensity)
    if (intensity) {
      item.intensity = intensity
    }
    out.push(item)
  }
  return out
}

function normalizeHrZones(zones) {
  if (!Array.isArray(zones) || zones.length === 0) return []
  return zones.slice(0, 5).map((n) => Math.max(0, Math.round(Number(n) || 0)))
}

function normalizeTelemetrySeries(series) {
  if (!series || typeof series !== 'object') return undefined
  if (
    !Array.isArray(series.d) ||
    !Array.isArray(series.p) ||
    !Array.isArray(series.h) ||
    !Array.isArray(series.c)
  ) {
    return undefined
  }
  const len = series.d.length
  if (len < 2 || series.p.length !== len || series.h.length !== len || series.c.length !== len) {
    return undefined
  }
  let t
  if (series.t !== undefined && series.t !== null) {
    if (!Array.isArray(series.t) || series.t.length !== len) return undefined
    t = series.t.map((n) => Math.max(0, Math.round(Number(n) || 0)))
  }
  return {
    d: series.d.map((n) => Math.max(0, Math.round((Number(n) || 0) * 100) / 100)),
    ...(t ? { t } : {}),
    p: series.p.map((n) => Math.max(0, Math.round(Number(n) || 0))),
    h: series.h.map((n) => Math.max(0, Math.round(Number(n) || 0))),
    c: series.c.map((n) => Math.max(0, Math.round(Number(n) || 0))),
  }
}

export function buildRouteFiles(input) {
  const routes = new Map()
  const details = new Map()
  const thumbs = {}
  if (!Array.isArray(input)) return { routes, details, thumbs }
  for (const a of input) {
    if (!a || !(Number(a.distanceKm) > 0)) continue
    const route = Array.isArray(a.route) ? a.route.map(([lat, lng]) => [round4(lat), round4(lng)]) : []
    const splits = normalizeDetailSplits(
      Array.isArray(a.splits) && a.splits.length > 0 ? a.splits : a.laps,
    )
    const hrZones = normalizeHrZones(a.hrZones)
    const series = normalizeTelemetrySeries(a.series)
    if (route.length >= 2) {
      routes.set(a.id, route)
      thumbs[a.id] = downsampleRoute(a.route)
    }
    if (route.length >= 2 || splits.length > 0 || hrZones.length > 0 || series) {
      details.set(a.id, {
        route: route.length >= 2 ? route : [],
        splits,
        hrZones,
        ...(series ? { series } : {}),
      })
    }
  }
  return { routes, details, thumbs }
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
if (isMain) {
  if (!fs.existsSync(SRC)) {
    console.warn('[data] 未找到 data/activities.json，跳过精简数据生成')
    process.exit(0)
  }
  let raw
  try {
    raw = JSON.parse(fs.readFileSync(SRC, 'utf8'))
  } catch (e) {
    console.error(`[data] activities.json 解析失败：${e.message}`)
    process.exit(1)
  }
  if (!Array.isArray(raw)) {
    console.warn('[data] activities.json 不是数组，跳过精简数据生成')
    process.exit(0)
  }
  const slim = buildSlimActivities(raw)
  const { details, thumbs } = buildRouteFiles(raw)

  fs.mkdirSync(OUT_DIR, { recursive: true })
  fs.writeFileSync(OUT, JSON.stringify(slim))
  fs.writeFileSync(OUT_THUMBS, JSON.stringify(thumbs))

  // 清空旧按需遥测文件，避免删除活动后残留
  fs.rmSync(OUT_ROUTES_DIR, { recursive: true, force: true })
  fs.mkdirSync(OUT_ROUTES_DIR, { recursive: true })
  let totalRouteBytes = 0
  for (const [id, detail] of details) {
    const filePath = path.join(OUT_ROUTES_DIR, `${encodeURIComponent(id)}.json`)
    const json = JSON.stringify(detail)
    fs.writeFileSync(filePath, json)
    totalRouteBytes += Buffer.byteLength(json)
  }

  const kb = (p) => Math.round(fs.statSync(p).size / 1024)
  console.log(
    `[data] slim runtime dataset -> ${path.relative(ROOT, OUT)} (${slim.length} runs, ${kb(OUT)} KB)`,
  )
  console.log(`[data] list thumbs -> ${path.relative(ROOT, OUT_THUMBS)} (${kb(OUT_THUMBS)} KB)`)
  console.log(
    `[data] per-run telemetry -> ${path.relative(ROOT, OUT_ROUTES_DIR)}/ (${details.size} files, ${Math.round(totalRouteBytes / 1024)} KB total)`,
  )
}
