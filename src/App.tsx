import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { LatLngPoint, RunActivity, RunsDataset, ThemeMode } from './types/run';
import { loadRunRoute, loadRunThumbs, loadRunsDataset } from './data/loadRuns';
import {
  computeMarathonPb,
  computeSeasonStats,
  extractAvailableYears,
} from './utils/storyInsights';
import { MotionBentoStage } from './components/MotionBentoStage';
import { CircuitLogSection } from './components/CircuitLogSection';

const EMPTY_DATASET: RunsDataset = {
  version: 2,
  athlete: 'Gavin',
  city: '',
  updatedAt: '',
  source: 'garmin',
  runs: [],
};

const THEME_KEY = 'runfolio-theme';

function getSystemTheme(): ThemeMode {
  if (typeof window === 'undefined' || !window.matchMedia) return 'light';
  return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
}

function getInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  const attr = document.documentElement.getAttribute('data-theme');
  if (attr === 'light' || attr === 'dark') return attr;
  return getSystemTheme();
}

function getSavedTheme(): string | null {
  try {
    return window.localStorage.getItem(THEME_KEY);
  } catch {
    return null;
  }
}

export function App() {
  const [dataset, setDataset] = useState<RunsDataset>(EMPTY_DATASET);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [selectedYear, setSelectedYear] = useState<string>('ALL');
  const [focusedRunId, setFocusedRunId] = useState<string | null>(null);
  const [routesById, setRoutesById] = useState<Record<string, LatLngPoint[]>>({});
  const [thumbsById, setThumbsById] = useState<Record<string, LatLngPoint[]>>({});
  const attemptedRouteIdsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', theme === 'dark' ? '#090a0c' : '#f5f5f4');
    }
  }, [theme]);

  // Follow OS color scheme while the visitor has never picked a theme explicitly.
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (e: MediaQueryListEvent) => {
      const saved = getSavedTheme();
      if (saved !== 'light' && saved !== 'dark') {
        setTheme(e.matches ? 'dark' : 'light');
      }
    };
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  useEffect(() => {
    let active = true;
    loadRunsDataset()
      .then((loaded) => {
        if (!active) return;
        setDataset(loaded);
        setIsLoading(false);
        const yrs = extractAvailableYears(loaded.runs);
        if (yrs.length > 0) {
          setSelectedYear((prev) => (prev === 'ALL' || yrs.includes(prev) ? prev : yrs[0]));
        }
      })
      .catch(() => {
        if (active) {
          setLoadError(true);
          setIsLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, []);

  // Merge lazily-fetched polylines (full route for the displayed run, thumbs for the archive list).
  const runsWithRoutes = useMemo(() => {
    if (Object.keys(routesById).length === 0 && Object.keys(thumbsById).length === 0) {
      return dataset.runs;
    }
    return dataset.runs.map((run) => {
      const route = routesById[run.id];
      const thumb = thumbsById[run.id];
      if (!route && !thumb) return run;
      return {
        ...run,
        ...(route ? { gpsPoints: route } : null),
        ...(thumb ? { thumb } : null),
      };
    });
  }, [dataset.runs, routesById, thumbsById]);

  const availableYears = useMemo(
    () => extractAvailableYears(dataset.runs),
    [dataset.runs]
  );

  const allStats = useMemo(() => computeSeasonStats(dataset.runs), [dataset.runs]);

  const currentYear = String(new Date().getFullYear());
  const chartYear =
    availableYears[0] && availableYears[0] > currentYear ? availableYears[0] : currentYear;
  const chartYearStats = useMemo(() => {
    const yearRuns = dataset.runs.filter((r) => r.date.startsWith(chartYear));
    return computeSeasonStats(yearRuns);
  }, [dataset.runs, chartYear]);

  const marathonPbBase = useMemo(
    () => computeMarathonPb(dataset.runs, dataset.marathonPb),
    [dataset.runs, dataset.marathonPb]
  );

  // Full GPS polylines are fetched per run: recent 5 (ticket switcher) + marathon PB + focused run.
  useEffect(() => {
    if (isLoading) return;
    const ids = new Set<string>();
    for (const r of dataset.runs.slice(0, 5)) {
      if (r?.id) ids.add(r.id);
    }
    const pbId = marathonPbBase?.runId;
    if (pbId) ids.add(pbId);
    if (focusedRunId) ids.add(focusedRunId);
    const missing = [...ids].filter(
      (id) => !routesById[id] && !attemptedRouteIdsRef.current.has(id)
    );
    if (missing.length === 0) return;

    for (const id of missing) attemptedRouteIdsRef.current.add(id);

    let active = true;
    Promise.all(missing.map(async (id) => [id, await loadRunRoute(id)] as const)).then((entries) => {
      if (!active) return;
      setRoutesById((prev) => {
        let changed = false;
        let next = prev;
        for (const [id, route] of entries) {
          if (route.length > 1 && prev[id] !== route) {
            if (!changed) {
              next = { ...prev };
              changed = true;
            }
            next[id] = route;
          }
        }
        return changed ? next : prev;
      });
    });
    return () => {
      active = false;
    };
  }, [isLoading, dataset.runs, marathonPbBase, focusedRunId, routesById]);

  // Thumbnail polylines are prefetched when the browser goes idle so first paint stays light.
  useEffect(() => {
    if (isLoading) return;
    let cancelled = false;
    const run = () => {
      loadRunThumbs().then((thumbs) => {
        if (!cancelled) setThumbsById(thumbs);
      });
    };
    const w = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number;
      cancelIdleCallback?: (id: number) => void;
    };
    if (typeof w.requestIdleCallback === 'function') {
      const idleId = w.requestIdleCallback(run, { timeout: 2500 });
      return () => {
        cancelled = true;
        w.cancelIdleCallback?.(idleId);
      };
    }
    const timeoutId = window.setTimeout(run, 800);
    return () => {
      cancelled = true;
      window.clearTimeout(timeoutId);
    };
  }, [isLoading]);

  const filteredRuns = useMemo(() => {
    if (selectedYear === 'ALL') return runsWithRoutes;
    return runsWithRoutes.filter((r) => r.date.startsWith(selectedYear));
  }, [runsWithRoutes, selectedYear]);

  const marathonPb = useMemo(() => {
    if (!marathonPbBase) return null;
    const route = marathonPbBase.runId ? routesById[marathonPbBase.runId] : undefined;
    return route && route.length > 1 ? { ...marathonPbBase, gpsPoints: route } : marathonPbBase;
  }, [marathonPbBase, routesById]);

  const displayRun = useMemo(() => {
    const id = focusedRunId ?? dataset.runs[0]?.id;
    if (!id) return null;
    return runsWithRoutes.find((r) => r.id === id) ?? null;
  }, [focusedRunId, dataset.runs, runsWithRoutes]);

  const prefetchRunRoute = useCallback((runId: string) => {
    if (!runId || attemptedRouteIdsRef.current.has(runId)) return;
    attemptedRouteIdsRef.current.add(runId);
    void loadRunRoute(runId).then((route) => {
      if (route.length <= 1) return;
      setRoutesById((prev) => (prev[runId] === route ? prev : { ...prev, [runId]: route }));
    });
  }, []);

  const handleYearChange = useCallback(
    (nextYear: string) => {
      if (nextYear === selectedYear) return;
      setSelectedYear(nextYear);
    },
    [selectedYear]
  );

  const handleToggleTheme = useCallback(() => {
    setTheme((t) => {
      const next: ThemeMode = t === 'light' ? 'dark' : 'light';
      try {
        window.localStorage.setItem(THEME_KEY, next);
      } catch {
        // Ignore storage errors
      }
      return next;
    });
  }, []);

  const handleSelectRecentRun = useCallback((run: RunActivity) => {
    setFocusedRunId(run.id);
  }, []);

  return (
    <div className="min-h-screen">
      <main>
        <MotionBentoStage
          chartYear={chartYear}
          monthlyBuckets={chartYearStats.months}
          defaultMonthIndex={new Date().getMonth()}
          athlete={dataset.athlete}
          runs={dataset.runs}
          stats={allStats}
          marathonPb={marathonPb}
          focusedRun={displayRun}
          isLoading={isLoading}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onSelectRecentRun={handleSelectRecentRun}
          onPrefetchRun={prefetchRunRoute}
        />

        {loadError && (
          <div
            role="alert"
            className="mx-auto w-full max-[639px]:max-w-[460px] sm:max-[1099px]:max-w-[680px] min-[1100px]:max-w-[1060px] px-4 sm:px-6 pb-2 text-xs font-cjk"
            style={{ color: 'var(--ink-muted)' }}
          >
            跑步数据加载失败，请稍后刷新页面。
          </div>
        )}

        <CircuitLogSection
          years={availableYears}
          selectedYear={selectedYear}
          resetKey={selectedYear}
          onYearChange={handleYearChange}
          runs={filteredRuns}
          isLoading={isLoading}
          isDemo={dataset.source === 'mock'}
        />
      </main>

      <footer className="w-full px-4 sm:px-6 pt-2 pb-[max(2.5rem,env(safe-area-inset-bottom))]">
        <div
          className="mx-auto w-full max-[639px]:max-w-[460px] sm:max-[1099px]:max-w-[680px] min-[1100px]:max-w-[1060px] flex items-center justify-between gap-2 text-xs font-din tracking-[0.06em] uppercase"
          style={{ color: 'var(--ink-muted)' }}
        >
          <span>BUILT BY GAVIN</span>
          <span>KEEP RUNNING</span>
        </div>
      </footer>
    </div>
  );
}

export default App;
