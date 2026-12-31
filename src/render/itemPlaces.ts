import { roadPoint, roadUp, type RoadWorld } from '../sim/items/road';
import type { ThingKind } from '../sim/items/types';
import { rotate, type Quat, type Vec3 } from '../sim/quat';
import { cross, dot, scale, sub, unit } from '../sim/vec';
import type { ItemsLook } from './itemsLook';

/**
 * Where the item boxes, everything an item leaves on the road, and the bubbles round karts are drawn (M9.5), as plain
 * numbers for `itemsView.ts`: one matrix an instance, worked out from the step alone, so a picture held still is the
 * same twice. No Three.js.
 */

/** Where something stands on the road: the road's point under it, the road's up there, and the way it faces (`onRoad`). */
export interface RoadPlace {
  position: Vec3;
  normal: Vec3;
  /** In radians about the up axis: 0 faces -z, as a kart does, and a quarter turn to the left faces -x. */
  heading: number;
}

/** The race's items to draw at one moment, in steps (whole or part way through one). */
export interface ItemsShown {
  /** Every box spot of the race: whether it stands, and for how many steps it has, or has been gone. A box always there: any number past a second or two. */
  boxes: (Pick<RoadPlace, 'position' | 'normal'> & { up: boolean; since: number })[];
  /** Everything on the road or over it: `position` is the road's point under it, `heading` the way it goes, `age` its steps since it was used. `key` names it (its owner and number), for its own way of lying and flapping. */
  things: (RoadPlace & { key: string; kind: ThingKind; age: number })[];
  moment: number;
}

/** A kart's bubble: where the kart is drawn, and how whole the bubble is, 0 (none) to 1. */
export interface BubbleSpot {
  position: Vec3;
  rotation: Quat;
  whole: number;
}

const clamp01 = (value: number): number => (value < 0 ? 0 : value > 1 ? 1 : value);
/** From 0 to 1 easing at both ends. */
const ease = (t: number): number => {
  const k = clamp01(t);
  return k * k * (3 - 2 * k);
};

/** The place `along` metres round the lap and `off` right of its middle (`roadPoint`), for the drawing. */
export function onRoad(world: RoadWorld, along: number, off: number): RoadPlace {
  const point = roadPoint(world, along, off);
  return { position: point.position, normal: roadUp(point), heading: Math.atan2(-point.forward.x, -point.forward.z) };
}

