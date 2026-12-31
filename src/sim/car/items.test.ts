import { beforeAll, describe, expect, it } from 'vitest';
import { config, type PhysicsConfig } from '../../config';
import { generateWorld, type WorldResult } from '../../gen';
import type { CornerKind, CornerSection } from '../../gen/types';
import { createBot } from '../../testing/botDriver';
import { lapPose } from '../../testing/cornerDriver';
import { circleAt, runUp } from '../../testing/simDriving';
import { crestGround, flatGround, grassGround, poseOn, wallGround, type TestGround } from '../../testing/testGrounds';
import { createFieldOn, type CarState, type Field } from '../field';
import { makeInput, type RawInput } from '../input';
import type { KartAid } from '../items/types';
import { loadRapier, type Rapier } from '../physics/rapier';
import { rotate } from '../quat';
import type { Pose } from '../start';
import { DRIFT_ENDS, driftSteps, NO_DRIFT, stepDrift, type DriftAsk } from './drift';
import { slowChange } from './drive';

/** What an item does to a kart (M9.3): a gust's and a gale's push, and a hit. */
let rapier: Rapier;
beforeAll(async () => {
  rapier = await loadRapier();
});

const car = config.car;
const top = car.engine.topSpeed;
const perSecond = config.sim.stepsPerSecond;
const dt = 1 / perSecond;
const DEGREE = Math.PI / 180;
/**
 * The items' values, with a gust of 2 s: at the starting 1.5 s and 1.15 times top speed it gains 0.27 s, short of the plan's
 * 0.3 to 0.6. Longer and not faster, since a kart's hold over the tightest crests was set for the drift boost's 1.15.
 */
const items = { ...config.items, gust: { ...config.items.gust, time: 2 } };

const stepsOf = (seconds: number): number => Math.round(seconds * perSecond);

/** What acts on the kart at each step of a drive, counted from 0. */
type AidAt = (step: number) => KartAid | null;
const none: AidAt = () => null;

/** A hit on step `from`, as the rules give it: the hit itself on that step, and spun out from it for `hit.time`. */
const hitAt =
  (from: number, seconds: number = items.hit.time): AidAt =>
  (step) =>
    step < from || step >= from + stepsOf(seconds) ? null : { push: null, slow: { to: items.hit.to, rate: items.hit.rate }, hit: step === from };

/** A gust or a gale used on step `from`. */
const pushAt =
  (from: number, kind: 'gust' | 'gale'): AidAt =>
  (step) =>
    step < from || step >= from + stepsOf(items[kind].time) ? null : { push: { top: items[kind].top, accel: items[kind].accel, anyGround: kind === 'gale' }, slow: null, hit: false };

const start = (ground: TestGround, pose: Pose = ground.start): Field => createFieldOn(rapier, ground.course, config, { starts: [pose] });
const now = (field: Field): CarState => field.states()[0]!;

/** Steps a field of one, giving the state after each step. The aid's steps count from 0 at the start of this drive. */
function drive(field: Field, steps: number, press: RawInput | ((state: CarState, step: number) => RawInput), aid: AidAt = none): CarState[] {
  const states: CarState[] = [];
  let state = now(field);
  for (let step = 0; step < steps; step++) {
    field.step([makeInput(typeof press === 'function' ? press(state, step) : press)], [aid(step)]);
    state = now(field);
    states.push(state);
  }
  return states;
}

const flatSpeed = (state: CarState): number => Math.hypot(state.velocity.x, state.velocity.z);
const roofUp = (state: CarState): number => rotate(state.rotation, { x: 0, y: 1, z: 0 }).y;
const heading = (state: CarState): number => {
  const nose = rotate(state.rotation, { x: 0, y: 0, z: -1 });
  return Math.atan2(-nose.x, -nose.z);
};
const wrap = (angle: number): number => angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI));

/** Full throttle to within half a per cent of top speed. */
const UP_TO_SPEED = stepsOf(runUp(car, 0.995).seconds + 0.5);

/** The flat ground with the kart at top speed, from 90 m behind its middle. */
function atTopSpeed(): Field {
  const ground = flatGround();
  const field = start(ground, poseOn(ground, 0, 90, { x: 0, z: -1 }, config));
  drive(field, UP_TO_SPEED, { throttle: 1 });
  expect(now(field).speed).toBeGreaterThan(0.99 * top);
  return field;
}

