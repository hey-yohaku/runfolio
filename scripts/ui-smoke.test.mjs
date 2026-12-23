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
