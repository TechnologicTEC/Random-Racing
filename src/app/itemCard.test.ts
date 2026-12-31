import { describe, expect, it } from 'vitest';
import { config } from '../config';
import { ITEM_KINDS, type KartItems } from '../sim/items/types';
import { HINT_TIMES, ITEM_HINTS, ITEM_ICONS, ITEM_NAMES, itemCard, type ItemCard } from './itemCard';

const SPS = config.sim.stepsPerSecond;
const { gust, gale, bubble, hit, gull } = config.items;

/** A kart with nothing held and nothing acting on it, but for what a test gives. */
const kart = (over: Partial<KartItems> = {}): KartItems => ({
  held: null,
  tookAt: -1, readyAt: -1, robbedAt: -1,
  usedAt: -1,
  used: null,
  gustUntil: -1,
  galeUntil: -1,
  bubbleUntil: -1,
  hitAt: -1,
  poppedAt: -1,
  safeUntil: -1,
  pressed: false,
  ...over,
});

/** The card at a step, with no gull coming and nothing taken before, unless given. */
const at = (items: KartItems, clock: number, gullIn: number | null = null, times: Parameters<typeof itemCard>[4] = {}): ItemCard => itemCard(items, clock, SPS, gullIn, times);

/** Everything the card says in words: what the page writes out, without the bars. */
const words = (card: ItemCard): string => JSON.stringify({ shown: card.shown, held: card.held, acting: card.acting.map((a) => a.name), alert: card.alert });

describe('the items’ names and pictures (M9.7)', () => {
  it('names the ten items', () => {
    expect(ITEM_KINDS.map((kind) => ITEM_NAMES[kind])).toEqual(['Gust', 'Seaweed', 'Bubble', 'Coconut', 'Gull', 'Gale', 'Crab', 'Conch', 'Parrot', 'Big Wave']);
  });

  it('gives each its own picture’s file', () => {
    expect(ITEM_ICONS).toMatchObject({ gust: 'wind-slap.svg', seaweed: 'algae.svg', bubble: 'bubbles.svg', coconut: 'coconuts.svg', gull: 'seagull.svg', gale: 'whirlwind.svg' });
  });

  it('says what each does in under 40 characters', () => {
    for (const kind of ITEM_KINDS) {
      expect(ITEM_HINTS[kind].length, kind).toBeGreaterThan(0);
      expect(ITEM_HINTS[kind].length, kind).toBeLessThan(40);
    }
    expect(new Set(Object.values(ITEM_HINTS)).size).toBe(ITEM_KINDS.length);
  });
});

