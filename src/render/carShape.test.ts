import { beforeAll, describe, expect, it } from 'vitest';
import { config } from '../config';
import { wheelMounts } from '../sim/car/suspension';
import { makeInput } from '../sim/input';
import { loadRapier, type Rapier } from '../sim/physics/rapier';
import { rotate } from '../sim/quat';
import { createSimOn, type CarState } from '../sim/sim';
import { hold } from '../testing/simDriving';
import { flatGround } from '../testing/testGrounds';
import { easeShare, effectShare, fadeSprites, ghostPose, kartBody, kartPose, kartWheel, packShare, slidingNear, thinSmoke } from './carShape';
import { GHOST, KART, RACER_COLOURS, ROAD, TERRAIN, WATER, type Rgb } from './palette';
import { dustSprites, smokeSprites } from './trailEffects';

const car = config.car;
const look = config.render.car;
const EPS = 1e-6;

function triangles(shape: { indices: Uint32Array }): number {
  return shape.indices.length / 3;
}

let rapier: Rapier;
/** The car settled on the flat test ground, as the simulation gives it. */
let resting: CarState;
beforeAll(async () => {
  rapier = await loadRapier();
  const ground = flatGround();
  const sim = createSimOn(rapier, ground.course, config, ground.start);
  // Two seconds with nothing pressed: settled on its springs.
  hold(sim, {}, 2);
  resting = sim.state();
  sim.free();
});

describe('kartBody', () => {
  const body = kartBody();

  it('lies inside the simulated body box', () => {
    const { halfWidth, halfHeight, halfLength } = car.body;
    for (let v = 0; v < body.positions.length; v += 3) {
      expect(Math.abs(body.positions[v]!)).toBeLessThanOrEqual(halfWidth + EPS);
      expect(Math.abs(body.positions[v + 1]!)).toBeLessThanOrEqual(halfHeight + EPS);
      expect(Math.abs(body.positions[v + 2]!)).toBeLessThanOrEqual(halfLength + EPS);
    }
  });

  it('fills most of the box, so the car reads as the size it is', () => {
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, maxY = -Infinity;
    for (let v = 0; v < body.positions.length; v += 3) {
      minX = Math.min(minX, body.positions[v]!);
      maxX = Math.max(maxX, body.positions[v]!);
      maxY = Math.max(maxY, body.positions[v + 1]!);
      minZ = Math.min(minZ, body.positions[v + 2]!);
      maxZ = Math.max(maxZ, body.positions[v + 2]!);
    }
    expect(maxX - minX).toBeGreaterThan(car.body.halfWidth * 2 * 0.85);
    expect(maxZ - minZ).toBeGreaterThan(car.body.halfLength * 2 * 0.9);
    // The helmet is the highest thing, near the top of the box.
    expect(maxY).toBeGreaterThan(car.body.halfHeight * 0.9);
  });

  it('is coloured from the palette', () => {
    const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
    const allowed = Object.values(KART).map((rgb) => rgb.map(linear));
    for (let v = 0; v < body.colors.length; v += 3) {
      const found = allowed.some((rgb) => rgb.every((c, k) => Math.abs(c - body.colors[v + k]!) < 1e-6));
      expect(found).toBe(true);
    }
  });
});

