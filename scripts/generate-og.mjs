#!/usr/bin/env node
/**
 * 直接启动临时本地静态服务渲染构建后的 Runfolio 首屏 8 卡片画廊，
 * 使用无头 Chrome/Chromium 截取 1200×630 真实首屏作为 public/og.png。
 * 若找不到浏览器或尚未构建 dist/，则保留现有 public/og.png 并优雅退出 0。
 */
import fs from 'node:fs'
import http from 'node:http'
import path from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fileURLToPath } from 'node:url'

const execFileAsync = promisify(execFile)

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')
const DIST_DIR = path.resolve(ROOT, process.env.OG_DIST_DIR || 'dist')
const OUT_PNG = path.join(ROOT, 'public/og.png')

const CHROME_CANDIDATES = [
  process.env.CHROME_PATH,
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/Applications/Chromium.app/Contents/MacOS/Chromium',
  '/usr/bin/google-chrome',
  '/usr/bin/google-chrome-stable',
  '/usr/bin/chromium',
  '/usr/bin/chromium-browser',
].filter(Boolean)

const IS_CI = process.env.CI === 'true' || process.env.GITHUB_ACTIONS === 'true'
const chrome = CHROME_CANDIDATES.find((p) => fs.existsSync(p))
if (!chrome) {
  console.warn('[og] 未找到 Chrome/Chromium，跳过 OG 图生成（保留现有 public/og.png）')
  if (IS_CI) {
    console.error('[og] CI 环境缺少 Chrome/Chromium，拒绝静默保留旧 OG 图')
    process.exit(1)
  }
  process.exit(0)
}

if (!fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
  console.warn(`[og] 未找到 ${path.relative(ROOT, DIST_DIR)}/index.html，请先构建（保留现有 public/og.png）`)
  if (IS_CI) {
    console.error('[og] CI 环境缺少构建产物，无法生成 OG 图')
    process.exit(1)
  }
  process.exit(0)
}

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
}

// Frame the 1060×740 8-plate hero gallery cleanly inside 1200×630 with generous Swiss margins
const OG_STYLE_OVERRIDE = `<style id="runfolio-og-frame">
  html, body {
    width: 1200px !important;
    height: 630px !important;
    overflow: hidden !important;
    background: #f5f5f4 !important;
  }
  header, #run-archive, footer {
    display: none !important;
  }
  #motion-stage {
    width: 1200px !important;
    height: 630px !important;
    min-height: 630px !important;
    padding: 0 !important;
    margin: 0 !important;
    overflow: hidden !important;
    display: flex !important;
    align-items: center !important;
    justify-content: center !important;
  }
  #motion-stage > div {
    position: fixed !important;
    left: 50% !important;
    top: 50% !important;
    margin: 0 !important;
    flex-shrink: 0 !important;
    transform: translate(-50%, -50%) scale(var(--og-scale, 0.785)) !important;
    transform-origin: center center !important;
  }
  .motion-wave-odd, .motion-wave-even {
    animation: none !important;
  }
  #runfolio-og-brand {
    position: fixed;
    inset: 0;
    z-index: 9999;
    pointer-events: none;
    font-family: "DINish", -apple-system, sans-serif;
    text-transform: uppercase;
    color: #111318;
  }
  #runfolio-og-brand .og-side {
    position: absolute;
    top: 50%;
    display: inline-flex;
    align-items: center;
    gap: 10px;
    white-space: nowrap;
    writing-mode: vertical-rl;
  }
  #runfolio-og-brand .og-left {
    left: 58px;
    transform: translateY(-50%) rotate(180deg);
    font-size: 15px;
    font-weight: 700;
    letter-spacing: 0.26em;
  }
  #runfolio-og-brand .og-right {
    right: 58px;
    transform: translateY(-50%);
    font-size: 11px;
    font-weight: 500;
    letter-spacing: 0.22em;
    color: #686e78;
  }
  #runfolio-og-brand .og-dot {
    width: 9px;
    height: 9px;
    background: #525bce;
    flex: none;
  }
</style>`

const OG_BRAND_OVERLAY = `<div id="runfolio-og-brand" aria-hidden="true">
  <span class="og-side og-left"><i class="og-dot"></i>RUNFOLIO — GAVIN RUNNING JOURNAL</span>
  <span class="og-side og-right">RUN.ATGAVIN.COM · GARMIN · GPS · RUNNING</span>
</div>
<script>
  (function () {
    var MARGIN_X = 156;
    var MARGIN_Y = 22;
    function fit() {
      var el = document.querySelector('#motion-stage > div');
      if (!el) return false;
      var w = el.offsetWidth;
      var h = el.offsetHeight;
      if (!w || !h) return false;
      var scale = Math.min((1200 - MARGIN_X * 2) / w, (630 - MARGIN_Y * 2) / h);
      el.style.setProperty('--og-scale', scale.toFixed(4));
      return true;
    }
    var timer = window.setInterval(function () {
      if (fit()) window.clearInterval(timer);
    }, 50);
    window.addEventListener('load', fit);
    window.addEventListener('resize', fit);
  })();
</script>`

const server = http.createServer((req, res) => {
  const urlPath = (req.url || '/').split('?')[0]
  const rel = urlPath === '/' ? 'index.html' : urlPath.replace(/^\/+/, '')
  const target = path.resolve(DIST_DIR, rel)
  if ((target !== DIST_DIR && !target.startsWith(DIST_DIR + path.sep)) || !fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    res.writeHead(404)
    res.end('Not Found')
    return
  }
  const ext = path.extname(target).toLowerCase()
  res.writeHead(200, { 'Content-Type': MIME[ext] || 'application/octet-stream' })
  if (rel === 'index.html') {
    const html = fs
      .readFileSync(target, 'utf8')
      .replace('</head>', `${OG_STYLE_OVERRIDE}\n</head>`)
      .replace('</body>', `${OG_BRAND_OVERLAY}\n</body>`)
    res.end(html)
    return
  }
  fs.createReadStream(target).pipe(res)
})

await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
const addr = server.address()
const port = typeof addr === 'object' && addr ? addr.port : 0

const startedAt = Date.now()
try {
  fs.mkdirSync(path.dirname(OUT_PNG), { recursive: true })
  await execFileAsync(
    chrome,
    [
      '--headless=new',
      '--disable-gpu',
      '--disable-dev-shm-usage',
      '--no-sandbox',
      '--hide-scrollbars',
      '--force-device-scale-factor=1',
      '--window-size=1200,630',
      '--virtual-time-budget=4500',
      '--run-all-compositor-stages-before-draw',
      `--screenshot=${OUT_PNG}`,
      `http://127.0.0.1:${port}/`,
    ],
    { timeout: 30000, env: { ...process.env, TZ: 'Asia/Shanghai' } }
  )
  if (!fs.existsSync(OUT_PNG) || fs.statSync(OUT_PNG).mtimeMs < startedAt - 1000) {
    throw new Error('Chrome 未生成新的 og.png 截图')
  }
  const size = fs.statSync(OUT_PNG).size
  if (size < 10_000) throw new Error(`og.png 体积异常（${size} bytes）`)
  console.log(`[og] captured real hero stage -> public/og.png (${Math.round(size / 1024)} KB)`)
} finally {
  server.close()
}
