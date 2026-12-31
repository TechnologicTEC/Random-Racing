import { beforeAll, describe, expect, it } from 'vitest';
import { config } from '../config';
import { generateWorld, type WorldResult } from '../gen';
import { stickToward } from '../testing/lineDriver';
import { runUp } from '../testing/simDriving';
import { flatGround, poseOn } from '../testing/testGrounds';
import { createField, createFieldOn, type CarState, type Field, type RaceTakeover } from './field';
import { gridPoses } from './grid';
import { makeInput, NEUTRAL_INPUT, type InputRecord } from './input';
import type { KartAid } from './items/types';
import { loadRapier, type Rapier } from './physics/rapier';
import { rotate } from './quat';
import { scriptedInput } from './script';

/** What items do to the karts of a field, a step at a time (M9.3): `Field.step`'s aids. Seed 7. */
let rapier: Rapier;
let world: WorldResult;
beforeAll(async () => {
  rapier = await loadRapier();
  world = generateWorld(7, config);
}, 60_000);

const top = config.car.engine.topSpeed;
const perSecond = config.sim.stepsPerSecond;
const { gust, gale, hit } = config.items;
const GALE: KartAid = { push: { top: gale.top, accel: gale.accel, anyGround: true }, slow: null, hit: false };
const GUST: KartAid = { push: { top: gust.top, accel: gust.accel, anyGround: false }, slow: null, hit: false };
const SPUN: KartAid = { push: null, slow: { to: hit.to, rate: hit.rate }, hit: false };
const HIT: KartAid = { ...SPUN, hit: true };
const go = makeInput({ throttle: 1 });

const inputsAt = (step: number, count: number): InputRecord[] => Array.from({ length: count }, (_, k) => scriptedInput(step + 11 * k));
const racing = (count: number, race = true): Field => createField(rapier, world, config, { starts: gridPoses(world, config, count), race });

/** Two fields stepped side by side, one with aids and one without, that must stay the same. */
function expectNothing(make: () => Field, steps: number, press: (step: number) => InputRecord[], aids: (step: number) => (KartAid | null)[]): void {
  const [helped, plain] = [make(), make()];
  for (let step = 0; step < steps; step++) {
    helped.step(press(step), aids(step));
    plain.step(press(step));
    expect(helped.hash(), `step ${step}`).toBe(plain.hash());
  }
  expect(helped.states()).toEqual(plain.states());
  helped.free();
  plain.free();
}

describe("a field's aids (M9.3)", () => {
  it('is stepped exactly as before with none, or with null for every kart', () => {
    expectNothing(() => racing(4), 400, (step) => inputsAt(step, 4), () => [null, null, null, null]);
  });

  it('refuses a list that is not one a kart', () => {
    const field = racing(3);
    const inputs = [go, go, go];
    expect(() => field.step(inputs, [null, null])).toThrow();
    expect(() => field.step(inputs, [null, null, null, GALE])).toThrow();
    expect(field.states()[0]!.step).toBe(0);
    field.free();
  });

  it('acts on the kart it is given for, and no other', () => {
    const [helped, plain] = [racing(3, false), racing(3, false)];
    for (let step = 0; step < 60; step++) {
      helped.step([go, go, go], [null, GALE, null]);
      plain.step([go, go, go]);
    }
    const [a, b] = [helped.states(), plain.states()];
    expect(a[1]!.speed).toBeGreaterThan(b[1]!.speed + 5);
    expect(a[0]).toEqual(b[0]);
    expect(a[2]).toEqual(b[2]);
    helped.free();
    plain.free();
  });

  it('is remembered nowhere: a snapshot has nothing new in it, and carries on exactly from the middle of a gale and of a hit', () => {
    for (const aid of [GALE, SPUN]) {
      const [field, fresh] = [racing(2, false), racing(2, false)];
      for (let step = 0; step < 200; step++) field.step([go, go]);
      const keys = Object.keys(field.snapshot().karts[0]!).sort();
      const memory = Object.keys(field.snapshot().karts[0]!.car).sort();
      for (let step = 0; step < 20; step++) field.step([go, go], [aid, null]);
      const saved = field.snapshot();
      expect(Object.keys(saved.karts[0]!).sort()).toEqual(keys);
      expect(Object.keys(saved.karts[0]!.car).sort()).toEqual(memory);
      fresh.restore(saved);
      expect(fresh.hash()).toBe(field.hash());
      for (let step = 0; step < 40; step++) for (const f of [field, fresh]) f.step([go, go], [step < 20 ? aid : null, null]);
      expect(fresh.hash()).toBe(field.hash());
      field.free();
      fresh.free();
    }
  });

  it('does nothing to a kart from the network', () => {
    const starts = gridPoses(world, config, 2);
    const make = (): Field => createField(rapier, world, config, { starts, remote: [false, true] });
    expectNothing(make, 60, () => [go, go], () => [null, HIT]);
  });

  it('does nothing in the countdown, nor to a kart that has finished', () => {
    const steps = Math.round(config.sim.race.countdown * perSecond) - 1;
    expectNothing(() => racing(2), steps, () => [go, NEUTRAL_INPUT], (step) => [step % 2 ? GALE : HIT, GUST]);
    // Finished: a kart handed over with its race run.
    const done: RaceTakeover = { phase: 'finished', started: true, missed: false, laps: 3, next: 1, along: 10, total: 9000 };
    const make = (): Field => {
      const field = createField(rapier, world, config, { starts: gridPoses(world, config, 1), race: true, remote: [true] });
      const { position, rotation } = field.states()[0]!;
      const forward = rotate(rotation, { x: 0, y: 0, z: -1 });
      const motion = { position, rotation, velocity: { x: forward.x * 30, y: forward.y * 30, z: forward.z * 30 }, spin: { x: 0, y: 0, z: 0 } };
      field.takeOver(0, { motion, race: done, clock: 9100 });
      expect(field.states()[0]!.race!.phase).toBe('finished');
      return field;
    };
    expectNothing(make, 90, () => [go], (step) => [step < 45 ? GALE : HIT]);
  });

  it('does nothing on the step a kart is put back, and acts again from the next', () => {
    const [helped, plain] = [racing(1, false), racing(1, false)];
    for (const field of [helped, plain]) for (let step = 0; step < 120; step++) field.step([go]);
    const reset = [makeInput({ throttle: 1, reset: true })];
    helped.step(reset, [GALE]);
    plain.step(reset);
    expect(helped.states()[0]!.respawn.respawns).toBe(1);
    expect(helped.hash()).toBe(plain.hash());
    expect(helped.states()).toEqual(plain.states());
    for (let step = 0; step < 10; step++) for (const field of [helped, plain]) field.step([go], field === helped ? [GALE] : undefined);
    expect(helped.states()[0]!.speed).toBeGreaterThan(plain.states()[0]!.speed + 1);
    helped.free();
    plain.free();
  });

  it('does nothing to a kart waiting to be put back', () => {
    // On its roof on the flat: the wait begins once it has lain there long enough.
    const ground = flatGround();
    const upsideDown = { position: { ...ground.start.position, y: 1.2 }, rotation: { x: 0, y: 0, z: 1, w: 0 } };
    const waiting: boolean[] = [];
    const make = (): Field => createFieldOn(rapier, ground.course, config, { starts: [upsideDown], homes: [ground.start] });
    const scout = make();
    for (let step = 0; step < 600; step++) {
      waiting.push(scout.states()[0]!.respawn.waitLeft > 0);
      scout.step([go]);
    }
    scout.free();
    expect(waiting.filter(Boolean).length).toBeGreaterThan(10);
    expectNothing(make, waiting.lastIndexOf(true) + 1, () => [go], (step) => [waiting[step] ? (step % 2 ? GALE : HIT) : null]);
  });
});

