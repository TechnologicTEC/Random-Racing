import { describe, expect, it } from 'vitest';
import { config } from '../config';
import { raceSteps, startRace, type RaceState } from '../sim/race';
import { countdownFrom, cueNotes, raceCues, NO_CUES, TONE_CUES, type CueMemory, type CueName, type CueSetup } from './cues';

const SPS = config.sim.stepsPerSecond;
const times = raceSteps(config.sim.race, SPS);
const setup: CueSetup = { times, stepsPerSecond: SPS };
const cfg = config.sound;

/** The countdown `elapsed` steps in. */
const counting = (elapsed: number): RaceState => ({ ...startRace(times), countdownLeft: times.countdown - elapsed });
/** The race `clock` steps after "go", with `laps` laps finished. */
const racing = (clock: number, laps = 0): RaceState => ({
  ...startRace(times),
  phase: 'racing',
  countdownLeft: 0,
  started: true,
  clock,
  lap: laps + 1,
  laps: Array.from({ length: laps }, () => 3600),
});
const finished = (clock: number, laps: number): RaceState => ({ ...racing(clock, laps), phase: 'finished', lap: laps, total: clock });

/** Every cue heard over a run of the race's states, one a frame, from no race before. */
function heardOver(states: readonly (RaceState | null)[], from: CueMemory = NO_CUES): CueName[] {
  let memory = from;
  const heard: CueName[] = [];
  for (const race of states) {
    const next = raceCues(memory, race);
    heard.push(...next.cues);
    memory = next.memory;
  }
  return heard;
}

describe('raceCues: the race heard, frame by frame (M6.4d)', () => {
  it('plays the countdown once, from its first light: the file has the lights and "go" in it (M6.4g)', () => {
    const states: RaceState[] = [];
    for (let step = 0; step < times.countdown; step++) states.push(counting(step));
    for (let clock = 1; clock < 120; clock++) states.push(racing(clock));
    expect(heardOver(states)).toEqual(['countdown']);
    expect(countdownFrom(counting(0), setup)).toBe(0);
  });

  it('heard partway through a countdown, plays it from where it has got to, so it keeps time with the lights', () => {
    expect(raceCues(NO_CUES, counting(SPS * 1.5)).cues).toEqual(['countdown']);
    expect(countdownFrom(counting(SPS * 1.5), setup)).toBeCloseTo(1.5, 9);
    expect(countdownFrom(racing(10), setup)).toBeNull();
  });

  it('chimes once a lap, none at the start, and plays the finish jingle in place of the last lap s chime', () => {
    const states: RaceState[] = [racing(10), racing(11)];
    for (let clock = 3600; clock < 3610; clock++) states.push(racing(clock, 1));
    for (let clock = 7200; clock < 7210; clock++) states.push(racing(clock, 2));
    for (let clock = 10800; clock < 10810; clock++) states.push(finished(10800, 3));
    expect(heardOver(states)).toEqual(['lap', 'lap', 'finish']);
  });

  it('plays nothing for a race already under way when it is first heard (a page opened mid-race), only what changes after', () => {
    const memory = raceCues(NO_CUES, racing(5000, 1)).memory;
    expect(raceCues(NO_CUES, racing(5000, 1)).cues).toEqual([]);
    expect(heardOver([racing(5001, 1), racing(7200, 2)], memory)).toEqual(['lap']);
    expect(raceCues(NO_CUES, finished(10800, 3)).cues).toEqual([]);
  });

  it('starts afresh on a restart: the new countdown plays from its first light, with no stray chime or jingle', () => {
    const before = heardOver([racing(7300, 2), finished(10800, 3)]);
    expect(before).toEqual(['finish']);
    let memory = raceCues(NO_CUES, racing(7300, 2)).memory;
    memory = raceCues(memory, finished(10800, 3)).memory;
    expect(heardOver([counting(0), counting(1), counting(SPS)], memory)).toEqual(['countdown']);
  });

  it('plays nothing without a race (free driving, the title)', () => {
    expect(heardOver([null, null, null])).toEqual([]);
    let memory = raceCues(NO_CUES, racing(100, 1)).memory;
    memory = raceCues(memory, null).memory;
    expect(raceCues(memory, null).cues).toEqual([]);
  });
});

describe('cueNotes: what each cue made in code plays', () => {
  it('is only the lap s chime: the countdown and the finish are files (M6.4g), no menu blips (Tane, M6.4f)', () => {
    expect([...TONE_CUES]).toEqual(['lap']);
    expect(Object.keys(cfg.cues)).toEqual(['lap']);
  });

  it('is a few short notes, audible, and over within a second and a half', () => {
    for (const name of TONE_CUES) {
      const notes = cueNotes(name, cfg);
      expect(notes.length, name).toBeGreaterThan(0);
      for (const note of notes) {
        expect(note.pitch, name).toBeGreaterThanOrEqual(100);
        expect(note.pitch, name).toBeLessThanOrEqual(4000);
        expect(note.at, name).toBeGreaterThanOrEqual(0);
        expect(note.length, name).toBeGreaterThan(0);
        expect(note.at + note.length, name).toBeLessThanOrEqual(1.5);
        expect(note.gain, name).toBeGreaterThan(0);
        expect(note.gain, name).toBeLessThanOrEqual(1);
      }
    }
  });
});
