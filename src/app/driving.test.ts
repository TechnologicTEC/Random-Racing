import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { chaseStart } from '../camera/chase';
import { config } from '../config';
import { makeInput, NEUTRAL_INPUT } from '../sim/input';
import { loadRapier, type Rapier } from '../sim/physics/rapier';
import { createSimOn, type Sim } from '../sim/sim';
import { createFieldOn } from '../sim/field';
import { flatGround } from '../testing/testGrounds';
import { createDriving, type FieldSim } from './driving';

const STEP = 1 / config.sim.stepsPerSecond;
const flat = (): number => 0;
const THROTTLE = makeInput({ throttle: 1 });

let rapier: Rapier;
const made: Sim[] = [];
beforeAll(async () => {
  rapier = await loadRapier();
});
afterEach(() => {
  for (const sim of made.splice(0)) sim.free();
});

function newSim(): Sim {
  const ground = flatGround();
  const sim = createSimOn(rapier, ground.course, config, ground.start);
  made.push(sim);
  return sim;
}

describe('the driving session', () => {
  it('says the moment drawn in steps: between the last two steps by the blend, or the step itself (M5.3)', () => {
    const driving = createDriving(config);
    expect(driving.moment()).toBeNull();
    driving.setSim(newSim());
    expect(driving.moment()).toBe(0);
    // Two and a half steps' time: two steps taken, and the car drawn half way between the states after steps 1 and 2.
    driving.frame(2.5 * STEP, THROTTLE, true, flat);
    expect(driving.moment()).toBeCloseTo(1.5, 6);
    driving.run(10, THROTTLE);
    expect(driving.moment()).toBe(12);
    driving.frame(STEP, THROTTLE, false, flat);
    expect(driving.moment()).toBe(12);
  });

  it('keeps the latest states, one a step, for the effects left behind the car (M6.5a)', () => {
    const driving = createDriving(config, 30);
    expect(driving.recent()).toEqual([]);
    driving.setSim(newSim());
    expect(driving.recent().map((state) => state.step)).toEqual([0]);
    // Two and a half steps' time on one frame: both steps kept, in order.
    driving.frame(2.5 * STEP, THROTTLE, true, flat);
    expect(driving.recent().map((state) => state.step)).toEqual([0, 1, 2]);
    driving.run(100, THROTTLE);
    expect(driving.recent().map((state) => state.step)).toEqual(Array.from({ length: 30 }, (_, k) => 73 + k));
    expect(driving.recent().at(-1)).toBe(driving.latest());
    // Not stepping: nothing more kept.
    driving.frame(STEP, THROTTLE, false, flat);
    expect(driving.recent()).toHaveLength(30);
    driving.setSim(newSim());
    expect(driving.recent().map((state) => state.step)).toEqual([0]);
    driving.setSim(null);
    expect(driving.recent()).toEqual([]);
  });

  it('keeps only the latest state by default', () => {
    const driving = createDriving(config);
    driving.setSim(newSim());
    driving.run(10, THROTTLE);
    expect(driving.recent().map((state) => state.step)).toEqual([10]);
  });

  it('starts the kept states afresh where the car is put back, and carries them on into a simulation that replaces the last', () => {
    const driving = createDriving(config, 30);
    const sim = newSim();
    driving.setSim(sim);
    for (let k = 0; k < 120; k++) driving.frame(STEP, THROTTLE, true, flat);
    expect(driving.recent()).toHaveLength(30);
    const next = newSim();
    next.restore(sim.snapshot());
    driving.replaceSim(next);
    expect(driving.recent()).toHaveLength(30);
    expect(driving.recent().at(-1)).toBe(driving.latest());
    driving.frame(STEP * 1.5, makeInput({ reset: true }), true, flat);
    expect(next.state().respawn.respawns).toBe(1);
    expect(driving.recent()).toHaveLength(1);
    expect(driving.recent()[0]!.respawn.respawns).toBe(1);
  });

  it('shows nothing until it has a simulation', () => {
    const driving = createDriving(config);
    expect(driving.frame(STEP, THROTTLE, true, flat)).toBe(false);
    expect(driving.shown()).toBeNull();
    expect(driving.view()).toBeNull();
  });

  it('takes one step a frame at 60 frames a second, with the input given, and the car moves', () => {
    const driving = createDriving(config);
    const sim = newSim();
    driving.setSim(sim);
    const start = sim.state().position;
    for (let k = 0; k < 60; k++) expect(driving.frame(STEP, THROTTLE, true, flat)).toBe(true);
    expect(sim.state().step).toBe(60);
    expect(sim.state().input).toEqual(THROTTLE);
    expect(start.z - sim.state().position.z).toBeGreaterThan(3);
  });

  it('draws the step after a respawn as it is, with no blend, and puts the camera straight behind the car', () => {
    const driving = createDriving(config);
    const sim = newSim();
    driving.setSim(sim);
    for (let k = 0; k < 120; k++) driving.frame(STEP, THROTTLE, true, flat);
    // R on a frame of a step and a half: the car is put back on the step it takes, and half a step is carried.
    driving.frame(STEP * 1.5, makeInput({ reset: true }), true, flat);
    const state = sim.state();
    expect(state.respawn.respawns).toBe(1);
    expect(driving.shown()!.position).toEqual(state.position);
    expect(driving.view()).toEqual(chaseStart(state, flat, config.camera.chase));
  });

  it('puts the camera where the chase config given says, read each frame (the settings’ distance, M6.6b), with the same steps', () => {
    let chase = config.camera.chase;
    const driving = createDriving(config, 1, () => chase);
    const sim = newSim();
    driving.setSim(sim);
    driving.frame(STEP, THROTTLE, true, flat);
    expect(driving.view()).toEqual(chaseStart(driving.shown()!, flat, config.camera.chase));
    chase = { ...config.camera.chase, back: 9, height: 3 };
    driving.snap();
    driving.frame(STEP, THROTTLE, true, flat);
    expect(driving.view()).toEqual(chaseStart(driving.shown()!, flat, chase));
    expect(sim.state().step).toBe(2);
  });

  it('shows the car between the last two steps', () => {
    const driving = createDriving(config);
    const sim = newSim();
    driving.setSim(sim);
    for (let k = 0; k < 60; k++) driving.frame(STEP, THROTTLE, true, flat);
    // A frame of a step and a half: one step taken, half a step carried, so the car is drawn half way from the last state to this one.
    const before = sim.state().position.z;
    driving.frame(STEP * 1.5, THROTTLE, true, flat);
    const after = sim.state().position.z;
    expect(driving.shown()!.position.z).toBeCloseTo((before + after) / 2, 4);
  });

  it('takes no step while not stepping, and carries nothing over to when it steps again', () => {
    const driving = createDriving(config);
    const sim = newSim();
    driving.setSim(sim);
    driving.frame(STEP * 0.9, THROTTLE, true, flat);
    for (let k = 0; k < 10; k++) driving.frame(STEP, THROTTLE, false, flat);
    expect(sim.state().step).toBe(0);
    // Had the 0.9 of a step been carried over, this frame would take a step.
    driving.frame(STEP * 0.5, THROTTLE, true, flat);
    expect(sim.state().step).toBe(0);
  });

  it('runs a number of steps at once, then holds for one frame and shows exactly where they ended', () => {
    const driving = createDriving(config);
    const sim = newSim();
    driving.setSim(sim);
    const state = driving.run(30, THROTTLE);
    expect(state.step).toBe(30);
    expect(driving.shown()).toEqual(state);
    // The page's own next frame takes no step of its own and shows the run's end, with the camera straight behind.
    driving.frame(STEP * 3, NEUTRAL_INPUT, true, flat);
    expect(sim.state().step).toBe(30);
    expect(driving.shown()).toEqual(state);
    expect(driving.view()).toEqual(chaseStart(state, flat, config.camera.chase));
    // After that it steps again.
    driving.frame(STEP, NEUTRAL_INPUT, true, flat);
    expect(sim.state().step).toBe(31);
  });

  it('puts the camera straight behind the car for a new simulation, then eases it', () => {
    const driving = createDriving(config);
    const sim = newSim();
    driving.setSim(sim);
    driving.frame(STEP, NEUTRAL_INPUT, true, flat);
    expect(driving.view()).toEqual(chaseStart(driving.shown()!, flat, config.camera.chase));
    // Steering to the right, the car turns and the camera lags behind it.
    for (let k = 0; k < 60; k++) driving.frame(STEP, makeInput({ throttle: 1, steer: 1 }), true, flat);
    const view = driving.view()!;
    expect(view.heading).not.toBeCloseTo(view.target, 3);
  });

  it('forgets the simulation it is given null for', () => {
    const driving = createDriving(config);
    driving.setSim(newSim());
    driving.frame(STEP, THROTTLE, true, flat);
    driving.setSim(null);
    expect(driving.shown()).toBeNull();
    expect(driving.sim()).toBeNull();
    expect(driving.frame(STEP, THROTTLE, true, flat)).toBe(false);
  });

  it('drives a simulation that replaces the last one at the same moment, keeping the camera where it was', () => {
    const driving = createDriving(config);
    const sim = newSim();
    driving.setSim(sim);
    for (let k = 0; k < 60; k++) driving.frame(STEP, THROTTLE, true, flat);
    const view = driving.view()!;
    const next = newSim();
    next.restore(sim.snapshot());
    driving.replaceSim(next);
    expect(driving.sim()).toBe(next);
    expect(driving.view()).toBe(view);
    driving.frame(STEP, THROTTLE, true, flat);
    expect(next.state().step).toBe(61);
    // Eased on from where it was, not put straight behind the car again: the heading carries on.
    expect(driving.view()!.heading).toBeCloseTo(view.heading, 6);
    expect(driving.view()).not.toBe(view);
  });
});

