import { describe, expect, it } from 'vitest';
import { config } from '../config';
import type { DriftView, WheelState } from '../sim/car/car';
import type { Surface } from '../sim/car/surface';
import { DUST, SMOKE, toLinear } from './palette';
import { dustSprites, smokeSprites, type TrailCar } from './trailEffects';

const look = config.render.car;
const perSecond = config.sim.stepsPerSecond;
const ball = config.car.wheels.radius;
const NOTHING: DriftView = { phase: 'none', dir: 0, tier: 0, angle: 0, hop: 0, boostLeft: 0, boostTier: 0, ended: null, ends: 0 };
const SLIDING: DriftView = { ...NOTHING, phase: 'slide', dir: 1, tier: 1, angle: config.car.drift.angle };

/**
 * The car at one step, going straight along -z (its front) at `speed`, unturned, on flat ground at height 0: its rear
 * wheels' balls 0.8 m behind its middle and 0.6 m either side, on `left` and `right`.
 */
function carAt(step: number, speed: number, left: Surface | null, right: Surface | null, drift = NOTHING): TrailCar {
  const z = -speed * (step / perSecond);
  const wheel = (x: number, dz: number, surface: Surface | null): WheelState => ({
    touching: surface !== null,
    squash: 0.1,
    surface,
    at: { x, y: ball, z: z + dz },
  });
  return {
    step,
    position: { x: 0, y: 0.4, z },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    velocity: { x: 0, y: 0, z: -speed },
    wheels: [wheel(-0.6, -0.8, left), wheel(0.6, -0.8, right), wheel(-0.6, 0.8, left), wheel(0.6, 0.8, right)],
    drift,
  };
}

/** A second of the car's steps, ending at step 600. */
function trail(speed: number, left: Surface | null, right: Surface | null, drift = NOTHING): TrailCar[] {
  return Array.from({ length: perSecond }, (_, k) => carAt(600 - perSecond + 1 + k, speed, left, right, drift));
}

const dust = (list: TrailCar[], moment = list.at(-1)!.step) => dustSprites(list, moment, look, ball, perSecond);
const total = (list: ReturnType<typeof dust>): number => list.reduce((sum, sprite) => sum + sprite.alpha * sprite.width * sprite.width, 0);

