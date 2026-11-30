import { describe, expect, it } from 'vitest';
import source from './music.ts?raw';
import { config } from '../config';
import { raceSteps, startRace, type RaceState } from '../sim/race';
import { musicChoice, musicFor, type MusicScene } from './music';
import { MUSIC_TRACKS, RESULTS_LOOP } from './soundFiles';

describe("musicFor: the island's track (M6.4h)", () => {
  it('is one of the six tracks Tane picked, the same every time for a seed', () => {
    expect(MUSIC_TRACKS).toHaveLength(6);
    for (const seed of [1, 7, 42, 48213, 4294967295]) {
      expect(MUSIC_TRACKS).toContain(musicFor(seed));
      expect(musicFor(seed)).toBe(musicFor(seed));
    }
  });

  it('uses every track over seeds 1 to 200, none more than twice its fair share', () => {
    const counts = new Map<string, number>();
    for (let seed = 1; seed <= 200; seed++) {
      const track = musicFor(seed).path;
      counts.set(track, (counts.get(track) ?? 0) + 1);
    }
    expect(counts.size).toBe(MUSIC_TRACKS.length);
    for (const count of counts.values()) expect(count).toBeLessThanOrEqual((2 * 200) / MUSIC_TRACKS.length);
  });

  it('is picked with the seeded generator on its own stream, never Math.random', () => {
    expect(source).not.toMatch(/Math\.random/);
    expect(source).toMatch(/createRng\(\s*seed\s*,\s*'music'\s*\)/);
  });
});

/**
 * What the music plays each frame (M6.4i, Tane after M6.4h): quieter than the effects, lowered under the countdown's
 * file, gone from the finish line, and the results loop on the results card.
 */
describe('musicChoice: the music for a frame (M6.4i)', () => {
  const sound = config.sound;
  const sps = config.sim.stepsPerSecond;
  const steps = raceSteps(config.sim.race, sps);
  const counting = startRace(steps);
  const racing = (seconds: number): RaceState => ({ ...counting, phase: 'racing', countdownLeft: 0, clock: Math.round(seconds * sps) });
  const scene = (over: Partial<MusicScene> = {}): MusicScene => ({ seed: 42, results: false, paused: false, race: null, stepsPerSecond: sps, ...over });
  const island = musicFor(42).path;

  it("plays the island's track at full behind the title and driving freely; nothing with no island", () => {
    expect(musicChoice(scene(), sound)).toEqual({ track: island, level: 1 });
    expect(musicChoice(scene({ seed: null }), sound)).toEqual({ track: null, level: 0 });
  });

  it('is lowered while the countdown plays and until its file has played out after "go", then back to full', () => {
    expect(counting.phase).toBe('countdown');
    expect(musicChoice(scene({ race: counting }), sound)).toEqual({ track: island, level: sound.countdownMusic });
    expect(musicChoice(scene({ race: { ...counting, countdownLeft: 1 } }), sound).level).toBe(sound.countdownMusic);
    expect(musicChoice(scene({ race: racing(0) }), sound).level).toBe(sound.countdownMusic);
    expect(musicChoice(scene({ race: racing(sound.countdownTail - 0.05) }), sound).level).toBe(sound.countdownMusic);
    expect(musicChoice(scene({ race: racing(sound.countdownTail + 0.05) }), sound)).toEqual({ track: island, level: 1 });
  });

  it('is quieter paused; paused in the countdown, the quieter of the two', () => {
    expect(musicChoice(scene({ paused: true, race: racing(30) }), sound)).toEqual({ track: island, level: sound.pausedMusic });
    const both = Math.min(sound.pausedMusic, sound.countdownMusic);
    expect(musicChoice(scene({ paused: true, race: counting }), sound).level).toBe(both);
  });

  it("stops the island's track at the finish line, racing or paused, and plays the results loop on the results card", () => {
    const finished: RaceState = { ...racing(90), phase: 'finished', finishedSteps: 1 };
    expect(musicChoice(scene({ race: finished }), sound)).toEqual({ track: null, level: 0 });
    expect(musicChoice(scene({ race: finished, paused: true }), sound)).toEqual({ track: null, level: 0 });
    expect(musicChoice(scene({ race: finished, results: true }), sound)).toEqual({ track: RESULTS_LOOP.path, level: 1 });
    expect(musicChoice(scene({ results: true }), sound)).toEqual({ track: RESULTS_LOOP.path, level: 1 });
  });

  it('is set quieter than the effects (Tane: "too loud compared to the drifting and boost sounds")', () => {
    expect(sound.music).toBeLessThan(sound.effects);
    expect(sound.countdownMusic).toBeLessThan(1);
    // The countdown's file runs on past "go" (its last beep at about 3 s of 4.25): the music waits for it.
    expect(sound.countdownTail).toBeGreaterThan(1);
  });
});
