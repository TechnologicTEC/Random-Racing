import { describe, expect, it } from 'vitest';
import { config } from '../../config';
import type { Skill } from '../bot/racer';
import { createItemUser } from './racerUse';
import type { RoadWorld } from './road';
import type { RowsWorld } from './rows';
import { createItemRules, startItems } from './rules';
import type { ItemKart, ItemKind, ItemsState, KartItems, Thing } from './types';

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
  /** Seconds it has held it. */
  after: number;
  /** The racer's own kart, and what acts on it. */
  mine?: Partial<ItemKart>;
  acting?: Partial<KartItems>;
  boosting?: boolean;
  /** Another kart, 0: this far ahead of it (negative behind), across from it, holding what. */
  other?: { ahead: number; across?: number; holds?: ItemKind; kart?: Partial<ItemKart> };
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
    karts: [{ ...start.karts[0]!, held: moment.other?.holds ?? null }, { ...start.karts[1]!, held: moment.held, tookAt: took, ...moment.acting }],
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
