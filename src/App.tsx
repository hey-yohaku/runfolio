import { Suspense, lazy, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type {
  LatLngPoint,
  RunActivity,
  RunTelemetryDetail,
  RunsDataset,
  ThemeMode,
} from './types/run';
import {
  getCachedRunTelemetry,
  loadRunRoute,
  loadRunTelemetry,
  loadRunThumbs,
  loadRunsDataset,
} from './data/loadRuns';
import {
  computeMarathonPb,
  computeSeasonStats,
  extractAvailableYears,
  resolveChartYear,
  resolveDefaultMonthIndex,
} from './utils/storyInsights';
import { MotionBentoStage } from './components/MotionBentoStage';
import { CircuitLogSection } from './components/CircuitLogSection';

let drawerModulePromise: Promise<typeof import('./components/ActivityDetailDrawer')> | null = null;
function loadDrawerModule() {
  if (!drawerModulePromise) {
    drawerModulePromise = import('./components/ActivityDetailDrawer').catch((err) => {
      drawerModulePromise = null;
      throw err;
    });
  }
  return drawerModulePromise;
}
const LazyActivityDetailDrawer = lazy(() => loadDrawerModule());

const EMPTY_DATASET: RunsDataset = {
  version: 2,
  athlete: 'Gavin',
  city: '',
  updatedAt: '',
  source: 'garmin',
  runs: [],
};

const THEME_KEY = 'runfolio-theme';
const LEGACY_THEME_KEY = 'gavin-run-theme';
const NOW = new Date();
const CURRENT_YEAR = String(NOW.getFullYear());
const CURRENT_MONTH_INDEX = NOW.getMonth();

interface CachedMergedRun {
  base: RunActivity;
  route: LatLngPoint[] | undefined;
  thumb: LatLngPoint[] | undefined;
  merged: RunActivity;
}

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
    return window.localStorage.getItem(THEME_KEY) || window.localStorage.getItem(LEGACY_THEME_KEY);
  } catch {
    return null;
  }
}

function clearSavedTheme(): void {
  try {
    window.localStorage.removeItem(THEME_KEY);
    window.localStorage.removeItem(LEGACY_THEME_KEY);
  } catch {
    // Ignore storage errors
  }
}

