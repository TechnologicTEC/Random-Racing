import { beforeAll, describe, expect, it } from 'vitest';
import { config } from '../config';
import { generateWorld, type WorldResult } from '../gen';
import { seaOpenings } from '../testing/checkSeeds';
import { stickToward } from '../testing/lineDriver';
import { seaDriver } from '../testing/seaDriver';
import { runUp } from '../testing/simDriving';
import { flatGround, poseOn, rampGround } from '../testing/testGrounds';
import { createFieldOn, type CarState, type Field } from './field';
import { makeInput, type RawInput } from './input';
import { loadRapier, type Rapier } from './physics/rapier';
import { rotate } from './quat';
import { createSimOn } from './sim';
import { checkpointPose, poseBehind } from './start';
import { checkpointAt, checkpointCount } from './track/progress';

/** Gentle bumps between karts, and passing through after being put back (M7.2). */
let rapier: Rapier;
let sea: WorldResult;
beforeAll(async () => {
  rapier = await loadRapier();
  // Seed 9 has a beach open onto the sea (`respawn.test.ts`).
  sea = generateWorld(9, config);
}, 60_000);

const car = config.car;
const top = car.engine.topSpeed;
const perSecond = config.sim.stepsPerSecond;
const { bump, passThrough } = config.racers;
const bumpLift = car.bump.lift;
const PASS = Math.round(passThrough * perSecond);
const DEGREE = Math.PI / 180;
const riding = car.body.halfHeight + car.suspension.rideHeight;

type Driver = (me: CarState, all: CarState[]) => RawInput;
const nothing: Driver = () => ({});

const turning = (state: CarState): number => Math.hypot(state.spin.x, state.spin.y, state.spin.z);
const roofUp = (state: CarState): number => rotate(state.rotation, { x: 0, y: 1, z: 0 }).y;
const apart = (a: CarState, b: CarState): number => Math.hypot(a.position.x - b.position.x, a.position.y - b.position.y, a.position.z - b.position.z);
/** The compass angle of the nose on the map; straight ahead (-z) is 0. */
const heading = (state: CarState): number => {
  const nose = rotate(state.rotation, { x: 0, y: 0, z: -1 });
  return Math.atan2(-nose.x, -nose.z);
};
const wrap = (angle: number): number => angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI));

/** Steps a field for some seconds, asking each kart's driver what to press from the karts as they are, and calling `each` after every step. */
function drive(field: Field, seconds: number, drivers: readonly Driver[], each?: (states: CarState[]) => void): void {
  let states = field.states();
  for (let i = 0; i < Math.round(seconds * perSecond); i++) {
    field.step(drivers.map((driver, k) => makeInput(driver(states[k]!, states))));
    states = field.states();
    each?.(states);
  }
}

/** Keeps to the line x = `x` straight ahead (-z), making for `speed` (the throttle's share of top speed). */
const lane =
  (x: number, speed: number): Driver =>
  (me) => ({ throttle: speed / top, steer: stickToward(me, { x, z: me.position.z - 60 }, car) });

/**
 * Drives until the karts first touch (within `limit` seconds), then for `seconds` more: every step both upright, each
 * within 10 degrees of the heading it had on the step before the touch, and turning no faster than `racers.bump.spin`.
 * Gives the speed they closed at, along the line between them, on the step before the touch.
 */
function expectGentle(field: Field, drivers: readonly Driver[], seconds: number, limit: number): number {
  let before = field.states();
  let touchedAt = -1;
  let closing = 0;
  let headings: number[] = [];
  let step = 0;
  let worstTurn = 0;
  let worstHeading = 0;
  let lowestRoof = 1;
  drive(field, limit, drivers, (states) => {
    step++;
    if (touchedAt < 0 && states.some((state) => state.touch === 'kart')) {
      touchedAt = step;
      headings = before.map(heading);
      const [a, b] = before as [CarState, CarState];
      const gap = { x: b.position.x - a.position.x, z: b.position.z - a.position.z };
      closing = ((a.velocity.x - b.velocity.x) * gap.x + (a.velocity.z - b.velocity.z) * gap.z) / Math.hypot(gap.x, gap.z);
    }
    before = states;
    if (touchedAt < 0 || step > touchedAt + seconds * perSecond) return;
    for (const [k, state] of states.entries()) {
      worstTurn = Math.max(worstTurn, turning(state));
      worstHeading = Math.max(worstHeading, Math.abs(wrap(heading(state) - headings[k]!)));
      lowestRoof = Math.min(lowestRoof, roofUp(state));
    }
  });
  expect(touchedAt, 'the karts met').toBeGreaterThan(0);
  expect(lowestRoof, 'upright').toBeGreaterThan(Math.cos(10 * DEGREE));
  expect(worstHeading / DEGREE, 'degrees off the heading before the touch').toBeLessThan(10);
  expect(worstTurn, 'turning, in radians per second').toBeLessThanOrEqual(bump.spin + 1e-6);
  return closing;
}

