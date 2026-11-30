import { describe, expect, it } from 'vitest';
import { config } from '../config';
import type { DriftView } from '../sim/car/car';
import { driftSprites, flameLength, hopLift, hopSquash, leanAngle, sparkFlight, speedLines, speedLineWedge, type EffectInput, type Sprite } from './driftEffects';
import { FLAME, SMOKE, SPARK, SPARK_HOT, toLinear } from './palette';

const look = config.render.car;
const boosts = config.car.drift.boosts;
const perSecond = config.sim.stepsPerSecond;
const carLength = 2 * config.car.body.halfLength;
/** The bottoms of the two rear wheels, in the car's own directions: left, then right. */
const WHEELS = [
  { x: -0.6, y: -0.56, z: 0.8 },
  { x: 0.6, y: -0.56, z: 0.8 },
] as const;
const NOTHING: DriftView = { phase: 'none', dir: 0, tier: 0, angle: 0, hop: 0, boostLeft: 0, boostTier: 0, ended: null, ends: 0 };
const sliding = (tier: 0 | 1 | 2 | 3): DriftView => ({ ...NOTHING, phase: 'slide', dir: 1, tier, angle: config.car.drift.angle });
/** On flat ground: the car's front is -z, its roof +y. */
const DOWN = { x: 0, y: -1, z: 0 };
const input = (drift: DriftView, step = 500): EffectInput => ({ drift, step, rear: WHEELS, down: DOWN });
const sprites = (drift: DriftView, step = 500): Sprite[] => driftSprites(input(drift, step), look, boosts, perSecond);
const ofKind = (list: Sprite[], kind: Sprite['kind']): Sprite[] => list.filter((sprite) => sprite.kind === kind);
const linear = (rgb: readonly number[]): number[] => rgb.map(toLinear);
/** How far a colour lies between two others, along the first channel that differs. */
const between = (colour: readonly number[], from: readonly number[], to: readonly number[]): number => {
  const k = [0, 1, 2].find((c) => Math.abs(to[c]! - from[c]!) > 0.05)!;
  return (colour[k]! - from[k]!) / (to[k]! - from[k]!);
};
/** A release step `age` seconds ago, of a tier's boost: what the drift view says then. */
const released = (tier: 1 | 2 | 3, age: number): DriftView => ({ ...NOTHING, boostTier: tier, boostLeft: boosts[tier - 1] - age });

