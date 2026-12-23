import test from 'node:test';
import assert from 'node:assert/strict';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';

process.env.VITE_NO_CLOUDFLARE = '1';

let server;

test.before(async () => {
  const { createServer } = await import('vite');
  server = await createServer({
    server: { middlewareMode: true },
    appType: 'custom',
    optimizeDeps: { noDiscovery: true },
    logLevel: 'error',
  });
});

test.after(async () => {
  if (server) await server.close();
});

test('IdentityHighlightCard 渲染可访问的外链与复制按钮', async () => {
  const { IdentityHighlightCard } = await server.ssrLoadModule(
    '/src/components/IdentityHighlightCard.tsx'
  );
  const html = renderToStaticMarkup(React.createElement(IdentityHighlightCard));
  assert.match(html, /<a[^>]+href="https:\/\/run\.atgavin\.com"[^>]+target="_blank"[^>]+rel="noopener noreferrer"/);
  assert.match(html, /<a[^>]+href="https:\/\/github\.com\/hey-yohaku\/runfolio"/);
  assert.match(html, /<button[^>]+type="button"[^>]+aria-label="Gavin · 点击复制名字"/);
  assert.match(html, /role="status"/);
  assert.match(html, /aria-live="polite"/);
});

test('CircuitLogSection 渲染记录、示例数据标识与排序按钮', async () => {
  const { CircuitLogSection } = await server.ssrLoadModule(
    '/src/components/CircuitLogSection.tsx'
  );
  const runs = [
    {
      id: 'g1',
      date: '2026-12-22',
      startedAt: '2026-12-22T09:00:00',
      title: '晨跑间歇',
      distanceKm: 10,
      durationSec: 3000,
      paceSecPerKm: 300,
      avgHr: 150,
      elevationGainM: 50,
      cadence: 180,
      location: '忻州',
      gpsPoints: [
        [38.4, 112.7],
        [38.41, 112.71],
      ],
      source: 'garmin',
    },
  ];
  const html = renderToStaticMarkup(
    React.createElement(CircuitLogSection, {
      years: ['2026'],
      selectedYear: '2026',
      onYearChange: () => {},
      onSelectRun: () => {},
      runs,
      isLoading: false,
      isDemo: true,
    })
  );
  assert.match(html, /晨跑间歇/);
  assert.match(html, /aria-label="查看 晨跑间歇 详情"/);
  assert.match(html, /示例数据/);
  assert.match(html, /1<\/span> 条记录/);
  assert.match(html, /aria-label="按年份筛选活动"/);
  assert.doesNotMatch(html, /aria-label="排序方式：/);
  assert.match(html, /aria-label="按距离排序，点击排序"/);
});

test('CircuitLogSection 加载失败渲染可重试告警而非空状态', async () => {
  const { CircuitLogSection } = await server.ssrLoadModule(
    '/src/components/CircuitLogSection.tsx'
  );
  const html = renderToStaticMarkup(
    React.createElement(CircuitLogSection, {
      years: [],
      selectedYear: 'ALL',
      onYearChange: () => {},
      runs: [],
      isLoading: false,
      hasError: true,
      onRetry: () => {},
    })
  );
  assert.match(html, /role="alert"/);
  assert.match(html, /跑步数据加载失败/);
  assert.match(html, /重新加载/);
  assert.doesNotMatch(html, /当前年份暂无跑步记录/);
});

test('HeroPlate 渲染亮色与压缩暗色双主视觉及版本号', async () => {
  const { HeroPlate } = await server.ssrLoadModule('/src/components/plates/HeroPlate.tsx');
  const { computeSeasonStats } = await server.ssrLoadModule('/src/utils/storyInsights.ts');
  const html = renderToStaticMarkup(
    React.createElement(HeroPlate, {
      plateRef: () => {},
      isAnimating: false,
      athlete: 'Gavin',
      isLoading: false,
      stats: computeSeasonStats([]),
    })
  );
  assert.match(html, /\/images\/hero-runner\.jpg\?v=3/);
  assert.match(html, /\/images\/hero-runner-dark\.jpg\?v=2/);
});

test('CircuitLogSection 空数据渲染空状态', async () => {
  const { CircuitLogSection } = await server.ssrLoadModule(
    '/src/components/CircuitLogSection.tsx'
  );
  const html = renderToStaticMarkup(
    React.createElement(CircuitLogSection, {
      years: ['2026'],
      selectedYear: '2026',
      onYearChange: () => {},
      runs: [],
      isLoading: false,
    })
  );
  assert.match(html, /当前年份暂无跑步记录/);
});

test('MotionMark 渲染装饰性 SVG', async () => {
  const { MotionMark } = await server.ssrLoadModule('/src/components/MotionMark.tsx');
  const html = renderToStaticMarkup(React.createElement(MotionMark));
  assert.match(html, /^<svg/);
  assert.match(html, /aria-hidden="true"/);
});

test('ActivityDetailDrawer SSR 渲染完整遥测面板与加载/边界状态', async () => {
  const { ActivityDetailDrawer } = await server.ssrLoadModule(
    '/src/components/ActivityDetailDrawer.tsx'
  );

  const closedHtml = renderToStaticMarkup(
    React.createElement(ActivityDetailDrawer, {
      run: null,
      theme: 'light',
      onClose: () => {},
    })
  );
  assert.equal(closedHtml, '');

  const baseRun = {
    id: 'garmin-smoke-1',
    date: '2026-12-22',
    startedAt: '2026-12-22T07:15:00',
    title: 'NWS-10*3min 间歇跑',
    distanceKm: 10.24,
    durationSec: 2740,
    paceSecPerKm: 268,
    avgHr: 162,
    maxHr: 181,
    elevationGainM: 46,
    cadence: 184,
    calories: 640,
    city: '忻州',
    location: '云中河景区',
    runType: 'interval',
    gpsPoints: [
      [38.41, 112.73],
      [38.42, 112.74],
    ],
    source: 'garmin',
  };

  const telemetry = {
    route: [
      [38.41, 112.73],
      [38.415, 112.735],
      [38.42, 112.74],
    ],
    splits: [
      { km: 1, distanceKm: 2, durationSec: 699, paceSec: 350, hr: 132, cadence: 180, elevM: 17, intensity: 'warmup' },
      { km: 2, distanceKm: 0.68, durationSec: 180, paceSec: 265, hr: 172, cadence: 188, elevM: 4, intensity: 'active' },
      { km: 3, distanceKm: 0.16, durationSec: 60, paceSec: 375, hr: 152, cadence: 170, elevM: 0, intensity: 'rest' },
      { km: 4, distanceKm: 0.7, durationSec: 180, paceSec: 257, hr: 176, cadence: 190, elevM: 12, intensity: 'active' },
      { km: 5, distanceKm: 0, durationSec: 60, paceSec: 0, hr: 140, cadence: 0, elevM: 0, intensity: 'rest' },
      { km: 6, distanceKm: 1.82, durationSec: 650, paceSec: 357, hr: 142, cadence: 178, elevM: 2, intensity: 'cooldown' },
    ],
    hrZones: [120, 540, 920, 880, 280],
  };

  const fullHtml = renderToStaticMarkup(
    React.createElement(ActivityDetailDrawer, {
      run: baseRun,
      telemetry,
      isTelemetryLoading: false,
      theme: 'light',
      onClose: () => {},
    })
  );
  assert.match(fullHtml, /role="dialog"/);
  assert.match(fullHtml, /aria-modal="true"/);
  assert.match(fullHtml, /aria-label="关闭详情"/);
  assert.match(fullHtml, /items-end justify-center/);
  assert.match(fullHtml, /sm:max-w-\[780px\]/);
  assert.match(fullHtml, /NWS-10\*3min 间歇跑/);
  assert.match(fullHtml, /忻州 · 云中河景区/);
  assert.match(fullHtml, /GPS 轨迹/);
  assert.match(fullHtml, /分段配速/);
  assert.doesNotMatch(fullHtml, /每公里分段|训练分段/);
  assert.match(fullHtml, /热身/);
  assert.match(fullHtml, /间歇/);
  assert.match(fullHtml, /休息/);
  assert.match(fullHtml, /放松/);
  assert.match(fullHtml, /03:00/);
  assert.match(fullHtml, /01:00/);
  assert.match(fullHtml, /0\.68 km/);
  assert.match(fullHtml, /0\.00 km/);
  assert.match(fullHtml, /4&#x27;17&quot;/);
  assert.match(fullHtml, /最慢<\/span> <span class="font-din">5&#x27;57&quot;<\/span>/);
  assert.match(fullHtml, /190/);
  assert.match(fullHtml, /\+12m/);
  assert.match(fullHtml, /0m/);
  assert.match(fullHtml, />0K</);
  assert.match(fullHtml, />2K</);
  assert.match(fullHtml, />5\.4K</);
  assert.match(fullHtml, /心率区间分布/);
  assert.match(fullHtml, /Z4/);
  assert.match(fullHtml, /配速 · 心率 · 步频/);
  assert.match(fullHtml, /aria-label="配速、心率与步频趋势图"/);
  assert.match(fullHtml, /aria-label="切换趋势图"/);
  assert.doesNotMatch(fullHtml, /心率 &amp; 爬升剖面/);

  const seriesHtml = renderToStaticMarkup(
    React.createElement(ActivityDetailDrawer, {
      run: baseRun,
      telemetry: {
        ...telemetry,
        series: {
          d: [0, 1.6, 3.4, 5.1, 6.9, 8.6, 10.24],
          t: [0, 480, 960, 1480, 1940, 2400, 2740],
          p: [330, 290, 244, 360, 248, 300, 336],
          h: [126, 150, 175, 148, 181, 166, 152],
          c: [174, 182, 192, 168, 194, 185, 179],
        },
      },
      isTelemetryLoading: false,
      theme: 'light',
      onClose: () => {},
    })
  );
  assert.match(seriesHtml, /配速 · 心率 · 步频/);
  assert.match(seriesHtml, /10\.24 km/);
  assert.match(seriesHtml, /4&#x27;04&quot;/);
  assert.match(seriesHtml, /181 bpm/);
  assert.match(seriesHtml, /194 spm/);
  assert.match(seriesHtml, />10\.2K</);
  const fastTickMatch = seriesHtml.match(/y="([0-9.]+)"[^>]*>4&#x27;04&quot;<\/text>/);
  const slowTickMatch = seriesHtml.match(/y="([0-9.]+)"[^>]*>6&#x27;00&quot;<\/text>/);
  assert.ok(fastTickMatch && slowTickMatch, '配速纵轴应渲染最快与最慢刻度');
  assert.ok(
    Number(fastTickMatch[1]) < Number(slowTickMatch[1]),
    '配速纵轴必须倒置（越快 y 越小、位置越高）'
  );

  const standardSplitsHtml = renderToStaticMarkup(
    React.createElement(ActivityDetailDrawer, {
      run: { ...baseRun, title: '忻州市 跑步', runType: 'easy', distanceKm: 12.86 },
      telemetry: {
        route: telemetry.route,
        splits: [
          { km: 1, distanceKm: 1, durationSec: 344, paceSec: 344, hr: 124, elevM: 9 },
          { km: 2, distanceKm: 1, durationSec: 336, paceSec: 336, hr: 131, elevM: 0 },
          { km: 13, distanceKm: 0.86, durationSec: 322, paceSec: 374, hr: 142, elevM: 2 },
        ],
        hrZones: telemetry.hrZones,
      },
      isTelemetryLoading: false,
      theme: 'dark',
      onClose: () => {},
    })
  );
  assert.doesNotMatch(standardSplitsHtml, /每公里分段|训练分段/);
  assert.doesNotMatch(standardSplitsHtml, /热身|休息|放松/);
  assert.match(standardSplitsHtml, /1\.00 km/);
  assert.match(standardSplitsHtml, /0\.86 km/);
  assert.match(standardSplitsHtml, /05:44/);
  assert.match(standardSplitsHtml, /05:36/);
  assert.match(standardSplitsHtml, /0m/);
  assert.match(standardSplitsHtml, />1K</);
  assert.match(standardSplitsHtml, />2\.9K</);

  const loadingHtml = renderToStaticMarkup(
    React.createElement(ActivityDetailDrawer, {
      run: { ...baseRun, gpsPoints: [] },
      telemetry: null,
      isTelemetryLoading: true,
      theme: 'dark',
      onClose: () => {},
    })
  );
  assert.match(loadingHtml, /正在加载…/);
  assert.doesNotMatch(loadingHtml, /该记录没有 GPS 轨迹数据/);

  const emptyGpsLowHrHtml = renderToStaticMarkup(
    React.createElement(ActivityDetailDrawer, {
      run: { ...baseRun, gpsPoints: [], avgHr: 122 },
      telemetry: { route: [], splits: [], hrZones: [0, 0, 0, 0, 0] },
      isTelemetryLoading: false,
      theme: 'dark',
      onClose: () => {},
    })
  );
  assert.match(emptyGpsLowHrHtml, /该记录没有 GPS 轨迹数据/);
  assert.match(emptyGpsLowHrHtml, /本次心率全程低于 Z1 下界，未计入心率区间。/);
});
