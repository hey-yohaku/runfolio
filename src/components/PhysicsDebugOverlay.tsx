import { forwardRef, useCallback, useEffect, useImperativeHandle, useRef } from 'react';
import type { PhysicsFrame } from '../physics/stagePhysics';

export interface PhysicsDebugOverlayHandle {
  drawFrame: (frame: PhysicsFrame | null) => void;
}

interface PhysicsDebugOverlayProps {
  width: number;
  height: number;
  visible?: boolean;
}

const PHASES: { id: PhysicsFrame['phase']; label: string }[] = [
  { id: 'burst', label: 'Burst' },
  { id: 'drop', label: 'Drop' },
  { id: 'empty', label: 'Empty' },
  { id: 'flyin', label: 'Fly-in' },
  { id: 'rest', label: 'Rest' },
];

/**
 * Live 2D Box2D wireframe & kinetic energy telemetry overlay inspired by
 * Motion®'s "Built on Real Physics" debug render.
 * Imperatively updated via ref so 120Hz physics triggers zero React re-renders.
 */
export const PhysicsDebugOverlay = forwardRef<
  PhysicsDebugOverlayHandle,
  PhysicsDebugOverlayProps
>(function PhysicsDebugOverlay({ width, height, visible = true }, ref) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const lastFrameRef = useRef<PhysicsFrame | null>(null);
  const energyRef = useRef<HTMLSpanElement | null>(null);
  const peakRef = useRef<HTMLSpanElement | null>(null);
  const floorRef = useRef<HTMLSpanElement | null>(null);
  const sparkPathRef = useRef<SVGPathElement | null>(null);
  const phaseRefs = useRef<Record<string, HTMLSpanElement | null>>({});
  const phaseGlyphRefs = useRef<Record<string, HTMLSpanElement | null>>({});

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

      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, width, height);

      // Subtle 28px engineering graph paper grid
      ctx.strokeStyle = 'rgba(82, 91, 206, 0.14)';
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

      // Update lightweight HUD readouts directly via DOM refs (no React re-render)
      if (energyRef.current) {
        energyRef.current.textContent = frame
          ? `${(frame.kineticEnergyJ / 1000).toFixed(2)} kJ`
          : '0.00 kJ';
      }
      if (peakRef.current) {
        peakRef.current.textContent = `PEAK ${((frame?.peakEnergyJ ?? 0) / 1000).toFixed(1)} kJ`;
      }
      if (floorRef.current) {
        floorRef.current.textContent = frame?.floorOn ?? true ? 'FLOOR ON' : 'FLOOR OFF';
      }
      if (sparkPathRef.current) {
        const history = frame?.energyHistory ?? [];
        const maxLog = Math.log10(Math.max(frame?.peakEnergyJ ?? 100, 100) + 1);
        const sparkPath =
          history.length >= 2
            ? history
                .map((val, idx) => {
                  const x = (idx / (history.length - 1)) * 160;
                  const norm = Math.log10(Math.max(0, val) + 1) / Math.max(maxLog, 1);
                  const y = 32 - norm * 28;
                  return `${idx === 0 ? 'M' : 'L'} ${x.toFixed(1)} ${y.toFixed(1)}`;
                })
                .join(' ')
            : 'M 0 32 L 160 32';
        sparkPathRef.current.setAttribute('d', sparkPath);
      }

      const currentPhase = frame?.phase ?? 'rest';
      for (const p of PHASES) {
        const active = currentPhase === p.id;
        const el = phaseRefs.current[p.id];
        if (el) {
          el.style.color = active ? 'var(--iris)' : 'var(--ink-muted)';
          el.style.fontWeight = active ? '700' : '400';
        }
        const glyph = phaseGlyphRefs.current[p.id];
        if (glyph) {
          glyph.textContent = active ? '◆' : '◇';
        }
      }

      if (!frame) return;

      // Floor status line at bottom of arena
      ctx.save();
      ctx.strokeStyle = frame.floorOn ? '#525bce' : 'rgba(239, 68, 68, 0.6)';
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
          b.state === 'locked' ? 'rgba(82, 91, 206, 0.85)' : 'rgba(82, 91, 206, 0.35)';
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
            ? 'rgba(82, 91, 206, 0.08)'
            : 'rgba(82, 91, 206, 0.14)';
        ctx.strokeStyle = '#525bce';
        ctx.lineWidth = 1.5;
        ctx.fillRect(-b.width / 2, -b.height / 2, b.width, b.height);
        ctx.strokeRect(-b.width / 2, -b.height / 2, b.width, b.height);

        ctx.beginPath();
        ctx.moveTo(-6, 0);
        ctx.lineTo(6, 0);
        ctx.moveTo(0, -6);
        ctx.lineTo(0, 6);
        ctx.stroke();

        ctx.fillStyle = '#525bce';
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
          ctx.strokeStyle = '#e11d48';
          ctx.lineWidth = 1.6;
          ctx.beginPath();
          ctx.moveTo(b.x, b.y);
          ctx.lineTo(ex, ey);
          ctx.stroke();
          ctx.fillStyle = '#e11d48';
          ctx.beginPath();
          ctx.arc(ex, ey, 3, 0, Math.PI * 2);
          ctx.fill();
          ctx.restore();
        }
      }

      for (const imp of frame.impulses) {
        const alpha = Math.max(0, 1 - imp.age / 0.55);
        const radius = 8 + Math.min(26, imp.magnitude * 0.45) + imp.age * 24;
        ctx.save();
        ctx.strokeStyle = `rgba(225, 29, 72, ${alpha.toFixed(2)})`;
        ctx.lineWidth = 1.5;
        ctx.beginPath();
        ctx.arc(imp.x, imp.y, radius, 0, Math.PI * 2);
        ctx.stroke();
        ctx.fillStyle = `rgba(225, 29, 72, ${alpha.toFixed(2)})`;
        ctx.font = '600 11px "DINish", monospace';
        ctx.fillText(`${imp.magnitude} N·s`, imp.x + 8, imp.y - 6);
        ctx.restore();
      }
    },
    [width, height]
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

      {/* Top-Left Live Kinetic Energy Telemetry HUD */}
      <div
        className="absolute top-3 left-3 px-3 py-2 rounded-[4px] border text-[11px] font-din"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--iris)',
          color: 'var(--ink)',
        }}
      >
        <div className="flex items-center justify-between gap-4 mb-1">
          <span className="font-semibold" style={{ color: 'var(--iris)' }}>
            PLANCK.JS · 120 HZ
          </span>
          <span ref={energyRef}>0.00 kJ</span>
        </div>
        <svg viewBox="0 0 160 34" className="w-40 h-8 overflow-visible">
          <path
            ref={sparkPathRef}
            d="M 0 32 L 160 32"
            fill="none"
            stroke="var(--iris)"
            strokeWidth="1.6"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        <div className="flex items-center justify-between text-[11px] mt-0.5" style={{ color: 'var(--ink-muted)' }}>
          <span ref={peakRef}>PEAK 0.0 kJ</span>
          <span ref={floorRef}>FLOOR ON</span>
        </div>
      </div>

      {/* Bottom Phase & Easing Timeline Bar */}
      <div
        className="absolute bottom-3 left-1/2 -translate-x-1/2 max-w-[calc(100%-24px)] px-3 py-1.5 rounded-[4px] border flex flex-wrap items-center justify-center gap-x-2.5 gap-y-1 sm:gap-3 text-[11px] font-din"
        style={{
          backgroundColor: 'var(--surface)',
          borderColor: 'var(--line-strong)',
          color: 'var(--ink-secondary)',
        }}
      >
        {PHASES.map((p) => {
          const active = p.id === 'rest';
          return (
            <span
              key={p.id}
              ref={(el) => {
                phaseRefs.current[p.id] = el;
              }}
              className="inline-flex items-center gap-1"
              style={{
                color: active ? 'var(--iris)' : 'var(--ink-muted)',
                fontWeight: active ? 700 : 400,
              }}
            >
              <span
                ref={(el) => {
                  phaseGlyphRefs.current[p.id] = el;
                }}
                aria-hidden="true"
              >
                {active ? '◆' : '◇'}
              </span>
              <span>{p.label}</span>
            </span>
          );
        })}
        <span className="hidden sm:inline pl-2 border-l" style={{ borderColor: 'var(--line)', color: 'var(--ink-muted)' }}>
          Ease out p4 · 700ms
        </span>
      </div>
    </div>
  );
});
