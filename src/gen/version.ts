import type { GenConfig } from '../config';
import { createHasher, hashTree } from '../core/hash';

/**
 * The generator's version (M6.8). 0 through development; 1 from release. A released version builds every seed the
 * same forever (`src/gen/v1.test.ts` pins it), so any change to what a seed produces, in the code or in the
 * generator's settings, is a new version: `docs/GENERATOR_VERSIONS.md` says how to make one and keep the old.
 */
export const GENERATOR_VERSION = 1;

/** A fingerprint of every number of the generator's settings (`config.track`, `road` and `world`), as `hashHandling` takes the car's. */
export function hashGenConfig(cfg: GenConfig): string {
  const hasher = createHasher();
  hashTree(hasher, cfg.track, 'track');
  hashTree(hasher, cfg.road, 'road');
  hashTree(hasher, cfg.world, 'world');
  return hasher.digest();
}
