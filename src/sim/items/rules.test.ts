import { describe, expect, it } from 'vitest';
import { config } from '../../config';
import { createHasher } from '../../core/hash';
import { createRng } from '../../core/rng';
import { bandOf, dealItem } from './deal';
import type { RoadWorld } from './road';
import type { RowsWorld } from './rows';
import { createItemRules, effectOf, gullArrives, hashItems, startItems, stepItems, thingPlace, waveArrives } from './rules';
import { EFFECT, ITEM_KINDS, type ItemKart, type ItemKind, type ItemNews, type ItemsState, type ItemStep, type KartAid, type Thing } from './types';

/**
 * The power-ups' rules (M9.2), a test a rule, on a made-up lap: 2,000 m, straight, 20 m wide but for 100 m of it 24 m
 * wide. Karts are plain numbers here, moved along at the speed they say they have, as the rules are told of real ones.
 */
const LENGTH = 2000;
const WIDE = 700;
const SEED = 99;
const items = config.items;
const STEP = 1 / config.sim.stepsPerSecond;
const steps = (seconds: number): number => Math.round(seconds * config.sim.stepsPerSecond);

const world = (() => {
  const count = LENGTH / 2;
  const line = { count, spacing: 2, length: LENGTH, curvature: new Float64Array(count) };
  const width = Float64Array.from({ length: count }, (_, i) => (i * 2 >= WIDE && i * 2 < WIDE + 100 ? 24 : 20));
  const road = { width, cross: new Float64Array(count), lapGates: { samples: [200, 400, 600, 800] }, tunnels: { spans: [] } };
  return { track: { winnerIndex: 0, candidates: [{ line }] }, road } as unknown as RowsWorld & RoadWorld;
})();
const rules = createItemRules(world, config, SEED);
const wrap = (along: number): number => ((along % LENGTH) + LENGTH) % LENGTH;

/** A stretch of the lap of 300 m with no box on it, for everything that is not about boxes. */
const CLEAR = rules.boxes[0]!.along + 50;

type Placed = Partial<ItemKart>;
const kartAt = (over: Placed = {}): ItemKart => ({ along: CLEAR, off: 0, speed: 0, place: 1, metres: 0, racing: true, away: false, press: false, ...over });

interface StepOptions {
  heard?: ItemNews[];
  judged?: boolean[];
  /** How many steps the clock goes on by: 1 if not given. The karts move for all of them. */
  by?: number;
}

/** A race of made-up karts: `karts` may be changed between steps. */
function race(...placed: Placed[]) {
  const karts = placed.map((over, k) => kartAt({ place: k + 1, ...over }));
  const game = {
    karts,
    state: startItems(rules, karts.length),
    told: [] as ItemNews[],
    aids: [] as (KartAid | null)[],
    step({ heard = [], judged = karts.map(() => true), by = 1 }: StepOptions = {}): ItemStep {
      for (const kart of karts) kart.along = wrap(kart.along + kart.speed * STEP * by);
      const out = stepItems(game.state, { clock: game.state.clock + by, karts, judged, heard }, rules);
      game.state = out.state;
      game.aids = out.aids;
      game.told.push(...out.told);
      return out;
    },
    steps(count: number, each?: (step: number) => void): void {
      for (let i = 0; i < count; i++) {
        game.step();
        each?.(i);
      }
    },
    /** Puts an item in a kart's hand, the button up. */
    give(kart: number, held: ItemKind): void {
      game.state = { ...game.state, karts: game.state.karts.map((k, i) => (i === kart ? { ...k, held, pressed: false } : k)) };
    },
    /** Gives a kart an item and has it used on the next step. */
    use(kart: number, held: ItemKind): ItemStep {
      game.give(kart, held);
      karts[kart]!.press = true;
      const out = game.step();
      karts[kart]!.press = false;
      return out;
    },
    /** The steps until something of this type is told, up to `most`; -1 if it is not. The step it was told on is the last taken. */
    until(type: ItemNews['type'], most: number): number {
      for (let i = 1; i <= most; i++) if (game.step().told.some((news) => news.type === type)) return i;
      return -1;
    },
  };
  return game;
}
const typesOf = (told: readonly ItemNews[]): string[] => told.map((news) => news.type);
const hashOf = (state: ItemsState): string => {
  const hasher = createHasher();
  hashItems(hasher, state);
  return hasher.digest();
};
const news = (over: Partial<ItemNews> & Pick<ItemNews, 'type' | 'kart' | 'clock' | 'item'>): ItemNews => ({ id: 0, along: 0, off: 0, other: -1, ...over });

describe('boxes (M9.2)', () => {
  const box = 2;
  const spot = rules.boxes[box]!;

  it('stand on the rows placed for the island', () => {
    expect(rules.boxes.length).toBe(4 * items.rows.boxes.length);
    expect(spot.off).toBe(0);
  });

  it('give a kart that reaches one an item by its place, told to the others, and are back after their time', () => {
    const game = race({ along: spot.along, off: spot.off + items.rows.reach });
    const { told } = game.step();
    const item = dealItem(SEED, 0, box, 1, bandOf(1, 1, config), 0, config);
    expect(told).toEqual([news({ type: 'take', kart: 0, clock: 1, item, id: box })]);
    expect(game.state.karts[0]).toMatchObject({ held: item, tookAt: 1, readyAt: 1 + steps(items.roll) });
    expect(game.state.boxes[box]!.backAt).toBe(1 + steps(items.back));
    // Empty-handed again, and still there: nothing until the box is back.
    game.state.karts[0]!.held = null;
    expect(game.until('take', 1000)).toBe(steps(items.back));
  });

  it('deal by the band of the place and the distance behind the leader', () => {
    const seen = new Set<ItemKind>();
    for (let clock = 0; clock < 400; clock += 1) {
      const far = race({ along: 0, metres: 500 }, { along: 10, metres: 450 }, { along: spot.along, off: spot.off, metres: 500 - items.gale.behind });
      far.state = { ...far.state, clock };
      seen.add(far.step().state.karts[2]!.held!);
    }
    expect([...seen].sort()).toEqual(['gale', 'gull', 'gust', 'parrot', 'wave']);
    for (let clock = 0; clock < 400; clock += 1) {
      const near = race({ along: 0, metres: 500 }, { along: spot.along, off: spot.off, metres: 501 - items.gale.behind });
      near.state = { ...near.state, clock };
      expect(near.step().state.karts[1]!.held).not.toBe('gale');
    }
  });

  it('are not taken from beside, by a kart holding an item, by one waiting to be put back, or by one not racing', () => {
    for (const over of [{ off: spot.off + items.rows.reach + 0.01 }, { away: true }, { racing: false }]) {
      const game = race({ along: spot.along, off: spot.off, ...over });
      expect(game.step().told).toEqual([]);
      expect(game.state.boxes[box]!.backAt).toBeLessThanOrEqual(1);
    }
    const holding = race({ along: spot.along, off: spot.off });
    holding.give(0, 'bubble');
    expect(holding.step().told).toEqual([]);
    expect(holding.state.karts[0]!.held).toBe('bubble');
    expect(holding.state.boxes[box]!.backAt).toBeLessThanOrEqual(1);
  });

  it('give two karts that reach one on the same step an item each; a kart a step later finds it gone', () => {
    const same = race({ along: spot.along - 0.5, off: spot.off }, { along: spot.along + 0.5, off: spot.off });
    expect(typesOf(same.step().told)).toEqual(['take', 'take']);
    const after = race({ along: spot.along, off: spot.off }, { along: spot.along - 60, off: spot.off });
    after.step();
    after.karts[1]!.along = spot.along;
    expect(after.step().told).toEqual([]);
  });

  it('leave a kart its item when news comes late that another took the box just before, and are back by the later take', () => {
    const game = race({ along: spot.along, off: spot.off }, { along: 0 });
    game.state = { ...game.state, clock: 99 };
    game.step({ judged: [true, false] });
    const { held } = game.state.karts[0]!;
    game.step({ judged: [true, false], heard: [news({ type: 'take', kart: 1, clock: 97, item: 'gust', id: box })] });
    expect(game.state.karts[0]!.held).toBe(held);
    expect(game.state.karts[1]!.held).toBe('gust');
    expect(game.state.boxes[box]!.backAt).toBe(100 + steps(items.back));
  });

  it('are gone for a kart here once news has come that another took one', () => {
    const game = race({ along: spot.along - 60, off: spot.off }, { along: spot.along, off: spot.off });
    game.step({ judged: [true, false], heard: [news({ type: 'take', kart: 1, clock: 1, item: 'gull', id: box })] });
    game.karts[0]!.along = spot.along;
    expect(game.step({ judged: [true, false] }).told).toEqual([]);
  });

  it('are never driven through between two steps, however fast the kart and whichever way it goes', () => {
    for (const speed of [30, 53, 66, -66]) {
      for (let shift = 0; shift < 1.2; shift += 0.1) {
        const game = race({ along: spot.along - Math.sign(speed) * (10 + shift), off: spot.off, speed });
        expect(game.until('take', 30), `at ${speed} m/s, from ${shift}`).toBeGreaterThan(0);
      }
    }
  });

  it('give nothing on the step a kart finishes, which loses the item it held and all that acted on it', () => {
    const game = race({ along: spot.along - 1.5, off: spot.off, speed: 50 }, {});
    for (const kind of ['gust', 'gale', 'bubble'] as const) game.use(0, kind);
    game.state.karts[0]!.held = null;
    game.karts[0]!.along = spot.along;
    game.karts[0]!.racing = false;
    const { told, aids } = game.step();
    expect(told).toEqual([]);
    expect(aids[0]).toBeNull();
    expect(game.state.karts[0]).toMatchObject({ held: null, gustUntil: -1, galeUntil: -1, bubbleUntil: -1, hitAt: -1, safeUntil: -1 });
    expect(effectOf(game.state.karts[0]!, game.state.clock, rules)).toBe(0);
    const holding = race({ racing: false });
    holding.give(0, 'gull');
    holding.step();
    expect(holding.state.karts[0]!.held).toBeNull();
  });
});

describe('the item button (M9.2)', () => {
  it('uses the item on the step it goes down, once', () => {
    const game = race({});
    game.give(0, 'gust');
    expect(game.step().told).toEqual([]);
    game.karts[0]!.press = true;
    expect(game.step().told).toEqual([news({ type: 'use', kart: 0, clock: 2, item: 'gust' })]);
    expect(game.state.karts[0]).toMatchObject({ held: null, used: 'gust', usedAt: 2 });
    game.state.karts[0]!.held = 'bubble';
    for (let i = 0; i < 30; i++) expect(game.step().told).toEqual([]);
    expect(game.state.karts[0]!.held).toBe('bubble');
  });

  it('uses nothing while held through "go", or while empty-handed, until it is let go and pressed again', () => {
    const game = race({ racing: false, press: true });
    game.steps(5);
    game.karts[0]!.racing = true;
    game.step();
    game.state.karts[0]!.held = 'gust';
    game.steps(5);
    expect(game.told).toEqual([]);
    game.karts[0]!.press = false;
    game.step();
    game.karts[0]!.press = true;
    expect(typesOf(game.step().told)).toEqual(['use']);
    // Held down while a box is driven through: the item taken stays.
    const spot = rules.boxes[2]!;
    const taking = race({ along: spot.along, off: spot.off, press: true });
    taking.steps(5);
    expect(typesOf(taking.told)).toEqual(['take']);
    expect(taking.state.karts[0]!.held).not.toBeNull();
  });

  it('frees the hand for a box reached on the very same step', () => {
    const spot = rules.boxes[2]!;
    const game = race({ along: spot.along, off: spot.off });
    expect(typesOf(game.use(0, 'bubble').told)).toEqual(['use', 'take']);
    expect(game.state.karts[0]!.held).not.toBeNull();
    expect(game.state.karts[0]).toMatchObject({ used: 'bubble', usedAt: 1, tookAt: 1 });
  });

  it('does nothing for a kart driven on another computer', () => {
    const game = race({});
    game.give(0, 'gust');
    game.karts[0]!.press = true;
    expect(game.step({ judged: [false] })).toMatchObject({ told: [], aids: [null] });
    expect(game.state.karts[0]!.held).toBe('gust');
  });
});