describe('the sparks', () => {
  /** The furthest a spark of a tier can fly from its wheel in its life. */
  const furthest = (tier: 1 | 2 | 3) => look.sparks.speed[tier - 1] * look.sparks.life + 0.5 * look.sparks.gravity * look.sparks.life ** 2 + Math.hypot(...look.sparks.patch);
  const wheelOf = (s: Sprite) => (s.at.x < 0 ? WHEELS[0] : WHEELS[1]);

  it('fly from neither wheel below the first tier, or with no slide', () => {
    expect(ofKind(sprites(sliding(0)), 'streak')).toHaveLength(0);
    expect(ofKind(sprites(NOTHING), 'streak')).toHaveLength(0);
  });

  it('grow with the tier: a trickle at the first, a spray at the third', () => {
    const counts = ([1, 2, 3] as const).map((tier) => ofKind(sprites(sliding(tier)), 'streak').length);
    expect(counts[0]).toBeGreaterThan(0);
    expect(counts[1]).toBeGreaterThan(counts[0]!);
    expect(counts[2]).toBeGreaterThan(counts[1]!);
    // Every streak has a bright head.
    for (const tier of [1, 2, 3] as const) {
      const all = sprites(sliding(tier));
      expect(ofKind(all, 'star')).toHaveLength(ofKind(all, 'streak').length);
    }
  });

  it('are launched back, out to their own side and up, and fall under gravity: an arc', () => {
    const { gravity, life } = look.sparks;
    const dt = 1 / perSecond;
    for (const tier of [1, 2, 3] as const) {
      for (let id = 0; id < 24; id++) {
        for (const side of [-1, 1] as const) {
          const born = 400 + id;
          const start = sparkFlight(born, id, side, 0, tier, DOWN, look);
          expect(start.at).toEqual({ x: 0, y: 0, z: 0 });
          expect(start.along.z, 'back').toBeGreaterThan(0);
          expect(Math.sign(start.along.x), 'out').toBe(side);
          expect(start.along.y, 'up').toBeGreaterThan(0);
          // Gravity only: the same fall every step, along the way down.
          for (const t of [0.1, 0.2, 0.3]) {
            const [a, b, c] = [t - dt, t, t + dt].map((s) => sparkFlight(born, id, side, s, tier, DOWN, look).at);
            expect((a!.y - 2 * b!.y + c!.y) / (dt * dt)).toBeCloseTo(-gravity, 6);
            expect((a!.x - 2 * b!.x + c!.x) / (dt * dt)).toBeCloseTo(0, 6);
            expect((a!.z - 2 * b!.z + c!.z) / (dt * dt)).toBeCloseTo(0, 6);
            // Each is drawn along the way it flies at that moment.
            const way = { x: c!.x - a!.x, y: c!.y - a!.y, z: c!.z - a!.z };
            const size = Math.hypot(way.x, way.y, way.z);
            const along = sparkFlight(born, id, side, t, tier, DOWN, look).along;
            expect((along.x * way.x + along.y * way.y + along.z * way.z) / size).toBeGreaterThan(0.9999);
          }
        }
      }
      // Most turn over within their life: up at first, falling by the end.
      let over = 0;
      for (let id = 0; id < 24; id++) if (sparkFlight(400 + id, id, 1, life * 0.95, tier, DOWN, look).along.y < 0) over++;
      expect(over, `tier ${tier}`).toBeGreaterThan(12);
    }
  });

  it("fall the world's way down when the car is tilted", () => {
    const down = { x: Math.sin(0.3), y: -Math.cos(0.3), z: 0 };
    const dt = 1 / perSecond;
    const [a, b, c] = [0.2 - dt, 0.2, 0.2 + dt].map((s) => sparkFlight(450, 3, 1, s, 2, down, look).at);
    const g = { x: (a!.x - 2 * b!.x + c!.x) / (dt * dt), y: (a!.y - 2 * b!.y + c!.y) / (dt * dt), z: (a!.z - 2 * b!.z + c!.z) / (dt * dt) };
    expect(g.x).toBeCloseTo(down.x * look.sparks.gravity, 6);
    expect(g.y).toBeCloseTo(down.y * look.sparks.gravity, 6);
    expect(g.z).toBeCloseTo(0, 6);
  });

  it("each streak is out to its wheel's own side, above the road and within its flight's reach; none once fallen back to the road", () => {
    for (const tier of [1, 2, 3] as const) {
      for (let step = 500; step < 530; step++) {
        const streaks = ofKind(sprites(sliding(tier), step), 'streak');
        for (const s of streaks) {
          const wheel = wheelOf(s);
          const away = { x: s.at.x - wheel.x, y: s.at.y - wheel.y, z: s.at.z - wheel.z };
          expect(Math.hypot(away.x, away.y, away.z)).toBeLessThanOrEqual(furthest(tier) + 1e-9);
          expect(s.at.y).toBeGreaterThanOrEqual(wheel.y - 1e-9);
          expect(Math.sign(away.x)).toBe(Math.sign(wheel.x));
          expect(s.length).toBeGreaterThan(s.width);
        }
      }
    }
    // Some are on their way down at any moment, so the spray reads as arcs.
    const streaks = ofKind(sprites(sliding(3)), 'streak');
    expect(streaks.filter((s) => s.axis.y < 0).length).toBeGreaterThan(streaks.length / 5);
    expect(streaks.filter((s) => s.axis.y > 0).length).toBeGreaterThan(streaks.length / 5);
  });

  it("start white-hot and are in the tier's own colour from a fifth of their flight, bright enough to glow", () => {
    // From the patch's middle, so the distance from the wheel is the flight's alone.
    const onePoint = { ...look, sparks: { ...look.sparks, patch: [0, 0] as const } };
    for (const tier of [1, 2, 3] as const) {
      const streaks = ofKind(driftSprites(input(sliding(tier)), onePoint, boosts, perSecond), 'streak');
      const hot = linear(SPARK_HOT);
      const cold = linear(SPARK[tier - 1]!);
      const near = (s: Sprite) => {
        const wheel = wheelOf(s);
        // As a share of how far its fastest spark would fly in its life without falling.
        return Math.hypot(s.at.x - wheel.x, s.at.y - wheel.y, s.at.z - wheel.z) / (look.sparks.speed[tier - 1] * look.sparks.life);
      };
      const young = streaks.filter((s) => near(s) < 0.04);
      const old = streaks.filter((s) => near(s) > 0.5);
      expect(young.length).toBeGreaterThan(0);
      expect(old.length).toBeGreaterThan(0);
      const scale = (s: Sprite) => s.colour.map((c) => c / look.sparks.glow);
      for (const s of young) expect(between(scale(s), hot, cold)).toBeLessThan(0.4);
      for (const s of old) expect(between(scale(s), hot, cold)).toBeGreaterThan(0.99);
      // Brighter than the screen can show, so the bloom picks them out.
      for (const s of streaks) expect(Math.max(...s.colour)).toBeGreaterThan(1);
    }
  });

  it('are big enough to read from the chase camera: heads eight pixels across and streaks two dozen long on a 720-pixel picture', () => {
    const { back, height, fieldOfView } = config.camera.chase;
    const away = Math.hypot(back - WHEELS[1].z, height - WHEELS[1].y);
    const pixelsPerMetre = 720 / (2 * away * Math.tan((fieldOfView * Math.PI) / 360));
    const all = sprites(sliding(3));
    const middle = (values: number[]) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)]!;
    expect(2 * middle(ofKind(all, 'star').map((s) => s.width)) * pixelsPerMetre).toBeGreaterThanOrEqual(8);
    expect(2 * middle(ofKind(all, 'streak').map((s) => s.length)) * pixelsPerMetre).toBeGreaterThanOrEqual(24);
  });

  it('are the same for the same step, and move on with the steps, so a still picture repeats', () => {
    expect(sprites(sliding(2), 777)).toEqual(sprites(sliding(2), 777));
    expect(sprites(sliding(2), 778)).not.toEqual(sprites(sliding(2), 777));
  });

  it('each lives its life and no longer: one born on a step is gone that many steps later', () => {
    const life = Math.round(look.sparks.life * perSecond);
    const newest = ofKind(sprites(sliding(1), 500), 'streak').slice(-1);
    const later = ofKind(sprites(sliding(1), 500 + life), 'streak');
    for (const spark of newest) expect(later).not.toContainEqual(spark);
  });
});

