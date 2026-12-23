import { memo, useId } from 'react';
import { Heart } from 'lucide-react';
import type { MarathonPb } from '../../types/run';

interface PbRouteProjection {
  d: string;
  start: [number, number];
  end: [number, number];
  mapped: [number, number][];
}

interface MarathonPbPlateProps {
  plateRef: (el: HTMLDivElement | null) => void;
  isLoading: boolean;
  marathonPb: MarathonPb | null;
  pbDistanceLabel: string;
  pbTimeSpaced: string;
  pbPaceLabel: string;
  pbDateDot: string;
  pbRouteProjection: PbRouteProjection | null;
  pbCityLabel: string;
}

export const MarathonPbPlate = memo(function MarathonPbPlate({
  plateRef,
  isLoading,
  marathonPb,
  pbDistanceLabel,
  pbTimeSpaced,
  pbPaceLabel,
  pbDateDot,
  pbRouteProjection,
  pbCityLabel,
}: MarathonPbPlateProps) {
  const uid = useId();
  const topTeethId = `${uid}-teeth-top`;
  const botTeethId = `${uid}-teeth-bot`;

  return (
          <div
            ref={plateRef}
            style={{
              backgroundColor: 'var(--iris-plate)',
              color: 'var(--on-iris)',
              boxShadow: 'var(--plate-shadow)',
            }}
            className="order-4 col-span-2 sm:order-6 sm:col-span-1 max-sm:h-[158px] sm:max-[1100px]:h-[140px] min-[1100px]:absolute min-[1100px]:left-[608px] min-[1100px]:top-[600px] min-[1100px]:w-[322px] min-[1100px]:h-[136px] rounded-[2px] overflow-hidden relative flex flex-col justify-between"
          >
            {/* Top Barcode Teeth SVG */}
            <svg className="block w-full h-[10px] shrink-0 relative z-10" aria-hidden="true">
              <defs>
                <pattern id={topTeethId} width="4" height="10" patternUnits="userSpaceOnUse">
                  <rect x="0" y="0" width="2" height="10" fill="rgba(var(--on-iris-rgb), 0.92)" />
                </pattern>
              </defs>
              <rect width="100%" height="10" fill={`url(#${topTeethId})`} />
            </svg>

            {/* Rich Nested Topographic Contours (matching Dribbble ticket surface) */}
            <svg
              viewBox="0 0 322 136"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 w-full h-full"
              aria-hidden="true"
            >
              <g fill="none" stroke="var(--on-iris)" strokeWidth="0.75" opacity="0.18">
                <path d="M -8 58 C 10 42, 28 48, 36 70 C 44 92, 22 118, -6 128" />
                <path d="M -8 34 C 24 20, 52 38, 60 66 C 68 96, 48 122, 18 142" />
                <path d="M -6 14 C 38 4, 72 28, 78 62 C 84 96, 70 124, 48 144" />
                <path d="M 16 -6 C 58 6, 86 30, 92 64 C 98 96, 94 120, 82 144" />
                <path d="M 48 -8 C 82 12, 98 38, 104 68 C 110 96, 114 118, 112 144" />
                <path d="M 76 -8 C 100 18, 110 46, 118 74 C 126 102, 138 122, 146 144" />
                <path d="M 96 -8 C 114 22, 122 50, 134 78 C 146 104, 168 122, 190 144" />
                <path d="M 114 -8 C 128 24, 138 54, 156 80 C 174 104, 206 116, 242 132" />
                <path d="M 134 -8 C 148 26, 162 56, 188 76 C 214 96, 248 96, 290 112 C 308 119, 318 128, 330 136" />
                <path d="M 160 -8 C 176 22, 198 48, 232 58 C 266 68, 296 64, 330 78" />
                <path d="M 192 -8 C 210 16, 236 32, 272 34 C 296 35, 314 30, 330 38" />
                <path d="M 228 -8 C 246 8, 272 16, 304 14 C 316 13, 324 12, 330 16" />
                <path d="M 262 144 C 274 118, 290 98, 316 90 L 330 88" />
                <path d="M 288 144 C 298 126, 310 112, 330 108" />
              </g>
            </svg>

            {/* Inner Ticket Body: Exact 4-Column PB Telemetry + Real Full Marathon PB GPS Track */}
            <div className="relative z-10 px-4 max-sm:py-3 sm:py-2 flex-1 flex flex-col justify-between pointer-events-none">
              <div
                className="flex items-start justify-between gap-2 text-[11px] font-din font-medium leading-[1.35] tracking-[0.02em] uppercase"
                style={{ color: 'var(--on-iris)' }}
              >
                <div className="whitespace-nowrap">
                  <div className="text-[10px] tracking-[0.04em]" style={{ color: 'rgba(var(--on-iris-rgb), 0.88)' }}>
                    MARATHON PB
                  </div>
                  <div className="font-semibold">{pbDistanceLabel}</div>
                </div>
                <div className="whitespace-nowrap">
                  <div className="text-[10px] tracking-[0.04em]" style={{ color: 'rgba(var(--on-iris-rgb), 0.88)' }}>
                    PB TIME
                  </div>
                  <div className="font-semibold tracking-[0.03em]">{pbTimeSpaced}</div>
                </div>
                <div className="whitespace-nowrap">
                  <div className="text-[10px] tracking-[0.04em]" style={{ color: 'rgba(var(--on-iris-rgb), 0.88)' }}>
                    PACE
                  </div>
                  <div className="font-semibold">{pbPaceLabel}</div>
                </div>
                <div className="whitespace-nowrap text-right">
                  <div className="text-[10px] tracking-[0.04em]" style={{ color: 'rgba(var(--on-iris-rgb), 0.88)' }}>
                    DATE
                  </div>
                  <div className="font-semibold">{pbDateDot}</div>
                </div>
              </div>

              {/* Real Full Marathon PB GPS Course Track + Crisp Baseline */}
              <div className="mt-auto flex items-end justify-between gap-2">
                <div className="flex-1 min-w-0">
                  {pbRouteProjection ? (
                    <svg
                      viewBox="0 0 120 58"
                      className="w-[120px] h-[58px] overflow-visible block"
                      aria-label={`全马 PB 真实 GPS 轨迹（正北朝上，${pbCityLabel || '全马'} ${pbTimeSpaced}）`}
                    >
                      {/* Soft luminous under-stroke so route pops crisply over contours */}
                      <path
                        d={pbRouteProjection.d}
                        fill="none"
                        stroke="rgba(var(--on-iris-rgb), 0.22)"
                        strokeWidth="4.5"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      {/* True Full Marathon PB GPS Polyline */}
                      <path
                        d={pbRouteProjection.d}
                        fill="none"
                        stroke="var(--on-iris)"
                        strokeWidth="1.9"
                        strokeLinecap="round"
                        strokeLinejoin="round"
                      />
                      {/* Start Ring & Finish Square Pin */}
                      <circle
                        cx={pbRouteProjection.start[0]}
                        cy={pbRouteProjection.start[1]}
                        r="2.4"
                        fill="var(--iris-plate)"
                        stroke="var(--on-iris)"
                        strokeWidth="1.4"
                      />
                      <rect
                        x={pbRouteProjection.end[0] - 2.3}
                        y={pbRouteProjection.end[1] - 2.3}
                        width="4.6"
                        height="4.6"
                        rx="0.6"
                        fill="var(--on-iris)"
                      />
                    </svg>
                  ) : isLoading ? (
                    <div className="h-[58px]" aria-hidden="true" />
                  ) : (
                    <div className="h-[54px] flex items-end pb-1 text-[11px] font-din opacity-95" style={{ color: 'var(--on-iris)' }}>
                      42.195 KM COURSE
                    </div>
                  )}
                </div>

                {/* Compact Race City & Heart Rate Record */}
                <div className="shrink-0 text-right pb-0.5 leading-tight" style={{ color: 'var(--on-iris)' }}>
                  {pbCityLabel && (
                    <div className="font-cjk text-[11px] font-medium opacity-95">
                      {pbCityLabel}
                    </div>
                  )}
                  {Boolean(marathonPb?.avgHr) && (
                    <div className="font-din text-[11px] opacity-95 mt-0.5 inline-flex items-center justify-end gap-1">
                      <Heart className="w-2.5 h-2.5 fill-current shrink-0" aria-hidden="true" />
                      <span>{marathonPb?.avgHr}</span>
                    </div>
                  )}
                </div>
              </div>
            </div>

            {/* Bottom Barcode Teeth SVG */}
            <svg className="block w-full h-[10px] shrink-0 relative z-10" aria-hidden="true">
              <defs>
                <pattern id={botTeethId} width="4" height="10" patternUnits="userSpaceOnUse">
                  <rect x="0" y="0" width="2" height="10" fill="rgba(var(--on-iris-rgb), 0.92)" />
                </pattern>
              </defs>
              <rect width="100%" height="10" fill={`url(#${botTeethId})`} />
            </svg>
          </div>
  );
});