describe('the dust off the road (M6.5a)', () => {
  it('rises from neither wheel on the road or a kerb, or from a wheel in the air', () => {
    expect(dust(trail(20, 'road', 'road'))).toEqual([]);
    expect(dust(trail(20, 'kerb', 'kerb'))).toEqual([]);
    expect(dust(trail(20, null, null))).toEqual([]);
    expect(dust(trail(20, 'road', 'road', SLIDING))).toEqual([]);
  });

  it('rises from a rear wheel on grass, sand, rock or snow, in the colour of that ground, as soft see-through puffs', () => {
    for (const surface of ['grass', 'sand', 'rock', 'snow'] as const) {
      const list = dust(trail(20, surface, surface));
      expect(list.length, surface).toBeGreaterThan(10);
      const colour = DUST[surface].map(toLinear);
      for (const sprite of list) {
        expect(sprite.kind).toBe('smoke');
        expect(sprite.colour).toEqual(colour);
        expect(sprite.alpha).toBeGreaterThanOrEqual(0);
        expect(sprite.alpha).toBeLessThanOrEqual(1);
        expect(sprite.axis).toEqual({ x: 0, y: 0, z: 0 });
      }
    }
  });

  it('rises only from the wheel off the road, on its own side', () => {
    const list = dust(trail(20, 'grass', 'road'));
    expect(list.length).toBeGreaterThan(0);
    for (const sprite of list) expect(sprite.at.x).toBeLessThan(0);
    const other = dust(trail(20, 'road', 'sand'));
    for (const sprite of other) expect(sprite.at.x).toBeGreaterThan(0);
  });

  it('none from a car going slower than the least speed, and thicker the faster it goes, up to its full speed', () => {
    const { least, full } = look.dust;
    expect(dust(trail(least * 0.9, 'grass', 'grass'))).toEqual([]);
    const slow = total(dust(trail(least + 2, 'grass', 'grass')));
    const fast = total(dust(trail(full, 'grass', 'grass')));
    const faster = total(dust(trail(full * 1.5, 'grass', 'grass')));
    expect(slow).toBeGreaterThan(0);
    expect(fast).toBeGreaterThan(slow * 1.5);
    // Past the full speed no thicker: only spread further.
    expect(faster).toBeCloseTo(fast, 6);
  });

  it('thicker in a slide', () => {
    expect(total(dust(trail(20, 'grass', 'grass', SLIDING)))).toBeGreaterThan(total(dust(trail(20, 'grass', 'grass'))) * 1.2);
  });

  it('stays where it was kicked up: each puff moves on only by a share of the car\'s speed then, so the car leaves it behind', () => {
    const { every, carry } = look.dust;
    expect(carry).toBeLessThan(0.5);
    const list = dust(trail(20, 'grass', 'grass'));
    // Each puff lies along the road where its wheel was at a step it was born on, moved on by `carry` of the car's
    // 20 m/s since: so in world terms it is nearly still while the car drives away from it.
    const births = Array.from({ length: perSecond }, (_, k) => 600 - perSecond + 1 + k).filter((step) => step % every === 0);
    for (const sprite of list) {
      const born = births.find((step) => {
        const wheelZ = -20 * (step / perSecond) + 0.8;
        return Math.abs(sprite.at.z - (wheelZ - 20 * carry * ((600 - step) / perSecond))) < 1e-9;
      });
      expect(born, `a puff at z ${sprite.at.z}`).toBeDefined();
    }
  });

  it('newest at the wheel, low, small and not yet seen; older puffs further behind, higher and larger, fading in and then out; none older than its life', () => {
    const list = dust(trail(20, 'grass', 'road'));
    const lifeSteps = Math.round(look.dust.life * perSecond);
    expect(list.length).toBeLessThanOrEqual(Math.ceil(lifeSteps / look.dust.every));
    // Oldest first.
    const newest = list.at(-1)!;
    const oldest = list[0]!;
    const wheelZ = -20 * (600 / perSecond) + 0.8;
    expect(Math.abs(newest.at.z - wheelZ)).toBeLessThan(0.5);
    expect(newest.at.y).toBeLessThan(newest.width + 0.01);
    expect(oldest.at.z).toBeGreaterThan(newest.at.z);
    expect(oldest.at.y).toBeGreaterThan(newest.at.y);
    expect(oldest.width).toBeGreaterThan(newest.width);
    expect(newest.alpha).toBe(0);
    const strongest = list.reduce((best, sprite) => (sprite.alpha > best.alpha ? sprite : best));
    expect(strongest.alpha).toBeGreaterThan(oldest.alpha);
    expect(strongest.at.z).toBeLessThan(oldest.at.z);
    expect(strongest.at.z).toBeGreaterThan(newest.at.z);
  });

  it('between steps, drawn at the moment shown: a puff born after it is not drawn yet', () => {
    const list = trail(20, 'grass', 'grass');
    const atEnd = dust(list);
    const before = dust(list, 599.5);
    // The puffs born on step 600, at the wheels' places then, are left out at 599.5.
    const wheelZ = -20 * (600 / perSecond) + 0.8;
    const born600 = (list: ReturnType<typeof dust>) => list.filter((sprite) => Math.abs(sprite.at.z - wheelZ) < 1e-9);
    expect(born600(atEnd)).toHaveLength(2);
    expect(born600(before)).toHaveLength(0);
    expect(dust(list)).toEqual(atEnd);
  });

  it('none from an empty trail', () => {
    expect(dust([] as TrailCar[], 0)).toEqual([]);
  });
});

/** A second of the car's steps ending at step 600, sliding until `ended` seconds before the end and not after. */
function slideEnded(speed: number, ended: number): TrailCar[] {
  const last = 600 - Math.round(ended * perSecond);
  return Array.from({ length: perSecond }, (_, k) => {
    const step = 600 - perSecond + 1 + k;
    return carAt(step, speed, 'road', 'road', step <= last ? SLIDING : NOTHING);
  });
}

