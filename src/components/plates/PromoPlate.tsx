import { memo, useMemo } from 'react';
import { MotionMark } from '../MotionMark';
import { generateTopoContours, type TopoContourPath } from '../../utils/topoContours';

let cachedTopoContours: TopoContourPath[] | null = null;
function getTopoContours(): TopoContourPath[] {
  if (!cachedTopoContours) {
    cachedTopoContours = generateTopoContours(276, 152, 14);
  }
  return cachedTopoContours;
}

interface PromoPlateProps {
  plateRef: (el: HTMLDivElement | null) => void;
  isAnimating: boolean;
}

export const PromoPlate = memo(function PromoPlate({ plateRef, isAnimating }: PromoPlateProps) {
  const contours = useMemo(() => getTopoContours(), []);
  return (
          <div
            ref={plateRef}
            style={{
              backgroundColor: 'var(--surface)',
              borderColor: 'var(--line)',
              boxShadow: 'var(--plate-shadow)',
            }}
            className="order-7 col-span-2 sm:order-2 sm:col-span-1 max-sm:min-h-[152px] sm:max-[1100px]:min-h-[188px] min-[1100px]:absolute min-[1100px]:left-[16px] min-[1100px]:top-[266px] min-[1100px]:w-[276px] min-[1100px]:h-[152px] rounded-[4px] border p-4 overflow-hidden relative flex flex-col justify-between"
          >
            {/* Unified Marching-Squares topographic contour map emerging across right & bottom-right */}
            <svg
              viewBox="0 0 276 152"
              preserveAspectRatio="none"
              className="pointer-events-none absolute inset-0 w-full h-full"
              style={{
                maskImage:
                  'linear-gradient(106deg, transparent 0%, transparent 22%, rgba(0,0,0,0.45) 48%, black 74%)',
                WebkitMaskImage:
                  'linear-gradient(106deg, transparent 0%, transparent 22%, rgba(0,0,0,0.45) 48%, black 74%)',
              }}
              aria-hidden="true"
            >
              <g
                fill="none"
                stroke="var(--iris)"
                strokeLinecap="round"
                strokeLinejoin="round"
                style={{ opacity: 'var(--promo-contour-opacity)' }}
              >
                {contours.map((c, idx) => (
                  <path
                    key={idx}
                    d={c.d}
                    strokeWidth={c.isIndex ? 1.1 : 0.72}
                    strokeOpacity={c.isIndex ? 0.34 : 0.22}
                  />
                ))}
              </g>
            </svg>

            <div className="relative z-10 max-w-[185px]">
              <div
                className="font-din text-xs font-bold leading-snug tracking-[0.06em] uppercase"
                style={{ color: 'var(--ink)' }}
              >
                RUNFOLIO
              </div>
              <p className="mt-1.5 text-xs font-cjk leading-relaxed m-0" style={{ color: 'var(--ink-secondary)' }}>
                记录城市里的每一次出发。
              </p>
            </div>

            <div className="relative z-10 flex items-center">
              <MotionMark className="w-6 h-5" color="var(--iris)" animated={!isAnimating} />
            </div>
          </div>
  );
});
