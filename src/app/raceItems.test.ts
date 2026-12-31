import { beforeAll, describe, expect, it } from 'vitest';
import { config } from '../config';
import { generateWorld, type WorldResult } from '../gen';
import { onRoad } from '../render/itemPlaces';
import { createItemRules, startItems, thingPlace, type ItemRules } from '../sim/items/rules';
import { EFFECT, type ItemKart, type ItemsState, type KartItems, type Thing } from '../sim/items/types';
import { askedItemSeed, countTaken, createItemsShown, drawItemSeed, kartItemLook, networkItemLook } from './raceItems';

let world: WorldResult;
let rules: ItemRules;
beforeAll(() => {
  world = generateWorld(7, config);
  rules = createItemRules(world, config, 7);
}, 60_000);

const look = config.render.items;
const none: KartItems = { held: null, tookAt: -1, readyAt: -1, robbedAt: -1, usedAt: -1, used: null, gustUntil: -1, galeUntil: -1, bubbleUntil: -1, hitAt: -1, poppedAt: -1, safeUntil: -1, pressed: false };
const itemKart = (over: Partial<ItemKart> = {}): ItemKart => ({ along: 500, off: 0, speed: 40, place: 1, metres: 500, racing: true, away: false, press: false, ...over });

describe('the items’ seed (M9.9)', () => {
  it('is what itemseed= asks for, a whole number the rules can hash, or none', () => {
    const asked = (query: string) => askedItemSeed(new URLSearchParams(query));
    expect(asked('itemseed=7')).toBe(7);
    expect(asked('itemseed=0')).toBe(0);
    expect(asked('itemseed=4294967295')).toBe(4294967295);
    for (const bad of ['', 'itemseed=', 'itemseed=-1', 'itemseed=1.5', 'itemseed=x', 'itemseed=4294967296']) expect(asked(bad), bad).toBeNull();
  });

  it('is drawn over the whole range otherwise', () => {
    expect(drawItemSeed(() => 0)).toBe(0);
    expect(drawItemSeed(() => 0.5)).toBe(2147483648);
    expect(drawItemSeed(() => 1 - 2 ** -53)).toBe(4294967295);
  });
});

describe('the items a race shows (M9.9)', () => {
  const shownOf = (state: ItemsState, moment: number, karts: ItemKart[] = [itemKart()]) => createItemsShown(world, rules)(state, moment, karts);

  it('stands every box on the road where the rules have it, there for good at the start', () => {
    const shown = shownOf(startItems(rules, 1), 0);
    expect(shown.boxes).toHaveLength(rules.boxes.length);
    shown.boxes.forEach((box, k) => {
      const { position, normal } = onRoad(world, rules.boxes[k]!.along, rules.boxes[k]!.off);
      expect(box.position).toEqual(position);
      expect(box.normal).toEqual(normal);
      expect(box.up).toBe(true);
      // Not growing out of the road in the countdown.
      expect(box.since).toBeGreaterThan(look.box.grow);
    });
    expect(shown.things).toEqual([]);
    expect(shown.moment).toBe(0);
  });

  it('says how long a taken box has been gone, and how long one has been back', () => {
    const state = { ...startItems(rules, 1), clock: 1000 };
    // Taken at step 990; and one taken long before, back since step 980.
    state.boxes = state.boxes.map((box, k) => (k === 0 ? { backAt: 990 + rules.steps.back } : k === 1 ? { backAt: 980 } : box));
    const { boxes } = shownOf(state, 1000);
    expect(boxes[0]).toMatchObject({ up: false, since: 10 });
    expect(boxes[1]).toMatchObject({ up: true, since: 20 });
    // Drawn part way between two steps, before the step it was taken: not yet gone at all.
    expect(shownOf(state, 989.5).boxes[0]).toMatchObject({ up: false, since: 0 });
  });

  it('puts each thing where the rules have it at the moment drawn, on the road, named by its owner and number', () => {
    const coconut: Thing = { id: 40, kind: 'coconut', owner: 2, bornAt: 40, along: 600, off: -2, target: -1 };
    const gull: Thing = { id: 50, kind: 'gull', owner: 1, bornAt: 50, along: 450, off: 3, target: 0 };
    const karts = [itemKart({ along: 560, off: -4 }), itemKart(), itemKart()];
    const state = { ...startItems(rules, 3), clock: 61, things: [coconut, gull] };
    const { things } = shownOf(state, 60.5, karts);
    expect(things.map(({ key, kind, age }) => ({ key, kind, age }))).toEqual([
      { key: '2:40', kind: 'coconut', age: 20.5 },
      { key: '1:50', kind: 'gull', age: 10.5 },
    ]);
    for (const [k, thing] of [coconut, gull].entries()) {
      const at = thingPlace(thing, 60.5, karts, rules);
      expect(things[k]).toMatchObject(onRoad(world, at.along, at.off));
    }
    // Used on the very step after the moment drawn: just let go.
    expect(shownOf({ ...state, clock: 40 }, 39.4, karts).things[0]!.age).toBe(0);
  });
});

