import type { KartViewConfig } from '../config';
import type { DriftView } from '../sim/car/car';
import type { Vec3 } from '../sim/quat';
import { FLAME, SPARK, SPARK_HOT, toLinear, type Rgb } from './palette';

/**
 * The drift's effects as plain numbers (docs/VISUAL_BAR.md, "The car, sparks
 * and flame"), drawn as sprites by `carView.ts` (Tane, 6h-5: sprites and
 * bloom). Everything is worked out from the simulation's state and its step
 * count, never the frame clock, so a still picture repeats exactly. Positions
 * are in the car's own directions, from its middle: the front is -z, the right
 * +x, the roof +y.
 */

/** Which picture a sprite is drawn with (`public/effects/`): a spark's streak, a bright star, a soft glow, a flame jet, a puff of smoke, a streak of wind (M9.5). */
export type SpriteKind = 'streak' | 'star' | 'glow' | 'flame' | 'smoke' | 'wind';

/** One sprite: a picture facing the camera, `width` across and `length` along `axis` (both halves), or round with no axis. */
export interface Sprite {
  kind: SpriteKind;
  /** Its middle. */
  at: Vec3;
  /** The way it is stretched, one long; all 0 for a round one that is `width` across every way. */
  axis: Vec3;
  width: number;
  length: number;
  /** In linear light, and brighter than 1 for the effects that glow. */
  colour: Rgb;
  /** How opaque, 0 to 1 (for light added, how much of it is added). */
  alpha: number;
}

/** What the effects are worked out from at one step. */
export interface EffectInput {
  drift: DriftView;
  /** The simulation's step count. */
  step: number;
  /** Where the two rear wheels meet the road, left then right. */
  rear: readonly [Vec3, Vec3];
  /** The world's way down in the car's own directions, one long: the sparks fall that way (M6.5b). */
  down: Vec3;
}

/** Where the boost flame leaves the engine block (`kartBody`): its middle, in the car's own directions. */
export const EXHAUST: Vec3 = { x: 0, y: -0.16, z: 1.1 };
const NONE: Vec3 = { x: 0, y: 0, z: 0 };

