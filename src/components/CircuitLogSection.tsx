import { useEffect, useMemo, useRef, useState } from 'react';
import { ArrowDown, ArrowUp, Check, ChevronDown } from 'lucide-react';
import type { RunActivity, ThemeMode } from '../types/run';
import {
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
  onYearChange: (year: string) => void;
  runs: RunActivity[];
  isLoading?: boolean;
  theme: ThemeMode;
}

type SortKey = 'date' | 'distance' | 'pace' | 'duration' | 'hr' | 'cadence' | 'elevation';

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

const RUN_TYPE_ZH: Record<NonNullable<RunActivity['runType']>, string> = {
  easy: '轻松跑',
  tempo: '节奏跑',
  interval: '间歇跑',
  long: '长距离',
  race: '比赛',
  trail: '越野跑',
};

function inferRunTypeLabel(run: RunActivity): string {
  if (run.runType && RUN_TYPE_ZH[run.runType]) return RUN_TYPE_ZH[run.runType];
  if (run.distanceKm >= 41.5) return '全马';
  if (run.distanceKm >= 20.8 && run.distanceKm <= 22.5) return '半马';
  if (run.distanceKm >= 16) return '长距离';
  if (run.paceSecPerKm <= 268) return '间歇跑';
  if (run.paceSecPerKm <= 284) return '节奏跑';
  return '轻松跑';
}