describe('what the items do to how a kart looks (M9.9)', () => {
  const at = (over: Partial<KartItems>, moment: number) => kartItemLook({ ...none, ...over }, moment, rules, look);

  it('is nothing for a kart nothing acts on, so it is drawn as before there were items', () => {
    expect(at({}, 500)).toBeUndefined();
    expect(at({ held: 'gust', tookAt: 480, usedAt: 100, used: 'gale', galeUntil: 340, gustUntil: 120, hitAt: 100, poppedAt: 100 }, 500)).toBeUndefined();
  });

  it('turns through a hit from its step to the spin-out’s end, with the steps since for the stars', () => {
    const hit = { hitAt: 100, safeUntil: 100 + rules.steps.spin + rules.steps.safe };
    expect(at(hit, 100)).toMatchObject({ spin: 0, hitFor: 0 });
    expect(at(hit, 100 + rules.steps.spin / 4)).toMatchObject({ spin: 0.25, hitFor: rules.steps.spin / 4 });
    expect(at(hit, 100 + rules.steps.spin)).toBeUndefined();
    // Drawn just before the step it was hit on.
    expect(at(hit, 99.5)).toBeUndefined();
  });

  it('shows a Gust and a Gale while they push, the Gale alone while both run', () => {
    expect(at({ gustUntil: 120 }, 119.5)).toMatchObject({ gust: true, gale: false });
    expect(at({ gustUntil: 120 }, 120)).toBeUndefined();
    expect(at({ gustUntil: 120, galeUntil: 200 }, 110)).toMatchObject({ gust: false, gale: true });
  });

  it('grows a bubble as it goes up, whole while it lasts, and fades it over a moment when its time is up or it takes a hit', () => {
    const until = 1000;
    const from = until - rules.steps.bubble;
    expect(at({ bubbleUntil: until }, from + look.appear / 2)!.bubble).toBeCloseTo(0.5, 9);
    expect(at({ bubbleUntil: until }, from + look.appear)!.bubble).toBe(1);
    expect(at({ bubbleUntil: until }, until - 0.5)!.bubble).toBe(1);
    expect(at({ bubbleUntil: until }, until + look.box.pop / 2)!.bubble).toBeCloseTo(0.5, 9);
    expect(at({ bubbleUntil: until }, until + look.box.pop)).toBeUndefined();
    // The rules end a bubble that took a hit.
    expect(at({ bubbleUntil: -1, poppedAt: 700 }, 700)!.bubble).toBe(1);
    expect(at({ bubbleUntil: -1, poppedAt: 700 }, 700 + look.box.pop)).toBeUndefined();
    // One put up again straight after shows whole, whatever the last did.
    expect(at({ bubbleUntil: 702 + rules.steps.bubble, poppedAt: 700 }, 702 + look.appear)!.bubble).toBe(1);
  });
});