describe('the tyre smoke, left in the world (M6.5b)', () => {
  const smoke = (list: TrailCar[], moment = list.at(-1)!.step) => smokeSprites(list, moment, look, ball, perSecond);

  it('rises only from a sliding car: none from a car driving straight, or from a wheel in the air', () => {
    expect(smoke(trail(20, 'road', 'road'))).toEqual([]);
    expect(smoke(trail(20, null, null, SLIDING))).toEqual([]);
  });

  it('rises only from a rear wheel on the road or a kerb: off it the wheel throws dust instead', () => {
    for (const surface of ['grass', 'sand', 'rock', 'snow'] as const) expect(smoke(trail(20, surface, surface, SLIDING)), surface).toEqual([]);
    for (const surface of ['road', 'kerb'] as const) expect(smoke(trail(20, surface, surface, SLIDING)).length, surface).toBeGreaterThan(10);
    const left = smoke(trail(20, 'kerb', 'grass', SLIDING));
    expect(left.length).toBeGreaterThan(0);
    for (const sprite of left) expect(sprite.at.x).toBeLessThan(0);
    const right = smoke(trail(20, 'sand', 'road', SLIDING));
    expect(right.length).toBeGreaterThan(0);
    for (const sprite of right) expect(sprite.at.x).toBeGreaterThan(0);
  });

  it('is pale see-through puffs in the smoke colour', () => {
    const colour = SMOKE.map(toLinear);
    for (const sprite of smoke(trail(20, 'road', 'road', SLIDING))) {
      expect(sprite.kind).toBe('smoke');
      expect(sprite.colour).toEqual(colour);
      expect(sprite.axis).toEqual({ x: 0, y: 0, z: 0 });
      expect(sprite.alpha).toBeGreaterThanOrEqual(0);
      expect(sprite.alpha).toBeLessThanOrEqual(1);
    }
  });

  it('is fuller and lives longer than the smoke drawn with the car until M6.5a (half a second, 0.7 m, 0.35 opaque)', () => {
    expect(look.smoke.life).toBeGreaterThan(0.5);
    expect(look.smoke.size[1]).toBeGreaterThan(0.7);
    expect(look.smoke.alpha).toBeGreaterThan(0.35);
  });

  it("stays where it was made: each puff moves on only by a share of the car's speed then, so the car leaves it behind", () => {
    const { every, carry } = look.smoke;
    expect(carry).toBeLessThan(0.5);
    const list = smoke(trail(20, 'road', 'road', SLIDING));
    const births = Array.from({ length: perSecond }, (_, k) => 600 - perSecond + 1 + k).filter((step) => step % every === 0);
    for (const sprite of list) {
      const born = births.find((step) => {
        const wheelZ = -20 * (step / perSecond) + 0.8;
        return Math.abs(sprite.at.z - (wheelZ - 20 * carry * ((600 - step) / perSecond))) < 1e-9;
      });
      expect(born, `a puff at z ${sprite.at.z}`).toBeDefined();
    }
  });

  it('newest at the wheel, low and small; older puffs further behind, higher and larger, fading in and then out; none older than its life', () => {
    const list = smoke(trail(20, 'road', 'grass', SLIDING));
    const lifeSteps = Math.round(look.smoke.life * perSecond);
    expect(list.length).toBeLessThanOrEqual(Math.ceil(lifeSteps / look.smoke.every));
    const newest = list.at(-1)!;
    const oldest = list[0]!;
    const wheelZ = -20 * (600 / perSecond) + 0.8;
    expect(Math.abs(newest.at.z - wheelZ)).toBeLessThan(0.5);
    expect(oldest.at.z).toBeGreaterThan(newest.at.z);
    expect(oldest.at.y).toBeGreaterThan(newest.at.y);
    expect(oldest.width).toBeGreaterThan(newest.width);
    const strongest = list.reduce((best, sprite) => (sprite.alpha > best.alpha ? sprite : best));
    expect(strongest.alpha).toBeGreaterThan(newest.alpha);
    expect(strongest.alpha).toBeGreaterThan(oldest.alpha);
    expect(strongest.alpha).toBeLessThanOrEqual(look.smoke.alpha + 1e-9);
  });

  it('hangs in the air after the slide ends, until its life is over', () => {
    const { life } = look.smoke;
    const after = smoke(slideEnded(20, life * 0.5));
    expect(after.length).toBeGreaterThan(3);
    // Nothing new at the wheel since the slide ended: the newest puff is behind it.
    const wheelZ = -20 * (600 / perSecond) + 0.8;
    for (const sprite of after) expect(sprite.at.z).toBeGreaterThan(wheelZ + 1);
    expect(smoke(slideEnded(20, life + 2 / perSecond))).toEqual([]);
  });

  it('between steps, drawn at the moment shown: a puff born after it is not drawn yet', () => {
    const list = trail(20, 'road', 'road', SLIDING);
    const wheelZ = -20 * (600 / perSecond) + 0.8;
    const born600 = (sprites: ReturnType<typeof smoke>) => sprites.filter((sprite) => Math.abs(sprite.at.z - wheelZ) < 1e-9);
    expect(born600(smoke(list))).toHaveLength(2);
    expect(born600(smoke(list, 599.5))).toHaveLength(0);
  });

  it('none from an empty trail', () => {
    expect(smoke([] as TrailCar[], 0)).toEqual([]);
  });
});
