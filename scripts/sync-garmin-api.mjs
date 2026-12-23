#!/usr/bin/env node
/**
 * Garmin Connect Personal API 同步脚本
 *
 * 用法：
 *   1. 在 Garmin Connect 网页端生成 Personal API Key：
 *      https://connect.garmin.com/app/settings/personalApiToken
 *   2. 配置 Key（三选一）：
 *      - 环境变量：export GARMIN_PERSONAL_API_KEY='...'
 *      - 密钥文件：~/.config/garmin/connect-personal-api-key（chmod 600）
 *      - 命令行参数：--api-key '...'（不推荐，会进入 shell 历史）
 *   3. 运行：npm run sync:garmin
 *
 * 可选参数：
 *   --since YYYY-MM-DD   只同步该日期之后的跑步活动
 *   --force              重新下载并覆盖已有活动
 *   --limit N            每页拉取数量（默认 50）
 *   --delay MS           每次下载之间的间隔（默认 350ms，避免触发限流）
 *   --help               查看帮助
 *
 * 行为：
 *   - 仅拉取跑步活动（activityType=running）
 *   - 下载每条活动的原始 FIT（ZIP）并解析 GPS 轨迹、分段配速、心率区间
 *   - 首次同步会自动移除示例 mock 数据；之后按活动 ID 增量更新
 */
import fs from 'node:fs'
import path from 'node:path'
import os from 'node:os'
import zlib from 'node:zlib'
import { fileURLToPath, pathToFileURL } from 'node:url'
import {
  buildNativeFitSplits,
  buildSplits,
  buildTelemetrySeries,
  extractCityFromLocation,
  finalize,
  formatLocalIso,
  inferType,
  normalizeSplitElevation,
  parseFitData,
  writeJsonAtomic,
} from './garmin-common.mjs'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const OUT = path.resolve(__dirname, '../data/activities.json')
const REGION = (process.env.GARMIN_REGION || '').toLowerCase()
const DEFAULT_BASE_URL = REGION === 'cn' ? 'https://personal.connectapi.garmin.cn' : 'https://personal.connectapi.garmin.com'
const BASE_URL = (process.env.GARMIN_PERSONAL_API_BASE_URL || DEFAULT_BASE_URL).replace(/\/$/, '')
const TOKEN_PATH = '/personalapitoken-service/personal-api/personal-api-key/token'
const DEFAULT_KEY_FILE = path.join(os.homedir(), '.config/garmin/connect-personal-api-key')

const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

/* ---------------- CLI ---------------- */
function parseArgs(argv) {
  const args = { force: false, backfillSplits: false, concurrency: 6, delay: 350, limit: 50 }
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--help' || a === '-h') args.help = true
    else if (a === '--force') args.force = true
    else if (a === '--backfill-splits') args.backfillSplits = true
    else if (a === '--concurrency') args.concurrency = Math.max(1, Number(argv[++i]) || 6)
    else if (a === '--api-key') args.apiKey = argv[++i]
    else if (a === '--api-key-file') args.apiKeyFile = argv[++i]
    else if (a === '--since') args.since = argv[++i]
    else if (a === '--limit') args.limit = Number(argv[++i]) || 50
    else if (a === '--delay') args.delay = Math.max(0, Number(argv[++i]) || 0)
    else {
      console.error(`未知参数：${a}（使用 --help 查看用法）`)
      process.exit(1)
    }
  }
  return args
}

function printHelp() {
  console.log(`Garmin Connect Personal API 同步工具

用法：
  npm run sync:garmin -- [选项]

密钥来源（按优先级）：
  --api-key <key>              直接传入（会暴露在 shell 历史中）
  --api-key-file <path>        从文件读取
  GARMIN_PERSONAL_API_KEY      环境变量
  ~/.config/garmin/connect-personal-api-key  默认密钥文件

选项：
  --since YYYY-MM-DD           只同步该日期之后的跑步活动
  --force                      重新下载并覆盖已有活动
  --limit N                    分页大小（默认 50）
  --delay MS                   请求间隔毫秒数（默认 350）
  --help                       显示帮助

环境变量：
  GARMIN_PERSONAL_API_KEY      个人 API Key
  GARMIN_REGION                账号区域：cn（中国大陆，默认端点 personal.connectapi.garmin.cn）或留空（国际版）
  GARMIN_PERSONAL_API_BASE_URL 自定义 API 地址（优先级最高）
  GARMIN_MAX_HR                手动覆盖个人最大心率（默认优先读取 Garmin 账号心率区间配置，再回退历史活动最高心率，兜底 185）`)
}

