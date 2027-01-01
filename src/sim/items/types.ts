/**
 * The shapes Milestone 9's parts share (M9.1): the power-ups, a race's boxes and everything on the road, what an item
 * does to a kart for one step, and what computers tell each other. Types and a few fixed lists only; the rules are in
 * `rules.ts` (M9.2).
 *
 * Built first so the parts built at the same time agree (`docs/plan/M9-power-ups.md`). A part that finds one wrong says
 * so to the lead, who changes it here.
 *
 * Karts are numbered as in the field. Times are whole steps of the race's own item clock (`ItemsState.clock`), which
 * starts at 0 with the countdown; online it is the shared clock's step, so it is the same on every computer. Places are
 * metres along the lap from the start line, and metres right of the centre line, as `CarState.progress` has them.
 */

/** The ten power-ups: the first six (Tane, 2026-12-31), then four more so the leader has a choice of items too (Tane, 2027-01-01, M9.13). */
export type ItemKind = 'gust' | 'seaweed' | 'bubble' | 'coconut' | 'gull' | 'gale' | 'crab' | 'conch' | 'parrot' | 'wave';

/** In a fixed order: an item is sent over the network, and mixed into fingerprints, as its place here plus one; 0 is none. */
export const ITEM_KINDS: readonly ItemKind[] = ['gust', 'seaweed', 'bubble', 'coconut', 'gull', 'gale', 'crab', 'conch', 'parrot', 'wave'];

/**
 * The items that travel or lie on the road once used, a Conch's blast among them: it goes with the kart that blew it.
 * Where each is comes from its launch, the clock and, for some, the karts, so one message tells of it.
 */
export type ThingKind = 'seaweed' | 'coconut' | 'gull' | 'crab' | 'conch' | 'parrot' | 'wave';

export const THING_KINDS: readonly ThingKind[] = ['seaweed', 'coconut', 'gull', 'crab', 'conch', 'parrot', 'wave'];

/** An item as its number: 0 for none. */
export function itemNumber(kind: ItemKind | null): number {
  return kind === null ? 0 : ITEM_KINDS.indexOf(kind) + 1;
}

/** The item a number stands for; null for 0, and for a number that is none. */
export function itemOf(number: number): ItemKind | null {
  return ITEM_KINDS[number - 1] ?? null;
}

/** What acts on a kart, as bits of `KartRecord.effect`: for a kart taken over, or first seen, part way through one. */
export const EFFECT = Object.freeze({ spun: 1, bubble: 2, gust: 4, gale: 8 });

/** Where one item box stands. */
export interface BoxSpot {
  /** Which row of the lap it is in, from 0. */
  row: number;
  along: number;
  off: number;
}

/** What a kart holds and what acts on it. The stamps are steps of the item clock, -1 for never. */
export interface KartItems {
  held: ItemKind | null;
  /** The step it took what it holds, or last held: for the card and the sound. */
  tookAt: number;
  /** The step what it holds can first be used: a box's rolls on the card for `items.roll` first (M9.13); one a Parrot brought does not. */
  readyAt: number;
  /** The step a Parrot last took what it held. */
  robbedAt: number;
  /** The step it last used an item, and which. */
  usedAt: number;
  used: ItemKind | null;
  /** Each runs up to, not including, this step. */
  gustUntil: number;
  galeUntil: number;
  bubbleUntil: number;
  /** The step it was last hit: it is spun out from then for `items.hit.time`. */
  hitAt: number;
  /** The step its bubble last took a hit for it. */
  poppedAt: number;
  /** Nothing can hit it before this step. */
  safeUntil: number;
  /** Whether its driver held the item button on the last step: an item is used as the button goes down. */
  pressed: boolean;
}

