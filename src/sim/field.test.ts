import { beforeAll, describe, expect, it } from 'vitest';
import { config } from '../config';
import { generateWorld, type WorldResult } from '../gen';
import { flatGround, poseOn } from '../testing/testGrounds';
import { createField, createFieldOn, type Field } from './field';
import { makeInput, NEUTRAL_INPUT, type InputRecord } from './input';
import { loadRapier, type Rapier } from './physics/rapier';
import { scriptedInput } from './script';
import { createSim } from './sim';
import { gridPoses } from './grid';
import { startPose, type Pose } from './start';

/** The race of several karts (M7.1b), on seed 7, a hilly seed. */
let rapier: Rapier;
let world: WorldResult;
beforeAll(async () => {
  rapier = await loadRapier();
  world = generateWorld(7, config);
}, 60_000);

/** The grid (M7.3): slot 0 the front row's middle, then across and back. */
const gridPose = (slot: number): Pose => gridPoses(world, config, slot + 1)[slot]!;

const grid = (count: number): Pose[] => gridPoses(world, config, count);

/** Each kart's input at a step: the scripted driver, a little later for each kart, so they weave apart and meet. */
const inputsAt = (step: number, count: number): InputRecord[] => Array.from({ length: count }, (_, k) => scriptedInput(step + 11 * k));

function drive(field: Field, from: number, to: number): void {
  for (let step = from; step < to; step++) field.step(inputsAt(step, field.count));
}

describe('a field of one (M7.1b)', () => {
  it('is the time trial: the same fingerprint as createSim, step for step', () => {
    const field = createField(rapier, world, config, { starts: [startPose(world, config)] });
    const sim = createSim(rapier, world, config);
    expect(field.hash()).toBe(sim.hash());
    for (let step = 0; step < 300; step++) {
      field.step([scriptedInput(step)]);
      sim.step(scriptedInput(step));
      if (step % 30 === 0) expect(field.hash(), `step ${step}`).toBe(sim.hash());
    }
    expect(field.hash()).toBe(sim.hash());
    expect(field.states()[0]).toEqual(sim.state());
    field.free();
    sim.free();
  });

  it('is not changed by the item button, which only a race with items reads (M9.1)', () => {
    const pressed = createField(rapier, world, config, { starts: [startPose(world, config)], race: true });
    const not = createField(rapier, world, config, { starts: [startPose(world, config)], race: true });
    for (let step = 0; step < 300; step++) {
      pressed.step([{ ...scriptedInput(step), item: step % 7 < 3 ? 1 : 0 }]);
      not.step([scriptedInput(step)]);
      if (step % 50 === 1) expect(pressed.hash(), `step ${step}`).toBe(not.hash());
    }
    pressed.free();
    not.free();
  });

  it('is the time trial with a race too', () => {
    const field = createField(rapier, world, config, { starts: [startPose(world, config)], race: true });
    const sim = createSim(rapier, world, config, { race: true });
    for (let step = 0; step < 400; step++) {
      const input = makeInput({ throttle: step > 150 ? 1 : 0, steer: step > 300 ? 0.3 : 0 });
      field.step([input]);
      sim.step(input);
    }
    expect(field.states()[0]!.race!.phase).toBe('racing');
    expect(field.hash()).toBe(sim.hash());
    field.free();
    sim.free();
  });
});

