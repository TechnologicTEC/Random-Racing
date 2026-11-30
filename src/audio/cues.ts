import type { RenderConfig, SoundConfig } from '../config';
import { countdownLights } from '../app/raceCard';
import type { RaceSteps, RaceState } from '../sim/race';

/**
 * The race's cues (M6.4d, Tane at check-in 2): a beep for each red light of the countdown and a higher note at "go", a
 * chime when a lap is done, and the finish (made in code until M6.4f, which took it out with the menus' blips). Pure:
 * what is heard is worked out from the race's state frame to frame, and nothing here feeds back into it. The page plays
 * each cue's notes (`cueNotes`).
 */

/** What the race says to play: the countdown's red lights and "go", a lap done, the finish. */
export type CueName = 'beep' | 'go' | 'lap' | 'finish';

/** The cues made in code (Tane, M6.4f: no menu blips, no code-made finish jingle). */
export const TONE_CUES = ['beep', 'go', 'lap'] as const;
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

/** What the race's cues need besides the race. */
export interface CueSetup {
  times: RaceSteps;
  stepsPerSecond: number;
  look: RenderConfig['race'];
}

/** What the cues remember from one frame to the next. */
export interface CueMemory {
  /** The race's phase last heard; null with no race heard. */
  phase: RaceState['phase'] | null;
  /** The red lights lit last heard in a countdown; 0 outside one. */
  lit: number;
  /** The laps finished last heard; null with no race heard. */
  laps: number | null;
}

export const NO_CUES: CueMemory = Object.freeze({ phase: null, lit: 0, laps: null });

/**
 * The race's cues to play now, and what to remember. A countdown is heard from each light as it comes on; "go", a lap
 * and the finish only as they change from a race already heard, so a race first heard under way (a page opened
 * mid-race) plays nothing until something changes. A restart (back to the countdown) starts afresh.
 */
export function raceCues(memory: CueMemory, race: RaceState | null, setup: CueSetup): { cues: CueName[]; memory: CueMemory } {
  if (!race) return { cues: [], memory: NO_CUES };
  const cues: CueName[] = [];
  const counting = race.phase === 'countdown';
  const lit = counting ? countdownLights(race, setup.times, setup.stepsPerSecond, setup.look).lit : 0;
  const wasLit = memory.phase === 'countdown' ? memory.lit : 0;
  if (counting && lit > wasLit) cues.push('beep');
  if (memory.phase === 'countdown' && race.phase === 'racing') cues.push('go');
  const laps = counting ? 0 : race.laps.length;
  if (memory.phase === 'racing' && race.phase === 'finished') cues.push('finish');
  else if (race.phase === 'racing' && memory.phase === 'racing' && memory.laps !== null && laps > memory.laps) cues.push('lap');
  return { cues, memory: { phase: race.phase, lit, laps } };
}