describe('kart against kart (M7.2)', () => {
  it.each([0, 0.7, 1.2])('a rear-end at 20 m/s difference, %f m off centre, leaves both upright, on their headings and turning gently', (off) => {
    const ground = flatGround();
    const field = createFieldOn(rapier, ground.course, config, {
      starts: [poseOn(ground, off, 50, { x: 0, z: -1 }, config), poseOn(ground, 0, -60, { x: 0, z: -1 }, config)],
    });
    // The one behind makes for 40 m/s, the one ahead for 20, and both keep their pedals and lines after the touch.
    const closing = expectGentle(field, [lane(off, 40), lane(0, 20)], 3, 20);
    expect(closing).toBeGreaterThan(off > 1 ? 17 : 18.5);
    field.free();
  });

  it.each([5, 6])('two karts side by side, %i m apart, converging at top speed leave both upright, on their headings and turning gently', (gap) => {
    const ground = flatGround();
    const field = createFieldOn(rapier, ground.course, config, {
      starts: [poseOn(ground, -gap / 2, 50, { x: 0, z: -1 }, config), poseOn(ground, gap / 2, 50, { x: 0, z: -1 }, config)],
    });
    drive(field, runUp(car, 0.995).seconds + 1, [lane(-gap / 2, top), lane(gap / 2, top)]);
    expect(field.states().every((state) => state.speed > 0.99 * top)).toBe(true);
    // Then both make for the same line, between them: they meet and lean on each other.
    expectGentle(field, [lane(0, top), lane(0, top)], 3, 10);
    field.free();
  });

  it('a kart in a tier 2 slide nudged by another keeps its slide and its charge', () => {
    const ground = flatGround();
    // One kart 6 m behind the other, both at 25 m/s, where a kart on grip can follow a slide's middle circle (57 m).
    const field = createFieldOn(rapier, ground.course, config, {
      starts: [poseOn(ground, 0, 44, { x: 0, z: -1 }, config), poseOn(ground, 0, 50, { x: 0, z: -1 }, config)],
    });
    const cruise = 25 / top;
    const chase =
      (throttle: (sliding: CarState) => number): Driver =>
      (me, all) => ({ throttle: throttle(all[0]!), steer: stickToward(me, all[0]!.position, car) });
    drive(field, 5, [() => ({ throttle: cruise }), chase(() => cruise)]);
    // The one ahead slides left on the middle circle; the one behind follows, and from tier 1 closes on it at full throttle.
    let first = true;
    const slide: Driver = () => {
      const steer = first ? -1 : 0;
      first = false;
      return { throttle: cruise, drift: true, steer };
    };
    let tierAtTouch = -1;
    let lastTier = 0;
    drive(field, 2.5, [slide, chase((sliding) => (sliding.drift.tier >= 1 ? 1 : cruise))], (states) => {
      const state = states[0]!;
      if (tierAtTouch < 0 && state.touch === 'kart') tierAtTouch = state.drift.tier;
      if (tierAtTouch < 0) return;
      expect(state.drift.phase, 'still sliding').toBe('slide');
      expect(state.drift.ends, 'no slide ended').toBe(0);
      expect(state.drift.tier, 'its charge kept').toBeGreaterThanOrEqual(lastTier);
      lastTier = state.drift.tier;
    });
    expect(tierAtTouch, 'nudged in a tier 2 slide').toBe(2);
    // The charge built on through the nudge to the third tier.
    expect(lastTier).toBe(3);
    field.free();
  });
});

/**
 * Kart `back` has just been put back onto kart `other`, which stands still. For `racers.passThrough` neither meets the
 * other, though they overlap and `back` reverses out through `other`; `other` is not moved and neither rides up on the
 * other. Then `back` drives into `other`, and they meet again: `other` is pushed on, both on the ground.
 */
