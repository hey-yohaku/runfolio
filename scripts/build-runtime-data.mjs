#!/usr/bin/env node
/**
 * 生成前端运行时数据（拆分为三份，避免首屏一次下载全部 GPS 轨迹）：
 *   1. public/data/activities.slim.json —— 活动索引（无轨迹，~145KB）
 *   2. public/data/thumbs.json          —— 列表缩略轨迹（每条抽稀到 ≤10 点，3 位小数，~88KB，空闲时预取）
 *   3. public/data/routes/<id>.json     —— 单条活动的完整轨迹（按需加载，~1KB/条）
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

const THUMB_POINTS = 10

const round4 = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n) * 1e4) / 1e4 : 0)
const round3 = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n) * 1e3) / 1e3 : 0)

/** 均匀抽稀到 ≤count 个点（保留首尾），供 46×32 列表缩略轨迹使用 */
export function downsampleRoute(route, count = THUMB_POINTS) {
  if (!Array.isArray(route) || route.length < 2) return []
  const n = Math.min(route.length, Math.max(2, count))
  const out = []
  for (let i = 0; i < n; i += 1) {
    const [lat, lng] = route[Math.round((i * (route.length - 1)) / (n - 1))]
    out.push([round3(lat), round3(lng)])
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

export function buildRouteFiles(input) {
  const routes = new Map()
  const thumbs = {}
  if (!Array.isArray(input)) return { routes, thumbs }
  for (const a of input) {
    if (!a || !(Number(a.distanceKm) > 0)) continue
    const route = Array.isArray(a.route) ? a.route.map(([lat, lng]) => [round4(lat), round4(lng)]) : []
    if (route.length < 2) continue
    routes.set(a.id, route)
    thumbs[a.id] = downsampleRoute(a.route)
  }
  return { routes, thumbs }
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
  const { routes, thumbs } = buildRouteFiles(raw)

  fs.mkdirSync(OUT_DIR, { recursive: true })
  fs.writeFileSync(OUT, JSON.stringify(slim))
  fs.writeFileSync(OUT_THUMBS, JSON.stringify(thumbs))

  // 清空旧轨迹文件，避免删除活动后残留
  fs.rmSync(OUT_ROUTES_DIR, { recursive: true, force: true })
  fs.mkdirSync(OUT_ROUTES_DIR, { recursive: true })
  for (const [id, route] of routes) {
    fs.writeFileSync(path.join(OUT_ROUTES_DIR, `${encodeURIComponent(id)}.json`), JSON.stringify(route))
  }

  const kb = (p) => Math.round(fs.statSync(p).size / 1024)
  console.log(
    `[data] slim runtime dataset -> ${path.relative(ROOT, OUT)} (${slim.length} runs, ${kb(OUT)} KB)`,
  )
  console.log(`[data] list thumbs -> ${path.relative(ROOT, OUT_THUMBS)} (${kb(OUT_THUMBS)} KB)`)
  console.log(
    `[data] per-run routes -> ${path.relative(ROOT, OUT_ROUTES_DIR)}/ (${routes.size} files, ${kb(OUT_ROUTES_DIR)} KB)`,
  )
}