describe('what the items do to how a kart from the network looks (M9.11)', () => {
  const at = (over: Partial<KartItems>, effect: number, moment: number) => networkItemLook({ ...none, ...over }, effect, moment, rules, look);

  it('is nothing for a kart nothing acts on', () => {
    expect(at({}, 0, 500)).toBeUndefined();
    expect(at({ hitAt: 100, poppedAt: 100, gustUntil: 300 }, 0, 500)).toBeUndefined();
  });

  it('shows a Gust, a Gale and a Bubble by what its record says, though the news of them never came', () => {
    expect(at({}, EFFECT.gust, 500)).toEqual({ spin: 0, bubble: 0, gust: true, gale: false, hitFor: -1 });
    expect(at({}, EFFECT.gust | EFFECT.gale, 500)).toMatchObject({ gust: false, gale: true });
    expect(at({}, EFFECT.bubble, 500)).toMatchObject({ bubble: 1 });
  });

  it('shows none its record does not have, though the news that ended it never came', () => {
    expect(at({ gustUntil: 900, galeUntil: 900, bubbleUntil: 900 }, 0, 500)).toBeUndefined();
  });

  it('grows a bubble and fades it by the steps it is known to have gone up and popped', () => {
    const from = 500;
    const until = from + rules.steps.bubble;
    expect(at({ bubbleUntil: until }, EFFECT.bubble, from + look.appear / 2)!.bubble).toBeCloseTo(0.5, 9);
    expect(at({ bubbleUntil: until }, EFFECT.bubble, from + look.appear)!.bubble).toBe(1);
    // Popped at step 700, the kart still drawn from a moment before it, then after.
    expect(at({ poppedAt: 700 }, EFFECT.bubble, 698)!.bubble).toBe(1);
    expect(at({ poppedAt: 700 }, 0, 700 + look.box.pop / 2)!.bubble).toBeCloseTo(0.5, 9);
    expect(at({ poppedAt: 700 }, 0, 700 + look.box.pop)).toBeUndefined();
  });

  it('turns through a hit from the step it happened', () => {
    expect(at({ hitAt: 100 }, 0, 99)).toBeUndefined();
    expect(at({ hitAt: 100 }, EFFECT.spun, 100 + rules.steps.spin / 4)).toMatchObject({ spin: 0.25, hitFor: rules.steps.spin / 4 });
    expect(at({ hitAt: 100 }, 0, 100 + rules.steps.spin)).toBeUndefined();
  });
});

describe('how often you have taken each item (M9.9)', () => {
  const kart = (over: Partial<KartItems>): KartItems => ({ ...none, ...over });

  it('counts a box as your kart is seen to have taken it, whichever kart of the race is yours', () => {
    const times = countTaken({ gust: 1 }, kart({}), kart({ held: 'gust', tookAt: 100 }));
    expect(times).toEqual({ gust: 2 });
    expect(countTaken(times, kart({ usedAt: 120, used: 'gust', tookAt: 100 }), kart({ usedAt: 120, used: 'gust', tookAt: 200, held: 'gull' }))).toEqual({ gust: 2, gull: 1 });
    // Taken and used again before it was looked at.
    expect(countTaken(times, kart({}), kart({ tookAt: 100, usedAt: 102, used: 'bubble' }))).toEqual({ gust: 2, bubble: 1 });
  });

  it('counts nothing while nothing new is taken, nor one lost at the finish before it was seen', () => {
    const times = { gust: 1 };
    const holding = kart({ held: 'gust', tookAt: 100 });
    expect(countTaken(times, holding, holding)).toBe(times);
    expect(countTaken(times, holding, kart({ tookAt: 100, usedAt: 110, used: 'gust' }))).toBe(times);
    expect(countTaken(times, kart({ usedAt: 50, used: 'gull' }), kart({ tookAt: 100, usedAt: 50, used: 'gull' }))).toBe(times);
  });

  it('counts the item a kart is first seen with (a page reloaded)', () => {
    expect(countTaken({}, null, kart({ held: 'gale', tookAt: 100 }))).toEqual({ gale: 1 });
    expect(countTaken({}, null, kart({}))).toEqual({});
  });
});
