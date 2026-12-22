import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
import { XMLParser } from 'fast-xml-parser'
import { parse as parseCsv } from 'csv-parse/sync'
import { buildSplits, computeElevationGain, finalize, haversine, inferType, parseFitBuffer, writeJsonAtomic } from './garmin-common.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const RAW_DIR = path.resolve(__dirname, '../data/raw')
const OUT = path.resolve(__dirname, '../public/data/activities.json')

/* ---------------- GPX ---------------- */
const xml = new XMLParser({ ignoreAttributes: false, attributeNamePrefix: '@_' })
function parseGpx(content, fileName) {
  const doc = xml.parse(content)
  const gpx = doc.gpx || {}
  const trk = Array.isArray(gpx.trk) ? gpx.trk[0] : gpx.trk
  const segs = trk?.trkseg ? (Array.isArray(trk.trkseg) ? trk.trkseg : [trk.trkseg]) : []
  const route = []
  const timestamps = []
  const hrs = []
  const elevs = []
  for (const seg of segs) {
    const pts = Array.isArray(seg.trkpt) ? seg.trkpt : seg.trkpt ? [seg.trkpt] : []
    for (const pt of pts) {
      const lat = Number(pt['@_lat'])
      const lon = Number(pt['@_lon'])
      if (!Number.isFinite(lat) || !Number.isFinite(lon)) continue
      route.push([Number(lat.toFixed(5)), Number(lon.toFixed(5))])
      timestamps.push(pt.time || null)
      const hr = Number(pt.extensions?.hr || pt.extensions?.['gpxtpx:TrackPointExtension']?.['gpxtpx:hr'] || 0)
      hrs.push(hr || 0)
      const ele = Number(pt.ele)
      elevs.push(Number.isFinite(ele) ? ele : 0)
    }
  }
  const elevGain = computeElevationGain(elevs)
  let distM = 0
  for (let i = 1; i < route.length; i++) distM += haversine(route[i - 1], route[i])
  const distanceKm = distM / 1000
  const firstTime = timestamps.find(Boolean)
  const lastTime = [...timestamps].reverse().find(Boolean)
  const durationSec = firstTime && lastTime ? Math.round((new Date(lastTime) - new Date(firstTime)) / 1000) : 0
  const date = firstTime ? new Date(firstTime).toISOString().slice(0, 19) : new Date().toISOString().slice(0, 19)
  const validHrs = hrs.filter((h) => h > 0)
  return {
    id: `gpx-${path.basename(fileName)}`,
    date,
    name: trk?.name || `GPX · ${path.basename(fileName)}`,
    type: inferType(trk?.name || '', distanceKm),
    city: '未知',
    location: '',
    distanceKm,
    durationSec,
    paceSecPerKm: distanceKm > 0 && durationSec ? Math.round(durationSec / distanceKm) : 0,
    avgHr: validHrs.length ? validHrs.reduce((a, b) => a + b, 0) / validHrs.length : 0,
    maxHr: validHrs.length ? Math.max(...validHrs) : 0,
    avgCadence: 0,
    elevationGainM: elevGain,
    calories: Math.round(distanceKm * 65),
    route,
    splits: buildSplits(route, timestamps, hrs, elevs),
    note: '',
  }
}

