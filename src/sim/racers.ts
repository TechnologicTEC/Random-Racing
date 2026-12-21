import type { GameConfig, PhysicsConfig } from '../config';
import type { WorldResult } from '../gen/types';
import { createRacer, type Racer, type Skill } from './bot/racer';
import { createField, type Field } from './field';
import { gridPoses } from './grid';
import { BOT } from './bot/bot';
import { makeInput, NEUTRAL_INPUT, type InputRecord } from './input';
import type { Rapier } from './physics/rapier';
import type { Pose } from './start';
import { placesOf } from './places';
import { raceSteps } from './race';

export type { Skill } from './bot/racer';

/** How a race against computer racers is set up (M7.4). */
export interface RacingSetup {
  /** How many racers race the player, 0 to 7. */
  racers: number;
  /** How well they drive. */
  skill: Skill;
  /** The player's place on the grid, from 0 (the front row's middle), held to the last slot; the racers fill the rest in order. */
  yourSlot: number;
  /**
   * The player's kart driven by a racer too, for tests: `true` at the race's skill, a skill at that one (M7.6: a Hard
   * stand-in among Easy racers finishes well ahead, for `npm run perf`'s run-on behind the results).
   */
  standIn?: boolean | Skill;
  /**
   * Which karts are players' (M8.4b: several in an online race), by kart; `[0]` when not given. The race has these and
   * `racers` more: every other kart is a racer, numbered for its spread in kart order. A stand-in drives every player's
   * kart moved here.
   */
  players?: readonly number[];
  /** Which karts are moved from the network (M8.4b, `FieldOptions.remote`), one flag a kart; none when not given. */
  remote?: readonly boolean[];
  /**
   * Each kart's grid slot as the server drew it (M8.4b), one a kart, from 0 (the front row's middle), each slot once.
   * When not given, kart 0 in `yourSlot` and the rest in order.
   */
  grid?: readonly number[];
}

/** How a kart taken over is set going (`Field.takeOver`). */
export type TakeOver = Parameters<Field['takeOver']>[1];

/** A race against computer racers: the field, kart 0 the player's, and a racer driving each other kart inside the step. */
export interface Racing {
  /** The karts, kart 0 the player's, then the racers in their grid order. */
  field: Field;
  /**
   * Moves the race on one step: the player's kart with `yours` (with a stand-in, its racer's instead), each racer with what
   * it asks for. A kart moved from the network is moved by `field.moveRemote` before the step, and asked nothing.
   */
  step(yours: InputRecord): void;
  /**
   * Takes over a kart moved from the network (M8.4b, `Field.takeOver`): from then on it is driven here, a racer's kart by
   * its racer (a new host's), a player's by `yours` (your own kart after a reload).
   */
  takeOver(k: number, from: TakeOver): void;
  /** Each kart's place, kart 0's first, 1 the leader (`placesOf`). */
  places(): number[];
  /** The field's fingerprint. */
  hash(): string;
  /** Hands the physics engine's memory back. */
  free(): void;
}

/** The player's kart alone, as in M7. */
const KART_0: readonly number[] = [0];
/** The most karts in a race: a grid of 8 (M7.3). */
const MOST_KARTS = 8;

/** Where each racer's pace sits in the spread, racer 1's first: spread out, so neighbours on the grid differ. */
const SPREAD_ORDER = [0.5, 1, 0, 0.75, 0.25, 0.875, 0.125];

/**
 * Racer `racer`'s own spread (M7.4b, from 1): its skill's pace is multiplied by this, from `1 - racers.spread / 2` to
 * `1 + racers.spread / 2`, each of the seven its own. A stand-in for the player has none.
 */
export function racerSpread(racer: number, cfg: Pick<PhysicsConfig, 'racers'>): number {
  return 1 + cfg.racers.spread * (SPREAD_ORDER[(racer - 1) % SPREAD_ORDER.length]! - 0.5);
}

/** The settings a race against racers reads: the physics, and the generator's drift corners the racers slide through. */
export type RacingConfig = PhysicsConfig & Pick<GameConfig, 'track'>;

/**
 * A race against computer racers on an island (M7.4): a 3-lap race of the player's kart and `racers` more on the grid
 * (`gridPoses`), the player in `yourSlot`. Each racer drives the racing lane (`racers.lanes`) nearest its grid slot. Racers are asked
 * what to press inside the step, from the karts' states as they are before it, so the race is decided by the player's
 * inputs, the island, the config and the setup alone, and is the same on every computer.
 */
