import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react';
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

/**
 * Live 2D Box2D wireframe & collision impulse overlay shown during CLICK · MOTION
 * burst/drop phases and cleanly hidden during fly-in restore.
 * Imperatively updated via ref so 120Hz physics triggers zero React re-renders.
 */
export const PhysicsDebugOverlay = forwardRef<
  PhysicsDebugOverlayHandle,
  PhysicsDebugOverlayProps
>(function PhysicsDebugOverlay({ width, height, theme, visible = true }, ref) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastFrameRef = useRef<PhysicsFrame | null>(null);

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
      }

      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      const isDark = theme === 'dark';
      const css = getComputedStyle(document.documentElement);
      const irisSolid =
        css.getPropertyValue('--iris').trim() || (isDark ? '#7c85f2' : '#525bce');
      const irisRgb =
        css.getPropertyValue('--iris-rgb').trim() || (isDark ? '124, 133, 242' : '82, 91, 206');
      const danger =
        css.getPropertyValue('--danger').trim() || (isDark ? '#fb7185' : '#e11d48');
      const dangerRgb =
        css.getPropertyValue('--danger-rgb').trim() || (isDark ? '251, 113, 133' : '225, 29, 72');

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      // Subtle 28px engineering graph paper grid
      ctx.strokeStyle = `rgba(${irisRgb}, ${isDark ? 0.16 : 0.12})`;
      ctx.lineWidth = 1;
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

      if (!frame) return;

      // Floor status line at bottom of arena
      ctx.save();
      ctx.strokeStyle = frame.floorOn ? irisSolid : `rgba(${dangerRgb}, 0.65)`;
      ctx.lineWidth = 2;
      if (!frame.floorOn) ctx.setLineDash([6, 6]);
      ctx.beginPath();
      ctx.moveTo(0, height - 2);
      ctx.lineTo(width, height - 2);
      ctx.stroke();
      ctx.restore();

      // Draw target dashed slots & live rotated rigid bodies + velocity vectors
      for (const b of frame.bodies) {
        ctx.save();
        ctx.strokeStyle =
          b.state === 'locked'
            ? `rgba(${irisRgb}, 0.85)`
            : `rgba(${irisRgb}, 0.36)`;
        ctx.lineWidth = b.state === 'locked' ? 1.5 : 1;
        if (b.state !== 'locked') ctx.setLineDash([4, 4]);
        ctx.strokeRect(
          b.restX - b.width / 2,
          b.restY - b.height / 2,
          b.width,
          b.height
        );
        ctx.restore();

        if (b.state === 'out') continue;

        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(b.angle);
        ctx.fillStyle =
          b.state === 'locked'
            ? `rgba(${irisRgb}, 0.08)`
            : `rgba(${irisRgb}, 0.14)`;
        ctx.strokeStyle = irisSolid;
        ctx.lineWidth = 1.5;
        ctx.fillRect(-b.width / 2, -b.height / 2, b.width, b.height);
        ctx.strokeRect(-b.width / 2, -b.height / 2, b.width, b.height);

        ctx.beginPath();
        ctx.moveTo(-6, 0);
        ctx.lineTo(6, 0);
        ctx.moveTo(0, -6);
        ctx.lineTo(0, 6);
        ctx.stroke();

        ctx.fillStyle = irisSolid;
        ctx.font = '600 11px "DINish", monospace';
        ctx.fillText(
          `${b.label.toUpperCase()} · ${b.speedPx} px/s`,
          -b.width / 2 + 8,
          -b.height / 2 + 16
        );
        ctx.restore();

        if (b.speedPx > 35) {
          const scale = 0.14;
          const ex = b.x + b.vx * scale;
          const ey = b.y + b.vy * scale;
          ctx.save();
          ctx.strokeStyle = danger;
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(b.x, b.y);
          ctx.lineTo(ex, ey);
          ctx.stroke();
          ctx.fillStyle = danger;
          ctx.beginPath();
          ctx.arc(ex, ey, 3, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      for (const imp of frame.impulses) {
        const alpha = Math.max(0, 1 - imp.age / 0.55);
        const radius = 8 + Math.min(26, imp.magnitude * 0.45) + imp.age * 24;
        const impRgb = dangerRgb;
        ctx.save();
        ctx.strokeStyle = `rgba(${impRgb}, ${alpha.toFixed(2)})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(imp.x, imp.y, radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = `rgba(${impRgb}, ${alpha.toFixed(2)})`;
        ctx.font = '600 11px "DINish", monospace';
        ctx.fillText(`${imp.magnitude} N·s`, imp.x + 8, imp.y - 6);
        ctx.restore();
      }
    },
    [width, height, theme]
  );

  useImperativeHandle(ref, () => ({ drawFrame: paint }), [paint]);

  useEffect(() => {
    paint(lastFrameRef.current);
  }, [paint]);

  return (
    <div
      className="pointer-events-none absolute inset-0 z-30 overflow-hidden transition-opacity duration-200 ease-[var(--ease-out)]"
      style={{ opacity: visible ? 1 : 0 }}
    >
      <canvas ref={canvasRef} className="w-full h-full block" />
    </div>
  );
});