/** A share from 0 up to 1 that a name always gives. */
function shareOf(key: string): number {
  let h = 0x811c9dc5;
  for (let k = 0; k < key.length; k++) h = Math.imul(h ^ key.charCodeAt(k), 0x01000193);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/** Writes instance `k`'s matrix: facing `heading` on a surface whose up is `normal`, tipped forward by `roll`, `size` as big, `lift` over `position`. */
function write(out: Float32Array, k: number, position: Vec3, normal: Vec3, heading: number, lift: number, size: number, roll = 0): void {
  const flat = { x: -Math.sin(heading), y: 0, z: -Math.cos(heading) };
  const forward = unit(sub(flat, scale(normal, dot(flat, normal))));
  const right = cross(forward, normal);
  let up = normal;
  let back = scale(forward, -1);
  if (roll !== 0) {
    // Rolling forward, the top goes to the front.
    const c = Math.cos(roll);
    const s = Math.sin(roll);
    [up, back] = [sub(scale(normal, c), scale(back, s)), { x: back.x * c + normal.x * s, y: back.y * c + normal.y * s, z: back.z * c + normal.z * s }];
  }
  const o = k * 16;
  [right, up, back].forEach((axis, c) => {
    out[o + c * 4] = axis.x * size;
    out[o + c * 4 + 1] = axis.y * size;
    out[o + c * 4 + 2] = axis.z * size;
    out[o + c * 4 + 3] = 0;
  });
  out[o + 12] = position.x + normal.x * lift;
  out[o + 13] = position.y + normal.y * lift;
  out[o + 14] = position.z + normal.z * lift;
  out[o + 15] = 1;
}

/** How big a box is drawn, as a share of itself: taken, it swells a little and shrinks to nothing; back, it grows. */
export function boxScale(up: boolean, since: number, { box }: Pick<ItemsLook, 'box'>): number {
  if (up) return ease(since / box.grow);
  const t = clamp01(since / box.pop);
  if (t >= 1) return 0;
  // Out to its biggest a third of the way through, then in.
  return t < 1 / 3 ? 1 + box.swell * ease(t * 3) : (1 + box.swell) * (1 - ease((t - 1 / 3) * 1.5));
}

/** Writes a matrix for each box to be seen into `out`, one after another; gives how many. */
export function placeBoxes(boxes: ItemsShown['boxes'], moment: number, look: ItemsLook, out: Float32Array): number {
  let count = 0;
  for (const { position, normal, up, since } of boxes) {
    const size = boxScale(up, since, look);
    if (size <= 0) continue;
    write(out, count++, position, normal, (moment * look.box.turn) % (Math.PI * 2), look.box.gap, size);
  }
  return count;
}

/** Writes a matrix for each thing of `kind` into `out`, one after another; gives how many. */
export function placeThings(things: ItemsShown['things'], kind: ThingKind, look: ItemsLook, out: Float32Array): number {
  let count = 0;
  for (const thing of things) {
    if (thing.kind !== kind) continue;
    const size = Math.max(1e-3, ease(thing.age / look.appear));
    const { position, normal } = thing;
    if (kind === 'seaweed') write(out, count, position, normal, thing.heading + shareOf(thing.key) * Math.PI * 2, -look.seaweed.sink, size);
    else if (kind === 'coconut') write(out, count, position, normal, thing.heading, look.coconut.radius * size, size, (thing.age * look.coconut.roll) % (Math.PI * 2));
    else {
      const bob = look.gull.bob * Math.sin((thing.age / look.gull.beat) * Math.PI * 2 + shareOf(thing.key) * Math.PI * 2);
      // Level whatever the road does under it.
      write(out, count, position, { x: 0, y: 1, z: 0 }, thing.heading, look.gull.height + bob, size);
    }
    count++;
  }
  return count;
}

/** How far a gull's wings are turned about their shoulders at a moment, in radians, up positive (`bendWing`). */
export function flapAngle(moment: number, key: string, { gull }: Pick<ItemsLook, 'gull'>): number {
  const wave = Math.sin((moment / gull.beat + shareOf(key)) * Math.PI * 2);
  return (gull.high + gull.low) / 2 + ((gull.high - gull.low) / 2) * wave;
}

/**
 * Where a point of the gull goes as its wings turn by `angle`: past `shoulder` metres either side of its middle it is
 * turned about the shoulder; between them it stays. `itemsView.ts` does the same sum in the shader.
 */
export function bendWing(x: number, y: number, angle: number, shoulder: number): [number, number] {
  const out = Math.abs(x) - shoulder;
  if (out <= 0) return [x, y];
  const c = Math.cos(angle);
  const s = Math.sin(angle);
  return [Math.sign(x) * (shoulder + out * c - y * s), out * s + y * c];
}

/** Writes a matrix and how whole it is for each bubble to be seen; gives how many. */
export function placeBubbles(bubbles: readonly BubbleSpot[], { bubble }: Pick<ItemsLook, 'bubble'>, out: Float32Array, whole: Float32Array): number {
  let count = 0;
  for (const spot of bubbles) {
    if (spot.whole <= 0) continue;
    const share = Math.min(1, spot.whole);
    const size = bubble.radius * (1 + bubble.swell * (1 - share));
    const o = count * 16;
    const axes = [{ x: size, y: 0, z: 0 }, { x: 0, y: size, z: 0 }, { x: 0, y: 0, z: size }].map((axis) => rotate(spot.rotation, axis));
    axes.forEach((axis, c) => out.set([axis.x, axis.y, axis.z, 0], o + c * 4));
    const up = scale(axes[1]!, bubble.lift / size);
    out.set([spot.position.x + up.x, spot.position.y + up.y, spot.position.z + up.z, 1], o + 12);
    whole[count++] = share;
  }
  return count;
}