describe('a race against the racers on the page (M7.5b)', () => {
  /** Two karts on the flat ground, 5 m apart, both driven with the same input: the page's racing as a `FieldSim`. */
  function twoKarts(): FieldSim {
    const ground = flatGround();
    const beside = { ...ground.start, position: { ...ground.start.position, x: ground.start.position.x + 5 } };
    const field = createFieldOn(rapier, ground.course, config, { starts: [ground.start, beside] });
    const sim: FieldSim = {
      step: (input) => field.step([input, input]),
      state: () => field.states()[0]!,
      states: () => field.states(),
      places: () => [1, 2],
      hash: () => field.hash(),
      snapshot: () => {
        throw new Error('none');
      },
      restore: () => undefined,
      free: () => field.free(),
    };
    made.push(sim);
    return sim;
  }

  it('has no other karts with a simulation of one', () => {
    const driving = createDriving(config, 30);
    driving.setSim(newSim());
    driving.frame(2.5 * STEP, THROTTLE, true, flat);
    expect(driving.others()).toEqual([]);
    expect(driving.othersRecent()).toEqual([]);
    expect(driving.latestAll()).toEqual([driving.latest()]);
  });

  it('keeps the other karts, blended between steps as the car is, with their own latest steps', () => {
    const driving = createDriving(config, 30);
    driving.setSim(twoKarts());
    expect(driving.others()).toHaveLength(1);
    expect(driving.latestAll().map((state) => state.step)).toEqual([0, 0]);
    driving.run(60, THROTTLE);
    // The frame straight after `run` takes no step of its own.
    driving.frame(STEP, THROTTLE, true, flat);
    // Two and a half steps' time: the other kart drawn half way between its states after its last two steps.
    driving.frame(2.5 * STEP, THROTTLE, true, flat);
    const trail = driving.othersRecent()[0]!;
    expect(trail.map((state) => state.step).slice(-3)).toEqual([60, 61, 62]);
    expect(trail).toHaveLength(30);
    const [a, b] = [trail.at(-2)!, trail.at(-1)!];
    const drawn = driving.others()[0]!;
    expect(drawn.position.x).toBeCloseTo((a.position.x + b.position.x) / 2, 6);
    expect(drawn.position.z).toBeCloseTo((a.position.z + b.position.z) / 2, 6);
    expect(Math.hypot(b.position.x - a.position.x, b.position.z - a.position.z)).toBeGreaterThan(0.1);
    expect(driving.latestAll().map((state) => state.step)).toEqual([62, 62]);
    expect(driving.latestAll()[1]).toBe(b);
    driving.setSim(null);
    expect(driving.others()).toEqual([]);
    expect(driving.latestAll()).toEqual([]);
  });

  it('runs the clock faster when asked, its cap on steps a frame raised with it (the race running on behind the results)', () => {
    const driving = createDriving(config);
    driving.setSim(twoKarts());
    driving.frame(STEP, NEUTRAL_INPUT, true, flat, undefined, 4);
    expect(driving.latest()!.step).toBe(4);
    // A frame a whole second late: held to the cap times the speed.
    driving.frame(1, NEUTRAL_INPUT, true, flat, undefined, 4);
    expect(driving.latest()!.step).toBe(4 + 4 * config.sim.maxStepsPerFrame);
    // At the usual speed, the usual cap.
    driving.frame(1, NEUTRAL_INPUT, true, flat);
    expect(driving.latest()!.step).toBe(4 + 5 * config.sim.maxStepsPerFrame);
  });

  it('stops stepping a sped-up frame before its steps would take more than the budget, the rest dropped (M7.6)', () => {
    // A clock that moves on only when a step is taken: `cost` ms a step.
    let clock = 0;
    let cost = 1;
    const karts = twoKarts();
    const timed: FieldSim = { ...karts, step: (input) => ((clock += cost), karts.step(input)) };
    const driving = createDriving(config, 1, () => config.camera.chase, () => clock);
    driving.setSim(timed);
    // One step's time at 6 times: six steps wanted, 1 ms each; a budget of 3.5 ms takes three (a fourth would make 4).
    driving.frame(STEP, NEUTRAL_INPUT, true, flat, undefined, 6, 0.0035);
    expect(driving.latest()!.step).toBe(3);
    // A frame a second late takes no more: the time not stepped is dropped, not carried to the next frame.
    driving.frame(1, NEUTRAL_INPUT, true, flat, undefined, 6, 0.0035);
    expect(driving.latest()!.step).toBe(6);
    driving.frame((1.5 * STEP) / 6, NEUTRAL_INPUT, true, flat, undefined, 6, 0.0035);
    expect(driving.latest()!.step).toBe(7);
    // Steps that cost nothing: the speed's steps, as without a budget.
    cost = 0;
    driving.frame(STEP, NEUTRAL_INPUT, true, flat, undefined, 6, 0.0035);
    expect(driving.latest()!.step).toBe(13);
    // A step dearer than the whole budget: still one a frame, so the race always goes on.
    cost = 5;
    driving.frame(STEP, NEUTRAL_INPUT, true, flat, undefined, 6, 0.0035);
    expect(driving.latest()!.step).toBe(14);
  });
});