/** Something on the road or flying over it: used by a kart, not yet gone. */
export interface Thing {
  /** Its number among its owner's things: with the owner, it names the thing on every computer. The step it was used, in 16 bits. */
  id: number;
  kind: ThingKind;
  owner: number;
  bornAt: number;
  /** Where it was used. Seaweed stays there; a coconut's and a gull's place now is worked out from these and the clock. */
  along: number;
  off: number;
  /** The kart a gull or a parrot flies to; -1 for the others, and for a gull with no kart ahead. */
  target: number;
}

/** A race's items at one moment: plain data. */
export interface ItemsState {
  clock: number;
  /** For each box, in the order of the race's box spots: the step it is back; it stands when that is not past the clock. */
  boxes: { backAt: number }[];
  /** One a kart, in field order. */
  karts: KartItems[];
  things: Thing[];
}

/** What an item does to one kart for one step, for `Field.step`. The car remembers nothing of it. */
export interface KartAid {
  /** A gust or a gale: pushed at `accel` m/s² towards `top` times its own top speed; with `anyGround`, not slowed off the road. */
  push: { top: number; accel: number; anyGround: boolean } | null;
  /** Spun out: no engine, and slowed at `rate` m/s² down to `to` times its own top speed. */
  slow: { to: number; rate: number } | null;
  /** Hit on this very step: any drift and boost end, the charge lost. */
  hit: boolean;
}

/** Something that happened with an item, told to the other computers and heard from them. */
export interface ItemNews {
  /**
   * A box taken; an item used; a kart hit; a hit its bubble took, which popped (`pop`); or a thing spent on a kart that
   * nothing could hit then (`block`: a gale, safe after a hit, waiting to be put back), its bubble, if any, kept. A
   * thing a Conch clears is a `block` too, by the kart that blew it, and so is a parrot that found nothing to take. A
   * `rob` (M9.13): a parrot took what the kart held. The computer that drives the kart robbed says so, since only it
   * knows whether the item was still there.
   */
  type: 'take' | 'use' | 'hit' | 'pop' | 'block' | 'rob';
  /** The kart that took, used, was hit, popped, blocked or was robbed. */
  kart: number;
  /** The step it happened. */
  clock: number;
  /** What was taken or used, or what met the kart; rob: what the parrot took. */
  item: ItemKind;
  /** take: the box. use: the thing's number (0 for an item that leaves none). hit, pop, block and rob: the number of the thing that met it. */
  id: number;
  /** use: where the thing starts; 0 otherwise. */
  along: number;
  off: number;
  /** use: the kart a gull or a parrot flies to. hit, pop, block and rob: the thing's owner (rob: who has the item now). -1 otherwise. */
  other: number;
}

/** One kart as the items' rules see it for a step. */
export interface ItemKart {
  along: number;
  off: number;
  /** Its speed along itself, in metres per second. */
  speed: number;
  /** Its place, 1 the leader (`placesOf`), and how far it has come in the race (`raceMetres`). */
  place: number;
  metres: number;
  /** Racing: past "go" and not finished. A kart that is not takes nothing, uses nothing and cannot be hit. */
  racing: boolean;
  /** Waiting to be put back, or just put back and passing through the others: takes nothing and cannot be hit. */
  away: boolean;
  /** No longer in the race: its player has left, or not been heard from for a while (online). It counts for no place, no band and no target. */
  gone?: boolean;
  /** Whether its driver holds the item button. */
  press: boolean;
}

/** What the items' rules are told for one step. */
export interface ItemAsk {
  /** The step now: one more than the last, or further on when steps were skipped, which are then judged for nobody. */
  clock: number;
  karts: readonly ItemKart[];
  /** Which karts are judged here (driven on this computer): only they take boxes, use items and are hit here. */
  judged: readonly boolean[];
  /** What other computers told since the last step. */
  heard: readonly ItemNews[];
}

/** What the items' rules give back for one step. */
export interface ItemStep {
  state: ItemsState;
  /** One a kart; null for a kart nothing acts on, and for every kart not judged here. */
  aids: (KartAid | null)[];
  /** What happened to the karts judged here, for the other computers. */
  told: ItemNews[];
}
