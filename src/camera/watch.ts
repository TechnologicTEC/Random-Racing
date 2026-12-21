import type { ChaseConfig } from '../config';
import type { DriftPhase } from '../sim/car/drift';
import type { Quat, Vec3 } from '../sim/quat';
import { chaseNext, chaseStart, type ChaseCar, type ChaseRoomAt, type ChaseView } from './chase';

/**
 * The watching camera (M8.7b): the chase camera behind any kart given as a pose, a kart from the network
 * (`DrawnKart`) as much as your own, so a page watching a race can follow one kart and switch to another.
 */

/** As much of a kart as the watching camera reads: where it is, how it is turned and moves, and its drift and boost. */
export interface WatchedKart {
  position: Vec3;
  rotation: Quat;
  velocity: Vec3;
  drift: { phase: DriftPhase; dir: -1 | 0 | 1; boostTier: 0 | 1 | 2 | 3 };
}

/** The watching camera at one frame: the kart it follows (a room slot) and where it stands. */
export interface Watching {
  slot: number;
  view: ChaseView;
}

/** A kart as the chase camera reads it: swung out of its slides, and wider while it is on a boost (any time left will do). */
export function watchedCar(kart: WatchedKart): ChaseCar {
  const { phase, dir, boostTier } = kart.drift;
  return { position: kart.position, rotation: kart.rotation, velocity: kart.velocity, drift: { phase, dir, boostLeft: boostTier > 0 ? 1 : 0 } };
}

/**
 * The watching camera one frame on, behind the kart in `slot`: eased after it as the chase camera eases after yours
 * while it is the kart watched before (`prev`), and started afresh behind it when it is another, so a switch cuts to
 * the new kart rather than sweeping across the island.
 */
export function watchFrame(
  prev: Watching | null,
  slot: number,
  kart: WatchedKart,
  frameSeconds: number,
  groundAt: (x: number, z: number) => number,
  cfg: ChaseConfig,
  room?: ChaseRoomAt,
): Watching {
  const car = watchedCar(kart);
  const view = prev && prev.slot === slot ? chaseNext(prev.view, car, frameSeconds, groundAt, cfg, room) : chaseStart(car, groundAt, cfg, room);
  return { slot, view };
}

/**
 * The kart to watch after a press of right (`step` 1) or left (-1): the next of `slots` (the karts that can be watched,
 * in order) round from `current`, the first if `current` is not among them, and null if there are none.
 */
export function switchWatched(slots: readonly number[], current: number, step: 1 | -1): number | null {
  if (slots.length === 0) return null;
  const at = slots.indexOf(current);
  if (at < 0) return slots[0]!;
  return slots[(at + step + slots.length) % slots.length]!;
}