describe('the racers’ karts (M7.5b)', () => {
  const linear = (c: number) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4);
  const same = (shape: { colors: Float32Array }, v: number, rgb: Rgb) => rgb.every((c, k) => Math.abs(linear(c) - shape.colors[v + k]!) < 1e-6);

  it('draws the player’s kart exactly as before with the body colour left out', () => {
    const before = kartBody();
    const given = kartBody(KART.body);
    expect(given.positions).toEqual(before.positions);
    expect(given.colors).toEqual(before.colors);
    expect(given.indices).toEqual(before.indices);
  });

  it('paints only the body in a racer’s colour: the same shape, the chassis, driver, helmet and visor unchanged', () => {
    const player = kartBody();
    for (const colour of RACER_COLOURS) {
      const racer = kartBody(colour);
      expect(racer.positions).toEqual(player.positions);
      expect(racer.indices).toEqual(player.indices);
      let painted = 0;
      for (let v = 0; v < player.colors.length; v += 3) {
        if (same(player, v, KART.body)) {
          expect(same(racer, v, colour)).toBe(true);
          painted++;
        } else {
          expect([racer.colors[v], racer.colors[v + 1], racer.colors[v + 2]]).toEqual([player.colors[v], player.colors[v + 1], player.colors[v + 2]]);
        }
      }
      expect(painted).toBeGreaterThan(0);
    }
  });

  it('has seven colours that stand apart from each other, the player’s kart, the grass, the road, the sea and the gates’ teal', () => {
    expect(RACER_COLOURS).toHaveLength(7);
    const apart = (a: Rgb, b: Rgb) => Math.hypot(a[0] - b[0], a[1] - b[1], a[2] - b[2]);
    const others: Array<[string, Rgb]> = [
      ['the player’s kart', KART.body],
      ['lush grass', TERRAIN.grassLush],
      ['dry grass', TERRAIN.grassDry],
      ['the road', ROAD.asphalt],
      ['deep sea', WATER.deep],
      ['shallow sea', WATER.shallow],
      ['the lap gates’ teal', ROAD.lapGateBeam],
    ];
    RACER_COLOURS.forEach((colour, k) => {
      for (const [name, other] of others) expect(apart(colour, other), `racer ${k + 1} against ${name}`).toBeGreaterThan(0.3);
      RACER_COLOURS.forEach((other, j) => {
        if (j !== k) expect(apart(colour, other), `racers ${k + 1} and ${j + 1}`).toBeGreaterThan(0.3);
      });
    });
    // Only the last is white, like the ghost: a race against the racers draws no ghost (M7.5a).
    expect(RACER_COLOURS.filter((colour) => apart(colour, GHOST) < 0.3)).toHaveLength(1);
  });
});

describe('a racer’s effects by its distance from the camera (M7.5b)', () => {
  it('shows them whole up to the near distance, none from the far one, and fades them between', () => {
    expect(effectShare(0, 40, 120)).toBe(1);
    expect(effectShare(40, 40, 120)).toBe(1);
    expect(effectShare(80, 40, 120)).toBeCloseTo(0.5, 12);
    expect(effectShare(120, 40, 120)).toBe(0);
    expect(effectShare(500, 40, 120)).toBe(0);
  });

  it('fades every sprite of a pose by a share, leaving the kart as it is', () => {
    const sprite = { kind: 'smoke' as const, at: { x: 0, y: 0, z: 0 }, axis: { x: 0, y: 0, z: 0 }, width: 1, length: 1, colour: [1, 1, 1] as Rgb, alpha: 0.8 };
    const pose = { ...ghostPose({ position: { x: 1, y: 2, z: 3 }, rotation: { x: 0, y: 0, z: 0, w: 1 } }, kartPose(resting, config)), sprites: [sprite, { ...sprite, kind: 'star' as const, alpha: 0.4 }] };
    expect(fadeSprites(pose, 1)).toBe(pose);
    const half = fadeSprites(pose, 0.5);
    expect(half.sprites.map((s) => s.alpha)).toEqual([0.4, 0.2]);
    expect({ ...half, sprites: [] }).toEqual({ ...pose, sprites: [] });
    expect(fadeSprites(pose, 0).sprites).toEqual([]);
  });
});

