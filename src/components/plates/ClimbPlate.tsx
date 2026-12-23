import { memo } from 'react';
import { MotionMark } from '../MotionMark';
import type { SeasonStats } from '../../utils/storyInsights';

interface ClimbPlateProps {
  plateRef: (el: HTMLDivElement | null) => void;
  isAnimating: boolean;
  isLoading: boolean;
  stats: SeasonStats;
}

export const ClimbPlate = memo(function ClimbPlate({ plateRef, isAnimating, isLoading, stats }: ClimbPlateProps) {
  return (
          <div
            ref={plateRef}
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--line)',
              boxShadow: 'var(--plate-shadow)',
            }}
            className="order-5 col-span-1 sm:order-3 sm:col-span-1 max-[639px]:min-h-[172px] sm:max-[1099px]:min-h-[188px] min-[1100px]:absolute min-[1100px]:left-[112px] min-[1100px]:top-[432px] min-[1100px]:w-[180px] min-[1100px]:h-[192px] rounded-[4px] border overflow-hidden relative flex flex-col justify-between p-4"
          >
            {/* Large Periwinkle Checkered Wave */}
            <div className="absolute max-[639px]:right-3 max-[639px]:top-3.5 sm:right-2 sm:top-3 opacity-85 pointer-events-none">
              <MotionMark
                className="max-[639px]:w-[68px] max-[639px]:h-[54px] sm:w-24 sm:h-20"
                color="var(--iris)"
                animated={!isAnimating}
              />
            </div>

            <div className="relative z-10">
              <span
                className="inline-block px-1.5 py-0.5 rounded-[2px] text-[11px] font-din font-semibold"
                style={{ backgroundColor: 'var(--surface)', color: 'var(--ink)' }}
              >
                CLIMB
              </span>
            </div>

            <div
              className="relative z-10 -mx-4 -mb-4 px-4 py-3.5 border-t"
              style={{
                backgroundColor: 'var(--climb-footer-bg)',
                borderTopColor: 'var(--climb-footer-border)',
                color: 'var(--climb-footer-ink)',
              }}
            >
              <div className="font-din text-xl font-bold leading-none">
                {isLoading ? '— m' : `${stats.totalElevationM.toLocaleString('en-US')} m`}
              </div>
              <div className="text-[11px] font-cjk opacity-95 mt-1">
                {isLoading ? (
                  '累计爬升'
                ) : (
                  <>
                    累计爬升 · 连跑 <span className="font-din">{stats.longestStreakDays}</span> 天
                  </>
                )}
              </div>
            </div>
          </div>
  );
});
