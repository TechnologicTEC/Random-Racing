/**
 * Messages between the page and the generation worker. Plain data only, so
 * the same messages could later travel to a server.
 */

import type { GameConfig } from '../config';
import type { TrackResult, WorldResult } from '../gen';

/** A request to generate something for a seed. The config travels with it: generation never reads config itself. */
export interface GenRequest {
  /** Chosen by the sender; the answer carries the same number. */
  id: number;
  /** 'track' for the layout alone (quick), 'world' for the track and its island. */
  scope: 'track' | 'world';
  /** The generator version to build with (M6.8b); one this game does not have is answered with an error. */
  version: number;
  seed: number;
  config: GameConfig;
}

export type GenResponse =
  | { id: number; type: 'done'; scope: 'track'; result: TrackResult; /** Time spent generating, in milliseconds. */ ms: number }
  | { id: number; type: 'done'; scope: 'world'; result: WorldResult; ms: number }
  | { id: number; type: 'error'; message: string };
