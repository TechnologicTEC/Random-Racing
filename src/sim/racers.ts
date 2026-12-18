import type { GameConfig, PhysicsConfig } from '../config';
import type { WorldResult } from '../gen/types';
import { createRacer, type Racer, type Skill } from './bot/racer';
import { createField, type Field } from './field';
import { gridPoses } from './grid';
import { makeInput, type InputRecord } from './input';
import type { Rapier } from './physics/rapier';
import { placesOf } from './places';

export type { Skill } from './bot/racer';

/** How a race against computer racers is set up (M7.4). */
export interface RacingSetup {
  /** How many racers race the player, 0 to 7. */
  racers: number;
  /** How well they drive. */
  skill: Skill;
  /** The player's place on the grid, from 0 (the front row's middle), held to the last slot; the racers fill the rest in order. */
  yourSlot: number;
  /** The player's kart driven by a racer too, at the same skill, for tests. */
  standIn?: boolean;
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
  const drivers: (Racer | null)[] = slots.map((slot, k) =>
    k === 0 && !setup.standIn ? null : createRacer(world, cfg, { lane: laneOf(slot), skill: setup.skill, pace: 1 }),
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
