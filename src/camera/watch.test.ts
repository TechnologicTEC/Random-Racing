import { describe, expect, it } from 'vitest';
import { config } from '../config';
import { chaseNext, chaseStart } from './chase';
import { switchWatched, watchFrame, watchedCar, type WatchedKart } from './watch';

const cfg = config.camera.chase;
const flat = () => 0;

/** A kart going north (+z on the map is its back: its front is -z) at 20 m/s. */
function kart(over: Partial<WatchedKart> = {}): WatchedKart {
  return {
    position: { x: 0, y: 0.56, z: 0 },
    rotation: { x: 0, y: 1, z: 0, w: 0 },
    velocity: { x: 0, y: 0, z: 20 },
    drift: { phase: 'none', dir: 0, boostTier: 0 },
    ...over,
  };
}

describe('the watching camera (M8.7b)', () => {
  it('follows a kart given as a pose as the chase camera follows yours', () => {
    const car = watchedCar(kart());
    expect(car.position).toEqual(kart().position);
    expect(car.velocity).toEqual(kart().velocity);
    expect(watchFrame(null, 3, kart(), 1 / 60, flat, cfg).view).toEqual(chaseStart(car, flat, cfg));
  });

  it('swings out of a slide and widens on a boost, as for your kart', () => {
    const sliding = watchedCar(kart({ drift: { phase: 'slide', dir: 1, boostTier: 0 } }));
    expect(sliding.drift).toEqual({ phase: 'slide', dir: 1, boostLeft: 0 });
    const boosting = watchedCar(kart({ drift: { phase: 'none', dir: 0, boostTier: 2 } }));
    expect(boosting.drift!.boostLeft).toBeGreaterThan(0);
    expect(chaseStart(boosting, flat, cfg).fieldOfView).toBe(cfg.boostFieldOfView);
  });

  it('eases after the same kart from one frame to the next', () => {
    const first = watchFrame(null, 3, kart(), 1 / 60, flat, cfg);
    const moved = kart({ position: { x: 0, y: 0.56, z: 0.33 }, velocity: { x: 3, y: 0, z: 20 } });
    const next = watchFrame(first, 3, moved, 1 / 60, flat, cfg);
    expect(next.slot).toBe(3);
    expect(next.view).toEqual(chaseNext(first.view, watchedCar(moved), 1 / 60, flat, cfg));
  });

  it('starts afresh behind a kart newly switched to, never sweeping across the island', () => {
    const first = watchFrame(null, 3, kart(), 1 / 60, flat, cfg);
    const other = kart({ position: { x: 300, y: 0.56, z: -40 } });
    const next = watchFrame(first, 5, other, 1 / 60, flat, cfg);
    expect(next.slot).toBe(5);
    expect(next.view).toEqual(chaseStart(watchedCar(other), flat, cfg));
  });
});

describe('switching the kart watched (M8.7b)', () => {
  const slots = [2, 3, 5, 8];

  it('steps right and left through the karts that can be watched, round at the ends', () => {
    expect(switchWatched(slots, 3, 1)).toBe(5);
    expect(switchWatched(slots, 3, -1)).toBe(2);
    expect(switchWatched(slots, 8, 1)).toBe(2);
    expect(switchWatched(slots, 2, -1)).toBe(8);
  });

  it('goes to the first for a kart no longer there, and to nothing with none', () => {
    expect(switchWatched(slots, 4, 1)).toBe(2);
    expect(switchWatched([], 4, 1)).toBeNull();
  });
});