describe('a field of several karts (M7.1b)', () => {
  it('stands each kart at its start, each with its own place on the lap and its own race', () => {
    const field = createField(rapier, world, config, { starts: grid(8), race: true });
    expect(field.count).toBe(8);
    const states = field.states();
    expect(states).toHaveLength(8);
    for (const [k, state] of states.entries()) {
      const start = gridPose(k);
      expect(state.step).toBe(0);
      expect(state.position.x).toBeCloseTo(start.position.x, 3);
      expect(state.position.z).toBeCloseTo(start.position.z, 3);
      expect(state.race!.phase).toBe('countdown');
      // Further back on the lap, row by row.
      expect(state.progress!.along).toBeCloseTo(states[0]!.progress!.along - config.racers.grid.rowGap * Math.floor(k / 3), 0);
    }
    field.free();
  });

  it('refuses a step without an input for every kart', () => {
    const field = createField(rapier, world, config, { starts: grid(3) });
    expect(() => field.step([NEUTRAL_INPUT, NEUTRAL_INPUT])).toThrow();
    field.free();
  });

  it('drives each kart by its own input', () => {
    const field = createField(rapier, world, config, { starts: grid(3) });
    for (let step = 0; step < 120; step++) field.step([makeInput({ throttle: 1 }), NEUTRAL_INPUT, makeInput({ throttle: 0.5 })]);
    const [full, none, half] = field.states() as [ReturnType<Field['states']>[number], ReturnType<Field['states']>[number], ReturnType<Field['states']>[number]];
    expect(full.speed).toBeGreaterThan(half.speed + 1);
    expect(half.speed).toBeGreaterThan(1);
    expect(Math.abs(none.speed)).toBeLessThan(0.05);
    expect(full.input.throttle).toBe(255);
    expect(none.input).toEqual(NEUTRAL_INPUT);
    field.free();
  });

  it('8 karts on the same inputs give the same fingerprint twice, and again after a snapshot and restore', () => {
    const first = createField(rapier, world, config, { starts: grid(8), race: true });
    const second = createField(rapier, world, config, { starts: grid(8), race: true });
    expect(second.hash()).toBe(first.hash());
    drive(first, 0, 300);
    drive(second, 0, 300);
    expect(second.hash()).toBe(first.hash());
    const saved = first.snapshot();
    const atSave = first.hash();
    drive(first, 300, 600);
    const straight = first.hash();
    expect(straight).not.toBe(atSave);
    drive(second, 300, 600);
    expect(second.hash()).toBe(straight);

    first.restore(saved);
    expect(first.hash()).toBe(atSave);
    drive(first, 300, 600);
    expect(first.hash()).toBe(straight);

    // In a fresh field of the same island and as many karts, too.
    const fresh = createField(rapier, world, config, { starts: grid(8), race: true });
    fresh.restore(saved);
    expect(fresh.hash()).toBe(atSave);
    expect(fresh.states()[5]!.step).toBe(300);
    drive(fresh, 300, 600);
    expect(fresh.hash()).toBe(straight);
    first.free();
    second.free();
    fresh.free();
  });

  it('gives a different fingerprint when any one kart is pressed differently, or with a kart more', () => {
    const base = createField(rapier, world, config, { starts: grid(4) });
    const other = createField(rapier, world, config, { starts: grid(4) });
    const more = createField(rapier, world, config, { starts: grid(5) });
    expect(more.hash()).not.toBe(base.hash());
    // A field's fingerprint begins with kart 0's numbers exactly as a time trial's does, then adds the rest.
    const alone = createSim(rapier, world, config);
    expect(base.hash()).not.toBe(alone.hash());
    const inputs = [NEUTRAL_INPUT, NEUTRAL_INPUT, NEUTRAL_INPUT, NEUTRAL_INPUT];
    base.step(inputs);
    other.step([NEUTRAL_INPUT, NEUTRAL_INPUT, NEUTRAL_INPUT, makeInput({ steer: 0.2 })]);
    expect(other.hash()).not.toBe(base.hash());
    base.free();
    other.free();
    more.free();
    alone.free();
  });

  it('puts back only the kart that pressed R, and counts it for that kart alone', () => {
    const field = createField(rapier, world, config, { starts: grid(3) });
    const go = makeInput({ throttle: 1 });
    // Before the front row reaches the start line, so no checkpoint has been passed.
    for (let step = 0; step < 20; step++) field.step([go, go, go]);
    const before = field.states();
    field.step([go, makeInput({ throttle: 1, reset: true }), go]);
    const after = field.states();
    expect(after[1]!.respawn.respawns).toBe(1);
    expect(after[1]!.respawn.placedAt).toBe(20);
    expect(after[0]!.respawn.respawns).toBe(0);
    expect(after[2]!.respawn.respawns).toBe(0);
    // Back to its own start (no checkpoint passed yet), still; the others drive on.
    expect(after[1]!.position.z).toBeCloseTo(gridPose(1).position.z, 0);
    expect(after[1]!.position.x).toBeCloseTo(gridPose(1).position.x, 0);
    expect(after[0]!.speed).toBeGreaterThan(before[0]!.speed);
    field.free();
  });

  it('runs on a plain test ground, each kart put back at the home it is given', () => {
    const ground = flatGround();
    const starts = [ground.start, poseOn(ground, 10, 0, { x: 0, z: -1 }, config)];
    const homes = [starts[0]!, poseOn(ground, 30, 0, { x: 0, z: -1 }, config)];
    const field = createFieldOn(rapier, ground.course, config, { starts, homes });
    for (let step = 0; step < 60; step++) field.step([makeInput({ throttle: 1 }), makeInput({ throttle: 1 })]);
    field.step([NEUTRAL_INPUT, makeInput({ reset: true })]);
    const [first, second] = field.states();
    expect(first!.progress).toBeNull();
    expect(second!.position.x).toBeCloseTo(30, 1);
    expect(second!.position.z).toBeCloseTo(0, 1);
    field.free();
  });
});
