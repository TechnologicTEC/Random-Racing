import { describe, expect, it } from 'vitest';
import { config } from '../../config';
import type { Skill } from '../bot/racer';
import { createItemUser } from './racerUse';
import type { RoadWorld } from './road';
import type { RowsWorld } from './rows';
import { createItemRules, startItems } from './rules';
import { ITEM_KINDS, type ItemKart, type ItemKind, type ItemsState, type KartItems, type Thing } from './types';

/**
 * When a racer uses its item (M9.6), on a made-up lap of 2,000 m: straight but for a corner of 40 m radius from 1,000 m
 * to 1,060 m. Every moment is one step: the racer remembers nothing, so it is asked about a race as it stands.
 */
const LENGTH = 2000;
const world = (() => {
  const count = LENGTH / 2;
  const curvature = Float64Array.from({ length: count }, (_, i) => (i >= 500 && i < 530 ? -1 / 40 : 0));
  const line = { count, spacing: 2, length: LENGTH, curvature };
  const road = { width: new Float64Array(count).fill(20), cross: new Float64Array(count), lapGates: { samples: [200, 400, 600, 800] }, tunnels: { spans: [] } };
  return { track: { winnerIndex: 0, candidates: [{ line }] }, road } as unknown as RowsWorld & RoadWorld;
})();
const rules = createItemRules(world, config, 5);
const USE = config.items.racers;
const perSecond = config.sim.stepsPerSecond;
const TOP = config.car.engine.topSpeed;
/** A racer's kart, 1, on the straight. */
const ME = 1;
const AT = 500;

interface Moment {
  held: ItemKind;
  /** Seconds since it took it. */
  after: number;
  /** Seconds it rolled on the card from when it was taken; left out, when it can be used is not known (-1). */
  rolls?: number;
  /** The racer's own kart, and what acts on it. */
  mine?: Partial<ItemKart>;
  acting?: Partial<KartItems>;
  boosting?: boolean;
  /** Another kart, 0: this far ahead of it (negative behind), across from it, holding what. */
  other?: { ahead: number; across?: number; holds?: ItemKind; kart?: Partial<ItemKart>; acting?: Partial<KartItems> };
  things?: Thing[];
  /** The step it took the item: which of its chances it sees. */
  took?: number;
}

/** Whether kart 1, a racer of this skill, presses at a moment. */
function presses(skill: Skill, moment: Moment): boolean {
  const took = moment.took ?? 1000;
  const clock = took + Math.round(moment.after * perSecond);
  const mine: ItemKart = { along: AT, off: 0, speed: TOP, place: 2, metres: AT, racing: true, away: false, press: false, ...moment.mine };
  const ahead = moment.other?.ahead ?? 900;
  const other: ItemKart = { ...mine, along: (mine.along + ahead + LENGTH) % LENGTH, off: mine.off + (moment.other?.across ?? 0), metres: mine.metres + ahead, place: ahead > 0 ? 1 : 2, ...moment.other?.kart };
  const start = startItems(rules, 2);
  const items: ItemsState = {
    ...start,
    clock,
    things: moment.things ?? [],
    karts: [
      { ...start.karts[0]!, held: moment.other?.holds ?? null, ...moment.other?.acting },
      { ...start.karts[1]!, held: moment.held, tookAt: took, readyAt: moment.rolls === undefined ? -1 : took + Math.round(moment.rolls * perSecond), ...moment.acting },
    ],
  };
  return createItemUser(world, rules, skill)(ME, moment.boosting ?? false, [other, { ...mine, place: ahead > 0 ? 2 : 1 }], items);
}

/** The share of many items, each taken on its own step, that it uses at a moment. */
const shareUsed = (skill: Skill, moment: Moment): number => Array.from({ length: 400 }, (_, i) => presses(skill, { ...moment, took: 1000 + 37 * i })).filter(Boolean).length / 400;
/** Long past its wait, well before it uses an item whatever happens. */
const READY = 7;
const SKILLS: readonly Skill[] = ['easy', 'normal', 'hard'];