/**
 * What an aid is worth on the flat at top speed, in seconds: driven for `seconds` at full throttle with it and without
 * it, the metres between the two over the speed. Above 0 it gains time. The kart must be back within 1% of top speed.
 */
function worth(aid: AidAt, seconds: number): number {
  const [helped, plain] = [aid, none].map((acting) => {
    const field = atTopSpeed();
    const last = drive(field, stepsOf(seconds), { throttle: 1 }, acting).at(-1)!;
    field.free();
    return last;
  }) as [CarState, CarState];
  expect(Math.abs(helped.speed / top - 1), 'back near top speed').toBeLessThan(0.01);
  return (plain.position.z - helped.position.z) / top;
}

describe('the drift rules, hit by an item (M9.3)', () => {
  const steps = driftSteps(car, perSecond);
  const ask = (change: Partial<DriftAsk> = {}): DriftAsk => ({ button: true, steer: 1, brake: 0, speed: (top * 2) / 3, wheelsDown: 4, hit: null, ...change });

  it('has its reason last, so every fingerprint before it holds', () => {
    expect(DRIFT_ENDS).toEqual(['let go', 'wall', 'gate', 'tree', 'rock', 'brake', 'slow', 'respawn', 'item']);
  });

  it('ends a slide with its charge lost, counted once, and the nose swings back', () => {
    let state = NO_DRIFT;
    for (let i = 0; i < 80; i++) state = stepDrift(state, ask(), car, steps);
    expect(state).toMatchObject({ phase: 'slide', charge: 80, slide: 1 });
    const hit = stepDrift(state, ask({ item: true }), car, steps);
    expect(hit).toMatchObject({ phase: 'none', dir: 1, charge: 0, hopLeft: 0, boostLeft: 0, boostTier: 0, ended: 'item', ends: 1, held: true });
    expect(hit.slide).toBeCloseTo(1 - 1 / steps.recover, 12);
  });

  it('gives no boost for a slide let go on the very step of the hit', () => {
    let state = NO_DRIFT;
    for (let i = 0; i < 80; i++) state = stepDrift(state, ask(), car, steps);
    expect(stepDrift(state, ask({ button: false, item: true }), car, steps)).toMatchObject({ phase: 'none', boostLeft: 0, boostTier: 0, ended: 'item', ends: 1 });
  });

  it('ends a hop, counting no slide, and starts none on that step', () => {
    const hop = stepDrift(NO_DRIFT, ask({ steer: 0 }), car, steps);
    expect(hop.phase).toBe('hop');
    expect(stepDrift(hop, ask({ item: true }), car, steps)).toMatchObject({ phase: 'none', dir: 0, hopLeft: 0, ended: null, ends: 0 });
    expect(stepDrift(NO_DRIFT, ask({ item: true }), car, steps)).toMatchObject({ phase: 'none', hopLeft: 0, held: true });
  });

  it('ends a boost, leaving what the last slide ended with', () => {
    const boosting = { ...NO_DRIFT, boostLeft: 40, boostTier: 2, ended: 'let go', ends: 1 } as const;
    expect(stepDrift(boosting, ask({ button: false, item: true }), car, steps)).toMatchObject({ boostLeft: 0, boostTier: 0, ended: 'let go', ends: 1 });
  });

  it('starts nothing while spun out, nor after it until the button is pressed again', () => {
    let state = stepDrift(NO_DRIFT, ask({ spun: true }), car, steps);
    expect(state).toMatchObject({ phase: 'none', held: true });
    state = stepDrift(state, ask(), car, steps);
    expect(state.phase).toBe('none');
    state = stepDrift(stepDrift(state, ask({ button: false }), car, steps), ask(), car, steps);
    expect(state.phase).toBe('slide');
  });
});

describe('slowChange: a spun-out kart along its line of travel (M9.3)', () => {
  const floor = items.hit.to * top;
  const slowed = (speed: number, brake = 0, pull = 0, share = 1): number => slowChange(speed, pull, brake, share, floor, items.hit.rate, car, dt);

  it('slows it at the rate, down to the floor and no further', () => {
    expect(slowed(top)).toBeCloseTo(-items.hit.rate * dt, 12);
    expect(slowed(floor + 0.1)).toBeCloseTo(-0.1, 12);
    expect(slowed(floor)).toBe(0);
    expect(slowed(top, 0, 0, 0.5)).toBeCloseTo((-items.hit.rate * dt) / 2, 12);
    expect(slowed(top, 0, 0, 0)).toBe(0);
  });

  it('neither speeds up nor slows a kart under it, and holds one that is all but still', () => {
    expect(slowed(floor / 2)).toBe(0);
    expect(slowed(0.2)).toBeCloseTo(-0.2, 12);
    expect(slowed(0, 0, -0.05)).toBeCloseTo(0.05, 12);
  });

  it('lets the brake take it on past the floor, to a stop and never into reverse', () => {
    expect(slowed(floor / 2, 1)).toBeCloseTo(-car.brake.strength * dt, 12);
    expect(slowed(0.1, 1)).toBeCloseTo(-0.1, 12);
    expect(slowed(0, 1)).toBeCloseTo(0, 12);
  });
});