function resolveApiKey(args) {
  if (args.apiKey !== undefined) {
    if (!String(args.apiKey).trim()) throw new Error('--api-key 不能为空')
    return String(args.apiKey).trim()
  }
  if (args.apiKeyFile !== undefined) {
    return readKeyFile(args.apiKeyFile)
  }
  if (process.env.GARMIN_PERSONAL_API_KEY && process.env.GARMIN_PERSONAL_API_KEY.trim()) {
    return process.env.GARMIN_PERSONAL_API_KEY.trim()
  }
  if (fs.existsSync(DEFAULT_KEY_FILE)) return readKeyFile(DEFAULT_KEY_FILE)
  throw new Error(
    '未找到 Garmin Personal API Key。\n' +
      `请设置环境变量 GARMIN_PERSONAL_API_KEY，或将 Key 写入 ${DEFAULT_KEY_FILE}（chmod 600）。`,
  )
}

function readKeyFile(file) {
  const full = file.startsWith('~') ? file.replace('~', os.homedir()) : file
  if (!fs.existsSync(full)) throw new Error(`密钥文件不存在：${full}`)
  const key = fs.readFileSync(full, 'utf8').trim()
  if (!key) throw new Error(`密钥文件为空：${full}`)
  return key
}

/* ---------------- HTTP ---------------- */
const REQUEST_TIMEOUT_MS = 30_000

function fetchWithTimeout(url, options = {}) {
  return fetch(url, { ...options, signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS) })
}

async function obtainToken(apiKey) {
  let res = null
  let text = ''
  for (let attempt = 0; attempt < 5; attempt++) {
    try {
      res = await fetchWithTimeout(`${BASE_URL}${TOKEN_PATH}`, {
        method: 'POST',
        headers: { Accept: '*/*', Authorization: `ApiKey ${apiKey}` },
      })
      text = await res.text()
    } catch (e) {
      if (attempt === 4) throw new Error(`获取 access token 网络错误：${e.message}`)
      const waitMs = 3000 * 2 ** attempt
      console.warn(`  ! 获取 token 网络错误 (${e.message})，${Math.round(waitMs / 1000)}s 后重试…`)
      await sleep(waitMs)
      continue
    }
    if (res.ok) break
    if (res.status === 429 || res.status >= 500) {
      const waitMs = 3000 * 2 ** attempt
      console.warn(`  ! 获取 token 失败 (HTTP ${res.status})，${Math.round(waitMs / 1000)}s 后重试…`)
      await sleep(waitMs)
      continue
    }
    break
  }
  if (!res || !res.ok) {
    throw new Error(
      `获取 access token 失败 (HTTP ${res?.status ?? 0})：${text.slice(0, 200) || res?.statusText || ''}`,
    )
  }
  const trimmed = text.trim()
  if (!trimmed) throw new Error('获取 access token 失败：响应为空')
  if (trimmed.startsWith('{')) {
    try {
      const j = JSON.parse(trimmed)
      const token = j.access_token || j.token || j.accessToken
      if (token) return token
    } catch {
      /* fall through */
    }
  }
  return trimmed
}

async function apiRequest(token, apiPath, { accept = 'application/json', binary = false, params } = {}) {
  const url = new URL(BASE_URL + apiPath)
  if (params) {
    for (const [k, v] of Object.entries(params)) {
      if (v !== undefined && v !== null && v !== '') url.searchParams.set(k, String(v))
    }
  }
  let lastErr = null
  for (let attempt = 0; attempt < 5; attempt++) {
    let res
    try {
      res = await fetchWithTimeout(url, {
        headers: { Accept: accept, Authorization: `Bearer ${token}` },
      })
    } catch (e) {
      lastErr = new Error(`请求失败 ${apiPath} 网络错误：${e.message}`)
      if (attempt === 4) throw lastErr
      const waitMs = 1500 * 2 ** attempt
      console.warn(`  ! 请求网络错误 (${e.message})，${Math.round(waitMs / 1000)}s 后重试…`)
      await sleep(waitMs)
      continue
    }
    if (res.ok) {
      if (binary) return Buffer.from(await res.arrayBuffer())
      if (res.status === 204) return null
      const text = await res.text()
      if (!text) return null
      try {
        return JSON.parse(text)
      } catch {
        throw new Error(`接口返回了非 JSON 内容 (${apiPath})：${text.slice(0, 160)}`)
      }
    }
    const body = await res.text().catch(() => '')
    if (res.status === 429 || res.status >= 500) {
      const retryAfter = Number(res.headers.get('retry-after'))
      const waitMs = Number.isFinite(retryAfter) && retryAfter > 0 ? retryAfter * 1000 : 1500 * 2 ** attempt
      lastErr = new Error(`HTTP ${res.status} ${body.slice(0, 160)}`)
      console.warn(`  ! 请求受限/服务异常 (HTTP ${res.status})，${Math.round(waitMs / 1000)}s 后重试…`)
      await sleep(waitMs)
      continue
    }
    if (res.status === 401) {
      throw new Error('Personal API Key 无效或已过期，请重新生成 (HTTP 401)')
    }
    if (res.status === 404) return null
    throw new Error(`请求失败 ${apiPath} (HTTP ${res.status})：${body.slice(0, 200)}`)
  }
  throw lastErr || new Error(`请求失败 ${apiPath}`)
}

