import { beforeAll, describe, expect, it } from 'vitest';
import { config } from '../config';
import { generateWorld, type WorldResult } from '../gen';
import { stickToward } from '../testing/lineDriver';
import { flatGround, poseOn } from '../testing/testGrounds';
import { createRacer } from './bot/racer';
import { createField, createFieldOn, type CarState, type Field, type RaceTakeover } from './field';
import { gridPoses } from './grid';
import { makeInput, NEUTRAL_INPUT, type InputRecord, type RawInput } from './input';
import type { BodyMotion } from './physics/carBody';
import { loadRapier, type Rapier } from './physics/rapier';
import { quatFromAxes, rotate } from './quat';
import { scriptedInput } from './script';
import type { Pose } from './start';

/** Karts from the network in the field (M8.4a): kinematic bodies, moved from outside, solid but never pushed. */
let rapier: Rapier;
let world: WorldResult;
beforeAll(async () => {
  rapier = await loadRapier();
  world = generateWorld(7, config);
}, 60_000);

const car = config.car;
const top = car.engine.topSpeed;
const perSecond = config.sim.stepsPerSecond;
const dt = 1 / perSecond;
const { bump } = config.racers;
const DEGREE = Math.PI / 180;
const f = Math.fround;

const grid = (count: number): Pose[] => gridPoses(world, config, count);
const motionOf = (state: BodyMotion): BodyMotion => ({ position: { ...state.position }, rotation: { ...state.rotation }, velocity: { ...state.velocity }, spin: { ...state.spin } });
/** A kart's race as its own computer would send it (`KartRace`). */
const raceOf = (state: CarState): RaceTakeover => {
  const race = state.race!;
  return { phase: race.phase, started: race.started, missed: race.missed, laps: race.laps.length, next: race.next, along: state.progress!.along, total: race.total };
};
const NO_RACE: RaceTakeover = { phase: 'countdown', started: false, missed: false, laps: 0, next: 0, along: 0, total: 0 };

const turning = (state: CarState): number => Math.hypot(state.spin.x, state.spin.y, state.spin.z);
const roofUp = (state: Pick<CarState, 'rotation'>): number => rotate(state.rotation, { x: 0, y: 1, z: 0 }).y;
/** The compass angle of the nose on the map; straight ahead (-z) is 0. */
const heading = (state: Pick<CarState, 'rotation'>): number => {
  const nose = rotate(state.rotation, { x: 0, y: 0, z: -1 });
  return Math.atan2(-nose.x, -nose.z);
};
const wrap = (angle: number): number => angle - 2 * Math.PI * Math.round(angle / (2 * Math.PI));

/**
 * Where it was told to be, as the physics engine holds it: its place exactly (as 32-bit numbers), its turn to the last
 * bit or two of a 32-bit number (the engine keeps the turn it is given at one length).
 */
function expectAt(state: BodyMotion, told: BodyMotion, what: string): void {
  const { position: p, rotation: r } = told;
  expect([state.position.x, state.position.y, state.position.z], `${what}: where it was told`).toEqual([f(p.x), f(p.y), f(p.z)]);
  for (const axis of ['x', 'y', 'z', 'w'] as const) expect(Math.abs(state.rotation[axis] - r[axis]), `${what}: turned as it was told`).toBeLessThan(1e-6);
}

/** Keeps to the line x = `x` straight ahead (-z), making for `speed` (the throttle's share of top speed). */
const lane =
  (x: number, speed: number) =>
  (me: CarState): RawInput => ({ throttle: speed / top, steer: stickToward(me, { x, z: me.position.z - 60 }, car) });

/** A remote kart going straight ahead (-z) at `speed` from where it stands, at the start of step `step`. */
const straightOn = (from: Pose, speed: number, step: number): BodyMotion => ({
  position: { x: from.position.x, y: from.position.y, z: from.position.z - speed * step * dt },
  rotation: from.rotation,
  velocity: { x: 0, y: 0, z: -speed },
  spin: { x: 0, y: 0, z: 0 },
});