describe('smoke thinner in a pack (M7.7d)', () => {
  it('leaves each kart 1 / sqrt(n) of its smoke, n the karts sliding near it, itself counted', () => {
    expect(packShare(0)).toBe(1);
    expect(packShare(1)).toBe(1);
    expect(packShare(4)).toBeCloseTo(0.5, 12);
    expect(packShare(8)).toBeCloseTo(1 / Math.sqrt(8), 12);
  });

  it('counts for each kart the karts sliding within the distance of it, itself when it slides', () => {
    const at = (x: number, phase: 'none' | 'slide') => ({ position: { x, y: 0, z: 0 }, drift: { phase } });
    // Three sliding within 20 m of each other; one sliding 50 m off; one beside them not sliding.
    const karts = [at(0, 'slide'), at(10, 'slide'), at(19, 'slide'), at(69, 'slide'), at(5, 'none')];
    expect(slidingNear(karts, 20)).toEqual([3, 3, 3, 1, 3]);
  });

  it('eases the share towards its target, from all to none over the ease time', () => {
    expect(easeShare(1, 0.5, 0.1, 0.5)).toBeCloseTo(0.8, 12);
    expect(easeShare(1, 0.5, 1, 0.5)).toBe(0.5);
    expect(easeShare(0.5, 1, 0.25, 0.5)).toBe(1);
    expect(easeShare(0.6, 0.6, 0.1, 0.5)).toBe(0.6);
    // Back in time (a restart): straight to the target.
    expect(easeShare(1, 0.5, -1, 0.5)).toBe(0.5);
  });

  it('thins only the smoke of a pose by the share', () => {
    const sprite = { kind: 'smoke' as const, at: { x: 0, y: 0, z: 0 }, axis: { x: 0, y: 0, z: 0 }, width: 1, length: 1, colour: [1, 1, 1] as Rgb, alpha: 0.8 };
    const pose = { ...kartPose(resting, config), sprites: [sprite, { ...sprite, kind: 'star' as const, alpha: 0.4 }] };
    expect(thinSmoke(pose, 1)).toBe(pose);
    const thin = thinSmoke(pose, 0.5);
    expect(thin.sprites.map((s) => s.alpha)).toEqual([0.4, 0.4]);
    expect({ ...thin, sprites: [] }).toEqual({ ...pose, sprites: [] });
  });
});

describe('kartWheel', () => {
  const wheel = kartWheel(look);

  it('is a tyre of the set radius and width, about its own middle, turning about the sideways axis of the car', () => {
    let reach = 0;
    let width = 0;
    for (let v = 0; v < wheel.positions.length; v += 3) {
      reach = Math.max(reach, Math.hypot(wheel.positions[v + 1]!, wheel.positions[v + 2]!));
      width = Math.max(width, Math.abs(wheel.positions[v]!));
    }
    expect(reach).toBeCloseTo(look.wheelRadius, 6);
    expect(width).toBeLessThanOrEqual(look.wheelWidth / 2 + EPS);
    expect(width).toBeGreaterThan(look.wheelWidth / 2 - 0.02);
  });

  it('keeps the whole car under 600 triangles, four wheels and all', () => {
    expect(triangles(kartBody()) + 4 * triangles(wheel)).toBeLessThan(600);
  });
});

