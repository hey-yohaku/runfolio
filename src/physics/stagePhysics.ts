import * as planck from 'planck';

export type PhysicsPhase = 'rest' | 'burst' | 'drop' | 'empty' | 'flyin';

export interface BodySnapshot {
  id: string;
  label: string;
  /** Target rest center & dimensions in stage-local pixels */
  restX: number;
  restY: number;
  width: number;
  height: number;
  /** Current position in stage-local pixels */
  x: number;
  y: number;
  /** Current rotation in radians */
  angle: number;
  /** Linear velocity in px/s */
  vx: number;
  vy: number;
  speedPx: number;
  state: 'locked' | 'free' | 'out' | 'flying';
  /** 0..1 progress during Fly-in */
  flyProgress: number;
}

export interface ImpulseEvent {
  x: number;
  y: number;
  magnitude: number; // N·s
  age: number; // seconds
}

export interface PhysicsFrame {
  phase: PhysicsPhase;
  elapsed: number;
  floorOn: boolean;
  kineticEnergyJ: number;
  peakEnergyJ: number;
  energyHistory: number[];
  bodies: BodySnapshot[];
  impulses: ImpulseEvent[];
}

export interface PlateRect {
  id: string;
  label: string;
  x: number;
  y: number;
  width: number;
  height: number;
}

interface InternalBody {
  id: string;
  label: string;
  restX: number;
  restY: number;
  width: number;
  height: number;
  body: planck.Body;
  flyStartX: number;
  flyStartY: number;
  flyStartAngle: number;
  flyDelay: number;
}

const PPM = 80; // Pixels per physics meter
const FIXED_DT = 1 / 120; // Authentic 120Hz Box2D stepping
const BURST_DURATION = 1.15;
const DROP_END = 1.88;
const EMPTY_END = 2.02;
const FLYIN_DURATION = 0.7; // Ease out power 4.0 · 700ms
const FLYIN_STAGGER = 0.085;

function easeOutPower4(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - clamped, 4);
}

/**
 * Real Planck.js (Box2D) 120Hz rigid-body choreography controller matching
 * Motion®'s Burst -> Drop -> Empty -> Fly-in (Ease out power 4.0 · 700ms) arc.
 */
export class StagePhysicsEngine {
  private world: planck.World | null = null;
  private floorBody: planck.Body | null = null;
  private items: InternalBody[] = [];
  private impulses: ImpulseEvent[] = [];
  private energyHistory: number[] = [];
  private peakEnergyJ = 0;
  private phase: PhysicsPhase = 'rest';
  private elapsed = 0;
  private accumulator = 0;
  private stageHeight = 800;
  private rafId = 0;
  private lastTs = 0;
  private swapped = false;

  private onFrame: (frame: PhysicsFrame) => void;
  private onEmptySwap?: () => void;
  private onComplete?: () => void;

  constructor(callbacks: {
    onFrame: (frame: PhysicsFrame) => void;
    onEmptySwap?: () => void;
    onComplete?: () => void;
  }) {
    this.onFrame = callbacks.onFrame;
    this.onEmptySwap = callbacks.onEmptySwap;
    this.onComplete = callbacks.onComplete;
  }

  public isRunning(): boolean {
    return this.phase !== 'rest';
  }

  public stop(): void {
    if (this.rafId) {
      cancelAnimationFrame(this.rafId);
      this.rafId = 0;
    }
    this.phase = 'rest';
    this.world = null;
    this.floorBody = null;
    this.items = [];
    this.impulses = [];
  }