describe('a field with no remote karts (M8.4a)', () => {
  it('is built, stepped, hashed and snapshotted exactly as before when every kart is marked driven', () => {
    const plain = createField(rapier, world, config, { starts: grid(3), race: true });
    const marked = createField(rapier, world, config, { starts: grid(3), race: true, remote: [false, false, false] });
    expect(marked.hash()).toBe(plain.hash());
    for (let step = 0; step < 400; step++) {
      const inputs = [0, 1, 2].map((k) => scriptedInput(step + 11 * k));
      plain.step(inputs);
      marked.step(inputs);
      if (step % 50 === 0) expect(marked.hash(), `step ${step}`).toBe(plain.hash());
    }
    expect(marked.states()).toEqual(plain.states());
    expect(marked.snapshot()).toEqual(plain.snapshot());
    plain.free();
    marked.free();
  }, 60_000);
});

describe('a local kart against a remote one, on plain ground (M8.4a)', () => {
  /**
   * Kart 0 driven by `drive`, kart 1 remote, told where it is by `told` at the start of each step. Every step the remote
   * kart is exactly where it was told; from the first touch on, for 3 s, the local kart stays upright, within `bar`
   * degrees of its heading before the touch, turning no faster than `racers.bump.spin`. Gives what was measured.
   */
  function bounce(starts: Pose[], drive: (me: CarState, remote: CarState) => RawInput, told: (step: number, local: CarState) => BodyMotion, limit: number, bar: number) {
    const ground = flatGround();
    const field = createFieldOn(rapier, ground.course, config, { starts, remote: [false, true] });
    let before = field.states();
    let touchedAt = -1;
    let closing = 0;
    let headingBefore = 0;
    let [worstTurn, worstHeading, lowestRoof] = [0, 0, 1];
    for (let step = 0; step < limit * perSecond; step++) {
      const there = told(step + 1, before[0]!);
      field.moveRemote(1, there, false, NO_RACE);
      field.step([makeInput(drive(before[0]!, before[1]!)), makeInput({ throttle: 1, steer: 1 })]);
      const states = field.states();
      expectAt(states[1]!, there, `step ${step}`);
      expect(states[1]!.velocity).toEqual(there.velocity);
      if (touchedAt < 0 && states[0]!.touch === 'kart') {
        touchedAt = step;
        headingBefore = heading(before[0]!);
        const [a, b] = before as [CarState, CarState];
        const gap = { x: b.position.x - a.position.x, z: b.position.z - a.position.z };
        closing = ((a.velocity.x - b.velocity.x) * gap.x + (a.velocity.z - b.velocity.z) * gap.z) / Math.hypot(gap.x, gap.z);
      }
      before = states;
      if (touchedAt < 0) continue;
      if (step > touchedAt + 3 * perSecond) break;
      worstTurn = Math.max(worstTurn, turning(states[0]!));
      worstHeading = Math.max(worstHeading, Math.abs(wrap(heading(states[0]!) - headingBefore)));
      lowestRoof = Math.min(lowestRoof, roofUp(states[0]!));
    }
    field.free();
    expect(touchedAt, 'the karts met').toBeGreaterThan(0);
    expect(lowestRoof, 'upright').toBeGreaterThan(Math.cos(10 * DEGREE));
    expect(worstHeading / DEGREE, 'degrees off the heading before the touch').toBeLessThan(bar);
    expect(worstTurn, 'turning, in radians per second').toBeLessThanOrEqual(bump.spin + 1e-6);
    return { closing, degrees: worstHeading / DEGREE, spin: worstTurn };
  }

  // Tane's decision of 2026-12-21: a kart from the network is never pushed; in line and side by side within 10 degrees, an off-centre clip within 17, judged by feel at the check-in.
  it.each([
    [0, 10],
    [0.7, 17],
    [1.2, 17],
  ])('a rear-end at 20 m/s difference, %f m off centre: the local kart bounces off within %i degrees, the remote one goes where it is told', (off, bar) => {
    const ground = flatGround();
    const behind = poseOn(ground, off, 50, { x: 0, z: -1 }, config);
    const ahead = poseOn(ground, 0, -60, { x: 0, z: -1 }, config);
    const seen = bounce([behind, ahead], lane(off, 40), (step) => straightOn(ahead, 20, step), 20, bar);
    console.log(`rear-end ${off} m off: closing ${seen.closing.toFixed(1)} m/s, ${seen.degrees.toFixed(2)} degrees, spin ${seen.spin.toFixed(3)} rad/s`);
    expect(seen.closing).toBeGreaterThan(off > 1 ? 17 : 18.5);
  });

  it('side by side at top speed, the local kart steering into the remote one: it bounces off gently', () => {
    const ground = flatGround();
    const left = poseOn(ground, -2.5, 50, { x: 0, z: -1 }, config);
    const right = poseOn(ground, 2.5, 50, { x: 0, z: -1 }, config);
    // The remote kart keeps level with the local one, 5 m to its right, at its speed; once the local kart is at speed it
    // makes for the remote kart's line.
    const besideOf = (local: CarState): BodyMotion => ({
      position: { x: right.position.x, y: right.position.y, z: local.position.z + local.velocity.z * dt },
      rotation: right.rotation,
      velocity: { x: 0, y: 0, z: local.velocity.z },
      spin: { x: 0, y: 0, z: 0 },
    });
    const drive = (me: CarState): RawInput => (me.speed > 0.99 * top ? lane(2.5, top)(me) : lane(-2.5, top)(me));
    const seen = bounce([left, right], drive, (_, local) => besideOf(local), 40, 10);
    console.log(`side by side: ${seen.degrees.toFixed(2)} degrees, spin ${seen.spin.toFixed(3)} rad/s`);
  });
});

