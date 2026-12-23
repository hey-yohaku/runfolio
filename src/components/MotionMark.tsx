import { memo } from 'react';

interface MotionMarkProps {
  className?: string;
  color?: string;
  animated?: boolean;
}

/**
 * Slanted 3×3 checkered speed-line wave mark inspired by Motion® running identity.
 * Uses crisp geometric parallelograms that subtly breathe in alternating rows.
 */
export const MotionMark = memo(function MotionMark({
  className = 'w-7 h-7',
  color = 'currentColor',
  animated = true,
}: MotionMarkProps) {
  return (
    <svg
      viewBox="-2 0 40 28"
      fill="none"
      focusable="false"
      className={`${className} overflow-visible`}
      aria-hidden="true"
    >
      {/* Row 1 */}
      <g className={animated ? 'motion-wave-odd' : undefined}>
        <polygon points="5,2 13,2 10,9 2,9" fill={color} />
        <polygon points="16,2 24,2 21,9 13,9" fill={color} />
        <polygon points="27,2 35,2 32,9 24,9" fill={color} />
      </g>
      {/* Row 2 (offset wave) */}
      <g className={animated ? 'motion-wave-even' : undefined}>
        <polygon points="2,10.5 10,10.5 7,17.5 -1,17.5" fill={color} />
        <polygon points="13,10.5 21,10.5 18,17.5 10,17.5" fill={color} />
        <polygon points="24,10.5 32,10.5 29,17.5 21,17.5" fill={color} />
      </g>
      {/* Row 3 */}
      <g className={animated ? 'motion-wave-odd' : undefined}>
        <polygon points="5,19 13,19 10,26 2,26" fill={color} />
        <polygon points="16,19 24,19 21,26 13,26" fill={color} />
        <polygon points="27,19 35,19 32,26 24,26" fill={color} />
      </g>
    </svg>
  );
});