/* ---------------- ZIP ---------------- */
/** 从 Garmin 返回的 ZIP Buffer 中提取 FIT 文件内容 */
export function extractFitFromZip(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) return null
  const entries = []

  // 优先解析中央目录（EOCD）
  let eocd = -1
  for (let i = buf.length - 22; i >= Math.max(0, buf.length - 65557); i--) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocd = i
      break
    }
  }
  if (eocd >= 0) {
    const count = buf.readUInt16LE(eocd + 10)
    const cdOffset = buf.readUInt32LE(eocd + 16)
    let off = cdOffset
    for (let i = 0; i < count && off + 46 <= buf.length; i++) {
      if (buf.readUInt32LE(off) !== 0x02014b50) break
      const method = buf.readUInt16LE(off + 10)
      const compSize = buf.readUInt32LE(off + 20)
      const nameLen = buf.readUInt16LE(off + 28)
      const extraLen = buf.readUInt16LE(off + 30)
      const commentLen = buf.readUInt16LE(off + 32)
      const localOffset = buf.readUInt32LE(off + 42)
      const name = buf.toString('utf8', off + 46, off + 46 + nameLen)
      entries.push({ name, method, compSize, localOffset })
      off += 46 + nameLen + extraLen + commentLen
    }
  }

  // 兜底：扫描本地文件头
  if (entries.length === 0) {
    let off = 0
    while (off + 30 <= buf.length) {
      if (buf.readUInt32LE(off) === 0x04034b50) {
        const method = buf.readUInt16LE(off + 8)
        const compSize = buf.readUInt32LE(off + 18)
        const nameLen = buf.readUInt16LE(off + 26)
        const extraLen = buf.readUInt16LE(off + 28)
        const name = buf.toString('utf8', off + 30, off + 30 + nameLen)
        entries.push({ name, method, compSize, localOffset: off })
        off += 30 + nameLen + extraLen + Math.max(compSize, 0)
      } else {
        off++
      }
    }
  }

  const entry =
    entries.find((e) => /\.fit$/i.test(e.name) && !e.name.endsWith('/')) ||
    entries.find((e) => !e.name.endsWith('/'))
  if (!entry) return null

  const lo = entry.localOffset
  if (lo + 30 > buf.length || buf.readUInt32LE(lo) !== 0x04034b50) return null
  const fnLen = buf.readUInt16LE(lo + 26)
  const exLen = buf.readUInt16LE(lo + 28)
  const dataStart = lo + 30 + fnLen + exLen
  const comp = buf.subarray(dataStart, dataStart + entry.compSize)
  if (entry.method === 0) return Buffer.from(comp)
  if (entry.method === 8) {
    try {
      return zlib.inflateRawSync(comp)
    } catch {
      return null
    }
  }
  return null
}

/* ---------------- metrics ---------------- */
/** Garmin GRC 推荐的储备心率区间百分比：Z1 59% / Z2 74% / Z3 84% / Z4 88% / Z5 95% */
export const GARMIN_HRR_ZONE_PERCENTAGES = [0.59, 0.74, 0.84, 0.88, 0.95]