export function App() {
  const [dataset, setDataset] = useState<RunsDataset>(EMPTY_DATASET);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [retryToken, setRetryToken] = useState(0);
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [selectedYear, setSelectedYear] = useState<string>('ALL');
  const [focusedRunId, setFocusedRunId] = useState<string | null>(null);
  const [selectedRunId, setSelectedRunId] = useState<string | null>(null);
  const [drawerEverOpened, setDrawerEverOpened] = useState(false);
  const [routesById, setRoutesById] = useState<Record<string, LatLngPoint[]>>({});
  const [thumbsById, setThumbsById] = useState<Record<string, LatLngPoint[]>>({});
  const [telemetryById, setTelemetryById] = useState<Record<string, RunTelemetryDetail>>({});
  const [telemetryLoadingId, setTelemetryLoadingId] = useState<string | null>(null);

  const mountedRef = useRef(true);
  const inFlightRouteIdsRef = useRef<Set<string>>(new Set());
  const emptyRouteIdsRef = useRef<Set<string>>(new Set());
  const loadedRouteIdsRef = useRef<Set<string>>(new Set());
  const mergedRunCacheRef = useRef<Map<string, CachedMergedRun>>(new Map());
  const prevArchiveRunsRef = useRef<RunActivity[]>(EMPTY_DATASET.runs);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', theme === 'dark' ? '#090a0c' : '#f5f5f4');
    }
  }, [theme]);

  // Follow OS color scheme unless an opposite manual override is saved;
  // when the OS catches up to a manual choice, clear storage to re-sync automatically.
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (e: MediaQueryListEvent) => {
      const osTheme: ThemeMode = e.matches ? 'dark' : 'light';
      const saved = getSavedTheme();
      if (saved !== 'light' && saved !== 'dark') {
        setTheme(osTheme);
      } else if (saved === osTheme) {
        clearSavedTheme();
        setTheme(osTheme);
      }
    };
    mq.addEventListener('change', handleChange);
    return () => mq.removeEventListener('change', handleChange);
  }, []);

  useEffect(() => {
    let active = true;
    setIsLoading(true);
    setLoadError(false);
    loadRunsDataset()
      .then((loaded) => {
        if (!active) return;
        setDataset(loaded);
        setLoadError(false);
        setIsLoading(false);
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
  }, [retryToken]);

  const handleRetryLoad = useCallback(() => {
    setRetryToken((n) => n + 1);
  }, []);

  const runById = useMemo(() => {
    const map = new Map<string, RunActivity>();
    for (let i = 0; i < dataset.runs.length; i++) {
      const r = dataset.runs[i];
      map.set(r.id, r);
    }
    return map;
  }, [dataset.runs]);

  const availableYears = useMemo(
    () => extractAvailableYears(dataset.runs),
    [dataset.runs]
  );

  const effectiveSelectedYear =
    selectedYear === 'ALL' || availableYears.length === 0 || availableYears.includes(selectedYear)
      ? selectedYear
      : availableYears[0];

  // Merge polylines for the archive list while strictly reusing unchanged RunActivity references
  // so React.memo rows never re-render when a single run's full route is prefetched.
  const runsWithRoutes = useMemo(() => {
    const baseRuns = dataset.runs;
    const hasRoutes = Object.keys(routesById).length > 0;
    const hasThumbs = Object.keys(thumbsById).length > 0;
    if (!hasRoutes && !hasThumbs) {
      prevArchiveRunsRef.current = baseRuns;
      return baseRuns;
    }

    const cache = mergedRunCacheRef.current;
    if (cache.size > baseRuns.length * 2) {
      cache.clear();
    }

    const prevArr = prevArchiveRunsRef.current;
    const sameLen = prevArr.length === baseRuns.length;
    let anyChanged = !sameLen;
    const nextArr = new Array<RunActivity>(baseRuns.length);

    for (let i = 0; i < baseRuns.length; i++) {
      const run = baseRuns[i];
      const thumb = thumbsById[run.id];
      // Once downsampled thumb exists, archive rows don't need full route churn on hover prefetch
      const route = thumb ? undefined : routesById[run.id];

      let resolved: RunActivity;
      if (!route && !thumb) {
        resolved = run;
      } else {
        const hit = cache.get(run.id);
        if (hit && hit.base === run && hit.route === route && hit.thumb === thumb) {
          resolved = hit.merged;
        } else {
          resolved = {
            ...run,
            ...(route ? { gpsPoints: route } : null),
            ...(thumb ? { thumb } : null),
          };
          cache.set(run.id, { base: run, route, thumb, merged: resolved });
        }
      }

      nextArr[i] = resolved;
      if (!anyChanged && prevArr[i] !== resolved) {
        anyChanged = true;
      }
    }

    if (!anyChanged) {
      return prevArr;
    }
    prevArchiveRunsRef.current = nextArr;
    return nextArr;
  }, [dataset.runs, routesById, thumbsById]);

  const allStats = useMemo(() => computeSeasonStats(dataset.runs), [dataset.runs]);

  const chartYear = resolveChartYear(availableYears, CURRENT_YEAR);
  const chartYearStats = useMemo(() => {
    const yearRuns = dataset.runs.filter((r) => r.date.startsWith(chartYear));
    return computeSeasonStats(yearRuns);
  }, [dataset.runs, chartYear]);
  const defaultMonthIndex = useMemo(
    () =>
      resolveDefaultMonthIndex(
        chartYear,
        CURRENT_YEAR,
        CURRENT_MONTH_INDEX,
        chartYearStats.months,
        chartYearStats.peakMonthIndex
      ),
    [chartYear, chartYearStats.months, chartYearStats.peakMonthIndex]
  );

  const marathonPbBase = useMemo(
    () => computeMarathonPb(dataset.runs, dataset.marathonPb),
    [dataset.runs, dataset.marathonPb]
  );

  const requestRunRoutes = useCallback((ids: Iterable<string>) => {
    const pendingIds: string[] = [];
    for (const id of ids) {
      if (
        !id ||
        loadedRouteIdsRef.current.has(id) ||
        inFlightRouteIdsRef.current.has(id) ||
        emptyRouteIdsRef.current.has(id)
      ) {
        continue;
      }
      inFlightRouteIdsRef.current.add(id);
      pendingIds.push(id);
    }
    if (pendingIds.length === 0) return;

    void Promise.all(
      pendingIds.map(async (id) => [id, await loadRunRoute(id)] as const)
    ).then((entries) => {
      for (const [id] of entries) {
        inFlightRouteIdsRef.current.delete(id);
      }
      if (!mountedRef.current) return;

      const validEntries: [string, LatLngPoint[]][] = [];
      for (const [id, route] of entries) {
        if (route.length > 1) {
          loadedRouteIdsRef.current.add(id);
          validEntries.push([id, route]);
        } else {
          emptyRouteIdsRef.current.add(id);
        }
      }
      if (validEntries.length === 0) return;

      setRoutesById((prev) => {
        let changed = false;
        let next = prev;
        for (const [id, route] of validEntries) {
          if (prev[id] !== route) {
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
  }, []);

  // Full GPS polylines are fetched per run: recent 5 (ticket switcher) + marathon PB + focused run.
  useEffect(() => {
    if (isLoading) return;
    const ids = new Set<string>();
    const limit = Math.min(5, dataset.runs.length);
    for (let i = 0; i < limit; i++) {
      const id = dataset.runs[i]?.id;
      if (id) ids.add(id);
    }
    if (marathonPbBase?.runId) ids.add(marathonPbBase.runId);
    if (focusedRunId) ids.add(focusedRunId);
    requestRunRoutes(ids);
  }, [isLoading, dataset.runs, marathonPbBase, focusedRunId, requestRunRoutes]);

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
    if (effectiveSelectedYear === 'ALL') return runsWithRoutes;
    return runsWithRoutes.filter((r) => r.date.startsWith(effectiveSelectedYear));
  }, [runsWithRoutes, effectiveSelectedYear]);

  const pbRunId = marathonPbBase?.runId;
  const pbRunRoute = pbRunId ? routesById[pbRunId] : undefined;
  const marathonPb = useMemo(() => {
    if (!marathonPbBase) return null;
    return pbRunRoute && pbRunRoute.length > 1
      ? { ...marathonPbBase, gpsPoints: pbRunRoute }
      : marathonPbBase;
  }, [marathonPbBase, pbRunRoute]);

  const activeRunId = focusedRunId ?? dataset.runs[0]?.id ?? null;
  const activeRunRoute = activeRunId ? routesById[activeRunId] : undefined;
  const displayRun = useMemo(() => {
    if (!activeRunId) return null;
    const base = runById.get(activeRunId);
    if (!base) return null;
    return activeRunRoute && activeRunRoute.length > 1
      ? { ...base, gpsPoints: activeRunRoute }
      : base;
  }, [activeRunId, runById, activeRunRoute]);

  const prefetchRunRoute = useCallback(
    (runId: string) => {
      if (!runId) return;
      requestRunRoutes([runId]);
      void loadDrawerModule().catch(() => {});
    },
    [requestRunRoutes]
  );

  const handleOpenRunDetail = useCallback((run: RunActivity) => {
    const targetId = run.id;
    void loadDrawerModule().catch(() => {});
    setDrawerEverOpened(true);
    setSelectedRunId(targetId);

    const cached = getCachedRunTelemetry(targetId);
    if (cached) {
      setTelemetryLoadingId((prev) => (prev === targetId ? null : prev));
      setTelemetryById((prev) => (prev[targetId] === cached ? prev : { ...prev, [targetId]: cached }));
      if (cached.route.length > 1) {
        loadedRouteIdsRef.current.add(targetId);
        setRoutesById((prev) =>
          prev[targetId] === cached.route ? prev : { ...prev, [targetId]: cached.route }
        );
      }
      return;
    }

    setTelemetryLoadingId(targetId);
    void loadRunTelemetry(targetId).then((detail) => {
      if (!mountedRef.current) return;
      setTelemetryById((prev) => (prev[targetId] === detail ? prev : { ...prev, [targetId]: detail }));
      setTelemetryLoadingId((prev) => (prev === targetId ? null : prev));
      if (detail.route.length > 1) {
        loadedRouteIdsRef.current.add(targetId);
        setRoutesById((prev) =>
          prev[targetId] === detail.route ? prev : { ...prev, [targetId]: detail.route }
        );
      } else {
        emptyRouteIdsRef.current.add(targetId);
      }
    });
  }, []);

  const handleCloseRunDetail = useCallback(() => {
    setSelectedRunId(null);
  }, []);

  const handleYearChange = useCallback((nextYear: string) => {
    setSelectedYear(nextYear);
  }, []);

  const handleToggleTheme = useCallback(() => {
    setTheme((t) => {
      const next: ThemeMode = t === 'light' ? 'dark' : 'light';
      if (next === getSystemTheme()) {
        clearSavedTheme();
      } else {
        try {
          window.localStorage.setItem(THEME_KEY, next);
          window.localStorage.removeItem(LEGACY_THEME_KEY);
        } catch {
          // Ignore storage errors
        }
      }
      return next;
    });
  }, []);

  const handleSelectRecentRun = useCallback((run: RunActivity) => {
    setFocusedRunId(run.id);
  }, []);

  const selectedRunRoute = selectedRunId ? routesById[selectedRunId] : undefined;
  const selectedRun = useMemo(() => {
    if (!selectedRunId) return null;
    const base = runById.get(selectedRunId);
    if (!base) return null;
    return selectedRunRoute && selectedRunRoute.length > 1
      ? { ...base, gpsPoints: selectedRunRoute }
      : base;
  }, [selectedRunId, runById, selectedRunRoute]);

  const selectedTelemetry = selectedRunId
    ? (telemetryById[selectedRunId] ?? getCachedRunTelemetry(selectedRunId) ?? null)
    : null;
  const isSelectedTelemetryLoading =
    Boolean(selectedRunId) && telemetryLoadingId === selectedRunId && !selectedTelemetry;

  const hasInitialLoadError = loadError && dataset.runs.length === 0;

  return (
    <div className="min-h-screen">
      <main>
        <MotionBentoStage
          chartYear={chartYear}
          monthlyBuckets={chartYearStats.months}
          defaultMonthIndex={defaultMonthIndex}
          athlete={dataset.athlete}
          runs={dataset.runs}
          stats={allStats}
          marathonPb={marathonPb}
          focusedRun={displayRun}
          isLoading={isLoading || hasInitialLoadError}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onSelectRecentRun={handleSelectRecentRun}
          onOpenRunDetail={handleOpenRunDetail}
          onPrefetchRun={prefetchRunRoute}
        />

        <CircuitLogSection
          years={availableYears}
          selectedYear={effectiveSelectedYear}
          resetKey={effectiveSelectedYear}
          onYearChange={handleYearChange}
          runs={filteredRuns}
          isLoading={isLoading}
          hasError={hasInitialLoadError}
          onRetry={handleRetryLoad}
          isDemo={dataset.source === 'mock'}
          onSelectRun={handleOpenRunDetail}
          onPrefetchRun={prefetchRunRoute}
        />
      </main>

      {drawerEverOpened && (
        <Suspense fallback={null}>
          <LazyActivityDetailDrawer
            run={selectedRun}
            telemetry={selectedTelemetry}
            isTelemetryLoading={isSelectedTelemetryLoading}
            theme={theme}
            onClose={handleCloseRunDetail}
          />
        </Suspense>
      )}

      <footer className="w-full px-4 sm:px-6 pt-2 pb-[max(2.5rem,env(safe-area-inset-bottom))]">
        <div
          className="mx-auto w-full max-sm:max-w-[460px] sm:max-[1100px]:max-w-[680px] min-[1100px]:max-w-[1060px] flex items-center justify-between gap-2 text-xs font-din tracking-[0.06em] uppercase"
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