describe('remote karts passing through, and two remote karts (M8.4a)', () => {
  it('a remote kart marked passing through is never met: a local kart drives through it as if it were not there', () => {
    const ground = flatGround();
    const run = (x: number): CarState[] => {
      const standing = poseOn(ground, x, -30, { x: 0, z: -1 }, config);
      const field = createFieldOn(rapier, ground.course, config, { starts: [ground.start, standing], remote: [false, true] });
      const seen: CarState[] = [];
      for (let step = 0; step < 4 * perSecond; step++) {
        field.moveRemote(1, straightOn(standing, 0, 0), true, NO_RACE);
        field.step([makeInput({ throttle: 1 }), NEUTRAL_INPUT]);
        const states = field.states();
        expect(states[0]!.touch, `step ${step}`).toBeNull();
        expect(states[1]!.touch, `step ${step}`).toBeNull();
        seen.push(states[0]!);
      }
      field.free();
      return seen;
    };
    const through = run(0);
    const away = run(200);
    // It went right through where the remote kart stands, and drove exactly as with the remote kart far away.
    expect(through.at(-1)!.position.z).toBeLessThan(-60);
    expect(through).toEqual(away);
  });

  it('two remote karts moved through each other never meet', () => {
    const ground = flatGround();
    const a = poseOn(ground, 0, 0, { x: 0, z: -1 }, config);
    const b = poseOn(ground, 0, -40, { x: 0, z: -1 }, config);
    const field = createFieldOn(rapier, ground.course, config, { starts: [a, b], remote: [true, true] });
    for (let step = 0; step < 3 * perSecond; step++) {
      // Towards each other at 15 m/s each: they cross after about 1.3 s.
      const [toldA, toldB] = [straightOn(a, 15, step + 1), straightOn(b, -15, step + 1)];
      field.moveRemote(0, toldA, false, NO_RACE);
      field.moveRemote(1, toldB, false, NO_RACE);
      field.step([NEUTRAL_INPUT, NEUTRAL_INPUT]);
      const states = field.states();
      expect(states.map((state) => state.touch)).toEqual([null, null]);
      expectAt(states[0]!, toldA, `step ${step}`);
      expectAt(states[1]!, toldB, `step ${step}`);
    }
    field.free();
  });
});

