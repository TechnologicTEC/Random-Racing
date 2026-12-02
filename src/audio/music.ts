import type { SoundConfig } from '../config';
import { createRng } from '../core/rng';
import type { RaceState } from '../sim/race';
import { MUSIC_TRACKS, RESULTS_LOOP, type SoundFile } from './soundFiles';

/**
 * The island's own track (M6.4h): one of the six Tane picked, chosen by the seed on a stream of its own, so the same
 * island always plays the same music and nothing else the seed decides moves.
 */
export function musicFor(seed: number): SoundFile {
  return createRng(seed, 'music').pick(MUSIC_TRACKS);
}

/** What the music needs to know about a frame (M6.4i). */
export interface MusicScene {
  /** The island shown; null before one is. */
  seed: number | null;
  /** Whether the results card is up. */
  results: boolean;
  paused: boolean;
  /** The race the car is in; null driving freely or behind the title. */
  race: RaceState | null;
  stepsPerSecond: number;
}

/** The music for a frame: a track in `public/sounds/` and the share of the music's volume to play it at, or none. */
export interface MusicChoice {
  track: string | null;
  level: number;
}

/**
 * The music for a frame (M6.4h; M6.4i, Tane after M6.4h): MintoDog's results loop on the results card; nothing from the
 * finish line until then, so the finish jingle is heard on its own; otherwise the island's track, lowered while the
 * countdown's file plays (the countdown and `countdownTail` seconds after "go") and while paused, the quieter of the two.
 */
export function musicChoice(scene: MusicScene, cfg: SoundConfig): MusicChoice {
  if (scene.seed === null) return { track: null, level: 0 };
  if (scene.results) return { track: RESULTS_LOOP.path, level: 1 };
  const { race } = scene;
  if (race?.phase === 'finished') return { track: null, level: 0 };
  let level = 1;
  if (scene.paused) level = Math.min(level, cfg.pausedMusic);
  const counting = race !== null && (race.phase === 'countdown' || race.clock < cfg.countdownTail * scene.stepsPerSecond);
  if (counting) level = Math.min(level, cfg.countdownMusic);
  return { track: musicFor(scene.seed).path, level };
}
