# Runfolio - Gavin running journal

Gavin 的个人跑步日志与交互式遥测画廊（线上站点：[run.atgavin.com](https://run.atgavin.com)）。作品以瑞士平面网格编排 8 块独立信息板块，融合极简无文字街道轨迹制图、`120Hz` 刚体物理彩蛋、Periwinkle Iris 自适应明暗色彩体系与自托管 **DINish + OPPO Sans 4.0** 中英数混排字体，由 **Garmin 中国区 Personal API** 每日自动同步并通过 **Cloudflare Workers (`cf`)** 构建发布。

![Runfolio Preview](public/og.png)

## 设计语言与交互工艺

### 瑞士编辑风 8 板块 Bento 舞台

首屏画廊（[`src/components/MotionBentoStage.tsx`](src/components/MotionBentoStage.tsx)）在桌面端（`≥ 1100px`）以 `1060×740` 开放画布呈现不对称错落构图，平板端（`640–1099px`）收束为双栏杂志网格，移动端（`< 640px`）按阅读叙事重排优先级：

- **`HeroPlate`**（[`src/components/plates/HeroPlate.tsx`](src/components/plates/HeroPlate.tsx)）—— 内置浅色高调与深色低调双棚拍肖像（`hero-runner.jpg` / `hero-runner-dark.jpg`）随主题平滑叠化，配合双层遮罩光学渐进模糊（Progressive Blur）、实时本地时钟（[`LiveClock.tsx`](src/components/plates/LiveClock.tsx)）与累计总跑量主标题。
- **`IdentityHighlightCard`**（[`src/components/IdentityHighlightCard.tsx`](src/components/IdentityHighlightCard.tsx)）—— 交互式个人名片卡，悬停、键盘聚焦或点按底部 4 枚图标时，实时高亮 `gavin@run.atgavin.com` 的对应切片，驱动纯 GPU 合成（`transform` + `clip-path`）的建筑感虚线括号精准滑动对齐，支持一键复制与外链访问。
- **`RunTicketPlate`**（[`src/components/plates/RunTicketPlate.tsx`](src/components/plates/RunTicketPlate.tsx)）—— 单次跑步遥测票券，左侧以极简灰阶街道底图（[`RealStreetMap.tsx`](src/components/RealStreetMap.tsx)，Esri Light / Dark Gray Canvas + Leaflet）叠加渐进模糊展示距离、用时、心率、配速与爬升，右侧排布最近 5 次跑步日历切换器、档案跳转入口及可点击开启详情抽屉的活动摘要栏，两侧经 Periwinkle 虚线撕裂线与矢量 SVG V 型票口咬合联动。
- **`MonthlyMileagePlate`**（[`src/components/plates/MonthlyMileagePlate.tsx`](src/components/plates/MonthlyMileagePlate.tsx)）—— 年度 12 个月跑量柱状图，柱体高度完全由 GPU `scaleY` 驱动，支持指针悬停、触控点选与完整键盘导航（`ArrowLeft` / `ArrowRight` / `Home` / `End`）。
- **`MarathonPbPlate`**（[`src/components/plates/MarathonPbPlate.tsx`](src/components/plates/MarathonPbPlate.tsx)）—— 全马 PB 纪念票根，上下边缘饰以 SVG 条码齿纹与嵌套等高线底纹，按正北朝上投影真实全马赛道 GPS 轨迹及起终点标记，同屏呈现完赛净成绩、平均配速、比赛日期、举办城市与平均心率。
- **`ClimbPlate`**（[`src/components/plates/ClimbPlate.tsx`](src/components/plates/ClimbPlate.tsx)）—— 汇总累计海拔爬升（`m`）与最长连续跑步天数，搭配动态棋盘格徽标（[`MotionMark.tsx`](src/components/MotionMark.tsx)）。
- **`PromoPlate`**（[`src/components/plates/PromoPlate.tsx`](src/components/plates/PromoPlate.tsx)）—— 品牌题记卡，底层由 Marching-Squares 算法（[`src/utils/topoContours.ts`](src/utils/topoContours.ts)）程序化生成主次两级等高线地形纹理。
- **`MotionPlate`**（[`src/components/plates/MotionPlate.tsx`](src/components/plates/MotionPlate.tsx)）—— `CLICK · MOTION` ↔ `IN MOTION` 物理交互触发器，在指针移入、触控按下或焦点进入时静默预取物理引擎分包。

### `CLICK · MOTION` 120Hz 刚体物理彩蛋与 CAD 蓝图图层

点击 `MotionPlate` 即可唤醒由 [`StagePhysicsEngine`](src/physics/stagePhysics.ts)（基于 `planck.js` / Box2D）驱动的 `120Hz` 固定步长刚体物理编排：

- **四阶段运动弧线**：依次经历 **Burst（向上向外迸发碰撞）→ Drop（撤除底板自由坠落）→ Empty（空场切换）→ Fly-in（`easeOutPower4` `700ms` 错峰归位）**；全程通过原生 DOM `transform` 与命令式 `ref` 驱动，保持每帧零 React 重渲染。
- **实时 CAD 蓝图遥测图层**（[`src/components/PhysicsDebugOverlay.tsx`](src/components/PhysicsDebugOverlay.tsx)）：在 `<canvas>` 上同步绘制 `28px` 工程方格纸、底板开关状态线、`1.0×` 原始槽位虚线框、旋转刚体线框、实时线速度（`px/s`）、速度矢量与碰撞冲量波纹（`N·s`）。
- **桌面舞台与移动端 Viewport Blueprint Chamber 双模式**：桌面端（`≥ 1100px`）在 `1060×740` 舞台腔体内作 `1.0×` 刚体碰撞；移动端与平板端（`< 1100px`）自动切换为 **Viewport Blueprint Chamber**，将视口内板块平滑脱模缩放至 `0.66×`（手机 `< 640px`）或 `0.74×`（平板 `640–1099px`）投入实时视口腔体碰撞，并在归位阶段动态补偿滚动位移（`scrollDy`）精准落回文档原位。系统开启 `prefers-reduced-motion` 时自动切换为柔和透明度状态反馈。
- **首屏 `0 KB` 物理体积**：`planck.js` 与 `PhysicsDebugOverlay` 均独立拆包并按需动态导入，首屏入口包物理引擎开销为 `0 KB`。

### 单场跑步遥测详情抽屉（`ActivityDetailDrawer`）

点击首屏 `RunTicketPlate` 当前活动摘要栏或底部 `CircuitLogSection` 任意跑步记录行，即可打开异步拆包的底部遥测详情面板（[`src/components/ActivityDetailDrawer.tsx`](src/components/ActivityDetailDrawer.tsx)，指针移入、触控按下或焦点进入时静默预取代码分包与单场遥测数据）：

- **可交互街道级 GPS 轨迹图**：按需复用 [`RealStreetMap`](src/components/RealStreetMap.tsx) 街道图层，支持自由缩放、拖拽浏览与起终点标记查看。
- **Garmin 原生分段配速（Native Laps）**：直接呈现 Garmin Connect 原始计圈与训练分段——日常慢跑展示自动公里分段，结构化间歇课表完整还原热身、间歇、休息、恢复与放松阶段标签、精确用时与距离、配速比例条（在有效跑步段中定位最快与最慢配速），同列展示平均心率（`bpm`）、步频（`spm`）与累计爬升（`+m`）。
- **Garmin 五区间心率分布**：基于储备心率法（HRR）展示 Z1 恢复、Z2 有氧、Z3 节奏、Z4 阈值与 Z5 无氧五个区间的累计时长与占比色带。
- **零依赖同步三轨遥测趋势图（`配速 · 心率 · 步频`）**：基于 Garmin 原始 `.fit` 采样序列（缺省时由原生分段平滑合成）按累积距离同步绘制配速（遵循跑者直觉倒置纵轴，越快越高并抑制慢速异常极值）、心率与步频单调三次样条曲线，支持「全部 / 配速 / 心率 / 步频」胶囊切换、跨轨道联动准星与顶部等宽数字实时读数栏。

### 自适应色彩体系与自托管字体排印

- **Periwinkle Iris 明暗双主题**：中性灰阶底色同步自 [hey-yohaku/runner-log](https://github.com/hey-yohaku/runner-log)（浅色暖灰 `#f5f5f4` / 深色曜石黑 `#090a0c`），搭配满足 WCAG AA 对比度的 **Periwinkle Iris** 主题色（浅色 `#525bce` / 深色 `#7c85f2`）。
- **零闪烁初始化与系统主题自动重同步**：`<head>` 内置同步脚本 [`public/theme-init.js`](public/theme-init.js)，在首次绘制前解析本地偏好或系统 `prefers-color-scheme` 并同步 `<meta name="theme-color">`，彻底消除首屏闪烁（Zero FOUC）；用户手动切换主题后，当再次切回与系统一致的模式，或系统日夜切换追平手动偏好时，应用会自动清理 `localStorage` 覆盖项并恢复跟随系统色彩方案（[`src/App.tsx`](src/App.tsx)）。
- **混排字体工程**：数字与遥测读数采用自托管开源 [`DINish v4.007`](public/fonts/dinish)（全局启用 `tabular-nums` 等宽数字特性），中文与界面正文采用自托管子集化 [`OPPO Sans 4.0`](public/fonts/oppo-sans)（`400` / `600` 双字重 `.woff2`）。

## 数据架构与渲染性能

### 构建期三层数据拆分

[`scripts/build-runtime-data.mjs`](scripts/build-runtime-data.mjs)（`npm run data:slim`，在 `dev` 与 `build` 前自动运行）将 [`data/activities.json`](data/activities.json) 拆分为三层静态运行时产物输出至 `public/data/`（已在 `.gitignore` 中忽略）：

1. `public/data/activities.slim.json` —— 轻量活动元数据索引（剥离全部 GPS 轨迹点，480+ 场跑步约 `145 KB`），在 `index.html` 中预加载以支撑首屏统计与列表瞬时就绪。
2. `public/data/thumbs.json` —— 历史列表缩略轨迹，经墨卡托经度修正的 **Douglas-Peucker** 保形抽稀算法压缩至每条 `≤ 48` 点（4 位小数精度），在浏览器空闲阶段（`requestIdleCallback`）后台预取。
3. `public/data/routes/<id>.json` —— 单场跑步按需遥测详情包（包含完整 GPS 轨迹 `route`、Garmin 原生分段遥测 `splits`、FIT 采样序列 `series` 与五区间心率时长 `hrZones`），仅对首屏票券最近 5 场活动、全马 PB 赛道及用户悬停、聚焦或点选的记录按需加载并内存缓存（[`src/data/loadRuns.ts`](src/data/loadRuns.ts)）。

### 480+ 场跑步历史档案（`CircuitLogSection`）

- **多维筛选、排序与点击检视详情**：[`src/components/CircuitLogSection.tsx`](src/components/CircuitLogSection.tsx) 支持按年份筛选，并支持按日期、距离、配速、用时、心率、步频、爬升多指标升/降序排列（缺失遥测项自动沉底）；每行支持鼠标点击、触控与键盘（`Enter` / `Space`）开启 `ActivityDetailDrawer` 遥测详情，并在悬停或聚焦时提前预取单场遥测包。
- **虚拟化绘制与 `WeakMap` 缓存**：列表行启用 CSS `content-visibility: auto`（`contain-intrinsic-size: auto 73px`），结合 `React.memo` 稳定对象引用复用，以及基于轨迹/记录引用标识的 `WeakMap` 双缓存（SVG 路径投影缓存与行文案格式化缓存），在切换排序与分页时保持 `O(1)` 复用开销。
- **渐进流式加载**：首屏渲染前 24 条记录，首次点击「加载更多」后由 `IntersectionObserver` 配合 `startTransition` 按 40 条/批随滚动平滑追加。

## 跑步数据同步

### Garmin Connect 中国区 / 国际区 Personal API 同步

[`scripts/sync-garmin-api.mjs`](scripts/sync-garmin-api.mjs) 直接对接 Garmin Connect Personal API，自动拉取全部跑步活动，下载原始 `.fit`（ZIP）并在内存中解压解析 GPS 轨迹、Garmin 原生计圈与结构化间歇分段（含 `/activity-service/activity/:id/splits` 接口回退，保留精确用时、距离、步频、爬升与训练阶段强度）及海拔爬升，同时读取账号心率区间配置（`/biometric-service/heartRateZones/v2`，支持储备心率法 `HR_RESERVE` 区间下界计算或 `GARMIN_MAX_HR` 手动覆盖），按活动 ID 增量合并并原子写入 [`data/activities.json`](data/activities.json)。

1. 在 Garmin Connect 网页端生成 Personal API Key（中国区：`connect.garmin.cn`；国际区：`connect.garmin.com`）。
2. 通过环境变量 `GARMIN_PERSONAL_API_KEY` 或默认密钥文件 `~/.config/garmin/connect-personal-api-key`（建议 `chmod 600`）配置凭证；设置 `GARMIN_REGION="cn"` 即连接中国区端点 `https://personal.connectapi.garmin.cn`（留空默认连接国际区 `https://personal.connectapi.garmin.com`）。

```bash
export GARMIN_PERSONAL_API_KEY="你的 Personal API Key"
export GARMIN_REGION="cn"

npm run sync:garmin                          # 增量同步新增跑步活动
npm run sync:garmin -- --since 2026-01-01    # 仅同步指定日期之后的跑步活动
npm run sync:garmin -- --backfill-splits     # 并发回填已有活动的 Garmin 原生分段
npm run sync:garmin -- --force               # 强制重新下载并覆盖全部历史活动
```

### 本地 `.fit / .gpx / .csv` 离线导入

将 Garmin Connect 导出的 `.fit`、`.gpx` 或活动汇总 `.csv` 文件放入 `data/raw/` 目录，执行以下命令即可去重合并至 [`data/activities.json`](data/activities.json)（本地开发若尚未准备真实数据，`npm run dev` 会自动回退至内置示例数据 [`src/data/mockRuns.ts`](src/data/mockRuns.ts)）：

```bash
npm run sync:data
```

## SEO 与社交分享卡片

- **结构化元数据与构建期 `<noscript>` 快照**：[`index.html`](index.html) 内置 `canonical`、Open Graph / Twitter 大图卡片、Schema.org `JSON-LD`（`WebSite` + `Person`）与 `robots` 大图预览指令；构建阶段由 [`vite.config.ts`](vite.config.ts) 中的 `seoSnapshotPlugin` 读取 `data/activities.json`，将真实累计场次、总跑量、累计爬升、全马 PB 与最近 5 次跑步记录静态注入 `<noscript>`，让静态抓取器与搜索引擎直接索引真实跑步遥测数据。
- **无头 Chrome 真实首屏卡片截图**（[`scripts/generate-og.mjs`](scripts/generate-og.mjs)）：`npm run og:generate` 会为构建产物（默认 `dist/`，可通过 `OG_DIST_DIR` 指定）启动临时本地静态服务，在固定北京时间（`TZ=Asia/Shanghai`）下由无头 Chrome / Chromium 居中渲染首屏 8 板块画廊并截取 `1200×630` 的 [`public/og.png`](public/og.png)；本地未安装浏览器时保留现有图片并正常退出 `0`，CI 环境则严格校验截图生成结果。
- **Sitemap 与 IndexNow 即时通知**：`npm run sitemap:update`（[`scripts/update-sitemap-lastmod.mjs`](scripts/update-sitemap-lastmod.mjs)）按北京时间自动更新 [`public/sitemap.xml`](public/sitemap.xml) 的 `<lastmod>`；生产部署完成后，工作流自动通过 IndexNow 通知 Bing、Yandex 与 Naver 重新抓取。

## 本地开发、测试与部署

环境要求：`Node.js >= 22.19.0`。

```bash
npm install
npm run dev            # 生成精简运行时数据并启动 Vite 开发服务器
npm run cf:dev         # 生成精简运行时数据并启动 Cloudflare Workers 本地预览 (cf dev)
npm test               # 运行 Garmin 解析、数据拆分、工具函数与组件 SSR 冒烟测试
```

### 构建与发布至 Cloudflare Workers

项目使用 `@cloudflare/vite-plugin` 与 Cloudflare CLI（`cf`，配置见 [`cloudflare.config.ts`](cloudflare.config.ts) 及静态缓存/安全响应头 [`public/_headers`](public/_headers)）：

```bash
npm run data:slim      # 手动从 data/activities.json 生成 public/data/* 运行时拆分产物
npm run build:vite     # 纯 Vite 静态构建（输出至 dist/，适合本地校验或生成 OG 图）
npm run build          # 完整类型检查与 Workers 构建 (npm run data:slim && tsc -b && cf build)
npm run og:generate    # 基于构建产物截取 1200×630 首屏预览图 public/og.png
npm run sitemap:update # 更新 public/sitemap.xml 的 <lastmod> 日期
npm run preview        # 部署 Cloudflare 预览版本 (cf previews deploy)
npm run deploy         # 构建并通过 cf deploy --prebuilt 发布至生产域名
npm run fonts:subset   # 从完整 OPPO Sans 4.0.ttf 重新抽取全站字符子集 (.woff2)
```

### GitHub Actions 每日自动同步与部署

工作流 [`.github/workflows/sync-and-deploy.yml`](.github/workflows/sync-and-deploy.yml) 在每次推送 `main`、手动触发（`workflow_dispatch`，支持勾选 `force` 重拉全量 FIT）以及**每日北京时间 `06:00`**（`0 22 * * *` UTC）自动运行：

1. 在仓库 **Settings → Secrets and variables → Actions** 中配置 Secrets：`GARMIN_PERSONAL_API_KEY`、`CLOUDFLARE_API_TOKEN`、`CLOUDFLARE_ACCOUNT_ID`（可选在 Variables 中配置 `GARMIN_MAX_HR`）。
2. 工作流先执行 `npm test` 并增量同步 Garmin 跑步数据；若 `data/activities.json` 有更新则自动提交回仓库（`[skip ci]`），随后执行 `npm run build`、刷新 `og.png` 与 `sitemap.xml`、通过 `npx cf deploy --prebuilt` 发布上线，并向 IndexNow 推送更新通知（定时任务在无新增跑步记录时自动跳过重构建与重复部署）。

## Fork / 个人化定制清单

将本仓库改造为你自己的个人跑步画廊，只需按序修改以下文件：

1. **跑步数据**：替换或清空 [`data/activities.json`](data/activities.json)，配置 Key 后运行 `npm run sync:garmin`，或将 `.fit / .gpx / .csv` 放入 `data/raw/` 运行 `npm run sync:data`。
2. **主视觉肖像**：替换 [`public/images/hero-runner.jpg`](public/images/hero-runner.jpg)（浅色模式高调人像）与 [`public/images/hero-runner-dark.jpg`](public/images/hero-runner-dark.jpg)（深色模式低调人像）。
3. **个人名片与署名**：修改 [`src/components/IdentityHighlightCard.tsx`](src/components/IdentityHighlightCard.tsx) 中的 `IDENTITY_NAME`、`IDENTITY_DOMAIN`、邮箱与 GitHub 链接（同步更新 [`scripts/ui-smoke.test.mjs`](scripts/ui-smoke.test.mjs) 中的对应断言），并更新 [`src/data/loadRuns.ts`](src/data/loadRuns.ts)、[`src/App.tsx`](src/App.tsx) 与 [`src/data/mockRuns.ts`](src/data/mockRuns.ts) 中的 `athlete` 名称及页脚文案。
4. **域名、SEO 与社交卡片**：修改 [`cloudflare.config.ts`](cloudflare.config.ts) 中的 `worker.name` 与 `domains`，同步替换 [`index.html`](index.html)、[`vite.config.ts`](vite.config.ts)（`<noscript>` 摘要标题与署名）、[`public/robots.txt`](public/robots.txt) 与 [`public/sitemap.xml`](public/sitemap.xml) 中的站点标题、描述、JSON-LD 身份与正式域名；构建后运行 `npm run og:generate` 刷新 [`public/og.png`](public/og.png)。
5. **字体子集与自动发布**：若新名字或跑步城市包含未收录生僻字，安装 `fonttools` 与 `brotli` 后运行 `OPPO_SANS_TTF="/path/to/OPPO Sans 4.0.ttf" npm run fonts:subset`（[`scripts/subset-oppo-font.py`](scripts/subset-oppo-font.py)）重新生成子集字体；最后更新（或移除）[`.github/workflows/sync-and-deploy.yml`](.github/workflows/sync-and-deploy.yml) 中的 IndexNow 密钥文件与域名，并在仓库 Secrets 中配置你的 Garmin 与 Cloudflare 凭证。

## 许可协议

[MIT License](LICENSE)
