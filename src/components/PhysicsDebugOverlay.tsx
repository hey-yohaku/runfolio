import {
  forwardRef,
  useCallback,
  useEffect,
  useImperativeHandle,
  useMemo,
  useRef,
} from 'react';
import type { PhysicsFrame } from '../physics/stagePhysics';
import type { ThemeMode } from '../types/run';

export interface PhysicsDebugOverlayHandle {
  drawFrame: (frame: PhysicsFrame | null) => void;
}

interface PhysicsDebugOverlayProps {
  width: number;
  height: number;
  theme: ThemeMode;
  visible?: boolean;
}

interface OverlayPalette {
  irisSolid: string;
  irisRgb: string;
  danger: string;
  dangerRgb: string;
  gridStroke: string;
  lockedStroke: string;
  freeStroke: string;
  lockedFill: string;
  freeFill: string;
  floorOffStroke: string;
}

function resolvePalette(theme: ThemeMode): OverlayPalette {
  const isDark = theme === 'dark';
  let irisSolid = isDark ? '#7c85f2' : '#525bce';
  let irisRgb = isDark ? '124, 133, 242' : '82, 91, 206';
  let danger = isDark ? '#fb7185' : '#e11d48';
  let dangerRgb = isDark ? '251, 113, 133' : '225, 29, 72';

  if (typeof document !== 'undefined') {
    const css = getComputedStyle(document.documentElement);
    irisSolid = css.getPropertyValue('--iris').trim() || irisSolid;
    irisRgb = css.getPropertyValue('--iris-rgb').trim() || irisRgb;
    danger = css.getPropertyValue('--danger').trim() || danger;
    dangerRgb = css.getPropertyValue('--danger-rgb').trim() || dangerRgb;
  }

  return {
    irisSolid,
    irisRgb,
    danger,
    dangerRgb,
    gridStroke: `rgba(${irisRgb}, ${isDark ? 0.16 : 0.12})`,
    lockedStroke: `rgba(${irisRgb}, 0.85)`,
    freeStroke: `rgba(${irisRgb}, 0.36)`,
    lockedFill: `rgba(${irisRgb}, 0.08)`,
    freeFill: `rgba(${irisRgb}, 0.14)`,
    floorOffStroke: `rgba(${dangerRgb}, 0.65)`,
  };
}

/**
 * Live 2D Box2D CAD Blueprint Wireframe & collision impulse overlay for both the
 * desktop (>= 1100px) stage arena and the < 1100px Viewport Blueprint Chamber.
 * Imperatively updated via ref so 120Hz physics triggers zero React re-renders and
 * zero per-frame getComputedStyle recalculations.
 */
export const PhysicsDebugOverlay = forwardRef<
  PhysicsDebugOverlayHandle,
  PhysicsDebugOverlayProps
