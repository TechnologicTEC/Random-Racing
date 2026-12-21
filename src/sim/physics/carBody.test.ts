import { beforeAll, describe, expect, it } from 'vitest';
import { config } from '../../config';
import { generateWorld, type WorldResult } from '../../gen';
import { wallPieces } from '../../gen/road/barriers';
import { gateBoxes } from '../../gen/road/startGate';
import { flatGround, poseOn, wallGround } from '../../testing/testGrounds';
import { startPose } from '../start';
import { createCarPhysics, createFieldPhysics, type CarPhysics, type FieldPhysics, type KartPhysics } from './carBody';
import { loadRapier, type Rapier } from './rapier';

/** A hilly seed with banked corners, walls that open, woods and a sloped lap. */
const SEED = 7;
const DOWN = { x: 0, y: -1, z: 0 };
const radius = config.car.wheels.radius;

let rapier: Rapier;
let world: WorldResult;
beforeAll(async () => {
  rapier = await loadRapier();
  world = generateWorld(SEED, config);
});

const winner = (): WorldResult['track']['candidates'][number] => world.track.candidates[world.track.winnerIndex]!;
const island = (): CarPhysics => createCarPhysics(rapier, { kind: 'island', world }, config, startPose(world, config));

describe('castWheel', () => {
  it('finds the road under a wheel before the first step', () => {
    const physics = island();
    const { line, profile } = winner();
    for (const sample of [20, 90, 200, 333]) {
      const hit = physics.castWheel({ x: line.x[sample]!, y: profile.height[sample]! + 1, z: line.z[sample]! }, DOWN, 3);
      expect(hit, `sample ${sample}`).not.toBeNull();
      expect(hit!.collider).toBe(physics.colliders.road);
      // The ball stops with its middle its own radius above the road: a little more, measured straight down, where the road slopes.
      expect(hit!.distance).toBeGreaterThan(1 - radius - 0.03);
      expect(hit!.distance).toBeLessThan(1 - radius + 0.005);
      // The road's own slope where it was met, pointing up out of it.
      expect(hit!.normal.y).toBeGreaterThan(0.97);
      expect(hit!.normal.x ** 2 + hit!.normal.y ** 2 + hit!.normal.z ** 2).toBeCloseTo(1, 5);
    }
    physics.free();
  });

  it('finds the ground off the road, and nothing when it is out of reach', () => {
    const physics = island();
    const { line, profile } = winner();
    // 40 m to the right of the road at sample 60: open ground on this seed or not, it is the ground, the road or nothing else.
    const x = line.x[60]! - line.tz[60]! * 40;
    const z = line.z[60]! + line.tx[60]! * 40;
    const hit = physics.castWheel({ x, y: profile.height[60]! + 60, z }, DOWN, 200);
    expect(hit).not.toBeNull();
    expect(hit!.collider).toBe(physics.colliders.ground);
    expect(physics.castWheel({ x: line.x[20]!, y: profile.height[20]! + 5, z: line.z[20]! }, DOWN, 2)).toBeNull();
    physics.free();
  });

  it('gives the same answer straight after a restore, before any step', () => {
    const first = island();
    const { line, profile } = winner();
    const from = { x: line.x[90]!, y: profile.height[90]! + 1, z: line.z[90]! };
    const before = first.castWheel(from, DOWN, 3);
    const saved = first.snapshot();
    const second = island();
    second.restore(saved);
    expect(second.castWheel(from, DOWN, 3)).toEqual(before);
    first.restore(saved);
    expect(first.castWheel(from, DOWN, 3)).toEqual(before);
    first.free();
    second.free();
  });

  it('passes through walls, the gate, trees and rocks: a wheel feels only the ground, the road and the kerbs', () => {
    const physics = island();
    const { line, profile } = winner();
    const { ground, road, kerbs } = physics.colliders;
    const drivable = [ground, road, kerbs];

    // Down through the top of walls at full height, a few along the lap.
    const pieces = wallPieces(line, profile.height, world.road.cross, world.road.width, world.road.walls, config);
    expect(pieces.length).toBeGreaterThan(100);
    for (let p = 5; p < pieces.length; p += Math.floor(pieces.length / 12)) {
      const { from, to } = pieces[p]!;
      const hit = physics.castWheel({ x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 + 2, z: (from.z + to.z) / 2 }, DOWN, 30);
      expect(hit, `wall piece ${p}`).not.toBeNull();
      expect(drivable, `wall piece ${p}`).toContain(hit!.collider);
      // It went down past the top of the wall.
      expect(hit!.distance).toBeGreaterThan(2);
    }

    // Down through the gate's beam, onto the start line.
    const beam = physics.castWheel({ x: line.x[0]!, y: profile.height[0]! + 30, z: line.z[0]! }, DOWN, 60);
    expect(beam!.collider).toBe(road);
    expect(beam!.distance).toBeCloseTo(30 - radius, 1);

    // Down the middle of tree trunks and through rocks, onto the ground they stand on.
    const { trees, rocks } = world.decor;
    expect(trees.count).toBeGreaterThan(50);
    for (let t = 0; t < trees.count; t += Math.floor(trees.count / 10)) {
      const hit = physics.castWheel({ x: trees.x[t]!, y: trees.y[t]! + 20, z: trees.z[t]! }, DOWN, 40);
      expect(hit!.collider, `tree ${t}`).toBe(ground);
      expect(hit!.distance).toBeGreaterThan(19.5);
    }
    for (let r = 0; r < rocks.count; r += Math.max(1, Math.floor(rocks.count / 10))) {
      const hit = physics.castWheel({ x: rocks.x[r]!, y: rocks.y[r]! + 20, z: rocks.z[r]! }, DOWN, 40);
      expect(hit!.collider, `rock ${r}`).toBe(ground);
    }
    physics.free();
  });

  it('does not feel the car itself', () => {
    const physics = island();
    const { position } = startPose(world, config);
    const hit = physics.castWheel({ x: position.x, y: position.y + 2, z: position.z }, DOWN, 5);
    expect(hit!.collider).toBe(physics.colliders.road);
    expect(hit!.distance).toBeGreaterThan(2);
    physics.free();
  });
});