function expectPassThenMeet(field: Field, back: number, other: number): void {
  const still = field.states()[other]!.position;
  expect(apart(field.states()[back]!, field.states()[other]!), 'put back on the other kart').toBeLessThan(1.5);
  const drivers = (backing: RawInput): Driver[] => field.states().map((_, k) => (k === back ? () => backing : nothing));
  const watch = (states: CarState[]): void => {
    expect(states[back]!.touch).not.toBe('kart');
    expect(states[other]!.touch).not.toBe('kart');
    expect(apart(states[other]!, { position: still } as CarState), 'the other kart not moved').toBeLessThan(0.02);
    expect(Math.abs(states[back]!.position.y - states[other]!.position.y), 'neither on top of the other').toBeLessThan(0.3);
  };
  // Half a second still inside the other kart, then backing out through it.
  drive(field, 0.5, drivers({}), watch);
  drive(field, (PASS - 1) / perSecond - 0.5, drivers({ brake: 1 }), watch);
  // Now behind it: forwards into it.
  drive(field, 0.3, drivers({ brake: 1 }));
  let met = false;
  drive(field, 3, drivers({ throttle: 0.3 }), (states) => {
    if (states[back]!.touch === 'kart' && states[other]!.touch === 'kart') met = true;
  });
  expect(met, 'they meet again').toBe(true);
  const [a, b] = [field.states()[back]!, field.states()[other]!];
  expect(apart(b, { position: still } as CarState), 'the other kart pushed on').toBeGreaterThan(0.3);
  expect(Math.abs(a.position.y - b.position.y), 'neither on top of the other').toBeLessThan(0.3);
}

describe('passing through after being put back (M7.2)', () => {
  it('a kart put back by R onto another passes through it for 1.5 s, then meets it again', () => {
    const ground = flatGround();
    const standing = ground.start;
    const field = createFieldOn(rapier, ground.course, config, {
      starts: [standing, poseOn(ground, 20, 0, { x: 0, z: -1 }, config)],
      homes: [standing, standing],
    });
    drive(field, 0.5, [nothing, nothing]);
    field.step([makeInput({}), makeInput({ reset: true })]);
    expect(field.states()[1]!.respawn.respawns).toBe(1);
    expectPassThenMeet(field, 1, 0);
    field.free();
  });

  it('still overlapping after 1.5 s, it passes through until it is clear, and is never left on top', () => {
    const ground = flatGround();
    const standing = ground.start;
    const field = createFieldOn(rapier, ground.course, config, {
      starts: [standing, poseOn(ground, 20, 0, { x: 0, z: -1 }, config)],
      homes: [standing, standing],
    });
    drive(field, 0.5, [nothing, nothing]);
    field.step([makeInput({}), makeInput({ reset: true })]);
    drive(field, 2 * passThrough, [nothing, nothing], (states) => {
      for (const state of states) {
        expect(state.touch).toBeNull();
        expect(state.position.y).toBeLessThan(riding + 0.05);
      }
    });
    // Out ahead of it, then it drives into the stopped kart.
    drive(field, 1.5, [nothing, () => ({ throttle: 0.4 })]);
    drive(field, 1.5, [nothing, () => ({ brake: 1 })]);
    let met = false;
    drive(field, 4, [() => ({ throttle: 0.3 }), () => ({})], (states) => {
      if (states[0]!.touch === 'kart') met = true;
    });
    expect(met).toBe(true);
    field.free();
  });

  it('carries on exactly from a snapshot taken while a kart passes through another, in a fresh field too', () => {
    const ground = flatGround();
    const standing = ground.start;
    const make = (): Field =>
      createFieldOn(rapier, ground.course, config, { starts: [standing, poseOn(ground, 20, 0, { x: 0, z: -1 }, config)], homes: [standing, standing] });
    const field = make();
    drive(field, 0.5, [nothing, nothing]);
    field.step([makeInput({}), makeInput({ reset: true })]);
    drive(field, 0.5, [nothing, nothing]);
    const saved = field.snapshot();
    const atSave = field.hash();
    const backOut: Driver[] = [nothing, () => ({ brake: 1 })];
    const onwards = (f: Field): string => {
      drive(f, passThrough, backOut);
      drive(f, 3, [nothing, () => ({ throttle: 0.3 })]);
      return f.hash();
    };
    const straight = onwards(field);
    const fresh = make();
    fresh.restore(saved);
    expect(fresh.hash()).toBe(atSave);
    expect(onwards(fresh)).toBe(straight);
    field.free();
    fresh.free();
  });

  it('seed 9: a kart put back from the sea onto a kart standing at its checkpoint passes through it for 1.5 s, then meets it again', () => {
    const { line } = sea.track.candidates[sea.track.winnerIndex]!;
    const opening = seaOpenings(sea).find((o) => o.reach < 40)!;
    const n = checkpointCount(line, config.sim.progress);
    const gap = line.length / n;
    // As in `respawn.test.ts`: the last checkpoint at least 60 m before the opening, the kart 30 m before that; the
    // other kart 25 m further back, to stop on the checkpoint the first will be put back at.
    const k = Math.floor((opening.sample * line.spacing - 60) / gap);
    const metres = checkpointAt(line, k, config.sim.progress);
    const at = Math.ceil(metres / line.spacing);
    // The kart for the sea starts 6 m to the sea's side of the centre line and keeps there, so it passes the kart standing
    // on the centre line at its checkpoint; 20 m before the opening it turns for the sea (as `seaDriver` does).
    const side = (sample: number): { x: number; z: number } => ({ x: -line.tz[sample]! * opening.side * 6, z: line.tx[sample]! * opening.side * 6 });
    const behind = poseBehind(sea, config, at, at * line.spacing - metres + 30);
    // Moved sideways in the kart's own frame, so it stays at its ride height on a banked road.
    const off = rotate(behind.rotation, { x: 6 * opening.side, y: 0, z: 0 });
    const start = { ...behind, position: { x: behind.position.x + off.x, y: behind.position.y + off.y, z: behind.position.z + off.z } };
    const toSea = (): Driver => {
      const turnFor = seaDriver(sea, opening, car);
      const openingAt = opening.sample * line.spacing;
      let turned = false;
      return (me) => {
        if ((openingAt - me.progress!.along + line.length) % line.length <= 20) turned = true;
        if (turned) return turnFor(me);
        const ahead = (me.progress!.near + 8) % line.count;
        const point = { x: line.x[ahead]! + side(ahead).x, z: line.z[ahead]! + side(ahead).z };
        return { throttle: Math.hypot(me.velocity.x, me.velocity.z) < 14 ? 1 : 0, steer: stickToward(me, point, car) };
      };
    };
    // Alone first, to find the checkpoint it is put back at: the last it passes before it leaves the road.
    const alone = createSimOn(rapier, { kind: 'island', world: sea }, config, start);
    const runAlone = toSea();
    let target = -1;
    for (let step = 0; step < 40 * perSecond && target < 0; step++) {
      const state = alone.state();
      if (state.respawn.waitLeft > 0) target = (state.progress!.next - 1 + n) % n;
      else alone.step(makeInput(runAlone(state, [])));
    }
    alone.free();
    expect(target, 'it went into the sea').toBeGreaterThanOrEqual(0);

    // Now with a kart standing at that checkpoint.
    const field = createFieldOn(rapier, { kind: 'island', world: sea }, config, { starts: [start, checkpointPose(sea, config, target)] });
    const run = toSea();
    let placed = false;
    for (let step = 0; step < 40 * perSecond && !placed; step++) {
      const first = field.states()[0]!;
      field.step([makeInput(first.respawn.waitLeft > 0 ? {} : run(first, [])), makeInput({})]);
      placed = field.states()[0]!.respawn.respawns === 1;
    }
    expect(placed, 'put back from the sea').toBe(true);
    expect(field.states()[0]!.respawn.placedAt).toBe(field.states()[0]!.step - 1);
    expectPassThenMeet(field, 0, 1);
    field.free();
  });
});

