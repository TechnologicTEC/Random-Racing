/**
 * When a computer racer uses its item (M9.6). Tane: racers use items on you exactly as on any other kart, timed by their
 * skill. A racer never steers for a box or round seaweed; it only chooses the moment to press the button.
 *
 * It waits a while from when its item can be used, once a box's has rolled (M9.18), then uses it at the first moment that
 * makes sense for that item; a lower skill waits longer, aims looser and misses many of its moments; and none keeps an
 * item for ever, but a Parrot with nobody to rob. Whatever differs between two racers is hashed from the race's seed, the
 * kart and the step it took the item, and nothing is remembered from step to step: a computer that takes a racer over goes
 * on exactly as the last one would have.
 */
import { createHasher } from '../../core/hash';
import { lerp } from '../../core/scalar';
import type { WorldResult } from '../../gen/types';
import type { Skill } from '../bot/racer';
import { robTarget } from './rob';
import { effectOf, gullArrives, thingPlace, type ItemRules } from './rules';
import { EFFECT, type ItemKart, type ItemsState, type KartItems, type Thing } from './types';

/** Whether racer `me` presses the item button on the next step, from the race as it stands; `boosting`, whether a boost of its own runs. */
export type ItemUser = (me: number, boosting: boolean, karts: readonly ItemKart[], items: ItemsState) => boolean;

