import { describe, expect, it } from 'vitest';
import source from './music.ts?raw';
import { musicFor } from './music';
import { MUSIC_TRACKS } from './soundFiles';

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