/** 从 Garmin HeartRateZonesDTO 中提取 Z1-Z5 分界（zone2Floor..zone5Floor） */
export function extractZoneThresholds(config) {
  if (!config) return null
  const floors = ['zone2Floor', 'zone3Floor', 'zone4Floor', 'zone5Floor'].map((k) => Number(config[k]))
  if (!floors.every((n) => Number.isFinite(n) && n > 0)) return null
  for (let i = 1; i < floors.length; i++) {
    if (floors[i] <= floors[i - 1]) return null
  }
  return floors
}

/**
 * 按 Garmin GRC 推荐的储备心率百分比计算 Z1-Z5 下界（含 Z1 下界）
 * 仅在 trainingMethod=HR_RESERVE 且 max/resting HR 有效时返回 5 个边界值
 */
export function computeHrReserveFloors(config) {
  if (!config) return null
  if (String(config.trainingMethod || '').toUpperCase() !== 'HR_RESERVE') return null
  const maxHr = Number(config.maxHeartRateUsed)
  const restHr = Number(config.restingHeartRateUsed)
  if (!(maxHr > restHr && restHr > 0)) return null
  const hrr = maxHr - restHr
  const floors = GARMIN_HRR_ZONE_PERCENTAGES.map((p) => Math.round(restHr + hrr * p))
  for (let i = 1; i < floors.length; i++) {
    if (floors[i] <= floors[i - 1]) return null
  }
  return floors
}

/** 获取 Garmin 账号配置的心率区间，优先 RUNNING，其次 DEFAULT */
export async function fetchGarminHrZoneConfig(token, request = apiRequest) {
  const data = await request(token, '/biometric-service/heartRateZones/v2')
  if (!Array.isArray(data)) return null
  const sport = (z) => String(z?.sport || '').toUpperCase()
  return data.find((z) => sport(z) === 'RUNNING') || data.find((z) => sport(z) === 'DEFAULT') || data[0] || null
}

export function computeHrZones(records, durationSec, maxHr, customThresholds = null, zone1Floor = 0) {
  const mhr = maxHr > 0 ? maxHr : 185
  const thresholds =
    Array.isArray(customThresholds) && customThresholds.length === 4 && customThresholds.every(Number.isFinite)
      ? customThresholds
      : [0.6, 0.7, 0.8, 0.9].map((p) => mhr * p)
  const minHr = Number(zone1Floor) > 0 ? Number(zone1Floor) : 0
  const totals = [0, 0, 0, 0, 0]
  let anyHr = false
  for (let i = 0; i < records.length; i++) {
    const r = records[i]
    const hr = Number(r.heart_rate) || 0
    if (hr <= 0) continue
    anyHr = true
    // 低于 Z1 下界的采样点不计入任何区间
    if (minHr > 0 && hr < minHr) continue
    let dt = 1
    if (r.timestamp && records[i + 1]?.timestamp) {
      const diff = (new Date(records[i + 1].timestamp) - new Date(r.timestamp)) / 1000
      if (diff > 0 && diff < 60) dt = diff
    }
    let z = 4
    for (let j = 0; j < thresholds.length; j++) {
      if (hr < thresholds[j]) {
        z = j
        break
      }
    }
    totals[z] += dt
  }
  if (!anyHr) return [0, 0, 0, 0, 0]
  return totals.map((t) => Math.round(t))
}

/** 将 Garmin `/activity-service/activity/:id/splits` (`lapDTOs`) 1:1 转换为原生 splits */
export function parseGarminApiSplits(splitsPayload) {
  const dtoList = Array.isArray(splitsPayload)
    ? splitsPayload
    : Array.isArray(splitsPayload?.lapDTOs)
      ? splitsPayload.lapDTOs
      : []
  if (dtoList.length === 0) return { splits: [], laps: [] }
  const mappedLaps = dtoList.map((d) => ({
    total_distance: Number(d.distance ?? d.totalDistance) || 0,
    total_timer_time: Number(d.movingDuration ?? d.duration ?? d.elapsedDuration) || 0,
    total_elapsed_time: Number(d.elapsedDuration ?? d.duration) || 0,
    avg_heart_rate: Number(d.averageHR ?? d.avgHr) || 0,
    avg_running_cadence: Number(d.averageRunCadence ?? d.avgRunCadence) || 0,
    total_ascent: Number(d.elevationGain ?? d.totalAscent) || 0,
    intensity: typeof d.intensityType === 'string' ? d.intensityType.toLowerCase() : undefined,
    wkt_step_index: d.wktStepIndex ?? d.workoutStepIndex,
  }))
  return buildNativeFitSplits({ laps: mappedLaps, records: [] })
}

