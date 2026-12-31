import type { ItemsLook, ProgressConfig } from '../config';
import type { CenterLine } from '../gen/types';
import { onRoad, type ItemsShown } from '../render/itemPlaces';
import type { KartItemLook } from '../render/kartItems';
import { effectOf, thingPlace, type ItemRules } from '../sim/items/rules';
import { EFFECT, type ItemKart, type ItemsState, type KartItems, type ThingKind } from '../sim/items/types';
import type { RoadWorld } from '../sim/items/road';
import type { Vec3 } from '../sim/quat';
import { placeOnLap } from '../sim/track/progress';
import type { TimesTaken } from './itemCard';

/**
 * A race's items as the page shows them (M9.9), pure: the rules' state (`Racing.items`, online `Session.items`) turned
 * into what the view draws, at the moment the karts are drawn (whole steps, or part way between the last two).
 */

/** The seeds a race's items are dealt from: whole numbers under this. */
const SEEDS = 2 ** 32;

/** `itemseed=7` (M9.9, for tests): the seed every race's items are dealt from; null when left out or not a whole number the rules can use. */
export function askedItemSeed(params: URLSearchParams): number | null {
  const text = params.get('itemseed');
  if (text === null || !/^\d+$/.test(text)) return null;
  const seed = Number(text);
  return seed < SEEDS ? seed : null;
}

/** A new race's items' seed, from a random number of 0 up to 1 (the page's: the simulation never draws one). */
export function drawItemSeed(random: () => number): number {
  return Math.floor(random() * SEEDS);
}

/** Long enough for a box to have been there for good. */
const LONG = 1e6;

/**
 * What the view's `setItems` is given for a race: made once for each, as its boxes never move.
 *
 * `drawnAt` is where each kart is drawn, in field order (null for one that is not; M9.19): what goes by where a kart is,
 * a Conch's blast, a Parrot and a Gull, is then drawn by the kart as it is seen. That is up to a step before where the
 * rules have it, and for one from the network a fifth of a second or so, 10 m on the straight.
 */
export function createItemsShown(
  world: RoadWorld,
  rules: ItemRules,
  progress: ProgressConfig,
): (state: ItemsState, moment: number, karts: readonly ItemKart[], drawnAt?: readonly (Vec3 | null)[]) => ItemsShown {
  const { line } = world.track.candidates[world.track.winnerIndex]!;
  const spots = rules.boxes.map(({ along, off }) => {
    const { position, normal } = onRoad(world, along, off);
    return { position, normal };
  });
  return (state, moment, rulesKarts, drawnAt) => {
    const karts = drawnAt && state.things.some(({ kind }) => FOLLOWS.has(kind)) ? rulesKarts.map((kart, k) => asDrawn(kart, drawnAt[k], line, progress)) : rulesKarts;
    return {
      boxes: state.boxes.map(({ backAt }, k) => {
        const up = backAt <= state.clock;
        const since = up ? (backAt === 0 ? LONG : moment - backAt) : moment - (backAt - rules.steps.back);
        return { ...spots[k]!, up, since: Math.max(0, since) };
      }),
      things: state.things.map((thing) => {
        const { along, off } = thingPlace(thing, moment, karts, rules);
        return { key: `${thing.owner}:${thing.id}`, kind: thing.kind, ...onRoad(world, along, off), age: Math.max(0, moment - thing.bornAt) };
      }),
      moment,
    };
  };
}

/** The things that are where a kart is, or go to one: the rest go by their launch and the clock alone. */
const FOLLOWS: ReadonlySet<ThingKind> = new Set(['conch', 'parrot', 'gull']);

/** A kart as the rules see it, but at the place on the lap where it is drawn. */
function asDrawn(kart: ItemKart, at: Vec3 | null | undefined, line: CenterLine, progress: ProgressConfig): ItemKart {
  if (!at) return kart;
  const { along, off } = placeOnLap(line, at.x, at.z, Math.round(kart.along / line.spacing), progress);
  return { ...kart, along, off };
}

/** What the items do to how a kart is drawn at a moment, for `kartPose`; undefined when nothing does, and the kart is then drawn as in a race without items. */
export function kartItemLook(kart: KartItems, moment: number, rules: ItemRules, look: Pick<ItemsLook, 'appear' | 'box'>): KartItemLook | undefined {
  return lookOf(kart, effectOf(kart, moment, rules), bubbleWhole(kart, moment, rules, look), moment, rules);
}

/**
 * The same for a kart from the network (M9.11), at the moment it is drawn: a little behind the race (`Session.behind`).
 * Its Gust, Gale and Bubble are what its own computer sends with where it is (`effect`, `DrawnKart.effect`), so they come
 * and go with the kart drawn, and are right though news of them was lost; the steps they are stamped with say only how
 * far a bubble has grown or faded, and when a hit was.
 */
export function networkItemLook(kart: KartItems, effect: number, moment: number, rules: ItemRules, look: Pick<ItemsLook, 'appear' | 'box'>): KartItemLook | undefined {
  const up = moment < kart.bubbleUntil;
  const whole = bubbleWhole(kart, moment, rules, look);
  // Its record and what is known of its bubble agree but for a moment, or for news lost: then the record is right.
  const bubble = effect & EFFECT.bubble ? (up ? whole : 1) : up ? 0 : whole;
  return lookOf(kart, (effect & ~EFFECT.spun) | (effectOf(kart, moment, rules) & EFFECT.spun), bubble, moment, rules);
}

/** A kart's look from what acts on it (`EFFECT`'s bits) and how whole its bubble is. */
function lookOf(kart: KartItems, acts: number, bubble: number, moment: number, rules: ItemRules): KartItemLook | undefined {
  const spun = (acts & EFFECT.spun) !== 0 && moment >= kart.hitAt;
  const gale = (acts & EFFECT.gale) !== 0;
  const gust = (acts & EFFECT.gust) !== 0 && !gale;
  if (!spun && !gale && !gust && bubble === 0) return undefined;
  const hitFor = spun ? moment - kart.hitAt : -1;
  return { spin: spun ? hitFor / rules.steps.spin : 0, bubble, gust, gale, hitFor };
}

/** How whole a kart's bubble is, 0 to 1: up over `appear` steps, and gone as a taken box is, over `box.pop`, once it pops or its time is up. */
function bubbleWhole({ bubbleUntil, poppedAt }: KartItems, moment: number, { steps }: ItemRules, { appear, box }: Pick<ItemsLook, 'appear' | 'box'>): number {
  const share = (value: number): number => Math.min(1, Math.max(0, value));
  if (bubbleUntil >= 0 && moment < bubbleUntil) return share((moment - (bubbleUntil - steps.bubble)) / appear);
  const ended = Math.max(bubbleUntil, poppedAt);
  return ended < 0 ? 0 : share(1 - (moment - ended) / box.pop);
}

/** How often you have taken each item, with what your kart has taken since it was last looked at (`was`; null the first time). */
export function countTaken(times: TimesTaken, was: KartItems | null, now: KartItems): TimesTaken {
  if (now.tookAt <= (was?.tookAt ?? -1)) return times;
  // Used already, if it is no longer held; lost at the finish, if neither.
  const item = now.held ?? (now.usedAt > now.tookAt ? now.used : null);
  return item === null ? times : { ...times, [item]: (times[item] ?? 0) + 1 };
}
