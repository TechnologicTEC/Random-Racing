import { createRng } from '../core/rng';
import { MUSIC_TRACKS, type SoundFile } from './soundFiles';

/**
 * The island's own track (M6.4h): one of the six Tane picked, chosen by the seed on a stream of its own, so the same
 * island always plays the same music and nothing else the seed decides moves.
 */
export function musicFor(seed: number): SoundFile {
  return createRng(seed, 'music').pick(MUSIC_TRACKS);
}