describe('when a racer uses its item (M9.6)', () => {
  it('waits by its skill first: Easy 3 to 6 s, Normal 1.5 to 3 s, Hard not at all; each item its own time in between', () => {
    expect([USE.easy.wait, USE.normal.wait, USE.hard.wait]).toEqual([[3, 6], [1.5, 3], [0, 0]]);
    const gale = (skill: Skill, after: number): number => shareUsed(skill, { held: 'gale', after });
    expect(gale('hard', 0)).toBe(1);
    expect(gale('normal', 1.45)).toBe(0);
    expect(gale('easy', 2.95)).toBe(0);
    // Half way through the wait about half of them are over it, less those it misses.
    for (const skill of ['easy', 'normal'] as const) {
      const [from, to] = USE[skill].wait;
      const { notice } = USE[skill];
      expect(gale(skill, (from + to) / 2)).toBeCloseTo(notice / 2, 0.9);
      expect(gale(skill, to + 0.1)).toBeCloseTo(notice, 0.9);
    }
  });

  it('often misses its moment at Easy, sometimes at Normal, never at Hard', () => {
    const { easy, normal, hard } = USE;
    expect(hard.notice).toBe(1);
    expect(easy.notice).toBeLessThan(0.5);
    expect(normal.notice).toBeGreaterThan(easy.notice);
    expect(normal.notice).toBeLessThan(1);
  });

  it('uses nothing with nothing in its hand, before "go", while spun out or waiting to be put back, or with the button still down', () => {
    expect(presses('hard', { held: 'gale', after: READY })).toBe(true);
    expect(presses('hard', { held: 'gale', after: READY, acting: { held: null } })).toBe(false);
    expect(presses('hard', { held: 'gale', after: READY, mine: { racing: false } })).toBe(false);
    expect(presses('hard', { held: 'gale', after: READY, mine: { away: true } })).toBe(false);
    expect(presses('hard', { held: 'gale', after: READY, acting: { hitAt: 1000 + READY * perSecond - 5 } })).toBe(false);
    // An item is used as the button goes down, so it lets go first.
    expect(presses('hard', { held: 'gale', after: READY, acting: { pressed: true } })).toBe(false);
  });

  it('keeps no item for ever: past its longest time it uses it whatever is around', () => {
    // Alone, in a corner and boosting: no moment for any of these.
    const never = { boosting: true, mine: { along: 1010 } } as const;
    for (const skill of SKILLS) {
      for (const held of ['gust', 'seaweed', 'coconut', 'gull'] as const) {
        expect(presses(skill, { held, after: READY, ...never }), `${skill} ${held}`).toBe(false);
        expect(presses(skill, { held, after: USE[skill].longest + 0.1, ...never }), `${skill} ${held}`).toBe(true);
      }
      expect(presses(skill, { held: 'bubble', after: USE[skill].longest + 0.1 }), `${skill} bubble`).toBe(true);
    }
  });

  it('uses a Gust where no tight corner is just ahead, and not while already boosting', () => {
    const gust = (moment: Partial<Moment>): boolean => presses('hard', { held: 'gust', after: READY, ...moment });
    expect(gust({})).toBe(true);
    expect(gust({ mine: { along: 1000 - USE.gust.ahead + 5 } })).toBe(false);
    expect(gust({ mine: { along: 1000 - USE.gust.ahead - 5 } })).toBe(true);
    expect(gust({ mine: { along: 1070 } })).toBe(true);
    expect(gust({ boosting: true })).toBe(false);
    expect(gust({ acting: { galeUntil: 1e6 } })).toBe(false);
  });

  it('drops Seaweed when a kart is close behind it, in or near its lane', () => {
    const { behind, across } = USE.seaweed;
    const weed = (ahead: number, off = 0): boolean => presses('hard', { held: 'seaweed', after: READY, other: { ahead, across: off } });
    expect(weed(-behind + 1)).toBe(true);
    expect(weed(-behind + 1, across - 0.1)).toBe(true);
    expect(weed(-behind + 1, across + 0.1)).toBe(false);
    expect(weed(-behind - 1)).toBe(false);
    // Level with it, the drop would land behind both; ahead of it, never.
    expect(weed(-1)).toBe(false);
    expect(weed(10)).toBe(false);
  });

  it('drops none in or close to a tight corner, where karts hit would pile up', () => {
    const { clear } = USE.seaweed;
    const at = (along: number): boolean => presses('hard', { held: 'seaweed', after: READY, mine: { along }, other: { ahead: -10 } });
    const { drop } = config.items.seaweed;
    // The corner is from 1,000 m to 1,060 m; the seaweed lands `drop` behind the kart.
    expect(at(1000 - clear + drop - 4)).toBe(true);
    expect(at(1000 - clear + drop + 4)).toBe(false);
    expect(at(1030)).toBe(false);
    expect(at(1060 + clear + drop - 6)).toBe(false);
    expect(at(1060 + clear + drop + 4)).toBe(true);
  });

  it('puts its Bubble up for a gull on its way to it; Hard also for a kart close behind that holds something', () => {
    const gull = (ahead: number): Thing => ({ id: 1, kind: 'gull', owner: 0, bornAt: 1000 + (READY - 1) * perSecond, along: AT - ahead - config.items.gull.speed, off: 0, target: ME });
    for (const skill of ['normal', 'hard'] as const) {
      expect(shareUsed(skill, { held: 'bubble', after: 5 }), `${skill}, nothing coming`).toBe(0);
    }
    expect(presses('hard', { held: 'bubble', after: READY, things: [gull(60)] })).toBe(true);
    // Flying to somebody else.
    expect(presses('hard', { held: 'bubble', after: READY, things: [{ ...gull(60), target: 0 }] })).toBe(false);
    const near = -USE.bubble.behind + 1;
    expect(presses('hard', { held: 'bubble', after: READY, other: { ahead: near, holds: 'coconut' } })).toBe(true);
    expect(presses('hard', { held: 'bubble', after: READY, other: { ahead: near } })).toBe(false);
    expect(presses('normal', { held: 'bubble', after: 5, other: { ahead: near, holds: 'coconut' } })).toBe(false);
    // Otherwise after a while; Hard keeps it for its moment.
    expect(shareUsed('normal', { held: 'bubble', after: USE.normal.bubble + 0.1 })).toBeGreaterThan(0.5);
    expect(USE.hard.bubble).toBeGreaterThan(USE.normal.bubble);
  });

  it('rolls a Coconut at a kart ahead that is lined up, near enough, on road that keeps it so; a looser aim at a lower skill', () => {
    const { nearest, farthest } = USE.coconut;
    const roll = (skill: Skill, ahead: number, across = 0, mine: Partial<ItemKart> = {}): boolean => presses(skill, { held: 'coconut', after: READY, other: { ahead, across }, mine });
    expect(roll('hard', 25)).toBe(true);
    expect(roll('hard', farthest + 1)).toBe(false);
    expect(roll('hard', nearest - 1)).toBe(false);
    expect(roll('hard', -25)).toBe(false);
    const reach = config.items.coconut.reach;
    expect(roll('hard', 25, reach * USE.hard.aim - 0.05)).toBe(true);
    expect(roll('hard', 25, reach * USE.hard.aim + 0.05)).toBe(false);
    expect(USE.hard.aim).toBeLessThan(1);
    expect(USE.normal.aim).toBeGreaterThan(1);
    expect(USE.easy.aim).toBeGreaterThan(USE.normal.aim);
    // It would catch a kart 25 m ahead only after the corner: at 22 m/s nearer a second, about 85 m further on.
    expect(roll('hard', 25, 0, { along: 940 })).toBe(false);
    // Not at a kart that has finished.
    expect(presses('hard', { held: 'coconut', after: READY, other: { ahead: 25, kart: { racing: false } } })).toBe(false);
  });

  it('lets a Gull go when there is a kart ahead of it that the gull can catch', () => {
    const fly = (ahead: number, kart: Partial<ItemKart> = {}): boolean => presses('hard', { held: 'gull', after: READY, other: { ahead, kart } });
    const catches = (config.items.gull.speed - TOP) * config.items.gull.time;
    expect(fly(catches * 0.5)).toBe(true);
    expect(fly(catches * 1.1)).toBe(false);
    // The leader has none ahead; nor is a kart that has finished worth one.
    expect(fly(-50)).toBe(false);
    expect(fly(50, { racing: false })).toBe(false);
  });

  it('passes over karts gone from the race: a Gull goes for the next one ahead still in it, and nothing is aimed at them', () => {
    const start = startItems(rules, 3);
    const items: ItemsState = { ...start, clock: 1000 + READY * perSecond, karts: start.karts.map((own, k) => (k === ME ? { ...own, held: 'gull', tookAt: 1000 } : own)) };
    const at = (metres: number, place: number, over: Partial<ItemKart> = {}): ItemKart => ({ along: AT + metres, off: 0, speed: TOP, place, metres: AT + metres, racing: true, away: false, press: false, ...over });
    const fly = (first: Partial<ItemKart>, second: Partial<ItemKart>): boolean => createItemUser(world, rules, 'hard')(ME, false, [at(60, 1, first), at(0, 3), at(30, 2, second)], items);
    expect(fly({}, {})).toBe(true);
    expect(fly({}, { gone: true })).toBe(true);
    expect(fly({ gone: true }, { gone: true })).toBe(false);
    // The next one still in the race has finished, or is out of a gull's reach: no gull, whatever is nearer and gone.
    expect(fly({ racing: false }, { gone: true })).toBe(false);
    expect(fly({ metres: AT + 5000 }, { gone: true })).toBe(false);
    const roll = (gone: boolean): boolean => presses('hard', { held: 'coconut', after: READY, other: { ahead: 25, kart: { gone } } });
    expect([roll(false), roll(true)]).toEqual([true, false]);
  });

  it('is the same twice, and different for each kart, item and race', () => {
    const start = startItems(rules, 8);
    const used = (seed: number, kart: number, took: number): number => {
      const user = createItemUser(world, { ...rules, seed }, 'easy');
      const karts = start.karts.map((_, k): ItemKart => ({ along: 100 * k, off: 0, speed: TOP, place: 8 - k, metres: 100 * k, racing: true, away: false, press: false }));
      for (let clock = took; ; clock++) {
        const items: ItemsState = { ...start, clock, karts: start.karts.map((own, k) => (k === kart ? { ...own, held: 'gale', tookAt: took } : own)) };
        if (user(kart, false, karts, items)) return clock - took;
      }
    };
    expect(used(5, 3, 1000)).toBe(used(5, 3, 1000));
    expect(new Set([0, 1, 2, 3, 4, 5, 6, 7].map((k) => used(5, k, 1000))).size).toBeGreaterThan(4);
    expect(new Set([1000, 1001, 1002, 1003, 1004, 1005].map((took) => used(5, 3, took))).size).toBeGreaterThan(3);
    expect(new Set([1, 2, 3, 4, 5, 6].map((seed) => used(seed, 3, 1000))).size).toBeGreaterThan(3);
  });
});

