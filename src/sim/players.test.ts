import { beforeAll, describe, expect, it } from 'vitest';
import { config } from '../config';
import { generateWorld, type WorldResult } from '../gen';
import { createRacer } from './bot/racer';
import { createField, type CarState, type RaceTakeover } from './field';
import { gridPoses } from './grid';
import { makeInput, NEUTRAL_INPUT } from './input';
import type { BodyMotion } from './physics/carBody';
import { loadRapier, type Rapier } from './physics/rapier';
import { rotate } from './quat';
import { createRacing, raceToFinish } from './racers';
import { poseBehind, type Pose } from './start';

/** Racers among several players (M8.4b), and M7's race of 8 left as it was. Seed 7. */
let rapier: Rapier;
let world: WorldResult;
beforeAll(async () => {
  rapier = await loadRapier();
  world = generateWorld(7, config);
}, 60_000);

const perSecond = config.sim.stepsPerSecond;
const winnerOf = (w: WorldResult) => w.track.candidates[w.track.winnerIndex]!;
const motionOf = (state: BodyMotion): BodyMotion => ({ position: { ...state.position }, rotation: { ...state.rotation }, velocity: { ...state.velocity }, spin: { ...state.spin } });
const raceOf = (state: CarState): RaceTakeover => {
  const race = state.race!;
  return { phase: race.phase, started: race.started, missed: race.missed, laps: race.laps.length, next: race.next, along: state.progress!.along, total: race.total };
};
/** What a kart in a field without a race is sent as. */
const NO_RACE: RaceTakeover = { phase: 'countdown', started: false, missed: false, laps: 0, next: 0, along: 0, total: 0 };

/** A kart at rest `metres` behind the start line (negative: past it), `across` metres right of the centre line. */
function poseAt(metres: number, across: number): Pose {
  const { line } = winnerOf(world);
  const along = (((line.length - metres) % line.length) + line.length) % line.length;
  const sample = Math.ceil(along / line.spacing);
  const pose = poseBehind(world, config, sample % line.count, sample * line.spacing - along);
  const side = rotate(pose.rotation, { x: across, y: 0, z: 0 });
  return { position: { x: pose.position.x + side.x, y: pose.position.y + side.y, z: pose.position.z + side.z }, rotation: pose.rotation };
}

/** Metres `b` is ahead of `a` round the lap, the nearer way. */
function aheadOf(a: CarState, b: CarState): number {
  const length = winnerOf(world).line.length;
  let d = (b.progress!.along - a.progress!.along) % length;
  if (d > length / 2) d -= length;
  else if (d <= -length / 2) d += length;
  return d;
}

describe("M7's race against the racers, unchanged (M8.4b)", () => {
  it('a race of 8 on seed 7, a racer standing in for the player, gives the fingerprint it gave before M8', () => {
    // As `e2e/determinism.spec.ts` races it in Node and in the browser (`seedCircuit.racingFor`). Pinned on M8.1's commit
    // (dc780d7), before any of M8.4; M7.4b's note of 85ea1419 was from before M7.7 changed the racers.
    const run = raceToFinish(rapier, world, config, { racers: 7, skill: 'normal', yourSlot: 3, standIn: true });
    expect(run.totals.every((total) => total !== null)).toBe(true);
    expect(run.hash).toBe('582bdc7e');
  }, 180_000);
});

