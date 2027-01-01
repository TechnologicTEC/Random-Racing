import { config, type ItemsConfig } from '../config';
import { ITEM_KINDS, type ItemKind, type KartItems } from '../sim/items/types';

/**
 * What the item card in the bottom left says (M9.7), pure: the item your kart holds and the key that uses it, what acts
 * on the kart now, and a warning. Worked out from the kart's items and the item clock alone, so the page only draws it.
 * Its words stay the same until something happens; only the bars (`ActingItem.left`) move on every step. What a box gave
 * rolls first (M9.16): the pictures of all ten, one after another, landing on it.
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
  crab: 'sad-crab.svg',
  conch: 'spiral-shell.svg',
  parrot: 'parrot-head.svg',
  wave: 'big-wave.svg',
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
  conch: 'Spins out everyone near you',
  parrot: 'Steals an item for you',
  wave: 'Rolls ahead across the whole road',
};

/** What an item does is said this many times it is taken, then no more. */
export const HINT_TIMES = 3;

/** One picture of a roll. */
export interface RollPicture {
  kind: ItemKind;
  /** How many have been shown, this one included: the card moves, and a tick sounds, as it goes up. */
  count: number;
}

/** A roll shows one picture for about every this many steps of its length: 17 in two seconds. */
const STEPS_A_PICTURE = 7;
/** How many times its average pace a roll starts at; it ends at 2 less this. The first of 17 shows for 5 steps, the last for 18. */
const QUICK = 1.7;

/**
 * The picture on the card while what a box gave rolls (M9.16; Tane, 2027-01-01), or null when nothing does: an empty
 * hand, one that has landed, or an item a Parrot brought (ready as it is taken). Worked out from the kart's stamps and
 * the clock alone, so a race replays with the same roll, and a frame that skips steps comes in at the right picture.
 *
 * The ten go round in an order drawn from the step the box was taken, begun so that the last picture is the item dealt.
 */
export function rollPicture({ held, tookAt, readyAt }: Pick<KartItems, 'held' | 'tookAt' | 'readyAt'>, clock: number): RollPicture | null {
  if (held === null || readyAt <= tookAt || clock >= readyAt) return null;
  const pictures = Math.max(1, Math.round((readyAt - tookAt) / STEPS_A_PICTURE));
  const share = Math.max(0, clock - tookAt) / (readyAt - tookAt);
  const count = 1 + Math.floor(pictures * share * (QUICK - (QUICK - 1) * share));
  const order = rollOrder(tookAt);
  const left = pictures - count;
  return { kind: order[(((order.indexOf(held) - left) % order.length) + order.length) % order.length]!, count };
}

/** The ten items in an order of their own for each step a box may be taken at. */
function rollOrder(tookAt: number): ItemKind[] {
  const drawn = ITEM_KINDS.map((kind, k) => ({ kind, at: stirred(tookAt * ITEM_KINDS.length + k) }));
  return drawn.sort((a, b) => a.at - b.at).map(({ kind }) => kind);
}

/** A whole number stirred until neighbours are nothing alike (MurmurHash3's last step, as in `deal.ts`). */
function stirred(value: number): number {
  let h = value + 1;
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  return (h ^ (h >>> 16)) >>> 0;
}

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
  /** While what a box gave rolls: the picture showing, and how many have been. Nothing here says which item it will be. */
  rolling: { icon: string; count: number } | null;
  /** Null when nothing is held, and until what is has landed. */
  held: HeldItem | null;
  /** A line each, in this order; empty when nothing acts. */
  acting: ActingItem[];
  /** One line in the warning colour, "Hit!", "Gull behind you!" or "Wave behind you!"; '' for none. */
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
 * @param waveIn seconds until a wave reaches the kart (`waveArrives`), or null when none is coming
 */
export function itemCard(
  kart: KartItems,
  clock: number,
  stepsPerSecond: number,
  gullIn: number | null,
  times: TimesTaken,
  key = 'E',
  cfg: { items: Pick<ItemsConfig, 'gust' | 'gale' | 'bubble' | 'gull' | 'wave' | 'hit'> } = config,
  waveIn: number | null = null,
): ItemCard {
  const { items } = cfg;
  const picture = rollPicture(kart, clock);
  const rolling = picture && { icon: ITEM_ICONS[picture.kind], count: picture.count };
  const kind = picture ? null : kart.held;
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

  // Spun out, nothing can hit the kart again: the hit is what there is to say.
  const spun = kart.hitAt >= 0 && clock < kart.hitAt + Math.round(items.hit.time * stepsPerSecond);
  const alert = spun ? 'Hit!' : warningOf(gullIn, waveIn, items);
  return { shown: rolling !== null || held !== null || acting.length > 0 || alert !== '', rolling, held, acting, alert };
}

/** What is warned of: a gull or a wave within its own warning time, the sooner when both are; '' for neither. */
function warningOf(gullIn: number | null, waveIn: number | null, { gull, wave }: Pick<ItemsConfig, 'gull' | 'wave'>): string {
  const gullAt = gullIn !== null && gullIn <= gull.warn ? gullIn : Infinity;
  const waveAt = waveIn !== null && waveIn <= wave.warn ? waveIn : Infinity;
  if (gullAt === Infinity && waveAt === Infinity) return '';
  return waveAt < gullAt ? 'Wave behind you!' : 'Gull behind you!';
}