describe('the body still meets everything', () => {
  it('rests on a plain test ground, and its colliders are named', () => {
    const ground = flatGround();
    const physics = createCarPhysics(rapier, ground.course, config, ground.start);
    expect(physics.colliders.road).toBeGreaterThanOrEqual(0);
    expect(physics.colliders.walls).toEqual([]);
    for (let i = 0; i < 120; i++) physics.step();
    const { position, velocity } = physics.motion();
    // The box that meets things starts `body.raise` above the drawn floor (Tane, 10a-6), so the body rests that much lower.
    expect(position.y).toBeCloseTo(config.car.body.halfHeight - config.car.body.raise, 2);
    expect(Math.abs(velocity.y)).toBeLessThan(0.01);
    physics.free();
  });
});

describe('push and twist', () => {
  /** A car hanging in the air over the flat ground, so nothing but the push moves it at once. */
  const hanging = (): CarPhysics => {
    const ground = flatGround();
    return createCarPhysics(rapier, ground.course, config, { position: { x: 0, y: 5, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 } });
  };

  it('a push through the middle changes its speed by the push over its mass, and does not turn it', () => {
    const physics = hanging();
    physics.push({ x: config.car.mass * 2, y: config.car.mass, z: -config.car.mass * 3 });
    const { velocity, spin } = physics.motion();
    expect(velocity.x).toBeCloseTo(2, 5);
    expect(velocity.y).toBeCloseTo(1, 5);
    expect(velocity.z).toBeCloseTo(-3, 5);
    expect(spin).toEqual({ x: 0, y: 0, z: 0 });
    physics.free();
  });

  it('a push off the middle turns it too: up at its right side rolls it to the left', () => {
    const physics = hanging();
    physics.push({ x: 0, y: config.car.mass, z: 0 }, { x: 0.5, y: 5, z: 0 });
    const { velocity, spin } = physics.motion();
    expect(velocity.y).toBeCloseTo(1, 5);
    // Turning about +z (anticlockwise seen from behind): the right side rises.
    expect(spin.z).toBeGreaterThan(0.5);
    expect(Math.abs(spin.x)).toBeLessThan(1e-6);
    expect(Math.abs(spin.y)).toBeLessThan(1e-6);
    physics.free();
  });

  it('a twist about its upright axis turns it by the twist over its resistance to turning, and does not move it', () => {
    const physics = hanging();
    const { halfWidth, halfLength } = config.car.body;
    // A solid box turning about its upright axis: mass x (width squared + length squared) / 12.
    const inertia = (config.car.mass * ((2 * halfWidth) ** 2 + (2 * halfLength) ** 2)) / 12;
    physics.twist({ x: 0, y: inertia * 1.5, z: 0 });
    const { velocity, spin } = physics.motion();
    expect(spin.y).toBeCloseTo(1.5, 4);
    expect(velocity).toEqual({ x: 0, y: 0, z: 0 });
    physics.free();
  });
});

