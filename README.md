# runfolio · 开源个人跑步画廊与物理动态档案

一款**非 Dashboard、非 SaaS** 的开源个人跑步作品集网页，采用非对称 8 板块画廊构图、**Planck.js 120Hz 真实刚体物理动效**、极简无文字街道 GPS 轨迹、**OPPO Sans 4.0 + DINish** 中英混排字体，内置 **Garmin 中国区 Personal API Key** 自动同步与 **Cloudflare CLI (`cf`)** 一键部署。

## 核心特性

- **Garmin Connect 中国区 Personal API 自动同步**（[scripts/sync-garmin-api.mjs](scripts/sync-garmin-api.mjs)）：
  - 直接通过 `personal.connectapi.garmin.cn` 拉取全部跑步活动与原始 FIT（ZIP），解析 GPS 轨迹、逐公里分段、心率区间（支持 Garmin 储备心率区间配置），增量原子写入 `public/data/activities.json`。
  - 同时保留本地 `.fit / .gpx / .csv` 离线导入工具（[scripts/import-garmin.mjs](scripts/import-garmin.mjs)）。
- **Cloudflare CLI (`cf`) 与 GitHub Actions 自动发布**：
  - 使用 [cloudflare.config.ts](cloudflare.config.ts) 与 `@cloudflare/vite-plugin`，配合 [.github/workflows/sync-and-deploy.yml](.github/workflows/sync-and-deploy.yml) 每日定时同步 Garmin 数据并静默部署到 Cloudflare Workers Static Assets。
- **自托管字体与明暗双主题**：
  - 数字与计时排印采用官方开源 `DINish v4.007`；中文采用子集化自托管 `OPPO Sans 4.0`（支持 `npm run fonts:subset` 重新裁剪子集）。
  - 顶栏默认透明、滚动自动切换毛玻璃；支持画廊冷白与暗夜深色双主题切换。

## 本地开发与同步

```bash
npm install
npm run dev          # Vite 本地预览
npm run cf:dev       # Cloudflare Workers 本地预览 (cf dev)
```

### 同步 Garmin 中国区跑步数据

在 Garmin Connect 网页端生成 Personal API Key，然后配置环境变量或密钥文件（`~/.config/garmin/connect-personal-api-key`）：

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

推送到 GitHub 后，在仓库 Secrets 配置 `GARMIN_PERSONAL_API_KEY`、`CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`，即可每日北京时间 `06:00` 自动同步并部署。