describe('while its item rolls, and after (M9.18)', () => {
  const ROLL = config.items.roll;

  it('presses nothing before the item can be used, whatever it is and however long it has had it', () => {
    // A moment for every one of them: a kart close behind and close enough for a blast, and one to rob or to roll at.
    const moments: Record<ItemKind, Partial<Moment>> = {
      gust: {},
      seaweed: { other: { ahead: -8 } },
      bubble: { other: { ahead: -8, holds: 'gale' } },
      coconut: { other: { ahead: 25 } },
      gull: { other: { ahead: 25 } },
      gale: {},
      crab: { other: { ahead: -8 } },
      conch: { other: { ahead: -8 } },
      parrot: { other: { ahead: 25, holds: 'gale' } },
      wave: { other: { ahead: 25 } },
    };
    for (const held of ITEM_KINDS) {
      const at = (after: number, rolls: number): boolean => presses('hard', { held, after, rolls, ...moments[held] });
      expect(at(ROLL - 1 / perSecond, ROLL), held).toBe(false);
      expect(at(ROLL, ROLL), held).toBe(true);
      // Not even past the longest it keeps one.
      expect(at(USE.hard.longest + 1, USE.hard.longest + 2), held).toBe(false);
    }
  });

  it('counts its wait from there, by its skill', () => {
    const gale = (skill: Skill, after: number, rolls: number): number => shareUsed(skill, { held: 'gale', after, rolls });
    for (const skill of ['easy', 'normal'] as const) {
      const [from, to] = USE[skill].wait;
      const { notice } = USE[skill];
      expect(gale(skill, ROLL + from - 0.05, ROLL), skill).toBe(0);
      expect(gale(skill, ROLL + (from + to) / 2, ROLL), skill).toBeCloseTo(notice / 2, 0.9);
      expect(gale(skill, ROLL + to + 0.1, ROLL), skill).toBeCloseTo(notice, 0.9);
      // One a Parrot brought does not roll.
      expect(gale(skill, to + 0.1, 0), skill).toBeCloseTo(notice, 0.9);
    }
    expect(gale('hard', ROLL, ROLL)).toBe(1);
  });

  it('counts its looks, its Bubble and the longest it keeps an item from there too', () => {
    // The same item seen the same way as one that did not roll, that much later.
    for (const took of [1000, 1037, 1074, 1111, 1148, 1185]) {
      for (const after of [3.1, 3.6, 4.1, 4.6]) {
        const gale: Moment = { held: 'gale', after, rolls: 0, took };
        expect(presses('normal', { ...gale, after: after + 1.7, rolls: 1.7 })).toBe(presses('normal', gale));
      }
    }
    const { bubble, longest } = USE.normal;
    expect(shareUsed('normal', { held: 'bubble', after: bubble + ROLL - 0.1, rolls: ROLL })).toBe(0);
    expect(shareUsed('normal', { held: 'bubble', after: bubble + ROLL + 0.1, rolls: ROLL })).toBeGreaterThan(0.5);
    expect(shareUsed('normal', { held: 'gull', after: longest + ROLL - 0.1, rolls: ROLL })).toBe(0);
    expect(shareUsed('normal', { held: 'gull', after: longest + ROLL + 0.1, rolls: ROLL })).toBe(1);
  });

  it('counts from when it took the item where the step it is ready is not known, or is an older item\'s', () => {
    const { wait } = USE.easy;
    for (const readyAt of [-1, 400]) {
      expect(shareUsed('easy', { held: 'gale', after: wait[0] - 0.05, acting: { readyAt } })).toBe(0);
      expect(shareUsed('easy', { held: 'gale', after: wait[1] + 0.1, acting: { readyAt } })).toBeCloseTo(USE.easy.notice, 0.9);
    }
  });
});

