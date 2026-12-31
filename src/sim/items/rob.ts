import type { ItemKart, KartItems } from './types';

/**
 * The kart a Parrot let go by kart `me` flies to (M9.13): the nearest by place that holds an item it could use now,
 * ahead of `me`, or behind when nobody still racing is ahead. -1 when nobody that way does: the Parrot is then kept.
 *
 * Another Parrot is left where it is, since robbing one would only pass the bird round.
 */
export function robTarget(me: number, karts: readonly ItemKart[], items: readonly KartItems[], clock: number): number {
  const from = karts[me]!.place;
  const racing = (k: number): boolean => k !== me && karts[k]!.racing && !karts[k]!.gone;
  const leads = !karts.some((kart, k) => racing(k) && kart.place < from);
  let target = -1;
  karts.forEach((kart, k) => {
    const { held, readyAt } = items[k]!;
    if (!racing(k) || kart.place > from !== leads || held === null || held === 'parrot' || clock < readyAt) return;
    if (target < 0 || Math.abs(kart.place - from) < Math.abs(karts[target]!.place - from)) target = k;
  });
  return target;
}