describe('a remote kart on seed 7 (M8.4a)', () => {
  it('is never put back or held, whatever it is told or pressed, and its race is exactly what it was given', () => {
    const starts = grid(2);
    const field = createField(rapier, world, config, { starts, race: true, remote: [false, true] });
    const tile = -world.ground.origin;
    // Upside down (its roof to the ground, facing -z), still, far out past the island's edge.
    const flipped = quatFromAxes({ x: -1, y: 0, z: 0 }, { x: 0, y: -1, z: 0 }, { x: 0, y: 0, z: 1 });
    const races: RaceTakeover[] = [
      { phase: 'racing', started: true, missed: false, laps: 1, next: 2, along: 500, total: 0 },
      { phase: 'racing', started: true, missed: true, laps: 2, next: 3, along: 812.5, total: 0 },
      { phase: 'finished', started: true, missed: false, laps: 3, next: 0, along: 4.25, total: 7123.375 },
    ];
    for (let step = 0; step < 15 * perSecond; step++) {
      // Through the countdown it is told it is racing already, and moving: it is not held.
      const moving = step < 2 * perSecond;
      const told: BodyMotion = moving
        ? { position: { ...starts[1]!.position, x: starts[1]!.position.x + step * 0.1 }, rotation: starts[1]!.rotation, velocity: { x: 6, y: 0, z: 0 }, spin: { x: 0, y: 0, z: 0 } }
        : { position: { x: 2 * tile, y: 5, z: 2 * tile }, rotation: flipped, velocity: { x: 0, y: 0, z: 0 }, spin: { x: 0, y: 0, z: 0 } };
      const race = races[Math.floor(step / (5 * perSecond))]!;
      field.moveRemote(1, told, false, race);
      // It presses R and the throttle: a remote kart's input is ignored.
      field.step([NEUTRAL_INPUT, makeInput({ throttle: 1, reset: step % 2 === 0 })]);
      const [local, remote] = field.states() as [CarState, CarState];
      if (step < 3 * perSecond - 1) expect(local.race!.phase, `step ${step}`).toBe('countdown');
      expectAt(remote, told, `step ${step}`);
      expect(remote.respawn, `step ${step}`).toEqual({ waitLeft: 0, flippedFor: 0, stuckFor: 0, why: 'none', placedAt: -1, respawns: 0 });
      expect(raceOf({ ...remote, progress: { ...remote.progress!, along: race.along } })).toEqual(race);
      expect(remote.input).toEqual(NEUTRAL_INPUT);
    }
    field.free();
  });

  it('moved along the lap, has the same place on the lap as a driven kart at the same places', () => {
    const start = grid(1)[0]!;
    const driven = createField(rapier, world, config, { starts: [start] });
    const remote = createField(rapier, world, config, { starts: [start], remote: [true] });
    const racer = createRacer(world, config, { lane: 0, skill: 'normal', pace: 1 });
    expect(remote.states()[0]!.progress).toEqual(driven.states()[0]!.progress);
    let checkpoints = 0;
    for (let step = 0; step < 45 * perSecond; step++) {
      driven.step([makeInput(racer(0, driven.states()))]);
      const there = driven.states()[0]!;
      remote.moveRemote(0, motionOf(there), false, NO_RACE);
      remote.step([NEUTRAL_INPUT]);
      const here = remote.states()[0]!;
      expect(here.position, `step ${step}`).toEqual(there.position);
      expect(here.progress, `step ${step}`).toEqual(there.progress);
      // Its speed along itself is read from the motion it was given.
      expect(here.speed).toBeCloseTo(there.speed, 4);
      checkpoints = here.progress!.passed;
    }
    // Well round the lap.
    expect(checkpoints).toBeGreaterThanOrEqual(18);
    driven.free();
    remote.free();
  }, 60_000);

  it('taken over, carries on from its motion, lap and next gate without a jump, and finishes the race', () => {
    // Kart 0 raced by a Normal racer alone; the same kart, remote in another field, moved along that race, then taken
    // over half a lap after its first lap, off a slide and with no boost running (neither is sent: the car taken over
    // remembers nothing), and raced on by the same racer.
    const start = grid(1)[0]!;
    const racerFor = () => createRacer(world, config, { lane: 0, skill: 'normal', pace: 1 });
    const own = createField(rapier, world, config, { starts: [start], race: true });
    const there = createField(rapier, world, config, { starts: [start], race: true, remote: [true] });
    const ownRacer = racerFor();
    const lapLength = world.track.candidates[world.track.winnerIndex]!.line.length;
    let at = own.states()[0]!;
    for (;;) {
      own.step([makeInput(ownRacer(0, own.states()))]);
      at = own.states()[0]!;
      there.moveRemote(0, motionOf(at), false, raceOf(at));
      there.step([NEUTRAL_INPUT]);
      const race = at.race!;
      if (race.laps.length === 1 && at.progress!.along > lapLength / 2 && at.drift.phase === 'none' && at.drift.boostTier === 0 && at.touch === null) break;
    }
    there.takeOver(0, { motion: motionOf(at), race: raceOf(at), clock: at.race!.clock });
    const taken = there.states()[0]!;
    expectAt(taken, at, 'taken over');
    expect(taken.velocity).toEqual(at.velocity);
    expect(taken.race!.phase).toBe('racing');
    expect([taken.race!.lap, taken.race!.laps.length, taken.race!.next, taken.race!.started, taken.race!.clock]).toEqual([at.race!.lap, 1, at.race!.next, true, at.race!.clock]);
    expect(taken.progress!.next, 'its next checkpoint').toBe(at.progress!.next);
    expect(taken.progress!.along).toBe(at.progress!.along);
    // On, each by its own racer.
    const thereRacer = racerFor();
    let worst = 0;
    let firstStep = Infinity;
    for (let step = 0; step < 4 * 60 * perSecond; step++) {
      const [a, b] = [own.states()[0]!, there.states()[0]!];
      if (a.race!.phase === 'finished' && b.race!.phase === 'finished') break;
      own.step([makeInput(ownRacer(0, own.states()))]);
      there.step([makeInput(thereRacer(0, there.states()))]);
      const [x, y] = [own.states()[0]!, there.states()[0]!];
      const apart = Math.hypot(x.position.x - y.position.x, x.position.y - y.position.y, x.position.z - y.position.z);
      if (step === 0) firstStep = apart;
      if (step < perSecond) worst = Math.max(worst, apart);
    }
    const [a, b] = [own.states()[0]!, there.states()[0]!];
    console.log(`taken over: ${firstStep.toFixed(4)} m from its own path after one step, ${worst.toFixed(3)} m at most in its first second; totals ${a.race!.total.toFixed(1)} and ${b.race!.total.toFixed(1)} steps`);
    expect(firstStep, 'no jump').toBeLessThan(0.01);
    expect(worst, 'its first second').toBeLessThan(0.5);
    expect(b.race!.phase).toBe('finished');
    expect(b.race!.laps).toHaveLength(config.sim.race.laps);
    expect(Math.abs(b.race!.total - a.race!.total), 'its time, in steps').toBeLessThan(perSecond);
    expect(b.respawn.respawns).toBe(0);
    own.free();
    there.free();
  }, 240_000);

  it('restores exactly from a snapshot with a remote kart in it, in a fresh field too', () => {
    const starts = grid(3);
    const make = (): Field => createField(rapier, world, config, { starts, race: true, remote: [false, true, false] });
    // The remote kart goes straight on from its slot at 12 m/s; the others drive by the scripted driver.
    const from = starts[1]!;
    const told = (step: number): BodyMotion => {
      const nose = rotate(from.rotation, { x: 0, y: 0, z: -1 });
      const s = 12 * step * dt;
      return { position: { x: from.position.x + nose.x * s, y: from.position.y + nose.y * s, z: from.position.z + nose.z * s }, rotation: from.rotation, velocity: { x: 12 * nose.x, y: 12 * nose.y, z: 12 * nose.z }, spin: { x: 0, y: 0, z: 0 } };
    };
    const raceAt = (step: number): RaceTakeover => ({ phase: step < 180 ? 'countdown' : 'racing', started: step > 200, missed: false, laps: 0, next: step > 200 ? 1 : 0, along: step * 0.2, total: 0 });
    const drive = (field: Field, from: number, to: number): void => {
      for (let step = from; step < to; step++) {
        field.moveRemote(1, told(step + 1), step % 100 < 20, raceAt(step));
        const inputs: InputRecord[] = [scriptedInput(step), makeInput({ throttle: 1 }), scriptedInput(step + 22)];
        field.step(inputs);
      }
    };
    const first = make();
    drive(first, 0, 300);
    const saved = first.snapshot();
    const atSave = first.hash();
    drive(first, 300, 600);
    const straight = first.hash();
    expect(straight).not.toBe(atSave);
    first.restore(saved);
    expect(first.hash()).toBe(atSave);
    drive(first, 300, 600);
    expect(first.hash()).toBe(straight);
    const fresh = make();
    fresh.restore(saved);
    expect(fresh.hash()).toBe(atSave);
    drive(fresh, 300, 600);
    expect(fresh.hash()).toBe(straight);
    // A remote kart's motion and race are in its fingerprint.
    const other = make();
    other.restore(saved);
    other.moveRemote(1, { ...told(301), velocity: { x: 0, y: 0, z: 0 } }, false, raceAt(300));
    first.restore(saved);
    first.moveRemote(1, told(301), false, raceAt(300));
    expect(other.hash()).not.toBe(first.hash());
    first.free();
    fresh.free();
    other.free();
  });
});