  public start(
    plates: PlateRect[],
    stageWidth: number,
    stageHeight: number,
    onEmptySwap?: () => void
  ): void {
    this.stop();
    if (plates.length === 0) return;

    this.onEmptySwap = onEmptySwap;
    this.swapped = false;
    this.stageHeight = Math.max(stageHeight, 520);
    this.elapsed = 0;
    this.accumulator = 0;
    this.peakEnergyJ = 0;
    this.energyHistory = [];
    this.impulses = [];
    this.phase = 'burst';

    const world = new planck.World({
      gravity: planck.Vec2(0, 26),
    });
    this.world = world;

    const wM = stageWidth / PPM;
    const hM = this.stageHeight / PPM;
    const wallT = 0.6;

    // Closed arena walls (top, left, right)
    const createWall = (cx: number, cy: number, hw: number, hh: number) => {
      const b = world.createBody({ type: 'static', position: planck.Vec2(cx, cy) });
      b.createFixture(planck.Box(hw, hh), { restitution: 0.55, friction: 0.25 });
      return b;
    };

    createWall(wM / 2, -wallT, wM / 2 + 2, wallT); // Ceiling
    createWall(-wallT, hM / 2, wallT, hM + 4); // Left wall
    createWall(wM + wallT, hM / 2, wallT, hM + 4); // Right wall
    this.floorBody = createWall(wM / 2, hM + wallT, wM / 2 + 2, wallT); // Removable floor

    // Record real post-solve collision impulses in N·s
    world.on('post-solve', (contact, impulse) => {
      const normalImpulse = impulse.normalImpulses[0] ?? 0;
      if (normalImpulse < 0.8) return;
      const wm = contact.getWorldManifold(null);
      if (!wm || wm.points.length === 0) return;
      const pt = wm.points[0];
      this.impulses.push({
        x: pt.x * PPM,
        y: pt.y * PPM,
        magnitude: Number((normalImpulse * 3.8).toFixed(1)),
        age: 0,
      });
      if (this.impulses.length > 18) this.impulses.shift();
    });

    // Spawn rigid bodies with real area-based mass & upward/outward burst velocities
    this.items = plates.map((p, idx) => {
      const cx = (p.x + p.width / 2) / PPM;
      const cy = (p.y + p.height / 2) / PPM;
      const body = world.createBody({
        type: 'dynamic',
        position: planck.Vec2(cx, cy),
        linearDamping: 0.14,
        angularDamping: 0.28,
      });

      body.createFixture(planck.Box(p.width / (2 * PPM), p.height / (2 * PPM)), {
        density: 1.15,
        restitution: 0.52,
        friction: 0.3,
      });

      // Deterministic energetic burst kick outward & upward (no hand-keyframed paths)
      const spreadX = (cx - wM / 2) * 3.4 + (idx % 2 === 0 ? -2.8 : 2.8);
      const kickY = -(9.8 + (idx % 3) * 2.2);
      const spin = (idx % 2 === 0 ? -1 : 1) * (1.8 + (idx % 3) * 0.9);
      body.setLinearVelocity(planck.Vec2(spreadX, kickY));
      body.setAngularVelocity(spin);

      return {
        id: p.id,
        label: p.label,
        restX: p.x + p.width / 2,
        restY: p.y + p.height / 2,
        width: p.width,
        height: p.height,
        body,
        flyStartX: p.x + p.width / 2,
        flyStartY: this.stageHeight + p.height + 180,
        flyStartAngle: (idx % 2 === 0 ? -1 : 1) * 0.18,
        flyDelay: idx * FLYIN_STAGGER,
      };
    });

    this.lastTs = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    const rawDt = Math.min(0.05, Math.max(0.001, (now - this.lastTs) / 1000));
    this.lastTs = now;
    this.elapsed += rawDt;

    // Age & prune collision impulse markers
    for (let i = this.impulses.length - 1; i >= 0; i--) {
      this.impulses[i].age += rawDt;
      if (this.impulses[i].age > 0.55) this.impulses.splice(i, 1);
    }

    const totalFlyTime =
      EMPTY_END + (this.items.length - 1) * FLYIN_STAGGER + FLYIN_DURATION + 0.08;

    // Phase transitions
    if (this.elapsed < BURST_DURATION) {
      this.phase = 'burst';
    } else if (this.elapsed < DROP_END) {
      if (this.phase === 'burst' && this.floorBody && this.world) {
        // Drop the floor!
        this.world.destroyBody(this.floorBody);
        this.floorBody = null;
        // Subtle downward nudge so bodies clear cleanly even if resting
        for (const item of this.items) {
          const vel = item.body.getLinearVelocity();
          item.body.setLinearVelocity(planck.Vec2(vel.x * 0.65, Math.max(vel.y, 4.5)));
        }
      }
      this.phase = 'drop';
    } else if (this.elapsed < EMPTY_END) {
      this.phase = 'empty';
      if (!this.swapped) {
        this.swapped = true;
        this.onEmptySwap?.();
      }
    } else if (this.elapsed < totalFlyTime) {
      if (this.phase !== 'flyin') {
        if (!this.swapped) {
          this.swapped = true;
          this.onEmptySwap?.();
        }
        // Seed crisp staggered upward Fly-in start coordinates beneath stage
        this.items.forEach((item, idx) => {
          item.flyStartX = item.restX + (idx % 2 === 0 ? -24 : 24);
          item.flyStartY = this.stageHeight + item.height * 0.65 + 140;
          item.flyStartAngle = (idx % 2 === 0 ? -1 : 1) * 0.14;
        });
      }
      this.phase = 'flyin';
    } else {
      // Completed — lock cleanly back to exact static CSS grid rest
      this.phase = 'rest';
      this.emitRestFrame();
      this.stop();
      this.onComplete?.();
      return;
    }

    // Step 120Hz Box2D physics during Burst & Drop
    if ((this.phase === 'burst' || this.phase === 'drop') && this.world) {
      this.accumulator += rawDt;
      let steps = 0;
      while (this.accumulator >= FIXED_DT && steps < 8) {
        this.world.step(FIXED_DT, 8, 3);
        this.accumulator -= FIXED_DT;
        steps += 1;
      }
    }

    this.emitLiveFrame();
    this.rafId = requestAnimationFrame(this.tick);
  };