describe('a hit on the flat (M9.3)', () => {
  it('brings a kart at top speed to 40% of it within a second, upright, on its line and its heading', () => {
    const field = atTopSpeed();
    const before = now(field);
    const states = drive(field, stepsOf(items.hit.time), { throttle: 1 }, hitAt(0));
    expect(states.at(-1)!.speed).toBeCloseTo(items.hit.to * top, 1);
    for (const state of states) {
      expect(state.speed).toBeGreaterThan(items.hit.to * top - 0.1);
      expect(roofUp(state)).toBeGreaterThan(Math.cos(3 * DEGREE));
      expect(Math.abs(state.position.x - before.position.x)).toBeLessThan(1);
      expect(Math.abs(wrap(heading(state) - heading(before)))).toBeLessThan(0.5 * DEGREE);
    }
    // Then the engine pulls again.
    expect(drive(field, 30, { throttle: 1 }).at(-1)!.speed).toBeGreaterThan(items.hit.to * top + 3);
    field.free();
  });

  it('costs 1.2 to 2 s in all, once it is back near top speed', () => {
    const cost = 0 - worth(hitAt(0), 9);
    console.log(`a hit costs ${cost.toFixed(2)} s`);
    expect(cost).toBeGreaterThan(1.2);
    expect(cost).toBeLessThan(2);
  });

  it('still steers while spun out', () => {
    const field = atTopSpeed();
    const before = heading(now(field));
    const after = drive(field, stepsOf(items.hit.time), { throttle: 1, steer: 0.5 }, hitAt(0)).at(-1)!;
    expect(wrap(before - heading(after)) / DEGREE).toBeGreaterThan(15);
    field.free();
  });

  it('does not speed up a slower kart, throttle down or not', () => {
    const ground = flatGround();
    const field = start(ground);
    drive(field, 60, { throttle: 1 });
    const speed = now(field).speed;
    expect(speed).toBeLessThan(items.hit.to * top);
    for (const state of drive(field, 60, { throttle: 1 }, hitAt(0))) expect(state.speed).toBeCloseTo(speed, 1);
    field.free();
  });

  it('hit standing still, it stays where it is', () => {
    const field = start(flatGround());
    drive(field, 60, {});
    const at = now(field).position;
    const after = drive(field, 60, { throttle: 1 }, hitAt(0)).at(-1)!;
    expect(Math.hypot(after.position.x - at.x, after.position.z - at.z)).toBeLessThan(0.01);
    field.free();
  });

  it('hit in the hop, it does not slide, and the stick only steers', () => {
    const field = atTopSpeed();
    drive(field, 3, { throttle: 1, drift: true });
    expect(now(field).drift.phase).toBe('hop');
    for (const state of drive(field, stepsOf(items.hit.time), { throttle: 1, drift: true, steer: 0.4 }, hitAt(0))) {
      expect(state.drift).toMatchObject({ phase: 'none', angle: 0, hop: 0, ends: 0 });
      expect(roofUp(state)).toBeGreaterThan(Math.cos(5 * DEGREE));
    }
    field.free();
  });

  it('hit in a slide, it loses the charge, the nose swings back in the usual time, and letting go gives no boost', () => {
    const field = atTopSpeed();
    drive(field, 1, { throttle: 1, drift: true, steer: 1 });
    drive(field, 79, { throttle: 1, drift: true });
    expect(now(field).drift).toMatchObject({ phase: 'slide', tier: 2 });
    const states = drive(field, stepsOf(items.hit.time), (_, step) => ({ throttle: 1, drift: step < 20 }), hitAt(0));
    expect(states[0]!.drift).toMatchObject({ phase: 'none', tier: 0, ended: 'item', ends: 1 });
    expect(states[stepsOf(car.drift.recover)]!.drift.angle).toBe(0);
    for (const state of states) {
      expect(state.drift.boostLeft).toBe(0);
      expect(roofUp(state)).toBeGreaterThan(Math.cos(5 * DEGREE));
    }
    // It goes where it points again, no faster than the hit leaves it.
    const last = states.at(-1)!;
    expect(Math.abs(last.speed - flatSpeed(last))).toBeLessThan(0.1);
    expect(last.speed).toBeLessThan(items.hit.to * top + 0.1);
    field.free();
  });

  it('hit in a boost, the boost is over and it slows as fast', () => {
    const field = atTopSpeed();
    drive(field, 1, { throttle: 1, drift: true, steer: 1 });
    drive(field, 110, { throttle: 1, drift: true });
    drive(field, 60, { throttle: 1 });
    const before = now(field);
    expect(before.drift.boostTier).toBe(3);
    const states = drive(field, 30, { throttle: 1 }, hitAt(0));
    expect(states[0]!.drift).toMatchObject({ boostLeft: 0, boostTier: 0 });
    expect(states[0]!.top).toBeCloseTo(top, 6);
    expect(before.speed - states.at(-1)!.speed).toBeCloseTo(items.hit.rate / 2, 0);
    field.free();
  });

  it('hit in a gust, spun out wins should both be asked for', () => {
    const field = atTopSpeed();
    drive(field, 40, { throttle: 1 }, pushAt(0, 'gust'));
    const before = now(field).speed;
    expect(before).toBeGreaterThan(1.1 * top);
    const both: AidAt = (step) => ({ push: { ...items.gust, anyGround: false }, slow: { to: items.hit.to, rate: items.hit.rate }, hit: step === 0 });
    const states = drive(field, 30, { throttle: 1 }, both);
    expect(before - states.at(-1)!.speed).toBeCloseTo(items.hit.rate / 2, 0);
    expect(states.at(-1)!.top).toBeCloseTo(top, 6);
    field.free();
  });

  it('hit in the air, it flies on as it was, loses its boost, and lands upright', () => {
    const crest = crestGround();
    const pose: Pose = { ...crest.start, position: { ...crest.start.position, y: crest.start.position.y + 6 } };
    const run = (aid: AidAt): CarState[] => {
      const field = start(crest, pose);
      const states = drive(field, 150, { throttle: 1 }, aid);
      field.free();
      return states;
    };
    const [plain, hit] = [run(none), run(hitAt(5))];
    const landed = plain.findIndex((state) => state.wheels.some((wheel) => wheel.touching));
    expect(landed).toBeGreaterThan(40);
    expect(hit.slice(0, landed)).toEqual(plain.slice(0, landed));
    for (const state of hit) expect(roofUp(state)).toBeGreaterThan(0.95);
  });
});