describe('Gust and Gale (M9.2)', () => {
  const push = (kind: 'gust' | 'gale') => ({ top: items[kind].top, accel: items[kind].accel, anyGround: kind === 'gale' });
  /** A Gale's end: a push to the kart's own top speed and no more, which holds it to the road while it slows (M9.3). */
  const settling = { top: 1, accel: items.gale.settle.accel, anyGround: false };

  it('push their kart for their time, a Gale on any ground', () => {
    for (const kind of ['gust', 'gale'] as const) {
      const game = race({}, {});
      const aids = [game.use(0, kind).aids];
      for (let i = 0; i < 400; i++) aids.push(game.step().aids);
      const pushed = aids.map(([aid]) => aid);
      const time = steps(items[kind].time);
      expect(pushed.slice(0, time)).toEqual(new Array(time).fill({ push: push(kind), slow: null, hit: false }));
      const after = kind === 'gale' ? steps(items.gale.settle.time) : 0;
      expect(pushed.slice(time, time + after)).toEqual(new Array(after).fill({ push: settling, slow: null, hit: false }));
      expect(pushed.slice(time + after).every((aid) => aid === null)).toBe(true);
      expect(aids.every(([, other]) => other === null)).toBe(true);
    }
  });

  it('a Gust used during a Gale leaves the Gale whole, and pushes on after it if it is longer', () => {
    const game = race({});
    game.use(0, 'gale');
    game.steps(9);
    game.use(0, 'gust');
    expect(game.aids[0]!.push).toEqual(push('gale'));
    const left = steps(items.gale.time) - 11;
    game.steps(left);
    expect(game.aids[0]!.push).toEqual(push('gale'));
    game.step();
    // The Gust ran out within the Gale: what is left is the Gale's end.
    expect(game.aids[0]!.push).toEqual(settling);
    const late = race({});
    late.use(0, 'gale');
    late.steps(steps(items.gale.time) - 10);
    late.use(0, 'gust');
    late.steps(20);
    expect(late.aids[0]!.push).toEqual(push('gust'));
  });

  it('a Gale does not go on settling once its kart is hit or has finished, nor before any was used', () => {
    const none = race({});
    expect(none.step().aids[0]).toBeNull();
    const game = race({});
    game.use(0, 'gale');
    game.steps(steps(items.gale.time));
    expect(game.aids[0]!.push).toEqual(settling);
    const hit = game.step({ heard: [news({ type: 'hit', kart: 0, clock: game.state.clock, item: 'seaweed', id: 5, other: 0 })] });
    expect(hit.aids[0]).toMatchObject({ push: null, slow: { to: items.hit.to } });
    const done = race({});
    done.use(0, 'gale');
    done.steps(steps(items.gale.time));
    done.karts[0]!.racing = false;
    expect(done.step().aids[0]).toBeNull();
  });
});

describe('Seaweed (M9.2)', () => {
  const { drop, reach, arm, time } = items.seaweed;

  it("is left behind its kart, round the start line too, and held to the road's edges", () => {
    const laid = (over: Placed): Thing => {
      const game = race(over);
      game.use(0, 'seaweed');
      return game.state.things[0]!;
    };
    expect(laid({ along: CLEAR, off: 2.5 })).toEqual({ id: 1, kind: 'seaweed', owner: 0, bornAt: 1, along: CLEAR - drop, off: 2.5, target: -1 });
    expect(laid({ along: 1 }).along).toBeCloseTo(LENGTH + 1 - drop, 3);
    expect(laid({ off: 17 }).off).toBe(10);
    expect(laid({ off: -17 }).off).toBe(-10);
    expect(laid({ along: WIDE + 50, off: 17 }).off).toBe(12);
  });

  it('hits the first kart over it and is gone; one driving by is not hit', () => {
    const game = race({ along: CLEAR + 30 }, { along: CLEAR, speed: 50, off: reach }, { along: CLEAR - 5, speed: 50 });
    game.use(0, 'seaweed');
    game.steps(60);
    expect(game.told.slice(1)).toMatchObject([{ type: 'hit', kart: 1, item: 'seaweed', id: 1, other: 0 }]);
    expect(game.state.things).toEqual([]);
    const by = race({ along: CLEAR + 30 }, { along: CLEAR, speed: 50, off: reach + 0.01 });
    by.use(0, 'seaweed');
    by.steps(60);
    expect(typesOf(by.told)).toEqual(['use']);
    expect(by.state.things).toHaveLength(1);
  });

  it('hits the kart that left it only once it has armed', () => {
    const game = race({ along: CLEAR });
    game.use(0, 'seaweed');
    game.karts[0]!.along = CLEAR - drop;
    expect(game.until('hit', 200)).toBe(steps(arm) + 1);
  });

  it('is gone after its time', () => {
    const game = race({ along: CLEAR });
    game.use(0, 'seaweed');
    game.steps(steps(time) - 1);
    expect(game.state.things).toHaveLength(1);
    game.step();
    expect(game.state.things).toEqual([]);
  });

  it('is never driven over between two steps', () => {
    for (const speed of [25, 53, 66, -53]) {
      for (let shift = 0; shift < 1.2; shift += 0.1) {
        const game = race({ along: CLEAR + drop }, { along: CLEAR - Math.sign(speed) * (12 + shift), speed });
        game.use(0, 'seaweed');
        expect(game.until('hit', 60), `at ${speed} m/s, from ${shift}`).toBeGreaterThan(0);
      }
    }
  });
});

describe('Coconut (M9.2)', () => {
  const { speed, reach, time } = items.coconut;

  it('rolls along its lane from its launch and the clock alone, round the start line', () => {
    const game = race({ along: 1900, off: 3, speed: 50 }, { along: 1000 });
    game.use(0, 'coconut');
    const [thing] = game.state.things;
    const from = thing!.along;
    for (const after of [0, 1, 60, 200]) {
      const place = thingPlace(thing!, 1 + after, [], rules);
      expect(place.along).toBeCloseTo(wrap(from + speed * after * STEP), 6);
      expect(place.off).toBe(3);
    }
    game.steps(steps(time) - 1);
    expect(game.state.things).toHaveLength(1);
    game.step();
    expect(game.state.things).toEqual([]);
  });

  it('hits the first kart in its lane, not one beside it, and is gone', () => {
    const game = race({}, { along: CLEAR + 90 }, { along: CLEAR + 60, off: reach + 0.01 }, { along: CLEAR + 80, off: -reach });
    game.use(0, 'coconut');
    game.steps(120);
    expect(game.told.slice(1)).toMatchObject([{ type: 'hit', kart: 3, item: 'coconut', id: 1, other: 0 }]);
    // It meets a kart as its front comes to it: `reach` before its middle.
    expect((game.told[1]!.clock - 1) * STEP * speed).toBeGreaterThanOrEqual(80 - reach);
    expect((game.told[1]!.clock - 2) * STEP * speed).toBeLessThan(80 - reach);
    expect(game.state.things).toEqual([]);
  });

  it('hits the nearer of two karts it reaches on one step, whichever is listed first', () => {
    for (const [first, second, hit] of [[59, 59.5, 1], [59.5, 59, 2]] as const) {
      // 57.7 and 58.2 m to go until within reach, at 1.25 m a step: both on the 47th step.
      const game = race({}, { along: CLEAR + first }, { along: CLEAR + second });
      game.use(0, 'coconut');
      game.until('hit', 100);
      expect(game.told.at(-1)!.kart).toBe(hit);
    }
  });

  it('never hits the kart that let it go, even one just ahead of it', () => {
    const game = race({ along: CLEAR });
    game.use(0, 'coconut');
    game.karts[0]!.along = CLEAR + 40;
    game.steps(steps(time));
    expect(typesOf(game.told)).toEqual(['use']);
  });

  it('never passes through a kart between two steps: standing, fleeing, or coming the other way; across the start line too', () => {
    for (const at of [CLEAR, LENGTH - 20]) {
      for (const away of [0, 53, 66, -53]) {
        for (let shift = 0; shift < 1.3; shift += 0.1) {
          const game = race({ along: at }, { along: at + 25 + shift, speed: away });
          game.use(0, 'coconut');
          expect(game.until('hit', steps(time)), `at ${away} m/s, from ${at} + ${shift}`).toBeGreaterThan(0);
        }
      }
    }
  });
});

describe('Gull (M9.2)', () => {
  const { speed, time } = items.gull;

  it('flies to the kart one place ahead as it is let go, whatever its lane, over every other', () => {
    const game = race({ along: CLEAR + 150, off: -9, place: 1 }, { along: CLEAR + 100, off: 9, place: 2 }, { along: CLEAR + 50, place: 3 }, { along: CLEAR, place: 4 }, { along: CLEAR + 60, place: 5 });
    // The kart in second goes third just after: the gull keeps to the kart it was sent to.
    game.karts[2]!.place = 2;
    game.karts[1]!.place = 3;
    expect(game.use(3, 'gull').told).toEqual([news({ type: 'use', kart: 3, clock: 1, item: 'gull', id: 1, along: Math.fround(CLEAR), other: 1 })]);
    game.karts[2]!.place = 3;
    game.karts[1]!.place = 2;
    game.steps(120);
    expect(game.told.slice(1)).toMatchObject([{ type: 'hit', kart: 1, item: 'gull', id: 1, other: 3 }]);
    expect((game.told[1]!.clock - 1) * STEP * speed).toBeCloseTo(100, -1);
    expect(game.state.things).toEqual([]);
  });

  it('flies off when nobody is ahead, and when its target finishes', () => {
    const alone = race({ place: 1 }, { along: CLEAR + 30, place: 2 });
    alone.use(0, 'gull');
    expect(alone.state.things[0]!.target).toBe(-1);
    const finished = race({ along: CLEAR + 100, place: 1 }, { along: CLEAR, place: 2 });
    finished.use(1, 'gull');
    finished.steps(20);
    finished.karts[0]!.racing = false;
    for (const game of [alone, finished]) {
      game.steps(steps(time) - 1 - (game === finished ? 20 : 0));
      expect(game.state.things).toHaveLength(1);
      game.step();
      expect(game.state.things).toEqual([]);
      expect(typesOf(game.told)).toEqual(['use']);
    }
  });

  it('never passes its target between two steps, round the start line too', () => {
    for (const at of [CLEAR, LENGTH - 20]) {
      for (const fleeing of [0, 53, 66, -53]) {
        for (let shift = 0; shift < 1.4; shift += 0.1) {
          const game = race({ along: at + 30 + shift, speed: fleeing, place: 1 }, { along: at, place: 2 });
          game.use(1, 'gull');
          expect(game.until('hit', steps(time)), `at ${fleeing} m/s, from ${at} + ${shift}`).toBeGreaterThan(0);
        }
      }
    }
  });

  it('is drawn easing from its own lane to its target, smoothly, and there as it arrives', () => {
    const game = race({ along: CLEAR + 200, off: 8, speed: 40, place: 1 }, { along: CLEAR, off: -6, speed: 50, place: 2 });
    game.use(1, 'gull');
    const thing = game.state.things[0]!;
    let last = thingPlace(thing, game.state.clock, game.karts, rules);
    expect(last.off).toBeCloseTo(-6, 6);
    while (game.state.things.length > 0) {
      const now = thingPlace(thing, game.state.clock, game.karts, rules);
      expect(now.off).toBeGreaterThanOrEqual(last.off - 1e-9);
      expect(now.off - last.off).toBeLessThan(0.3);
      last = now;
      game.step();
    }
    expect(last.off).toBeGreaterThan(7.8);
    // With nobody to fly to it keeps its lane.
    expect(thingPlace({ ...thing, target: -1 }, 100, game.karts, rules).off).toBe(-6);
  });

  it('says when it arrives, for the warning: only to its target, and not once it cannot', () => {
    const game = race({ along: CLEAR + 200, speed: 40, place: 1 }, { along: CLEAR, speed: 50, place: 2 }, { along: CLEAR + 100, place: 3 });
    expect(gullArrives(game.state, 0, game.karts, rules)).toBeNull();
    game.use(1, 'gull');
    const said = gullArrives(game.state, 0, game.karts, rules)!;
    expect(gullArrives(game.state, 1, game.karts, rules)).toBeNull();
    expect(gullArrives(game.state, 2, game.karts, rules)).toBeNull();
    expect(Math.abs(game.until('hit', 600) * STEP - said)).toBeLessThan(0.05);
    expect(gullArrives(game.state, 0, game.karts, rules)).toBeNull();
    // Out of its reach: 8 s at 80 m/s against 66 leaves 112 m.
    const far = race({ along: CLEAR + 130, speed: 66, place: 1 }, { along: CLEAR, place: 2 });
    far.use(1, 'gull');
    expect(gullArrives(far.state, 0, far.karts, rules)).toBeNull();
    far.karts[0]!.speed = 40;
    expect(gullArrives(far.state, 0, far.karts, rules)).not.toBeNull();
    far.karts[0]!.racing = false;
    expect(gullArrives(far.state, 0, far.karts, rules)).toBeNull();
  });
});

