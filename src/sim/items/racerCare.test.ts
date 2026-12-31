import { describe, expect, it } from 'vitest';
import { config } from '../../config';
import type { WorldResult } from '../../gen/types';
import type { CarState } from '../field';
import { createRacerCare } from './racerCare';

/**
 * How a racer keeps out of trouble in a race with items (M9.6), on a made-up road straight along the map's x, 20 m wide:
 * one state in, what it presses out.
 */
const count = 1000;
const world = {
  track: { winnerIndex: 0, candidates: [{ line: { count, spacing: 2, length: 2000, tx: new Float64Array(count).fill(1), tz: new Float64Array(count) } }] },
  road: { width: new Float64Array(count).fill(20) },
} as unknown as WorldResult;
const { care } = config.items.racers;
const perSecond = config.sim.stepsPerSecond;
const lost = Math.round(care.lost * perSecond);

interface At {
  off?: number;
  /** Degrees its path points right of the road's direction. */
  path?: number;
  sliding?: -1 | 0 | 1;
  waiting?: boolean;
  phase?: 'countdown' | 'racing' | 'finished';
}
const state = ({ off = 0, path = 0, sliding = 0, waiting = false, phase = 'racing' }: At): CarState => {
  const angle = (path * Math.PI) / 180;
  // Right of a road along +x is +z.
  return {
    progress: { near: 10, along: 20, off },
    velocity: { x: 40 * Math.cos(angle), y: 0, z: 40 * Math.sin(angle) },
    drift: { phase: sliding === 0 ? 'none' : 'slide', dir: sliding },
    respawn: { waitLeft: waiting ? 10 : 0 },
    race: { phase },
  } as unknown as CarState;
};
const start = () => createRacerCare(world, config);

describe("a racer's care in a race with items (M9.6)", () => {
  it('lets go of a slide turned as wide as it goes that still heads in across the road', () => {
    const wide = (dir: -1 | 1, path: number, steer = -dir) => start()(state({ sliding: dir, path }), { throttle: 1, drift: true, steer });
    for (const dir of [-1, 1] as const) {
      // Into the corner is its own side.
      expect(wide(dir, dir * (care.inward + 5))).toEqual({ throttle: 1, drift: false, steer: -dir });
      expect(wide(dir, dir * (care.inward - 5)).drift).toBe(true);
      // Heading out, as every slide does at first.
      expect(wide(dir, -dir * 40).drift).toBe(true);
      // Not yet turned as wide as it goes.
      expect(wide(dir, dir * 40, dir).drift).toBe(true);
      expect(wide(dir, dir * 40, 0).drift).toBe(true);
    }
    // Pressing for a slide that has not begun is left alone.
    expect(start()(state({ path: 40 }), { throttle: 1, drift: true, steer: -1 }).drift).toBe(true);
  });

  it('puts itself back once it has been off the road for a while, pressing R once', () => {
    const racer = start();
    const wanted = { throttle: 1, steer: 0.5 };
    const off = state({ off: 10 + care.beyond + 1 });
    for (let step = 1; step < lost; step++) expect(racer(off, wanted), `step ${step}`).toEqual(wanted);
    expect(racer(off, wanted)).toEqual({ ...wanted, reset: true });
    // Let go again: R works as it goes down.
    expect(racer(off, wanted)).toEqual(wanted);
  });

  it('counts afresh once back on the road, on either side, and not while waiting to be put back, before "go" or after the finish', () => {
    const wanted = { throttle: 1 };
    for (const between of [state({ off: -9 }), state({ off: 13, waiting: true }), state({ off: 13, phase: 'countdown' }), state({ off: 13, phase: 'finished' })]) {
      const racer = start();
      const off = state({ off: -(10 + care.beyond + 1) });
      for (let step = 1; step < lost; step++) racer(off, wanted);
      expect(racer(between, wanted)).toEqual(wanted);
      expect(racer(off, wanted)).toEqual(wanted);
    }
  });
});
