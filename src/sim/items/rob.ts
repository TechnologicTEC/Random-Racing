import type { ItemKart, KartItems } from './types';

/**
 * The kart a Parrot let go by kart `me` flies to (M9.13): the nearest by place that holds an item it could use now,
 * ahead of `me`, or behind when nobody still racing is ahead. -1 when nobody that way does: the Parrot is then kept.
 *
 * Another Parrot is taken only when there is nothing else to take. Left alone, two karts with a Parrot each had nobody to
 * rob, no hand free for a box, and no way out for the rest of the race (M9.14's review: one two-kart race in four).
 */
export function robTarget(me: number, karts: readonly ItemKart[], items: readonly KartItems[], clock: number): number {
  const from = karts[me]!.place;
  const racing = (k: number): boolean => k !== me && karts[k]!.racing && !karts[k]!.gone;
  const leads = !karts.some((kart, k) => racing(k) && kart.place < from);
  let target = -1;
  let least = Infinity;
  karts.forEach((kart, k) => {
    const { held, readyAt } = items[k]!;
    if (!racing(k) || kart.place > from !== leads || held === null || clock < readyAt) return;
    const away = Math.abs(kart.place - from) + (held === 'parrot' ? karts.length : 0);
    if (away < least) [target, least] = [k, away];
  });
  return target;
}
