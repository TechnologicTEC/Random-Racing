/**
 * Test helper (M7.4): a race against computer racers driven to the end, and what happened in it: who finished and when,
 * each kart's wall touches, the karts' contacts with each other, and how often places changed. Also the bot's own race
 * of a seed, alone, with its wall touches, for the bar the racers are held to.
 */

import type { WorldResult } from '../gen/types';
import { BOT, createBot } from '../sim/bot/bot';
import type { Hit } from '../sim/car/drift';
import { makeInput, NEUTRAL_INPUT, packInput, type InputRecord } from '../sim/input';
import { ITEM_KINDS, type ItemKind, type ItemNews } from '../sim/items/types';
import type { Rapier } from '../sim/physics/rapier';
import { raceSteps } from '../sim/race';
import { createRacing, type RacingConfig, type RacingSetup } from '../sim/racers';
import { createSim } from '../sim/sim';
import type { CarState } from '../sim/field';

type Cfg = RacingConfig;

/** How a race against racers went. */
export interface RacingRun {
  /** Each kart's race time in steps once finished, kart 0's first; null for a kart that did not finish. */
  totals: (number | null)[];
  /** How many times each kart's body met a wall or the gate while it raced (each new touch, as `lapRun` counts them). */
  wallHits: number[];
  /** How many times a kart's body met another kart while it raced, counted once for each kart in the touch. */
  kartContacts: number;
  /** Places gained, summed over every kart and every step from "go": each overtake counts once. */
  overtakes: number;
  /** How many times a kart was put back. */
  respawns: number[];
  /** With items (M9.6): everything that happened with them, in order; empty without. */
  news: ItemNews[];
  /** Steps taken, the countdown's included. */
  steps: number;
  /** The fingerprint at the end. */
  hash: string;
}

/** How many times each kart was hit by an item in a race (M9.6), kart 0's first. */
export const hitsOf = ({ totals, news }: RacingRun): number[] => totals.map((_, k) => news.filter((item) => item.type === 'hit' && item.kart === k).length);

/** How many of each item were used in a race (M9.6). */
export const usedIn = ({ news }: RacingRun): Record<ItemKind, number> =>
  Object.fromEntries(ITEM_KINDS.map((kind) => [kind, news.filter((item) => item.type === 'use' && item.item === kind).length])) as Record<ItemKind, number>;

/** From the first kart's finish to the last's, in steps; Infinity if one did not finish. */
export const spreadOf = ({ totals }: RacingRun): number => Math.max(...totals.map((total) => total ?? Infinity)) - Math.min(...totals.map((total) => total ?? Infinity));

/** Whether a touch is a wall's (a wall or the gate), as the bot's laps count them. */
const isWall = (touch: Hit): boolean => touch === 'wall' || touch === 'gate';

/**
 * Races to the end: until every kart has finished, or `lapLimit` seconds a lap have gone by after the countdown. The
 * player's kart is given `yours` each step (nothing pressed unless told), or driven by its stand-in.
 */
export function runRacing(rapier: Rapier, world: WorldResult, cfg: Cfg, setup: RacingSetup, yours: (state: CarState) => InputRecord = () => NEUTRAL_INPUT, lapLimit = BOT.lapLimit / 2): RacingRun {
  const racing = createRacing(rapier, world, cfg, setup);
  const countdown = raceSteps(cfg.sim.race, cfg.sim.stepsPerSecond).countdown;
  const limit = countdown + cfg.sim.race.laps * lapLimit * cfg.sim.stepsPerSecond;
  const count = racing.field.count;
  const wallHits = new Array<number>(count).fill(0);
  let kartContacts = 0;
  let overtakes = 0;
  let last: Hit[] = new Array<Hit>(count).fill(null);
  let places = racing.places();
  let states = racing.field.states();
  let steps = 0;
  while (steps < limit && !states.every((state) => state.race!.phase === 'finished')) {
    racing.step(yours(states[0]!));
    steps++;
    states = racing.field.states();
    states.forEach((state, k) => {
      // Only while the kart races: once finished it coasts with nothing pressed (M4.2b), and the bot's own count ends at its finish.
      if (state.race!.phase === 'racing' && state.touch !== null && state.touch !== last[k]) {
        if (isWall(state.touch)) wallHits[k]!++;
        else if (state.touch === 'kart') kartContacts++;
      }
    });
    last = states.map((state) => state.touch);
    const now = racing.places();
    if (states[0]!.race!.phase !== 'countdown') for (let k = 0; k < count; k++) overtakes += Math.max(0, places[k]! - now[k]!);
    places = now;
  }
  const run = {
    totals: states.map((state) => (state.race!.phase === 'finished' ? state.race!.total : null)),
    wallHits,
    kartContacts,
    overtakes,
    respawns: states.map((state) => state.respawn.respawns),
    news: racing.tell(),
    steps,
    hash: racing.hash(),
  };
  racing.free();
  return run;
}

