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

export function HeroPlate({ plateRef, isAnimating, athlete, isLoading, stats }: HeroPlateProps) {
  return (
          <div
            ref={(el) => {
              plateRef(el);
            }}
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--line)',
              boxShadow: 'var(--plate-shadow)',
            }}
            className="order-1 col-span-2 sm:order-1 sm:col-span-1 sm:row-span-2 max-[639px]:aspect-[4/4.35] sm:max-[1099px]:min-h-[390px] min-[1100px]:absolute min-[1100px]:left-[308px] min-[1100px]:top-[14px] min-[1100px]:w-[284px] min-[1100px]:h-[380px] rounded-[4px] border p-2.5 flex flex-col"
          >
            {/* Full-bleed inner poster frame: runner rises cleanly above, Progressive Blur melts directly behind the typography */}
            <div
              className="hero-print-frame relative flex-1 w-full rounded-[3px] overflow-hidden flex flex-col justify-between"
              style={{ backgroundColor: 'var(--poster-bg)' }}
            >
              <img
                src="/images/hero-runner.jpg?v=3"
                alt="黑白动感奔跑主视觉"
                fetchPriority="high"
                decoding="async"
                className="absolute inset-0 w-full h-full object-cover object-[50%_20%] -translate-y-4 scale-[1.06] hero-photo-film select-none"
              />

              {/* Multi-layer Figma-style Progressive Blur sweeping directly behind the bottom text */}
              <div className="pointer-events-none absolute inset-0 z-10 overflow-hidden" aria-hidden="true">
                <div className="hero-progressive-layer hero-pblur-edge" />
                <div className="hero-progressive-layer hero-pblur-1" />
                <div className="hero-progressive-layer hero-pblur-2" />
                <div className="hero-progressive-layer hero-pblur-3" />
                <div className="hero-progressive-layer hero-pblur-4" />
                <div className="hero-progressive-layer hero-pblur-5" />
                <div className="hero-progressive-layer hero-pblur-6" />
                {/* Silky luminous bottom mist ensuring crisp contrast for Hi Gavin & total mileage */}
                <div
                  className="absolute inset-x-0 bottom-0 h-[44%]"
                  style={{
                    background:
                      'linear-gradient(to bottom, rgba(255,255,255,0) 0%, rgba(255,255,255,0.52) 52%, rgba(255,255,255,0.94) 100%)',
                  }}
                />
              </div>

              {/* Subtle medium-format studio edge vignette */}
              <div
                className="pointer-events-none absolute inset-0 z-10"
                style={{
                  boxShadow: 'inset 0 0 32px rgba(17, 18, 20, 0.12)',
                }}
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
                  <span className="text-lg font-semibold" style={{ color: 'var(--poster-ink)' }}>
                    KM
                  </span>
                </h1>
              </div>
            </div>
          </div>
  );
}