describe('a racer among several players (M8.4b)', () => {
  it('never slows for any player still racing, whichever kart that is: it drives its own line round it', () => {
    // As M7.7b's test (`racer.test.ts`): three karts standing still abreast, one in each lane, 30 m ahead of a racer driving
    // flat out in the middle lane; its speed 6 m short of the middle kart. Karts 0, 1 and 2 are players, 1 and 2 from the
    // network; kart 3 is not; kart 4 is the racer. The kart left over stands far up the road.
    const levelAt = (middle: number): number => {
      const starts: Pose[] = [];
      const others = [0, 1, 2, 3].filter((k) => k !== middle);
      starts[middle] = poseAt(-10, 0);
      starts[others[0]!] = poseAt(-10, -4);
      starts[others[1]!] = poseAt(-10, 4);
      starts[others[2]!] = poseAt(-400, 0);
      starts[4] = poseAt(20, 0);
      const field = createField(rapier, world, config, { starts, remote: [false, true, true, false, false] });
      const racer = createRacer(world, config, { lane: 0, skill: 'normal', pace: 1 });
      const still = field.states().map(motionOf);
      let speed = -1;
      let states = field.states();
      for (let step = 0; step < 15 * perSecond; step++) {
        for (const k of [1, 2]) field.moveRemote(k, still[k]!, false, NO_RACE);
        field.step(states.map((_, k) => (k === 4 ? makeInput(racer(4, states, [0, 1, 2])) : NEUTRAL_INPUT)));
        states = field.states();
        if (aheadOf(states[4]!, states[middle]!) < 6) {
          speed = states[4]!.speed;
          break;
        }
      }
      field.free();
      return speed;
    };
    for (const player of [0, 1, 2]) {
      const past = levelAt(player);
      expect(past, `round player kart ${player} standing still: ${past.toFixed(1)} m/s`).toBeGreaterThan(20);
    }
    const other = levelAt(3);
    expect(other, 'came up to the standing kart').toBeGreaterThan(0);
    expect(other, `round a kart that is not a player: ${other.toFixed(1)} m/s`).toBeLessThan(10);
  });

  it('catches up by the nearest player still racing: 300 m behind it, a higher pace than level with it, whichever player that is', () => {
    // As M7.4b's catch-up test (`racer.test.ts`): one Normal racer from the start, the players made up from its own state,
    // moved along the lap and 30 m off to its side. The racer is kart 3; karts 0, 1 and 2 are players. The nearest is
    // `ahead` metres in front of it; the others two laps further on (their races say so), or finished.
    const { line } = winnerOf(world);
    const farOn = { phase: 'racing', countdownLeft: 0, pressedOn: 0, startBoost: false, clock: 0, lap: 3, started: true, next: 1, missed: false, lapStart: 0, sectorStart: 0, laps: [1, 1], splits: [], total: 0, finishedSteps: 0 } as const;
    const fastest = (nearest: number, ahead: number, finishedLevel?: number): number => {
      const field = createField(rapier, world, config, { starts: [poseAt(config.sim.start.back, 0)] });
      const racer = createRacer(world, config, { lane: 0, skill: 'normal', pace: 0.97 });
      let most = 0;
      let state = field.states()[0]!;
      for (let i = 0; i < 8 * perSecond; i++) {
        const at = (metres: number) => ({ ...state.progress!, along: (((state.progress!.along + metres) % line.length) + line.length) % line.length, off: 30 });
        const players: CarState[] = [0, 1, 2].map((k) => {
          if (k === nearest) return { ...state, progress: at(ahead) };
          // Level with it, but finished: not racing, so not followed.
          if (k === finishedLevel) return { ...state, progress: at(0), race: { ...farOn, phase: 'finished', laps: [] } };
          return { ...state, progress: at(0), race: { ...farOn, laps: [...farOn.laps] } };
        });
        field.step([makeInput(racer(3, [...players, state], [0, 1, 2]))]);
        state = field.states()[0]!;
        most = Math.max(most, state.speed);
      }
      field.free();
      return most;
    };
    for (const player of [0, 1, 2]) {
      const [behind, level] = [fastest(player, 300), fastest(player, 0)];
      expect(behind, `player ${player}: ${behind.toFixed(2)} m/s against ${level.toFixed(2)} level`).toBeGreaterThan(level + 0.5);
    }
    // A finished player level with it counts for nothing: the one racing 300 m ahead sets the pace.
    const [past, level] = [fastest(2, 300, 0), fastest(2, 0)];
    expect(past, `${past.toFixed(2)} m/s against ${level.toFixed(2)} level`).toBeGreaterThan(level + 0.5);
  });
});

