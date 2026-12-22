# Runfolio - Gavin running journal

一款**非 Dashboard、非 SaaS** 的开源个人跑步日志与画廊主页（线上预览：[atgavin.cv](https://atgavin.cv)），采用非对称 8 板块构图、**Planck.js 120Hz 刚体物理彩蛋**、极简无文字街道 GPS 轨迹、**OPPO Sans 4.0 + DINish** 中英数混排字体，内置 **Garmin 中国区 Personal API Key** 自动同步与 **Cloudflare CLI (`cf`)** 一键部署。

## 核心特性

- **非对称画廊与交互细节**：
  - **交互式个人名片卡**：悬停/点击图标联动高亮 `gavin@atgavin.cv` 对应片段并滑动建筑感虚线括号，支持一键复制与外链跳转。
  - **120Hz Box2D 刚体物理彩蛋（`CLICK · MOTION`）**：踢飞与坠落阶段呈现实时刚体线框与碰撞冲量，飞回阶段隐藏线框纯净归位（零每帧 React 重渲染）。
  - **单次轨迹票券联动 + 年度月跑量柱状图**：左侧渐进式模糊街道地图与右侧最近 5 次跑步日历隔着 45° V 型票口虚线一体联动；上方 12 个月柱状图纯 GPU `scaleY` 驱动。
  - **全马 PB 真实 GPS 票根**：正北朝上渲染真实全马 PB 赛道 GPS 轨迹，点击卡片可直接导出 `1080×1920` PNG 纪念票根。
- **Garmin Connect 中国区 Personal API 自动同步**（[scripts/sync-garmin-api.mjs](scripts/sync-garmin-api.mjs)）：
  - 直接通过 `personal.connectapi.garmin.cn` 拉取全部跑步活动与原始 FIT（ZIP），解析 GPS 轨迹、逐公里分段、心率区间，增量原子写入 `public/data/activities.json`。
  - 同时保留本地 `.fit / .gpx / .csv` 离线导入工具（[scripts/import-garmin.mjs](scripts/import-garmin.mjs)）。
- **自托管字体与明暗双主题**：
  - 中性灰阶配色同步 [hey-yohaku/runner-log](https://github.com/hey-yohaku/runner-log)（浅色 `#f5f5f4` / 深色 `#090a0c`），搭配 Periwinkle 紫主题色（`#525bce` / `#7c85f2`）。
  - 数字采用自托管开源 `DINish v4.007`，中文采用自托管子集化 `OPPO Sans 4.0`。

## 本地开发与部署

```bash
npm install
npm run dev          # Vite 本地预览
npm run cf:dev       # Cloudflare Workers 本地预览 (cf dev)
npm test             # 运行 Garmin 解析与算法单元测试
```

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