describe('the burst on letting go', () => {
  it("is a ring of stars in the boost's tier colour, only for its short life after the slide is let go", () => {
    const life = look.burst.life;
    for (const tier of [1, 2, 3] as const) {
      const first = ofKind(sprites(released(tier, 0)), 'star');
      expect(first).toHaveLength(look.burst.count);
      for (const s of first) expect(between(s.colour.map((c) => c / look.sparks.glow), linear(SPARK_HOT), linear(SPARK[tier - 1]!))).toBeGreaterThan(0.6);
      // It spreads and fades as it goes.
      const later = ofKind(sprites(released(tier, life * 0.6)), 'star');
      const spread = (list: Sprite[]) => Math.max(...list.map((s) => Math.hypot(s.at.x, s.at.z)));
      expect(spread(later)).toBeGreaterThan(spread(first));
      expect(Math.max(...later.map((s) => s.alpha))).toBeLessThan(Math.max(...first.map((s) => s.alpha)));
      expect(ofKind(sprites(released(tier, life + 1 / perSecond)), 'star')).toHaveLength(0);
    }
  });

  it('never shows while sliding', () => {
    expect(ofKind(sprites(sliding(3)), 'star').length).toBe(ofKind(sprites(sliding(3)), 'streak').length);
  });
});

describe('the tyre smoke', () => {
  it('is not drawn with the car: it is left in the world behind it (`smokeSprites`, M6.5b)', () => {
    for (const tier of [0, 1, 2, 3] as const) expect(ofKind(sprites(sliding(tier)), 'smoke')).toHaveLength(0);
  });
});