describe('a gust and a gale on the flat (M9.3)', () => {
  it('a gust from top speed gains 0.3 to 0.6 s', () => {
    const gain = worth(pushAt(0, 'gust'), 5);
    console.log(`a gust gains ${gain.toFixed(3)} s`);
    expect(gain).toBeGreaterThan(0.3);
    expect(gain).toBeLessThan(0.6);
  });

  it('a gale from top speed gains 1 to 1.8 s', () => {
    const gain = worth(pushAt(0, 'gale'), 8);
    console.log(`a gale gains ${gain.toFixed(3)} s`);
    expect(gain).toBeGreaterThan(1);
    expect(gain).toBeLessThan(1.8);
  });

  it.each(['gust', 'gale'] as const)('a %s pushes at its own rate to its own top speed and no further, throttle or not, and the reading follows', (kind) => {
    const { top: share, accel, time } = items[kind];
    for (const press of [{ throttle: 1 }, {}]) {
      const field = atTopSpeed();
      const before = now(field).speed;
      const states = drive(field, stepsOf(time), press, pushAt(0, kind));
      expect(states[9]!.speed - before).toBeCloseTo(10 * accel * dt, 1);
      expect(states.at(-1)!.speed).toBeCloseTo(share * top, 1);
      for (const state of states) {
        expect(state.speed).toBeLessThan(share * top + 0.05);
        expect(state.top).toBeCloseTo(share * top, 6);
      }
      expect(drive(field, 1, press)[0]!.top).toBeCloseTo(top, 6);
      field.free();
    }
  });

  it('the brake still brakes in a gale', () => {
    const field = atTopSpeed();
    const before = now(field).speed;
    const after = drive(field, 30, { throttle: 1, brake: 1 }, pushAt(0, 'gale')).at(-1)!;
    expect(before - after.speed).toBeCloseTo(car.brake.strength / 2, 0);
    field.free();
  });

  it('with a drift boost running, the higher top and the harder push win', () => {
    const field = atTopSpeed();
    drive(field, 1, { throttle: 1, drift: true, steer: 1 });
    drive(field, 110, { throttle: 1, drift: true });
    drive(field, 20, { throttle: 1 });
    expect(now(field).drift.boostTier).toBe(3);
    // A push weaker than the boost changes nothing; a gale's wins over it.
    const saved = field.snapshot();
    const plain = drive(field, 10, { throttle: 1 }).at(-1)!;
    field.restore(saved);
    const weak = drive(field, 10, { throttle: 1 }, () => ({ push: { top: 1.05, accel: 5, anyGround: false }, slow: null, hit: false })).at(-1)!;
    expect(weak.speed).toBeCloseTo(plain.speed, 2);
    expect(weak.top).toBeCloseTo(plain.top, 9);
    field.restore(saved);
    expect(drive(field, 40, { throttle: 1 }, pushAt(0, 'gale')).at(-1)!.speed).toBeCloseTo(items.gale.top * top, 1);
    field.free();
  });

  it.each(['gust', 'gale'] as const)('keeps the top-speed circle at full stick in a %s', (kind) => {
    const field = atTopSpeed();
    const states = drive(field, stepsOf(items[kind].time), { throttle: 1, steer: 1 }, pushAt(0, kind)).slice(-20);
    const radius = states.reduce((sum, state) => sum + flatSpeed(state) / Math.abs(state.spin.y), 0) / states.length;
    // Its path, not only its nose: how far the way it travels turns over the same steps.
    const travel = (state: CarState): number => Math.atan2(-state.velocity.x, -state.velocity.z);
    const turned = Math.abs(wrap(travel(states.at(-1)!) - travel(states[0]!)));
    const path = (flatSpeed(states[0]!) * (states.length - 1) * dt) / turned;
    for (const measured of [radius, path]) {
      expect(measured).toBeGreaterThan(circleAt(car, top) * 0.97);
      expect(measured).toBeLessThan(circleAt(car, top) * 1.03);
    }
    // And steady: no more sideways slip than the steering itself asks for.
    for (const state of states) expect(roofUp(state)).toBeGreaterThan(Math.cos(6 * DEGREE));
    field.free();
  });

  it('a gale is not slowed on grass, a gust is, and once the gale is over the grass slows it again', () => {
    const ground = grassGround();
    const speeds = (['gust', 'gale'] as const).map((kind) => {
      const field = start(ground);
      let step = 0;
      while (-now(field).position.z < ground.grassFrom - 5 && step++ < 3000) drive(field, 1, { throttle: 1 });
      const states = drive(field, stepsOf(items[kind].time), { throttle: 1 }, pushAt(0, kind));
      const last = states.at(-1)!;
      expect(last.wheels.every((wheel) => wheel.surface === 'grass')).toBe(true);
      const after = drive(field, 300, { throttle: 1 }).at(-1)!;
      expect(after.speed).toBeLessThan(car.surfaces.grass * top + 0.1);
      field.free();
      return last;
    });
    expect(speeds[1]!.speed).toBeCloseTo(items.gale.top * top, 1);
    expect(speeds[1]!.top).toBeCloseTo(items.gale.top * top, 6);
    expect(speeds[0]!.top).toBeCloseTo(items.gust.top * car.surfaces.grass * top, 6);
    expect(speeds[0]!.speed).toBeLessThan(top);
  });

  it('nothing pushes in the air', () => {
    const crest = crestGround();
    const field = start(crest, { ...crest.start, position: { ...crest.start.position, y: crest.start.position.y + 6 } });
    for (const state of drive(field, 40, { throttle: 1 }, pushAt(0, 'gale'))) expect(flatSpeed(state)).toBeLessThan(0.01);
    field.free();
  });

  it.each(['gust', 'gale'] as const)('a %s holds the road over the tightest crest the generator allows, at its full speed', (kind) => {
    const crest = crestGround();
    const field = start(crest);
    let step = 0;
    while (-now(field).position.z < crest.crestStart - 45 && step++ < 3000) drive(field, 1, { throttle: 1 });
    const push = pushAt(0, kind)(0);
    let fastest = 0;
    let air = 0;
    let longest = 0;
    while (-now(field).position.z < crest.crestEnd + 40) {
      const state = drive(field, 1, { throttle: 1 }, () => push)[0]!;
      fastest = Math.max(fastest, state.speed);
      air = state.wheels.some((wheel) => wheel.touching) ? 0 : air + 1;
      longest = Math.max(longest, air);
      expect(roofUp(state)).toBeGreaterThan(0.97);
    }
    expect(fastest).toBeCloseTo(items[kind].top * top, 0);
    expect(longest, 'steps in the air').toBeLessThan(6);
    field.free();
  });

  it('a gale into a wall is held by it as any kart is', () => {
    const ground = wallGround();
    const field = start(ground, poseOn(ground, 0, 90, { x: 0, z: -1 }, config));
    drive(field, UP_TO_SPEED, { throttle: 1 });
    let touched = false;
    for (const state of drive(field, stepsOf(items.gale.time), { throttle: 1, steer: 0.3 }, pushAt(0, 'gale'))) {
      if (state.touch === 'wall') touched = true;
      expect(state.position.x).toBeLessThan(ground.wallAt);
      expect(roofUp(state)).toBeGreaterThan(0.95);
    }
    expect(touched).toBe(true);
    field.free();
  });
});

