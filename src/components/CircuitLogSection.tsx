import {
  type CSSProperties,
  memo,
  startTransition,
  useCallback,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from 'react';
import { ArrowDown, ArrowUp, Check, ChevronDown } from 'lucide-react';
import type { LatLngPoint, RunActivity } from '../types/run';
import {
  RUN_TYPE_LABEL_ZH,
  formatDistance,
  formatDurationClock,
  formatPace,
  formatTimeOfDay,
  formatWeekdayZh,
  projectGpsToSvgPath,
} from '../utils/format';

interface CircuitLogSectionProps {
  years: string[];
  selectedYear: string;
  resetKey?: string;
  onYearChange: (year: string) => void;
  runs: RunActivity[];
  isLoading?: boolean;
  hasError?: boolean;
  onRetry?: () => void;
  isDemo?: boolean;
}

type SortKey = 'date' | 'distance' | 'pace' | 'duration' | 'hr' | 'cadence' | 'elevation';

const SORT_OPTIONS: readonly { key: SortKey; label: string }[] = [
  { key: 'date', label: '日期' },
  { key: 'distance', label: '距离' },
  { key: 'pace', label: '配速' },
  { key: 'duration', label: '用时' },
  { key: 'hr', label: '心率' },
  { key: 'cadence', label: '步频' },
  { key: 'elevation', label: '爬升' },
];

const INITIAL_VISIBLE_COUNT = 24;
const LOAD_MORE_BATCH = 40;
const STROKE_COLOR = 'var(--iris)';

const ROW_CONTAIN_STYLE: CSSProperties = {
  contentVisibility: 'auto',
  containIntrinsicSize: 'auto 73px',
};

function compareNullableNumber(
  aVal: number | undefined,
  bVal: number | undefined,
  dir: 'asc' | 'desc'
): number {
  const aMissing = aVal === undefined || aVal === null || !Number.isFinite(aVal);
  const bMissing = bVal === undefined || bVal === null || !Number.isFinite(bVal);
  if (aMissing && bMissing) return 0;
  // Always sink missing telemetry to the bottom regardless of sort direction
  if (aMissing) return 1;
  if (bMissing) return -1;
  const diff = aVal - bVal;
  return dir === 'desc' ? -diff : diff;
}

function inferRunTypeLabel(run: RunActivity): string {
  if (run.runType && RUN_TYPE_LABEL_ZH[run.runType]) return RUN_TYPE_LABEL_ZH[run.runType];
  if (run.distanceKm >= 41.5) return '全马';
  if (run.distanceKm >= 20.8 && run.distanceKm <= 22.5) return '半马';
  if (run.distanceKm >= 16) return '长距离';
  if (run.paceSecPerKm <= 268) return '间歇跑';
  if (run.paceSecPerKm <= 284) return '节奏跑';
  return '轻松跑';
}

// WeakMap caches keyed by polyline / run object identity: zero memory leaks, O(1) across sorts & pagination
const thumbPathCache = new WeakMap<LatLngPoint[], string>();

function getCachedThumbPath(points: LatLngPoint[] | undefined): string {
  if (!points || points.length === 0) return '';
  const hit = thumbPathCache.get(points);
  if (hit !== undefined) return hit;
  const d = projectGpsToSvgPath(points, 46, 32, 3.5).d;
  thumbPathCache.set(points, d);
  return d;
}

interface FormattedRowMeta {
  dateDot: string;
  weekday: string;
  timeOfDay: string;
  typeLabel: string;
  shortLoc: string;
  distanceLabel: string;
  paceLabel: string;
  durationLabel: string;
}

const formattedRowCache = new WeakMap<RunActivity, FormattedRowMeta>();

function getFormattedRowMeta(run: RunActivity): FormattedRowMeta {
  const hit = formattedRowCache.get(run);
  if (hit) return hit;
  const rawLoc = run.location || '';
  const sepIdx = rawLoc.indexOf(' · ');
  const shortLoc = (sepIdx >= 0 ? rawLoc.slice(0, sepIdx) : rawLoc).trim();
  const meta: FormattedRowMeta = {
    dateDot: (run.date || '').replace(/-/g, '.'),
    weekday: formatWeekdayZh(run.date || ''),
    timeOfDay: formatTimeOfDay(run.startedAt || ''),
    typeLabel: inferRunTypeLabel(run),
    shortLoc,
    distanceLabel: formatDistance(run.distanceKm, 2),
    paceLabel: formatPace(run.paceSecPerKm),
    durationLabel: formatDurationClock(run.durationSec),
  };
  formattedRowCache.set(run, meta);
  return meta;
}

function isDescendingByStartedAt(runs: RunActivity[]): boolean {
  for (let i = 1; i < runs.length; i++) {
    if (runs[i].startedAt > runs[i - 1].startedAt) return false;
  }
  return true;
}

const EMPTY_THUMB_LINE = (
  <line
    x1="10"
    y1="16"
    x2="36"
    y2="16"
    stroke={STROKE_COLOR}
    strokeWidth="1.8"
    strokeDasharray="3 3"
    strokeLinecap="round"
    opacity="0.45"
  />
);

const ArchiveRunRow = memo(function ArchiveRunRow({ run }: { run: RunActivity }) {
  const svgPath = getCachedThumbPath(run.thumb ?? run.gpsPoints);
  const {
    dateDot,
    weekday,
    timeOfDay,
    typeLabel,
    shortLoc,
    distanceLabel,
    paceLabel,
    durationLabel,
  } = getFormattedRowMeta(run);

  return (
    <div
      style={ROW_CONTAIN_STYLE}
      className="transition-colors motion-reduce:transition-none hover:bg-[var(--surface-hover)]"
    >
      {/* Desktop Row */}
      <div className="hidden min-[1100px]:grid grid-cols-[148px_minmax(0,1fr)_96px_74px_82px_66px_66px_66px] gap-4 items-center px-7 py-4">
        {/* Col 1: Date / Time */}
        <div className="min-w-0">
          <div className="font-din text-sm font-bold leading-snug whitespace-nowrap" style={{ color: 'var(--ink)' }}>
            {dateDot}
          </div>
          <div className="mt-0.5 text-xs leading-snug whitespace-nowrap" style={{ color: 'var(--ink-muted)' }}>
            <span className="font-cjk">{weekday}</span>{' '}
            <span className="font-din">{timeOfDay}</span>
          </div>
        </div>

        {/* Col 2: Activity (Rounded Mini Route Box + Title & Category/Location) */}
        <div className="flex items-center gap-3.5 min-w-0">
          <div
            className="w-14 h-11 rounded-[6px] border shrink-0 flex items-center justify-center"
            style={{
              backgroundColor: 'var(--surface-subtle)',
              borderColor: 'var(--line)',
            }}
            aria-hidden="true"
          >
            <svg viewBox="0 0 46 32" className="w-11 h-8 overflow-visible">
              {svgPath ? (
                <path
                  d={svgPath}
                  fill="none"
                  stroke={STROKE_COLOR}
                  strokeWidth="1.8"
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
              ) : (
                EMPTY_THUMB_LINE
              )}
            </svg>
          </div>

          <div className="min-w-0">
            <div className="text-sm font-cjk font-bold truncate leading-snug" style={{ color: 'var(--ink)' }}>
              {run.title}
            </div>
            <div className="mt-1 flex items-center gap-1.5 text-xs font-cjk min-w-0" style={{ color: 'var(--ink-muted)' }}>
              <span
                className="w-1.5 h-1.5 rounded-full shrink-0"
                style={{ backgroundColor: 'var(--ink-muted)', opacity: 0.7 }}
                aria-hidden="true"
              />
              <span className="truncate">
                {typeLabel}
                {shortLoc ? ` · ${shortLoc}` : ''}
              </span>
            </div>
          </div>
        </div>

        {/* Col 3: Distance */}
        <div className="text-right font-din text-sm font-bold whitespace-nowrap" style={{ color: 'var(--ink)' }}>
          {distanceLabel} km
        </div>

        {/* Col 4: Pace */}
        <div className="text-right font-din text-sm font-medium whitespace-nowrap" style={{ color: 'var(--ink)' }}>
          {paceLabel}
        </div>

        {/* Col 5: Duration */}
        <div className="text-right font-din text-sm whitespace-nowrap" style={{ color: 'var(--ink-secondary)' }}>
          {durationLabel}
        </div>

        {/* Col 6: Heart Rate */}
        <div className="text-right font-din text-sm font-medium whitespace-nowrap" style={{ color: 'var(--ink)' }}>
          {run.avgHr ?? '—'}
        </div>

        {/* Col 7: Cadence */}
        <div className="text-right font-din text-sm font-medium whitespace-nowrap" style={{ color: 'var(--ink)' }}>
          {run.cadence ?? '—'}
        </div>

        {/* Col 8: Elevation */}
        <div className="text-right font-din text-sm whitespace-nowrap" style={{ color: 'var(--ink-secondary)' }}>
          {run.elevationGainM !== undefined ? `${run.elevationGainM}m` : '—'}
        </div>
      </div>

      {/* Mobile & Tablet Row: Clean 3-Line Structure (Zero Crushed Columns or Orphan Wraps) */}
      <div className="min-[1100px]:hidden px-4 sm:px-6 py-3.5 flex items-center gap-3 sm:gap-4">
        <div
          className="w-12 h-11 rounded-[6px] border shrink-0 flex items-center justify-center"
          style={{
            backgroundColor: 'var(--surface-subtle)',
            borderColor: 'var(--line)',
          }}
          aria-hidden="true"
        >
          <svg viewBox="0 0 46 32" className="w-10 h-7 overflow-visible">
            {svgPath ? (
              <path
                d={svgPath}
                fill="none"
                stroke={STROKE_COLOR}
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              />
            ) : (
              EMPTY_THUMB_LINE
            )}
          </svg>
        </div>

        <div className="min-w-0 flex-1">
          <div className="flex items-baseline justify-between gap-2 min-w-0">
            <span className="text-sm font-cjk font-bold truncate min-w-0" style={{ color: 'var(--ink)' }}>
              {run.title}
            </span>
            <span className="font-din text-sm font-bold shrink-0 whitespace-nowrap" style={{ color: 'var(--ink)' }}>
              {distanceLabel} km
            </span>
          </div>

          <div className="mt-1 flex items-center justify-between gap-2 text-xs min-w-0">
            <span className="truncate min-w-0" style={{ color: 'var(--ink-muted)' }}>
              <span className="font-din">{dateDot}</span>{' '}
              <span className="font-din">{timeOfDay}</span>
              <span className="mx-1">·</span>
              <span className="font-cjk">{typeLabel}</span>
            </span>
            <span className="font-din shrink-0 font-medium whitespace-nowrap" style={{ color: 'var(--ink-secondary)' }}>
              {paceLabel}
              <span className="mx-1.5 opacity-50">·</span>
              {durationLabel}
            </span>
          </div>

          {(Boolean(run.avgHr) || Boolean(run.cadence) || run.elevationGainM !== undefined) && (
            <div
              className="mt-0.5 flex items-center gap-3 text-[11px] font-din whitespace-nowrap"
              style={{ color: 'var(--ink-muted)' }}
            >
              {Boolean(run.avgHr) && <span>HR {run.avgHr}</span>}
              {Boolean(run.cadence) && <span>{run.cadence} spm</span>}
              {run.elevationGainM !== undefined && <span>+{run.elevationGainM}m</span>}
            </div>
          )}
        </div>
      </div>
    </div>
  );
});

const LOADING_SKELETON_ROWS = (
  <div
    className="divide-y rounded-b-[5px] overflow-hidden"
    style={{ borderColor: 'var(--line)' }}
    aria-busy="true"
    aria-label="正在加载跑步记录"
  >
    {Array.from({ length: 4 }).map((_, idx) => (
      <div
        key={idx}
        className="px-4 sm:max-[1100px]:px-6 min-[1100px]:px-7 py-4 flex items-center gap-4"
      >
        <div
          className="w-12 h-11 rounded-[6px] shrink-0"
          style={{ backgroundColor: 'var(--surface-subtle)' }}
        />
        <div className="flex-1 flex flex-col gap-2">
          <div
            className="h-3.5 w-36 rounded-[3px]"
            style={{ backgroundColor: 'var(--surface-subtle)' }}
          />
          <div
            className="h-3 w-24 rounded-[3px]"
            style={{ backgroundColor: 'var(--surface-subtle)' }}
          />
        </div>
        <div
          className="h-4 w-16 rounded-[3px] shrink-0"
          style={{ backgroundColor: 'var(--surface-subtle)' }}
        />
      </div>
    ))}
  </div>
);

export const CircuitLogSection = memo(function CircuitLogSection({
  years,
  selectedYear,
  resetKey,
  onYearChange,
  runs,
  isLoading = false,
  hasError = false,
  onRetry,
  isDemo = false,
}: CircuitLogSectionProps) {
  const [visibleCount, setVisibleCount] = useState(INITIAL_VISIBLE_COUNT);
  const [autoStream, setAutoStream] = useState(false);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [sortDropdownOpen, setSortDropdownOpen] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>('date');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');

  const listboxId = useId();
  const sortListboxId = useId();
  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const sortDropdownRef = useRef<HTMLDivElement | null>(null);
  const sortTriggerRef = useRef<HTMLButtonElement | null>(null);
  const sortOptionRefs = useRef<(HTMLButtonElement | null)[]>([]);
  const loadMoreSentinelRef = useRef<HTMLDivElement | null>(null);

  const yearOptions = useMemo(
    () => (years.length > 1 ? ['ALL', ...years] : [...years]),
    [years]
  );

  useEffect(() => {
    optionRefs.current.length = yearOptions.length;
  }, [yearOptions.length]);

  useEffect(() => {
    setVisibleCount(INITIAL_VISIBLE_COUNT);
    setAutoStream(false);
  }, [resetKey ?? selectedYear]);

  // Focus the currently selected year option when opening the dropdown for smooth keyboard navigation
  useEffect(() => {
    if (!dropdownOpen) return;
    const activeIdx = Math.max(0, yearOptions.indexOf(selectedYear));
    const raf = window.requestAnimationFrame(() => {
      optionRefs.current[activeIdx]?.focus();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [dropdownOpen, selectedYear, yearOptions]);

  useEffect(() => {
    if (!dropdownOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setDropdownOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setDropdownOpen(false);
        triggerRef.current?.focus();
        return;
      }
      if (e.key === 'Tab') {
        setDropdownOpen(false);
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        const activeIdx = optionRefs.current.findIndex((el) => el === document.activeElement);
        const count = yearOptions.length;
        if (count === 0) return;
        let nextIdx = activeIdx;
        if (e.key === 'Home') nextIdx = 0;
        else if (e.key === 'End') nextIdx = count - 1;
        else if (e.key === 'ArrowDown') nextIdx = activeIdx < 0 ? 0 : (activeIdx + 1) % count;
        else if (e.key === 'ArrowUp') nextIdx = activeIdx < 0 ? count - 1 : (activeIdx - 1 + count) % count;
        optionRefs.current[nextIdx]?.focus();
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [dropdownOpen, yearOptions.length]);

  // Focus the currently active sort option when opening the mobile sort dropdown
  useEffect(() => {
    if (!sortDropdownOpen) return;
    const activeIdx = Math.max(
      0,
      SORT_OPTIONS.findIndex((opt) => opt.key === sortKey)
    );
    const raf = window.requestAnimationFrame(() => {
      sortOptionRefs.current[activeIdx]?.focus();
    });
    return () => window.cancelAnimationFrame(raf);
  }, [sortDropdownOpen, sortKey]);

  useEffect(() => {
    if (!sortDropdownOpen) return;
    const handlePointerDown = (e: PointerEvent) => {
      if (sortDropdownRef.current && !sortDropdownRef.current.contains(e.target as Node)) {
        setSortDropdownOpen(false);
      }
    };
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setSortDropdownOpen(false);
        sortTriggerRef.current?.focus();
        return;
      }
      if (e.key === 'Tab') {
        setSortDropdownOpen(false);
        return;
      }
      if (e.key === 'ArrowDown' || e.key === 'ArrowUp' || e.key === 'Home' || e.key === 'End') {
        e.preventDefault();
        const activeIdx = sortOptionRefs.current.findIndex((el) => el === document.activeElement);
        const count = SORT_OPTIONS.length;
        let nextIdx = activeIdx;
        if (e.key === 'Home') nextIdx = 0;
        else if (e.key === 'End') nextIdx = count - 1;
        else if (e.key === 'ArrowDown') nextIdx = activeIdx < 0 ? 0 : (activeIdx + 1) % count;
        else if (e.key === 'ArrowUp') nextIdx = activeIdx < 0 ? count - 1 : (activeIdx - 1 + count) % count;
        sortOptionRefs.current[nextIdx]?.focus();
      }
    };
    const handleResize = () => {
      if (window.innerWidth >= 1100) {
        setSortDropdownOpen(false);
      }
    };
    document.addEventListener('pointerdown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    window.addEventListener('resize', handleResize, { passive: true });
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
      window.removeEventListener('resize', handleResize);
    };
  }, [sortDropdownOpen]);

  const handleSort = useCallback((key: SortKey) => {
    startTransition(() => {
      setSortKey((prevKey) => {
        if (prevKey === key) {
          setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
          return prevKey;
        }
        setSortDir(key === 'pace' ? 'asc' : 'desc');
        return key;
      });
    });
  }, []);

  const sortedRuns = useMemo(() => {
    if (runs.length <= 1) return runs;
    if (sortKey === 'date' && isDescendingByStartedAt(runs)) {
      return sortDir === 'desc' ? runs : [...runs].reverse();
    }
    return [...runs].sort((a, b) => {
      switch (sortKey) {
        case 'date': {
          const diff = a.startedAt < b.startedAt ? -1 : a.startedAt > b.startedAt ? 1 : 0;
          return sortDir === 'desc' ? -diff : diff;
        }
        case 'distance':
          return compareNullableNumber(a.distanceKm, b.distanceKm, sortDir);
        case 'pace':
          return compareNullableNumber(
            a.paceSecPerKm > 0 ? a.paceSecPerKm : undefined,
            b.paceSecPerKm > 0 ? b.paceSecPerKm : undefined,
            sortDir
          );
        case 'duration':
          return compareNullableNumber(a.durationSec, b.durationSec, sortDir);
        case 'hr':
          return compareNullableNumber(a.avgHr, b.avgHr, sortDir);
        case 'cadence':
          return compareNullableNumber(a.cadence, b.cadence, sortDir);
        case 'elevation':
          return compareNullableNumber(a.elevationGainM, b.elevationGainM, sortDir);
      }
    });
  }, [runs, sortKey, sortDir]);

  const shown = useMemo(
    () => (visibleCount >= sortedRuns.length ? sortedRuns : sortedRuns.slice(0, visibleCount)),
    [sortedRuns, visibleCount]
  );

  const hasMore = shown.length < sortedRuns.length;

  // Once the visitor taps "加载更多" once, IntersectionObserver smoothly streams subsequent batches on scroll
  useEffect(() => {
    if (!autoStream || !hasMore || typeof IntersectionObserver === 'undefined') return;
    const el = loadMoreSentinelRef.current;
    if (!el) return;
    const io = new IntersectionObserver(
      (entries) => {
        if (entries[0]?.isIntersecting) {
          startTransition(() => {
            setVisibleCount((n) => Math.min(sortedRuns.length, n + LOAD_MORE_BATCH));
          });
        }
      },
      { rootMargin: '360px 0px' }
    );
    io.observe(el);
    return () => io.disconnect();
  }, [autoStream, hasMore, sortedRuns.length, shown.length]);

  const handleLoadMore = useCallback(() => {
    setAutoStream(true);
    startTransition(() => {
      setVisibleCount((n) => Math.min(sortedRuns.length, n + LOAD_MORE_BATCH));
    });
  }, [sortedRuns.length]);

  const renderSortHeader = (
    key: SortKey,
    label: string,
    align: 'left' | 'right' = 'right'
  ) => {
    const active = sortKey === key;
    const Icon = sortDir === 'desc' ? ArrowDown : ArrowUp;
    const stateLabel = active ? (sortDir === 'desc' ? '当前降序' : '当前升序') : '点击排序';
    return (
      <button
        type="button"
        aria-pressed={active}
        aria-label={`按${label}排序，${stateLabel}`}
        onClick={() => handleSort(key)}
        className={`-my-2 py-2 px-1 -mx-1 rounded-[3px] inline-flex items-center gap-1 text-xs font-cjk font-medium cursor-pointer transition-[scale,color] duration-150 ease-[var(--ease-out)] motion-reduce:transition-none motion-reduce:active:scale-100 hover:text-[var(--ink)] active:scale-[0.97] ${
          align === 'right' ? 'justify-end ml-auto' : 'justify-start'
        }`}
        style={{ color: active ? 'var(--ink)' : 'var(--ink-secondary)' }}
      >
        <span>{label}</span>
        {active && <Icon className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
      </button>
    );
  };

  const activeSortLabel =
    SORT_OPTIONS.find((opt) => opt.key === sortKey)?.label ?? '日期';
  const ActiveSortDirIcon = sortDir === 'desc' ? ArrowDown : ArrowUp;
  const isCustomSort = sortKey !== 'date' || sortDir !== 'desc';

  return (
    <section
      id="run-archive"
      className="w-full px-4 sm:px-6 pb-8 scroll-mt-[calc(4rem+env(safe-area-inset-top,0px))]"
    >
      <div
        className="mx-auto w-full max-sm:max-w-[460px] sm:max-[1100px]:max-w-[680px] min-[1100px]:max-w-[1060px] rounded-[5px] border"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--line)',
          boxShadow: 'var(--plate-shadow)',
        }}
      >
        {/* Clean single-row Header + Compact Mobile Sort + Exact-Width Year Dropdown */}
        <div
          className="relative z-20 px-4 py-4 sm:max-[1100px]:px-6 min-[1100px]:px-7 sm:py-5 border-b flex items-center justify-between gap-2.5 sm:gap-3 rounded-t-[5px]"
          style={{ borderColor: 'var(--line)' }}
        >
          <div className="flex flex-wrap items-baseline gap-x-2.5 gap-y-1 min-w-0">
            <h2 className="text-lg sm:text-xl font-cjk font-bold m-0 whitespace-nowrap">
              跑步记录
            </h2>
            <span className="text-xs font-cjk whitespace-nowrap" style={{ color: 'var(--ink-muted)' }}>
              <span className="font-din">{sortedRuns.length}</span> 条记录
            </span>
            {isDemo && (
              <span
                className="text-[11px] font-cjk px-1.5 py-0.5 rounded-[3px] whitespace-nowrap"
                style={{ backgroundColor: 'var(--iris-soft)', color: 'var(--iris)' }}
              >
                示例数据
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
            {/* Compact Mobile & Tablet Sort Dropdown (< 1100px where the 8-col sort header is hidden) */}
            <div ref={sortDropdownRef} className="relative min-[1100px]:hidden w-[86px] sm:w-[94px] shrink-0">
              <button
                ref={sortTriggerRef}
                type="button"
                aria-haspopup="listbox"
                aria-expanded={sortDropdownOpen}
                aria-controls={sortDropdownOpen ? sortListboxId : undefined}
                aria-label={`排序方式：按${activeSortLabel}${sortDir === 'desc' ? '降序' : '升序'}`}
                onClick={() => {
                  setDropdownOpen(false);
                  setSortDropdownOpen((open) => !open);
                }}
                onKeyDown={(e) => {
                  if (!sortDropdownOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
                    e.preventDefault();
                    setDropdownOpen(false);
                    setSortDropdownOpen(true);
                  }
                }}
                className="w-full min-h-[44px] px-2.5 rounded-[4px] border flex items-center justify-between gap-1 text-xs font-cjk font-semibold cursor-pointer transition-[scale,background-color,border-color] duration-150 ease-[var(--ease-out)] motion-reduce:transition-none motion-reduce:active:scale-100 hover:bg-[var(--surface-hover)] active:scale-[0.97]"
                style={{
                  backgroundColor: 'var(--surface-subtle)',
                  borderColor: sortDropdownOpen ? 'var(--iris)' : 'var(--line-strong)',
                  color: 'var(--ink)',
                }}
              >
                <span className="inline-flex items-center gap-1 whitespace-nowrap">
                  <span>{activeSortLabel}</span>
                  <ActiveSortDirIcon
                    aria-hidden="true"
                    className="w-3 h-3 shrink-0"
                    style={{ color: isCustomSort ? 'var(--iris)' : 'var(--ink-secondary)' }}
                  />
                </span>
                <ChevronDown
                  aria-hidden="true"
                  className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ease-[var(--ease-out)] motion-reduce:transition-none ${
                    sortDropdownOpen ? 'rotate-180' : ''
                  }`}
                  style={{ color: 'var(--ink-secondary)' }}
                />
              </button>

              {sortDropdownOpen && (
                <div
                  id={sortListboxId}
                  role="listbox"
                  aria-label="选择排序方式"
                  className="popover-menu absolute right-0 top-[calc(100%+3px)] w-[132px] z-30 p-0.5 rounded-[4px] border flex flex-col"
                  style={{
                    backgroundColor: 'var(--surface)',
                    borderColor: 'var(--line-strong)',
                    boxShadow: 'var(--plate-shadow)',
                  }}
                >
                  {SORT_OPTIONS.map((opt, idx) => {
                    const active = sortKey === opt.key;
                    return (
                      <button
                        key={opt.key}
                        ref={(el) => {
                          sortOptionRefs.current[idx] = el;
                        }}
                        type="button"
                        role="option"
                        tabIndex={active ? 0 : -1}
                        aria-selected={active}
                        onClick={() => {
                          handleSort(opt.key);
                          setSortDropdownOpen(false);
                          sortTriggerRef.current?.focus();
                        }}
                        className={`w-full min-h-[44px] px-2.5 rounded-[3px] flex items-center justify-between text-xs font-cjk font-semibold cursor-pointer transition-[background-color,color] duration-150 motion-reduce:transition-none focus-visible:-outline-offset-2 ${
                          active
                            ? 'focus-visible:outline-[var(--on-iris)]'
                            : 'hover:bg-[var(--surface-hover)]'
                        }`}
                        style={{
                          backgroundColor: active ? 'var(--iris-bright)' : 'transparent',
                          color: active ? 'var(--on-iris)' : 'var(--ink)',
                        }}
                      >
                        <span>{opt.label}</span>
                        {active && (
                          <span className="inline-flex items-center gap-0.5 text-[11px] font-medium opacity-95">
                            <span>{sortDir === 'desc' ? '降序' : '升序'}</span>
                            <ActiveSortDirIcon className="w-3 h-3 shrink-0" aria-hidden="true" />
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Compact Year Dropdown: menu width matches trigger width, >=44px mobile touch height */}
            <div ref={dropdownRef} className="relative w-[78px] sm:w-[88px] shrink-0">
              <button
                ref={triggerRef}
                type="button"
                aria-haspopup="listbox"
                aria-expanded={dropdownOpen}
                aria-controls={dropdownOpen ? listboxId : undefined}
                aria-label="按年份筛选活动"
                onClick={() => {
                  setSortDropdownOpen(false);
                  setDropdownOpen((open) => !open);
                }}
                onKeyDown={(e) => {
                  if (!dropdownOpen && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
                    e.preventDefault();
                    setSortDropdownOpen(false);
                    setDropdownOpen(true);
                  }
                }}
                className="w-full max-[1100px]:min-h-[44px] min-[1100px]:min-h-[36px] px-2.5 rounded-[4px] border flex items-center justify-between gap-1.5 text-xs font-semibold cursor-pointer transition-[scale,background-color,border-color] duration-150 ease-[var(--ease-out)] motion-reduce:transition-none motion-reduce:active:scale-100 hover:bg-[var(--surface-hover)] active:scale-[0.97]"
                style={{
                  backgroundColor: 'var(--surface-subtle)',
                  borderColor: dropdownOpen ? 'var(--iris)' : 'var(--line-strong)',
                  color: 'var(--ink)',
                }}
              >
                <span className={selectedYear === 'ALL' ? 'font-cjk' : 'font-din'}>
                  {selectedYear === 'ALL' ? '全部' : selectedYear}
                </span>
                <ChevronDown
                  aria-hidden="true"
                  className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ease-[var(--ease-out)] motion-reduce:transition-none ${
                    dropdownOpen ? 'rotate-180' : ''
                  }`}
                  style={{ color: 'var(--ink-secondary)' }}
                />
              </button>

              {dropdownOpen && (
                <div
                  id={listboxId}
                  role="listbox"
                  aria-label="选择年份"
                  className="popover-menu absolute right-0 top-[calc(100%+3px)] min-w-full w-full z-30 p-0.5 rounded-[4px] border flex flex-col"
                  style={{
                    backgroundColor: 'var(--surface)',
                    borderColor: 'var(--line-strong)',
                    boxShadow: 'var(--plate-shadow)',
                  }}
                >
                  {yearOptions.map((yr, idx) => {
                    const active = selectedYear === yr;
                    return (
                      <button
                        key={yr}
                        ref={(el) => {
                          optionRefs.current[idx] = el;
                        }}
                        type="button"
                        role="option"
                        tabIndex={active ? 0 : -1}
                        aria-selected={active}
                        onClick={() => {
                          onYearChange(yr);
                          setDropdownOpen(false);
                          triggerRef.current?.focus();
                        }}
                        className={`w-full max-[1100px]:min-h-[44px] min-[1100px]:min-h-[34px] px-2 rounded-[3px] flex items-center justify-between text-xs font-semibold cursor-pointer transition-[background-color,color] duration-150 motion-reduce:transition-none focus-visible:-outline-offset-2 ${
                          active
                            ? 'focus-visible:outline-[var(--on-iris)]'
                            : 'hover:bg-[var(--surface-hover)]'
                        }`}
                        style={{
                          backgroundColor: active ? 'var(--iris-bright)' : 'transparent',
                          color: active ? 'var(--on-iris)' : 'var(--ink)',
                        }}
                      >
                        <span className={yr === 'ALL' ? 'font-cjk' : 'font-din'}>
                          {yr === 'ALL' ? '全部' : yr}
                        </span>
                        {active && <Check className="w-3 h-3 shrink-0" aria-hidden="true" />}
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          </div>
        </div>

        {/* Desktop 8-Column Header (≥1100px where full 1060px table fits without cramping) */}
        <div
          className="hidden min-[1100px]:grid grid-cols-[148px_minmax(0,1fr)_96px_74px_82px_66px_66px_66px] gap-4 items-center px-7 py-3.5 border-b"
          style={{
            borderColor: 'var(--line)',
            color: 'var(--ink-secondary)',
          }}
        >
          <div className="flex items-center">{renderSortHeader('date', '日期 / 时间', 'left')}</div>
          <div className="text-xs font-cjk font-medium">活动</div>
          <div className="flex justify-end">{renderSortHeader('distance', '距离')}</div>
          <div className="flex justify-end">{renderSortHeader('pace', '配速')}</div>
          <div className="flex justify-end">{renderSortHeader('duration', '用时')}</div>
          <div className="flex justify-end">{renderSortHeader('hr', '心率')}</div>
          <div className="flex justify-end">{renderSortHeader('cadence', '步频')}</div>
          <div className="flex justify-end">{renderSortHeader('elevation', '爬升')}</div>
        </div>

        {/* Loading Placeholders, Error Recovery, Empty State, or Memoized Run Rows */}
        {isLoading ? (
          LOADING_SKELETON_ROWS
        ) : hasError ? (
          <div role="alert" className="px-6 py-12 text-center flex flex-col items-center gap-3.5">
            <p className="text-sm font-cjk m-0" style={{ color: 'var(--ink-secondary)' }}>
              跑步数据加载失败，请检查网络后重试。
            </p>
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="min-h-[44px] min-[1100px]:min-h-[36px] px-4 rounded-[4px] border inline-flex items-center justify-center text-xs font-cjk font-semibold cursor-pointer transition-[scale,background-color,border-color] duration-150 ease-[var(--ease-out)] motion-reduce:transition-none motion-reduce:active:scale-100 hover:bg-[var(--surface-hover)] active:scale-[0.97]"
                style={{
                  backgroundColor: 'var(--surface-subtle)',
                  borderColor: 'var(--line-strong)',
                  color: 'var(--ink)',
                }}
              >
                重新加载
              </button>
            )}
          </div>
        ) : shown.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-cjk m-0" style={{ color: 'var(--ink-secondary)' }}>
              当前年份暂无跑步记录。
            </p>
          </div>
        ) : (
          <div className="divide-y rounded-b-[5px] overflow-hidden" style={{ borderColor: 'var(--line)' }}>
            {shown.map((run) => (
              <ArchiveRunRow key={run.id} run={run} />
            ))}
          </div>
        )}

        {hasMore && (
          <div
            ref={loadMoreSentinelRef}
            className="p-5 text-center border-t"
            style={{ borderColor: 'var(--line)' }}
          >
            <button
              type="button"
              onClick={handleLoadMore}
              className="min-h-[44px] px-5 rounded-[4px] border inline-flex items-center justify-center gap-2 text-xs font-cjk font-semibold cursor-pointer transition-[scale,background-color] duration-150 ease-[var(--ease-out)] motion-reduce:transition-none motion-reduce:active:scale-100 hover:bg-[var(--surface-hover)] active:scale-[0.97]"
              style={{
                borderColor: 'var(--line-strong)',
                color: 'var(--ink)',
              }}
            >
              <span>加载更多</span>
              <span className="font-din font-medium" style={{ color: 'var(--ink-muted)' }}>
                {shown.length} / {sortedRuns.length}
              </span>
            </button>
          </div>
        )}
      </div>
    </section>
  );
});
