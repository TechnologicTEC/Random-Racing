import type { CarConfig } from '../../config';
import { within } from './grip';

/**
 * With no pedal pressed: how much the car's speed along itself changes in one
 * step. A rolling car slows gently. A car that is all but still is held by
 * the brake, which takes off whatever speed it has, so it stays put on a slope.
 *
 * @param speed the speed the car would have along itself at the end of the step if left alone (gravity's pull on a slope included), in metres per second; negative backwards
 * @param share how many of its wheels are on the ground, from 0 to 1
 * @param dt the length of a step, in seconds
 */
export function restChange(speed: number, share: number, car: CarConfig, dt: number): number {
  const held = Math.abs(speed) <= car.brake.holdBelow;
  return within(0 - speed, (held ? car.brake.strength : car.engine.coast) * dt * share);
}

/** How far the pedals are pressed, each from 0 to 1. */
export interface Pedals {
  throttle: number;
  brake: number;
}

/**
 * How much the car's speed along its line of travel changes in one step, for
 * what the pedals ask. Worked out from the speed, the pedals and the step's
 * top speed alone, so it keeps nothing from one step to the next.
 *
 * - Above the step's top speed: the car slows by `engine.shed`, whatever the pedals, and no further than to top speed (step 6, rule 9); or by the brake if that is harder, which takes it on past top speed (step 9a).
 * - A boost: the throttle counts as right down, and the engine pushes at `boost.accel` with no easing, never past top speed. The brake still brakes.
 * - No pedal: the car coasts, and is held once it is all but still (`restChange`).
 * - Throttle: the engine makes for top speed, easing off as it nears it. If the car is rolling backwards it is braked first.
 * - Brake: the car is slowed; once it is all but still it reverses. The brake wins over the throttle.
 *
 * While a pedal drives the car below top speed, the engine also makes up a
 * share of what a slope takes or gives (`engine.slopeHelp`), so a climb costs little speed.
 *
 * @param speed the car's speed along its line of travel now, in metres per second; negative backwards
 * @param pull what gravity adds to that speed during the step: negative on a climb
 * @param share how many of its wheels are on the ground, from 0 to 1
 * @param top the top speed for this step: `engine.topSpeed`, raised by a boost
 * @param boosting whether a boost, a race start's launch or an item's push (M9.3) is running
 * @param dt the length of a step, in seconds
 * @param boostAccel the boost's push, in m/s²: `car.boost.accel`, a boosted race start's launch, or an item's push
 */
export function speedChange(speed: number, pull: number, pedals: Pedals, share: number, top: number, boosting: boolean, car: CarConfig, dt: number, boostAccel = car.boost.accel): number {
  if (share === 0) return 0;
  const { engine, brake, reverse } = car;
  const coming = speed + pull;
  // The shed stops at top speed; the brake does not (step 9a: downhill, gravity takes the car a hair over top speed every step).
  if (coming > top) return Math.min(Math.max(top - coming, 0 - engine.shed * dt * share), 0 - brake.strength * pedals.brake * dt * share);
  if (pedals.brake > 0) {
    if (coming > brake.holdBelow) return within(0 - coming, brake.strength * pedals.brake * dt * share);
    // Reversing is driving, seen backwards.
    return (0 - push(0 - speed, reverse.topSpeed * pedals.brake, reverse.topSpeed, reverse.accel, car) * dt - engine.slopeHelp * pull) * share;
  }
  if (boosting) {
    if (coming < 0 - brake.holdBelow) return within(0 - coming, brake.strength * dt * share);
    return Math.min(top - coming, boostAccel * dt * share);
  }
  if (pedals.throttle > 0) {
    if (coming < 0 - brake.holdBelow) return within(0 - coming, brake.strength * pedals.throttle * dt * share);
    return (push(speed, top * pedals.throttle, top, engine.accel, car) * dt - engine.slopeHelp * pull) * share;
  }
  return restChange(coming, share, car, dt);
}

/**
 * How much the speed along the line of travel changes in one step while the car is spun out by an item (M9.3): no
 * engine, whatever the throttle. Faster than `floor` it is slowed at `rate`, no further than to it; slower, it rolls on
 * as it is, held once it is all but still. The brake still brakes, past the floor too, but never reverses.
 *
 * @param speed the car's speed along its line of travel now, in metres per second; negative backwards
 * @param pull what gravity adds to that speed during the step
 * @param braking how far the brake is pressed, from 0 to 1
 * @param share how many of its wheels are on the ground, from 0 to 1
 * @param floor the speed it is slowed to, in metres per second
 * @param rate how hard it is slowed, in m/s²
 * @param dt the length of a step, in seconds
 */
export function slowChange(speed: number, pull: number, braking: number, share: number, floor: number, rate: number, car: CarConfig, dt: number): number {
  const coming = speed + pull;
  const { brake } = car;
  const braked = within(0 - coming, brake.strength * (Math.abs(coming) <= brake.holdBelow ? 1 : braking) * dt * share);
  return coming > floor ? Math.min(Math.max(floor - coming, 0 - rate * dt * share), braked) : braked;
}

/**
 * The engine's push at a speed, making for a target: its full push until the
 * speed is within `engine.taper` of top speed from the target, then evenly
 * less, nothing at the target, and holding back above it, never harder than
 * coasting.
 */
function push(speed: number, target: number, topSpeed: number, accel: number, car: CarConfig): number {
  const share = (target - speed) / (topSpeed * car.engine.taper);
  return Math.max(0 - car.engine.coast, accel * Math.min(1, share));
}