/** How a drive through a corner went, from its run-up to 120 m past it. */
interface Pass {
  finished: boolean;
  respawns: number;
  walls: number;
  others: number;
  lowestRoof: number;
  /** The most steps in a row with no wheel on the ground. */
  longestAir: number;
}

/**
 * The bot through one corner of an island from a standing start, sliding through it or on grip; the aid begins once the
 * kart is `at` metres past the corner's start (negative: before it).
 */
function through(world: WorldResult, corner: CornerSection, slide: boolean, begin: ((from: number) => AidAt) | null, at: number, cfg: PhysicsConfig & Pick<typeof config, 'track'> = config): Pass {
  const { line } = world.track.candidates[world.track.winnerIndex]!;
  const runUpMetres = 1.2 * runUp(car, 0.99).metres;
  const from = corner.startIndex - Math.round(runUpMetres / line.spacing);
  const field = createFieldOn(rapier, { kind: 'island', world }, cfg, { starts: [lapPose(world, from, cfg)] });
  const bot = createBot(world, cfg, { corners: slide ? [corner] : [] });
  const pass: Pass = { finished: false, respawns: 0, walls: 0, others: 0, lowestRoof: 1, longestAir: 0 };
  let state = now(field);
  let was = state.progress!.along;
  let gone = 0;
  let air = 0;
  let aid: AidAt | null = null;
  let last: CarState['touch'] = null;
  for (let step = 0; step < 60 * perSecond; step++) {
    if (begin && !aid && gone >= runUpMetres + at) aid = begin(step);
    field.step([makeInput(bot(state))], [aid?.(step) ?? null]);
    state = now(field);
    const along = state.progress!.along;
    let moved = along - was;
    if (moved < -line.length / 2) moved += line.length;
    else if (moved > line.length / 2) moved -= line.length;
    gone += moved;
    was = along;
    if (state.touch !== null && state.touch !== last) {
      if (state.touch === 'wall' || state.touch === 'gate') pass.walls++;
      else pass.others++;
    }
    last = state.touch;
    pass.lowestRoof = Math.min(pass.lowestRoof, roofUp(state));
    air = state.wheels.some((wheel) => wheel.touching) ? 0 : air + 1;
    pass.longestAir = Math.max(pass.longestAir, air);
    pass.respawns = state.respawn.respawns;
    if (pass.respawns > 0) break;
    if (gone >= runUpMetres + corner.length + 120) {
      pass.finished = true;
      break;
    }
  }
  field.free();
  return pass;
}

