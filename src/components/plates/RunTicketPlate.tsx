import { lazy, memo, Suspense } from 'react';
import { Footprints, Heart, MoreHorizontal, Mountain } from 'lucide-react';

const RealStreetMap = lazy(() =>
  import('../RealStreetMap').then((m) => ({ default: m.RealStreetMap }))
);
import { formatDistance, formatDurationClock, formatPace } from '../../utils/format';
import type { RunActivity, ThemeMode } from '../../types/run';
import type { SeasonStats } from '../../utils/storyInsights';

interface RunTicketPlateProps {
  plateRef: (el: HTMLDivElement | null) => void;
  theme: ThemeMode;
  isCompactViewport: boolean;
  mapRuns: RunActivity[];
  displayRun: RunActivity | null;
  isLoading: boolean;
  stats: SeasonStats;
  recentRuns: RunActivity[];
  onSelectRecentRun: (run: RunActivity) => void;
  onOpenRunDetail?: (run: RunActivity) => void;
  onPrefetchRun?: (runId: string) => void;
  scrollToArchive: () => void;
  displayRunType: string;
  displayRunCity: string;
}

export const RunTicketPlate = memo(function RunTicketPlate({
  plateRef,
  theme,
  isCompactViewport,
  mapRuns,
  displayRun,
  isLoading,
  stats,
  recentRuns,
  onSelectRecentRun,
  onOpenRunDetail,
  onPrefetchRun,
  scrollToArchive,
  displayRunType,
  displayRunCity,
}: RunTicketPlateProps) {
  return (
          <div
            ref={plateRef}
            className="order-2 col-span-2 sm:order-4 sm:col-span-2 min-[1100px]:order-none min-[1100px]:absolute min-[1100px]:left-[308px] min-[1100px]:top-[410px] min-[1100px]:w-[736px] min-[1100px]:h-[176px] relative"
          >
            {/* Inner card uses normal border + shadow (no outer filter:drop-shadow / clip-path)
                so iOS Safari never caches a stale light-mode or skeleton GPU bitmap across theme
                toggles, async loading transitions, or scrolling. */}
            <div
              style={{
                backgroundColor: 'var(--surface)',
                borderColor: 'var(--line)',
                boxShadow: 'var(--plate-shadow)',
              }}
              className="relative w-full h-full rounded-[4px] border overflow-hidden grid grid-cols-1 sm:grid-cols-12"
            >
              {/* Mobile (<640px): Tip-to-tip Horizontal Perforated Periwinkle Tear Seam connecting left & right V-notches */}
              <div
                className="sm:hidden pointer-events-none absolute left-[10px] right-[10px] top-[203px] -translate-y-1/2 z-30 border-t-[1.5px] border-dashed"
                style={{ borderColor: 'var(--iris)' }}
                aria-hidden="true"
              />

              {/* Tablet/Desktop (≥640px): Tip-to-tip Vertical Perforated Periwinkle Tear Seam connecting top & bottom V-notches */}
              <div
                className="hidden sm:block pointer-events-none absolute left-1/2 -translate-x-1/2 top-[13px] bottom-[13px] z-30 border-l-[1.5px] border-dashed"
                style={{ borderColor: 'var(--iris)' }}
                aria-hidden="true"
              />

              {/* Left Half: Full-Bleed Architectural Street Map + Left-to-Right Progressive Blur + DINish Telemetry */}
              <div className="sm:col-span-6 relative isolate z-0 max-sm:h-[203px] sm:max-[1100px]:min-h-[176px]">
                <div className="absolute inset-0 z-0 overflow-hidden">
                  <Suspense
                    fallback={
                      <div
                        className="w-full h-full"
                        style={{ backgroundColor: 'var(--map-bg)' }}
                        aria-hidden="true"
                      />
                    }
                  >
                    <RealStreetMap
                      runs={mapRuns}
                      focusedRun={displayRun}
                      theme={theme}
                      mapStyle="minimal"
                      interactive={false}
                      dragEnabled={false}
                      showZoomControl={false}
                      showAttribution={true}
                      leftPaddingPx={isCompactViewport ? 116 : 136}
                      bottomPaddingPx={22}
                    />
                  </Suspense>
                </div>

                {/* Single lightweight left-56% Progressive Blur strip for smooth mobile Safari compositing */}
                <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden" aria-hidden="true">
                  <div className="map-progressive-blur" />
                  {/* Whisper-light theme-aware veil so blurred map blocks clearly show through while text stays crisp */}
                  <div
                    className="absolute inset-y-0 left-0 w-[56%]"
                    style={{ background: 'var(--map-veil)' }}
                  />
                </div>

                <div className="relative z-20 h-full px-4 py-3.5 flex flex-col justify-between pointer-events-none">
                  {/* Top-left duration clock + muted date */}
                  <div className="font-din text-[11px] font-semibold tracking-[0.02em]">
                    <span style={{ color: 'var(--ink)' }}>
                      {isLoading ? (
                        <span
                          className="inline-block w-16 h-3 rounded-[2px] align-middle"
                          style={{ backgroundColor: 'var(--surface-subtle)' }}
                        />
                      ) : displayRun ? (
                        formatDurationClock(displayRun.durationSec)
                      ) : (
                        '00:00:00'
                      )}
                    </span>
                    {!isLoading && displayRun && (
                      <span className="ml-1" style={{ color: 'var(--ink-secondary)' }}>
                        · {displayRun.date.slice(5).replace('-', '.')}
                      </span>
                    )}
                  </div>

                  {/* Primary single-run distance */}
                  <div className="my-auto pt-1 flex items-baseline gap-1">
                    {isLoading ? (
                      <div
                        className="w-28 h-11 rounded-[4px]"
                        style={{ backgroundColor: 'var(--surface-subtle)' }}
                        aria-hidden="true"
                      />
                    ) : (
                      <>
                        <span
                          className="font-din font-bold text-[52px] leading-[0.88] tracking-[-0.03em]"
                          style={{ color: 'var(--ink)' }}
                        >
                          {displayRun
                            ? formatDistance(displayRun.distanceKm, 1)
                            : formatDistance(stats.totalDistanceKm, 1)}
                        </span>
                        <span
                          className="font-din text-xs font-semibold"
                          style={{ color: 'var(--ink-secondary)' }}
                        >
                          km
                        </span>
                      </>
                    )}
                  </div>

                  {/* Bottom telemetry strip: heart rate, pace, elevation gain */}
                  <div
                    className="flex items-center gap-3.5 font-din text-[11px] font-semibold min-h-[16px]"
                    style={{ color: 'var(--ink)' }}
                  >
                    {isLoading ? (
                      <span
                        className="inline-block w-32 h-3 rounded-[2px]"
                        style={{ backgroundColor: 'var(--surface-subtle)' }}
                        aria-hidden="true"
                      />
                    ) : (
                      <>
                        {Boolean(displayRun?.avgHr) && (
                          <span className="inline-flex items-center gap-1">
                            <Heart className="w-3 h-3 fill-current" aria-hidden="true" />
                            <span>{displayRun?.avgHr}</span>
                          </span>
                        )}
                        {displayRun && (
                          <span className="inline-flex items-center gap-1">
                            <Footprints className="w-3 h-3" aria-hidden="true" />
                            <span>{formatPace(displayRun.paceSecPerKm)} /km</span>
                          </span>
                        )}
                        {displayRun?.elevationGainM !== undefined && (
                          <span className="inline-flex items-center gap-1">
                            <Mountain className="w-3 h-3" aria-hidden="true" />
                            <span>+{displayRun.elevationGainM}m</span>
                          </span>
                        )}
                      </>
                    )}
                  </div>
                </div>
              </div>

              {/* Right Half: Connected Recent 5 Runs Date Strip + Selected Run Metadata */}
              <div className="sm:col-span-6 max-sm:px-4 max-sm:py-4 max-sm:gap-3.5 sm:pl-6 sm:pr-5 sm:py-4 sm:gap-3 flex flex-col justify-between">
                {/* Top: Recent 5 Runs Calendar Strip directly linked to Left Map */}
                <div
                  className="flex items-center justify-between gap-1"
                  role="group"
                  aria-label="切换最近 5 次跑步记录"
                >
                  {isLoading
                    ? Array.from({ length: 5 }).map((_, idx) => (
                        <div
                          key={idx}
                          aria-hidden="true"
                          className="flex-1 max-w-[46px] h-12 rounded-[4px]"
                          style={{ backgroundColor: 'var(--surface-subtle)' }}
                        />
                      ))
                    : recentRuns.map((run) => {
                        const active = displayRun?.id === run.id;
                        const dayLabel = run.date.slice(8, 10);
                        return (
                          <button
                            key={run.id}
                            type="button"
                            aria-pressed={active}
                            aria-label={`${run.date} ${run.title} ${formatDistance(run.distanceKm, 1)}公里`}
                            title={`${run.date} · ${run.title}`}
                            onPointerEnter={() => onPrefetchRun?.(run.id)}
                            onTouchStart={() => onPrefetchRun?.(run.id)}
                            onFocus={() => onPrefetchRun?.(run.id)}
                            onClick={() => onSelectRecentRun(run)}
                            className={`flex-1 max-w-[46px] h-12 rounded-[4px] flex flex-col items-center justify-center gap-1 cursor-pointer transition-[scale,background-color,color] duration-150 ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:active:scale-100 ${
                              active ? '' : 'plate-hover-subtle'
                            }`}
                            style={{
                              backgroundColor: active ? 'var(--iris-bright)' : 'transparent',
                              color: active ? 'var(--on-iris)' : 'var(--ink-secondary)',
                            }}
                          >
                            <span className="font-din text-xs font-semibold">{dayLabel}</span>
                            <span
                              className="w-1 h-1 rounded-[1px] transition-colors duration-150 ease-[var(--ease-out)]"
                              style={{ backgroundColor: active ? 'var(--on-iris)' : 'transparent' }}
                            />
                          </button>
                        );
                      })}

                  <button
                    type="button"
                    onClick={scrollToArchive}
                    aria-label="下滑查看全部跑步记录"
                    title="查看全部跑步记录"
                    className="flex-1 max-w-[46px] h-12 rounded-[4px] border-0 shadow-none bg-transparent flex flex-col items-center justify-center gap-1 cursor-pointer transition-[scale,background-color,color] duration-150 ease-[var(--ease-out)] text-[var(--ink)] plate-hover-iris active:scale-[0.97] motion-reduce:active:scale-100"
                  >
                    <MoreHorizontal className="w-4 h-4" strokeWidth={2.4} aria-hidden="true" />
                    <span className="w-1 h-1" aria-hidden="true" />
                  </button>
                </div>

                {/* Bottom: Selected Run Title + Date + Type/City/Cadence */}
                {!isLoading && displayRun && onOpenRunDetail ? (
                  <div className="pt-1.5 border-t" style={{ borderColor: 'var(--line)' }}>
                    <button
                      type="button"
                      aria-label={`查看 ${displayRun.title} 遥测详情`}
                      onPointerEnter={() => onPrefetchRun?.(displayRun.id)}
                      onTouchStart={() => onPrefetchRun?.(displayRun.id)}
                      onFocus={() => onPrefetchRun?.(displayRun.id)}
                      onClick={() => onOpenRunDetail(displayRun)}
                      className="group w-[calc(100%+12px)] -mx-1.5 -mb-1.5 px-1.5 py-1.5 rounded-[4px] border-0 bg-transparent text-left flex flex-col gap-1 cursor-pointer plate-hover-subtle transition-[scale,background-color] duration-150 ease-[var(--ease-out)] active:scale-[0.99] motion-reduce:transition-none motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-[var(--iris)]"
                    >
                      <div className="flex items-baseline justify-between gap-2 w-full">
                        <span className="text-sm font-cjk font-bold truncate text-[var(--ink)] transition-colors duration-150 [@media(hover:hover)_and_(pointer:fine)]:group-hover:text-[var(--iris)] motion-reduce:transition-none">
                          {displayRun.title}
                        </span>
                        <span
                          className="font-din text-xs shrink-0"
                          style={{ color: 'var(--ink-muted)' }}
                        >
                          {displayRun.date.replace(/-/g, '.')}
                        </span>
                      </div>

                      <div
                        className="flex items-center justify-between gap-2 text-xs w-full"
                        style={{ color: 'var(--ink-secondary)' }}
                      >
                        <span className="font-cjk truncate">
                          {displayRunType}
                          {displayRunCity ? ` · ${displayRunCity}` : ''}
                        </span>
                        <span className="font-din shrink-0" style={{ color: 'var(--ink-muted)' }}>
                          {displayRun.cadence ? `${displayRun.cadence} spm` : ''}
                          {displayRun.cadence && displayRun.calories ? ' · ' : ''}
                          {displayRun.calories ? `${displayRun.calories} kcal` : ''}
                        </span>
                      </div>
                    </button>
                  </div>
                ) : (
                  <div
                    className="pt-3 border-t flex flex-col gap-1"
                    style={{ borderColor: 'var(--line)' }}
                  >
                    <div className="flex items-baseline justify-between gap-2">
                      <span
                        className="text-sm font-cjk font-bold truncate"
                        style={{ color: 'var(--ink)' }}
                      >
                        {isLoading ? '—' : displayRun ? displayRun.title : '最近跑步'}
                      </span>
                      <span
                        className="font-din text-xs shrink-0"
                        style={{ color: 'var(--ink-muted)' }}
                      >
                        {!isLoading && displayRun ? displayRun.date.replace(/-/g, '.') : ''}
                      </span>
                    </div>

                    <div
                      className="flex items-center justify-between gap-2 text-xs"
                      style={{ color: 'var(--ink-secondary)' }}
                    >
                      <span className="font-cjk truncate">
                        {isLoading ? (
                          '—'
                        ) : (
                          <>
                            {displayRunType}
                            {displayRunCity ? ` · ${displayRunCity}` : ''}
                          </>
                        )}
                      </span>
                      <span className="font-din shrink-0" style={{ color: 'var(--ink-muted)' }}>
                        {displayRun?.cadence ? `${displayRun.cadence} spm` : ''}
                        {displayRun?.cadence && displayRun?.calories ? ' · ' : ''}
                        {displayRun?.calories ? `${displayRun.calories} kcal` : ''}
                      </span>
                    </div>
                  </div>
                )}
              </div>
            </div>

            {/* Crisp vector V-notch cutouts overlaid on the border (replaces clip-path + filter:drop-shadow
                to avoid iOS Safari stale compositing textures during theme switch / async data load). */}
            <svg
              aria-hidden="true"
              viewBox="0 0 11 20"
              className="sm:hidden pointer-events-none absolute left-0 top-[194px] w-[11px] h-[20px] z-30"
            >
              <polygon points="0,0 1,0 11,10 1,20 0,20" fill="var(--bg)" />
              <path d="M 1 0 L 11 10 L 1 20" fill="none" stroke="var(--line)" strokeWidth="1" />
            </svg>
            <svg
              aria-hidden="true"
              viewBox="0 0 11 20"
              className="sm:hidden pointer-events-none absolute right-0 top-[194px] w-[11px] h-[20px] z-30"
            >
              <polygon points="11,0 10,0 0,10 10,20 11,20" fill="var(--bg)" />
              <path d="M 10 0 L 0 10 L 10 20" fill="none" stroke="var(--line)" strokeWidth="1" />
            </svg>
            <svg
              aria-hidden="true"
              viewBox="0 0 28 15"
              className="hidden sm:block pointer-events-none absolute left-1/2 -translate-x-1/2 top-0 w-[28px] h-[15px] z-30"
            >
              <polygon points="0,0 28,0 28,1 14,15 0,1" fill="var(--bg)" />
              <path d="M 0 1 L 14 15 L 28 1" fill="none" stroke="var(--line)" strokeWidth="1" />
            </svg>
            <svg
              aria-hidden="true"
              viewBox="0 0 28 15"
              className="hidden sm:block pointer-events-none absolute left-1/2 -translate-x-1/2 bottom-0 w-[28px] h-[15px] z-30"
            >
              <polygon points="0,15 28,15 28,14 14,0 0,14" fill="var(--bg)" />
              <path d="M 0 14 L 14 0 L 28 14" fill="none" stroke="var(--line)" strokeWidth="1" />
            </svg>
          </div>
  );
});