async function fetchNativeGarminSplitsFallback(activityId, token, request = apiRequest) {
  try {
    const splitsPayload = await request(token, `/activity-service/activity/${activityId}/splits`)
    if (splitsPayload) return parseGarminApiSplits(splitsPayload)
  } catch (e) {
    console.warn(`  ! 活动 ${activityId} 的 /splits 回退接口获取失败：${e.message}`)
  }
  return { splits: [], laps: [] }
}

/* ---------------- build activity ---------------- */
async function buildActivityFromGarmin(item, token, personalMaxHr = 185, zoneThresholds = null, zone1Floor = 0) {
  const activityId = item.activityId
  let fitData = null
  try {
    const zipBuf = await apiRequest(token, `/download-service/files/activity/${activityId}`, {
      accept: 'application/zip, application/x-zip-compressed, application/octet-stream',
      binary: true,
    })
    if (zipBuf && zipBuf.length) {
      const fitBuf = extractFitFromZip(zipBuf)
      if (fitBuf) fitData = await parseFitData(fitBuf)
    }
  } catch (e) {
    console.warn(`  ! 活动 ${activityId} 的 FIT 文件获取失败，尝试 /splits 回退：${e.message}`)
  }

  const s = fitData?.session || {}
  const records = fitData?.records || []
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

  const distanceKm = Number(item.distance ? item.distance / 1000 : (s.total_distance || 0) / 1000)
  const durationSec = Math.round(
    Number(item.duration || item.elapsedDuration || s.total_elapsed_time || s.total_timer_time || 0),
  )
  const name = item.activityName || (s.sport ? `${s.sport}` : '跑步')
  const avgHr = item.averageHR || s.avg_heart_rate || 0
  const maxHr = item.maxHR || s.max_heart_rate || 0
  const cadence =
    item.averageRunningCadenceInStepsPerMinute || (s.avg_running_cadence ? s.avg_running_cadence * 2 : 0)
  const elev = item.elevationGain ?? item.totalAscent ?? s.total_ascent ?? 0
  const calories = item.calories || s.total_calories || 0
  const date = formatLocalIso(item.startTimeLocal || item.startTimeGMT || s.start_time)
  const hrZones = computeHrZones(records, durationSec, personalMaxHr, zoneThresholds, zone1Floor)

  let native = fitData ? buildNativeFitSplits(fitData) : { splits: [], laps: [] }
  if (native.splits.length === 0) {
    native = await fetchNativeGarminSplitsFallback(activityId, token)
  }
  const splits =
    native.splits.length > 0 ? native.splits : buildSplits(route, timestamps, hrs, elevs, distanceKm)
  const series = fitData
    ? fitData.series?.d?.length >= 2
      ? fitData.series
      : buildTelemetrySeries(fitData)
    : null

  const raw = {
    id: `garmin-${activityId}`,
    date,
    name,
    type: inferType(name, distanceKm),
    city: extractCityFromLocation(item.locationName) || '未知',
    location: item.locationName || '',
    distanceKm,
    durationSec,
    paceSecPerKm: distanceKm > 0 && durationSec ? Math.round(durationSec / distanceKm) : 0,
    avgHr,
    maxHr,
    avgCadence: cadence,
    elevationGainM: elev,
    calories,
    route,
    splits,
    hrZones,
    ...(series && series.d.length >= 2 ? { series } : {}),
  }
  return finalize(raw)
}