describe('a hit, and what stops one (M9.2)', () => {
  /** A kart 40 m ahead of one that sends it a thing: a coconut, a gull, or seaweed it stands on. */
  function under(kind: 'seaweed' | 'coconut' | 'gull') {
    const game = race({ along: CLEAR + 40, place: 1 }, { along: kind === 'seaweed' ? CLEAR + 40 + items.seaweed.drop : CLEAR, place: 2 });
    return { game, send: () => game.use(1, kind) };
  }
  const KINDS = ['seaweed', 'coconut', 'gull'] as const;

  it('spins the kart out for its time, told of on the step of it alone, then nothing hits it until it has been safe', () => {
    const { game, send } = under('coconut');
    send();
    game.until('hit', 100);
    const at = game.state.clock;
    const slow = { to: items.hit.to, rate: items.hit.rate };
    expect(game.state.karts[0]).toMatchObject({ hitAt: at, safeUntil: at + steps(items.hit.time) + steps(items.hit.safe) });
    expect(game.aids[0]).toEqual({ push: null, slow, hit: true });
    expect(effectOf(game.state.karts[0]!, at, rules)).toBe(EFFECT.spun);
    for (let i = 1; i < steps(items.hit.time); i++) expect(game.step().aids[0]).toEqual({ push: null, slow, hit: false });
    expect(game.step().aids[0]).toBeNull();
    expect(effectOf(game.state.karts[0]!, game.state.clock, rules)).toBe(0);
    // Seaweed under it the whole while hits on the first step it is no longer safe.
    game.karts[1]!.along = CLEAR + 40 + items.seaweed.drop;
    game.use(1, 'seaweed');
    game.until('hit', 1000);
    expect(game.state.karts[0]!.hitAt).toBe(at + steps(items.hit.time) + steps(items.hit.safe));
  });

  it('ends a Gust', () => {
    const { game } = under('seaweed');
    game.give(0, 'gust');
    game.karts[0]!.press = true;
    game.use(1, 'seaweed');
    expect(game.aids[0]!.push).not.toBeNull();
    expect(game.step().aids[0]).toMatchObject({ push: null, hit: true });
    expect(game.state.karts[0]!.gustUntil).toBe(-1);
    game.steps(steps(items.hit.time));
    expect(game.aids[0]).toBeNull();
  });

  it('is taken by a Bubble, which pops: told as a pop, and the next one hits', () => {
    for (const kind of KINDS) {
      const { game, send } = under(kind);
      game.use(0, 'bubble');
      expect(effectOf(game.state.karts[0]!, game.state.clock, rules)).toBe(EFFECT.bubble);
      send();
      expect(game.until('pop', 100), kind).toBeGreaterThan(0);
      expect(game.told.at(-1)).toMatchObject({ type: 'pop', kart: 0, item: kind, other: 1 });
      expect(game.state.karts[0]).toMatchObject({ poppedAt: game.state.clock, bubbleUntil: -1, hitAt: -1 });
      expect(game.state.things).toEqual([]);
      expect(game.aids[0]).toBeNull();
      send();
      expect(game.until('hit', 100), kind).toBeGreaterThan(0);
    }
  });

  it('comes through once the Bubble has run out', () => {
    const { game, send } = under('seaweed');
    game.use(0, 'bubble');
    game.steps(steps(items.bubble.time) - 1);
    expect(effectOf(game.state.karts[0]!, game.state.clock, rules)).toBe(EFFECT.bubble);
    game.step();
    expect(effectOf(game.state.karts[0]!, game.state.clock, rules)).toBe(0);
    send();
    expect(game.until('hit', 10)).toBe(1);
    expect(game.state.karts[0]!.poppedAt).toBe(-1);
  });

  it('is stopped by a Gale, by being safe, and by waiting to be put back: seaweed and coconuts are left as they were, a gull is spent', () => {
    const shields: Array<[string, (game: ReturnType<typeof race>) => void]> = [
      ['gale', (game) => game.use(0, 'gale')],
      ['safe', (game) => (game.state.karts[0]!.safeUntil = 1000)],
      ['away', (game) => (game.karts[0]!.away = true)],
    ];
    for (const [name, shield] of shields) {
      for (const kind of KINDS) {
        const { game, send } = under(kind);
        shield(game);
        send();
        const before = game.told.length;
        game.steps(60);
        const told = game.told.slice(before);
        expect(typesOf(told), `${name}, ${kind}`).toEqual(kind === 'gull' ? ['block'] : []);
        expect(game.state.things.map((thing) => thing.kind), `${name}, ${kind}`).toEqual(kind === 'gull' ? [] : [kind]);
        expect(game.state.karts[0]).toMatchObject({ hitAt: -1, poppedAt: -1 });
      }
    }
  });

  it('leaves the Bubble of a kart in a Gale, safe or waiting to be put back when a gull is spent on it, the same on every computer', () => {
    for (const other of ['gale', 'safe', 'away'] as const) {
      const { game, send } = under('gull');
      game.use(0, 'bubble');
      if (other === 'gale') game.use(0, 'gale');
      else if (other === 'away') game.karts[0]!.away = true;
      else Object.assign(game.state.karts[0]!, { hitAt: 0, safeUntil: steps(items.hit.time) + steps(items.hit.safe) });
      send();
      const elsewhere = structuredClone(game.state);
      const { bubbleUntil } = game.state.karts[0]!;
      expect(game.until('block', 100), other).toBeGreaterThan(0);
      expect(game.state.karts[0], other).toMatchObject({ poppedAt: -1, bubbleUntil });
      expect(game.state.things).toEqual([]);
      // The other computer sees the kart as not away; the news alone decides.
      const karts = game.karts.map((kart) => ({ ...kart, away: false }));
      const heard = stepItems(elsewhere, { clock: game.state.clock, karts, judged: [false, false], heard: [game.told.at(-1)!] }, rules);
      expect(heard.state, other).toEqual(game.state);
    }
  });

  it('stops its kart using an item until it is over, and then only by a fresh press', () => {
    const { game, send } = under('coconut');
    send();
    game.until('hit', 100);
    game.give(0, 'gale');
    game.karts[0]!.press = true;
    // Pressed on the first step of the spin-out and held to past its end.
    for (let i = 0; i < steps(items.hit.time) + 10; i++) {
      expect(game.step().told).toEqual([]);
      expect(game.aids[0]?.push ?? null).toBeNull();
    }
    expect(game.state.karts[0]!.held).toBe('gale');
    game.karts[0]!.press = false;
    game.step();
    game.karts[0]!.press = true;
    expect(typesOf(game.step().told)).toEqual(['use']);
    // A press on the very step the spin-out ends counts, and one on the step before does not.
    for (const [early, told] of [[1, []], [0, ['use']]] as const) {
      const next = under('coconut');
      next.send();
      next.game.until('hit', 100);
      next.game.give(0, 'gust');
      next.game.steps(steps(items.hit.time) - 1 - early);
      next.game.karts[0]!.press = true;
      expect(typesOf(next.game.step().told)).toEqual(told);
    }
  });

  it('counts once when two things reach a kart on one step: the second is stopped as by any safe kart', () => {
    const game = race({ along: CLEAR, place: 1 }, { along: CLEAR + 3, place: 2 }, { along: CLEAR + 3, off: 1, place: 3 });
    game.give(1, 'seaweed');
    game.karts[1]!.press = true;
    game.use(2, 'seaweed');
    expect(game.state.things).toHaveLength(2);
    expect(typesOf(game.step().told)).toEqual(['hit']);
    expect(game.state.things).toHaveLength(1);
    expect(game.state.karts[0]!.hitAt).toBe(2);
  });

  it('is decided only for the karts judged here', () => {
    for (const kind of KINDS) {
      const { game, send } = under(kind);
      send();
      for (let i = 0; i < 60; i++) expect(game.step({ judged: [false, true] })).toMatchObject({ told: [], aids: [null, null] });
      expect(game.state.karts[0]!.hitAt).toBe(-1);
    }
  });
});

describe('the clock (M9.2)', () => {
  it('sweeps over a few steps taken at once, and judges nothing it skipped when it jumps further', () => {
    // A coconut 1.25 m a step: 30 m ahead it is reached about step 23.
    const after = (by: number) => {
      const game = race({}, { along: CLEAR + 30 });
      game.use(0, 'coconut');
      game.steps(21);
      game.step({ by });
      game.steps(20);
      return typesOf(game.told);
    };
    expect(after(1)).toEqual(['use', 'hit']);
    expect(after(5)).toEqual(['use', 'hit']);
    expect(after(40)).toEqual(['use']);
    // The same for a gull and a box.
    const gull = race({ along: CLEAR + 30, place: 1 }, { place: 2 });
    gull.use(1, 'gull');
    gull.step({ by: 60 });
    gull.steps(20);
    expect(typesOf(gull.told)).toEqual(['use']);
    const box = race({ along: rules.boxes[2]!.along - 20, speed: 50 });
    box.step({ by: 60 });
    expect(box.told).toEqual([]);
  });

  it('carries on after a jump: what ran out has, what is still on its way is where it should be', () => {
    const game = race({ along: CLEAR + 200, place: 1 }, { place: 2 });
    game.use(1, 'coconut');
    game.use(1, 'bubble');
    game.step({ by: 60 });
    expect(game.state.things).toHaveLength(1);
    expect(game.until('hit', 200)).toBeGreaterThan(0);
    expect(game.state.clock).toBe(1 + Math.ceil(((200 - items.coconut.reach) / items.coconut.speed) * 60));
    game.step({ by: 1000 });
    expect(game.state.things).toEqual([]);
    expect(game.aids).toEqual([null, null]);
  });

  it('takes no time when it stands still or is put back, but the news is still heard', () => {
    const game = race({}, { along: 0 });
    game.use(0, 'gust');
    game.give(0, 'bubble');
    game.karts[0]!.press = true;
    for (const by of [0, -3]) {
      const out = game.step({ by, heard: [news({ type: 'take', kart: 1, clock: 1, item: 'gull', id: 3 })] });
      expect(out.told).toEqual([]);
      expect(out.state.clock).toBe(1);
      expect(out.aids[0]!.push).not.toBeNull();
      expect(out.state.karts[1]!.held).toBe('gull');
    }
    // The press is not lost.
    expect(typesOf(game.step().told)).toEqual(['use']);
  });

  it('sweeps a thing first heard of late from its launch', () => {
    // Let go 30 m behind at step 1, heard of at step 40, when it is already 20 m past the kart.
    const game = race({ along: CLEAR + 30 }, { along: CLEAR });
    game.steps(39);
    const launch = news({ type: 'use', kart: 1, clock: 1, item: 'coconut', id: 1, along: CLEAR });
    expect(game.step({ judged: [true, false], heard: [launch] }).told).toMatchObject([{ type: 'hit', kart: 0, clock: 40, id: 1, other: 1 }]);
    // The same with a kart fleeing at 50 m/s: the gap when it was let go is worked back from its speed.
    const fleeing = race({ along: CLEAR + 10, speed: 50 }, { along: CLEAR });
    fleeing.steps(39);
    expect(typesOf(fleeing.step({ judged: [true, false], heard: [launch] }).told)).toEqual(['hit']);
    // And not when the clock jumped meanwhile: that was skipped.
    const skipped = race({ along: CLEAR + 30 }, { along: CLEAR });
    expect(skipped.step({ by: 40, judged: [true, false], heard: [launch] }).told).toEqual([]);
    expect(skipped.state.things).toHaveLength(1);
  });
});

