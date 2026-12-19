import type { GameConfig, PhysicsConfig } from '../config';
import type { WorldResult } from '../gen/types';
import { createRacer, type Racer, type Skill } from './bot/racer';
import { createField, type Field } from './field';
import { gridPoses } from './grid';
import { BOT } from './bot/bot';
import { makeInput, NEUTRAL_INPUT, type InputRecord } from './input';
import type { Rapier } from './physics/rapier';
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
}

/** A race against computer racers: the field, kart 0 the player's, and a racer driving each other kart inside the step. */
export interface Racing {
  /** The karts, kart 0 the player's, then the racers in their grid order. */
  field: Field;
  /** Moves the race on one step: the player's kart with `yours` (with a stand-in, its racer's instead), each racer with what it asks for. */
  step(yours: InputRecord): void;
  /** Each kart's place, kart 0's first, 1 the leader (`placesOf`). */
  places(): number[];
  /** The field's fingerprint. */
  hash(): string;
  /** Hands the physics engine's memory back. */
  free(): void;
}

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
  if (!Number.isInteger(setup.racers) || setup.racers < 0 || setup.racers > 7) throw new Error(`A race has 0 to 7 racers, not ${setup.racers}`);
  const count = setup.racers + 1;
  const poses = gridPoses(world, cfg, count);
  const yourSlot = Math.min(Math.max(0, Math.floor(setup.yourSlot)), count - 1);
  // The player's slot first, then every other slot in order for the racers.
  const slots = [yourSlot, ...poses.map((_, slot) => slot).filter((slot) => slot !== yourSlot)];
  const field = createField(rapier, world, cfg, { starts: slots.map((slot) => poses[slot]!), race: true });
  // Each racer's own lane: the racing lane nearest its grid slot's place across the road, the one nearer the middle on a tie.
  const across = cfg.racers.grid.lanes;
  const laneOf = (slot: number): number => {
    const x = across[slot % across.length]!;
    return [...cfg.racers.lanes].sort((a, b) => Math.abs(a - x) - Math.abs(b - x) || Math.abs(a) - Math.abs(b))[0]!;
  };
  const standInSkill = typeof setup.standIn === 'string' ? setup.standIn : setup.skill;
  const drivers: (Racer | null)[] = slots.map((slot, k) =>
    k === 0 && !setup.standIn
      ? null
      : createRacer(world, cfg, { lane: laneOf(slot), skill: k === 0 ? standInSkill : setup.skill, pace: k === 0 ? 1 : racerSpread(k, cfg) }),
  );
  const lapLength = world.track.candidates[world.track.winnerIndex]!.line.length;
  return {
    field,
    step(yours) {
      const states = field.states();
      field.step(drivers.map((driver, k) => (driver ? makeInput(driver(k, states)) : yours)));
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
  const done = (): boolean => racing.field.states().every((state, k) => state.race!.phase === 'finished' || (k === 0 && !setup.standIn));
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
