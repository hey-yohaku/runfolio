import { memo } from 'react';
import { MotionMark } from '../MotionMark';
import { LiveClock } from './LiveClock';
import { formatDistance } from '../../utils/format';
import type { SeasonStats } from '../../utils/storyInsights';

interface HeroPlateProps {
  plateRef: (el: HTMLDivElement | null) => void;
  isAnimating: boolean;
  athlete: string;
  isLoading: boolean;
  stats: SeasonStats;
}

const HERO_LIGHT_SRC = '/images/hero-runner.jpg?v=3';
const HERO_DARK_SRC = '/images/hero-runner-dark.jpg?v=2';

const HERO_IMG_LIGHT_CLASS =
  'hero-img-light absolute inset-0 w-full h-full object-cover object-[50%_20%] -translate-y-3.5 scale-[1.12] hero-photo-film select-none';
const HERO_IMG_DARK_CLASS =
  'hero-img-dark absolute inset-0 w-full h-full object-cover object-[50%_20%] -translate-y-3.5 scale-[1.12] select-none';

function HeroPortraitBlurLayer({ className }: { className: string }) {
  return (
    <div className={`hero-progressive-layer ${className}`}>
      <div className="absolute -inset-6" style={{ backgroundColor: 'var(--poster-bg)' }} />
      <img
        src={HERO_LIGHT_SRC}
        alt=""
        decoding="async"
        draggable={false}
        className={HERO_IMG_LIGHT_CLASS}
      />
      <img
        src={HERO_DARK_SRC}
        alt=""
        decoding="async"
        draggable={false}
        className={HERO_IMG_DARK_CLASS}
      />
    </div>
  );
}

export const HeroPlate = memo(function HeroPlate({ plateRef, isAnimating, athlete, isLoading, stats }: HeroPlateProps) {
  return (
          <div
            ref={plateRef}
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--line)',
              boxShadow: 'var(--plate-shadow)',
            }}
            className="order-1 col-span-2 sm:order-1 sm:col-span-1 sm:row-span-2 max-sm:aspect-[4/4.35] sm:max-[1100px]:min-h-[390px] min-[1100px]:absolute min-[1100px]:left-[308px] min-[1100px]:top-[14px] min-[1100px]:w-[284px] min-[1100px]:h-[380px] rounded-[4px] border p-2.5 flex flex-col"
          >
            {/* Full-bleed inner poster frame: direct masked optical blur avoids Chromium scaled-ancestor backdrop-filter ghosting */}
            <div
              className="hero-print-frame relative isolate flex-1 w-full rounded-[3px] overflow-hidden flex flex-col justify-between"
              style={{ backgroundColor: 'var(--poster-bg)' }}
            >
              <img
                src={HERO_LIGHT_SRC}
                alt="黑白动感奔跑主视觉"
                fetchPriority="high"
                decoding="async"
                draggable={false}
                className={HERO_IMG_LIGHT_CLASS}
              />
              <img
                src={HERO_DARK_SRC}
                alt=""
                aria-hidden="true"
                decoding="async"
                draggable={false}
                className={HERO_IMG_DARK_CLASS}
              />

              {/* 2-stage optical Progressive Blur using pre-cached portrait layers (zero scaled backdrop-filter bleed) */}
              <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden" aria-hidden="true">
                <HeroPortraitBlurLayer className="hero-pblur-1" />
                <HeroPortraitBlurLayer className="hero-pblur-2" />
                {/* Theme-aware luminous/obsidian bottom mist ensuring crisp contrast */}
                <div
                  className="absolute inset-x-0 bottom-0 h-[44%]"
                  style={{ background: 'var(--poster-mist)' }}
                />
              </div>

              {/* Subtle medium-format studio edge vignette */}
              <div
                className="pointer-events-none absolute inset-0 z-10"
                style={{ boxShadow: 'var(--poster-vignette)' }}
              />

              {/* Top Bar: Live Local Clock + Animated Brand Mark */}
              <div className="relative z-20 px-3 pt-3 flex items-center justify-between">
                <LiveClock />
                <MotionMark className="w-5 h-4" color="var(--poster-ink)" animated={!isAnimating} />
              </div>

              {/* Bottom 2-Line Editorial Lockup floating directly over the Progressive Blur */}
              <div className="relative z-20 px-3.5 pb-3.5 pt-6">
                <div
                  className="text-[13px] font-din font-medium"
                  style={{ color: 'var(--poster-ink-secondary)' }}
                >
                  Hi {athlete},
                </div>
                <h1
                  className="m-0 mt-1 font-din font-bold text-[38px] sm:text-[42px] leading-none tracking-[-0.03em] flex items-baseline gap-1.5"
                  style={{ color: 'var(--poster-ink)' }}
                >
                  <span>{isLoading ? '—' : formatDistance(stats.totalDistanceKm, 1)}</span>
                  <span
                    className="text-base sm:text-lg font-semibold tracking-[0.01em]"
                    style={{ color: 'var(--poster-ink-secondary)' }}
                  >
                    KM
                  </span>
                </h1>
              </div>
            </div>
          </div>
  );
});