describe('news from other computers (M9.2)', () => {
  const LAUNCH = news({ type: 'use', kart: 1, clock: 10, item: 'coconut', id: 10, along: 100, off: 2 });
  const elsewhere = { judged: [true, false, false] };
  /** A race at step 30 whose karts 1 and 2 are driven elsewhere, far from kart 0. */
  const listening = () => {
    const game = race({ along: 1500 }, { along: 100 }, { along: 200 });
    game.state = { ...game.state, clock: 29 };
    game.step(elsewhere);
    return game;
  };

  it('makes of each kart what its own computer made of it', () => {
    const game = listening();
    game.step({ ...elsewhere, heard: [news({ type: 'take', kart: 1, clock: 5, item: 'coconut', id: 7 })] });
    expect(game.state.karts[1]).toMatchObject({ held: 'coconut', tookAt: 5 });
    expect(game.state.boxes[7]!.backAt).toBe(5 + steps(items.back));
    game.step({ ...elsewhere, heard: [LAUNCH] });
    expect(game.state.karts[1]).toMatchObject({ held: null, used: 'coconut', usedAt: 10 });
    expect(game.state.things).toEqual([{ id: 10, kind: 'coconut', owner: 1, bornAt: 10, along: 100, off: 2, target: -1 }]);
    game.step({ ...elsewhere, heard: [news({ type: 'hit', kart: 2, clock: 28, item: 'coconut', id: 10, other: 1 })] });
    expect(game.state.things).toEqual([]);
    expect(game.state.karts[2]).toMatchObject({ hitAt: 28, safeUntil: 28 + steps(items.hit.time) + steps(items.hit.safe) });
    expect(effectOf(game.state.karts[2]!, game.state.clock, rules)).toBe(EFFECT.spun);
    for (const item of ['gust', 'gale', 'bubble'] as const) game.step({ ...elsewhere, heard: [news({ type: 'use', kart: 1, clock: 30, item })] });
    expect(effectOf(game.state.karts[1]!, game.state.clock, rules)).toBe(EFFECT.gust | EFFECT.gale | EFFECT.bubble);
  });

  it('may come again, with nothing changed', () => {
    const heard = [
      news({ type: 'take', kart: 1, clock: 5, item: 'coconut', id: 7 }),
      LAUNCH,
      news({ type: 'use', kart: 2, clock: 12, item: 'bubble' }),
      news({ type: 'pop', kart: 2, clock: 27, item: 'coconut', id: 10, other: 1 }),
      news({ type: 'use', kart: 2, clock: 28, item: 'gust' }),
      news({ type: 'hit', kart: 2, clock: 29, item: 'seaweed', id: 4, other: 0 }),
    ];
    const once = listening();
    once.step({ ...elsewhere, heard });
    once.step(elsewhere);
    const twice = listening();
    twice.step({ ...elsewhere, heard: [...heard, ...heard] });
    twice.step({ ...elsewhere, heard });
    expect(twice.state).toEqual(once.state);
    expect(once.state.things).toEqual([]);
    expect(once.state.karts[2]).toMatchObject({ gustUntil: -1, bubbleUntil: -1, poppedAt: 27, hitAt: 29 });
  });

  it('may come out of order, at once or over several steps', () => {
    const heard = [
      news({ type: 'take', kart: 1, clock: 5, item: 'coconut', id: 7 }),
      LAUNCH,
      news({ type: 'take', kart: 1, clock: 14, item: 'gust', id: 8 }),
      news({ type: 'use', kart: 1, clock: 15, item: 'gust' }),
      news({ type: 'use', kart: 2, clock: 12, item: 'bubble' }),
      news({ type: 'pop', kart: 2, clock: 20, item: 'seaweed', id: 4, other: 1 }),
      news({ type: 'use', kart: 2, clock: 22, item: 'gust' }),
      news({ type: 'hit', kart: 2, clock: 25, item: 'seaweed', id: 5, other: 1 }),
      news({ type: 'use', kart: 2, clock: 26, item: 'gust' }),
    ];
    const inOrder = listening();
    inOrder.step({ ...elsewhere, heard });
    inOrder.steps(heard.length - 1);
    const atOnce = listening();
    atOnce.step({ ...elsewhere, heard: [...heard].reverse() });
    atOnce.steps(heard.length - 1);
    expect(atOnce.state).toEqual(inOrder.state);
    const oneByOne = listening();
    for (const one of [...heard].reverse()) oneByOne.step({ ...elsewhere, heard: [one] });
    expect(oneByOne.state).toEqual(inOrder.state);
    expect(inOrder.state.karts[1]).toMatchObject({ held: null, tookAt: 14, usedAt: 15, used: 'gust' });
  });

  it('makes the same state whichever of two computers is heard first', () => {
    const uses = [LAUNCH, news({ ...LAUNCH, kart: 2, along: 200 })];
    const [one, other] = [listening(), listening()];
    one.step({ ...elsewhere, heard: uses });
    for (const use of [...uses].reverse()) other.step({ ...elsewhere, heard: [use] });
    one.step(elsewhere);
    expect(one.state.things.map((thing) => thing.owner)).toEqual([1, 2]);
    expect(other.state).toEqual(one.state);
  });

  it('never undoes what came after it: an item taken since, a hit since, a thing already gone', () => {
    const game = listening();
    const hear = (...heard: ItemNews[]): void => void game.step({ ...elsewhere, heard });
    hear(news({ type: 'take', kart: 1, clock: 14, item: 'gull', id: 8 }));
    hear(LAUNCH);
    expect(game.state.karts[1]).toMatchObject({ held: 'gull', used: 'coconut' });
    hear(news({ type: 'hit', kart: 2, clock: 25, item: 'coconut', id: 10, other: 1 }));
    hear(news({ type: 'use', kart: 2, clock: 22, item: 'gust' }));
    expect(game.state.karts[2]!.gustUntil).toBe(-1);
    hear(LAUNCH);
    expect(game.state.things).toEqual([]);
    // In one step's news the use may come after the hit that ended it.
    const atOnce = listening();
    atOnce.step({ ...elsewhere, heard: [news({ type: 'hit', kart: 2, clock: 25, item: 'coconut', id: 10, other: 1 }), LAUNCH] });
    expect(atOnce.state.things).toEqual([]);
    // Heard again while still on its way, its kart having used another since: one thing, not two.
    const twice = listening();
    for (const one of [LAUNCH, news({ type: 'use', kart: 1, clock: 20, item: 'gust' }), LAUNCH]) twice.step({ ...elsewhere, heard: [one] });
    expect(twice.state.things).toHaveLength(1);
  });

  it('may name what is not known here: a thing, a box, a kart', () => {
    const game = listening();
    game.step({
      ...elsewhere,
      heard: [
        news({ type: 'hit', kart: 2, clock: 28, item: 'coconut', id: 999, other: 1 }),
        news({ type: 'block', kart: 1, clock: 28, item: 'gull', id: 998, other: 2 }),
        news({ type: 'take', kart: 1, clock: 28, item: 'gust', id: 5000 }),
        news({ type: 'use', kart: 9, clock: 28, item: 'gull', id: 28, other: 1 }),
        news({ type: 'hit', kart: -1, clock: 28, item: 'gull', id: 28, other: 1 }),
        // Let go so long ago it is over.
        news({ type: 'use', kart: 1, clock: 29 - steps(items.coconut.time), item: 'coconut', id: 3, along: 100 }),
      ],
    });
    expect(game.state.things).toEqual([]);
    expect(game.state.karts[2]!.hitAt).toBe(28);
    expect(game.state.karts[1]).toMatchObject({ held: 'gust', poppedAt: -1 });
    expect(game.state.karts).toHaveLength(3);
  });

  it('is exact over the network: where a thing starts fits the message, and its number is the step in 16 bits', () => {
    const game = race({ along: 123.456789, off: 1.23456789 });
    game.state = { ...game.state, clock: 65536 + 41 };
    const [told] = game.use(0, 'coconut').told;
    expect(told!.along).toBe(Math.fround(told!.along));
    expect(told!.off).toBe(Math.fround(told!.off));
    expect(told!.id).toBe(42);
    expect(game.state.things[0]).toMatchObject({ id: 42, bornAt: 65536 + 42, along: told!.along, off: told!.off });
  });
});

describe('news no honest race sends (M9.2)', () => {
  const elsewhere = { judged: [true, false, false] };
  const listening = () => {
    const game = race({ along: 1500 }, { along: 100 }, { along: 200 });
    game.state = { ...game.state, clock: 999 };
    game.step(elsewhere);
    return game;
  };
  const laid = (kart: number, clock: number, id = clock): ItemNews => news({ type: 'use', kart, clock, item: 'seaweed', id, along: 700 });

  it('leaves no more than 16 things an owner on the road, the newest, whatever order it came in', () => {
    // 40 of kart 1's at different steps and 24 more at one step; 3 of kart 2's, older than all of them.
    const flood = [...Array.from({ length: 40 }, (_, i) => laid(1, 900 + i)), ...Array.from({ length: 24 }, (_, i) => laid(1, 930, 5000 + i))];
    const others = [laid(2, 700), laid(2, 701), laid(2, 702)];
    const orders = [
      [...others, ...flood],
      [...flood, ...others].reverse(),
      // Shuffled, the same each time: 67 and 29 have no factor in common.
      Array.from({ length: 67 }, (_, i) => [...others, ...flood][(i * 29) % 67]!),
    ];
    const states = orders.flatMap((order) =>
      [1, 5, order.length].map((batch) => {
        const game = listening();
        for (let i = 0; i < 67; i++) game.step({ ...elsewhere, heard: i % batch === 0 ? order.slice(i, i + batch) : [] });
        return game.state;
      }),
    );
    for (const state of states) expect(state.things).toEqual(states[0]!.things);
    const owned = (owner: number): string[] => states[0]!.things.filter((thing) => thing.owner === owner).map((thing) => `${thing.bornAt}/${thing.id}`);
    expect(owned(2)).toEqual(['700/700', '701/701', '702/702']);
    // 9 from after step 930, then the highest numbers of step 930.
    expect(owned(1)).toEqual([...Array.from({ length: 7 }, (_, i) => `930/${5017 + i}`), ...Array.from({ length: 9 }, (_, i) => `${931 + i}/${931 + i}`)]);
  });

  it('is the newer of two things given one number, whichever is heard first', () => {
    for (const order of [[laid(1, 900, 7), laid(1, 910, 7)], [laid(1, 910, 7), laid(1, 900, 7)]]) {
      const game = listening();
      for (const one of order) game.step({ ...elsewhere, heard: [one] });
      expect(game.state.things.map((thing) => thing.bornAt)).toEqual([910]);
    }
  });

  it('is passed over when dated more than 2 s ahead: a box is not shut, or left standing, for good', () => {
    const far = (clock: number): ItemNews[] => [
      news({ type: 'take', kart: 1, clock, item: 'gust', id: 7 }),
      laid(1, clock),
      news({ type: 'use', kart: 1, clock, item: 'gale' }),
      news({ type: 'hit', kart: 2, clock, item: 'gull', id: 3, other: 1 }),
      news({ type: 'pop', kart: 2, clock, item: 'gull', id: 3, other: 1 }),
    ];
    const game = listening();
    const quiet = listening();
    quiet.step(elsewhere);
    game.step({ ...elsewhere, heard: [...far(1001 + steps(2) + 1), ...far(1e9)] });
    expect(game.state).toEqual(quiet.state);
    // Up to 2 s ahead counts, and that is from the step being taken, as after a jump.
    game.step({ ...elsewhere, by: 500, heard: [news({ type: 'take', kart: 1, clock: 1501 + steps(2), item: 'gust', id: 7 })] });
    expect(game.state.karts[1]!.held).toBe('gust');
    expect(game.state.boxes[7]!.backAt).toBe(1501 + steps(2) + steps(items.back));
  });
});