describe('the boost flame', () => {
  it('is none with no boost running', () => {
    expect(flameLength(NOTHING, 100, look)).toBe(0);
    expect(ofKind(sprites(NOTHING), 'flame')).toHaveLength(0);
  });

  it('is two jets pointing back from the exhaust and out to their own sides, in the tier colour with a pale core, the tier length, flickering, never longer than the car', () => {
    for (const tier of [1, 2, 3] as const) {
      const drift = { ...NOTHING, boostLeft: 0.3, boostTier: tier };
      const length = look.flame.lengths[tier - 1]!;
      const seen = new Set<number>();
      for (let step = 0; step < 200; step++) {
        const drawn = flameLength(drift, step, look);
        expect(drawn).toBeGreaterThanOrEqual(length * (1 - look.flame.flicker) - 1e-12);
        expect(drawn).toBeLessThanOrEqual(length * (1 + look.flame.flicker) + 1e-12);
        expect(drawn).toBeLessThan(carLength);
        seen.add(drawn);
      }
      expect(seen.size).toBeGreaterThan(20);
      const jets = ofKind(sprites(drift, 42), 'flame');
      expect(jets).toHaveLength(4);
      const outer = jets.filter((s) => s.width === look.flame.width);
      const core = jets.filter((s) => s.width !== look.flame.width);
      expect(outer).toHaveLength(2);
      expect(new Set(outer.map((s) => Math.sign(s.at.x)))).toEqual(new Set([-1, 1]));
      for (const s of outer) {
        // Back and level, splayed out to its own side so the chase camera behind sees its length (M6.5c); not
        // pointing up (Tane at check-in 2: straight back).
        const { splay } = look.flame;
        expect(Math.hypot(s.axis.x, s.axis.y, s.axis.z)).toBeCloseTo(1, 9);
        expect(s.axis.x).toBeCloseTo(Math.sign(s.at.x) * Math.sin(splay), 9);
        expect(s.axis.y).toBeCloseTo(0, 9);
        expect(s.axis.z).toBeCloseTo(Math.cos(splay), 9);
        expect(s.axis.z).toBeGreaterThan(0.8);
        expect(s.at.z).toBeGreaterThan(1);
        expect(2 * s.length).toBeCloseTo(flameLength(drift, 42, look), 9);
        expect(between(s.colour.map((c) => c / look.sparks.glow), [0, 0, 0], linear(SPARK[tier - 1]!))).toBeCloseTo(1, 6);
      }
      for (const s of core) expect(between(s.colour.map((c) => c / look.sparks.glow), [0, 0, 0], linear(FLAME.core))).toBeCloseTo(1, 6);
      // A flare where the jets leave the exhaust, bigger with the tier.
      expect(ofKind(sprites(drift, 42), 'glow').length).toBeGreaterThanOrEqual(2);
      for (const s of ofKind(sprites(drift, 42), 'glow')) expect(s.width).toBe(look.flame.flare[tier - 1]);
    }
    expect(look.flame.flare[2]).toBeGreaterThan(look.flame.flare[0]);
  });

  it("reads from the chase camera straight behind, in a boost's wider view: each jet dozens of pixels long and its flare a disc (M6.5c)", () => {
    const { back, height, lookAhead, lookHeight, boostFieldOfView } = config.camera.chase;
    type V = { x: number; y: number; z: number };
    const sub = (a: V, b: V): V => ({ x: a.x - b.x, y: a.y - b.y, z: a.z - b.z });
    const dot = (a: V, b: V): number => a.x * b.x + a.y * b.y + a.z * b.z;
    const cross = (a: V, b: V): V => ({ x: a.y * b.z - a.z * b.y, y: a.z * b.x - a.x * b.z, z: a.x * b.y - a.y * b.x });
    const unit = (a: V): V => {
      const size = Math.hypot(a.x, a.y, a.z);
      return { x: a.x / size, y: a.y / size, z: a.z / size };
    };
    // Behind the car and above it, looking ahead of it (`camera/chase.ts`), in the car's own directions.
    const eye = { x: 0, y: height, z: back };
    const ahead = unit(sub({ x: 0, y: lookHeight, z: -lookAhead }, eye));
    const right = unit(cross(ahead, { x: 0, y: 1, z: 0 }));
    const up = cross(right, ahead);
    const pixels = (s: Sprite, half: number): number => {
      const depth = dot(sub(s.at, eye), ahead);
      return (2 * half * 720) / (2 * depth * Math.tan((boostFieldOfView * Math.PI) / 360));
    };
    const least = [28, 36, 44];
    let before = 0;
    for (const tier of [1, 2, 3] as const) {
      const drift = { ...NOTHING, boostLeft: 0.3, boostTier: tier };
      const jets = ofKind(sprites(drift, 42), 'flame').filter((s) => s.width === look.flame.width);
      // Drawn as the sprite shader does: along the axis as seen, never shorter than its width.
      const longest = Math.min(
        ...jets.map((s) => pixels(s, Math.max(s.length * Math.hypot(dot(s.axis, right), dot(s.axis, up)), s.width))),
      );
      expect(longest, `tier ${tier}`).toBeGreaterThanOrEqual(least[tier - 1]!);
      expect(longest).toBeGreaterThan(before);
      before = longest;
      for (const s of ofKind(sprites(drift, 42), 'glow')) expect(pixels(s, s.width), `tier ${tier} flare`).toBeGreaterThanOrEqual(28);
    }
  });
});

