#!/usr/bin/env node
/**
 * 生成前端运行时精简数据 public/data/activities.slim.json：
 * 去掉前端不使用的 hrZones、精简 splits 为配速数组、轨迹坐标保留 4 位小数，
 * 在保持地图/统计展示不变的前提下显著降低首屏 JSON 体积。
 * 原始 data/activities.json 保持不变，供同步脚本增量合并使用。
 */
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const SRC = path.join(ROOT, 'data/activities.json')
const OUT = path.join(ROOT, 'public/data/activities.slim.json')

const round4 = (n) => (Number.isFinite(Number(n)) ? Math.round(Number(n) * 1e4) / 1e4 : 0)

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
      route: Array.isArray(a.route) ? a.route.map(([lat, lng]) => [round4(lat), round4(lng)]) : [],
      splits: Array.isArray(a.splits)
        ? a.splits.map((s) => (typeof s === 'number' ? s : s?.paceSec)).filter((n) => Number.isFinite(n) && n > 0)
        : [],
    }
    if (a.note) out.note = a.note
    return out
  })
  .sort((a, b) => String(b.date).localeCompare(String(a.date)))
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
  fs.mkdirSync(path.dirname(OUT), { recursive: true })
  fs.writeFileSync(OUT, JSON.stringify(slim))
  console.log(
    `[data] slim runtime dataset -> ${path.relative(ROOT, OUT)} (${slim.length} runs, ${Math.round(fs.statSync(OUT).size / 1024)} KB)`,
  )
}
