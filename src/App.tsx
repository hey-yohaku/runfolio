import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RunActivity, RunsDataset, ThemeMode } from './types/run';
import { loadRunsDataset } from './data/loadRuns';
import { createMockDataset } from './data/mockRuns';
import {
  computeMarathonPb,
  computeSeasonStats,
  extractAvailableYears,
} from './utils/storyInsights';
import {
  MotionBentoStage,
  type MotionStageHandle,
} from './components/MotionBentoStage';
import { CircuitLogSection } from './components/CircuitLogSection';

function getInitialTheme(): ThemeMode {
  if (typeof window === 'undefined') return 'light';
  const attr = document.documentElement.getAttribute('data-theme');
  if (attr === 'light' || attr === 'dark') return attr;
  return 'light';
}

export function App() {
  const stageRef = useRef<MotionStageHandle | null>(null);

  const [dataset, setDataset] = useState<RunsDataset>(() => createMockDataset());
  const [theme, setTheme] = useState<ThemeMode>(getInitialTheme);
  const [selectedYear, setSelectedYear] = useState<string>('ALL');
  const [focusedRun, setFocusedRun] = useState<RunActivity | null>(null);
  const [debugWireframe, setDebugWireframe] = useState(false);

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) {
      meta.setAttribute('content', theme === 'dark' ? '#0e0f13' : '#eaeae8');
    }
    try {
      window.localStorage.setItem('gavin-run-theme', theme);
    } catch {
      // Ignore storage errors
    }
  }, [theme]);

  useEffect(() => {
    let active = true;
    loadRunsDataset().then((loaded) => {
      if (!active) return;
      setDataset(loaded);
      const yrs = extractAvailableYears(loaded.runs);
      if (yrs.length > 0) {
        setSelectedYear((prev) => (prev === 'ALL' || yrs.includes(prev) ? prev : yrs[0]));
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

  const filteredRuns = useMemo(() => {
    if (selectedYear === 'ALL') return dataset.runs;
    return dataset.runs.filter((r) => r.date.startsWith(selectedYear));
  }, [dataset.runs, selectedYear]);

  const stats = useMemo(() => computeSeasonStats(filteredRuns), [filteredRuns]);

  const chartYear = selectedYear === 'ALL' ? (availableYears[0] ?? '2026') : selectedYear;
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
      setFocusedRun(null);
    },
    [selectedYear]
  );

  const handleToggleDebugWireframe = useCallback(() => {
    setDebugWireframe((prev) => {
      const next = !prev;
      if (next) {
        window.setTimeout(() => stageRef.current?.triggerBurstDropFlyin(), 60);
      }
      return next;
    });
  }, []);

  const handleSelectRecentRun = (run: RunActivity) => {
    setFocusedRun(run);
  };

  return (
    <div className="min-h-screen">
      <main>
        <MotionBentoStage
          ref={stageRef}
          chartYear={chartYear}
          monthlyBuckets={chartYearStats.months}
          peakMonthIndex={chartYearStats.peakMonthIndex}
          athlete={dataset.athlete}
          runs={filteredRuns}
          stats={stats}
          marathonPb={marathonPb}
          focusedRun={focusedRun}
          theme={theme}
          debugWireframe={debugWireframe}
          onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
          onToggleDebugWireframe={handleToggleDebugWireframe}
          onResetFocus={() => {
            setFocusedRun(null);
            setDebugWireframe(false);
          }}
          onSelectRecentRun={handleSelectRecentRun}
          onRunningChange={() => {}}
        />

        <CircuitLogSection
          years={availableYears}
          selectedYear={selectedYear}
          onYearChange={handleYearChange}
          runs={filteredRuns}
          theme={theme}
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