/** The bot's own race of a world, alone and sliding as its ghost does: how many times it met a wall or the gate. */
export function botWallHits(rapier: Rapier, world: WorldResult, cfg: Cfg): number {
  return botAlone(rapier, world, cfg).wallHits;
}

/**
 * The bot's own race of a world, alone and sliding as its ghost does (M7.7c): how many times it met a wall or the gate,
 * and its race time in steps (its ghost's), null if it did not finish.
 */
export function botAlone(rapier: Rapier, world: WorldResult, cfg: Cfg): { wallHits: number; total: number | null } {
  const bot = createBot(world, cfg, { slide: true });
  const sim = createSim(rapier, world, cfg, { race: true });
  const limit = raceSteps(cfg.sim.race, cfg.sim.stepsPerSecond).countdown + cfg.sim.race.laps * BOT.lapLimit * cfg.sim.stepsPerSecond;
  let hits = 0;
  let last: Hit = null;
  let state = sim.state();
  while (state.race!.phase !== 'finished' && state.step < limit) {
    sim.step(makeInput(bot(state)));
    state = sim.state();
    if (state.touch !== null && state.touch !== last && isWall(state.touch)) hits++;
    last = state.touch;
  }
  sim.free();
  return { wallHits: hits, total: state.race!.phase === 'finished' ? state.race!.total : null };
}

/** A race against the racers with a racer standing in for the player, and the player's kart's inputs, packed (M7.5b). */
export interface StandInRace {
  /** Kart 0's input on every step, packed (`packInput`): replayed as the player's on the page, they give the same race. */
  inputs: number[];
  /** The fingerprint after the last step. */
  hash: string;
  /** Each kart's race time in steps, kart 0's first; null for one that did not finish. */
  totals: (number | null)[];
  /** Each kart's place at the end. */
  places: number[];
}

/**
 * Races to the end with a racer standing in for the player (`setup.standIn`), as `raceToFinish` does, keeping what the
 * stand-in pressed each step: the page's race of the same island, setup and inputs is this race exactly, every kart.
 */
export function standInRace(rapier: Rapier, world: WorldResult, cfg: Cfg, setup: RacingSetup, lapLimit = BOT.lapLimit / 2): StandInRace {
  const racing = createRacing(rapier, world, cfg, { ...setup, standIn: true });
  const limit = raceSteps(cfg.sim.race, cfg.sim.stepsPerSecond).countdown + cfg.sim.race.laps * lapLimit * cfg.sim.stepsPerSecond;
  const inputs: number[] = [];
  let states = racing.field.states();
  while (inputs.length < limit && !states.every((state) => state.race!.phase === 'finished')) {
    racing.step(NEUTRAL_INPUT);
    states = racing.field.states();
    inputs.push(packInput(states[0]!.input));
  }
  const result = {
    inputs,
    hash: racing.hash(),
    totals: states.map((state) => (state.race!.phase === 'finished' ? state.race!.total : null)),
    places: racing.places(),
  };
  racing.free();
  return result;
}
