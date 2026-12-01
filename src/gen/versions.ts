import type { GenConfig } from '../config';
import { generateWorld } from './generate';
import { generateTrack } from './track/pipeline';
import type { TrackResult, WorldResult } from './types';
import { GENERATOR_VERSION } from './version';

/**
 * The generators this game holds, by version (M6.8b; Tane, 2026-12-01: every released version stays in the game, so
 * its favourites, share codes and ghosts rebuild exactly). Today there is one, v1, the code in `src/gen` itself. When a
 * v2 is made, v1 is frozen in its own folder and loaded here only when asked for: `docs/GENERATOR_VERSIONS.md`.
 */
export const RELEASED_VERSIONS: readonly number[] = [1];

/** One version's generator: seed and settings in, plain data out. */
export interface Generator {
  version: number;
  generateWorld(seed: number, config: GenConfig): WorldResult;
  generateTrack(seed: number, config: GenConfig): TrackResult;
}

const TODAY: Generator = { version: GENERATOR_VERSION, generateWorld, generateTrack };

/** The generator of a version, or null when this game does not have it (v0 was never released). */
export function generatorFor(version: number): Generator | null {
  return version === GENERATOR_VERSION ? TODAY : null;
}

/** Why a version cannot be built, in a sentence. */
export function notReleased(version: number): string {
  return `Generator v${version} is not in this game, which has ${RELEASED_VERSIONS.map((v) => `v${v}`).join(', ')}`;
}