describe('a kart gone from the race (M9.2)', () => {
  const spot = rules.boxes[2]!;
  /** What the kart listed last takes from a box, over many steps. */
  const dealt = (...placed: Placed[]): string[] => {
    const seen = new Set<string>();
    for (let clock = 0; clock < 400; clock++) {
      const game = race(...placed, { along: spot.along, off: spot.off, place: placed.length + 1, metres: 400 });
      game.state = { ...game.state, clock };
      seen.add(game.step().state.karts[placed.length]!.held!);
    }
    return [...seen].sort();
  };

  it('counts for no place and no number when a box deals', () => {
    // Behind two that have gone: the leader, alone, and so dealt from the front.
    expect(dealt({ along: 0, gone: true }, { along: 10, gone: true })).toEqual(['bubble', 'conch', 'crab', 'gust', 'parrot', 'seaweed']);
    // Fourth of six is the middle; with the last two gone it is fourth of four, the back.
    const field = (gone: boolean): string[] => {
      const seen = new Set<string>();
      for (let clock = 0; clock < 400; clock++) {
        const game = race({ along: 0 }, { along: 5 }, { along: 10 }, { along: spot.along, off: spot.off }, { along: 15, gone }, { along: 20, gone });
        game.state = { ...game.state, clock };
        seen.add(game.step().state.karts[3]!.held!);
      }
      return [...seen].sort();
    };
    expect(field(false)).toEqual(['bubble', 'coconut', 'conch', 'crab', 'gull', 'gust', 'parrot', 'seaweed']);
    expect(field(true)).toEqual(['gull', 'gust', 'parrot', 'wave']);
  });

  it('is not the leader a Gale is measured from', () => {
    expect(dealt({ along: 0, metres: 900 }, { along: 10, metres: 420 }, { along: 20, metres: 410 })).toEqual(['gale', 'gull', 'gust', 'parrot', 'wave']);
    expect(dealt({ along: 0, metres: 900, gone: true }, { along: 10, metres: 420 }, { along: 20, metres: 410 })).toEqual(['gull', 'gust', 'parrot', 'wave']);
  });

  it('is passed over by a Gull, which goes to the next kart ahead still there', () => {
    const target = (...placed: Placed[]): number => {
      const game = race(...placed, {});
      return game.use(placed.length, 'gull').told[0]!.other;
    };
    const ahead = { along: CLEAR + 100 };
    expect(target(ahead, ahead)).toBe(1);
    expect(target(ahead, { ...ahead, gone: true })).toBe(0);
    expect(target({ ...ahead, gone: true }, { ...ahead, gone: true })).toBe(-1);
    // The next one still there has finished.
    expect(target({ ...ahead, racing: false }, { ...ahead, gone: true })).toBe(-1);
  });

  it('is met by nothing: a Gull on its way to it flies on, warning nobody, and what lies on the road stays', () => {
    for (const kind of ['seaweed', 'coconut', 'gull'] as const) {
      const game = race({ along: CLEAR + 40 }, { along: kind === 'seaweed' ? CLEAR + 40 + items.seaweed.drop : CLEAR });
      if (kind === 'seaweed') game.karts[0]!.gone = true;
      game.use(1, kind);
      if (kind === 'gull') expect(gullArrives(game.state, 0, game.karts, rules)).not.toBeNull();
      game.karts[0]!.gone = true;
      expect(gullArrives(game.state, 0, game.karts, rules)).toBeNull();
      game.steps(100);
      expect(typesOf(game.told), kind).toEqual(['use']);
      expect(game.state.things, kind).toHaveLength(1);
    }
  });

  it('takes nothing and uses nothing, but keeps what it had, should its player come back', () => {
    const game = race({ along: spot.along, off: spot.off, gone: true });
    expect(game.step().told).toEqual([]);
    game.give(0, 'gale');
    game.karts[0]!.press = true;
    expect(game.step().told).toEqual([]);
    expect(game.state.karts[0]!.held).toBe('gale');
  });
});

describe('the roll (M9.14)', () => {
  const box = 2;
  const spot = rules.boxes[box]!;
  /** A kart that has just taken a Gust from a box, on step 1. */
  const taken = () => {
    const game = race({ along: spot.along, off: spot.off });
    game.step();
    game.state.karts[0]!.held = 'gust';
    return game;
  };
  const ready = 1 + steps(items.roll);

  it('keeps what a box gave from being used until it lands: a press before is lost', () => {
    expect(taken().state.karts[0]).toMatchObject({ tookAt: 1, readyAt: ready });
    for (const [at, told] of [[2, []], [ready - 1, []], [ready, ['use']]] as const) {
      const game = taken();
      game.steps(at - 2);
      // Away from the box, so an empty hand takes nothing more.
      game.karts[0]!.along = CLEAR;
      game.told = [];
      game.karts[0]!.press = true;
      game.step();
      expect(typesOf(game.told), `pressed at step ${at}`).toEqual(told);
    }
  });

  it('does nothing for a button held through the landing until it is pressed again', () => {
    const game = taken();
    game.karts[0]!.along = CLEAR;
    game.told = [];
    game.karts[0]!.press = true;
    game.steps(steps(items.roll) + 30);
    expect(game.told).toEqual([]);
    expect(game.state.karts[0]!.held).toBe('gust');
    game.karts[0]!.press = false;
    game.step();
    game.karts[0]!.press = true;
    expect(typesOf(game.step().told)).toEqual(['use']);
  });

  it('goes on through a hit, which does not take the item away', () => {
    const game = taken();
    game.steps(10);
    game.step({ heard: [news({ type: 'hit', kart: 0, clock: 12, item: 'coconut', id: 3, other: 0 })] });
    expect(game.state.karts[0]).toMatchObject({ held: 'gust', readyAt: ready, hitAt: 12 });
  });

  it('is the same for a kart heard of', () => {
    const game = race({}, { along: 0 });
    game.step({ judged: [true, false], heard: [news({ type: 'take', kart: 1, clock: 1, item: 'gull', id: box })] });
    expect(game.state.karts[1]).toMatchObject({ held: 'gull', tookAt: 1, readyAt: ready });
  });

  it('never lands on the item its kart used last', () => {
    const given = (used: ItemKind | null): Set<ItemKind> => {
      const seen = new Set<ItemKind>();
      for (let clock = 0; clock < 400; clock++) {
        const game = race({ along: spot.along, off: spot.off });
        game.state = { ...game.state, clock };
        game.state.karts[0]!.used = used;
        seen.add(game.step().state.karts[0]!.held!);
      }
      return seen;
    };
    const all = given(null);
    expect(all.size).toBe(6);
    for (const used of all) expect([...given(used)].sort(), used).toEqual([...all].filter((kind) => kind !== used).sort());
  });
});

describe('Crab (M9.14)', () => {
  const { drop, speed, edge, reach, arm, time } = items.crab;
  /** A crab laid at `off` on step 1 by kart 0, which then drives away; the others are where they are put. */
  const laid = (off: number, ...others: Placed[]) => {
    const game = race({ along: CLEAR + drop, off }, ...others);
    game.use(0, 'crab');
    game.karts[0]!.along = CLEAR + 200;
    return game;
  };
  const crabAt = (thing: Thing, clock: number): number => thingPlace(thing, clock, [], rules).off;

  it('is left behind its kart, round the start line too, and held inside where it turns', () => {
    const drops = (over: Placed): Thing => {
      const game = race(over);
      game.use(0, 'crab');
      return game.state.things[0]!;
    };
    expect(drops({ off: 2.5 })).toEqual({ id: 1, kind: 'crab', owner: 0, bornAt: 1, along: CLEAR - drop, off: 2.5, target: -1 });
    expect(drops({ along: 1 }).along).toBeCloseTo(LENGTH + 1 - drop, 3);
    expect(drops({ off: 17 }).off).toBe(10 - edge);
    expect(drops({ off: -17 }).off).toBe(edge - 10);
    expect(drops({ along: WIDE + 50, off: 17 }).off).toBe(12 - edge);
  });

  it('crosses from edge to edge at its speed, first towards the edge further off, turning short of each', () => {
    const [thing] = laid(3).state.things;
    // 12 m to the left turn at -9, 18 m to the right one, and so on.
    const turns = [[0, 3], [1, -1], [3, -9], [3.5, -7], [7.5, 9], [12, -9], [16.5, 9]] as const;
    for (const [seconds, off] of turns) expect(crabAt(thing!, 1 + steps(seconds)), `after ${seconds} s`).toBeCloseTo(off, 9);
    expect(thingPlace(thing!, 500, [], rules).along).toBe(CLEAR);
    expect(crabAt(laid(-3).state.things[0]!, 1 + 60)).toBeCloseTo(1, 9);
    for (const [along, most] of [[CLEAR, 9], [WIDE + 50, 11]] as const) {
      const wide = { ...thing!, along };
      const offs = Array.from({ length: steps(time) }, (_, i) => crabAt(wide, 1 + i));
      expect(Math.max(...offs)).toBeCloseTo(most, 0);
      expect(Math.min(...offs)).toBeCloseTo(-most, 0);
      expect(Math.max(...offs.map(Math.abs))).toBeLessThanOrEqual(most);
      offs.slice(1).forEach((off, i) => expect(Math.abs(off - offs[i]!)).toBeLessThanOrEqual(speed * STEP + 1e-9));
    }
  });

  it('hits the first kart it comes to, where it is by then, and is gone', () => {
    const game = laid(3, { off: -5 }, { off: -8 }, { off: 8 });
    // 8 m to go, less its reach: 6.6 m at 4 m/s.
    expect(game.until('hit', 300)).toBe(Math.ceil(((8 - reach) / speed) * 60));
    expect(game.told.at(-1)).toMatchObject({ kart: 1, item: 'crab', id: 1, other: 0 });
    expect(game.state.things).toEqual([]);
  });

  it('misses a kart that passes while it is on the other side', () => {
    const game = laid(3, { along: CLEAR - 5, off: -5, speed: 50 });
    game.steps(200);
    expect(typesOf(game.told)).toEqual(['use']);
    expect(game.state.things).toHaveLength(1);
  });

  it('hits the kart that left it only once it has armed', () => {
    const game = race({ along: CLEAR + drop });
    game.use(0, 'crab');
    const [thing] = game.state.things;
    game.karts[0]!.along = CLEAR;
    let at = -1;
    for (let i = 1; i < 200 && at < 0; i++) {
      game.karts[0]!.off = crabAt(thing!, game.state.clock + 1);
      if (game.step().told.length > 0) at = i;
    }
    expect(at).toBe(steps(arm) + 1);
  });

  it('goes by a kart that nothing can hit, and stays', () => {
    const shields: Array<(game: ReturnType<typeof race>) => void> = [
      (game) => (game.state.karts[1]!.galeUntil = 1000),
      (game) => (game.state.karts[1]!.safeUntil = 1000),
      (game) => (game.karts[1]!.away = true),
    ];
    for (const shield of shields) {
      const game = laid(0, { off: 0 });
      shield(game);
      game.steps(100);
      expect(typesOf(game.told)).toEqual(['use']);
      expect(game.state.things).toHaveLength(1);
    }
  });

  it('is taken by a Bubble, and gone', () => {
    const game = laid(0, { off: 0 });
    game.state.karts[1]!.bubbleUntil = 400;
    expect(game.until('pop', 5)).toBe(1);
    expect(game.state.karts[1]).toMatchObject({ bubbleUntil: -1, hitAt: -1 });
    expect(game.state.things).toEqual([]);
  });

  it('is gone after its time', () => {
    const game = laid(0);
    game.steps(steps(time) - 1);
    expect(game.state.things).toHaveLength(1);
    game.step();
    expect(game.state.things).toEqual([]);
  });

  it('meets a fast kart exactly when the two really meet, both moving, however many steps are taken at once', () => {
    const counts = { hit: 0, missed: 0 };
    for (const by of [1, 4, 6]) {
      for (const drives of [25, 53, 66, -53]) {
        for (let from = 5; from < 60; from += 2.3) {
          for (const off of [-3, -1.5, 0, 2, 4.1]) {
            const start = CLEAR - Math.sign(drives) * from;
            const game = laid(3, { along: start, off, speed: drives });
            // Its first step was taken as the crab was laid.
            const first = game.karts[1]!.along;
            for (let i = 0; i < Math.ceil(120 / by); i++) game.step({ by });
            // By small steps: how near the two came, as the larger of along and across.
            let nearest = Infinity;
            for (let t = 0; t <= game.state.clock - 1; t += 0.02) {
              const place = 3 - speed * t * STEP;
              const crab = place >= -9 ? place : -18 - place;
              nearest = Math.min(nearest, Math.max(Math.abs(first + drives * t * STEP - CLEAR), Math.abs(crab - off)));
            }
            if (Math.abs(nearest - reach) < 0.03) continue;
            const met = typesOf(game.told).includes('hit');
            expect(met, `at ${drives} m/s from ${from} m, ${off} m across, ${by} steps at once`).toBe(nearest < reach);
            counts[met ? 'hit' : 'missed']++;
          }
        }
      }
    }
    expect(counts.hit).toBeGreaterThan(100);
    expect(counts.missed).toBeGreaterThan(100);
  });

  it('meets a kart only while both are there within one step: it goes out of the lane as the kart comes by', () => {
    // Half way through its 30th step it is just out of reach of the lane; at 60 m/s the kart comes within reach of it sooner, or later.
    const lane = 3 - (29.5 * speed) / 60 + reach;
    for (const [share, told] of [[0.2, ['use', 'hit']], [0.8, ['use']]] as const) {
      const game = laid(3, { off: lane });
      Object.assign(game.karts[1]!, { along: CLEAR - reach - 29 - share, speed: 60 });
      game.steps(60);
      expect(typesOf(game.told), `at ${share} of the step`).toEqual(told);
    }
  });

  it('first heard of late, is judged where it has been since it was left', () => {
    const launch = news({ type: 'use', kart: 0, clock: 1, item: 'crab', id: 1, along: CLEAR, off: 3 });
    const late = (over: Placed): string[] => {
      const game = race({ along: CLEAR + 200 }, { along: CLEAR, ...over });
      game.steps(119);
      return typesOf(game.step({ judged: [false, true], heard: [launch] }).told);
    };
    // Now at -5, it crossed 0 at three quarters of a second.
    expect(late({ off: 0 })).toEqual(['hit']);
    expect(late({ off: -7 })).toEqual([]);
    expect(late({ off: 5 })).toEqual([]);
  });
});

