import type { ItemsLook } from '../config';
import { onRoad, type ItemsShown } from '../render/itemPlaces';
import type { KartItemLook } from '../render/kartItems';
import { effectOf, thingPlace, type ItemRules } from '../sim/items/rules';
import { EFFECT, type ItemKart, type ItemNews, type ItemsState, type KartItems } from '../sim/items/types';
import type { RoadWorld } from '../sim/items/road';
import type { TimesTaken } from './itemCard';

/**
 * A race's items as the page shows them (M9.9), pure: the rules' state (`Racing.items`) turned into what the view draws,
 * at the moment the karts are drawn (whole steps, or part way between the last two).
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

/** What the view's `setItems` is given for a race: made once for each, as its boxes never move. */
export function createItemsShown(world: RoadWorld, rules: ItemRules): (state: ItemsState, moment: number, karts: readonly ItemKart[]) => ItemsShown {
  const spots = rules.boxes.map(({ along, off }) => {
    const { position, normal } = onRoad(world, along, off);
    return { position, normal };
  });
  return (state, moment, karts) => ({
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
  });
}

/** What the items do to how a kart is drawn at a moment, for `kartPose`; undefined when nothing does, and the kart is then drawn as in a race without items. */
export function kartItemLook(kart: KartItems, moment: number, rules: ItemRules, look: Pick<ItemsLook, 'appear' | 'box'>): KartItemLook | undefined {
  const acts = effectOf(kart, moment, rules);
  const spun = (acts & EFFECT.spun) !== 0 && moment >= kart.hitAt;
  const gale = (acts & EFFECT.gale) !== 0;
  const gust = (acts & EFFECT.gust) !== 0 && !gale;
  const bubble = bubbleWhole(kart, moment, rules, look);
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

/** How often you (kart 0) have taken each item, with this news in. */
export function countTaken(times: TimesTaken, news: readonly ItemNews[]): TimesTaken {
  const yours = news.filter((item) => item.type === 'take' && item.kart === 0);
  if (yours.length === 0) return times;
  const next = { ...times };
  for (const { item } of yours) next[item] = (next[item] ?? 0) + 1;
  return next;
}
