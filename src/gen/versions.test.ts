import { describe, expect, it } from 'vitest';
import { config } from '../config';
import { hashWorld } from './generate';
import { GENERATOR_VERSION } from './version';
import { generatorFor, notReleased, RELEASED_VERSIONS } from './versions';

describe('the generator picked by version (M6.8b)', () => {
  it('has released v1 alone, and builds the newest released version by default', () => {
    expect(RELEASED_VERSIONS).toEqual([1]);
    expect(RELEASED_VERSIONS.at(-1)).toBe(GENERATOR_VERSION);
  });

  it('gives v1, which builds seed 7 as it was released', () => {
    const v1 = generatorFor(1)!;
    expect(v1.version).toBe(1);
    const world = v1.generateWorld(7, config);
    expect(world.generatorVersion).toBe(1);
    expect(hashWorld(world)).toBe('0721d1db');
    expect(v1.generateTrack(7, config).generatorVersion).toBe(1);
  }, 120_000);

  it.each([0, 2, -1, 1.5, Number.NaN])('has no generator v%s', (version) => {
    expect(generatorFor(version)).toBeNull();
  });

  it('says which version is missing and which this game has', () => {
    expect(notReleased(2)).toBe('Generator v2 is not in this game, which has v1');
    expect(notReleased(0)).toBe('Generator v0 is not in this game, which has v1');
  });
});
