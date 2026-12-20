import { beforeAll, describe, expect, it } from 'vitest';
import { config } from '../config';
import { generateWorld, type WorldResult } from '../gen';
import { gridPoses } from './grid';
import { makeInput, NEUTRAL_INPUT } from './input';
import { loadRapier, type Rapier } from './physics/rapier';
import { createRacing, raceToFinish, racerSpread } from './racers';
import { createBot } from './bot/bot';
import { createRacer } from './bot/racer';

/** A race against computer racers (M7.4a): the field, kart 0 the player's, a racer for each other kart. Seed 7. */
let rapier: Rapier;
let world: WorldResult;
beforeAll(async () => {
  rapier = await loadRapier();
  world = generateWorld(7, config);
}, 60_000);

describe('createRacing (M7.4a)', () => {
  it('stands the player at the slot asked for and the racers in the other slots in order, all counting down', () => {
    const racing = createRacing(rapier, world, config, { racers: 4, skill: 'normal', yourSlot: 2 });
    const grid = gridPoses(world, config, 5);
    const states = racing.field.states();
    expect(racing.field.count).toBe(5);
    // Kart 0 in slot 2; the racers in slots 0, 1, 3 and 4.
    [2, 0, 1, 3, 4].forEach((slot, k) => {
      // The bodies hold their places as 32-bit numbers.
      expect(states[k]!.position.x).toBeCloseTo(grid[slot]!.position.x, 4);
      expect(states[k]!.position.z).toBeCloseTo(grid[slot]!.position.z, 4);
      expect(states[k]!.race!.phase).toBe('countdown');
    });
    // The grid's front row first (slots 0 to 2: karts 1, 2 and the player), then the second; side by side in a row they
    // are level to a few centimetres.
    const places = racing.places();
    expect([places[1], places[2], places[0]].sort()).toEqual([1, 2, 3]);
    expect([places[3], places[4]].sort()).toEqual([4, 5]);
    racing.free();
  });

  it('holds the player to the last slot when asked for one past the grid, and races a field of one with no racers', () => {
    const racing = createRacing(rapier, world, config, { racers: 2, skill: 'normal', yourSlot: 7 });
    const grid = gridPoses(world, config, 3);
    expect(racing.field.states()[0]!.position.x).toBeCloseTo(grid[2]!.position.x, 4);
    racing.free();
    const alone = createRacing(rapier, world, config, { racers: 0, skill: 'normal', yourSlot: 0 });
    expect(alone.field.count).toBe(1);
    alone.step(NEUTRAL_INPUT);
    expect(alone.places()).toEqual([1]);
    alone.free();
  });

  it('drives the player kart with the inputs given, the racers on their own, all from "go"', () => {
    // The player's kart at the back of the grid: since M7.7b the racers no longer give way to it, and one from the row
    // behind would bump it along.
    const racing = createRacing(rapier, world, config, { racers: 3, skill: 'normal', yourSlot: 3 });
    for (let step = 0; step < 8 * config.sim.stepsPerSecond; step++) racing.step(NEUTRAL_INPUT);
    const states = racing.field.states();
    // Nothing pressed: the player's kart has not been driven.
    const start = gridPoses(world, config, 4)[3]!.position;
    const moved = Math.hypot(states[0]!.position.x - start.x, states[0]!.position.z - start.z);
    expect(moved, `moved ${moved.toFixed(2)} m`).toBeLessThan(1);
    expect(Math.abs(states[0]!.speed)).toBeLessThan(0.5);
    for (const k of [1, 2, 3]) expect(states[k]!.speed, `racer ${k}`).toBeGreaterThan(10);
    expect(racing.places()[0]).toBe(4);
    racing.free();
  });

  it('drives the player kart with a racer when asked for a stand-in, ignoring the inputs given', () => {
    const racing = createRacing(rapier, world, config, { racers: 1, skill: 'normal', yourSlot: 0, standIn: true });
    for (let step = 0; step < 6 * config.sim.stepsPerSecond; step++) racing.step(makeInput({ brake: 1 }));
    expect(racing.field.states()[0]!.speed).toBeGreaterThan(10);
    racing.free();
  });

  it('drives the player kart with a racer of the skill asked for, when the stand-in is given one (M7.6)', () => {
    // Easy racers and a Hard stand-in (`npm run perf`'s run-on behind the results): kart 0 driven exactly as a Hard racer
    // in its lane (slot 0, the middle) drives it, and not as an Easy one.
    const steps = 10 * config.sim.stepsPerSecond;
    const run = (standIn: boolean | 'hard'): string => {
      const racing = createRacing(rapier, world, config, { racers: 2, skill: 'easy', yourSlot: 0, standIn });
      for (let step = 0; step < steps; step++) racing.step(makeInput({ brake: 1 }));
      const hash = racing.hash();
      racing.free();
      return hash;
    };
    const byHand = createRacing(rapier, world, config, { racers: 2, skill: 'easy', yourSlot: 0 });
    const hard = createRacer(world, config, { lane: 0, skill: 'hard', pace: 1 });
    for (let step = 0; step < steps; step++) byHand.step(makeInput(hard(0, byHand.field.states())));
    const expected = byHand.hash();
    byHand.free();
    expect(run('hard')).toBe(expected);
    expect(run(true)).not.toBe(expected);
  });

  it('gives the same race twice, step for step', () => {
    const run = (): string[] => {
      const racing = createRacing(rapier, world, config, { racers: 7, skill: 'normal', yourSlot: 4 });
      const hashes: string[] = [];
      for (let step = 0; step < 900; step++) {
        racing.step(makeInput({ throttle: step % 200 < 150 ? 1 : 0, steer: step % 300 < 100 ? 0.2 : 0 }));
        if (step % 100 === 0) hashes.push(racing.hash());
      }
      racing.free();
      return hashes;
    };
    expect(run()).toEqual(run());
  });
});

