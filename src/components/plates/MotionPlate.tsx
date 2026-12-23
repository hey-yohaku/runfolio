import { memo } from 'react';
import { MotionMark } from '../MotionMark';

interface MotionPlateProps {
  plateRef: (el: HTMLDivElement | null) => void;
  isAnimating: boolean;
  prefetchPhysics: () => void;
  onTrigger: () => void;
}

export const MotionPlate = memo(function MotionPlate({ plateRef, isAnimating, prefetchPhysics, onTrigger }: MotionPlateProps) {
  return (
          <div
            ref={plateRef}
            style={{
              backgroundColor: 'var(--iris-plate)',
              color: 'var(--on-iris)',
              boxShadow: 'var(--plate-shadow)',
            }}
            className="order-6 col-span-1 sm:order-7 sm:col-span-1 max-[639px]:min-h-[172px] sm:max-[1099px]:min-h-[140px] min-[1100px]:absolute min-[1100px]:left-[608px] min-[1100px]:top-[164px] min-[1100px]:w-[170px] min-[1100px]:h-[114px] rounded-[4px] overflow-hidden"
          >
            <button
              type="button"
              onPointerEnter={prefetchPhysics}
              onFocus={prefetchPhysics}
              onClick={onTrigger}
              aria-label="点击触发踢飞与归位动效"
              className="w-full h-full min-h-[104px] flex flex-col items-center justify-center gap-2 cursor-pointer transition-[transform,opacity] duration-150 ease-[var(--ease-out)] hover:opacity-95 active:scale-[0.97]"
            >
              <MotionMark className="w-12 h-9" color="var(--on-iris)" animated={!isAnimating} />
              <span className="font-din text-[11px] font-semibold tracking-wider uppercase opacity-95" style={{ color: 'var(--on-iris)' }}>
                {isAnimating ? 'SIMULATING' : 'CLICK · MOTION'}
              </span>
            </button>
          </div>
  );
});