describe('kartPose', () => {
  it('draws each wheel where its spring is mounted, seen from above', () => {
    const pose = kartPose(resting, config);
    const mounts = wheelMounts(car);
    pose.wheels.forEach((wheel, i) => {
      expect(wheel.at.x).toBeCloseTo(mounts[i]!.x, 4);
      expect(wheel.at.z).toBeCloseTo(mounts[i]!.z, 4);
    });
  });

  it('stands each tyre on the ground, with no gap and no sinking, at rest on the flat', () => {
    const pose = kartPose(resting, config);
    for (const wheel of pose.wheels) {
      // The bottom of the drawn tyre, turned into the world's own directions.
      const bottom = rotate(pose.rotation, { x: wheel.at.x, y: wheel.at.y - look.wheelRadius, z: wheel.at.z });
      expect(Math.abs(pose.position.y + bottom.y)).toBeLessThan(0.001);
    }
  });

  it('shows the springs: a wheel hanging lower is drawn lower', () => {
    const dropped = { ...resting, wheels: resting.wheels.map((w, i) => (i === 0 ? { ...w, at: { ...w.at, y: w.at.y - 0.03 } } : w)) };
    const level = kartPose(resting, config);
    const hanging = kartPose(dropped, config);
    expect(hanging.wheels[0]!.at.y).toBeCloseTo(level.wheels[0]!.at.y - 0.03, 4);
    expect(hanging.wheels[1]!.at.y).toBeCloseTo(level.wheels[1]!.at.y, 9);
  });

  it('turns the front wheels with the stick, and not the rear', () => {
    const right = kartPose({ ...resting, input: makeInput({ steer: 1 }) }, config);
    const left = kartPose({ ...resting, input: makeInput({ steer: -0.5 }) }, config);
    // A turn to the right is clockwise seen from above: negative about the roof.
    expect(right.wheels[0]!.turn).toBeCloseTo(-look.steerAngle, 9);
    expect(right.wheels[1]!.turn).toBeCloseTo(-look.steerAngle, 9);
    expect(left.wheels[0]!.turn).toBeCloseTo(look.steerAngle * (64 / 127), 9);
    expect(right.wheels[2]!.turn).toBe(0);
    expect(right.wheels[3]!.turn).toBe(0);
    expect(kartPose(resting, config).wheels[0]!.turn).toBe(0);
  });

  it('places the car where the simulation says it is', () => {
    const pose = kartPose(resting, config);
    expect(pose.position).toEqual(resting.position);
    expect(pose.rotation).toEqual(resting.rotation);
  });

  it('lifts the whole kart along its roof during the hop, drawn only', () => {
    const hopping = kartPose({ ...resting, drift: { ...resting.drift, phase: 'hop', hop: 0.5 } }, config);
    const up = rotate(resting.rotation, { x: 0, y: 1, z: 0 });
    const lift = car.drift.hop.height;
    expect(hopping.position.x).toBeCloseTo(resting.position.x + up.x * lift, 9);
    expect(hopping.position.y).toBeCloseTo(resting.position.y + up.y * lift, 9);
    expect(hopping.position.z).toBeCloseTo(resting.position.z + up.z * lift, 9);
    // The wheels go up with it.
    expect(hopping.wheels).toEqual(kartPose(resting, config).wheels);
  });

  it('gives no sprites, no lean and no squash with no drift', () => {
    const pose = kartPose(resting, config);
    expect(pose.sprites).toHaveLength(0);
    expect(pose.lean).toBe(0);
    expect(pose.squash).toBe(1);
  });

  it('throws sparks from where the rear tyres meet the road while sliding from the first tier; the smoke only from the steps left behind (M6.5b)', () => {
    const slide = { ...resting.drift, phase: 'slide' as const, dir: 1 as const, tier: 2 as const, angle: car.drift.angle };
    const pose = kartPose({ ...resting, drift: slide }, config);
    const rear = [pose.wheels[2]!, pose.wheels[3]!];
    const { speed, life, gravity, patch } = look.sparks;
    const furthest = speed[1] * life + 0.5 * gravity * life ** 2 + Math.hypot(...patch);
    const streaks = pose.sprites.filter((s) => s.kind === 'streak');
    expect(streaks.length).toBeGreaterThan(0);
    for (const s of streaks) {
      const near = rear.some((wheel) => Math.hypot(s.at.x - wheel.at.x, s.at.y - (wheel.at.y - look.wheelRadius), s.at.z - wheel.at.z) <= furthest + 1e-9);
      expect(near).toBe(true);
    }
    // No smoke without the steps behind the car; from half a second of sliding on the road, the puffs it left.
    const sliding = { ...resting, drift: { ...slide, tier: 0 as const }, wheels: resting.wheels.map((wheel) => ({ ...wheel, surface: 'road' as const })) };
    expect(kartPose(sliding, config).sprites.some((s) => s.kind === 'smoke')).toBe(false);
    const states: CarState[] = Array.from({ length: 30 }, (_, k) => ({ ...sliding, step: resting.step - 29 + k }));
    const puffs = kartPose(states.at(-1)!, config, states).sprites.filter((s) => s.kind === 'smoke');
    expect(puffs.length).toBeGreaterThan(4);
    expect(puffs).toHaveLength(smokeSprites(states, states.at(-1)!.step, look, car.wheels.radius, config.sim.stepsPerSecond).length);
  });

  it('leans the body out of the corner while sliding and turns the front wheels against it, the rear wheels straight', () => {
    const slide = { ...resting.drift, phase: 'slide' as const, dir: 1 as const, tier: 0 as const, angle: car.drift.angle };
    const pose = kartPose({ ...resting, drift: slide, input: makeInput({ steer: 1, drift: true }) }, config);
    // Sliding right: the body leans left, and the front wheels point left, out of the corner (positive about the roof).
    expect(pose.lean).toBeCloseTo(look.lean, 9);
    expect(pose.wheels[0]!.turn).toBeCloseTo(look.counterSteer, 9);
    expect(pose.wheels[1]!.turn).toBeCloseTo(look.counterSteer, 9);
    expect(pose.wheels[2]!.turn).toBe(0);
  });

  it("draws the dust left on the trail behind it, brought from the world into the car's own directions (M6.5a)", () => {
    const turn = { x: 0, y: Math.sin(0.4), z: 0, w: Math.cos(0.4) };
    const ahead = rotate(turn, { x: 0, y: 0, z: -20 });
    const states: CarState[] = Array.from({ length: 30 }, (_, k) => {
      const moved = (k - 29) / config.sim.stepsPerSecond;
      const shift = (v: { x: number; y: number; z: number }) => ({ x: v.x + ahead.x * moved, y: v.y, z: v.z + ahead.z * moved });
      return {
        ...resting,
        step: 571 + k,
        rotation: turn,
        velocity: ahead,
        position: shift(resting.position),
        wheels: resting.wheels.map((wheel) => ({ ...wheel, surface: 'grass' as const, at: shift(wheel.at) })),
      };
    });
    const now = states.at(-1)!;
    expect(kartPose(now, config).sprites).toHaveLength(0);
    const pose = kartPose(now, config, states);
    const world = dustSprites(states, now.step, look, car.wheels.radius, config.sim.stepsPerSecond);
    const puffs = pose.sprites.filter((s) => s.kind === 'smoke');
    expect(world.length).toBeGreaterThan(4);
    expect(puffs).toHaveLength(world.length);
    const back = { x: -turn.x, y: -turn.y, z: -turn.z, w: turn.w };
    world.forEach((sprite, k) => {
      const local = rotate(back, { x: sprite.at.x - now.position.x, y: sprite.at.y - now.position.y, z: sprite.at.z - now.position.z });
      expect(puffs[k]!.at.x).toBeCloseTo(local.x, 9);
      expect(puffs[k]!.at.y).toBeCloseTo(local.y, 9);
      expect(puffs[k]!.at.z).toBeCloseTo(local.z, 9);
      expect(puffs[k]!.width).toBe(sprite.width);
    });
  });

  it('draws the boost flame while a boost runs', () => {
    const pose = kartPose({ ...resting, drift: { ...resting.drift, boostLeft: 0.4, boostTier: 3 } }, config);
    expect(pose.sprites.filter((s) => s.kind === 'flame').length).toBeGreaterThan(0);
  });
});

describe('ghostPose (M5.3)', () => {
  it('draws the kart at a kept place with the resting kart wheels, unturned, and nothing of a drift', () => {
    const atRest = kartPose({ ...resting, input: makeInput({ steer: 1 }) }, config);
    const place = { position: { x: 10, y: 2, z: -40 }, rotation: { x: 0, y: Math.SQRT1_2, z: 0, w: Math.SQRT1_2 } };
    const pose = ghostPose(place, atRest);
    expect(pose.position).toEqual(place.position);
    expect(pose.rotation).toEqual(place.rotation);
    expect(pose.wheels.map((wheel) => wheel.at)).toEqual(atRest.wheels.map((wheel) => wheel.at));
    expect(pose.wheels.every((wheel) => wheel.turn === 0)).toBe(true);
    expect(pose.sprites).toEqual([]);
    expect(pose.lean).toBe(0);
    expect(pose.squash).toBe(1);
  });
});