describe.each([7, 1])('on the island of seed %i, in each kind of corner (M9.3)', (seed) => {
  let world: WorldResult;
  let corners: CornerSection[];
  beforeAll(() => {
    world = generateWorld(seed, config);
    corners = world.track.candidates[world.track.winnerIndex]!.sections.filter((section): section is CornerSection => section.type === 'corner');
  }, 60_000);

  /** The tightest corner of a kind, if the lap has one. Every corner of both laps was tried once when this was written (M9.3): no wall touched. */
  const tightest = (kind: CornerKind): CornerSection[] => corners.filter((c) => c.kind === kind).sort((a, b) => a.minRadius - b.minRadius).slice(0, 1);
  const KINDS: readonly CornerKind[] = ['hairpin', 'corner', 'sweeper', 'chicane'];

  it.each(KINDS)('a kart hit before, in the middle and near the end of a %s stays on the island and carries on', (kind) => {
    const report: string[] = [];
    for (const corner of tightest(kind)) {
      for (const slide of [false, true]) {
        const plain = through(world, corner, slide, null, 0);
        for (const share of [-1, 0.5, 0.85]) {
          const pass = through(world, corner, slide, hitAt, share < 0 ? -20 : share * corner.length);
          const what = `seed ${seed} ${kind} ${corner.minRadius.toFixed(0)} m, ${slide ? 'sliding' : 'on grip'}, hit at ${share < 0 ? '20 m before' : share}`;
          report.push(`${what}: walls ${pass.walls} (${plain.walls} not hit), other ${pass.others}`);
          expect(pass.respawns, what).toBe(0);
          expect(pass.finished, what).toBe(true);
          expect(pass.lowestRoof, what).toBeGreaterThan(0.85);
        }
      }
    }
    expect(report.length, `seed ${seed} has a ${kind}`).toBeGreaterThan(0);
    console.log(report.join('\n'));
  }, 120_000);

  it.each(KINDS)('a kart given a gale before a %s stays on the island and carries on', (kind) => {
    const report: string[] = [];
    for (const corner of tightest(kind)) {
      for (const slide of [false, true]) {
        const plain = through(world, corner, slide, null, 0);
        for (const before of [150, 60]) {
          const pass = through(world, corner, slide, (from) => pushAt(from, 'gale'), -before);
          const what = `seed ${seed} ${kind} ${corner.minRadius.toFixed(0)} m, ${slide ? 'sliding' : 'on grip'}, gale ${before} m before`;
          report.push(`${what}: walls ${pass.walls} (${plain.walls} without), other ${pass.others}`);
          expect(pass.respawns, what).toBe(0);
          expect(pass.finished, what).toBe(true);
          expect(pass.lowestRoof, what).toBeGreaterThan(0.85);
        }
      }
    }
    expect(report.length, `seed ${seed} has a ${kind}`).toBeGreaterThan(0);
    console.log(report.join('\n'));
  }, 120_000);
});