/** A whole number made from a few, spread so that neighbours give unrelated answers. */
function mix(a: number, b: number, c: number): number {
  let h = Math.imul(a ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul(b + 0x632be5ab, 0xc2b2ae35) ^ Math.imul(c + 0x27d4eb2f, 0x165667b1);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  h = Math.imul(h, 0x297a2d39);
  h ^= h >>> 15;
  return h >>> 0;
}

/** A share from 0 up to 1 for a birth step, a number and one of its choices. */
export const share = (step: number, id: number, choice: number): number => mix(step, id, choice) / 4294967296;
const linear = (rgb: readonly number[]): Rgb => [toLinear(rgb[0]!), toLinear(rgb[1]!), toLinear(rgb[2]!)];
/** `a` to `b` by `t`, times `bright`. */
const blend = (a: Rgb, b: Rgb, t: number, bright: number): Rgb => [(a[0] + (b[0] - a[0]) * t) * bright, (a[1] + (b[1] - a[1]) * t) * bright, (a[2] + (b[2] - a[2]) * t) * bright];

/**
 * Every sprite of the drift's effects drawn with the car at one step: sparks
 * from the first tier of a slide, and while a boost runs its flame and, just
 * after letting go, a burst of stars. The tyre smoke is left in the world
 * behind the car (`smokeSprites`, M6.5b).
 *
 * @param boosts how long the boost of each tier lasts, in seconds (`car.drift.boosts`): the burst is timed from the release
 */
export function driftSprites(input: EffectInput, look: KartViewConfig, boosts: readonly [number, number, number], stepsPerSecond: number): Sprite[] {
  const out: Sprite[] = [];
  const { drift } = input;
  if (drift.phase === 'slide' && drift.tier !== 0) sparks(input, drift.tier, look, stepsPerSecond, out);
  const tier = drift.boostTier;
  if (drift.boostLeft > 0 && tier !== 0) {
    burst(input, tier, boosts[tier - 1] - drift.boostLeft, look, out);
    boostFlame(drift, input.step, look, out);
  }
  return out;
}

/** Where a spark is and the way it flies, from its wheel, `seconds` after it left. */
export interface SparkFlight {
  /** From where its wheel meets the road, in the car's own directions. */
  at: Vec3;
  /** The way it flies at that moment, one long. */
  along: Vec3;
}

/**
 * The flight of one spark (M6.5b): launched back, out to its wheel's `side` and up, at up to the tier's `speed`, then
 * falling the world's way `down` at `gravity`: an arc. It leaves the tyre at the car's own speed, so it is worked out
 * in the car's own directions, from where its wheel meets the road.
 *
 * @param born the step it left the tyre
 * @param id which of that step's sparks it is
 */
export function sparkFlight(born: number, id: number, side: -1 | 1, seconds: number, tier: 1 | 2 | 3, down: Vec3, look: KartViewConfig): SparkFlight {
  const { speed, spread, gravity } = look.sparks;
  // Back, out to the wheel's own side and up, so the chase camera behind sees them past the wheel.
  const dx = side * (0.35 + spread[tier - 1] * share(born, id, 0));
  const dy = 0.5 + 0.7 * share(born, id, 1);
  const dz = 0.3 + 0.6 * share(born, id, 2);
  const launch = (speed[tier - 1] * (0.7 + 0.3 * share(born, id, 3))) / Math.hypot(dx, dy, dz);
  const fall = 0.5 * gravity * seconds * seconds;
  const at = {
    x: dx * launch * seconds + down.x * fall,
    y: dy * launch * seconds + down.y * fall,
    z: dz * launch * seconds + down.z * fall,
  };
  const way = { x: dx * launch + down.x * gravity * seconds, y: dy * launch + down.y * gravity * seconds, z: dz * launch + down.z * gravity * seconds };
  const size = Math.hypot(way.x, way.y, way.z) || 1;
  return { at, along: { x: way.x / size, y: way.y / size, z: way.z / size } };
}

/** Sparks from both rear wheels: oldest first, each a streak along its flight with a bright head, gone once fallen back to the road. */
function sparks({ step, rear, down }: EffectInput, tier: 1 | 2 | 3, look: KartViewConfig, stepsPerSecond: number, out: Sprite[]): void {
  const { life, length, width, head, glow, patch } = look.sparks;
  const perStep = look.sparks.perStep[tier - 1];
  const lifeSteps = Math.max(1, Math.round(life * stepsPerSecond));
  const hot = linear(SPARK_HOT);
  const cold = linear(SPARK[tier - 1]!);
  rear.forEach((wheel, w) => {
    const side = w === 0 ? -1 : 1;
    for (let age = lifeSteps - 1; age >= 1; age--) {
      const born = step - age;
      for (let k = 0; k < perStep; k++) {
        const id = w * 8 + k;
        const flight = sparkFlight(born, id, side, age / stepsPerSecond, tier, down, look);
        // Back on the road: gone.
        if (flight.at.y < 0) continue;
        const axis = flight.along;
        // Each from its own place on the tyre's patch on the road (out from its middle, and before or behind it), so the
        // newest do not all start at one point and add up to one white blob.
        const from = { x: side * patch[0] * share(born, id, 4), z: patch[1] * (2 * share(born, id, 5) - 1) };
        const at = { x: wheel.x + from.x + flight.at.x, y: wheel.y + flight.at.y, z: wheel.z + from.z + flight.at.z };
        const flown = age / lifeSteps;
        // White-hot as it leaves the tyre, in the tier's own colour from a fifth of the way (about 0.08 s): the tier reads
        // at a glance, and the newest, crowded at the tyre, are not one white blob.
        const cooled = Math.min(1, flown * 5);
        const colour = blend(hot, cold, cooled, glow);
        // Fading in over the first part of the flight, for the same reason.
        const alpha = (1 - 0.5 * flown * flown) * Math.min(1, 0.1 + 3 * flown);
        const streak = length * (0.6 + 0.4 * (1 - flown));
        out.push({ kind: 'streak', at, axis, width: width * (1 - 0.5 * flown), length: streak, colour, alpha });
        // The head leads the streak, a little hotter than its tail; small as it leaves the tyre, where the newest crowd
        // together and would otherwise sum to one white blob.
        const front = { x: at.x + axis.x * streak, y: at.y + axis.y * streak, z: at.z + axis.z * streak };
        const headSize = head * (0.4 + 0.6 * Math.min(1, flown * 2)) * (1 - 0.4 * flown);
        out.push({ kind: 'star', at: front, axis: NONE, width: headSize, length: headSize, colour: blend(hot, cold, cooled * 0.85, glow), alpha });
      }
    }
  });
}

/** A ring of stars spreading out from between the rear wheels just after letting go. */
function burst({ rear }: EffectInput, tier: 1 | 2 | 3, age: number, look: KartViewConfig, out: Sprite[]): void {
  const { life, count, reach, size } = look.burst;
  if (age < 0 || age >= life) return;
  const t = age / life;
  const centre = { x: (rear[0].x + rear[1].x) / 2, y: (rear[0].y + rear[1].y) / 2 + 0.15, z: (rear[0].z + rear[1].z) / 2 };
  const radius = reach * (0.25 + 0.75 * t);
  const colour = blend(linear(SPARK_HOT), linear(SPARK[tier - 1]!), 0.9, look.sparks.glow);
  for (let k = 0; k < count; k++) {
    const angle = (k / count) * Math.PI * 2;
    const at = { x: centre.x + Math.cos(angle) * radius, y: centre.y, z: centre.z + Math.sin(angle) * radius };
    out.push({ kind: 'star', at, axis: NONE, width: size * (1 - 0.4 * t), length: size * (1 - 0.4 * t), colour, alpha: 1 - t });
  }
}

/**
 * Two jets pointing back from the exhaust and out to their own sides in the tier's colour, each with a pale core and a
 * flare where it leaves: level, splayed out so the chase camera straight behind sees their length (M6.5c; the lift
 * taken out at check-in 2, Tane: straight back). An item's boost burns the same (`kartItems.ts`, M9.5).
 */
export function boostFlame(drift: DriftView, step: number, look: KartViewConfig, out: Sprite[]): void {
  const length = flameLength(drift, step, look);
  const tier = drift.boostTier as 1 | 2 | 3;
  const { width, core, spread, splay } = look.flame;
  const flare = look.flame.flare[tier - 1]!;
  const glow = look.sparks.glow;
  const outer = blend(linear(SPARK[tier - 1]!), linear(SPARK[tier - 1]!), 0, glow);
  const pale = blend(linear(FLAME.core), linear(FLAME.core), 0, glow);
  // M6.5c: the flare in the tier's own colour, nearly: at 0.7 of the way from the pale core it bloomed to white.
  const mid = blend(linear(FLAME.core), linear(SPARK[tier - 1]!), 0.9, glow);
  for (const side of [-1, 1]) {
    const x = EXHAUST.x + side * spread;
    const axis = { x: side * Math.sin(splay), y: 0, z: Math.cos(splay) };
    const along = (d: number): Vec3 => ({ x: x + axis.x * d, y: EXHAUST.y + axis.y * d, z: EXHAUST.z + axis.z * d });
    out.push({ kind: 'flame', at: along(length / 2), axis, width, length: length / 2, colour: outer, alpha: 1 });
    out.push({ kind: 'flame', at: along(length * 0.35), axis, width: width * core, length: length * 0.35, colour: pale, alpha: 1 });
    out.push({ kind: 'glow', at: along(0), axis: NONE, width: flare, length: flare, colour: mid, alpha: 0.8 });
  }
}

/**
 * How long the boost flame is drawn at a step, in metres: the tier's length,
 * flickering by `flicker` of it either way from one step to the next. 0 with
 * no boost running.
 */
export function flameLength(drift: DriftView, step: number, look: KartViewConfig): number {
  if (drift.boostLeft <= 0 || drift.boostTier === 0) return 0;
  const length = look.flame.lengths[drift.boostTier - 1]!;
  return length * (1 + look.flame.flicker * (2 * share(step, 7, 5) - 1));
}

/**
 * How high the hop lifts the kart, in metres: an arc `height` high over the
 * hop, from `hop` (1 on its first step, falling to 0 as it ends).
 */
export function hopLift(hop: number, height: number): number {
  if (hop <= 0 || hop >= 1) return 0;
  return 4 * height * hop * (1 - hop);
}

/** The share of its height the body is drawn at as the hop lands: down to `1 - squash` over the hop's last quarter, back to 1 as it ends. */
export function hopSquash(hop: number, squash: number): number {
  if (hop <= 0 || hop >= 0.25) return 1;
  return 1 - squash * Math.sin((Math.PI * hop) / 0.25);
}

/**
 * How far the body leans out of the corner in a slide, in radians about the car's front: positive leans left (the
 * right side up), so a slide to the right leans the body left. In step with how far the nose has swung in.
 *
 * @param fullAngle how far the nose swings in at most (`car.drift.angle`)
 */
export function leanAngle(drift: DriftView, fullAngle: number, look: KartViewConfig): number {
  if (drift.dir === 0 || drift.angle <= 0 || fullAngle <= 0) return 0;
  return drift.dir * look.lean * (drift.angle / fullAngle);
}

/** A speed line on the picture, from `from` to `to`, each as x and y from -1 to 1 (left to right, bottom to top). */
export interface SpeedLine {
  from: [number, number];
  to: [number, number];
  alpha: number;
}

/**
 * The corners of a speed line drawn as a thin wedge (M6.5d), as x and y from -1 to 1: `width[0]` across at its inner
 * end and `width[1]` at its outer, in pixels of a 720-pixel-high picture (so the same share of any picture's height),
 * for a picture `aspect` times as wide as it is high. Two triangles, six corners: inner left, inner right, outer right;
 * inner left, outer right, outer left.
 */
export function speedLineWedge(line: SpeedLine, width: readonly [number, number], aspect: number): number[] {
  // In pixels of a 720-pixel-high picture, x runs 360 times the aspect either side of the middle and y 360.
  const wide = 360 * aspect;
  const run = { x: (line.to[0] - line.from[0]) * wide, y: (line.to[1] - line.from[1]) * 360 };
  const size = Math.hypot(run.x, run.y) || 1;
  const across = { x: -run.y / size, y: run.x / size };
  const end = (p: readonly [number, number], w: number, sign: number): [number, number] => [p[0] + (sign * across.x * w) / 2 / wide, p[1] + (sign * across.y * w) / 2 / 360];
  const a = end(line.from, width[0], 1);
  const b = end(line.from, width[0], -1);
  const c = end(line.to, width[1], -1);
  const d = end(line.to, width[1], 1);
  return [...a, ...b, ...c, ...a, ...c, ...d];
}

/**
 * Thin streaks running out towards the picture's edges while a boost runs.
 * Each lives `life` seconds, starting at its own step in the cycle, on a line
 * out from the middle chosen by its birth step; it is never drawn nearer the
 * middle than `inner` of the way to the edge.
 */
export function speedLines(drift: DriftView, step: number, look: KartViewConfig, stepsPerSecond = 60): SpeedLine[] {
  if (drift.boostLeft <= 0 || drift.boostTier === 0) return [];
  const { count, life, length, inner, alpha } = look.speedLines;
  const lifeSteps = Math.max(2, Math.round(life * stepsPerSecond));
  const lines: SpeedLine[] = [];
  for (let i = 0; i < count; i++) {
    const offset = Math.floor(share(i, 11, 1) * lifeSteps);
    const phase = (step + offset) % lifeSteps;
    const born = step - phase;
    const angle = share(born, i, 2) * Math.PI * 2;
    const ux = Math.cos(angle);
    const uy = Math.sin(angle);
    // The point on this line `r` of the way out in the picture's own square.
    const box = Math.max(Math.abs(ux), Math.abs(uy));
    const at = (r: number): [number, number] => [(ux * r) / box, (uy * r) / box];
    const t = phase / lifeSteps;
    const start = inner + (1 - inner) * 0.6 * t;
    const end = Math.min(1, start + length[0] + (length[1] - length[0]) * share(born, i, 3));
    lines.push({ from: at(start), to: at(end), alpha: alpha * (1 - t) });
  }
  return lines;
}
