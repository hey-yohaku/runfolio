import { useCallback, useEffect, useMemo, useState } from 'react';
import type { RunActivity, RunsDataset, ThemeMode } from './types/run';
import { loadRunsDataset } from './data/loadRuns';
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

function getInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  const attr = document.documentElement.getAttribute('data-theme');
  if (attr === 'light' || attr === 'dark') return attr;
  return 'light';
}

export function App() {
  const [dataset, setDataset] = useState<RunsDataset>(EMPTY_DATASET);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [selectedYear, setSelectedYear] = useState<string>('ALL');
  const [focusedRun, setFocusedRun] = useState<RunActivity | null>(null);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', theme === 'dark' ? '#090a0c' : '#f5f5f4');
    }
    try {
      window.localStorage.setItem('gavin-run-theme', theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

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

  const availableYears = useMemo(
    () => extractAvailableYears(dataset.runs),
    [dataset.runs]
  );

  const allStats = useMemo(() => computeSeasonStats(dataset.runs), [dataset.runs]);

  const filteredRuns = useMemo(() => {
    if (selectedYear === 'ALL') return dataset.runs;
    return dataset.runs.filter((r) => r.date.startsWith(selectedYear));
  }, [dataset.runs, selectedYear]);

  const currentYear = String(new Date().getFullYear());
  const chartYear =
    availableYears[0] && availableYears[0] > currentYear ? availableYears[0] : currentYear;
  const chartYearStats = useMemo(() => {
    const yearRuns = dataset.runs.filter((r) => r.date.startsWith(chartYear));
    return computeSeasonStats(yearRuns);
  }, [dataset.runs, chartYear]);

  const marathonPb = useMemo(
    () => computeMarathonPb(dataset.runs, dataset.marathonPb),
    [dataset.runs, dataset.marathonPb]
  );

  const handleYearChange = useCallback(
    (nextYear: string) => {
      if (nextYear === selectedYear) return;
      setSelectedYear(nextYear);
    },
    [selectedYear]
  );

  const handleToggleTheme = useCallback(() => {
    setTheme((t) => (t === 'light' ? 'dark' : 'light'));
  }, []);

  const handleSelectRecentRun = useCallback((run: RunActivity) => {
    setFocusedRun(run);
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
          focusedRun={focusedRun}
          isLoading={isLoading}
          theme={theme}
          onToggleTheme={handleToggleTheme}
          onSelectRecentRun={handleSelectRecentRun}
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