async function backfillExistingSplits(token, concurrency = 6) {
  if (!fs.existsSync(OUT)) {
    throw new Error(`未找到 ${OUT}`)
  }
  const existing = JSON.parse(fs.readFileSync(OUT, 'utf8'))
  const targets = existing.filter((a) => a && /^garmin-\d+$/.test(String(a.id)))
  console.log(`正在并发回填 ${targets.length} 条 Garmin 活动的原生分段 (concurrency=${concurrency})…`)

  let cursor = 0
  let updated = 0
  let withStructured = 0
  let failed = 0

  async function worker() {
    while (true) {
      const idx = cursor++
      if (idx >= targets.length) break
      const act = targets[idx]
      const activityId = String(act.id).replace(/^garmin-/, '')
      try {
        let native = { splits: [], laps: [] }
        let series = null
        try {
          const zipBuf = await apiRequest(token, `/download-service/files/activity/${activityId}`, {
            accept: 'application/zip, application/x-zip-compressed, application/octet-stream',
            binary: true,
          })
          if (zipBuf && zipBuf.length) {
            const fitBuf = extractFitFromZip(zipBuf)
            if (fitBuf) {
              const fitData = await parseFitData(fitBuf)
              native = buildNativeFitSplits(fitData)
              series =
                fitData.series?.d?.length >= 2 ? fitData.series : buildTelemetrySeries(fitData)
            }
          }
        } catch {
          /* fallback to /splits */
        }
        if (series && series.d.length >= 2) {
          act.series = series
        }
        if (native.splits.length === 0) {
          native = await fetchNativeGarminSplitsFallback(activityId, token)
        }
        if (native.splits.length > 0) {
          const elevM = Math.round(Number(act.elevationGainM) || 0)
          act.splits = normalizeSplitElevation(native.splits, elevM)
          delete act.laps
          if (act.splits.some((s) => s.intensity)) withStructured++
          updated++
        } else {
          if (Array.isArray(act.laps) && act.laps.length > 0) {
            act.splits = act.laps
            delete act.laps
          }
          failed++
        }
      } catch (e) {
        failed++
        console.warn(`  ! [${idx + 1}/${targets.length}] ${act.id} 回填失败：${e.message}`)
      }
      if ((idx + 1) % 50 === 0 || idx + 1 === targets.length) {
        console.log(
          `  进度：${idx + 1}/${targets.length}（已更新 ${updated}，含结构化训练分段 ${withStructured}，失败 ${failed}）`,
        )
      }
    }
  }

  await Promise.all(Array.from({ length: Math.min(concurrency, targets.length || 1) }, () => worker()))
  writeJsonAtomic(OUT, existing)
  console.log(
    `\n✓ 原生分段回填完成：已更新 ${updated}/${targets.length} 条（其中 ${withStructured} 条含结构化训练分段）→ ${OUT}`,
  )
}

/** 示例 mock 数据判定：保留 Garmin 同步与本地导入的 GPX / CSV / FIT 活动 */
export function isMockActivity(a) {
  return (
    !a ||
    a.source === 'mock' ||
    /^(act|mock)-/.test(String(a.id)) ||
    /^\d{4}-\d{3}$/.test(String(a.id))
  )
}

