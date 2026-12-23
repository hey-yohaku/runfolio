import * as planck from 'planck';

export type PhysicsPhase = 'rest' | 'burst' | 'drop' | 'empty' | 'flyin';

export interface BodySnapshot {
  id: string;
  label: string;
  /** Target rest center & full 1.0x rest-slot dimensions in initial arena pixels */
  restX: number;
  restY: number;
  origWidth: number;
  origHeight: number;
  /** Unscaled rest-slot dimensions (matches origWidth / origHeight) */
  width: number;
  height: number;
  /** Target demolding scale factor during burst/drop (1.0 desktop, 0.74 tablet, 0.66 phone) */
  bodyScale: number;
  /** Live scale factor (1.0 -> bodyScale -> 1.0) */
  scale: number;
  /** Current rigid-body center in arena pixels */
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
  bottomFloorOffset: number;
  scrollDy: number;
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
  bodyScale?: number;
}

export interface StagePhysicsOptions {
  /** Demolding scale factor (1.0 desktop, 0.74 tablet, 0.66 phone) */
  bodyScale?: number;
  /** Top ceiling Y in arena pixels (0 desktop, 68 mobile/tablet below fixed header) */
  topWallY?: number;
  /** Bottom floor inset from stageHeight in arena pixels (2 desktop, 12 mobile/tablet) */
  bottomFloorOffset?: number;
  /** Enable viewport-chamber spawn clamping, radial burst kick, and scroll-safe restore */
  isViewportChamber?: boolean;
  /** Live scroll delta (window.scrollY - startScrollY) reader for viewport chamber */
  getScrollOffset?: () => number;
}

interface InternalBody {
  id: string;
  label: string;
  restX: number;
  restY: number;
  origWidth: number;
  origHeight: number;
  bodyScale: number;
  clampOffsetX: number;
  clampOffsetY: number;
  body: planck.Body;
  flyStartX: number;
  flyStartY: number;
  flyStartAngle: number;
  flyDelay: number;
  snapshot: BodySnapshot;
}

const PPM = 80; // Pixels per physics meter
const FIXED_DT = 1 / 120; // Authentic 120Hz Box2D stepping
const BURST_DEMOLD_SEC = 0.14; // Smooth 1.0 -> bodyScale demolding ramp
const BURST_DURATION = 1.15;
const DROP_END = 1.88;
const EMPTY_END = 2.02;
const FLYIN_DURATION = 0.7; // Ease out power 4.0 · 700ms
const FLYIN_STAGGER = 0.085;

function easeOutCubic(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  const inv = 1 - clamped;
  return 1 - inv * inv * inv;
}

function easeOutPower4(t: number): number {
  const clamped = Math.max(0, Math.min(1, t));
  return 1 - Math.pow(1 - clamped, 4);
}

function clampSafe(val: number, min: number, max: number): number {
  if (min > max) return (min + max) * 0.5;
  return Math.max(min, Math.min(max, val));
}

/**
 * Real Planck.js (Box2D) 120Hz rigid-body choreography controller matching
 * Motion®'s Burst -> Drop -> Empty -> Fly-in (Ease out power 4.0 · 700ms) arc
 * across both the 1060x740 desktop stage and the < 1100px Viewport Blueprint Chamber.
 */