describe('spread and catch-up in a race (M7.4b)', () => {
  it('gives the seven racers seven paces, within the spread either side of their skill', () => {
    const { spread } = config.racers;
    const paces = [1, 2, 3, 4, 5, 6, 7].map((racer) => racerSpread(racer, config));
    expect(new Set(paces).size).toBe(7);
    for (const pace of paces) {
      expect(pace).toBeGreaterThanOrEqual(1 - spread / 2);
      expect(pace).toBeLessThanOrEqual(1 + spread / 2);
    }
  });

  it("pushes the player's kart the same with catch-up on or off, until a racer touches it", () => {
    // The player drives the bot's lap from the front of the grid; the racers behind with and without catch-up.
    const off = { ...config, racers: { ...config.racers, catchUp: { ...config.racers.catchUp, share: 0 } } };
    const bot = createBot(world, config, { slide: true });
    const withIt = createRacing(rapier, world, config, { racers: 7, skill: 'normal', yourSlot: 0 });
    const without = createRacing(rapier, world, off, { racers: 7, skill: 'normal', yourSlot: 0 });
    let same = 0;
    let racersDiffer = false;
    for (let step = 0; step < 90 * config.sim.stepsPerSecond; step++) {
      const [a, b] = [withIt.field.states(), without.field.states()];
      if (a[0]!.touch === 'kart' || b[0]!.touch === 'kart') break;
      expect(a[0], `step ${step}`).toEqual(b[0]);
      racersDiffer ||= a.slice(1).some((state, k) => state.position.x !== b[k + 1]!.position.x);
      same = step;
      withIt.step(makeInput(bot(a[0]!)));
      without.step(makeInput(bot(b[0]!)));
    }
    // Long enough to mean something (12.8 s, round the first corners), with catch-up moving the racers all the while.
    expect(same, 'steps before a racer touched the player').toBeGreaterThan(10 * config.sim.stepsPerSecond);
    expect(racersDiffer).toBe(true);
    withIt.free();
    without.free();
  }, 120_000);

  it('sees every racer finish with the player parked on the grid, the player last', () => {
    const run = raceToFinish(rapier, world, config, { racers: 7, skill: 'normal', yourSlot: 3 });
    expect(run.totals[0]).toBeNull();
    for (const k of [1, 2, 3, 4, 5, 6, 7]) expect(run.totals[k], `racer ${k}`).not.toBeNull();
    expect(run.places[0]).toBe(8);
  }, 120_000);
});
