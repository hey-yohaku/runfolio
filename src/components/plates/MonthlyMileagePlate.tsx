import { memo, useRef, type KeyboardEvent as ReactKeyboardEvent } from 'react';
import { formatDistance } from '../../utils/format';
import type { MonthlyBucket } from '../../utils/storyInsights';

interface MonthlyMileagePlateProps {
  plateRef: (el: HTMLDivElement | null) => void;
  chartYear: string;
  isLoading: boolean;
  activeBarBucket: MonthlyBucket | undefined;
  monthlyBuckets: MonthlyBucket[];
  maxMonthlyKm: number;
  activeMonthBarIdx: number;
  setActiveMonthBarIdx: (idx: number) => void;
}

export const MonthlyMileagePlate = memo(function MonthlyMileagePlate({
  plateRef,
  chartYear,
  isLoading,
  activeBarBucket,
  monthlyBuckets,
  maxMonthlyKm,
  activeMonthBarIdx,
  setActiveMonthBarIdx,
}: MonthlyMileagePlateProps) {
  const barRefs = useRef<(HTMLButtonElement | null)[]>([]);

  const handleBarKeyDown = (e: ReactKeyboardEvent<HTMLButtonElement>, idx: number) => {
    const count = monthlyBuckets.length;
    if (count === 0) return;
    let nextIdx: number | null = null;
    if (e.key === 'ArrowRight') nextIdx = (idx + 1) % count;
    else if (e.key === 'ArrowLeft') nextIdx = (idx - 1 + count) % count;
    else if (e.key === 'Home') nextIdx = 0;
    else if (e.key === 'End') nextIdx = count - 1;

    if (nextIdx !== null) {
      e.preventDefault();
      setActiveMonthBarIdx(nextIdx);
      barRefs.current[nextIdx]?.focus();
    }
  };

  return (
          <div
            ref={plateRef}
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--line)',
              boxShadow: 'var(--plate-shadow)',
            }}
            className="order-3 col-span-2 sm:order-5 sm:col-span-2 min-[1100px]:order-none min-[1100px]:absolute min-[1100px]:left-[608px] min-[1100px]:top-[292px] min-[1100px]:w-[270px] min-[1100px]:h-[102px] rounded-[4px] border max-sm:px-3 max-sm:py-3.5 max-sm:gap-3 sm:px-3.5 sm:py-2.5 sm:max-[1100px]:gap-2 min-[1100px]:gap-0 flex flex-col justify-between"
          >
            <div className="flex items-baseline justify-between gap-2 max-sm:px-0.5">
              <span
                className="text-[11px] font-cjk font-semibold"
                style={{ color: 'var(--ink-secondary)' }}
              >
                <span className="font-din">{chartYear}</span> 月跑量
              </span>
              {isLoading ? (
                <span className="font-din text-[11px] font-semibold" style={{ color: 'var(--ink-muted)' }}>
                  —
                </span>
              ) : (
                activeBarBucket && (
                  <span className="font-din text-[11px] font-semibold">
                    <span style={{ color: 'var(--iris)' }}>
                      {activeBarBucket.monthIndex + 1}
                      <span className="font-cjk">月</span>
                    </span>
                    <span className="mx-1" style={{ color: 'var(--ink-muted)' }}>
                      ·
                    </span>
                    <span style={{ color: 'var(--ink)' }}>
                      {formatDistance(activeBarBucket.distanceKm, 1)} km
                    </span>
                  </span>
                )
              )}
            </div>

            <div
              className="flex items-end justify-between max-sm:gap-0.5 sm:gap-1 max-sm:h-[76px] sm:h-[52px]"
              role="group"
              aria-label={`${chartYear} 年 12 个月跑量柱状图`}
            >
              {monthlyBuckets.map((bucket) => {
                const isActive = bucket.monthIndex === activeMonthBarIdx;
                const hasRuns = bucket.distanceKm > 0;
                const scaleY = hasRuns
                  ? Math.max(0.14, Number((bucket.distanceKm / maxMonthlyKm).toFixed(3)))
                  : 0.08;
                const showTick =
                  bucket.monthIndex === 0 ||
                  bucket.monthIndex === 3 ||
                  bucket.monthIndex === 6 ||
                  bucket.monthIndex === 9 ||
                  bucket.monthIndex === 11;

                return (
                  <button
                    key={bucket.monthIndex}
                    ref={(el) => {
                      barRefs.current[bucket.monthIndex] = el;
                    }}
                    type="button"
                    aria-pressed={isActive}
                    aria-label={`${chartYear}年${bucket.monthIndex + 1}月 ${formatDistance(bucket.distanceKm, 1)}公里 ${bucket.runCount}次`}
                    onMouseEnter={() => setActiveMonthBarIdx(bucket.monthIndex)}
                    onFocus={() => setActiveMonthBarIdx(bucket.monthIndex)}
                    onClick={() => setActiveMonthBarIdx(bucket.monthIndex)}
                    onKeyDown={(e) => handleBarKeyDown(e, bucket.monthIndex)}
                    className="mileage-bar-btn flex-1 min-w-0 h-full flex flex-col items-center justify-end gap-1 cursor-pointer transition-[scale] duration-150 ease-[var(--ease-out)] active:scale-[0.97] motion-reduce:active:scale-100 focus-visible:outline-2 focus-visible:outline-offset-1 focus-visible:outline-[var(--iris)] rounded-[2px]"
                  >
                    <div className="w-full flex-1 flex items-end justify-center">
                      <span
                        className={`mileage-bar-fill w-full h-full max-sm:max-w-[16px] sm:max-[1100px]:max-w-[28px] min-[1100px]:max-w-[12px] origin-bottom rounded-t-[2px] transition-[transform,background-color] duration-200 ease-[var(--ease-out)] ${
                          !isActive && hasRuns ? 'mileage-bar-idle' : ''
                        }`}
                        style={{
                          transform: `scaleY(${scaleY})`,
                          backgroundColor: isActive
                            ? 'var(--iris-bright)'
                            : hasRuns
                              ? 'var(--bar-idle)'
                              : 'var(--bar-empty)',
                        }}
                      />
                    </div>
                    <span
                      className={`font-din text-[11px] leading-none transition-[opacity,color] duration-150 ease-[var(--ease-out)] ${
                        isActive ? 'font-semibold' : ''
                      } ${
                        showTick || isActive ? 'opacity-100' : 'opacity-100 min-[1100px]:opacity-0'
                      }`}
                      style={{
                        color: isActive ? 'var(--iris)' : 'var(--ink-muted)',
                      }}
                    >
                      {bucket.monthIndex + 1}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
  );
});
