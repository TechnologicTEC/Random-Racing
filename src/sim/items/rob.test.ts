import { describe, expect, it } from 'vitest';
import { robTarget } from './rob';
import type { ItemKart, ItemKind, KartItems } from './types';

const CLOCK = 1000;
/** Karts in the order of their places, 1 the leader, each with what it holds. */
const race = (held: (ItemKind | null)[], over: Record<number, Partial<ItemKart>> = {}, ready: Record<number, number> = {}): [ItemKart[], KartItems[]] => [
  held.map((_, k) => ({ along: 0, off: 0, speed: 40, place: k + 1, metres: 1000 - k * 20, racing: true, away: false, press: false, ...over[k] })),
  held.map((item, k) => ({ held: item, tookAt: 1, readyAt: ready[k] ?? 121, robbedAt: -1, usedAt: -1, used: null, gustUntil: -1, galeUntil: -1, bubbleUntil: -1, hitAt: -1, poppedAt: -1, safeUntil: -1, pressed: false })),
];

describe('who a Parrot robs (M9.13)', () => {
  it('is the nearest kart ahead that holds an item', () => {
    expect(robTarget(3, ...race(['gust', 'gull', null, 'parrot', 'gale']), CLOCK)).toBe(1);
    expect(robTarget(4, ...race(['gust', 'gull', null, 'parrot', 'parrot']), CLOCK)).toBe(1);
  });

  it('is the nearest behind for the leader', () => {
    expect(robTarget(0, ...race(['parrot', null, 'gull', 'gale']), CLOCK)).toBe(2);
  });

  it('is behind too when every kart ahead has finished or gone', () => {
    expect(robTarget(2, ...race(['gust', 'gull', 'parrot', 'gale'], { 0: { racing: false }, 1: { gone: true } }), CLOCK)).toBe(3);
  });

  it('is none when nobody that way holds one, whoever does the other way', () => {
    expect(robTarget(1, ...race([null, 'parrot', 'gale']), CLOCK)).toBe(-1);
    expect(robTarget(0, ...race(['parrot', null, null]), CLOCK)).toBe(-1);
  });

  it('is a kart that holds a Parrot only when nobody that way holds anything else: two with a Parrot each would be stuck', () => {
    expect(robTarget(0, ...race(['parrot', 'parrot']), CLOCK)).toBe(1);
    expect(robTarget(1, ...race(['parrot', 'parrot']), CLOCK)).toBe(0);
    expect(robTarget(3, ...race(['gust', 'parrot', 'parrot', 'parrot']), CLOCK)).toBe(0);
    expect(robTarget(3, ...race([null, 'parrot', 'parrot', 'parrot']), CLOCK)).toBe(2);
    expect(robTarget(1, ...race(['parrot', 'parrot'], {}, { 0: CLOCK + 1 }), CLOCK)).toBe(-1);
  });

  it('is not a kart whose item still rolls, and passes over one that holds a Parrot for one with another item', () => {
    expect(robTarget(2, ...race(['gust', 'gull', 'parrot'], {}, { 1: CLOCK + 1 }), CLOCK)).toBe(0);
    expect(robTarget(2, ...race(['gust', 'gull', 'parrot'], {}, { 1: CLOCK }), CLOCK)).toBe(1);
    expect(robTarget(2, ...race(['gust', 'parrot', 'parrot']), CLOCK)).toBe(0);
  });

  it('goes by place, not by the order of the field', () => {
    const [karts, items] = race(['gust', 'gull', 'parrot'], { 0: { place: 2 }, 1: { place: 1 } });
    expect(robTarget(2, karts, items, CLOCK)).toBe(0);
  });
});