describe('the drift drawn on the kart', () => {
  it('leans the body out of the corner, more as the nose swings in, and not at all without a slide', () => {
    expect(leanAngle(NOTHING, config.car.drift.angle, look)).toBe(0);
    // A slide to the right leans the body left: positive about the car's front (-z), seen from behind, is to the left.
    expect(leanAngle(sliding(1), config.car.drift.angle, look)).toBeCloseTo(look.lean, 12);
    expect(leanAngle({ ...sliding(1), dir: -1 }, config.car.drift.angle, look)).toBeCloseTo(-look.lean, 12);
    expect(leanAngle({ ...sliding(1), angle: config.car.drift.angle / 2 }, config.car.drift.angle, look)).toBeCloseTo(look.lean / 2, 12);
    expect(look.lean).toBeGreaterThan(0.05);
    expect(look.lean).toBeLessThan(0.1);
  });

  it('lifts the kart in an arc 8 cm high over the hop, then squashes it a little as it lands', () => {
    const height = config.car.drift.hop.height;
    expect(height).toBe(0.08);
    expect(hopLift(0, height)).toBe(0);
    expect(hopLift(1, height)).toBe(0);
    expect(hopLift(0.5, height)).toBeCloseTo(height, 12);
    expect(hopSquash(0, look.squash)).toBe(1);
    expect(hopSquash(0.9, look.squash)).toBe(1);
    const landing = Math.min(...[0.05, 0.1, 0.15, 0.2].map((hop) => hopSquash(hop, look.squash)));
    expect(landing).toBeLessThan(1);
    expect(landing).toBeGreaterThanOrEqual(1 - look.squash - 1e-12);
  });
});