describe('a gale over the crest before the kink of seed 1 (M9.3)', () => {
  // From 15% up to 14% down over about 70 m, then a bend: a kart that takes off there comes down past the road's edge.
  it.each([160, 140, 120, 100])('used %i m before the kink, it keeps the kart on the road', (before) => {
    const world = generateWorld(1, config);
    const kink = world.track.candidates[world.track.winnerIndex]!.sections.find((section): section is CornerSection => section.type === 'corner' && section.kind === 'kink')!;
    const pass = through(world, kink, false, (from) => pushAt(from, 'gale'), -before);
    expect(pass).toMatchObject({ finished: true, respawns: 0, walls: 0, others: 0 });
    expect(pass.longestAir, 'steps in the air').toBeLessThan(6);
  }, 60_000);

  // A gale that runs out just before the crest leaves the kart at 66 m/s with nothing pushing it, so no more hold: used
  // from 175 to 185 m before the kink it takes off (77 steps, 16 m off the middle). A push to its own top speed for 0.4 s
  // after the gale holds it while it slows; the items' rules have to send that, since the car remembers nothing.
  it.each([185, 180, 175])('used %i m before it, so that it ends at the crest, a push to top speed for 0.4 s after it holds the kart down', (before) => {
    const world = generateWorld(1, config);
    const kink = world.track.candidates[world.track.winnerIndex]!.sections.find((section): section is CornerSection => section.type === 'corner' && section.kind === 'kink')!;
    const after: KartAid = { push: { top: 1, accel: car.engine.accel, anyGround: false }, slow: null, hit: false };
    const withTail =
      (from: number): AidAt =>
      (step) => pushAt(from, 'gale')(step) ?? (step >= from && step < from + stepsOf(items.gale.time + 0.4) ? after : null);
    const pass = through(world, kink, false, withTail, -before);
    expect(pass).toMatchObject({ finished: true, respawns: 0, walls: 0, others: 0 });
    expect(pass.longestAir, 'steps in the air').toBeLessThan(6);
  }, 60_000);
});
