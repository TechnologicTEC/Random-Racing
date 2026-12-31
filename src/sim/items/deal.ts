import type { GameConfig } from '../../config';
import { createHasher } from '../../core/hash';
import { ITEM_KINDS, type ItemKind } from './types';

/** Where a kart is in the race, for what its boxes give: the leader, the last few, or between. */
export type Band = 'front' | 'middle' | 'back';

/**
 * The band of a kart in `place` (1 is first) of `count` (M9.2): first place is the front, the last `backShare` of the
 * karts, rounded and at least one, the back, the rest the middle. A race of two is front and back only; a kart alone
 * is the front.
 */
export function bandOf(place: number, count: number, cfg: Pick<GameConfig, 'items'>): Band {
  if (place <= 1) return 'front';
  const back = Math.max(1, Math.round(count * cfg.items.deal.backShare));
  return place > count - back ? 'back' : 'middle';
}

/**
 * What a box gives (M9.2): picked by the band's weights with a number hashed from the race's seed, the kart, the box
 * and the step it was taken. Nothing is remembered from one deal to the next, so a race replays exactly and no computer
 * has to know what another has dealt.
 *
 * A Gale is given only `gale.behind` metres or more behind the leader (`behindLeader`); nearer, it is left out and its
 * share goes to the band's other items in proportion to theirs. So is `last`, the item the kart used last (Tane,
 * 2027-01-01: never the same one twice running), unless the band gives nothing else.
 */
export function dealItem(seed: number, kart: number, box: number, clock: number, band: Band, behindLeader: number, cfg: Pick<GameConfig, 'items'>, last: ItemKind | null = null): ItemKind {
  const { deal, gale } = cfg.items;
  const all = ITEM_KINDS.map((kind) => (kind === 'gale' && behindLeader < gale.behind ? 0 : deal[band][kind]));
  const others = all.map((weight, k) => (ITEM_KINDS[k] === last ? 0 : weight));
  const weights = others.some((weight) => weight > 0) ? others : all;
  const total = weights.reduce((sum, weight) => sum + weight, 0);
  let left = share(seed, kart, box, clock) * total;
  let dealt: ItemKind = 'gust';
  for (const [k, kind] of ITEM_KINDS.entries()) {
    if (weights[k]! <= 0) continue;
    dealt = kind;
    left -= weights[k]!;
    if (left < 0) break;
  }
  return dealt;
}

/** A number from 0 up to 1 out of whole numbers. The hash alone leaves neighbouring steps alike, so its bits are stirred once more (MurmurHash3's last step). */
function share(...values: number[]): number {
  let h = parseInt(createHasher().numbers(values).digest(), 16);
  h = Math.imul(h ^ (h >>> 16), 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 13), 0xc2b2ae35);
  h ^= h >>> 16;
  return (h >>> 0) / 4294967296;
}