describe('touching: the solid thing the body is against', () => {
  /** Stands the body at a point, turned as at the start, and lets the physics take one step. */
  function placedAt(at: { x: number; y: number; z: number }): CarPhysics {
    const physics = createCarPhysics(rapier, { kind: 'island', world }, config, { position: at, rotation: startPose(world, config).rotation });
    physics.step();
    return physics;
  }

  it('keeps the weight and balance of the whole box when the box is raised: a push through the middle of the body turns it not at all', () => {
    const ground = flatGround();
    const physics = createCarPhysics(rapier, ground.course, config, { ...ground.start, position: { ...ground.start.position, y: ground.start.position.y + 5 } });
    const { position } = physics.motion();
    physics.push({ x: 300, y: 0, z: -600 }, position);
    const { spin, velocity } = physics.motion();
    expect(Math.hypot(spin.x, spin.y, spin.z)).toBeLessThan(1e-6);
    // 300 kg: the push of 600 newton seconds forward gives 2 m/s.
    expect(velocity.z).toBeCloseTo(-600 / config.car.mass, 6);
    physics.free();
  });

  it('names nothing while the body rests on the road: the ground, the road and the kerbs never count', () => {
    const ground = flatGround();
    const physics = createCarPhysics(rapier, ground.course, config, ground.start);
    for (let i = 0; i < 120; i++) physics.step();
    // The body has settled onto the road (no springs here), so it is touching it.
    expect(physics.motion().position.y).toBeCloseTo(config.car.body.halfHeight - config.car.body.raise, 2);
    expect(physics.touching()).toBeNull();
    physics.free();
  });

  it('names nothing on the start line', () => {
    const physics = createCarPhysics(rapier, { kind: 'island', world }, config, startPose(world, config));
    physics.step();
    expect(physics.touching()).toBeNull();
    physics.free();
  });

  it('names a wall, the gate, a tree or a rock that the body is pushed into, with the way out of it', () => {
    const { line, profile } = winner();
    const pieces = wallPieces(line, profile.height, world.road.cross, world.road.width, world.road.walls, config);
    const piece = pieces[Math.floor(pieces.length / 2)]!;
    const wall = placedAt({ x: (piece.from.x + piece.to.x) / 2, y: (piece.from.y + piece.to.y) / 2 - 0.3, z: (piece.from.z + piece.to.z) / 2 });
    expect(wall.touching()?.thing).toBe('wall');
    wall.free();

    const post = gateBoxes(line, profile.height, world.road.cross, world.road.width, config)[0]!;
    const gate = placedAt({ x: post.x, y: post.y, z: post.z });
    expect(gate.touching()?.thing).toBe('gate');
    gate.free();

    const { trees, rocks } = world.decor;
    const tree = placedAt({ x: trees.x[0]!, y: trees.y[0]! + 1, z: trees.z[0]! });
    expect(tree.touching()?.thing).toBe('tree');
    tree.free();

    // The biggest rock, with the body's bottom just under its top.
    let biggest = 0;
    for (let r = 1; r < rocks.count; r++) if (rocks.size[r]! > rocks.size[biggest]!) biggest = r;
    const rock = placedAt({ x: rocks.x[biggest]!, y: rocks.y[biggest]! + 0.4, z: rocks.z[biggest]! });
    const touch = rock.touching();
    expect(touch?.thing).toBe('rock');
    // One long.
    expect(Math.hypot(touch!.normal.x, touch!.normal.y, touch!.normal.z)).toBeCloseTo(1, 6);
    rock.free();
  });

  it('gives the same answer after a restore', () => {
    const { trees } = world.decor;
    const tree = placedAt({ x: trees.x[0]!, y: trees.y[0]! + 1, z: trees.z[0]! });
    const saved = tree.snapshot();
    const other = createCarPhysics(rapier, { kind: 'island', world }, config, startPose(world, config));
    other.restore(saved);
    expect(other.touching()?.thing).toBe('tree');
    tree.free();
    other.free();
  });
});