describe('the item card (M9.7)', () => {
  it('is hidden when there is nothing to say', () => {
    expect(at(kart(), 500)).toEqual({ shown: false, held: null, acting: [], alert: '' });
    // Everything it had is long over.
    expect(at(kart({ tookAt: 10, usedAt: 20, used: 'gust', gustUntil: 140, galeUntil: 260, bubbleUntil: 500, hitAt: 60, poppedAt: 40, safeUntil: 240 }), 500).shown).toBe(false);
  });

  it('shows the item held: its picture, its name and the key that uses it', () => {
    for (const kind of ITEM_KINDS) {
      const card = at(kart({ held: kind, tookAt: 100 }), 100);
      expect(card.shown, kind).toBe(true);
      expect(card.held, kind).toEqual({ kind, icon: ITEM_ICONS[kind], name: ITEM_NAMES[kind], key: 'E', hint: ITEM_HINTS[kind] });
      expect(card.acting, kind).toEqual([]);
      expect(card.alert, kind).toBe('');
    }
  });

  it('says the controller’s button in place of the key when given it', () => {
    expect(itemCard(kart({ held: 'gust', tookAt: 100 }), 100, SPS, null, {}, 'LB').held!.key).toBe('LB');
  });

  it('says what an item does only the first times that item is taken, each item on its own', () => {
    const held = kart({ held: 'seaweed', tookAt: 100 });
    for (let times = 0; times <= HINT_TIMES; times++) expect(at(held, 100, null, { seaweed: times }).held!.hint, String(times)).toBe('Drops behind you');
    expect(at(held, 100, null, { seaweed: HINT_TIMES + 1 }).held!.hint).toBe('');
    expect(at(held, 100, null, { gust: HINT_TIMES + 1 }).held!.hint).toBe('Drops behind you');
  });

  it('shows a Gust, a Gale and a Bubble while they act, with the share of their time left', () => {
    const cases = [
      ['gust', 'gustUntil', gust.time],
      ['gale', 'galeUntil', gale.time],
      ['bubble', 'bubbleUntil', bubble.time],
    ] as const;
    for (const [kind, until, time] of cases) {
      const steps = Math.round(time * SPS);
      const items = kart({ used: kind, usedAt: 1000, [until]: 1000 + steps });
      expect(at(items, 1000).acting, kind).toEqual([{ kind, name: ITEM_NAMES[kind], left: 1 }]);
      expect(at(items, 1000 + steps / 2).acting[0]!.left, kind).toBeCloseTo(0.5, 12);
      expect(at(items, 1000 + steps - 1).acting[0]!.left, kind).toBeCloseTo(1 / steps, 12);
      // Up to, not including, its last step.
      expect(at(items, 1000 + steps), kind).toEqual({ shown: false, held: null, acting: [], alert: '' });
      // A use stamped a little ahead of this computer's clock: a full bar, never more.
      expect(at(items, 990).acting[0]!.left, kind).toBe(1);
    }
  });

  it('shows what acts beside the item held, and a Bubble under a push', () => {
    const card = at(kart({ held: 'gull', tookAt: 990, gustUntil: 1060, bubbleUntil: 1240 }), 1000);
    expect(card.held!.name).toBe('Gull');
    expect(card.acting.map((a) => a.kind)).toEqual(['gust', 'bubble']);
  });

  it('shows a Gale alone while a Gust used in it waits behind it, as the rules push', () => {
    const items = kart({ gustUntil: 1100, galeUntil: 1050 });
    expect(at(items, 1000).acting.map((a) => a.kind)).toEqual(['gale']);
    expect(at(items, 1050).acting.map((a) => a.kind)).toEqual(['gust']);
  });

  it('warns of a gull within its warning time, with nothing held too', () => {
    expect(at(kart(), 1000, gull.warn)).toEqual({ shown: true, held: null, acting: [], alert: 'Gull behind you!' });
    expect(at(kart(), 1000, 0).alert).toBe('Gull behind you!');
    expect(at(kart(), 1000, gull.warn + 0.01).shown).toBe(false);
    expect(at(kart({ held: 'bubble', tookAt: 900 }), 1000, 1)).toMatchObject({ held: { name: 'Bubble' }, alert: 'Gull behind you!' });
  });

  it('says Hit! while spun out, before anything of a gull, and no longer', () => {
    const steps = Math.round(hit.time * SPS);
    const items = kart({ hitAt: 1000, safeUntil: 1000 + steps + hit.safe * SPS });
    expect(at(items, 1000)).toEqual({ shown: true, held: null, acting: [], alert: 'Hit!' });
    expect(at(items, 1000, 1).alert).toBe('Hit!');
    expect(at(items, 1000 + steps - 1).alert).toBe('Hit!');
    expect(at(items, 1000 + steps).shown).toBe(false);
    // Never hit, at the race's first steps.
    expect(at(kart(), 0).alert).toBe('');
    // What it holds is kept through a hit.
    expect(at({ ...items, held: 'gust', tookAt: 900 }, 1000).held!.name).toBe('Gust');
  });

  it('changes its words only when something happens: a Bubble held, used and run out is three cards', () => {
    const steps = Math.round(bubble.time * SPS);
    const seen: string[] = [];
    for (let clock = 0; clock <= 200 + steps; clock++) {
      const items = clock < 100 ? kart({ held: 'bubble', tookAt: 0 }) : kart({ tookAt: 0, usedAt: 100, used: 'bubble', bubbleUntil: 100 + steps });
      const now = words(at(items, clock));
      if (now !== seen[seen.length - 1]) seen.push(now);
    }
    expect(seen).toHaveLength(3);
  });

  it('never changes the kart given', () => {
    const items = kart({ held: 'gust', tookAt: 5, bubbleUntil: 300, hitAt: 90 });
    const before = structuredClone(items);
    at(items, 100, 1, { gust: 1 });
    expect(items).toEqual(before);
  });
});
