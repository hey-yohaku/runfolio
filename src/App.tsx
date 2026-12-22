import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { RunActivity, RunsDataset, ThemeMode } from './types/run';
import { loadRunsDataset } from './data/loadRuns';
import { createMockDataset } from './data/mockRuns';
import {
  computeMarathonPb,
  computeSeasonStats,
  extractAvailableYears,
  type SectorSummary,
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
  const [activeSectorKey, setActiveSectorKey] = useState<string | null>(null);
  const [focusedRun, setFocusedRun] = useState<RunActivity | null>(null);
  const [debugWireframe, setDebugWireframe] = useState(false);
  const [archiveSearchSeed, setArchiveSearchSeed] = useState('');

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', theme);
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
  const marathonPb = useMemo(
    () => computeMarathonPb(dataset.runs, dataset.marathonPb),
    [dataset.runs, dataset.marathonPb]
  );

  const highlightedRunIds = useMemo(() => {
    const set = new Set<string>();
    if (!activeSectorKey) return set;
    for (const r of filteredRuns) {
      if ((r.city || r.location.split(' · ')[0]).trim() === activeSectorKey) {
        set.add(r.id);
      }
    }
    return set;
  }, [filteredRuns, activeSectorKey]);

  const handleYearChange = useCallback(
    (nextYear: string) => {
      if (nextYear === selectedYear) return;
      setSelectedYear(nextYear);
      setActiveSectorKey(null);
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

  const handleSelectSector = (sector: SectorSummary | null) => {
    if (!sector) {
      setActiveSectorKey(null);
      setFocusedRun(null);
      return;
    }
    setActiveSectorKey(sector.key);
    setFocusedRun(sector.bestRun);
  };

  const handleSelectRecentRun = (run: RunActivity) => {
    setFocusedRun(run);
    setActiveSectorKey(null);
  };

  return (
    <div className="min-h-screen">
      <main>
        <MotionBentoStage
          ref={stageRef}
          selectedYear={selectedYear}
          athlete={dataset.athlete}
          runs={filteredRuns}
          stats={stats}
          marathonPb={marathonPb}
          activeSectorKey={activeSectorKey}
          focusedRun={focusedRun}
          highlightedRunIds={highlightedRunIds}
          theme={theme}
          debugWireframe={debugWireframe}
          onToggleTheme={() => setTheme((t) => (t === 'light' ? 'dark' : 'light'))}
          onToggleDebugWireframe={handleToggleDebugWireframe}
          onSelectSector={handleSelectSector}
          onSelectRecentRun={handleSelectRecentRun}
          onSearchSubmit={setArchiveSearchSeed}
          onRunningChange={() => {}}
        />

        <CircuitLogSection
          years={availableYears}
          selectedYear={selectedYear}
          onYearChange={handleYearChange}
          runs={filteredRuns}
          theme={theme}
          initialQuery={archiveSearchSeed}
          onClearQuery={() => setArchiveSearchSeed('')}
        />
      </main>

      <footer
        className="mx-auto max-w-[460px] sm:max-w-[680px] md:max-w-[1060px] px-4 sm:px-6 pt-2 pb-[max(2.5rem,env(safe-area-inset-bottom))] flex items-center justify-between gap-2 text-xs font-din tracking-[0.06em] uppercase"
        style={{ color: 'var(--ink-muted)' }}
      >
        <span>BUILT BY GAVIN</span>
        <span>KEEP RUNNING</span>
      </footer>
    </div>
  );
}

export default App;