/* ---------------- main ---------------- */
async function main() {
  const args = parseArgs(process.argv.slice(2))
  if (args.help) {
    printHelp()
    return
  }
  const apiKey = resolveApiKey(args)

  console.log('正在获取 Garmin access token…')
  const token = await obtainToken(apiKey)
  console.log('✓ access token 获取成功')

  if (args.backfillSplits) {
    await backfillExistingSplits(token, args.concurrency)
    return
  }

  console.log('正在拉取跑步活动列表…')
  const items = []
  let start = 0
  const limit = args.limit
  while (true) {
    const page = await apiRequest(token, '/activitylist-service/activities/search/activities', {
      params: { start, limit, activityType: 'running', startDate: args.since },
    })
    if (!Array.isArray(page) || page.length === 0) break
    for (const it of page) {
      const typeKey = it.activityType?.typeKey || (typeof it.activityType === 'string' ? it.activityType : '')
      if (typeKey && !/run/i.test(typeKey)) continue
      items.push(it)
    }
    console.log(`  已发现 ${items.length} 条跑步活动`)
    if (page.length < limit) break
    start += limit
    await sleep(300)
    if (start > 5000) break
  }

  let existing = []
  if (fs.existsSync(OUT)) {
    try {
      existing = JSON.parse(fs.readFileSync(OUT, 'utf8'))
    } catch {
      existing = []
    }
  }
  const hadMock = existing.some(isMockActivity)
  const byId = new Map(existing.filter((a) => a && !isMockActivity(a)).map((a) => [a.id, a]))

  let skipped = 0
  const toSync = []
  for (const it of items) {
    const id = `garmin-${it.activityId}`
    if (!args.force && byId.has(id)) skipped++
    else toSync.push(it)
  }

  if (toSync.length === 0 && !hadMock) {
    console.log(`\n无新增活动：已有 ${skipped} 条，跳过心率区间查询与文件写入`)
    return
  }

  // 读取 Garmin 账号里配置的心率区间（最大心率、区间边界、计算方法）
  let garminHrConfig = null
  try {
    garminHrConfig = await fetchGarminHrZoneConfig(token)
    if (garminHrConfig) {
      const floors = ['zone1Floor', 'zone2Floor', 'zone3Floor', 'zone4Floor', 'zone5Floor']
        .map((k) => garminHrConfig[k])
        .filter((v) => v !== undefined && v !== null)
      console.log(
        `✓ Garmin 心率区间配置：sport=${garminHrConfig.sport || '?'} · method=${garminHrConfig.trainingMethod || '?'} · maxHR=${garminHrConfig.maxHeartRateUsed ?? '?'} · restingHR=${garminHrConfig.restingHeartRateUsed ?? '?'} · lthr=${garminHrConfig.lactateThresholdHeartRateUsed ?? '?'} · floors=${floors.join('/') || '?'}`,
      )
    } else {
      console.warn('  ! Garmin 心率区间接口未返回可用配置，将使用历史最高心率/固定百分比')
    }
  } catch (e) {
    console.warn(`  ! 获取 Garmin 心率区间配置失败，将使用历史最高心率/固定百分比：${e.message}`)
  }

  // 个人最大心率：优先 GARMIN_MAX_HR，其次 Garmin 配置的 maxHeartRateUsed，再次历史活动最高心率，兜底 185
  const envMaxHr = Number(process.env.GARMIN_MAX_HR) || 0
  const garminMaxHr = Number(garminHrConfig?.maxHeartRateUsed) || 0
  const personalMaxHr =
    envMaxHr || garminMaxHr || Math.max(0, ...items.map((it) => Number(it.maxHR) || 0)) || 185

  // HR_RESERVE 按 Garmin GRC 推荐百分比（59/74/84/88/95% HRR）计算边界；其他方法使用 API floors
  const hrrFloors = envMaxHr ? null : computeHrReserveFloors(garminHrConfig)
  let garminThresholds = null
  let zone1Floor = 0
  if (!envMaxHr) {
    if (hrrFloors) {
      zone1Floor = hrrFloors[0]
      garminThresholds = hrrFloors.slice(1)
    } else if (garminHrConfig) {
      garminThresholds = extractZoneThresholds(garminHrConfig)
      zone1Floor = Number(garminHrConfig.zone1Floor) || 0
    }
  }
  const boundaryNote = hrrFloors
    ? ` · 区间边界：${hrrFloors.join('/')} bpm（HR_RESERVE 59/74/84/88/95%，低于 Z1 不计入）`
    : garminThresholds
      ? ` · 区间边界：${garminThresholds.join('/')} bpm${zone1Floor ? `（Z1 下界 ${zone1Floor}，低于 Z1 不计入）` : ''}`
      : ' · 区间边界：最大心率 × 60/70/80/90%'
  console.log(
    `个人最大心率（用于心率区间）：${personalMaxHr} bpm（来源：${envMaxHr ? 'GARMIN_MAX_HR' : garminMaxHr ? 'Garmin 账号配置' : '历史活动最高值'}）` +
      boundaryNote,
  )

  console.log(`\n共 ${items.length} 条活动：已有 ${skipped} 条，待同步 ${toSync.length} 条`)
  let ok = 0
  let fail = 0
  for (let i = 0; i < toSync.length; i++) {
    const it = toSync[i]
    const label = `[${i + 1}/${toSync.length}] ${it.startTimeLocal || it.startTimeGMT || ''} ${it.activityName || it.activityId}`
    try {
      const act = await buildActivityFromGarmin(it, token, personalMaxHr, garminThresholds, zone1Floor)
      byId.set(act.id, act)
      ok++
      console.log(`✓ ${label} → ${act.distanceKm.toFixed(2)} km${act.city !== '未知' ? ` · ${act.city}` : ''}`)
    } catch (e) {
      fail++
      console.error(`✗ ${label} 失败：${e.message}`)
    }
    if (i < toSync.length - 1 && args.delay > 0) await sleep(args.delay)
  }

  const all = [...byId.values()].sort((a, b) => b.date.localeCompare(a.date))
  writeJsonAtomic(OUT, all)
  if (hadMock) console.log('已移除示例 mock 数据')
  console.log(`\n同步完成：成功 ${ok} 条，失败 ${fail} 条，跳过已有 ${skipped} 条；当前共 ${all.length} 条 → ${OUT}`)
  if (fail > 0) process.exitCode = 1
}

const isMain =
  process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href
if (isMain) {
  main().catch((e) => {
    console.error(`\n✗ ${e.message}`)
    process.exit(1)
  })
}
