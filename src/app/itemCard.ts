import { config, type ItemsConfig } from '../config';
import type { ItemKind, KartItems } from '../sim/items/types';

/**
 * What the item card in the bottom left says (M9.7), pure: the item your kart holds and the key that uses it, what acts
 * on the kart now, and a warning. Worked out from the kart's items and the item clock alone, so the page only draws it.
 * Its words stay the same until something happens; only the bars (`ActingItem.left`) move on every step.
 */

/** What each item is called. */
export const ITEM_NAMES: Readonly<Record<ItemKind, string>> = { gust: 'Gust', seaweed: 'Seaweed', bubble: 'Bubble', coconut: 'Coconut', gull: 'Gull', gale: 'Gale', crab: 'Crab', conch: 'Conch', parrot: 'Parrot', wave: 'Big Wave' };

/** Each item's picture: its file in `public/items/icons/`. */
export const ITEM_ICONS: Readonly<Record<ItemKind, string>> = {
  gust: 'wind-slap.svg',
  seaweed: 'algae.svg',
  bubble: 'bubbles.svg',
  coconut: 'coconuts.svg',
  gull: 'seagull.svg',
  gale: 'whirlwind.svg',
  // Stand-ins until their own come (M9.16).
  crab: 'algae.svg',
  conch: 'bubbles.svg',
  parrot: 'seagull.svg',
  wave: 'whirlwind.svg',
};

/** What each item does, in a few words (Claude's, for Tane to judge). */
export const ITEM_HINTS: Readonly<Record<ItemKind, string>> = {
  gust: 'A burst of speed',
  seaweed: 'Drops behind you',
  bubble: 'Takes one hit for you',
  coconut: 'Rolls ahead in your lane',
  gull: 'Hits the kart one place ahead',
  gale: 'Big speed, and nothing can hit you',
  crab: 'Scuttles across the road behind you',
  conch: 'Spins out everyone close to you',
  parrot: 'Steals an item and brings it to you',
  wave: 'Rolls ahead across the whole road',
};

/** What an item does is said this many times it is taken, then no more. */
export const HINT_TIMES = 3;

/** The items that act on their own kart for a while. */
export type ActingKind = Extract<ItemKind, 'gust' | 'gale' | 'bubble'>;

/** The item held: the card's main part. */
export interface HeldItem {
  kind: ItemKind;
  /** Its picture's file name (`ITEM_ICONS`). */
  icon: string;
  name: string;
  /** The key or button that uses it, drawn as a key: "E", or "LB" on a controller. */
  key: string;
  /** What it does, small under its name; '' once it has been taken often enough. */
  hint: string;
}

/** Something acting on the kart now: a name with a small bar. */
export interface ActingItem {
  kind: ActingKind;
  name: string;
  /** How much of its time is left, for the bar's width: 1 full, towards 0. The one part that changes on every step. */
  left: number;
}

/** What the item card shows. */
export interface ItemCard {
  /** Whether the card is there at all: not when every part below is empty. */
  shown: boolean;
  /** Null when nothing is held. */
  held: HeldItem | null;
  /** A line each, in this order; empty when nothing acts. */
  acting: ActingItem[];
  /** One line in the warning colour, "Hit!" or "Gull behind you!"; '' for none. */
  alert: string;
}

/** How often this driver has taken each item, the one held now included; one never taken may be left out. */
export type TimesTaken = Readonly<Partial<Record<ItemKind, number>>>;

/**
 * The item card for a kart's items at a step of the item clock.
 *
 * @param gullIn seconds until a gull reaches the kart (`gullArrives`), or null when none is coming
 * @param times how often each item has been taken: what the one held does is said the first `HINT_TIMES` times
 * @param key what the item button is called: the keyboard's, or the controller's while one is used
 */
export function itemCard(
  kart: KartItems,
  clock: number,
  stepsPerSecond: number,
  gullIn: number | null,
  times: TimesTaken,
  key = 'E',
  cfg: { items: Pick<ItemsConfig, 'gust' | 'gale' | 'bubble' | 'gull' | 'hit'> } = config,
): ItemCard {
  const { items } = cfg;
  const kind = kart.held;
  const held: HeldItem | null =
    kind === null ? null : { kind, icon: ITEM_ICONS[kind], name: ITEM_NAMES[kind], key, hint: (times[kind] ?? 0) <= HINT_TIMES ? ITEM_HINTS[kind] : '' };

  const acting: ActingItem[] = [];
  const add = (acts: ActingKind, until: number): void => {
    if (clock < until) acting.push({ kind: acts, name: ITEM_NAMES[acts], left: Math.min(1, (until - clock) / Math.round(items[acts].time * stepsPerSecond)) });
  };
  // A Gust used in a Gale waits behind it (`rules.ts`): only the one that pushes is shown.
  if (clock < kart.galeUntil) add('gale', kart.galeUntil);
  else add('gust', kart.gustUntil);
  add('bubble', kart.bubbleUntil);

  // Spun out, a gull cannot hit the kart again: the hit is what there is to say.
  const spun = kart.hitAt >= 0 && clock < kart.hitAt + Math.round(items.hit.time * stepsPerSecond);
  const alert = spun ? 'Hit!' : gullIn !== null && gullIn <= items.gull.warn ? 'Gull behind you!' : '';
  return { shown: held !== null || acting.length > 0 || alert !== '', held, acting, alert };
}
