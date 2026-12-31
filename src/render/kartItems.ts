import type { ItemsLook, KartViewConfig } from '../config';
import type { DriftView } from '../sim/car/car';
import { boostFlame, share, type Sprite } from './driftEffects';
import { FLAME, toLinear, WIND, type Rgb } from './palette';

/**
 * What an item does to how one kart is drawn (M9.5): the turn of a spin-out, a few stars on a hit, and the wind of a
 * gust and a gale, worked out from the step as the drift's effects are (`driftEffects.ts`), in the kart's own
 * directions. Drawn only: the simulation's kart never turns. No Three.js.
 */

/** What acts on a kart as it is drawn, for `kartPose` and `shownKart`. */
export interface KartItemLook {
  /** How far through a spin-out it is, 0 to 1; 0 for none. */
  spin: number;
  /** How whole its bubble is, 0 (none) to 1. */
  bubble: number;
  gust: boolean;
  gale: boolean;
  /** Steps since it was hit, or -1. */
  hitFor: number;
}

const NONE = { x: 0, y: 0, z: 0 };
const linear = (rgb: Rgb): Rgb => [toLinear(rgb[0]), toLinear(rgb[1]), toLinear(rgb[2])];

/** How far a kart is drawn turned about its own up, in radians, `spin` of the way through a spin-out: once right round, fast at first and settling. */
export function spinTurn(spin: number): number {
  const left = 1 - Math.min(1, Math.max(0, spin));
  return Math.PI * 2 * (1 - left * left);
}

/**
 * The stars of a hit `hitFor` steps after it: a small ring over the kart, spreading, rising and fading.
 *
 * @param stars how they are drawn (`render.items.kart.stars`)
 * @param glow how much brighter than the screen the glowing effects are drawn (`render.car.sparks.glow`)
 */
export function hitStars(hitFor: number, stars: ItemsLook['kart']['stars'], glow: number): Sprite[] {
  const { count, life, size, from, to, height, rise, alpha } = stars;
  if (hitFor < 0 || hitFor >= life) return [];
  const t = hitFor / life;
  const out = 1 - (1 - t) * (1 - t);
  const colour = linear(FLAME.core).map((c) => c * glow) as Rgb;
  return Array.from({ length: count }, (_, k): Sprite => {
    const angle = (k / count) * Math.PI * 2 + t * 1.5;
    const reach = from + (to - from) * out;
    const across = size * (0.7 + 0.3 * share(k, 3, 1)) * (1 - 0.5 * t);
    return { kind: 'star', at: { x: Math.cos(angle) * reach, y: height + rise * out, z: Math.sin(angle) * reach }, axis: NONE, width: across, length: across, colour, alpha: alpha * (1 - t) };
  });
}

/** The wind round a kart at a moment, in steps: pale streaks running back past it in a gust, or whirling round it in a gale. */
export function windSprites(moment: number, gale: boolean, wind: Pick<ItemsLook['kart'], 'gust' | 'gale'>): Sprite[] {
  const { gust, gale: whirling } = wind;
  const { count, life, length, width, alpha } = gale ? whirling : gust;
  const colour = linear(WIND);
  return Array.from({ length: count }, (_, k): Sprite => {
    const run = moment / life + k / count;
    const t = run - Math.floor(run);
    // Fading in at the nose and out behind the exhaust.
    const seen = alpha * Math.sin(Math.PI * t);
    const z = -1.3 + 3 * t;
    if (!gale) {
      const born = Math.floor(run);
      const side = k % 2 === 0 ? -1 : 1;
      const at = { x: side * (gust.out + 0.35 * share(born, k, 1) + Math.tan(gust.splay) * 3 * t), y: -0.2 + 0.7 * share(born, k, 2), z };
      return { kind: 'wind', at, axis: { x: side * Math.sin(gust.splay), y: 0, z: Math.cos(gust.splay) }, width, length, colour, alpha: seen };
    }
    const angle = moment * whirling.whirl + k * 2.4;
    const [x, y] = [Math.cos(angle), Math.sin(angle)];
    // Along the way it goes: round, and a little back.
    const long = Math.hypot(1, 0.35);
    const axis = { x: -y / long, y: x / long, z: 0.35 / long };
    return { kind: 'wind', at: { x: x * whirling.radius, y: whirling.lift + y * whirling.radius, z }, axis, width, length, colour, alpha: seen };
  });
}

/** Every sprite an item adds to a kart: the stars of a hit, and in a gust or a gale the wind and, unless the drift's own is burning, the boost's flame. */
export function itemSprites(item: KartItemLook, drift: DriftView, step: number, moment: number, look: KartViewConfig, items: ItemsLook['kart']): Sprite[] {
  const out = hitStars(item.hitFor, items.stars, look.sparks.glow);
  if (!item.gust && !item.gale) return out;
  const { gust, gale } = items;
  if (drift.boostLeft <= 0 || drift.boostTier === 0) boostFlame({ ...drift, boostLeft: 1, boostTier: item.gale ? gale.flame : gust.flame }, step, look, out);
  out.push(...windSprites(moment, item.gale, items));
  return out;
}
