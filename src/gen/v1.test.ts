/**
 * Generator v1, pinned (M6.8). A released version must build every seed the same forever, or favourites, share
 * codes and ghosts stop matching. When this test fails, the change is a new generator version: follow
 * `docs/GENERATOR_VERSIONS.md`. Never take new pins here.
 *
 * Seeds 1 to 20 hold tunnels (11, 13), wooden and concrete bridges, and a crossing of every kind (hill river 1,
 * ravine 3, river 9, inlet 19).
 */
import { describe, expect, it } from 'vitest';
import { config } from '../config';
import { generateWorld, hashWorld } from './generate';
import { GENERATOR_VERSION, hashGenConfig } from './version';

const PINNED: Record<number, string> = {
  1: 'b9292a50',
  2: 'b416fa33',
  3: 'f0a7688a',
  4: '93e1a805',
  5: '040a89de',
  6: '592df9d3',
  7: '0721d1db',
  8: '679d14aa',
  9: '93b55d26',
  10: 'c7540054',
  11: '3f81046c',
  12: 'c9510310',
  13: 'dcbbe64f',
  14: '6e2f66ee',
  15: 'dc80f8da',
  16: 'ea48c317',
  17: '35f4f056',
  18: '853044e5',
  19: '9329fc87',
  20: '732267ae',
};

describe('generator v1', () => {
  it('is the version this game builds', () => {
    expect(GENERATOR_VERSION).toBe(1);
  });

  it('keeps every number of the generator’s settings (config.track, road and world)', () => {
    expect(hashGenConfig(config)).toBe('0ca1ae00');
  });

  for (const from of [1, 6, 11, 16]) {
    it(`builds seeds ${from} to ${from + 4} as they were released`, { timeout: 300_000 }, () => {
      for (let seed = from; seed < from + 5; seed++) {
        expect(hashWorld(generateWorld(seed, config)), `seed ${seed}`).toBe(PINNED[seed]);
      }
    });
  }
});
