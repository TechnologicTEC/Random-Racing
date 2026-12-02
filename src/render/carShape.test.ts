import { beforeAll, describe, expect, it } from 'vitest';
import { config } from '../config';
import { wheelMounts } from '../sim/car/suspension';
import { makeInput } from '../sim/input';
import { loadRapier, type Rapier } from '../sim/physics/rapier';
import { rotate } from '../sim/quat';
import { createSimOn, type CarState } from '../sim/sim';
import { hold } from '../testing/simDriving';
import { flatGround } from '../testing/testGrounds';
import { ghostPose, kartBody, kartPose, kartWheel } from './carShape';
import { KART } from './palette';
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
