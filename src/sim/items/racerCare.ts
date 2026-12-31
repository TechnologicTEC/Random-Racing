/**
 * How a computer racer keeps out of trouble in a race with items (M9.6). Hits, pushes and more bumps leave racers in
 * places a race without items never does, and two of those they do not get out of by themselves:
 *
 * - A slide begun from well out of its lane can carry the kart right across the road and off its inside: turned as wide
 *   as it goes, a slide still bends into the corner. The racer lets go, and steers back on grip.
 * - Off the road behind a wall or among trees it drives at its line for ever. It puts itself back, as a player presses R.
 *
 * Only a race with items has this: without them a racer drives as it always has, so those races stay as they were.
 */
import type { GameConfig } from '../../config';
import { dsin, length2 } from '../../core/dmath';
import type { WorldResult } from '../../gen/types';
import type { CarState } from '../field';
import type { RawInput } from '../input';

/** What a racer presses in the end, from the state its kart is in and what it would press: once a step, in order. */
export type RacerCare = (state: CarState, wanted: RawInput) => RawInput;

/** One racer's care: it remembers only for how long its kart has been off the road. */
export function createRacerCare(world: Pick<WorldResult, 'track' | 'road'>, cfg: Pick<GameConfig, 'items' | 'sim'>): RacerCare {
  const { line } = world.track.candidates[world.track.winnerIndex]!;
  const { inward, beyond, lost } = cfg.items.racers.care;
  const steepest = dsin((inward * Math.PI) / 180);
  const longest = Math.round(lost * cfg.sim.stepsPerSecond);
  let offFor = 0;

  return (state, wanted) => {
    const { near, off } = state.progress!;
    const away = state.race?.phase === 'racing' && state.respawn.waitLeft === 0 && Math.abs(off) > world.road.width[near]! / 2 + beyond;
    offFor = away ? offFor + 1 : 0;
    if (offFor >= longest) {
      offFor = 0;
      return { ...wanted, reset: true };
    }
    const { phase, dir } = state.drift;
    if (phase === 'slide' && wanted.drift === true && (wanted.steer ?? 0) * dir <= -1) {
      const moving = length2(state.velocity.x, state.velocity.z);
      // Its speed across the road, right of the line's direction being (-tz, tx); into the corner is the slide's own side.
      const across = -state.velocity.x * line.tz[near]! + state.velocity.z * line.tx[near]!;
      if (across * dir > moving * steepest) return { ...wanted, drift: false };
    }
    return wanted;
  };
}
