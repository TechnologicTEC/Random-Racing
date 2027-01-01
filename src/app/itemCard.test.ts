import { describe, expect, it } from 'vitest';
import { config } from '../config';
import { ITEM_KINDS, type ItemKind, type KartItems } from '../sim/items/types';
import { HINT_TIMES, ITEM_HINTS, ITEM_ICONS, ITEM_NAMES, itemCard, rollPicture, type ItemCard } from './itemCard';

const SPS = config.sim.stepsPerSecond;
const { gust, gale, bubble, hit, gull, wave } = config.items;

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
const words = (card: ItemCard): string => JSON.stringify({ shown: card.shown, rolling: card.rolling, held: card.held, acting: card.acting.map((a) => a.name), alert: card.alert });

describe('the items’ names and pictures (M9.7)', () => {
  it('names the ten items', () => {
    expect(ITEM_KINDS.map((kind) => ITEM_NAMES[kind])).toEqual(['Gust', 'Seaweed', 'Bubble', 'Coconut', 'Gull', 'Gale', 'Crab', 'Conch', 'Parrot', 'Big Wave']);
  });

  it('gives each its own picture’s file', () => {
    expect(ITEM_ICONS).toMatchObject({ gust: 'wind-slap.svg', seaweed: 'algae.svg', bubble: 'bubbles.svg', coconut: 'coconuts.svg', gull: 'seagull.svg', gale: 'whirlwind.svg' });
    // The four of M9.16, no two items sharing one.
    expect(ITEM_ICONS).toMatchObject({ crab: 'sad-crab.svg', conch: 'spiral-shell.svg', parrot: 'parrot-head.svg', wave: 'big-wave.svg' });
    expect(new Set(Object.values(ITEM_ICONS)).size).toBe(ITEM_KINDS.length);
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
    expect(at(kart(), 500)).toEqual({ shown: false, rolling: null, held: null, acting: [], alert: '' });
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
      expect(at(items, 1000 + steps), kind).toEqual({ shown: false, rolling: null, held: null, acting: [], alert: '' });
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
    expect(at(kart(), 1000, gull.warn)).toEqual({ shown: true, rolling: null, held: null, acting: [], alert: 'Gull behind you!' });
    expect(at(kart(), 1000, 0).alert).toBe('Gull behind you!');
    expect(at(kart(), 1000, gull.warn + 0.01).shown).toBe(false);
    expect(at(kart({ held: 'bubble', tookAt: 900 }), 1000, 1)).toMatchObject({ held: { name: 'Bubble' }, alert: 'Gull behind you!' });
  });

  it('says Hit! while spun out, before anything of a gull, and no longer', () => {
    const steps = Math.round(hit.time * SPS);
    const items = kart({ hitAt: 1000, safeUntil: 1000 + steps + hit.safe * SPS });
    expect(at(items, 1000)).toEqual({ shown: true, rolling: null, held: null, acting: [], alert: 'Hit!' });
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

/** What a box gave, taken at a step and rolling for `steps`. */
const rolled = (held: ItemKind, tookAt: number, steps = Math.round(config.items.roll * SPS)): KartItems => kart({ held, tookAt, readyAt: tookAt + steps });

/** Every picture of a roll, a step at a time from the box to the last step before it lands. */
const pictures = (items: KartItems): { kind: ItemKind; count: number }[] => Array.from({ length: items.readyAt - items.tookAt }, (_, k) => rollPicture(items, items.tookAt + k)!);

/** The pictures one after another, each once. */
const inTurn = (items: KartItems): ItemKind[] => pictures(items).flatMap(({ kind, count }, k, all) => (all[k - 1]?.count === count ? [] : [kind]));

/** Steps a box may be taken at: neighbours, and far into a race. */
const TAKEN = [0, 1, 2, 3, 59, 60, 61, 200, 201, 333, 1000, 4321, 9999, 10_000, 65_535, 65_536, 123_457];

describe('rollPicture: the pictures while an item rolls (M9.16)', () => {
  it('ends on the item dealt, whichever it is and whenever it was taken', () => {
    for (const kind of ITEM_KINDS) {
      for (const tookAt of TAKEN) {
        const items = rolled(kind, tookAt);
        expect(rollPicture(items, items.readyAt - 1)!.kind, `${kind} at ${tookAt}`).toBe(kind);
        expect(rollPicture(items, items.readyAt), `${kind} at ${tookAt}`).toBeNull();
      }
    }
  });

  it('goes through all ten, 14 to 20 pictures in the two seconds, never one twice in a row', () => {
    for (const kind of ITEM_KINDS) {
      for (const tookAt of TAKEN) {
        const turn = inTurn(rolled(kind, tookAt));
        expect(turn.length).toBeGreaterThanOrEqual(14);
        expect(turn.length).toBeLessThanOrEqual(20);
        expect(new Set(turn).size).toBe(ITEM_KINDS.length);
        turn.forEach((shown, k) => expect(shown, `${kind} at ${tookAt}, picture ${k}`).not.toBe(turn[k - 1]));
      }
    }
  });

  it('counts the pictures one by one from 1, each step its own whatever was asked before', () => {
    const items = rolled('gull', 777);
    const all = pictures(items);
    expect(all[0]!.count).toBe(1);
    for (let k = 1; k < all.length; k++) expect([0, 1]).toContain(all[k]!.count - all[k - 1]!.count);
    expect(rollPicture(items, 777 + 50)).toEqual(all[50]);
    expect(rollPicture(items, 777 + 10)).toEqual(all[10]);
  });

  it('is quick at first and slows: no picture shorter than the one before by more than a step, the last at least three times the first', () => {
    const lengths: number[] = [];
    for (const { count } of pictures(rolled('wave', 500))) lengths[count - 1] = (lengths[count - 1] ?? 0) + 1;
    for (let k = 1; k < lengths.length; k++) expect(lengths[k]!, String(k)).toBeGreaterThanOrEqual(lengths[k - 1]! - 1);
    // Long enough for the eye, short enough that landing does not keep it waiting.
    expect(lengths[0]).toBeGreaterThanOrEqual(3);
    expect(lengths[0]).toBeLessThanOrEqual(6);
    expect(lengths.at(-1)).toBeGreaterThanOrEqual(3 * lengths[0]!);
    expect(lengths.at(-1)).toBeLessThanOrEqual(SPS / 2);
  });

  it('is not in the same order from box to box', () => {
    const orders = new Set(Array.from({ length: 100 }, (_, tookAt) => inTurn(rolled('gust', tookAt)).join()));
    expect(orders.size).toBeGreaterThan(95);
    // Nor does the first picture tell what is coming.
    const first = new Set(Array.from({ length: 100 }, (_, tookAt) => inTurn(rolled('gust', tookAt))[0]));
    expect(first.size).toBeGreaterThanOrEqual(8);
  });

  it('works for a roll of any length, one step too, and still ends on the item dealt', () => {
    for (const steps of [...Array.from({ length: 130 }, (_, k) => k + 1), 240, 600]) {
      const turn = inTurn(rolled('conch', 40, steps));
      expect(turn.at(-1), String(steps)).toBe('conch');
      turn.forEach((shown, k) => expect(shown, String(steps)).not.toBe(turn[k - 1]));
    }
  });

  it('is nothing when nothing rolls: an empty hand, one landed, one a Parrot brought, one from before the roll was', () => {
    expect(rollPicture(kart(), 100)).toBeNull();
    expect(rollPicture(kart({ tookAt: 90, readyAt: 210 }), 100)).toBeNull();
    expect(rollPicture(rolled('gust', 100), 220)).toBeNull();
    expect(rollPicture(rolled('gust', 100), 5000)).toBeNull();
    expect(rollPicture(kart({ held: 'gust', tookAt: 100, readyAt: 100 }), 100)).toBeNull();
    expect(rollPicture(kart({ held: 'gust', tookAt: 100 }), 100)).toBeNull();
  });

  it('shows the first picture for a box taken a little ahead of this clock (online)', () => {
    const items = rolled('gust', 100);
    expect(rollPicture(items, 97)).toEqual(rollPicture(items, 100));
  });
});

describe('the item card while an item rolls (M9.16)', () => {
  it('shows the picture alone: no name, key or hint gives the item away', () => {
    const items = rolled('gale', 300);
    for (let clock = 300; clock < items.readyAt; clock++) {
      const { kind, count } = rollPicture(items, clock)!;
      expect(at(items, clock)).toEqual({ shown: true, rolling: { icon: ITEM_ICONS[kind], count }, held: null, acting: [], alert: '' });
    }
  });

  it('shows the item held, as ever, from the step it lands', () => {
    const items = rolled('gale', 300);
    expect(at(items, items.readyAt)).toEqual({ shown: true, rolling: null, held: { kind: 'gale', icon: ITEM_ICONS.gale, name: 'Gale', key: 'E', hint: ITEM_HINTS.gale }, acting: [], alert: '' });
  });

  it('shows what a Parrot brought at once', () => {
    expect(at(kart({ held: 'gull', tookAt: 300, readyAt: 300 }), 300)).toMatchObject({ rolling: null, held: { name: 'Gull' } });
  });

  it('goes on saying what acts on the kart, and what comes, while it rolls', () => {
    const items = { ...rolled('gust', 300), bubbleUntil: 500 };
    expect(at(items, 310, 1)).toMatchObject({ rolling: { count: expect.any(Number) }, held: null, acting: [{ kind: 'bubble' }], alert: 'Gull behind you!' });
    expect(at({ ...items, hitAt: 305 }, 310).alert).toBe('Hit!');
  });
});

describe('the item card’s warning of a Wave (M9.16)', () => {
  const warned = (gullIn: number | null, waveIn: number | null, items = kart()): string => itemCard(items, 1000, SPS, gullIn, {}, 'E', config, waveIn).alert;

  it('warns of a Wave within its warning time', () => {
    expect(warned(null, wave.warn)).toBe('Wave behind you!');
    expect(warned(null, 0)).toBe('Wave behind you!');
    expect(warned(null, wave.warn + 0.01)).toBe('');
    expect(warned(null, null)).toBe('');
  });

  it('says the sooner of a Gull and a Wave', () => {
    expect(warned(1, 0.5)).toBe('Wave behind you!');
    expect(warned(0.5, 1)).toBe('Gull behind you!');
  });

  it('goes by each one’s own warning time: one not yet within its own does not hide the other', () => {
    const cfg = { items: { ...config.items, gull: { ...gull, warn: 1 }, wave: { ...wave, warn: 3 } } };
    expect(itemCard(kart(), 1000, SPS, 1.5, {}, 'E', cfg, 2.5).alert).toBe('Wave behind you!');
  });

  it('says Hit! before either', () => {
    expect(warned(1, 0.5, kart({ hitAt: 1000 }))).toBe('Hit!');
  });
});