export function CircuitLogSection({
  years,
  selectedYear,
  onYearChange,
  runs,
  isLoading = false,
  theme,
}: CircuitLogSectionProps) {
  const [visibleCount, setVisibleCount] = useState(12);
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [sortKey, setSortKey] = useState<SortKey>('date');
  const [sortDir, setSortDir] = useState<'desc' | 'asc'>('desc');

  const dropdownRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const optionRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const yearOptions = useMemo(
    () => (years.length > 1 ? ['ALL', ...years] : [...years]),
    [years]
  );

  useEffect(() => {
    setVisibleCount(12);
  }, [runs]);

  useEffect(() => {
    if (!dropdownOpen) return;
    const handlePointerDown = (e: MouseEvent) => {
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
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [dropdownOpen, yearOptions.length]);

  const handleSort = (key: SortKey) => {
    if (sortKey === key) {
      setSortDir((d) => (d === 'desc' ? 'asc' : 'desc'));
    } else {
      setSortKey(key);
      setSortDir(key === 'pace' ? 'asc' : 'desc');
    }
  };

  const sortedRuns = useMemo(() => {
    return [...runs].sort((a, b) => {
      switch (sortKey) {
        case 'date': {
          const diff = a.startedAt.localeCompare(b.startedAt);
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

  const shown = useMemo(() => sortedRuns.slice(0, visibleCount), [sortedRuns, visibleCount]);
  const routeSvgById = useMemo(() => {
    const map = new Map<string, string>();
    for (const run of shown) {
      map.set(run.id, projectGpsToSvgPath(run.gpsPoints, 46, 32, 5).d);
    }
    return map;
  }, [shown]);
  const strokeColor = theme === 'dark' ? '#7c85f2' : '#525bce';

  const renderSortHeader = (
    key: SortKey,
    label: string,
    align: 'left' | 'right' = 'right'
  ) => {
    const active = sortKey === key;
    const Icon = sortDir === 'desc' ? ArrowDown : ArrowUp;
    return (
      <button
        type="button"
        onClick={() => handleSort(key)}
        className={`inline-flex items-center gap-1 text-xs font-cjk font-medium cursor-pointer transition-colors hover:text-[var(--ink)] ${
          align === 'right' ? 'justify-end ml-auto' : 'justify-start'
        }`}
        style={{ color: active ? 'var(--ink)' : 'var(--ink-secondary)' }}
      >
        <span>{label}</span>
        {active && <Icon className="w-3.5 h-3.5 shrink-0" />}
      </button>
    );
  };

  return (
    <section id="run-archive" className="w-full px-4 sm:px-6 pb-8">
      <div
        className="mx-auto w-full max-[639px]:max-w-[460px] sm:max-[1099px]:max-w-[680px] min-[1100px]:max-w-[1060px] rounded-[5px] border"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--line)',
          boxShadow: 'var(--plate-shadow)',
        }}
      >
        {/* Clean single-row Header + Exact-Width Year Dropdown */}
        <div
          className="relative z-20 px-4 py-4 sm:max-[1099px]:px-6 min-[1100px]:px-7 sm:py-5 border-b flex items-center justify-between gap-3 rounded-t-[5px]"
          style={{ borderColor: 'var(--line)' }}
        >
          <div className="flex flex-wrap items-baseline gap-3 min-w-0">
            <h2 className="text-lg sm:text-xl font-cjk font-bold m-0">
              跑步记录
            </h2>
            <span className="text-xs font-cjk" style={{ color: 'var(--ink-muted)' }}>
              <span className="font-din">{sortedRuns.length}</span> 条记录
            </span>
          </div>

          {/* Compact Year Dropdown: menu width matches trigger width exactly */}
          <div ref={dropdownRef} className="relative w-[88px] shrink-0">
            <button
              ref={triggerRef}
              type="button"
              aria-haspopup="listbox"
              aria-expanded={dropdownOpen}
              aria-label="按年份筛选活动"
              onClick={() => setDropdownOpen((open) => !open)}
              className="w-full min-h-[32px] px-2.5 rounded-[4px] border flex items-center justify-between gap-1.5 text-xs font-semibold cursor-pointer transition-[transform,background-color,border-color] duration-150 ease-[var(--ease-out)] hover:bg-[var(--surface-hover)] active:scale-[0.97]"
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
                className={`w-3.5 h-3.5 shrink-0 transition-transform duration-150 ease-[var(--ease-out)] ${
                  dropdownOpen ? 'rotate-180' : ''
                }`}
                style={{ color: 'var(--ink-secondary)' }}
              />
            </button>

            {dropdownOpen && (
              <div
                role="listbox"
                aria-label="选择年份"
                className="popover-menu absolute left-0 top-[calc(100%+3px)] w-full z-30 p-0.5 rounded-[4px] border flex flex-col"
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
                      aria-selected={active}
                      onClick={() => {
                        onYearChange(yr);
                        setDropdownOpen(false);
                        triggerRef.current?.focus();
                      }}
                      className={`w-full min-h-[28px] px-2 rounded-[3px] flex items-center justify-between text-xs font-semibold cursor-pointer transition-[background-color,color] duration-150 ${
                        active ? '' : 'hover:bg-[var(--surface-hover)]'
                      }`}
                      style={{
                        backgroundColor: active ? 'var(--iris-bright)' : 'transparent',
                        color: active ? '#ffffff' : 'var(--ink)',
                      }}
                    >
                      <span className={yr === 'ALL' ? 'font-cjk' : 'font-din'}>
                        {yr === 'ALL' ? '全部' : yr}
                      </span>
                      {active && <Check className="w-3 h-3 shrink-0" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>

        {/* Desktop 8-Column Header (≥1100px where full 1060px table fits without cramping) */}
        <div
          role="row"
          className="hidden min-[1100px]:grid grid-cols-[148px_minmax(0,1fr)_96px_74px_82px_66px_66px_66px] gap-4 items-center px-7 py-3.5 border-b"
          style={{
            borderColor: 'var(--line)',
            color: 'var(--ink-secondary)',
          }}
        >
          <div
            role="columnheader"
            aria-sort={sortKey === 'date' ? (sortDir === 'desc' ? 'descending' : 'ascending') : 'none'}
            className="flex items-center"
          >
            {renderSortHeader('date', '日期 / 时间', 'left')}
          </div>
          <div role="columnheader" className="text-xs font-cjk font-medium">
            活动
          </div>
          <div
            role="columnheader"
            aria-sort={sortKey === 'distance' ? (sortDir === 'desc' ? 'descending' : 'ascending') : 'none'}
            className="flex justify-end"
          >
            {renderSortHeader('distance', '距离')}
          </div>
          <div
            role="columnheader"
            aria-sort={sortKey === 'pace' ? (sortDir === 'desc' ? 'descending' : 'ascending') : 'none'}
            className="flex justify-end"
          >
            {renderSortHeader('pace', '配速')}
          </div>
          <div
            role="columnheader"
            aria-sort={sortKey === 'duration' ? (sortDir === 'desc' ? 'descending' : 'ascending') : 'none'}
            className="flex justify-end"
          >
            {renderSortHeader('duration', '用时')}
          </div>
          <div
            role="columnheader"
            aria-sort={sortKey === 'hr' ? (sortDir === 'desc' ? 'descending' : 'ascending') : 'none'}
            className="flex justify-end"
          >
            {renderSortHeader('hr', '心率')}
          </div>
          <div
            role="columnheader"
            aria-sort={sortKey === 'cadence' ? (sortDir === 'desc' ? 'descending' : 'ascending') : 'none'}
            className="flex justify-end"
          >
            {renderSortHeader('cadence', '步频')}
          </div>
          <div
            role="columnheader"
            aria-sort={sortKey === 'elevation' ? (sortDir === 'desc' ? 'descending' : 'ascending') : 'none'}
            className="flex justify-end"
          >
            {renderSortHeader('elevation', '爬升')}
          </div>
        </div>

        {/* Loading Placeholders, Empty State, or Run Rows */}
        {isLoading ? (
          <div
            className="divide-y rounded-b-[5px] overflow-hidden"
            style={{ borderColor: 'var(--line)' }}
            aria-busy="true"
            aria-label="正在加载跑步记录"
          >
            {Array.from({ length: 4 }).map((_, idx) => (
              <div
                key={idx}
                className="px-4 sm:px-6 min-[1100px]:px-7 py-4 flex items-center gap-4"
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
        ) : shown.length === 0 ? (
          <div className="px-6 py-14 text-center">
            <p className="text-sm font-cjk m-0" style={{ color: 'var(--ink-secondary)' }}>
              当前年份暂无跑步记录。
            </p>
          </div>
        ) : (
          <div className="divide-y rounded-b-[5px] overflow-hidden" style={{ borderColor: 'var(--line)' }}>
            {shown.map((run) => {
              const svgPath = routeSvgById.get(run.id) ?? '';
              const dateDot = run.date.replace(/-/g, '.');
              const weekday = formatWeekdayZh(run.date);
              const timeOfDay = formatTimeOfDay(run.startedAt);
              const typeLabel = inferRunTypeLabel(run);
              const shortLoc = run.location.split(' · ')[0].trim();

              return (
                <div
                  key={run.id}
                  className="transition-colors hover:bg-[var(--surface-hover)]"
                >
                  {/* Desktop Row */}
                  <div className="hidden min-[1100px]:grid grid-cols-[148px_minmax(0,1fr)_96px_74px_82px_66px_66px_66px] gap-4 items-center px-7 py-4">
                    {/* Col 1: Date / Time */}
                    <div className="min-w-0">
                      <div className="font-din text-sm font-bold leading-snug" style={{ color: 'var(--ink)' }}>
                        {dateDot}
                      </div>
                      <div className="mt-0.5 text-xs leading-snug" style={{ color: 'var(--ink-muted)' }}>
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
                              stroke={strokeColor}
                              strokeWidth="2"
                              strokeLinecap="round"
                              strokeLinejoin="round"
                            />
                          ) : (
                            <line
                              x1="10"
                              y1="16"
                              x2="36"
                              y2="16"
                              stroke={strokeColor}
                              strokeWidth="1.8"
                              strokeDasharray="3 3"
                              strokeLinecap="round"
                              opacity="0.45"
                            />
                          )}
                        </svg>
                      </div>

                      <div className="min-w-0">
                        <div className="text-sm font-cjk font-bold truncate leading-snug" style={{ color: 'var(--ink)' }}>
                          {run.title}
                        </div>
                        <div className="mt-1 flex items-center gap-1.5 text-xs font-cjk truncate" style={{ color: 'var(--ink-muted)' }}>
                          <span
                            className="w-1.5 h-1.5 rounded-full shrink-0"
                            style={{ backgroundColor: 'var(--ink-muted)', opacity: 0.7 }}
                            aria-hidden="true"
                          />
                          <span className="truncate">
                            {typeLabel} · {shortLoc}
                          </span>
                        </div>
                      </div>
                    </div>

                    {/* Col 3: Distance */}
                    <div className="text-right font-din text-sm font-bold" style={{ color: 'var(--ink)' }}>
                      {formatDistance(run.distanceKm, 2)} km
                    </div>

                    {/* Col 4: Pace */}
                    <div className="text-right font-din text-sm font-medium" style={{ color: 'var(--ink)' }}>
                      {formatPace(run.paceSecPerKm)}
                    </div>

                    {/* Col 5: Duration */}
                    <div className="text-right font-din text-sm" style={{ color: 'var(--ink-secondary)' }}>
                      {formatDurationClock(run.durationSec)}
                    </div>

                    {/* Col 6: Heart Rate */}
                    <div className="text-right font-din text-sm font-medium" style={{ color: 'var(--ink)' }}>
                      {run.avgHr ?? '—'}
                    </div>

                    {/* Col 7: Cadence */}
                    <div className="text-right font-din text-sm font-medium" style={{ color: 'var(--ink)' }}>
                      {run.cadence ?? '—'}
                    </div>

                    {/* Col 8: Elevation */}
                    <div className="text-right font-din text-sm" style={{ color: 'var(--ink-secondary)' }}>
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
                            stroke={strokeColor}
                            strokeWidth="2"
                            strokeLinecap="round"
                            strokeLinejoin="round"
                          />
                        ) : (
                          <line
                            x1="10"
                            y1="16"
                            x2="36"
                            y2="16"
                            stroke={strokeColor}
                            strokeWidth="1.8"
                            strokeDasharray="3 3"
                            strokeLinecap="round"
                            opacity="0.45"
                          />
                        )}
                      </svg>
                    </div>

                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline justify-between gap-2">
                        <span className="text-sm font-cjk font-bold truncate" style={{ color: 'var(--ink)' }}>
                          {run.title}
                        </span>
                        <span className="font-din text-sm font-bold shrink-0" style={{ color: 'var(--ink)' }}>
                          {formatDistance(run.distanceKm, 2)} km
                        </span>
                      </div>

                      <div className="mt-1 flex items-center justify-between gap-2 text-xs">
                        <span className="truncate" style={{ color: 'var(--ink-muted)' }}>
                          <span className="font-din">{dateDot}</span>{' '}
                          <span className="font-din">{timeOfDay}</span>
                          <span className="mx-1">·</span>
                          <span className="font-cjk">{typeLabel}</span>
                        </span>
                        <span className="font-din shrink-0 font-medium" style={{ color: 'var(--ink-secondary)' }}>
                          {formatPace(run.paceSecPerKm)}
                          <span className="mx-1.5 opacity-50">·</span>
                          {formatDurationClock(run.durationSec)}
                        </span>
                      </div>

                      <div
                        className="mt-0.5 flex items-center gap-3 text-[11px] font-din"
                        style={{ color: 'var(--ink-muted)' }}
                      >
                        {run.avgHr && <span>HR {run.avgHr}</span>}
                        {run.cadence && <span>{run.cadence} spm</span>}
                        {run.elevationGainM !== undefined && <span>+{run.elevationGainM}m</span>}
                      </div>
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        )}

        {shown.length < sortedRuns.length && (
          <div className="p-5 text-center border-t" style={{ borderColor: 'var(--line)' }}>
            <button
              type="button"
              onClick={() => setVisibleCount((n) => n + 15)}
              className="min-h-[42px] px-5 rounded-[4px] border text-xs font-cjk font-semibold cursor-pointer transition-[transform,background-color] duration-150 ease-[var(--ease-out)] hover:bg-[var(--surface-hover)] active:scale-[0.97]"
              style={{
                borderColor: 'var(--line-strong)',
                color: 'var(--ink)',
              }}
            >
              加载更多
            </button>
          </div>
        )}
      </div>
    </section>
  );
}
