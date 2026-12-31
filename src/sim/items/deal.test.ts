import { describe, expect, it } from 'vitest';
import { config } from '../../config';
import { bandOf, dealItem, type Band } from './deal';
import { ITEM_KINDS, type ItemKind } from './types';

const FAR = 1000;
const { deal, gale } = config.items;

/** The share of each item over many deals, in per cent: karts, boxes and moments as a race has them. */
function shares(band: Band, behindLeader: number, deals = 10_000): Record<ItemKind, number> {
  const counts = Object.fromEntries(ITEM_KINDS.map((kind) => [kind, 0])) as Record<ItemKind, number>;
  for (let i = 0; i < deals; i++) counts[dealItem(1234 + (i % 7), i % 8, i % 25, 200 + i * 3, band, behindLeader, config)]++;
  for (const kind of ITEM_KINDS) counts[kind] = (counts[kind] * 100) / deals;
  return counts;
}

describe('the band a kart is dealt from (M9.2)', () => {
  const bands = (count: number): Band[] => Array.from({ length: count }, (_, k) => bandOf(k + 1, count, config));

  it('is front for the first place, back for the last third, middle between', () => {
    expect(bands(8)).toEqual(['front', 'middle', 'middle', 'middle', 'middle', 'back', 'back', 'back']);
    expect(bands(6)).toEqual(['front', 'middle', 'middle', 'middle', 'back', 'back']);
    expect(bands(5)).toEqual(['front', 'middle', 'middle', 'back', 'back']);
    expect(bands(4)).toEqual(['front', 'middle', 'middle', 'back']);
    expect(bands(3)).toEqual(['front', 'middle', 'back']);
  });

  it('is front and back only in a race of two, and front alone in a race of one', () => {
    expect(bands(2)).toEqual(['front', 'back']);
    expect(bands(1)).toEqual(['front']);
  });
});

describe('the item dealt (M9.2)', () => {
  it("comes as often as its band's weights say, within 2 points over 10,000 deals", () => {
    for (const band of ['front', 'middle', 'back'] as const) {
      const got = shares(band, FAR);
      for (const kind of ITEM_KINDS) expect(Math.abs(got[kind] - deal[band][kind]), `${band}: ${kind} ${got[kind].toFixed(2)}%`).toBeLessThanOrEqual(2);
    }
  });

  it('is no Gale nearer the leader than its distance; its share goes to the others in proportion', () => {
    const near = shares('back', gale.behind - 0.01);
    expect(near.gale).toBe(0);
    const rest = 100 - deal.back.gale;
    for (const kind of ITEM_KINDS) if (kind !== 'gale') expect(Math.abs(near[kind] - (deal.back[kind] * 100) / rest), kind).toBeLessThanOrEqual(2);
    expect(shares('back', gale.behind).gale).toBeGreaterThan(30);
  });

  it('is the same for the same arguments, and turns on each of the seed, the kart, the box and the step', () => {
    const base = [77, 2, 11, 900] as const;
    expect(dealItem(...base, 'middle', 0, config)).toBe(dealItem(...base, 'middle', 0, config));
    for (let which = 0; which < 4; which++) {
      const seen = new Set<ItemKind>();
      for (let n = 0; n < 60; n++) {
        const args: [number, number, number, number] = [...base];
        args[which] = args[which]! + n;
        seen.add(dealItem(...args, 'middle', 0, config));
      }
      expect(seen.size, `argument ${which}`).toBe(5);
    }
  });

  it('is no likelier than chance to be the same for two karts at one box, or for one kart a step later', () => {
    // By chance the middle's weights give the same item twice in 25.5% of pairs: 0.35² + 0.3² + 0.15² + 0.1² + 0.1², over 1.
    const chance = ITEM_KINDS.reduce((sum, kind) => sum + (deal.middle[kind] / 100) ** 2, 0) * 100;
    let kart = 0;
    let step = 0;
    for (let i = 0; i < 10_000; i++) {
      const item = dealItem(5, 1, i % 30, i, 'middle', 0, config);
      if (item === dealItem(5, 2, i % 30, i, 'middle', 0, config)) kart++;
      if (item === dealItem(5, 1, i % 30, i + 1, 'middle', 0, config)) step++;
    }
    expect(Math.abs(kart / 100 - chance)).toBeLessThan(2);
    expect(Math.abs(step / 100 - chance)).toBeLessThan(2);
  });
});
