import { describe, expect, it } from 'vitest';
import { config } from '../config';
import { RACER_COLOURS, KART } from './palette';
import { TAG_BACKING, contrast, tagInSight, tagLook, tagText } from './nameTags';

const range = config.online.tagRange;
const tags = config.render.online.tags;
const { fullWithin, smallest, fade } = tags;

describe('a name tag by distance (M8.7b)', () => {
  it('is shown whole near the camera', () => {
    for (const distance of [0, 3, fullWithin]) expect(tagLook(distance, range, tags)).toEqual({ shown: true, scale: 1, opacity: 1 });
  });

  it('shrinks with distance, never below its smallest, and never grows', () => {
    let last = 1;
    for (let distance = fullWithin; distance < range; distance += 0.5) {
      const { scale } = tagLook(distance, range, tags);
      expect(scale).toBeLessThanOrEqual(last);
      expect(scale).toBeGreaterThanOrEqual(smallest);
      last = scale;
    }
    expect(tagLook(40, range, tags).scale).toBeLessThan(0.85);
    expect(tagLook(40, range, tags).scale).toBeGreaterThan(smallest);
  });

  it('fades out over its last metres, so it never pops in or out', () => {
    expect(tagLook(range - fade - 1, range, tags).opacity).toBe(1);
    expect(tagLook(range - fade / 2, range, tags).opacity).toBeCloseTo(0.5, 6);
    expect(tagLook(range - 0.01, range, tags).opacity).toBeLessThan(0.01);
  });

  it(`is hidden beyond online.tagRange (${range} m)`, () => {
    for (const distance of [range, range + 0.01, 200, Infinity]) expect(tagLook(distance, range, tags).shown).toBe(false);
    expect(tagLook(range - 1, range, tags).shown).toBe(true);
  });

  it('is hidden for a distance that is not a number', () => {
    expect(tagLook(Number.NaN, range, tags).shown).toBe(false);
  });
});

describe('a name tag behind the ground (M8.7b)', () => {
  const flat = () => 0;
  const kart = { x: 60, y: 0.56, z: 0 };
  const eye = { x: 0, y: 3, z: 0 };

  it('is seen over flat ground', () => {
    expect(tagInSight(eye, kart, flat, tags)).toBe(true);
  });

  it('is hidden by a hill between the camera and the kart', () => {
    const hill = (x: number) => (x > 25 && x < 35 ? 6 : 0);
    expect(tagInSight(eye, kart, hill, tags)).toBe(false);
  });

  it('is hidden by a crest the kart has gone over', () => {
    // The road climbs to a crest at 40 m and drops 4 m behind it, where the kart is.
    const crest = (x: number) => (x < 40 ? x * 0.1 : 4 - (x - 40) * 0.4);
    const over = { x: 60, y: crest(60) + 0.56, z: 0 };
    expect(tagInSight({ x: 0, y: 3, z: 0 }, over, crest, tags)).toBe(false);
  });

  it('is seen with a hill beyond the kart, or a bank beside the line of sight', () => {
    const beyond = (x: number) => (x > 65 ? 30 : 0);
    expect(tagInSight(eye, kart, beyond, tags)).toBe(true);
    const bank = (_x: number, z: number) => (Math.abs(z) > 5 ? 20 : 0);
    expect(tagInSight(eye, kart, bank, tags)).toBe(true);
  });

  it('is seen over the ground right round the kart, which the road is cut or banked into', () => {
    // A bank: the ground stands 2 m above the road from 2 m behind the kart, where the line of sight comes down to it.
    const bank = (x: number) => (x > 58 ? 2 : 0);
    expect(tagInSight(eye, kart, bank, tags)).toBe(true);
    // The ground's 3 m grid round the road a little above it, all the way along.
    const rough = (x: number) => (x > 50 ? 0.5 : 0);
    expect(tagInSight(eye, kart, rough, tags)).toBe(true);
  });

  it('is seen when the camera is right by the kart', () => {
    expect(tagInSight({ x: 59, y: 2, z: 0 }, kart, () => 5, tags)).toBe(true);
  });
});

describe('a name tag’s colour (M8.7b)', () => {
  it('is the kart’s own colour where that reads on the dark backing', () => {
    expect(tagText(KART.body)).toBe('rgb(250, 184, 31)');
  });

  it('is the kart’s colour lightened just enough to read where it is dark, keeping its hue', () => {
    const blue = RACER_COLOURS[1]!;
    const text = tagText(blue);
    const [r, g, b] = text.match(/\d+/g)!.map(Number) as [number, number, number];
    expect(b).toBeGreaterThan(r);
    expect(b).toBeGreaterThan(g);
    expect(r).toBeGreaterThan(Math.round(blue[0] * 255));
  });

  it('reads on its backing for every slot’s colour', () => {
    for (const colour of [KART.body, ...RACER_COLOURS]) {
      const [r, g, b] = tagText(colour).match(/\d+/g)!.map(Number) as [number, number, number];
      expect(contrast([r / 255, g / 255, b / 255], TAG_BACKING)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it('stands over the kart’s helmet', () => {
    expect(tags.lift).toBeGreaterThan(0.6);
    expect(tags.lift).toBeLessThan(2);
  });
});