/** A racer's use of its items on an island (see the file's comment). */
export function createItemUser(world: Pick<WorldResult, 'track'>, rules: ItemRules, skill: Skill): ItemUser {
  const { line } = world.track.candidates[world.track.winnerIndex]!;
  const { length, dt, seed } = rules;
  const use = rules.items.racers;
  const own = use[skill];

  const wrap = (along: number): number => ((along % length) + length) % length;
  /** Metres from one place on the lap to another, the nearer way round: negative behind. */
  const gapTo = (from: number, to: number): number => {
    const gap = wrap(to - from);
    return gap > length / 2 ? gap - length : gap;
  };
  /** Whether the road bends no tighter than `radius` from a place on the lap to `metres` further on. */
  const gentle = (along: number, metres: number, radius: number): boolean => {
    const first = Math.floor(along / line.spacing);
    for (let k = 0; k * line.spacing <= metres; k++) if (Math.abs(line.curvature[(first + k) % line.count]!) * radius > 1) return false;
    return true;
  };

  /** Whether nothing can hit a kart at a step, from what acts on it now: in a Gale, or safe after a hit. */
  const spared = (kart: KartItems, clock: number): boolean => clock < kart.galeUntil || clock < kart.safeUntil;

  /** Seconds until a thing that flies or rolls at racer `me` is there; null for one that is not coming, or that a Conch does not stop. */
  const arrives = (thing: Thing, me: number, karts: readonly ItemKart[], items: ItemsState): number | null => {
    const mine = karts[me]!;
    const secondsLeft = (steps: number): number => (thing.bornAt + steps - items.clock) * dt;
    switch (thing.kind) {
      case 'gull':
        return gullArrives({ ...items, things: [thing] }, me, karts, rules);
      case 'coconut': {
        const { speed, reach } = rules.items.coconut;
        const at = thingPlace(thing, items.clock, karts, rules);
        const ahead = gapTo(at.along, mine.along);
        if (thing.owner === me || Math.abs(mine.off - at.off) > reach || ahead < 0 || mine.speed >= speed) return null;
        const seconds = ahead / (speed - mine.speed);
        return seconds < secondsLeft(rules.steps.coconut) ? seconds : null;
      }
      case 'parrot': {
        // Its flight alone: after it the bird has been, and only word of what it found is waited for.
        const seconds = secondsLeft(rules.items.parrot.time / dt);
        return thing.target === me && seconds > 0 ? seconds : null;
      }
      default:
        return null;
    }
  };

  /**
   * Whether it sees something about to reach it that a Conch would clear. Each such thing is seen or missed once, for its
   * whole way: looked for every `look` as other moments are, even an Easy racer would see most of them in time.
   */
  const threatened = (me: number, karts: readonly ItemKart[], items: ItemsState): boolean =>
    items.things.some((thing) => {
      const seconds = arrives(thing, me, karts, items);
      return seconds !== null && seconds <= use.conch.gull && share(seed, me, items.karts[me]!.tookAt, thing.owner, thing.id) < own.notice;
    });

  /** Whether this is a moment for what it holds. */
  const makesSense = (me: number, boosting: boolean, karts: readonly ItemKart[], items: ItemsState, heldFor: number): boolean => {
    const mine = karts[me]!;
    const others = karts.flatMap((kart, k) => (k !== me && kart.racing && !kart.gone ? [{ k, kart, ahead: gapTo(mine.along, kart.along), across: Math.abs(kart.off - mine.off) }] : []));
    switch (items.karts[me]!.held) {
      case null:
        return false;
      case 'gust': {
        const pushed = (effectOf(items.karts[me]!, items.clock, rules) & (EFFECT.gust | EFFECT.gale)) !== 0;
        return !boosting && !pushed && gentle(mine.along, use.gust.ahead, use.gust.radius);
      }
      case 'seaweed': {
        const { behind, across, clear, radius } = use.seaweed;
        if (!gentle(wrap(mine.along - rules.items.seaweed.drop - clear), 2 * clear, radius)) return false;
        return others.some((other) => other.ahead < -rules.items.seaweed.drop && other.ahead >= -behind && other.across <= across);
      }
      case 'bubble': {
        const gull = gullArrives(items, me, karts, rules);
        if (gull !== null && gull <= use.bubble.gull) return true;
        if (own.wary && others.some((other) => other.ahead < 0 && other.ahead >= -use.bubble.behind && items.karts[other.k]!.held !== null)) return true;
        return heldFor >= own.bubble;
      }
      case 'coconut': {
        const { nearest, farthest, radius } = use.coconut;
        const { speed, reach } = rules.items.coconut;
        return others.some(({ kart, ahead, across }) => {
          if (ahead < nearest || ahead > farthest || across > reach * own.aim || kart.speed >= speed) return false;
          // The road it rolls along before it is there, the kart driving on meanwhile.
          return gentle(mine.along, (ahead / (speed - kart.speed)) * speed, radius);
        });
      }
      case 'gull': {
        const { speed, time } = rules.items.gull;
        // The kart it would fly to (`rules.ts`): the next one ahead still in the race, and none if that one has finished.
        const next = karts.reduce<ItemKart | null>((best, kart) => (!kart.gone && kart.place < mine.place && (!best || kart.place > best.place) ? kart : best), null);
        return next !== null && next.racing && next.metres - mine.metres <= (speed - next.speed) * time * use.gull.within;
      }
      case 'gale':
        return true;
      case 'crab': {
        // As Seaweed, but it crosses the road: how far across the kart behind is does not matter.
        const { behind, clear, radius } = use.crab;
        const { drop } = rules.items.crab;
        return gentle(wrap(mine.along - drop - clear), 2 * clear, radius) && others.some((other) => other.ahead < -drop && other.ahead >= -behind);
      }
      case 'conch': {
        const { within } = use.conch;
        return others.some(({ k, kart, ahead, across }) => Math.abs(ahead) <= within && across <= within && !kart.away && !spared(items.karts[k]!, items.clock));
      }
      case 'parrot':
        // Somebody to rob: seen to before this.
        return true;
      case 'wave': {
        const { nearest, farthest, radius } = use.wave;
        const { speed, time } = rules.items.wave;
        return others.some(({ k, kart, ahead }) => {
          const half = rules.half[Math.floor(kart.along / rules.spacing) % rules.half.length]!;
          if (ahead < nearest || ahead > farthest || Math.abs(kart.off) > half || kart.away || kart.speed >= speed) return false;
          const seconds = ahead / (speed - kart.speed);
          return seconds <= time && !spared(items.karts[k]!, items.clock + seconds / dt) && gentle(mine.along, seconds * speed, radius);
        });
      }
    }
  };

  return (me, boosting, karts, items) => {
    const mine = items.karts[me]!;
    const { racing, away } = karts[me]!;
    // An item is used as the button goes down, so after a press it lets go; and a press while spun out is lost.
    if (mine.held === null || mine.pressed || !racing || away || effectOf(mine, items.clock, rules) & EFFECT.spun) return false;
    // A Parrot with nobody to rob stays in the hand (`rules.ts`), so pressing it would go on for ever.
    if (mine.held === 'parrot' && robTarget(me, karts, items.karts, items.clock) < 0) return false;
    // Not known for a kart taken over: -1, or the step of an item before this one. Then from when it was taken.
    const readyAt = Math.max(mine.tookAt, mine.readyAt);
    if (items.clock < readyAt) return false;
    const heldFor = (items.clock - readyAt) * dt;
    if (heldFor >= own.longest) return true;
    if (heldFor < lerp(own.wait[0], own.wait[1], share(seed, me, mine.tookAt, -1))) return false;
    if (mine.held === 'conch' && threatened(me, karts, items)) return true;
    if (share(seed, me, mine.tookAt, Math.floor(heldFor / use.look)) >= own.notice) return false;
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