/** The compass angle of a kart's nose. */
const heading = (state: CarState): number => {
  const nose = rotate(state.rotation, { x: 0, y: 0, z: -1 });
  return Math.atan2(-nose.x, -nose.z);
};

describe('a kart hit while it leans on another (M9.3)', () => {
  it('drops back along its line, neither turned nor tipped, and the other drives on', () => {
    const ground = flatGround();
    const field = createFieldOn(rapier, ground.course, config, {
      starts: [-2, 2].map((x) => poseOn(ground, x, 90, { x: 0, z: -1 }, config)),
    });
    const toward = (x: number) => (me: CarState): InputRecord => makeInput({ throttle: 1, steer: stickToward(me, { x, z: me.position.z - 60 }, config.car) });
    let states = field.states();
    const run = (steps: number, x: readonly [number, number], aid: (step: number) => KartAid | null, each?: (states: CarState[]) => void): void => {
      for (let step = 0; step < steps; step++) {
        field.step(states.map((state, k) => toward(x[k]!)(state)), [aid(step), null]);
        states = field.states();
        each?.(states);
      }
    };
    run(Math.round((runUp(config.car, 0.99).seconds + 0.5) * perSecond), [-2, 2], () => null);
    // Both make for the same line and lean on each other: the hit comes on a step they touch, once they have settled.
    run(60, [0, 0], () => null);
    for (let step = 0; step < 300 && states[0]!.touch !== 'kart'; step++) run(1, [0, 0], () => null);
    expect(states.map((state) => state.touch)).toEqual(['kart', 'kart']);
    const before = states;
    let [turned, tipped, shared] = [0, 1, 0];
    run(Math.round(hit.time * perSecond), [0, 0], (step) => (step === 0 ? HIT : SPUN), (now) => {
      for (const [k, state] of now.entries()) {
        turned = Math.max(turned, Math.abs(heading(state) - heading(before[k]!)));
        tipped = Math.min(tipped, rotate(state.rotation, { x: 0, y: 1, z: 0 }).y);
      }
      if (now[0]!.touch === 'kart') shared++;
    });
    const [spun, other] = states as [CarState, CarState];
    console.log(
      `hit while leaning: touching ${shared} more steps, ${((turned * 180) / Math.PI).toFixed(1)} degrees turned at most, ` +
        `${spun.speed.toFixed(1)} and ${other.speed.toFixed(1)} m/s after it (${before[0]!.speed.toFixed(1)} and ${before[1]!.speed.toFixed(1)} before), ` +
        `moved across ${(spun.position.x - before[0]!.position.x).toFixed(2)} and ${(other.position.x - before[1]!.position.x).toFixed(2)} m`,
    );
    expect(spun.speed).toBeCloseTo(hit.to * top, 0);
    expect(other.speed).toBeGreaterThan(0.95 * top);
    expect(turned).toBeLessThan((10 * Math.PI) / 180);
    expect(tipped).toBeGreaterThan(0.98);
    field.free();
  });
});
