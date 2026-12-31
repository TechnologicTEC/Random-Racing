/**
 * When a computer racer uses its item (M9.6). Tane: racers use items on you exactly as on any other kart, timed by their
 * skill. A racer never steers for a box or round seaweed; it only chooses the moment to press the button.
 *
 * It waits a while after taking an item, then uses it at the first moment that makes sense for that item; a lower skill
 * waits longer, aims looser and misses many of its moments; and none keeps an item for ever. Whatever differs between
 * two racers is hashed from the race's seed, the kart and the step it took the item, and nothing is remembered from step
 * to step: a computer that takes a racer over goes on exactly as the last one would have.
 */
import { createHasher } from '../../core/hash';
import { lerp } from '../../core/scalar';
import type { WorldResult } from '../../gen/types';
import type { Skill } from '../bot/racer';
import { effectOf, gullArrives, type ItemRules } from './rules';
import { EFFECT, type ItemKart, type ItemsState } from './types';

/** How a racer of one skill uses its items. Times in seconds since it took the item. */
export interface UseSkill {
  /** It uses an item no sooner than this: each item its own time between the two. */
  wait: readonly [number, number];
  /** The share of its looks (`look`) in which it sees its moment; it misses the rest. */
  notice: number;
  /** How far across from it a kart ahead may be when it lets a Coconut go, as a share of the Coconut's own reach: over 1, some miss. */
  aim: number;
  /** With no gull coming, its Bubble goes up after this. */
  bubble: number;
  /** Whether it puts its Bubble up for a kart close behind that holds something. */
  wary: boolean;
  /** It uses any item after this, whatever is around. */
  longest: number;
}

/** The racers' use of items: M9.6's numbers, for `config.items`. Distances in metres. */
export const RACER_USE: Readonly<Record<Skill, UseSkill>> & {
  /** A racer looks for its moment once every this many seconds, and sees it or misses it for all of them. */
  look: number;
  /** A Gust: no bend tighter than `radius` within `ahead`. */
  gust: { ahead: number; radius: number };
  /** Seaweed: a kart up to `behind` behind (past where the Seaweed lands), and no further than `across` to the side. */
  seaweed: { behind: number; across: number };
  /** A Bubble: a gull no further off than `gull` seconds; for a wary racer, a kart no further than `behind` holding something. */
  bubble: { gull: number; behind: number };
  /** A Coconut: a kart from `nearest` to `farthest` ahead, and no bend tighter than `radius` before the Coconut is there. */
  coconut: { nearest: number; farthest: number; radius: number };
  /** A Gull: one that needs no more than this share of its time to reach the kart ahead. */
  gull: { within: number };
} = {
  easy: { wait: [3, 6], notice: 0.35, aim: 2.5, bubble: 7, wary: false, longest: 15 },
  normal: { wait: [1.5, 3], notice: 0.7, aim: 1.5, bubble: 8, wary: false, longest: 15 },
  hard: { wait: [0, 0], notice: 1, aim: 0.8, bubble: 20, wary: true, longest: 20 },
  look: 0.5,
  gust: { ahead: 100, radius: 110 },
  seaweed: { behind: 25, across: 2 },
  bubble: { gull: 6, behind: 30 },
  coconut: { nearest: 5, farthest: 50, radius: 150 },
  gull: { within: 0.8 },
};

/** Whether racer `me` presses the item button on the next step, from the race as it stands; `boosting`, whether a boost of its own runs. */
export type ItemUser = (me: number, boosting: boolean, karts: readonly ItemKart[], items: ItemsState) => boolean;

/** A racer's use of its items on an island (see the file's comment). */
export function createItemUser(world: Pick<WorldResult, 'track'>, rules: ItemRules, skill: Skill): ItemUser {
  const { line } = world.track.candidates[world.track.winnerIndex]!;
  const { length, dt, seed } = rules;
  const own = RACER_USE[skill];

  /** Metres from one place on the lap to another, the nearer way round: negative behind. */
  const gapTo = (from: number, to: number): number => {
    const gap = (((to - from) % length) + length) % length;
    return gap > length / 2 ? gap - length : gap;
  };
  /** Whether the road bends no tighter than `radius` from a place on the lap to `metres` further on. */
  const gentle = (along: number, metres: number, radius: number): boolean => {
    const first = Math.floor(along / line.spacing);
    for (let k = 0; k * line.spacing <= metres; k++) if (Math.abs(line.curvature[(first + k) % line.count]!) * radius > 1) return false;
    return true;
  };

  /** Whether this is a moment for what it holds. */
  const makesSense = (me: number, boosting: boolean, karts: readonly ItemKart[], items: ItemsState, heldFor: number): boolean => {
    const mine = karts[me]!;
    const others = karts.flatMap((kart, k) => (k !== me && kart.racing ? [{ k, kart, ahead: gapTo(mine.along, kart.along), across: Math.abs(kart.off - mine.off) }] : []));
    switch (items.karts[me]!.held) {
      case null:
        return false;
      case 'gust': {
        const pushed = (effectOf(items.karts[me]!, items.clock, rules) & (EFFECT.gust | EFFECT.gale)) !== 0;
        return !boosting && !pushed && gentle(mine.along, RACER_USE.gust.ahead, RACER_USE.gust.radius);
      }
      case 'seaweed': {
        const { behind, across } = RACER_USE.seaweed;
        return others.some((other) => other.ahead < -rules.items.seaweed.drop && other.ahead >= -behind && other.across <= across);
      }
      case 'bubble': {
        const gull = gullArrives(items, me, karts, rules);
        if (gull !== null && gull <= RACER_USE.bubble.gull) return true;
        if (own.wary && others.some((other) => other.ahead < 0 && other.ahead >= -RACER_USE.bubble.behind && items.karts[other.k]!.held !== null)) return true;
        return heldFor >= own.bubble;
      }
      case 'coconut': {
        const { nearest, farthest, radius } = RACER_USE.coconut;
        const { speed, reach } = rules.items.coconut;
        return others.some(({ kart, ahead, across }) => {
          if (ahead < nearest || ahead > farthest || across > reach * own.aim || kart.speed >= speed) return false;
          // The road it rolls along before it is there, the kart driving on meanwhile.
          return gentle(mine.along, (ahead / (speed - kart.speed)) * speed, radius);
        });
      }
      case 'gull': {
        const { speed, time } = rules.items.gull;
        return others.some(({ kart }) => kart.place === mine.place - 1 && kart.metres - mine.metres <= (speed - kart.speed) * time * RACER_USE.gull.within);
      }
      case 'gale':
        return true;
    }
  };

  return (me, boosting, karts, items) => {
    const mine = items.karts[me]!;
    const { racing, away } = karts[me]!;
    // An item is used as the button goes down, so after a press it lets go; and a press while spun out is lost.
    if (mine.held === null || mine.pressed || !racing || away || effectOf(mine, items.clock, rules) & EFFECT.spun) return false;
    const heldFor = (items.clock - mine.tookAt) * dt;
    if (heldFor >= own.longest) return true;
    if (heldFor < lerp(own.wait[0], own.wait[1], share(seed, me, mine.tookAt, -1))) return false;
    if (share(seed, me, mine.tookAt, Math.floor(heldFor / RACER_USE.look)) >= own.notice) return false;
    return makesSense(me, boosting, karts, items, heldFor);
  };
}

/** A number from 0 up to 1 out of whole numbers, its bits stirred as a deal's are (`deal.ts`). */
function share(...values: number[]): number {
  let h = parseInt(createHasher().numbers(values).digest(), 16);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
