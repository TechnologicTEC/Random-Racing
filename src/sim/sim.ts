import type { PhysicsConfig } from '../config';
import type { WorldResult } from '../gen/types';
import type { CarMemory } from './car/car';
import type { Course } from './course';
import { createFieldOn, type CarState } from './field';
import type { InputRecord } from './input';
import type { Touch } from './physics/carBody';
import type { Rapier } from './physics/rapier';
import type { RaceState } from './race';
import type { RespawnState } from './respawn';
import { startPose, type Pose } from './start';
import type { ProgressState } from './track/progress';

/**
 * The simulation of one car on one island. It moves on only when `step` is
 * called, by exactly one step of its clock each time, and what happens depends
 * on nothing but the island, the config and the inputs given: no clock, no
 * chance, no frame rate. The same inputs therefore give the same race on
 * every computer, which is what ghosts and shared laps rest on.
 */
export interface Sim {
  /** Moves the simulation on by one step, with what the driver is asking for during it. */
  step(input: InputRecord): void;
  /** The car as it is now, as plain numbers, for drawing and for the camera. */
  state(): CarState;
  /** A fingerprint of the simulation as it is now. Two simulations with the same fingerprint are at exactly the same moment. */
  hash(): string;
  /** Everything needed to come back to this moment. Several megabytes: for saving a moment, not for every step. */
  snapshot(): SimSnapshot;
  /** Goes back to a saved moment, from this simulation or another of the same island and config. */
  restore(saved: SimSnapshot): void;
  /** Hands the physics engine's memory back. The simulation cannot be used afterwards. */
  free(): void;
}

/** The car at one moment (`Field.states`): its body's motion, its wheels, its speed, its place on the lap, its respawn and its race. */
export type { CarState } from './field';

/** How a simulation is started. */
export interface SimOptions {
  /**
   * Run a race (M4.2b): a countdown with the car held, then the laps timed, then the car left to coast once finished.
   * Only on an island, which has a lap. Without it the car is driven from the first step and nothing is timed.
   */
  race?: boolean;
}

/** A saved moment of a simulation. */
export interface SimSnapshot {
  step: number;
  /** The last step's input, packed (`packInput`). */
  input: number;
  /** The physics engine's whole world. */
  physics: Uint8Array;
  /** What the car remembers: its drift, and how long since it last hit a wall. */
  car: CarMemory;
  /** What the body touched on the last physics step, and the contact's slope, which the car's next step reads. */
  touch: Touch | null;
  /** The car's place on the lap; null on a plain test ground. */
  progress: ProgressState | null;
  /** Bringing the car back. */
  respawn: RespawnState;
  /** The race; null without one. */
  race: RaceState | null;
}

/**
 * Starts a simulation: the island's ground, road, walls, gate, trees and rocks
 * as things to hit, and the car at rest behind the start line.
 *
 * @param rapier the physics engine, already loaded (`loadRapier`)
 */
export function createSim(rapier: Rapier, world: WorldResult, cfg: PhysicsConfig, options: SimOptions = {}): Sim {
  return createSimOn(rapier, { kind: 'island', world }, cfg, startPose(world, cfg), undefined, options);
}

/**
 * Starts a simulation on any course, with the car at rest wherever it is put.
 * The game uses `createSim`; tests of the handling use this with plain grounds.
 *
 * A respawn puts the car at the last checkpoint it passed. Before it has passed one it goes `home`: on an island the
 * start pose behind the start line unless another is given, on a plain test ground the pose it started at unless
 * another is given (a test of landing upside down starts the car upside down, and wants it back on its wheels).
 *
 * It is the race of one kart (M7.1b, `createFieldOn`), built and stepped by the same code as a race of several, so
 * its fingerprints are exactly those it always had.
 */
export function createSimOn(rapier: Rapier, course: Course, cfg: PhysicsConfig, start: Pose, home?: Pose, options: SimOptions = {}): Sim {
  const homePose = home ?? (course.kind === 'island' ? startPose(course.world, cfg) : start);
  const field = createFieldOn(rapier, course, cfg, { starts: [start], homes: [homePose], race: options.race });
  return {
    step: (input) => field.step([input]),
    state: () => field.states()[0]!,
    hash: () => field.hash(),
    snapshot() {
      const { step, physics, karts } = field.snapshot();
      const { input, car, touch, progress, respawn, race } = karts[0]!;
      return { step, input, physics, car, touch, progress, respawn, race };
    },
    restore(saved) {
      const { step, input, physics, car, touch, progress, respawn, race } = saved;
      field.restore({ step, physics, karts: [{ input, car, touch, progress, respawn, race }] });
    },
    free: () => field.free(),
  };
}
