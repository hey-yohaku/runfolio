#!/usr/bin/env node
/**
 * 根据 public/data/activities.json 生成 1200×630 Runfolio 品牌 OG 分享图（public/og.png）。
 * 使用本机或 GitHub Actions（ubuntu-latest）内置 Chrome/Chromium 无头渲染；
 * 若无可用浏览器则保留现有 public/og.png 并优雅退出 0。
 */
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { execFileSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean)

const chrome = CHROME_CANDIDATES.find((p) => fs.existsSync(p))
if (!chrome) {
  console.warn('[og] 未找到 Chrome/Chromium，跳过 OG 图生成（保留现有 public/og.png）')
  process.exit(0)
}

const dataPath = path.join(ROOT, 'public/data/activities.json')
if (!fs.existsSync(dataPath)) {
  console.warn('[og] 未找到 activities.json，跳过 OG 图生成')
  process.exit(0)
}

const acts = JSON.parse(fs.readFileSync(dataPath, 'utf8')).filter((a) => a && Number(a.distanceKm) > 0)
const totalKm = acts
  .reduce((s, a) => s + Number(a.distanceKm || 0), 0)
  .toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const totalRuns = acts.length
const totalElev = Math.round(acts.reduce((s, a) => s + Number(a.elevationGainM || 0), 0)).toLocaleString('en-US')

// Compute Full Marathon PB (strictly North-Up GPS track)
const marathons = acts
  .filter((a) => Number(a.distanceKm) >= 41.8 && Number(a.durationSec) > 0)
  .sort((a, b) => a.durationSec - b.durationSec)
const pb = marathons[0] || null

function formatClockSpaced(sec) {
  const total = Math.max(0, Math.round(sec))
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  return `${String(h).padStart(2, '0')} : ${String(m).padStart(2, '0')} : ${String(s).padStart(2, '0')}`
}

function formatPace(sec) {
  if (!sec || sec <= 0) return "--'--\""
  const r = Math.round(sec)
  return `${Math.floor(r / 60)}'${String(r % 60).padStart(2, '0')}"`
}

function projectNorthUp(points, width, height, pad = 10) {
  if (!Array.isArray(points) || points.length < 2) return null
  const avgLat = (points.reduce((s, p) => s + p[0], 0) / points.length) * (Math.PI / 180)
  const cosLat = Math.cos(avgLat)
  const proj = points.map(([lat, lng]) => [lng * cosLat, -lat])
  let minX = Infinity, maxX = -Infinity, minY = Infinity, maxY = -Infinity
  for (const [x, y] of proj) {
    if (x < minX) minX = x
    if (x > maxX) maxX = x
    if (y < minY) minY = y
    if (y > maxY) maxY = y
  }
  const spanX = Math.max(maxX - minX, 0.0001)
  const spanY = Math.max(maxY - minY, 0.0001)
  const availW = width - pad * 2
  const availH = height - pad * 2
  const scale = Math.min(availW / spanX, availH / spanY)
  const ox = pad + (availW - spanX * scale) / 2
  const oy = pad + (availH - spanY * scale) / 2
  const mapped = proj.map(([x, y]) => [Number((ox + (x - minX) * scale).toFixed(2)), Number((oy + (y - minY) * scale).toFixed(2))])
  const d = mapped.map(([x, y], i) => `${i === 0 ? 'M' : 'L'} ${x} ${y}`).join(' ')
  return { d, start: mapped[0], end: mapped[mapped.length - 1] }
}

const pbRoute = pb ? projectNorthUp(pb.route, 240, 148, 12) : null
const pbTime = pb ? formatClockSpaced(pb.durationSec) : '-- : -- : --'
const pbPace = pb ? formatPace(pb.paceSecPerKm || pb.durationSec / 42.195) : "--'--\""
const pbDate = pb
  ? String(pb.date).slice(0, 10).split('-').reverse().join('.')
  : '--.--.----'
const pbCity = pb?.city && pb.city !== '未知' ? pb.city : ''

const readB64 = (rel) => fs.readFileSync(path.join(ROOT, rel)).toString('base64')
const dinBold = readB64('public/fonts/dinish/DINish-Bold.woff2')
const dinSemi = readB64('public/fonts/dinish/DINish-SemiBold.woff2')
const dinReg = readB64('public/fonts/dinish/DINish-Regular.woff2')
const oppo400 = readB64('public/fonts/oppo-sans/oppo-subset-400.woff2')
const oppo600 = readB64('public/fonts/oppo-sans/oppo-subset-600.woff2')