describe('the speed lines', () => {
  it('are none with no boost', () => {
    expect(speedLines(NOTHING, 10, look)).toHaveLength(0);
  });

  it("streak towards the picture's edges while a boost runs, never over its middle, the same for the same step", () => {
    const drift = { ...NOTHING, boostLeft: 0.6, boostTier: 2 as const };
    const lines = speedLines(drift, 300, look);
    expect(lines).toHaveLength(look.speedLines.count);
    for (const line of lines) {
      for (const [x, y] of [line.from, line.to]) {
        expect(Math.max(Math.abs(x), Math.abs(y))).toBeGreaterThanOrEqual(look.speedLines.inner - 1e-9);
        expect(Math.max(Math.abs(x), Math.abs(y))).toBeLessThanOrEqual(1 + 1e-9);
      }
      // Pointing outwards from the middle.
      expect(Math.hypot(...line.to)).toBeGreaterThan(Math.hypot(...line.from));
      expect(line.alpha).toBeGreaterThan(0);
      expect(line.alpha).toBeLessThanOrEqual(look.speedLines.alpha);
    }
    expect(speedLines(drift, 300, look)).toEqual(lines);
    expect(speedLines(drift, 301, look)).not.toEqual(lines);
  });

  it('can be seen (M6.5d): on a 1280 by 720 picture each is dozens of pixels long and at most half opaque, never a whisper', () => {
    const drift = { ...NOTHING, boostLeft: 0.6, boostTier: 2 as const };
    const { length, alpha } = look.speedLines;
    // The shortest, as a share of the half picture, measured straight up the picture's 360 pixels.
    expect(length[0] * 360).toBeGreaterThanOrEqual(40);
    expect(alpha).toBeGreaterThanOrEqual(0.45);
    expect(alpha).toBeLessThanOrEqual(0.6);
    const lines = speedLines(drift, 300, look);
    expect(Math.max(...lines.map((line) => line.alpha))).toBeGreaterThan(0.3);
  });

  it('are each drawn as a thin wedge (M6.5d): its given width in pixels of a 720-pixel-high picture at each end, across the line, from its ends', () => {
    const { width } = look.speedLines;
    expect(width[0]).toBeLessThan(width[1]);
    expect(width[1]).toBeGreaterThanOrEqual(2.5);
    for (const aspect of [16 / 9, 4 / 3, 21 / 9]) {
      for (const line of speedLines({ ...NOTHING, boostLeft: 0.6, boostTier: 1 as const }, 120, look)) {
        const corners = speedLineWedge(line, width, aspect);
        // Two triangles: inner left, inner right, outer right; inner left, outer right, outer left.
        expect(corners).toHaveLength(12);
        const at = (k: number): [number, number] => [corners[2 * k]!, corners[2 * k + 1]!];
        const [a, b, c] = [at(0), at(1), at(2)];
        const d = at(5);
        expect([at(3), at(4)]).toEqual([a, c]);
        // In pixels of a 720-pixel-high picture: x is half the picture's width, y half its height.
        const px = (p: [number, number]): [number, number] => [(p[0] * 360 * aspect), p[1] * 360];
        const gap = (p: [number, number], q: [number, number]) => Math.hypot(px(p)[0] - px(q)[0], px(p)[1] - px(q)[1]);
        expect(gap(a, b)).toBeCloseTo(width[0], 6);
        expect(gap(c, d)).toBeCloseTo(width[1], 6);
        // Each end's middle is the line's end, and the ends lie across the line.
        expect((a[0] + b[0]) / 2).toBeCloseTo(line.from[0], 9);
        expect((a[1] + b[1]) / 2).toBeCloseTo(line.from[1], 9);
        expect((c[0] + d[0]) / 2).toBeCloseTo(line.to[0], 9);
        expect((c[1] + d[1]) / 2).toBeCloseTo(line.to[1], 9);
        const run = [px(line.to)[0] - px(line.from)[0], px(line.to)[1] - px(line.from)[1]];
        const across = [px(c)[0] - px(d)[0], px(c)[1] - px(d)[1]];
        expect(Math.abs(run[0]! * across[0]! + run[1]! * across[1]!) / (Math.hypot(run[0]!, run[1]!) * Math.hypot(across[0]!, across[1]!))).toBeLessThan(1e-9);
      }
    }
  });
});

describe('the colours', () => {
  it('keeps the tiers and the flame from the visual bar, with a white-hot spark head and pale smoke', () => {
    expect(SPARK).toEqual([
      [0.25, 0.65, 1.0],
      [1.0, 0.6, 0.12],
      [0.7, 0.35, 1.0],
    ]);
    expect(FLAME.core).toEqual([1, 0.95, 0.7]);
    for (const c of SPARK_HOT) expect(c).toBeGreaterThan(0.85);
    for (const c of SMOKE) expect(c).toBeGreaterThan(0.75);
  });
});