describe('touching on a test ground', () => {
  it('names the wall the body leans on, with the slope pointing out of the wall towards the car', () => {
    const ground = wallGround();
    // The body's right side 10 cm into the wall's face.
    const at = poseOn(ground, ground.wallAt - config.car.body.halfWidth + 0.1, -50, { x: 0, z: -1 }, config);
    const physics = createCarPhysics(rapier, ground.course, config, at);
    physics.step();
    const touch = physics.touching();
    expect(touch?.thing).toBe('wall');
    expect(touch!.normal.x).toBeLessThan(-0.99);
    physics.free();
  });
});

describe('several karts in one world (M7.1a)', () => {
  /** Two karts on the flat ground, `gap` metres apart along the way they face, the second ahead, both settled onto the road. */
  function pair(gap: number): FieldPhysics {
    const ground = flatGround();
    const field = createFieldPhysics(rapier, ground.course, config, [ground.start, poseOn(ground, 0, -gap, { x: 0, z: -1 }, config)]);
    for (let i = 0; i < 60; i++) field.step();
    return field;
  }

  it('builds a body for every start, each where its start says', () => {
    const field = pair(8);
    expect(field.karts).toHaveLength(2);
    expect(field.karts[0]!.motion().position.z).toBeCloseTo(0, 1);
    expect(field.karts[1]!.motion().position.z).toBeCloseTo(-8, 1);
    field.free();
  });

  it('a kart driven into a still one pushes it forwards, and each names the other as a kart', () => {
    const field = pair(6);
    const [back, front] = field.karts as [KartPhysics, KartPhysics];
    back.push({ x: 0, y: 0, z: -config.car.mass * 12 });
    let named = false;
    for (let i = 0; i < 60; i++) {
      field.step();
      if (back.touching()?.thing === 'kart' && front.touching()?.thing === 'kart') named = true;
    }
    expect(named).toBe(true);
    expect(front.motion().position.z).toBeLessThan(-6.5);
    field.free();
  });

  it('a wheel cast down onto another kart passes through it to the road', () => {
    const field = pair(8);
    const below = field.karts[1]!.motion().position;
    const hit = field.karts[0]!.castWheel({ x: below.x, y: below.y + 3, z: below.z }, DOWN, 10);
    expect(hit).not.toBeNull();
    expect(hit!.collider).toBe(field.colliders.road);
    expect(hit!.distance).toBeGreaterThan(3);
    field.free();
  });

  it('a kart passing through meets no other kart, and meets them again once it stops', () => {
    const field = pair(6);
    const [back, front] = field.karts as [KartPhysics, KartPhysics];
    back.passThrough(true);
    back.push({ x: 0, y: 0, z: -config.car.mass * 12 });
    for (let i = 0; i < 40; i++) {
      field.step();
      expect(back.touching()).toBeNull();
    }
    expect(front.motion().position.z).toBeCloseTo(-6, 1);
    back.passThrough(false);
    // Now overlapping: they meet again and push apart.
    field.step();
    expect(back.touching()?.thing).toBe('kart');
    field.free();
  });

  it('a kinematic kart (M8.4a) goes where it is told, is never pushed by a kart driven into it, and is met by it', () => {
    const field = pair(6);
    const [back, front] = field.karts as [KartPhysics, KartPhysics];
    front.setKinematic(true);
    const start = front.motion();
    back.push({ x: 0, y: 0, z: -config.car.mass * 12 });
    let met = false;
    for (let i = 1; i <= 60; i++) {
      // Rolling on slowly along -z, 2 m/s, and turning a little about its upright axis.
      const turn = 0.002 * i;
      const told = {
        position: { x: start.position.x, y: start.position.y, z: start.position.z - (2 * i) / 60 },
        rotation: { x: 0, y: Math.sin(turn / 2), z: 0, w: Math.cos(turn / 2) },
        velocity: { x: 0, y: 0, z: -2 },
        spin: { x: 0, y: 0.12, z: 0 },
      };
      front.setNext(told);
      field.step();
      const at = front.motion();
      expect(at.position).toEqual({ x: Math.fround(told.position.x), y: Math.fround(told.position.y), z: Math.fround(told.position.z) });
      // Its turn to the last bit or two of a 32-bit number.
      expect(Math.abs(at.rotation.y - told.rotation.y)).toBeLessThan(1e-6);
      if (back.touching()?.thing === 'kart' && front.touching()?.thing === 'kart') met = true;
    }
    expect(met).toBe(true);
    // Stopped by it, no faster than it goes, rather than pushing it on.
    expect(back.motion().velocity.z).toBeGreaterThan(-2.2);
    field.free();
  });

  it('two kinematic karts moved into each other never meet; made driven again, a kart moves on from the motion it is set to', () => {
    const field = pair(6);
    const [a, b] = field.karts as [KartPhysics, KartPhysics];
    a.setKinematic(true);
    b.setKinematic(true);
    const [fromA, fromB] = [a.motion(), b.motion()];
    for (let i = 1; i <= 40; i++) {
      a.setNext({ ...fromA, position: { ...fromA.position, z: fromA.position.z - (6 * i) / 40 } });
      b.setNext({ ...fromB, position: { ...fromB.position, z: fromB.position.z + (6 * i) / 40 } });
      field.step();
      expect(a.touching()).toBeNull();
      expect(b.touching()).toBeNull();
    }
    // Apart again, then a is driven: it carries on at the speed it is set to.
    a.setNext({ ...fromA, position: { ...fromA.position, x: 10 } });
    field.step();
    a.setKinematic(false);
    a.setMotion({ position: { ...fromA.position, x: 10 }, rotation: fromA.rotation, velocity: { x: 0, y: 0, z: -9 }, spin: { x: 0, y: 0, z: 0 } });
    expect(a.motion().velocity).toEqual({ x: 0, y: 0, z: -9 });
    field.step();
    expect(a.motion().position.z).toBeCloseTo(fromA.position.z - 9 / 60, 2);
    field.free();
  });

  it('a snapshot brings every kart back, in another field of the same course', () => {
    const field = pair(6);
    field.karts[0]!.push({ x: 0, y: 0, z: -config.car.mass * 12 });
    for (let i = 0; i < 20; i++) field.step();
    const saved = field.snapshot();
    const other = pair(10);
    other.restore(saved);
    for (let i = 0; i < 2; i++) expect(other.karts[i]!.motion()).toEqual(field.karts[i]!.motion());
    field.step();
    other.step();
    for (let i = 0; i < 2; i++) expect(other.karts[i]!.motion()).toEqual(field.karts[i]!.motion());
    field.free();
    other.free();
  });
});

describe('place', () => {
  it('stands the body at a pose, still, wherever it was and however it was moving', () => {
    const ground = flatGround();
    const physics = createCarPhysics(rapier, ground.course, config, ground.start);
    physics.push({ x: 300 * 5, y: 300 * 2, z: -300 * 8 });
    physics.twist({ x: 40, y: 90, z: -20 });
    for (let i = 0; i < 30; i++) physics.step();
    const pose = poseOn(ground, 40, -60, { x: 0.6, z: -0.8 }, config);
    physics.place(pose);
    const motion = physics.motion();
    // The physics engine keeps positions as 32-bit numbers.
    for (const axis of ['x', 'y', 'z'] as const) expect(motion.position[axis]).toBeCloseTo(pose.position[axis], 4);
    for (const axis of ['x', 'y', 'z', 'w'] as const) expect(motion.rotation[axis]).toBeCloseTo(pose.rotation[axis], 6);
    expect(motion.velocity).toEqual({ x: 0, y: 0, z: 0 });
    expect(motion.spin).toEqual({ x: 0, y: 0, z: 0 });
    physics.free();
  });
});