describe('Conch (M9.14)', () => {
  const { radius, time } = items.conch;
  const LAST = steps(time);

  it('stays with the kart that blew it, wherever that goes, for its time', () => {
    const game = race({ off: 2, speed: 50 });
    game.use(0, 'conch');
    const [thing] = game.state.things;
    for (let i = 1; i < LAST; i++) {
      game.step();
      expect(thingPlace(thing!, game.state.clock, game.karts, rules)).toEqual({ along: game.karts[0]!.along, off: 2 });
      expect(game.state.things).toHaveLength(1);
    }
    game.step();
    expect(game.state.things).toEqual([]);
    expect(typesOf(game.told)).toEqual(['use']);
  });

  it('hits every other kart within its radius once, round the start line too, and none beyond', () => {
    for (const at of [CLEAR, 2]) {
      const game = race({ along: at }, { along: at + radius - 0.1 }, { along: wrap(at - radius + 0.1) }, { along: at + radius + 0.1 }, { along: at + 10, off: 9 }, { along: at + 13, off: 8 });
      game.use(0, 'conch');
      game.steps(LAST + 10);
      expect(game.told.slice(1)).toMatchObject([1, 2, 4].map((kart) => ({ type: 'hit', kart, clock: 2, item: 'conch', id: 1, other: 0 })));
    }
  });

  it('goes on after a hit: a kart that comes into it later is hit too', () => {
    const game = race({}, { along: CLEAR + 5 }, { along: CLEAR + radius + 9.9, speed: -40 });
    game.use(0, 'conch');
    game.steps(LAST + 10);
    expect(game.told.slice(1).map((one) => [one.type, one.kart])).toEqual([['hit', 1], ['hit', 2]]);
    expect(game.told[2]!.clock).toBe(Math.ceil((9.9 / 40) * 60));
  });

  it('is taken by a Bubble, and does not hit that kart after; the next blast does', () => {
    const game = race({}, { along: CLEAR + 5 });
    game.state.karts[1]!.bubbleUntil = 400;
    game.use(0, 'conch');
    game.steps(LAST + 10);
    expect(game.told.slice(1)).toMatchObject([{ type: 'pop', kart: 1, item: 'conch', id: 1, other: 0 }]);
    game.use(0, 'conch');
    expect(game.until('hit', 5)).toBe(1);
  });

  it('hits a kart whose Bubble something else took before it was blown', () => {
    const game = race({}, { along: CLEAR + 5 });
    game.state = { ...game.state, clock: 100 };
    game.state.karts[1]!.poppedAt = 98;
    game.use(0, 'conch');
    expect(game.until('hit', 5)).toBe(1);
  });

  it('leaves alone a kart that nothing can hit', () => {
    const game = race({}, { along: CLEAR + 5 }, { along: CLEAR + 5 }, { along: CLEAR + 5, away: true });
    game.state.karts[1]!.galeUntil = 1000;
    game.state.karts[2]!.safeUntil = 1000;
    game.use(0, 'conch');
    game.steps(LAST + 10);
    expect(typesOf(game.told)).toEqual(['use']);
  });

  it("clears the things in it, its owner's own too, but never a Wave or another Conch: each told as a block by its owner", () => {
    const lie = (over: Partial<ItemNews> & Pick<ItemNews, 'item' | 'id'>): ItemNews => news({ type: 'use', kart: 1, clock: 90, along: CLEAR + 10, off: 5, ...over });
    const things = [
      lie({ item: 'seaweed', id: 1 }),
      lie({ item: 'crab', id: 2, off: 0 }),
      lie({ item: 'coconut', id: 3, along: CLEAR - 20 }),
      lie({ item: 'gull', id: 4, along: CLEAR - 20, other: 2 }),
      lie({ item: 'parrot', id: 5, clock: 91, other: 0 }),
      lie({ item: 'wave', id: 6, along: CLEAR - 20, off: 0 }),
      lie({ item: 'conch', id: 7, clock: 92 }),
      lie({ item: 'seaweed', id: 8, kart: 0, off: -5 }),
      lie({ item: 'seaweed', id: 9, along: CLEAR + 16 }),
    ];
    const setUp = (judged: boolean[]) => {
      // Kart 1, ten metres behind kart 0, has a parrot on its way to it.
      const game = race({}, { along: CLEAR - 10 }, { along: 1500 });
      game.state = { ...game.state, clock: 100 };
      game.step({ judged: [false, false, false], heard: things });
      expect(game.state.things).toHaveLength(9);
      Object.assign(game.state.karts[0]!, { safeUntil: 1000 });
      game.give(0, 'conch');
      game.karts[0]!.press = true;
      if (!judged[0]) game.step({ judged, heard: [news({ type: 'use', kart: 0, clock: 102, item: 'conch', id: 102, along: CLEAR })] });
      else game.step({ judged });
      return game;
    };
    const game = setUp([true, false, false]);
    expect(game.told[0]).toMatchObject({ type: 'use', item: 'conch' });
    const cleared = game.told.slice(1);
    expect(cleared.every((one) => one.type === 'block' && one.kart === 0 && one.clock === 102)).toBe(true);
    expect(cleared.map((one) => [one.item, one.id, one.other]).sort()).toEqual([['coconut', 3, 1], ['crab', 2, 1], ['gull', 4, 1], ['parrot', 5, 1], ['seaweed', 1, 1], ['seaweed', 8, 0]]);
    expect(game.state.things.map((thing) => thing.id).sort((a, b) => a - b)).toEqual([6, 7, 9, 102]);
    // Only the computer that drives its owner says so.
    const elsewhere = setUp([false, false, true]);
    expect(elsewhere.told.filter((one) => one.type === 'block')).toEqual([]);
  });

  it('clears what would strike its owner on that very step, on its first step or a later one, so that is not hit', () => {
    for (const kind of ['gull', 'coconut', 'parrot'] as const) {
      const flying = () => {
        const game = race({ along: CLEAR + 40, place: 1 }, { place: 2 });
        game.give(0, 'gust');
        game.use(1, kind);
        return game;
      };
      const struck = flying();
      let at = 1;
      while (struck.step().told.length === 0) at++;
      expect(struck.told.at(-1)!.type).toBe(kind === 'parrot' ? 'rob' : 'hit');
      const game = flying();
      game.steps(at - 1);
      expect(game.use(0, 'conch').told, kind).toMatchObject([{ type: 'use' }, { type: 'block', kart: 0, item: kind, id: 1, other: 1 }]);
      game.steps(60);
      expect(game.state.karts[0], kind).toMatchObject({ hitAt: -1, robbedAt: -1 });
    }
    // Already up when a Parrot comes for something its owner holds again, a few steps taken at once.
    const again = race({ along: CLEAR + 40, place: 1 }, { place: 2 });
    again.give(0, 'gust');
    again.use(1, 'parrot');
    again.steps(steps(items.parrot.time) - 7);
    again.karts[1]!.along = CLEAR - 600;
    again.use(0, 'conch');
    again.give(0, 'gust');
    expect(again.step({ by: 6 }).told).toMatchObject([{ type: 'block', kart: 0, item: 'parrot' }]);
    expect(again.state.karts[0]!.held).toBe('gust');
    // Already up when a Coconut is let go close by.
    const up = race({ along: CLEAR + 20, place: 1 }, { along: CLEAR, place: 2 });
    up.use(0, 'conch');
    up.use(1, 'coconut');
    up.steps(60);
    expect(up.told.slice(1)).toMatchObject([{ type: 'use', kart: 1 }, { type: 'block', kart: 0, item: 'coconut' }]);
    expect(up.state.karts[0]!.hitAt).toBe(-1);
  });

  it('leaves what meets another kart on that step to be judged as usual', () => {
    // As two karts a Coconut reaches on one step, its 47th: the nearer blows a Conch then, so the other is the one hit.
    const game = race({}, { along: CLEAR + 59 }, { along: CLEAR + 59.5 });
    game.use(0, 'coconut');
    game.steps(46);
    expect(game.use(1, 'conch').told).toMatchObject([{ type: 'use' }, { type: 'hit', kart: 2, item: 'coconut', other: 0 }]);
    expect(game.state.karts[1]!.hitAt).toBe(-1);
    expect(game.state.things.map((thing) => thing.kind)).toEqual(['conch']);
  });

  it('first heard of late, hits until its time is up, judged from when it was blown', () => {
    const blown = news({ type: 'use', kart: 0, clock: 1, item: 'conch', id: 1, along: CLEAR });
    const heardAt = (clock: number, over: Placed): string[] => {
      const game = race({}, over);
      game.steps(clock - 1);
      return typesOf(game.step({ judged: [false, true], heard: [blown] }).told);
    };
    expect(heardAt(LAST, { along: CLEAR + 5 })).toEqual(['hit']);
    expect(heardAt(1 + LAST, { along: CLEAR + 5 })).toEqual([]);
    // Driving off at 50 m/s from 10 m ahead: 20 m away by the time it is heard of.
    expect(heardAt(13, { along: CLEAR + 10, speed: 50 })).toEqual(['hit']);
    // One that was never in it.
    expect(heardAt(13, { along: CLEAR + 16, speed: 50 })).toEqual([]);
  });
});

