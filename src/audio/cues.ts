import type { SoundConfig } from '../config';
import type { RaceSteps, RaceState } from '../sim/race';

/**
 * The race's cues (M6.4d, Tane at check-in 2): the countdown, a chime when a lap is done, and the finish. Since M6.4g the
 * countdown and the finish are recorded files Tane picked (`soundFiles.ts`); the lap's chime is made in code (`cueNotes`).
 * Pure: what is heard is worked out from the race's state frame to frame, and nothing here feeds back into it.
 */

/** What the race says to play: the countdown (its file has the three red lights and "go"), a lap done, the finish. */
export type CueName = 'countdown' | 'lap' | 'finish';

/** The cues made in code (Tane, M6.4f: no menu blips; M6.4g: the countdown and the finish are files). */
export const TONE_CUES = ['lap'] as const;
export type ToneCue = (typeof TONE_CUES)[number];

/** One note of a cue: its pitch in hertz, when it starts and how long it lasts in seconds from the cue's start, and its gain. */
export interface CueNote {
  pitch: number;
  at: number;
  length: number;
  gain: number;
}

/** A cue's notes, from its settings (`config.sound.cues`). */
export function cueNotes(name: ToneCue, cfg: SoundConfig): CueNote[] {
  return cfg.cues[name].notes.map(([pitch, at, length, gain]) => ({ pitch, at, length, gain }));
}

/** What `countdownFrom` needs besides the race. */
export interface CueSetup {
  times: RaceSteps;
  stepsPerSecond: number;
}

/** What the cues remember from one frame to the next. */
export interface CueMemory {
  /** The race's phase last heard; null with no race heard. */
  phase: RaceState['phase'] | null;
  /** The laps finished last heard; null with no race heard. */
  laps: number | null;
}

export const NO_CUES: CueMemory = Object.freeze({ phase: null, laps: null });

/**
 * The race's cues to play now, and what to remember. A countdown is heard once, as soon as it is heard (from where it
 * has got to: `countdownFrom`); a lap and the finish only as they change from a race already heard, so a race first
 * heard under way (a page opened mid-race) plays nothing until something happens. A restart (back to the countdown)
 * starts afresh.
 */
export function raceCues(memory: CueMemory, race: RaceState | null): { cues: CueName[]; memory: CueMemory } {
  if (!race) return { cues: [], memory: NO_CUES };
  const cues: CueName[] = [];
  const counting = race.phase === 'countdown';
  if (counting && memory.phase !== 'countdown') cues.push('countdown');
  const laps = counting ? 0 : race.laps.length;
  if (memory.phase === 'racing' && race.phase === 'finished') cues.push('finish');
  else if (race.phase === 'racing' && memory.phase === 'racing' && memory.laps !== null && laps > memory.laps) cues.push('lap');
  return { cues, memory: { phase: race.phase, laps } };
}

/**
 * How far into its countdown a race is, in seconds, so the countdown's file plays from there and its beeps keep time
 * with the lights (M6.4g); null outside a countdown.
 */
export function countdownFrom(race: RaceState, setup: CueSetup): number | null {
  if (race.phase !== 'countdown') return null;
  return (setup.times.countdown - race.countdownLeft) / setup.stepsPerSecond;
}
