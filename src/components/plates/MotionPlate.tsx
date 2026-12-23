import { memo } from 'react';
import { MotionMark } from '../MotionMark';

interface MotionPlateProps {
  plateRef: (el: HTMLDivElement | null) => void;
  isAnimating: boolean;
  prefetchPhysics: () => void;
  onTrigger: () => void;
}

export const MotionPlate = memo(function MotionPlate({
  plateRef,
  isAnimating,
  prefetchPhysics,
  onTrigger,
}: MotionPlateProps) {
  return (
    <div
      ref={plateRef}
      style={{
        backgroundColor: 'var(--iris-plate)',
        color: 'var(--on-iris)',
        boxShadow: 'inset 0 1px 0 rgba(var(--on-iris-rgb), 0.16), var(--plate-shadow)',
      }}
      className="order-6 col-span-1 sm:order-7 sm:col-span-1 max-sm:min-h-[172px] sm:max-[1100px]:min-h-[140px] min-[1100px]:absolute min-[1100px]:left-[608px] min-[1100px]:top-[164px] min-[1100px]:w-[170px] min-[1100px]:h-[114px] rounded-[4px] overflow-hidden relative"
    >
      {/* Tactile telemetry keyline frame: crisp GPU-composited confirmation on trigger (opacity-only under reduced motion) */}
      <span
        aria-hidden="true"
        style={{
          borderColor: 'rgba(var(--on-iris-rgb), 0.34)',
          opacity: isAnimating ? 1 : 0,
          transform: isAnimating ? 'scale(1)' : 'scale(0.968)',
        }}
        className="pointer-events-none absolute inset-[5px] rounded-[2px] border transition-[opacity,transform] duration-[180ms] ease-[var(--ease-out)] motion-reduce:transform-none"
      />

      <button
        type="button"
        onPointerEnter={prefetchPhysics}
        onTouchStart={prefetchPhysics}
        onFocus={prefetchPhysics}
        onClick={onTrigger}
        aria-pressed={isAnimating}
        aria-label="点击触发板块律动动效"
        className="relative z-10 w-full h-full min-h-[104px] px-4 py-3 flex flex-col items-center justify-center gap-2.5 cursor-pointer transition-[scale,transform,opacity] duration-150 ease-[var(--ease-out)] [@media(hover:hover)_and_(pointer:fine)]:hover:opacity-92 active:scale-[0.97] motion-reduce:active:scale-100 motion-reduce:active:opacity-88 focus-visible:outline-2 focus-visible:-outline-offset-4 focus-visible:outline-[var(--on-iris)]"
      >
        <span
          className="inline-flex items-center justify-center transition-transform duration-[180ms] ease-[var(--ease-out)] motion-reduce:transform-none"
          style={{
            transform: isAnimating ? 'scale(1.04)' : 'scale(1)',
          }}
        >
          <MotionMark className="w-12 h-9" color="var(--on-iris)" animated={!isAnimating} />
        </span>

        {/* Zero-layout-shift stacked telemetry label swap: CLICK · MOTION <-> IN MOTION */}
        <span
          className="inline-grid grid-cols-1 grid-rows-1 place-items-center h-4 font-din text-[11px] font-semibold tracking-[0.08em] uppercase whitespace-nowrap"
          style={{ color: 'var(--on-iris)' }}
        >
          <span
            aria-hidden={isAnimating}
            className={`[grid-area:1/1] transition-[opacity,transform] duration-[160ms] ease-[var(--ease-out)] motion-reduce:transform-none ${
              isAnimating
                ? 'opacity-0 -translate-y-[3px] pointer-events-none'
                : 'opacity-95 translate-y-0'
            }`}
          >
            CLICK · MOTION
          </span>
          <span
            aria-hidden={!isAnimating}
            className={`[grid-area:1/1] inline-flex items-center gap-1.5 transition-[opacity,transform] duration-[160ms] ease-[var(--ease-out)] motion-reduce:transform-none ${
              isAnimating
                ? 'opacity-100 translate-y-0'
                : 'opacity-0 translate-y-[3px] pointer-events-none'
            }`}
          >
            <span
              className="w-1.5 h-1.5 rounded-[1px] shrink-0"
              style={{ backgroundColor: 'var(--on-iris)' }}
            />
            <span>IN MOTION</span>
          </span>
        </span>
      </button>
    </div>
  );
});