/* ---------------- CSV (Garmin Connect activities export) ---------------- */
function parseGarminCsv(content, fileName) {
  const rows = parseCsv(content, { columns: true, skip_empty_lines: true, bom: true })
  const out = []
  for (const row of rows) {
    const keys = Object.keys(row)
    const find = (...names) => {
      for (const n of names) {
        const k = keys.find((x) => x.toLowerCase().replace(/\s+/g, '') === n.toLowerCase())
        if (k) return row[k]
      }
      return ''
    }
    const dateStr = find('Activity Date', 'Date', '时间', '日期')
    const title = find('Title', 'Activity Name', '名称', '标题') || '跑步'
    const typeStr = find('Activity Type', 'Type', '类型')
    if (!dateStr || !/run|跑步/i.test(`${typeStr} ${title}`)) continue
    const distance = parseFloat(find('Distance', '距离')) || 0
    const distanceKm = distance > 1000 ? distance / 1000 : distance
    const timeStr = find('Time', '用时', '时间')
    let durationSec = 0
    if (/^\d+:\d{2}:\d{2}/.test(timeStr)) {
      const [h, m, s] = timeStr.split(':').map(Number)
      durationSec = h * 3600 + m * 60 + s
    } else if (/^\d+:\d{2}$/.test(timeStr)) {
      const [m, s] = timeStr.split(':').map(Number)
      durationSec = m * 60 + s
    }
    const avgHr = parseFloat(find('Avg HR', 'Average Heart Rate', '平均心率')) || 0
    const maxHr = parseFloat(find('Max HR', '最大心率')) || 0
    const cadence = parseFloat(find('Avg Run Cadence', 'Cadence', '平均步频')) || 0
    const elev = parseFloat(find('Total Ascent', 'Elevation Gain', '累计爬升')) || 0
    const calories = parseFloat(find('Calories', '卡路里')) || 0
    const parsedDate = new Date(dateStr)
    if (Number.isNaN(parsedDate.getTime())) continue
    out.push({
      id: `csv-${path.basename(fileName)}-${dateStr}`,
      date: parsedDate.toISOString().slice(0, 19),
      name: title,
      type: inferType(title, distanceKm),
      city: '未知',
      location: '',
      distanceKm,
      durationSec,
      paceSecPerKm: distanceKm > 0 && durationSec ? Math.round(durationSec / distanceKm) : 0,
      avgHr,
      maxHr,
      avgCadence: cadence,
      elevationGainM: elev,
      calories,
      route: [],
      splits: [],
      note: '',
    })
  }
  return out
}

/* ---------------- main ---------------- */
async function main() {
  if (!fs.existsSync(RAW_DIR)) fs.mkdirSync(RAW_DIR, { recursive: true })
  const files = fs.readdirSync(RAW_DIR).filter((f) => /\.(fit|gpx|csv)$/i.test(f))

  if (files.length === 0) {
    console.log(`未在 ${RAW_DIR} 找到 .fit / .gpx / .csv 文件。`)
    console.log('请把 Garmin Connect 导出的文件放入该目录后重试，或运行 `npm run sync:garmin` 直接通过 Personal API 同步。')
    return
  }

  let imported = []
  for (const f of files) {
    const full = path.join(RAW_DIR, f)
    try {
      let items = []
      if (/\.fit$/i.test(f)) items = [await parseFitBuffer(fs.readFileSync(full), f)]
      else if (/\.gpx$/i.test(f)) items = [parseGpx(fs.readFileSync(full, 'utf8'), f)]
      else if (/\.csv$/i.test(f)) items = parseGarminCsv(fs.readFileSync(full, 'utf8'), f)
      imported.push(...items.map(finalize).filter((a) => a.distanceKm > 0))
      console.log(`✓ ${f} → ${items.length} 条`)
    } catch (e) {
      console.error(`✗ ${f} 解析失败: ${e.message}`)
    }
  }

  // merge with existing data
  let existing = []
  if (fs.existsSync(OUT)) {
    try {
      existing = JSON.parse(fs.readFileSync(OUT, 'utf8'))
    } catch {
      existing = []
    }
  }
  const byKey = new Map()
  for (const a of existing) byKey.set(`${a.date}|${a.distanceKm}`, a)
  let added = 0
  for (const a of imported) {
    const key = `${a.date}|${a.distanceKm}`
    if (!byKey.has(key)) added++
    byKey.set(key, a)
  }
  const all = [...byKey.values()].sort((a, b) => b.date.localeCompare(a.date))
  writeJsonAtomic(OUT, all)
  console.log(`\n合并完成：新增 ${added} 条，共 ${all.length} 条 → ${OUT}`)
}

main()