describe('when a racer uses the four new items (M9.18)', () => {
  it('sees each one\'s moment seldom at Easy, mostly at Normal, always at Hard', () => {
    const moments: Moment[] = [
      { held: 'crab', after: READY, other: { ahead: -20 } },
      { held: 'conch', after: READY, other: { ahead: 5 } },
      { held: 'parrot', after: READY, other: { ahead: 100, holds: 'gust' } },
      { held: 'wave', after: READY, other: { ahead: 25 } },
    ];
    for (const moment of moments) for (const skill of SKILLS) expect(shareUsed(skill, moment), `${skill} ${moment.held}`).toBeCloseTo(USE[skill].notice, 0.9);
  });

  it('keeps a Crab, a Conch or a Wave with nobody to hit, until it has had it for its longest', () => {
    for (const skill of SKILLS) {
      for (const held of ['crab', 'conch', 'wave'] as const) {
        expect(shareUsed(skill, { held, after: READY }), `${skill} ${held}`).toBe(0);
        expect(shareUsed(skill, { held, after: USE[skill].longest + 0.1 }), `${skill} ${held}`).toBe(1);
      }
    }
  });

  it('drops a Crab for a kart behind it, however far across', () => {
    const { behind } = USE.crab;
    const crab = (ahead: number, across = 0, kart: Partial<ItemKart> = {}): boolean => presses('hard', { held: 'crab', after: READY, other: { ahead, across, kart } });
    expect(crab(-behind + 1)).toBe(true);
    expect(crab(-behind + 1, 9)).toBe(true);
    expect(crab(-behind - 1)).toBe(false);
    // It lands behind a kart level with it.
    expect(crab(-config.items.crab.drop + 1)).toBe(false);
    expect(crab(10)).toBe(false);
    expect(crab(-10, 0, { racing: false })).toBe(false);
    expect(crab(-10, 0, { gone: true })).toBe(false);
  });

  it('drops no Crab in or close to a tight corner', () => {
    const { clear } = USE.crab;
    const { drop } = config.items.crab;
    const at = (along: number): boolean => presses('hard', { held: 'crab', after: READY, mine: { along }, other: { ahead: -10 } });
    expect(at(1000 - clear + drop - 4)).toBe(true);
    expect(at(1000 - clear + drop + 4)).toBe(false);
    expect(at(1030)).toBe(false);
    expect(at(1060 + clear + drop - 6)).toBe(false);
    expect(at(1060 + clear + drop + 4)).toBe(true);
  });

  it('blows a Conch at a kart close by, ahead or behind, that something can hit', () => {
    const { within } = USE.conch;
    const conch = (ahead: number, across = 0, other: Partial<NonNullable<Moment['other']>> = {}): boolean => presses('hard', { held: 'conch', after: READY, other: { ahead, across, ...other } });
    for (const side of [1, -1]) {
      expect(conch(side * (within - 1))).toBe(true);
      expect(conch(side * (within + 1))).toBe(false);
      expect(conch(2, side * (within - 1))).toBe(true);
      expect(conch(2, side * (within + 1))).toBe(false);
    }
    expect(conch(5, 0, { acting: { galeUntil: 1e6 } })).toBe(false);
    expect(conch(5, 0, { acting: { safeUntil: 1e6 } })).toBe(false);
    expect(conch(5, 0, { kart: { away: true } })).toBe(false);
    expect(conch(5, 0, { kart: { racing: false } })).toBe(false);
    expect(conch(5, 0, { kart: { gone: true } })).toBe(false);
    // The blast reaches the corners of the square it looks in.
    expect(2 * within * within).toBeLessThan(config.items.conch.radius ** 2);
  });

  /** Something on its way to the racer, this many seconds off, as it stands `after` seconds from when the racer took its item. */
  const flying = (kind: 'gull' | 'coconut' | 'parrot', left: number, over: Partial<Thing> = {}, after = READY, took = 1000): Thing => {
    const clock = took + Math.round(after * perSecond);
    if (kind === 'parrot') return { id: 1, kind, owner: 0, bornAt: clock - Math.round((config.items.parrot.time - left) * perSecond), along: AT - 200, off: 0, target: ME, ...over };
    const { speed } = config.items[kind];
    // Let go a second before.
    return { id: 1, kind, owner: 0, bornAt: clock - perSecond, along: AT - left * (speed - TOP) - speed, off: 0, target: kind === 'gull' ? ME : -1, ...over };
  };

  it('blows a Conch at what flies at it, just before it arrives: a Gull, a Coconut in its lane, a Parrot', () => {
    const soon = USE.conch.gull;
    const clears = (thing: Thing, mine: Partial<ItemKart> = {}): boolean => presses('hard', { held: 'conch', after: READY, things: [thing], mine });
    for (const kind of ['gull', 'coconut', 'parrot'] as const) {
      expect(clears(flying(kind, soon - 0.05)), kind).toBe(true);
      expect(clears(flying(kind, soon + 0.05)), kind).toBe(false);
    }
    // At somebody else, in another lane, its own, gone past, or too slow to catch it.
    expect(clears(flying('gull', soon / 2, { target: 0 }))).toBe(false);
    expect(clears(flying('parrot', soon / 2, { target: 0 }))).toBe(false);
    expect(clears(flying('coconut', soon / 2, { off: config.items.coconut.reach + 0.1 }))).toBe(false);
    expect(clears(flying('coconut', soon / 2, { owner: ME }))).toBe(false);
    expect(clears(flying('coconut', -0.2))).toBe(false);
    expect(clears(flying('coconut', soon / 2), { speed: config.items.coconut.speed + 1 })).toBe(false);
    // A Parrot that has been, and is waited for; a Coconut whose time is up first.
    expect(clears(flying('parrot', -0.1))).toBe(false);
    const { speed, time } = config.items.coconut;
    const old = Math.round((time - 0.1) * perSecond);
    expect(clears(flying('coconut', soon / 2, { bornAt: 1000 + READY * perSecond - old, along: AT - (soon / 2) * (speed - TOP) - (speed * old) / perSecond }))).toBe(false);
    // What does not fly, and what a Conch does not stop.
    for (const kind of ['seaweed', 'crab', 'wave'] as const) expect(clears({ ...flying('gull', soon / 2), kind, target: -1 }), kind).toBe(false);
    // The blast is still going when it gets there, however fast it closes.
    expect(soon).toBeLessThan(config.items.conch.time);
  });

  it('misses most of what flies at it at Easy, some at Normal, none at Hard, over its whole way there', () => {
    const cleared = (skill: Skill, kind: 'gull' | 'coconut' | 'parrot'): number => {
      let count = 0;
      for (let i = 0; i < 400; i++) {
        const took = 1000 + 37 * i;
        const start = READY + (i % 30) / perSecond;
        let used = false;
        for (let step = 0; step < perSecond && !used; step++) {
          const after = start + step / perSecond;
          const bornAt = took + Math.round(start * perSecond) - perSecond;
          const left = 1 - (step + 1) / perSecond;
          const thing = flying(kind, left, {}, after, took);
          // The same one all the way: a Gull and a Coconut are put where they would be, whenever they were let go.
          const same = kind === 'parrot' ? thing : { ...thing, bornAt, along: thing.along - (config.items[kind].speed * step) / perSecond };
          used = presses(skill, { held: 'conch', after, took, things: [{ ...same, id: 500 + i }] });
        }
        if (used) count++;
      }
      return count / 400;
    };
    for (const kind of ['gull', 'coconut', 'parrot'] as const) {
      expect(cleared('hard', kind), kind).toBe(1);
      expect(cleared('normal', kind), kind).toBeCloseTo(USE.normal.notice, 0.9);
      expect(cleared('easy', kind), kind).toBeCloseTo(USE.easy.notice, 0.9);
    }
  });

  it('waits out its time with a Conch too, whatever flies at it', () => {
    expect(shareUsed('easy', { held: 'conch', after: USE.easy.wait[0] - 0.1, other: { ahead: 5 } })).toBe(0);
    for (let i = 0; i < 40; i++) {
      const took = 1000 + 37 * i;
      const after = USE.easy.wait[0] - 0.1;
      expect(presses('easy', { held: 'conch', after, took, things: [flying('gull', USE.conch.gull / 2, {}, after, took)] })).toBe(false);
    }
  });

  it('lets a Parrot go only when there is somebody to rob, however long it has had it', () => {
    const parrot = (skill: Skill, after: number, other: Moment['other']): boolean => presses(skill, { held: 'parrot', after, other });
    expect(parrot('hard', READY, { ahead: 300, holds: 'gust' })).toBe(true);
    // The leader robs behind it.
    expect(parrot('hard', READY, { ahead: -300, holds: 'gust' })).toBe(true);
    // Another Parrot too, with nothing else to take (`rob.ts`).
    expect(parrot('hard', READY, { ahead: 300, holds: 'parrot' })).toBe(true);
    for (const skill of SKILLS) {
      for (const after of [READY, USE[skill].longest + 0.1, 100]) {
        expect(parrot(skill, after, { ahead: 300 }), `${skill} ${after}`).toBe(false);
        expect(parrot(skill, after, { ahead: 300, holds: 'gust', acting: { readyAt: 1e6 } }), `${skill} ${after}`).toBe(false);
      }
      expect(parrot(skill, USE[skill].longest + 0.1, { ahead: 300, holds: 'gust' }), skill).toBe(true);
    }
  });

  it('sends a Wave at a kart ahead on the road, near enough, on road that stays gentle until it is there', () => {
    const { nearest, farthest } = USE.wave;
    const wave = (ahead: number, other: Partial<NonNullable<Moment['other']>> = {}, mine: Partial<ItemKart> = {}): boolean => presses('hard', { held: 'wave', after: READY, other: { ahead, ...other }, mine });
    expect(wave(nearest + 1)).toBe(true);
    expect(wave(nearest - 1)).toBe(false);
    expect(wave(farthest - 1)).toBe(true);
    expect(wave(farthest + 1)).toBe(false);
    expect(wave(-25)).toBe(false);
    // As wide as the road, 10 m either side, and no wider.
    expect(wave(25, { across: 9.5 })).toBe(true);
    expect(wave(25, { across: 10.5 })).toBe(false);
    // It would reach a kart 25 m ahead only after the corner, about 85 m further on.
    expect(wave(25, {}, { along: 940 })).toBe(false);
    expect(wave(25, {}, { along: 1070 })).toBe(true);
    expect(wave(25, { kart: { racing: false } })).toBe(false);
    expect(wave(25, { kart: { gone: true } })).toBe(false);
  });

  it('sends no Wave that would hit nobody: at a kart it cannot catch in its time, or that nothing can hit when it comes', () => {
    const { speed, time } = config.items.wave;
    const wave = (other: Partial<NonNullable<Moment['other']>>): boolean => presses('hard', { held: 'wave', after: READY, other: { ahead: 44, ...other } });
    expect(wave({})).toBe(true);
    expect(wave({ kart: { speed } })).toBe(false);
    expect(wave({ kart: { speed: speed - 44 / (time + 0.1) } })).toBe(false);
    expect(wave({ kart: { away: true } })).toBe(false);
    const now = 1000 + READY * perSecond;
    const there = now + (44 / (speed - TOP)) * perSecond;
    for (const until of ['galeUntil', 'safeUntil'] as const) {
      expect(wave({ acting: { [until]: Math.round(there) + 10 } }), until).toBe(false);
      // Over by then.
      expect(wave({ acting: { [until]: Math.round(there) - 10 } }), until).toBe(true);
    }
  });

  it('goes on the same when another computer takes the racer over part way', () => {
    // One racer all along, against one made new for every step: a kart closes in from behind while the item is held.
    for (const held of ITEM_KINDS) {
      for (const skill of SKILLS) {
        const start = startItems(rules, 2);
        const run = (fresh: boolean): string => {
          let user = createItemUser(world, rules, skill);
          let pressed = '';
          for (let step = 0; step < 16 * perSecond; step += 7) {
            const clock = 1000 + step;
            const mine: ItemKart = { along: AT, off: 0, speed: TOP, place: 1, metres: AT, racing: true, away: false, press: false };
            const other: ItemKart = { ...mine, along: AT - 60 + step / 10, metres: AT - 60 + step / 10, place: 2 };
            const items: ItemsState = { ...start, clock, karts: [{ ...start.karts[0]!, held: 'gust' }, { ...start.karts[1]!, held, tookAt: 1000, readyAt: 1000 + Math.round(config.items.roll * perSecond) }] };
            if (fresh) user = createItemUser(world, rules, skill);
            pressed += user(ME, false, [other, mine], items) ? '1' : '0';
          }
          return pressed;
        };
        expect(run(true), `${skill} ${held}`).toBe(run(false));
      }
    }
  });
});
