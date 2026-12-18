import { beforeAll, describe, expect, it } from 'vitest';
import { config } from '../config';
import { generateWorld, type WorldResult } from '../gen';
import { gridPoses } from './grid';
import { makeInput, NEUTRAL_INPUT } from './input';
import { loadRapier, type Rapier } from './physics/rapier';
import { createRacing } from './racers';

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
    const racing = createRacing(rapier, world, config, { racers: 3, skill: 'normal', yourSlot: 0 });
    for (let step = 0; step < 6 * config.sim.stepsPerSecond; step++) racing.step(NEUTRAL_INPUT);
    const states = racing.field.states();
    // Nothing pressed: the player's kart has not been driven. The racer from the row behind steers out round it from 6 m
    // back and brushes its corner at walking pace (a gentle bump), but it is not pushed along.
    const start = gridPoses(world, config, 4)[0]!.position;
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