describe('Parrot (M9.14)', () => {
  const FLIGHT = steps(items.parrot.time);
  const ALL = steps(items.parrot.time + items.parrot.wait);
  const spot = rules.boxes[2]!;
  /** Kart 1, second, sends a Parrot at kart 0, the leader, which holds a Gull. */
  const sent = (...others: Placed[]) => {
    const game = race({ along: CLEAR + 100 }, { along: CLEAR }, ...others);
    game.give(0, 'gull');
    game.use(1, 'parrot');
    return game;
  };

  it('is kept, with nothing told, when there is nobody to rob', () => {
    const game = race({ along: CLEAR + 100 }, {});
    expect(game.use(1, 'parrot').told).toEqual([]);
    expect(game.state.karts[1]).toMatchObject({ held: 'parrot', used: null, usedAt: -1 });
    expect(game.state.things).toEqual([]);
    // That press is spent: held on until there is somebody it does nothing, and the next one counts.
    game.karts[1]!.press = true;
    game.step();
    game.give(0, 'gull');
    expect(game.step().told).toEqual([]);
    game.karts[1]!.press = false;
    game.step();
    game.karts[1]!.press = true;
    expect(typesOf(game.step().told)).toEqual(['use']);
  });

  it('flies for its time to the kart ahead that holds an item, and brings the item back ready to use', () => {
    const game = sent();
    expect(game.told).toEqual([news({ type: 'use', kart: 1, clock: 1, item: 'parrot', id: 1, along: Math.fround(CLEAR), other: 0 })]);
    expect(game.state.things).toMatchObject([{ kind: 'parrot', owner: 1, target: 0 }]);
    expect(game.until('rob', 200)).toBe(FLIGHT);
    const at = 1 + FLIGHT;
    expect(game.told.slice(1)).toEqual([news({ type: 'rob', kart: 0, clock: at, item: 'gull', id: 1, other: 1 })]);
    expect(game.state.karts[0]).toMatchObject({ held: null, robbedAt: at });
    expect(game.state.karts[1]).toMatchObject({ held: 'gull', tookAt: at, readyAt: at, used: 'parrot', usedAt: 1 });
    expect(game.state.things).toEqual([]);
    game.karts[1]!.press = true;
    expect(game.step().told).toMatchObject([{ type: 'use', kart: 1, item: 'gull', other: 0 }]);
    expect(game.state.karts[1]!.held).toBeNull();
  });

  it('flies back for the leader', () => {
    const game = race({ along: CLEAR + 100 }, { along: CLEAR });
    game.give(1, 'coconut');
    game.use(0, 'parrot');
    const [thing] = game.state.things;
    expect(thing!.target).toBe(1);
    const place = thingPlace(thing!, 1 + FLIGHT / 2, game.karts, rules).along;
    expect(place).toBeGreaterThan(CLEAR);
    expect(place).toBeLessThan(CLEAR + 100);
    game.until('rob', 200);
    expect(game.state.karts[0]!.held).toBe('coconut');
  });

  it('is drawn from its owner to its target, both moving, and there when its flight is over', () => {
    const game = race({ along: LENGTH - 20, off: 6, speed: 50 }, { along: LENGTH - 70, off: -6, speed: 40 });
    game.give(0, 'gull');
    game.use(1, 'parrot');
    const [thing] = game.state.things;
    const shown = (): { ahead: number; off: number } => {
      const { along, off } = thingPlace(thing!, game.state.clock, game.karts, rules);
      return { ahead: wrap(along - game.karts[1]!.along + 1) - 1, off };
    };
    expect(shown().ahead).toBeCloseTo(0, 3);
    let last = shown();
    for (let i = 0; i < FLIGHT - 1; i++) {
      game.step();
      const now = shown();
      expect(now.ahead).toBeGreaterThan(last.ahead);
      expect(now.off).toBeGreaterThanOrEqual(last.off);
      last = now;
    }
    const there = thingPlace(thing!, 1 + FLIGHT, game.karts, rules);
    expect(there.along).toBeCloseTo(game.karts[0]!.along, 6);
    expect(there.off).toBeCloseTo(6, 6);
    expect(thingPlace(thing!, 1 + FLIGHT + 50, game.karts, rules)).toEqual(there);
  });

  it('comes back with nothing when the target uses its item first, even on the very step', () => {
    for (const early of [30, 1, 0]) {
      const game = sent();
      game.state.karts[0]!.held = 'bubble';
      game.steps(FLIGHT - 1 - early);
      game.karts[0]!.press = true;
      game.steps(1 + early);
      expect(typesOf(game.told), `${early} steps early`).toEqual(['use', 'use', 'block']);
      expect(game.told.at(-1)).toEqual(news({ type: 'block', kart: 0, clock: 1 + FLIGHT, item: 'parrot', id: 1, other: 1 }));
      expect(game.state.karts[1]!.held).toBeNull();
      expect(game.state.karts[0]!.robbedAt).toBe(-1);
      expect(game.state.things).toEqual([]);
    }
  });

  it('takes what the target holds by then, but not an item still rolling', () => {
    const swap = (change: Partial<ItemsState['karts'][number]>): ItemNews => {
      const game = sent();
      Object.assign(game.state.karts[0]!, change);
      game.steps(FLIGHT);
      return game.told.at(-1)!;
    };
    expect(swap({ held: 'bubble' })).toMatchObject({ type: 'rob', item: 'bubble' });
    expect(swap({ readyAt: 1 + FLIGHT })).toMatchObject({ type: 'rob' });
    expect(swap({ readyAt: 2 + FLIGHT })).toMatchObject({ type: 'block', item: 'parrot' });
    // Another Parrot is taken like anything else: its kart's hand is then free (`rob.ts`).
    expect(swap({ held: 'parrot' })).toMatchObject({ type: 'rob', item: 'parrot' });
    expect(swap({ held: null })).toMatchObject({ type: 'block', item: 'parrot' });
  });

  it('is not a hit: a Bubble, a Gale, being safe or waiting to be put back does not stop it', () => {
    for (const shield of ['bubbleUntil', 'galeUntil', 'safeUntil', 'away'] as const) {
      const game = sent();
      if (shield === 'away') game.karts[0]!.away = true;
      else game.state.karts[0]![shield] = 1000;
      expect(game.until('rob', 200), shield).toBe(FLIGHT);
      expect(game.state.karts[0]).toMatchObject({ poppedAt: -1, hitAt: -1, ...(shield === 'away' ? {} : { [shield]: 1000 }) });
    }
  });

  it('finds nothing at a kart that has finished meanwhile', () => {
    const game = sent();
    game.steps(20);
    game.karts[0]!.racing = false;
    expect(game.until('block', 200)).toBe(FLIGHT - 20);
    expect(game.state.karts[1]!.held).toBeNull();
    expect(game.state.things).toEqual([]);
  });

  it('takes nothing for an owner that has finished or gone: the target keeps its item', () => {
    for (const over of [{ racing: false }, { gone: true }]) {
      const game = sent();
      game.steps(20);
      Object.assign(game.karts[1]!, over);
      expect(game.until('block', 200)).toBe(FLIGHT - 20);
      expect(game.state.karts[0]).toMatchObject({ held: 'gull', robbedAt: -1 });
    }
  });

  it('leaves an owner that finished before the word came with nothing', () => {
    const game = sent();
    game.steps(FLIGHT - 1);
    game.karts[1]!.racing = false;
    game.step({ judged: [false, true], heard: [news({ type: 'rob', kart: 0, clock: 1 + FLIGHT, item: 'gull', id: 1, other: 1 })] });
    expect(game.state.karts[1]!.held).toBeNull();
    expect(game.state.karts[0]!.held).toBeNull();
  });

  it('is gone without word after its flight and its wait, as when the target has left', () => {
    const game = sent();
    game.karts[0]!.gone = true;
    const elsewhere = { judged: [false, true] };
    for (let i = 1; i < ALL; i++) game.step(elsewhere);
    expect(game.state.things).toHaveLength(1);
    game.step(elsewhere);
    expect(game.state.things).toEqual([]);
    expect(typesOf(game.told)).toEqual(['use']);
    expect(game.state.karts[0]!.held).toBe('gull');
  });

  it('is decided only where the target is driven', () => {
    const game = sent();
    for (let i = 0; i < FLIGHT + 5; i++) expect(game.step({ judged: [false, true] }).told).toEqual([]);
    expect(game.step({ judged: [true, false] }).told).toMatchObject([{ type: 'rob', kart: 0 }]);
  });

  it('robs once when two come to one kart: the second finds nothing', () => {
    const game = race({ along: CLEAR + 100 }, { along: CLEAR }, { along: CLEAR - 10 });
    game.give(0, 'gull');
    game.give(1, 'parrot');
    game.karts[1]!.press = true;
    game.use(2, 'parrot');
    expect(game.state.things.map((thing) => [thing.owner, thing.target])).toEqual([[1, 0], [2, 0]]);
    game.steps(FLIGHT);
    expect(game.told.slice(2).map((one) => [one.type, one.kart, one.other])).toEqual([['rob', 0, 1], ['block', 0, 2]]);
    expect(game.state.karts.map((kart) => kart.held)).toEqual([null, 'gull', null]);
  });

  it('keeps its owner from taking a box while it is out, and no longer', () => {
    const atBox = (step: (game: ReturnType<typeof race>, i: number) => ItemStep): number => {
      const game = race({ along: CLEAR + 100 }, { along: CLEAR });
      game.give(0, 'bubble');
      game.use(1, 'parrot');
      Object.assign(game.karts[1]!, { along: spot.along, off: spot.off });
      for (let i = 1; i < 400; i++) if (step(game, i).told.some((one) => one.type === 'take' && one.kart === 1)) return game.state.clock;
      return -1;
    };
    // The target used its item: the hand is free once the Parrot is back, on the step after that is known.
    expect(atBox((game, i) => ((game.karts[0]!.press = i === 5), game.step()))).toBe(1 + FLIGHT + 1);
    // No word at all.
    expect(atBox((game) => game.step({ judged: [false, true] }))).toBe(1 + ALL);
  });

  /** A race at step 90 whose karts 1 and 2 are driven elsewhere. */
  const elsewhere = { judged: [true, false, false] };
  const listening = () => {
    const game = race({ along: 1500 }, { along: 100 }, { along: 200 });
    game.state = { ...game.state, clock: 89 };
    game.step(elsewhere);
    return game;
  };
  const orders = <T>(list: T[]): T[][] => (list.length < 2 ? [list] : list.flatMap((one, i) => orders([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [one, ...rest])));

  it('comes to the same whatever order its news is heard in, and heard twice', () => {
    const story = [
      news({ type: 'take', kart: 2, clock: 5, item: 'gust', id: 7 }),
      news({ type: 'use', kart: 1, clock: 10, item: 'parrot', id: 10, along: 100, other: 2 }),
      news({ type: 'rob', kart: 2, clock: 70, item: 'gust', id: 10, other: 1 }),
      news({ type: 'use', kart: 1, clock: 75, item: 'gust' }),
      news({ type: 'take', kart: 2, clock: 80, item: 'gull', id: 8 }),
    ];
    const run = (batches: ItemNews[][]): ItemsState => {
      const game = listening();
      for (const heard of batches) game.step({ ...elsewhere, heard });
      for (let i = batches.length; i < 12; i++) game.step(elsewhere);
      return game.state;
    };
    // Up to the robbery its victim is left with nothing.
    for (const order of orders(story.slice(0, 3))) expect(run(order.map((one) => [one])).karts.map((kart) => kart.held)).toEqual([null, 'gust', null]);
    const straight = run([story]);
    expect(straight.karts[1]).toMatchObject({ held: null, used: 'gust', usedAt: 75, tookAt: 70, readyAt: 70 });
    expect(straight.karts[2]).toMatchObject({ held: 'gull', tookAt: 80, readyAt: 80 + steps(items.roll), robbedAt: 70 });
    expect(straight.things).toEqual([]);
    for (const order of orders(story)) {
      expect(run(order.map((one) => [one]))).toEqual(straight);
      expect(run([order])).toEqual(straight);
      expect(run([order, order])).toEqual(straight);
      expect(run([...order.map((one) => [one]), order])).toEqual(straight);
    }
  });

  it('leaves its owner the newer of what it brings and a box taken since, a box on the same step, in either order', () => {
    const rob = news({ type: 'rob', kart: 2, clock: 70, item: 'gust', id: 10, other: 1 });
    for (const [clock, held] of [[69, 'gust'], [70, 'crab'], [71, 'crab']] as const) {
      const box = news({ type: 'take', kart: 1, clock, item: 'crab', id: 3 });
      const states = orders([rob, box]).map((order) => {
        const game = listening();
        for (const one of order) game.step({ ...elsewhere, heard: [one] });
        return game.state;
      });
      expect(states[0]!.karts[1]!.held, `box at ${clock}`).toBe(held);
      expect(states[1]).toEqual(states[0]);
    }
  });

  it('brings an item once: one dated ahead of the clock here is used after that step, and the hand is then empty', () => {
    const mine = { judged: [false, true] };
    // Pressed again on every other step, the step it is dated being one of them, and not.
    for (const first of [true, false]) {
      const game = sent();
      game.steps(FLIGHT - 3);
      const at = game.state.clock + 3;
      game.karts[1]!.press = first;
      game.step({ ...mine, heard: [news({ type: 'rob', kart: 0, clock: at, item: 'gust', id: 1, other: 1 })] });
      game.told = [];
      for (let i = 0; i < 6; i++) {
        game.karts[1]!.press = !game.karts[1]!.press;
        game.step(mine);
      }
      expect(game.told.map((one) => one.clock)).toEqual([at + (first ? 2 : 1)]);
      expect(game.state.karts[1]!.held).toBeNull();
    }
  });
});

describe('Big Wave (M9.14)', () => {
  const { speed, reach, time } = items.wave;
  const LAST = steps(time);

  it('starts at its owner and goes along the middle of the road at its speed, for its time', () => {
    const game = race({ along: 1900, off: 6 });
    game.use(0, 'wave');
    const [thing] = game.state.things;
    expect(thing).toMatchObject({ kind: 'wave', along: 1900, off: 0, target: -1 });
    for (const after of [0, 1, 60, 200]) {
      const place = thingPlace(thing!, 1 + after, game.karts, rules);
      expect(place.along).toBeCloseTo(wrap(1900 + speed * after * STEP), 6);
      expect(place.off).toBe(0);
    }
    game.steps(LAST - 1);
    expect(game.state.things).toHaveLength(1);
    game.step();
    expect(game.state.things).toEqual([]);
  });

  it('hits every kart on the road that it reaches, once each, as wide as the road is there, and never its owner', () => {
    const game = race({}, { along: CLEAR + 60, off: 10 }, { along: CLEAR + 30, off: -10 }, { along: CLEAR + 30, off: 10.01 }, { along: CLEAR + 30, off: 0 }, { along: CLEAR - 5 }, { along: CLEAR + speed * time + 5 });
    game.use(0, 'wave');
    game.karts[0]!.along = CLEAR + 90;
    game.steps(LAST + 10);
    expect(game.told.slice(1).map((one) => [one.type, one.kart, one.item, one.id, one.other])).toEqual([2, 4, 1].map((kart) => ['hit', kart, 'wave', 1, 0]));
    expect((game.told[1]!.clock - 1) * STEP * speed).toBeGreaterThanOrEqual(30 - reach);
    expect((game.told[1]!.clock - 2) * STEP * speed).toBeLessThan(30 - reach);
    // Where the road is 24 m wide.
    const wide = race({ along: WIDE - 20 }, { along: WIDE + 40, off: 11.9 }, { along: WIDE + 40, off: -12.1 });
    wide.use(0, 'wave');
    wide.steps(LAST);
    expect(wide.told.slice(1).map((one) => one.kart)).toEqual([1]);
  });

  it('is taken by a Bubble and does not hit that kart after, however long it is beside it', () => {
    for (const away of [0, 50, 61]) {
      const game = race({}, { along: CLEAR + 20, speed: away });
      game.state.karts[1]!.bubbleUntil = 400;
      game.use(0, 'wave');
      game.steps(LAST + 10);
      expect(typesOf(game.told), `at ${away} m/s`).toEqual(['use', 'pop']);
    }
  });

  it('hits a kart whose Bubble something else took a second before', () => {
    const game = race({}, { along: CLEAR + 100 });
    game.use(0, 'wave');
    game.steps(10);
    game.state.karts[1]!.poppedAt = game.state.clock;
    expect(game.until('hit', 100)).toBeGreaterThan(60);
  });

  it('passes over a kart that nothing can hit', () => {
    const game = race({}, { along: CLEAR + 20 }, { along: CLEAR + 20 }, { along: CLEAR + 20, away: true }, { along: CLEAR + 40 });
    game.state.karts[1]!.galeUntil = 1000;
    game.state.karts[2]!.safeUntil = 1000;
    game.use(0, 'wave');
    game.steps(LAST);
    expect(game.told.slice(1).map((one) => [one.type, one.kart])).toEqual([['hit', 4]]);
  });

  it('never passes through a kart between two steps: standing, fleeing, or coming the other way; across the start line too', () => {
    for (const at of [CLEAR, LENGTH - 20]) {
      for (const away of [0, 53, 61, -53]) {
        for (let shift = 0; shift < 1.3; shift += 0.1) {
          const game = race({ along: at }, { along: at + 25 + shift, speed: away });
          game.use(0, 'wave');
          expect(game.until('hit', LAST), `at ${away} m/s, from ${at} + ${shift}`).toBeGreaterThan(0);
        }
      }
    }
  });

  it('first heard of late, is swept from where it began', () => {
    const game = race({}, { along: CLEAR + 30 }, { along: CLEAR + 80 });
    game.steps(39);
    const out = game.step({ judged: [false, true, true], heard: [news({ type: 'use', kart: 0, clock: 1, item: 'wave', id: 1, along: CLEAR })] });
    expect(out.told.map((one) => [one.type, one.kart])).toEqual([['hit', 1]]);
  });

  it('says when it arrives, for the warning: to every kart on the road ahead of it but its owner, the soonest of several', () => {
    const game = race({ along: CLEAR, speed: 50 }, { along: CLEAR + 60, speed: 40 }, { along: CLEAR + 60, off: 10.5 }, { along: CLEAR - 30 }, { along: CLEAR + 250, speed: 60 });
    const arrives = (kart: number): number | null => waveArrives(game.state, kart, game.karts, rules);
    expect(arrives(1)).toBeNull();
    game.use(0, 'wave');
    const said = arrives(1)!;
    expect([0, 2, 3, 4].map(arrives)).toEqual([null, null, null, null]);
    // A second Wave, further back, changes nothing.
    game.state = { ...game.state, things: [{ ...game.state.things[0]!, id: 9, along: CLEAR - 60 }, ...game.state.things] };
    expect(arrives(1)).toBe(said);
    game.state = { ...game.state, things: game.state.things.slice(1) };
    for (const over of [{ racing: false }, { gone: true }]) {
      const karts = game.karts.map((kart, k) => (k === 1 ? { ...kart, ...over } : kart));
      expect(waveArrives(game.state, 1, karts, rules)).toBeNull();
    }
    expect(gullArrives(game.state, 1, game.karts, rules)).toBeNull();
    expect(Math.abs(game.until('hit', 600) * STEP - said)).toBeLessThan(0.05);
    game.steps(20);
    expect(arrives(1)).toBeNull();
  });
});

/**
 * A made-up race of 8 for the whole of the rules at once: karts at 40 to 60 m/s weaving over the road, pressing the
 * button now and then (half of them seldom, so there is something to steal), put back now and then, three of them finishing before the end.
 */
const COUNT = 8;
const RACE = 3600;
function madeRace(seed: number): ItemKart[][] {
  const rng = createRng(seed, 'world');
  const karts = Array.from({ length: COUNT }, (_, k) => ({ metres: -3 * k, off: rng.range(-8, 8), aim: 0, speed: 0, away: 0, press: 0, ends: k < 3 ? RACE - 400 + k * 90 : Infinity }));
  const frames: ItemKart[][] = [];
  for (let step = 0; step < RACE; step++) {
    for (const [k, kart] of karts.entries()) {
      if (step % 60 === 0) [kart.speed, kart.aim] = [rng.range(46, 56), rng.pick([-4, 0, 4])];
      if (kart.away === 0 && rng.chance(0.001)) kart.away = 90;
      else if (kart.away > 0) kart.away--;
      if (kart.press === 0 && rng.chance(k % 4 < 2 ? 0.04 : 0.01)) kart.press = 10;
      else if (kart.press > 0) kart.press--;
      kart.metres += kart.speed * STEP;
      kart.off += Math.max(-0.1, Math.min(0.1, kart.aim - kart.off));
    }
    const order = karts.map((_, k) => k).sort((a, b) => karts[b]!.metres - karts[a]!.metres || a - b);
    const racing = step >= 180;
    frames.push(
      karts.map((kart, k) => ({
        along: wrap(kart.metres),
        off: kart.off,
        speed: kart.speed,
        place: order.indexOf(k) + 1,
        metres: kart.metres,
        racing: racing && step < kart.ends,
        away: kart.away > 0,
        press: kart.press > 5 && step < RACE - 60,
      })),
    );
  }
  return frames;
}

/** Freezes a value and everything in it, so a change to it throws. */
function frozen<T>(value: T): T {
  if (typeof value === 'object' && value !== null && !Object.isFrozen(value)) {
    Object.freeze(value);
    Object.values(value).forEach(frozen);
  }
  return value;
}

describe('a whole race (M9.2)', () => {
  const all = new Array<boolean>(COUNT).fill(true);
  // Boxes four times as close and back in a second, each item landing sooner and a Gale given nearer the leader, so a
  // minute of racing has the items of many races.
  const busy = createItemRules(world, { ...config, items: { ...items, back: 1, roll: 0.5, gale: { ...items.gale, behind: 20 }, rows: { ...items.rows, every: 110, most: 18 } } }, SEED);

  it('gives the same states and the same fingerprint for the same asks, and never changes the state it is given', () => {
    const run = (seed: number) => {
      let state = startItems(busy, COUNT);
      const told: ItemNews[] = [];
      const hashes: string[] = [];
      for (const [step, karts] of madeRace(seed).entries()) {
        const out = stepItems(frozen(state), frozen({ clock: step + 1, karts, judged: all, heard: [] }), busy);
        state = out.state;
        told.push(...out.told);
        hashes.push(hashOf(state));
        // A push and a spin-out never act on one kart together.
        expect(out.aids.some((aid) => aid?.push && aid.slow)).toBe(false);
      }
      return { state, told, hashes };
    };
    const first = run(8);
    const again = run(8);
    expect(again.state).toEqual(first.state);
    expect(again.told).toEqual(first.told);
    expect(again.hashes).toEqual(first.hashes);
    // Everything there is happens in it.
    for (const type of ['take', 'use', 'hit', 'pop']) expect(typesOf(first.told).filter((t) => t === type).length, type).toBeGreaterThan(2);
    for (const kind of ['seaweed', 'coconut', 'gull']) expect(first.told.some((n) => n.type === 'hit' && n.item === kind), kind).toBe(true);
    expect(run(2).hashes.at(-1)).not.toBe(first.hashes.at(-1));
  });

  it('gives no kart from a box the item it used last, nor the same item twice running but where a Parrot came between (M9.14)', () => {
    let taken = 0;
    for (const seed of [1, 2, 3]) {
      let state = startItems(busy, COUNT);
      const used = new Map<number, ItemKind>();
      const given = new Map<number, ItemKind>();
      for (const [step, karts] of madeRace(seed).entries()) {
        const out = stepItems(state, { clock: step + 1, karts, judged: all, heard: [] }, busy);
        state = out.state;
        for (const one of out.told) {
          if (one.type === 'use') used.set(one.kart, one.item);
          // One robbed did not use what it was given; one that has the loot uses that after its Parrot.
          if (one.type === 'rob') [one.kart, one.other].forEach((kart) => given.delete(kart));
          if (one.type !== 'take') continue;
          expect(one.item, `kart ${one.kart} at step ${step}`).not.toBe(used.get(one.kart));
          expect(one.item, `kart ${one.kart} at step ${step}`).not.toBe(given.get(one.kart));
          given.set(one.kart, one.item);
          taken++;
        }
      }
    }
    expect(taken).toBeGreaterThan(100);
  });

  it('tells every part of the state apart in its fingerprint', () => {
    const base = startItems(rules, 2);
    base.things.push({ id: 1, kind: 'gull', owner: 0, bornAt: 1, along: 5, off: 1, target: 1 });
    const seen = new Set([hashOf(base)]);
    const variants: Array<(state: ItemsState) => void> = [(s) => (s.clock = 7), (s) => (s.boxes[3]!.backAt = 7), (s) => (s.things = [])];
    const { karts, things } = base;
    for (const key of Object.keys(karts[0]!) as Array<keyof (typeof karts)[0]>) {
      variants.push((s) => Object.assign(s.karts[1]!, { [key]: key === 'pressed' ? true : key === 'held' || key === 'used' ? 'gale' : 7 }));
    }
    for (const key of Object.keys(things[0]!) as Array<keyof Thing>) variants.push((s) => Object.assign(s.things[0]!, { [key]: key === 'kind' ? 'coconut' : 7 }));
    for (const change of variants) {
      const copy = structuredClone(base);
      change(copy);
      seen.add(hashOf(copy));
    }
    expect(seen.size).toBe(variants.length + 1);
  });

  it('ends the same on two computers that each judge half the karts and hear of the rest a few steps late', () => {
    const told: ItemNews[] = [];
    for (let seed = 1; seed <= 24; seed++) {
      const frames = madeRace(seed);
      const mine = [0, 1].map((side) => all.map((_, k) => k % 2 === side));
      const states = [startItems(busy, COUNT), startItems(busy, COUNT)];
      const post: Array<Array<{ at: number; heard: ItemNews[] }>> = [[], []];
      const none = all.map(() => false);
      // At the end nothing more is judged, for as long as the last news takes.
      for (let step = 0; step < RACE + 12; step++) {
        const frame = (at: number): ItemKart[] => frames[Math.max(0, Math.min(at, RACE - 1))]!;
        for (const side of [0, 1]) {
          // The other computer's karts are seen as they were 4 steps ago, and its news takes 3 to 9 steps, in order.
          const karts = frame(step).map((kart, k) => (mine[side]![k] ? kart : { ...frame(step - 4)[k]!, place: kart.place }));
          const heard: ItemNews[] = [];
          while (post[side]!.length > 0 && post[side]![0]!.at <= step) heard.push(...post[side]!.shift()!.heard);
          const out = stepItems(states[side]!, { clock: step + 1, karts, judged: step < RACE ? mine[side]! : none, heard }, busy);
          states[side] = out.state;
          for (const one of out.told) expect(mine[side]![one.kart]).toBe(true);
          if (out.told.length > 0) post[1 - side]!.push({ at: step + 3 + ((step * 7) % 7), heard: out.told });
          told.push(...out.told);
        }
      }
      expect(post).toEqual([[], []]);
      expect(states[1], `seed ${seed}`).toEqual(states[0]);
      expect(hashOf(states[1]!)).toBe(hashOf(states[0]!));
    }
    // Enough of everything happened for that to mean something.
    const counts = (type: string): number => typesOf(told).filter((t) => t === type).length;
    for (const [type, least] of [['take', 20], ['use', 20], ['hit', 20], ['pop', 20], ['block', 20], ['rob', 20]] as const) expect(counts(type), type).toBeGreaterThanOrEqual(least);
    for (const item of ITEM_KINDS) expect(told.filter((one) => one.type === 'use' && one.item === item).length, `${item} used`).toBeGreaterThanOrEqual(20);
    for (const item of ['seaweed', 'coconut', 'gull', 'crab', 'conch', 'wave'] as const) {
      expect(told.filter((one) => one.type === 'hit' && one.item === item).length, `${item} hits`).toBeGreaterThanOrEqual(8);
    }
    // A Conch cleared things (what lies on the road is never blocked otherwise), and Bubbles took what goes on after.
    expect(told.filter((one) => one.type === 'block' && ['seaweed', 'crab', 'coconut'].includes(one.item)).length, 'cleared').toBeGreaterThanOrEqual(8);
    expect(told.filter((one) => one.type === 'pop' && (one.item === 'conch' || one.item === 'wave')).length, 'taken by a Bubble').toBeGreaterThanOrEqual(8);
  });
});