export class StagePhysicsEngine {
  private world: planck.World | null = null;
  private floorBody: planck.Body | null = null;
  private items: InternalBody[] = [];
  private snapshotsOut: BodySnapshot[] = [];
  private impulses: ImpulseEvent[] = [];
  private frameOut: PhysicsFrame = {
    phase: 'rest',
    elapsed: 0,
    floorOn: true,
    bottomFloorOffset: 2,
    scrollDy: 0,
    bodies: [],
    impulses: [],
  };
  private phase: PhysicsPhase = 'rest';
  private elapsed = 0;
  private accumulator = 0;
  private stageHeight = 800;
  private bottomFloorOffset = 2;
  private isViewportChamber = false;
  private getScrollOffset?: () => number;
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
    this.snapshotsOut = [];
    this.impulses = [];
    this.getScrollOffset = undefined;
  }

  public start(
    plates: PlateRect[],
    stageWidth: number,
    stageHeight: number,
    onEmptySwap?: () => void,
    options?: StagePhysicsOptions
  ): void {
    this.stop();
    if (plates.length === 0) return;

    const isChamber = options?.isViewportChamber ?? false;
    const defaultBodyScale = options?.bodyScale ?? 1;
    const topWallY = options?.topWallY ?? 0;
    const bottomFloorOffset = options?.bottomFloorOffset ?? 2;

    this.onEmptySwap = onEmptySwap;
    this.isViewportChamber = isChamber;
    this.bottomFloorOffset = bottomFloorOffset;
    this.getScrollOffset = options?.getScrollOffset;
    this.swapped = false;
    this.stageHeight = isChamber ? Math.max(stageHeight, 240) : Math.max(stageHeight, 520);
    this.elapsed = 0;
    this.accumulator = 0;
    this.impulses = [];
    this.phase = 'burst';

    const world = new planck.World({
      gravity: planck.Vec2(0, 26),
    });
    this.world = world;

    const floorY = isChamber ? this.stageHeight - bottomFloorOffset : this.stageHeight;
    const wM = stageWidth / PPM;
    const hM = this.stageHeight / PPM;
    const topM = topWallY / PPM;
    const floorM = floorY / PPM;
    const wallT = 0.6;

    // Closed arena walls (ceiling at topWallY, left/right viewport/stage edges, removable floor)
    const createWall = (cx: number, cy: number, hw: number, hh: number) => {
      const b = world.createBody({ type: 'static', position: planck.Vec2(cx, cy) });
      b.createFixture(planck.Box(hw, hh), { restitution: 0.55, friction: 0.25 });
      return b;
    };

    createWall(wM / 2, topM - wallT, wM / 2 + 2, wallT); // Ceiling
    createWall(-wallT, hM / 2, wallT, hM + 4); // Left wall
    createWall(wM + wallT, hM / 2, wallT, hM + 4); // Right wall
    this.floorBody = createWall(wM / 2, floorM + wallT, wM / 2 + 2, wallT); // Removable floor

    const minImpulse = isChamber ? 0.55 : 0.8;
    // Record real post-solve collision impulses in N·s
    world.on('post-solve', (contact, impulse) => {
      const normalImpulse = impulse.normalImpulses[0] ?? 0;
      if (normalImpulse < minImpulse) return;
      const wm = contact.getWorldManifold(null);
      if (!wm || wm.points.length === 0) return;
      const pt = wm.points[0];
      this.impulses.push({
        x: pt.x * PPM,
        y: pt.y * PPM,
        magnitude: Math.round(normalImpulse * 38) / 10,
        age: 0,
      });
      if (this.impulses.length > 18) this.impulses.shift();
    });

    const originPlate = plates.find((p) => p.id === 'logo');
    const originX = originPlate ? originPlate.x + originPlate.width / 2 : stageWidth / 2;
    const originY = originPlate
      ? originPlate.y + originPlate.height / 2
      : (topWallY + floorY) / 2;

    // Spawn rigid bodies with real area-based mass & upward/outward burst velocities
    this.items = plates.map((p, idx) => {
      const origWidth = p.width;
      const origHeight = p.height;
      const itemScale = p.bodyScale ?? defaultBodyScale;
      const scaledW = origWidth * itemScale;
      const scaledH = origHeight * itemScale;

      const restX = p.x + origWidth / 2;
      const restY = p.y + origHeight / 2;

      const spawnX = isChamber
        ? clampSafe(restX, scaledW / 2 + 6, stageWidth - scaledW / 2 - 6)
        : restX;
      const spawnY = isChamber
        ? clampSafe(restY, topWallY + scaledH / 2 + 6, floorY - scaledH / 2 - 8)
        : restY;

      const cx = spawnX / PPM;
      const cy = spawnY / PPM;
      const body = world.createBody({
        type: 'dynamic',
        position: planck.Vec2(cx, cy),
        linearDamping: 0.14,
        angularDamping: 0.28,
      });

      body.createFixture(planck.Box(scaledW / (2 * PPM), scaledH / (2 * PPM)), {
        density: 1.15,
        restitution: isChamber ? 0.58 : 0.52,
        friction: isChamber ? 0.24 : 0.3,
      });

      if (isChamber) {
        // Energetic radial + upward kick away from MotionPlate with crisp ±2.4–4.2 rad/s spin
        const relX = (spawnX - originX) / Math.max(120, stageWidth * 0.5);
        const relY = (spawnY - originY) / Math.max(180, (floorY - topWallY) * 0.5);
        const altSign = idx % 2 === 0 ? -1 : 1;
        const radialX =
          Math.abs(relX) > 0.14
            ? Math.sign(relX) * (2.2 + Math.min(1.4, Math.abs(relX)) * 2.1)
            : altSign * 3.3;
        const spreadX = radialX + altSign * (1.35 + (idx % 3) * 0.85);
        const upwardBoost = relY < -0.1 ? 1.5 : 0;
        const kickY = -(10.6 + (idx % 3) * 2.1 + upwardBoost);
        const spin = altSign * (2.4 + (idx % 4) * 0.6);
        body.setLinearVelocity(planck.Vec2(spreadX, kickY));
        body.setAngularVelocity(spin);
      } else {
        // Desktop (>= 1100px): exact original deterministic burst kick
        const spreadX = (cx - wM / 2) * 3.4 + (idx % 2 === 0 ? -2.8 : 2.8);
        const kickY = -(9.8 + (idx % 3) * 2.2);
        const spin = (idx % 2 === 0 ? -1 : 1) * (1.8 + (idx % 3) * 0.9);
        body.setLinearVelocity(planck.Vec2(spreadX, kickY));
        body.setAngularVelocity(spin);
      }

      return {
        id: p.id,
        label: p.label,
        restX,
        restY,
        origWidth,
        origHeight,
        bodyScale: itemScale,
        clampOffsetX: restX - spawnX,
        clampOffsetY: restY - spawnY,
        body,
        flyStartX: restX,
        flyStartY: this.stageHeight + scaledH + 180,
        flyStartAngle: (idx % 2 === 0 ? -1 : 1) * 0.18,
        flyDelay: idx * FLYIN_STAGGER,
        snapshot: {
          id: p.id,
          label: p.label,
          restX,
          restY,
          origWidth,
          origHeight,
          width: origWidth,
          height: origHeight,
          bodyScale: itemScale,
          scale: 1,
          x: restX,
          y: restY,
          angle: 0,
          vx: 0,
          vy: 0,
          speedPx: 0,
          state: 'free',
          flyProgress: 0,
        },
      };
    });
    this.snapshotsOut = this.items.map((item) => item.snapshot);

    this.lastTs = performance.now();
    this.rafId = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    const rawDt = Math.min(0.05, Math.max(0.001, Math.max(0, now - this.lastTs) / 1000));
    this.lastTs = now;
    this.elapsed += rawDt;

    // Age & prune collision impulse markers
    for (let i = this.impulses.length - 1; i >= 0; i--) {
      this.impulses[i].age += rawDt;
      if (this.impulses[i].age > 0.55) this.impulses.splice(i, 1);
    }

    const holdAfterLock = this.isViewportChamber ? 0.18 : 0.08;
    const totalFlyTime =
      EMPTY_END + (this.items.length - 1) * FLYIN_STAGGER + FLYIN_DURATION + holdAfterLock;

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
        const scrollDy = this.isViewportChamber ? (this.getScrollOffset?.() ?? 0) : 0;
        // Seed crisp staggered upward Fly-in start coordinates beneath stage/viewport
        this.items.forEach((item, idx) => {
          if (this.isViewportChamber) {
            const scaledH = item.origHeight * item.bodyScale;
            const targetY = item.restY - scrollDy;
            item.flyStartX = item.restX + (idx % 2 === 0 ? -18 : 18);
            item.flyStartY = Math.max(this.stageHeight + scaledH + 120, targetY + 160);
            item.flyStartAngle = (idx % 2 === 0 ? -1 : 1) * 0.14;
          } else {
            item.flyStartX = item.restX + (idx % 2 === 0 ? -24 : 24);
            item.flyStartY = this.stageHeight + item.origHeight * 0.65 + 140;
            item.flyStartAngle = (idx % 2 === 0 ? -1 : 1) * 0.14;
          }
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
    const scrollDy = this.isViewportChamber ? (this.getScrollOffset?.() ?? 0) : 0;
    const demoldProgress =
      this.phase === 'burst' ? easeOutCubic(this.elapsed / BURST_DEMOLD_SEC) : 1;
    const clampDecay = 1 - demoldProgress;

    for (let i = 0; i < this.items.length; i++) {
      const item = this.items[i];
      const snap = item.snapshot;

      if (this.phase === 'burst' || this.phase === 'drop') {
        const pos = item.body.getPosition();
        const vel = item.body.getLinearVelocity();
        const liveScale =
          this.phase === 'burst'
            ? 1 + (item.bodyScale - 1) * demoldProgress
            : item.bodyScale;
        const x = pos.x * PPM + item.clampOffsetX * clampDecay;
        const y = pos.y * PPM + item.clampOffsetY * clampDecay;
        const vx = vel.x * PPM;
        const vy = vel.y * PPM;
        const outExtentY = this.isViewportChamber
          ? 0.5 * Math.hypot(item.origWidth * liveScale, item.origHeight * liveScale)
          : item.origHeight / 2;

        snap.x = x;
        snap.y = y;
        snap.angle = item.body.getAngle();
        snap.scale = liveScale;
        snap.vx = vx;
        snap.vy = vy;
        snap.speedPx = Math.round(Math.hypot(vx, vy));
        snap.state = y - outExtentY > this.stageHeight + 30 ? 'out' : 'free';
        snap.flyProgress = 0;
        continue;
      }

      if (this.phase === 'empty') {
        snap.x = item.restX;
        snap.y = this.stageHeight + item.origHeight * item.bodyScale + 240;
        snap.angle = 0;
        snap.scale = item.bodyScale;
        snap.vx = 0;
        snap.vy = 0;
        snap.speedPx = 0;
        snap.state = 'out';
        snap.flyProgress = 0;
        continue;
      }

      // Fly-in with exact Ease out power 4.0 · 700ms (bodyScale -> 1.0, restY - scrollDy)
      const localT = (this.elapsed - EMPTY_END - item.flyDelay) / FLYIN_DURATION;
      const clampedT = Math.max(0, Math.min(1, localT));
      const eased = easeOutPower4(clampedT);
      const targetX = item.restX;
      const targetY = item.restY - scrollDy;
      const x = item.flyStartX + (targetX - item.flyStartX) * eased;
      const y = item.flyStartY + (targetY - item.flyStartY) * eased;
      const angle = item.flyStartAngle * (1 - eased);
      const scale = item.bodyScale + (1 - item.bodyScale) * eased;

      // Analytical derivative of 1 - (1 - t)^4 is 4*(1 - t)^3
      const deriv = localT > 0 && localT < 1 ? (4 * Math.pow(1 - clampedT, 3)) / FLYIN_DURATION : 0;
      const vy = (targetY - item.flyStartY) * deriv;
      const vx = (targetX - item.flyStartX) * deriv;

      snap.x = x;
      snap.y = y;
      snap.angle = angle;
      snap.scale = scale;
      snap.vx = vx;
      snap.vy = vy;
      snap.speedPx = Math.round(Math.hypot(vx, vy));
      snap.state = clampedT >= 1 ? 'locked' : clampedT <= 0 ? 'out' : 'flying';
      snap.flyProgress = clampedT;
    }

    this.frameOut.phase = this.phase;
    this.frameOut.elapsed = this.elapsed;
    this.frameOut.floorOn = this.floorBody !== null;
    this.frameOut.bottomFloorOffset = this.bottomFloorOffset;
    this.frameOut.scrollDy = scrollDy;
    this.frameOut.bodies = this.snapshotsOut;
    this.frameOut.impulses = this.impulses;
    this.onFrame(this.frameOut);
  }

  private emitRestFrame(): void {
    const scrollDy = this.isViewportChamber ? (this.getScrollOffset?.() ?? 0) : 0;
    for (let i = 0; i < this.items.length; i++) {
      const item = this.items[i];
      const snap = item.snapshot;
      snap.x = item.restX;
      snap.y = item.restY - scrollDy;
      snap.angle = 0;
      snap.scale = 1;
      snap.vx = 0;
      snap.vy = 0;
      snap.speedPx = 0;
      snap.state = 'locked';
      snap.flyProgress = 1;
    }

    this.frameOut.phase = 'rest';
    this.frameOut.elapsed = this.elapsed;
    this.frameOut.floorOn = true;
    this.frameOut.bottomFloorOffset = this.bottomFloorOffset;
    this.frameOut.scrollDy = scrollDy;
    this.frameOut.bodies = this.snapshotsOut;
    this.frameOut.impulses = [];
    this.onFrame(this.frameOut);
  }
}
