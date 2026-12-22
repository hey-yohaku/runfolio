# Runfolio - Gavin running journal

一款**非 Dashboard、非 SaaS** 的开源个人跑步日志与画廊主页（线上预览：[run.atgavin.com](https://run.atgavin.com)），采用非对称 8 板块构图、交互式动效彩蛋、极简无文字街道 GPS 轨迹、**OPPO Sans 4.0 + DINish** 中英数混排字体，内置 **Garmin 中国区 Personal API Key** 自动同步与 **Cloudflare CLI (`cf`)** 一键部署。

## 核心特性

- **非对称画廊与交互细节**：
  - **交互式个人名片卡**：悬停/点击图标联动高亮 `gavin@run.atgavin.com` 对应片段并滑动建筑感虚线括号，支持一键复制与外链跳转。
  - **交互动效彩蛋（`CLICK · MOTION`）**：点击品牌板块可触发踢飞与归位动效，零每帧 React 重渲染。
  - **单次轨迹票券联动 + 年度月跑量柱状图**：左侧渐进式模糊街道地图与右侧最近 5 次跑步日历隔着 45° V 型票口虚线一体联动；上方 12 个月柱状图纯 GPU `scaleY` 驱动。
  - **全马 PB 真实 GPS 票根**：正北朝上渲染真实全马 PB 赛道 GPS 轨迹，呈现完赛成绩、配速与心率记录。
- **Garmin Connect 中国区 Personal API 自动同步**（[scripts/sync-garmin-api.mjs](scripts/sync-garmin-api.mjs)）：
  - 直接通过 `personal.connectapi.garmin.cn` 拉取全部跑步活动与原始 FIT（ZIP），解析 GPS 轨迹、逐公里分段、心率区间，增量原子写入 `data/activities.json`。
  - 同时保留本地 `.fit / .gpx / .csv` 离线导入工具（[scripts/import-garmin.mjs](scripts/import-garmin.mjs)）。
- **自托管字体与明暗双主题**：
  - 中性灰阶配色同步 [hey-yohaku/runner-log](https://github.com/hey-yohaku/runner-log)（浅色 `#f5f5f4` / 深色 `#090a0c`），搭配 Periwinkle 紫主题色（`#525bce` / `#7c85f2`）。
  - 数字采用自托管开源 `DINish v4.007`，中文采用自托管子集化 `OPPO Sans 4.0`。

## SEO 与社交分享卡

- `index.html` 内置 canonical、Open Graph / Twitter Card、JSON-LD（WebSite + Person）与 `robots` 大图预览指令；构建时由 Vite 插件把真实跑步数据注入 `<noscript>`，让不执行 JS 的抓取器也能索引跑量、爬升、全马 PB 与最近 5 次跑步。
- `npm run og:generate` 会启动临时静态服务渲染构建后的首屏 8 卡片画廊，用无头 Chrome 截取 `1200×630` 的 `public/og.png`（含侧边品牌字样，时区固定为北京时间）；找不到浏览器时保留现有图片并退出 0。
- `public/sitemap.xml` 的 `<lastmod>` 在每次部署前由 `npm run sitemap:update` 自动更新；部署完成后工作流会通过 IndexNow 通知 Bing / Yandex / Naver 重新抓取。

## 本地开发与部署

```bash
npm install
npm run dev          # Vite 本地预览
npm run cf:dev       # Cloudflare Workers 本地预览 (cf dev)
npm test             # 运行 Garmin 解析与算法单元测试
```

### 运行时数据拆分

`npm run data:slim` 会把 `data/activities.json` 拆成三份构建产物（已在 `.gitignore` 中忽略）：

- `public/data/activities.slim.json` —— 活动索引（不含轨迹，约 150 KB）
- `public/data/thumbs.json` —— 列表缩略轨迹（每条抽稀到 ≤10 点，浏览器空闲时预取）
- `public/data/routes/<id>.json` —— 单条活动的完整 GPS 轨迹（仅当前展示的活动按需加载）

### 同步 Garmin 中国区跑步数据

```bash
export GARMIN_PERSONAL_API_KEY="你的 Personal API Key"
export GARMIN_REGION="cn"
npm run sync:garmin
```

### 部署到 Cloudflare

```bash
npm run build        # tsc -b && cf build
npm run deploy       # 构建并通过 cf deploy --prebuilt 发布
npm run preview      # 部署预览分支 (cf previews deploy)
```

推送到 GitHub 后，在仓库 Secrets 配置 `GARMIN_PERSONAL_API_KEY`、`CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`，即可通过 [.github/workflows/sync-and-deploy.yml](.github/workflows/sync-and-deploy.yml) 每日北京时间 `06:00` 自动同步并部署。
