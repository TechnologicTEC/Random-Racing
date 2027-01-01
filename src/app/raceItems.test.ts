import { beforeAll, describe, expect, it } from 'vitest';
import { config } from '../config';
import { generateWorld, type WorldResult } from '../gen';
import { onRoad } from '../render/itemPlaces';
import { roadPoint } from '../sim/items/road';
import { createItemRules, startItems, stepItems, thingPlace, type ItemRules } from '../sim/items/rules';
import { EFFECT, type ItemKart, type ItemsState, type KartItems, type Thing } from '../sim/items/types';
import type { Vec3 } from '../sim/quat';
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
  const shownOf = (state: ItemsState, moment: number, karts: ItemKart[] = [itemKart()], drawnAt?: (Vec3 | null)[]) =>
    createItemsShown(world, rules, config.sim.progress)(state, moment, karts, drawnAt);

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

  it('gives each thing the road round it: how wide it is, for a Wave, and how it rises, for a Conch’s ring (M9.19)', () => {
    const things: Thing[] = [
      { id: 40, kind: 'wave', owner: 0, bornAt: 40, along: 600, off: 0, target: -1 },
      { id: 41, kind: 'conch', owner: 1, bornAt: 41, along: 0, off: 0, target: -1 },
    ];
    const karts = [itemKart(), itemKart({ along: 700, off: 2 })];
    const shown = shownOf({ ...startItems(rules, 2), clock: 60, things }, 60, karts).things;
    expect(shown.map(({ half }) => half)).toEqual(things.map((thing) => onRoad(world, thingPlace(thing, 60, karts, rules).along, 0).half));
    expect(shown[1]!.rise).toBe(onRoad(world, 700, 2).rise);
  });

  describe('beside karts drawn elsewhere than the rules last had them (M9.19)', () => {
    /** Kart 0 where the last step left it, and kart 1 in the rules 13 m on from where it is drawn, as one from the network is. */
    const karts = [itemKart({ along: 500, off: -2 }), itemKart({ along: 540, off: 3 })];
    /** 0.4 m over the road, as a kart is. */
    const over = (along: number, off: number): Vec3 => {
      const { position } = roadPoint(world, along, off);
      return { ...position, y: position.y + 0.4 };
    };
    const drawnAt = (): Vec3[] => [over(499.4, -2), over(527, 1)];
    const near = (a: Vec3, b: Vec3): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
    const thing = (over: Partial<Thing>): Thing => ({ id: 100, kind: 'conch', owner: 1, bornAt: 100, along: 540, off: 3, target: -1, ...over });
    const at = (one: Thing, moment: number, where: (Vec3 | null)[] | null = drawnAt()) => shownOf({ ...startItems(rules, 2), clock: Math.ceil(moment), things: [one] }, moment, karts, where ?? undefined).things[0]!;

    it('keeps a Conch’s blast on the kart that blew it as that kart is drawn', () => {
      expect(near(at(thing({}), 110.5).position, roadPoint(world, 527, 1).position)).toBeLessThan(0.05);
      expect(near(at(thing({ owner: 0 }), 110.5).position, roadPoint(world, 499.4, -2).position)).toBeLessThan(0.05);
    });

    it('flies a Parrot from its owner to its target as both are drawn', () => {
      const parrot = thing({ kind: 'parrot', owner: 0, target: 1 });
      expect(near(at(parrot, 100).position, roadPoint(world, 499.4, -2).position)).toBeLessThan(0.05);
      expect(near(at(parrot, 100 + rules.steps.flight / 2).position, roadPoint(world, (499.4 + 527) / 2, -0.5).position)).toBeLessThan(0.05);
      // Over its target until word comes of what it found.
      expect(near(at(parrot, 100 + rules.steps.flight + 5).position, roadPoint(world, 527, 1).position)).toBeLessThan(0.05);
    });

    it('goes by the rules for a kart that is not drawn, and for one drawn where they have it', () => {
      expect(near(at(thing({}), 110, [over(499.4, -2), null]).position, roadPoint(world, 540, 3).position)).toBe(0);
      expect(near(at(thing({}), 110, [over(500, -2), over(540, 3)]).position, roadPoint(world, 540, 3).position)).toBeLessThan(0.01);
    });

    it('leaves what goes by its launch and the clock alone where it is', () => {
      for (const kind of ['seaweed', 'coconut', 'crab', 'wave'] as const) {
        const one = thing({ kind, along: 560 });
        expect(at(one, 120).position, kind).toEqual(at(one, 120, null).position);
      }
    });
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

  it('counts an item a Parrot brought, once, beside the Parrot itself; and not one stolen from you again (M9.19)', () => {
    // By the rules themselves: kart 0 takes a Parrot, lets it go, and it brings kart 1's Gull. Looked at after every step.
    let state = startItems(rules, 2);
    const karts = [itemKart({ along: 100, place: 1 }), itemKart({ along: 60, place: 2 })];
    let times: Parameters<typeof countTaken>[0] = {};
    let theirs: Parameters<typeof countTaken>[0] = {};
    const to = (clock: number, press: boolean, heard: Parameters<typeof stepItems>[1]['heard'] = []): void => {
      const was = state.karts;
      state = stepItems(state, { clock, karts: [{ ...karts[0]!, press }, karts[1]!], judged: [true, true], heard }, rules).state;
      times = countTaken(times, was[0]!, state.karts[0]!);
      theirs = countTaken(theirs, was[1]!, state.karts[1]!);
    };
    const news = { type: 'take', id: 9999, along: 0, off: 0, other: -1 } as const;
    to(10, false, [{ ...news, kart: 0, clock: 10, item: 'parrot' }, { ...news, kart: 1, clock: 10, item: 'gull' }]);
    const landed = 10 + rules.steps.roll;
    for (let clock = 11; clock <= landed + rules.steps.flight + 5; clock++) to(clock, clock === landed + 1);
    expect(state.karts[0]).toMatchObject({ held: 'gull', used: 'parrot' });
    expect(state.karts[1]).toMatchObject({ held: null, robbedAt: landed + 1 + rules.steps.flight });
    expect(times).toEqual({ parrot: 1, gull: 1 });
    expect(theirs).toEqual({ gull: 1 });
  });

  it('counts the item a kart is first seen with (a page reloaded)', () => {
    expect(countTaken({}, null, kart({ held: 'gale', tookAt: 100 }))).toEqual({ gale: 1 });
    expect(countTaken({}, null, kart({}))).toEqual({});
  });
});