>(function PhysicsDebugOverlay({ width, height, theme, visible = true }, ref) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const ctxRef = useRef<CanvasRenderingContext2D | null>(null);
  const lastFrameRef = useRef<PhysicsFrame | null>(null);
  const paletteRef = useRef<OverlayPalette>(resolvePalette(theme));

  useEffect(() => {
    paletteRef.current = resolvePalette(theme);
  }, [theme]);

  const gridPath = useMemo(() => {
    if (typeof Path2D === 'undefined' || width <= 0 || height <= 0) return null;
    const p = new Path2D();
    for (let x = 0; x <= width; x += 28) {
      p.moveTo(x + 0.5, 0);
      p.lineTo(x + 0.5, height);
    }
    for (let y = 0; y <= height; y += 28) {
      p.moveTo(0, y + 0.5);
      p.lineTo(width, y + 0.5);
    }
    return p;
  }, [width, height]);

  const paint = useCallback(
    (frame: PhysicsFrame | null) => {
      lastFrameRef.current = frame;
      const canvas = canvasRef.current;
      if (!canvas || width <= 0 || height <= 0) return;

      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const targetW = Math.round(width * dpr);
      const targetH = Math.round(height * dpr);
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
        ctxRef.current = null;
      }

      let ctx = ctxRef.current;
      if (!ctx) {
        ctx = canvas.getContext('2d');
        ctxRef.current = ctx;
      }
      if (!ctx) return;

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      if (!frame) return;

      const pal = paletteRef.current;
      const floorOffset = frame.bottomFloorOffset ?? 2;
      const floorY = height - floorOffset;
      const scrollDy = frame.scrollDy ?? 0;

      // Subtle 28px engineering graph paper grid (cached Path2D)
      ctx.strokeStyle = pal.gridStroke;
      ctx.lineWidth = 1;
      if (gridPath) {
        ctx.stroke(gridPath);
      } else {
        ctx.beginPath();
        for (let x = 0; x <= width; x += 28) {
          ctx.moveTo(x + 0.5, 0);
          ctx.lineTo(x + 0.5, height);
        }
        for (let y = 0; y <= height; y += 28) {
          ctx.moveTo(0, y + 0.5);
          ctx.lineTo(width, y + 0.5);
        }
        ctx.stroke();
      }

      // Floor status line at height - bottomFloorOffset (height - 12 mobile, height - 2 desktop)
      ctx.save();
      ctx.strokeStyle = frame.floorOn ? pal.irisSolid : pal.floorOffStroke;
      ctx.lineWidth = 2;
      if (!frame.floorOn) ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(0, floorY);
      ctx.lineTo(width, floorY);
      ctx.stroke();
      ctx.restore();

      // Draw 1.0x dashed rest-slot outlines & live scaled/rotated CAD rigid bodies + velocity vectors
      for (let i = 0; i < frame.bodies.length; i++) {
        const b = frame.bodies[i];
        const slotW = b.origWidth ?? b.width;
        const slotH = b.origHeight ?? b.height;
        const slotCenterY = b.restY - scrollDy;

        ctx.save();
        ctx.strokeStyle = b.state === 'locked' ? pal.lockedStroke : pal.freeStroke;
        ctx.lineWidth = b.state === 'locked' ? 1.5 : 1;
        if (b.state !== 'locked') ctx.setLineDash([4, 4]);
        ctx.strokeRect(
          b.restX - slotW / 2,
          slotCenterY - slotH / 2,
          slotW,
          slotH
        );
        ctx.restore();

        if (b.state === 'out') continue;

        const scale = b.scale ?? 1;
        const liveW = slotW * scale;
        const liveH = slotH * scale;

        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(b.angle);
        ctx.fillStyle = b.state === 'locked' ? pal.lockedFill : pal.freeFill;
        ctx.strokeStyle = pal.irisSolid;
        ctx.lineWidth = 1.5;
        ctx.fillRect(-liveW / 2, -liveH / 2, liveW, liveH);
        ctx.strokeRect(-liveW / 2, -liveH / 2, liveW, liveH);

        ctx.beginPath();
        ctx.moveTo(-6, 0);
        ctx.lineTo(6, 0);
        ctx.moveTo(0, -6);
        ctx.lineTo(0, 6);
        ctx.stroke();

        ctx.fillStyle = pal.irisSolid;
        ctx.font = '600 11px "DINish", monospace';
        const maxLabelW = Math.max(44, liveW - 14);
        ctx.fillText(
          `${b.label.toUpperCase()} · ${b.speedPx} px/s`,
          -liveW / 2 + 8,
          -liveH / 2 + 16,
          maxLabelW
        );
        ctx.restore();

        if (b.speedPx > 35) {
          const vecScale = 0.14;
          const ex = b.x + b.vx * vecScale;
          const ey = b.y + b.vy * vecScale;
          ctx.save();
          ctx.strokeStyle = pal.danger;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(b.x, b.y);
          ctx.lineTo(ex, ey);
          ctx.stroke();
          ctx.fillStyle = pal.danger;
          ctx.beginPath();
          ctx.arc(ex, ey, 3, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      for (let i = 0; i < frame.impulses.length; i++) {
        const imp = frame.impulses[i];
        const alpha = Math.max(0, 1 - imp.age / 0.55);
        const radius = 8 + Math.min(26, imp.magnitude * 0.45) + imp.age * 24;
        const alphaCss = alpha.toFixed(2);
        ctx.save();
        ctx.strokeStyle = `rgba(${pal.dangerRgb}, ${alphaCss})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(imp.x, imp.y, radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = `rgba(${pal.dangerRgb}, ${alphaCss})`;
        ctx.font = '600 11px "DINish", monospace';
        ctx.fillText(`${imp.magnitude} N·s`, imp.x + 8, imp.y - 6);
        ctx.restore();
      }
    },
    [width, height, gridPath]
  );

  useImperativeHandle(ref, () => ({ drawFrame: paint }), [paint]);

  useEffect(() => {
    paletteRef.current = resolvePalette(theme);
    if (lastFrameRef.current) {
      paint(lastFrameRef.current);
    }
  }, [theme, paint]);

  return (
    <div
      className="pointer-events-none absolute inset-0 z-30 overflow-hidden transition-opacity duration-200 ease-[var(--ease-out)]"
      style={{ opacity: visible ? 1 : 0 }}
    >
      <canvas ref={canvasRef} className="w-full h-full block" />
    </div>
  );
});