const html = `<!doctype html>
<html lang="zh-CN">
<head>
<meta charset="UTF-8" />
<style>
  @font-face { font-family: 'DINish'; font-weight: 400; src: url('data:font/woff2;base64,${dinReg}') format('woff2'); }
  @font-face { font-family: 'DINish'; font-weight: 600; src: url('data:font/woff2;base64,${dinSemi}') format('woff2'); }
  @font-face { font-family: 'DINish'; font-weight: 700; src: url('data:font/woff2;base64,${dinBold}') format('woff2'); }
  @font-face { font-family: 'OPPO Sans'; font-weight: 400; src: url('data:font/woff2;base64,${oppo400}') format('woff2'); }
  @font-face { font-family: 'OPPO Sans'; font-weight: 600; src: url('data:font/woff2;base64,${oppo600}') format('woff2'); }
  * { box-sizing: border-box; margin: 0; padding: 0; }
  body {
    width: 1200px; height: 630px; overflow: hidden;
    background: #f5f5f4; color: #111318;
    font-family: 'OPPO Sans', -apple-system, 'PingFang SC', sans-serif;
    padding: 52px 60px;
    display: flex; flex-direction: column; justify-content: space-between;
    position: relative;
  }
  .din { font-family: 'DINish', sans-serif; font-variant-numeric: tabular-nums; }
  .top { display: flex; align-items: center; justify-content: space-between; }
  .brand { display: flex; align-items: center; gap: 16px; }
  .brand-title { font-size: 28px; font-weight: 700; letter-spacing: -0.02em; color: #111318; }
  .brand-sub { font-size: 16px; font-weight: 600; color: #5c6169; letter-spacing: 0.04em; text-transform: uppercase; }
  .domain {
    font-size: 18px; font-weight: 600; color: #525bce;
    background: #ffffff; border: 1px solid #e4e4e7;
    padding: 10px 20px; border-radius: 6px;
  }
  .main { display: grid; grid-template-columns: 1.25fr 1fr; gap: 28px; align-items: stretch; }
  .card {
    background: #ffffff; border: 1px solid #e4e4e7; border-radius: 8px;
    padding: 36px 40px; display: flex; flex-direction: column; justify-content: space-between;
    box-shadow: 0 2px 6px rgba(16, 24, 40, 0.04);
  }
  .greeting { font-size: 22px; font-weight: 600; color: #5c6169; }
  .mileage {
    margin-top: 10px; font-size: 96px; font-weight: 700; line-height: 0.94;
    letter-spacing: -0.035em; color: #111318; display: flex; align-items: baseline; gap: 14px;
  }
  .mileage .unit { font-size: 36px; font-weight: 700; color: #111318; }
  .stats-row {
    margin-top: 28px; padding-top: 22px; border-top: 1px solid #e4e4e7;
    display: flex; align-items: center; gap: 40px;
  }
  .stat-label { font-size: 14px; color: #686e78; margin-bottom: 4px; }
  .stat-val { font-size: 28px; font-weight: 700; color: #111318; }
  .pb-ticket {
    background: #525bce; color: #ffffff; border-radius: 6px; overflow: hidden;
    display: flex; flex-direction: column; justify-content: space-between;
    position: relative;
  }
  .teeth {
    height: 14px; width: 100%;
    background-image: repeating-linear-gradient(90deg, rgba(255,255,255,0.9) 0 4px, transparent 4px 9px);
  }
  .pb-body {
    flex: 1; padding: 26px 32px; display: flex; flex-direction: column; justify-content: space-between;
    position: relative; z-index: 2;
  }
  .pb-head { display: flex; justify-content: space-between; font-size: 15px; font-weight: 600; letter-spacing: 0.04em; opacity: 0.92; }
  .pb-time { margin-top: 10px; font-size: 48px; font-weight: 700; letter-spacing: 0.02em; line-height: 1; }
  .pb-foot { display: flex; align-items: flex-end; justify-content: space-between; gap: 16px; }
  .pb-meta { text-align: right; font-size: 18px; line-height: 1.5; color: rgba(255,255,255,0.95); }
  .footer {
    display: flex; align-items: center; justify-content: space-between;
    font-size: 15px; font-weight: 600; color: #686e78; letter-spacing: 0.08em; text-transform: uppercase;
  }
</style>
</head>
<body>
  <div class="top">
    <div class="brand">
      <svg viewBox="-2 0 40 28" width="44" height="32" fill="none">
        <polygon points="5,2 13,2 10,9 2,9" fill="#525bce" />
        <polygon points="16,2 24,2 21,9 13,9" fill="#525bce" />
        <polygon points="27,2 35,2 32,9 24,9" fill="#525bce" />
        <polygon points="2,10.5 10,10.5 7,17.5 -1,17.5" fill="#525bce" />
        <polygon points="13,10.5 21,10.5 18,17.5 10,17.5" fill="#525bce" />
        <polygon points="24,10.5 32,10.5 29,17.5 21,17.5" fill="#525bce" />
        <polygon points="5,19 13,19 10,26 2,26" fill="#525bce" />
        <polygon points="16,19 24,19 21,26 13,26" fill="#525bce" />
        <polygon points="27,19 35,19 32,26 24,26" fill="#525bce" />
      </svg>
      <div>
        <div class="brand-title din">Runfolio</div>
        <div class="brand-sub din">Gavin running journal</div>
      </div>
    </div>
    <div class="domain din">run.atgavin.com</div>
  </div>

  <div class="main">
    <div class="card">
      <div>
        <div class="greeting din">Hi Gavin,</div>
        <div class="mileage din"><span>${totalKm}</span><span class="unit">KM</span></div>
      </div>
      <div class="stats-row">
        <div>
          <div class="stat-label">累计跑步</div>
          <div class="stat-val din">${totalRuns} 次</div>
        </div>
        <div>
          <div class="stat-label">累计爬升</div>
          <div class="stat-val din">${totalElev} m</div>
        </div>
      </div>
    </div>

    <div class="pb-ticket">
      <div class="teeth"></div>
      <div class="pb-body">
        <div>
          <div class="pb-head din">
            <span>MARATHON PB · 42.195 KM</span>
            <span>${pbDate}</span>
          </div>
          <div class="pb-time din">${pbTime}</div>
        </div>
        <div class="pb-foot">
          ${
            pbRoute
              ? `<svg viewBox="0 0 240 148" width="240" height="148" fill="none">
                  <path d="${pbRoute.d}" stroke="rgba(255,255,255,0.24)" stroke-width="10" stroke-linecap="round" stroke-linejoin="round" />
                  <path d="${pbRoute.d}" stroke="#ffffff" stroke-width="4" stroke-linecap="round" stroke-linejoin="round" />
                  <circle cx="${pbRoute.start[0]}" cy="${pbRoute.start[1]}" r="5" fill="#525bce" stroke="#ffffff" stroke-width="3" />
                  <rect x="${pbRoute.end[0] - 5}" y="${pbRoute.end[1] - 5}" width="10" height="10" rx="1.5" fill="#ffffff" />
                </svg>`
              : '<div style="height:148px"></div>'
          }
          <div class="pb-meta">
            <div class="din" style="font-weight:700">${pbPace} /km</div>
            ${pbCity ? `<div style="font-weight:600">${pbCity}</div>` : ''}
            ${pb?.avgHr ? `<div class="din">${pb.avgHr} bpm</div>` : ''}
          </div>
        </div>
      </div>
      <div class="teeth"></div>
    </div>
  </div>

  <div class="footer din">
    <span>BUILT BY GAVIN</span>
    <span>GARMIN PERSONAL API · KEEP RUNNING</span>
  </div>
</body>
</html>`

const tmpHtml = path.join(os.tmpdir(), `runfolio-og-${process.pid}.html`)
const outPng = path.join(ROOT, 'public/og.png')
try {
  fs.writeFileSync(tmpHtml, html, 'utf8')
  execFileSync(
    chrome,
    [
      '--headless=new',
      '--disable-gpu',
      '--no-sandbox',
      '--hide-scrollbars',
      '--window-size=1200,630',
      `--screenshot=${outPng}`,
      `file://${tmpHtml}`,
    ],
    { stdio: 'pipe' }
  )
  const size = fs.statSync(outPng).size
  console.log(`[og] generated public/og.png (${Math.round(size / 1024)} KB)`)
} finally {
  if (fs.existsSync(tmpHtml)) fs.unlinkSync(tmpHtml)
}