  private emitLiveFrame(): void {
    let totalEnergyJ = 0;
    const snapshots: BodySnapshot[] = this.items.map((item) => {
      if (this.phase === 'burst' || this.phase === 'drop') {
        const pos = item.body.getPosition();
        const vel = item.body.getLinearVelocity();
        const x = pos.x * PPM;
        const y = pos.y * PPM;
        const vx = vel.x * PPM;
        const vy = vel.y * PPM;
        const speedM = Math.hypot(vel.x, vel.y);
        const mass = item.body.getMass();
        const inertia = item.body.getInertia();
        const omega = item.body.getAngularVelocity();
        const ke = 0.5 * mass * speedM * speedM + 0.5 * inertia * omega * omega;
        totalEnergyJ += ke * 140; // Scaled to readable Joules range for HUD curve

        const isOut = y - item.height / 2 > this.stageHeight + 30;
        return {
          id: item.id,
          label: item.label,
          restX: item.restX,
          restY: item.restY,
          width: item.width,
          height: item.height,
          x,
          y,
          angle: item.body.getAngle(),
          vx,
          vy,
          speedPx: Math.round(Math.hypot(vx, vy)),
          state: isOut ? 'out' : 'free',
          flyProgress: 0,
        };
      }

      if (this.phase === 'empty') {
        return {
          id: item.id,
          label: item.label,
          restX: item.restX,
          restY: item.restY,
          width: item.width,
          height: item.height,
          x: item.restX,
          y: this.stageHeight + item.height + 240,
          angle: 0,
          vx: 0,
          vy: 0,
          speedPx: 0,
          state: 'out',
          flyProgress: 0,
        };
      }

      // Fly-in with exact Ease out power 4.0 · 700ms
      const localT = (this.elapsed - EMPTY_END - item.flyDelay) / FLYIN_DURATION;
      const clampedT = Math.max(0, Math.min(1, localT));
      const eased = easeOutPower4(clampedT);
      const x = item.flyStartX + (item.restX - item.flyStartX) * eased;
      const y = item.flyStartY + (item.restY - item.flyStartY) * eased;
      const angle = item.flyStartAngle * (1 - eased);

      // Analytical derivative of 1 - (1 - t)^4 is 4*(1 - t)^3
      const deriv = localT > 0 && localT < 1 ? 4 * Math.pow(1 - clampedT, 3) / FLYIN_DURATION : 0;
      const vy = (item.restY - item.flyStartY) * deriv;
      const vx = (item.restX - item.flyStartX) * deriv;
      const speedPx = Math.round(Math.hypot(vx, vy));
      totalEnergyJ += speedPx * 4.2;

      return {
        id: item.id,
        label: item.label,
        restX: item.restX,
        restY: item.restY,
        width: item.width,
        height: item.height,
        x,
        y,
        angle,
        vx,
        vy,
        speedPx,
        state: clampedT >= 1 ? 'locked' : clampedT <= 0 ? 'out' : 'flying',
        flyProgress: clampedT,
      };
    });

    if (totalEnergyJ > this.peakEnergyJ) this.peakEnergyJ = totalEnergyJ;
    this.energyHistory.push(totalEnergyJ);
    if (this.energyHistory.length > 90) this.energyHistory.shift();

    this.onFrame({
      phase: this.phase,
      elapsed: this.elapsed,
      floorOn: this.floorBody !== null,
      kineticEnergyJ: totalEnergyJ,
      peakEnergyJ: this.peakEnergyJ,
      energyHistory: [...this.energyHistory],
      bodies: snapshots,
      impulses: [...this.impulses],
    });
  }

  private emitRestFrame(): void {
    this.onFrame({
      phase: 'rest',
      elapsed: this.elapsed,
      floorOn: true,
      kineticEnergyJ: 0,
      peakEnergyJ: this.peakEnergyJ,
      energyHistory: [...this.energyHistory, 0],
      bodies: this.items.map((item) => ({
        id: item.id,
        label: item.label,
        restX: item.restX,
        restY: item.restY,
        width: item.width,
        height: item.height,
        x: item.restX,
        y: item.restY,
        angle: 0,
        vx: 0,
        vy: 0,
        speedPx: 0,
        state: 'locked',
        flyProgress: 1,
      })),
      impulses: [],
    });
  }
}