describe('a race of players and racers (M8.4b)', () => {
  it('stands each kart on the grid slot given, players and racers', () => {
    const grid = [4, 0, 7, 1, 2, 3, 5, 6];
    const racing = createRacing(rapier, world, config, { racers: 5, skill: 'normal', yourSlot: 0, players: [0, 1, 2], remote: [false, true, true, false, false, false, false, false], grid });
    const poses = gridPoses(world, config, 8);
    expect(racing.field.count).toBe(8);
    racing.field.states().forEach((state, k) => {
      expect(state.position.x, `kart ${k}`).toBeCloseTo(poses[grid[k]!]!.position.x, 4);
      expect(state.position.z, `kart ${k}`).toBeCloseTo(poses[grid[k]!]!.position.z, 4);
    });
    racing.free();
    // Three players on a grid of five: the slots given, wherever they are.
    const few = createRacing(rapier, world, config, { racers: 2, skill: 'easy', yourSlot: 0, players: [0, 1, 2], grid: [6, 2, 0, 7, 3] });
    expect(few.field.count).toBe(5);
    few.field.states().forEach((state, k) => expect(state.position.z).toBeCloseTo(poses[[6, 2, 0, 7, 3][k]!]!.position.z, 4));
    few.free();
    expect(() => createRacing(rapier, world, config, { racers: 6, skill: 'normal', yourSlot: 0, players: [0, 1, 2] })).toThrow();
    expect(() => createRacing(rapier, world, config, { racers: 1, skill: 'normal', yourSlot: 0, players: [0, 1], grid: [0, 0, 1] })).toThrow();
  });

  it('on seed 7, three players (one driven here, two from the network along a recorded race) and five racers race on', () => {
    // The recorded race: M7's race of 8, a stand-in for kart 0; karts 1 and 2 in grid slots 1 and 2, kept step by step.
    const steps = (config.sim.race.countdown + 40) * perSecond;
    const recorded = createRacing(rapier, world, config, { racers: 7, skill: 'normal', yourSlot: 0, standIn: true });
    const sent: { motion: BodyMotion; race: RaceTakeover }[][] = [];
    for (let step = 0; step < steps; step++) {
      recorded.step(NEUTRAL_INPUT);
      const states = recorded.field.states();
      sent.push([1, 2].map((k) => ({ motion: motionOf(states[k]!), race: raceOf(states[k]!) })));
    }
    recorded.free();
    // Now karts 1 and 2 are players from the network on those slots, kart 0 is driven here (by a stand-in), and five racers.
    const remote = [false, true, true, false, false, false, false, false];
    const racing = createRacing(rapier, world, config, { racers: 5, skill: 'normal', yourSlot: 0, players: [0, 1, 2], remote, grid: [0, 1, 2, 3, 4, 5, 6, 7], standIn: true });
    let touchesOnRemote = 0;
    for (let step = 0; step < steps; step++) {
      sent[step]!.forEach(({ motion, race }, i) => racing.field.moveRemote(i + 1, motion, false, race));
      racing.step(makeInput({ brake: 1 }));
      const states = racing.field.states();
      for (const k of [1, 2]) {
        expect(states[k]!.position, `kart ${k} at step ${step}`).toEqual(sent[step]![k - 1]!.motion.position);
        expect(raceOf({ ...states[k]!, progress: { ...states[k]!.progress!, along: sent[step]![k - 1]!.race.along } })).toEqual(sent[step]![k - 1]!.race);
        if (states[k]!.touch === 'kart') touchesOnRemote++;
      }
    }
    const states = racing.field.states();
    // Every kart driven here is racing, well on round the lap; the places put every kart somewhere.
    for (const k of [0, 3, 4, 5, 6, 7]) {
      expect(states[k]!.race!.phase, `kart ${k}`).toBe('racing');
      expect(states[k]!.race!.started, `kart ${k}`).toBe(true);
      expect(states[k]!.speed, `kart ${k}`).toBeGreaterThan(5);
    }
    expect([...racing.places()].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    console.log(`three players and five racers: ${touchesOnRemote} steps with a remote kart touched; places ${racing.places().join(' ')}`);
    racing.free();
  }, 180_000);
});
