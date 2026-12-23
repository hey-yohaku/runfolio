import fs from 'node:fs';
import path from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { cloudflare } from '@cloudflare/vite-plugin';

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function purgeMacMetadataFiles(dir: string): void {
  if (!fs.existsSync(dir)) return;
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      purgeMacMetadataFiles(fullPath);
    } else if (entry.name === '.DS_Store' || entry.name.startsWith('._')) {
      try {
        fs.rmSync(fullPath, { force: true });
      } catch {
        // Ignore cleanup errors
      }
    }
  }
}

/**
 * Injects a factual, zero-JS semantic HTML summary into <noscript> at build time
 * so non-JS crawlers (Baidu, WeChat, curl, LLM fetchers) index real Garmin running telemetry.
 */
function seoSnapshotPlugin(): Plugin {
  let outDir = path.resolve(process.cwd(), 'dist');
  return {
    name: 'runfolio-seo-snapshot',
    configResolved(config) {
      outDir = path.resolve(config.root, config.build.outDir);
    },
    transformIndexHtml(html) {
      const dataPath = path.resolve(process.cwd(), 'data/activities.json');
      if (!fs.existsSync(dataPath)) return html;
      try {
        const raw = JSON.parse(fs.readFileSync(dataPath, 'utf8')) as Array<{
          date?: string;
          name?: string;
          city?: string;
          distanceKm?: number;
          durationSec?: number;
          paceSecPerKm?: number;
          elevationGainM?: number;
        }>;
        const runs = raw
          .filter((a) => a && Number(a.distanceKm) > 0)
          .sort((a, b) => String(b.date ?? '').localeCompare(String(a.date ?? '')));
        if (runs.length === 0) return html;

        const totalKm = runs
          .reduce((s, a) => s + Number(a.distanceKm || 0), 0)
          .toLocaleString('en-US', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
        const totalElev = Math.round(
          runs.reduce((s, a) => s + Number(a.elevationGainM || 0), 0)
        ).toLocaleString('en-US');

        const pb = runs
          .filter((a) => Number(a.distanceKm) >= 41.8 && Number(a.durationSec) > 0)
          .sort((a, b) => Number(a.durationSec) - Number(b.durationSec))[0];
        const pbSec = Math.round(Number(pb?.durationSec || 0));
        const pbClock = pbSec
          ? `${String(Math.floor(pbSec / 3600)).padStart(2, '0')}:${String(
              Math.floor((pbSec % 3600) / 60)
            ).padStart(2, '0')}:${String(pbSec % 60).padStart(2, '0')}`
          : '';

        const recentItems = runs
          .slice(0, 5)
          .map((r) => {
            const d = String(r.date ?? '').slice(0, 10);
            const km = Number(r.distanceKm || 0).toFixed(2);
            const pace = Number(r.paceSecPerKm || 0);
            const paceStr =
              pace > 0
                ? `${Math.floor(pace / 60)}'${String(Math.round(pace % 60)).padStart(2, '0')}"/km`
                : '';
            const title = escapeHtml(String(r.name || '跑步'));
            const city = r.city && r.city !== '未知' ? ` · ${escapeHtml(String(r.city))}` : '';
            return `          <li>${escapeHtml(d)} — ${title}${city}（${km} km${paceStr ? `，${paceStr}` : ''}）</li>`;
          })
          .join('\n');

        const noscript = [
          '    <noscript>',
          '      <main style="max-width:720px;margin:40px auto;padding:0 20px;font-family:-apple-system,sans-serif;line-height:1.7;color:inherit;">',
          '        <h1>Runfolio - Gavin running journal</h1>',
          `        <p>Gavin 的个人跑步日志，累计跑步 ${runs.length} 次、总跑量 ${totalKm} km、累计爬升 ${totalElev} m${pbClock ? `，全马 PB ${pbClock}` : ''}。数据同步自 Garmin Personal API。</p>`,
          '        <h2>最近跑步记录</h2>',
          '        <ul>',
          recentItems,
          '        </ul>',
          '        <p>请开启 JavaScript 以浏览完整交互式地图轨迹与跑步记录档案。</p>',
          '      </main>',
          '    </noscript>',
        ].join('\n');

        return html.replace('<div id="root"></div>', `<div id="root"></div>\n${noscript}`);
      } catch {
        return html;
      }
    },
    closeBundle() {
      purgeMacMetadataFiles(outDir);
    },
  };
}

export default defineConfig({
  plugins: [
    react(),
    tailwindcss(),
    seoSnapshotPlugin(),
    ...(process.env.VITE_NO_CLOUDFLARE ? [] : [cloudflare()]),
  ],
  base: '/',
  build: {
    outDir: 'dist',
    chunkSizeWarningLimit: 900,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (!id.includes('node_modules')) return;
          if (id.includes('leaflet')) return 'leaflet';
          if (id.includes('planck')) return 'planck';
          if (id.includes('react-dom') || id.includes('/react/') || id.includes('scheduler')) {
            return 'react';
          }
          return 'vendor';
        },
      },
    },
  },
});