describe('a touch between karts on a climb (M9.6)', () => {
  /**
   * Two karts up the 15% ramp, the one behind closing by about 10 m/s and touching the other's back: how low the lower of
   * them came over the ramp, and how fast the faster of them rose, in the second after the touch.
   */
  const touchOnRamp = (climbs: boolean): { lowest: number; fastest: number; at: number } => {
    const ground = rampGround();
    const field = createFieldOn(rapier, ground.course, config, {
      starts: [poseOn(ground, 0.4, 0, { x: 0, z: -1 }, config), poseOn(ground, 0, -45, { x: 0, z: -1 }, config)],
      climbs,
    });
    const found = { lowest: Infinity, fastest: 0, at: -1 };
    let left = perSecond;
    drive(field, 20, [lane(0.4, 42), lane(0, 32)], (states) => {
      if (found.at < 0 && states.some((state) => state.touch === 'kart')) found.at = -states[0]!.position.z;
      if (found.at < 0 || left-- <= 0) return;
      for (const state of states) {
        found.lowest = Math.min(found.lowest, state.position.y - ground.height(state.position.x, state.position.z));
        found.fastest = Math.max(found.fastest, state.velocity.y);
      }
    });
    field.free();
    expect(found.at, 'they touched on the steady climb').toBeGreaterThan(ground.steadyFrom);
    return found;
  };

  it('sinks the karts onto the road where their rise is held as on the flat: today, and in every race without items', () => {
    expect(touchOnRamp(false).lowest).toBeLessThan(riding - 0.2);
  });

  it('keeps them riding on the road, thrown up by nothing, where the rise held follows the climb', () => {
    const { lowest, fastest } = touchOnRamp(true);
    expect(lowest).toBeGreaterThan(riding - 0.12);
    // 42 m/s up 15% is 6.3 m/s.
    expect(fastest).toBeLessThan(42 * 0.15 + bumpLift + 0.5);
  });
});