export function createRacing(rapier: Rapier, world: WorldResult, cfg: RacingConfig, setup: RacingSetup): Racing {
  const players = setup.players ?? KART_0;
  const most = MOST_KARTS - players.length;
  if (!Number.isInteger(setup.racers) || setup.racers < 0 || setup.racers > most) throw new Error(`A race has 0 to ${most} racers, not ${setup.racers}`);
  const count = setup.racers + players.length;
  const isPlayer = new Array<boolean>(count).fill(false);
  for (const k of players) {
    if (!Number.isInteger(k) || k < 0 || k >= count || isPlayer[k]) throw new Error(`Players' karts are different karts of the ${count}, not ${players.join(', ')}`);
    isPlayer[k] = true;
  }
  if (setup.remote && setup.remote.length !== count) throw new Error(`A race of ${count} karts needs ${count} remote flags`);
  let slots: number[];
  let poses: Pose[];
  if (setup.grid) {
    // The slots the server drew (M8.4b), each kart's own.
    const grid = setup.grid;
    if (grid.length !== count || new Set(grid).size !== count || grid.some((slot) => !Number.isInteger(slot) || slot < 0 || slot >= MOST_KARTS)) {
      throw new Error(`A grid gives each of the ${count} karts its own slot, 0 to ${MOST_KARTS - 1}: not ${grid.join(', ')}`);
    }
    slots = [...grid];
    poses = gridPoses(world, cfg, Math.max(...grid) + 1);
  } else {
    poses = gridPoses(world, cfg, count);
    const yourSlot = Math.min(Math.max(0, Math.floor(setup.yourSlot)), count - 1);
    // The player's slot first, then every other slot in order for the racers.
    slots = [yourSlot, ...poses.map((_, slot) => slot).filter((slot) => slot !== yourSlot)];
  }
  const field = createField(rapier, world, cfg, { starts: slots.map((slot) => poses[slot]!), race: true, ...(setup.remote ? { remote: setup.remote } : {}) });
  // Each racer's own lane: the racing lane nearest its grid slot's place across the road, the one nearer the middle on a tie.
  const across = cfg.racers.grid.lanes;
  const laneOf = (slot: number): number => {
    const x = across[slot % across.length]!;
    return [...cfg.racers.lanes].sort((a, b) => Math.abs(a - x) - Math.abs(b - x) || Math.abs(a) - Math.abs(b))[0]!;
  };
  const standInSkill = typeof setup.standIn === 'string' ? setup.standIn : setup.skill;
  // A racer for each racer's kart, numbered in kart order for its spread (in M7 kart k is racer k), and with a stand-in
  // one for each player's kart, at pace 1.
  let racer = 0;
  const drivers: (Racer | null)[] = slots.map((slot, k) => {
    if (isPlayer[k]) return setup.standIn ? createRacer(world, cfg, { lane: laneOf(slot), skill: standInSkill, pace: 1 }) : null;
    racer++;
    return createRacer(world, cfg, { lane: laneOf(slot), skill: setup.skill, pace: racerSpread(racer, cfg) });
  });
  // Karts moved from the network are asked nothing, until taken over.
  const remote = slots.map((_, k) => setup.remote?.[k] === true);
  const lapLength = world.track.candidates[world.track.winnerIndex]!.line.length;
  return {
    field,
    step(yours) {
      const states = field.states();
      field.step(drivers.map((driver, k) => (remote[k] ? NEUTRAL_INPUT : driver ? makeInput(driver(k, states, players)) : yours)));
    },
    takeOver(k, from) {
      field.takeOver(k, from);
      remote[k] = false;
    },
    places: () => placesOf(field.states(), lapLength),
    hash: () => field.hash(),
    free: () => field.free(),
  };
}

/** How a race against racers ended (`raceToFinish`). */
export interface RacingResult {
  /** The field's fingerprint at the end. */
  hash: string;
  /** Steps taken, the countdown's included. */
  steps: number;
  /** Each kart's race time in steps, kart 0's first; null for one that did not finish. */
  totals: (number | null)[];
  /** Each kart's place at the end. */
  places: number[];
}

/**
 * Races to the end (M7.4b): until every kart has finished, or for half the bot's limit of a lap (`BOT.lapLimit`) a lap
 * after the countdown, the player's kart given nothing (parked; with a stand-in, driven by its racer). The same in every
 * runtime: the browser test of one race of 8 everywhere (`seedCircuit.racingFor`) and the parked player's test use it.
 */
export function raceToFinish(rapier: Rapier, world: WorldResult, cfg: RacingConfig, setup: RacingSetup): RacingResult {
  const racing = createRacing(rapier, world, cfg, setup);
  const limit = raceSteps(cfg.sim.race, cfg.sim.stepsPerSecond).countdown + cfg.sim.race.laps * (BOT.lapLimit / 2) * cfg.sim.stepsPerSecond;
  let steps = 0;
  const parked = setup.players ?? KART_0;
  const done = (): boolean => racing.field.states().every((state, k) => state.race!.phase === 'finished' || (parked.includes(k) && !setup.standIn));
  while (steps < limit && !done()) {
    racing.step(NEUTRAL_INPUT);
    steps++;
  }
  const result = {
    hash: racing.hash(),
    steps,
    totals: racing.field.states().map((state) => (state.race!.phase === 'finished' ? state.race!.total : null)),
    places: racing.places(),
  };
  racing.free();
  return result;
}
