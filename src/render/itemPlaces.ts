import { roadPoint, roadUp, type RoadWorld } from '../sim/items/road';
import type { ThingKind } from '../sim/items/types';
import { rotate, type Quat, type Vec3 } from '../sim/quat';
import { add, cross, dot, scale, sub, unit } from '../sim/vec';
import type { ItemsLook } from '../config';

/**
 * Where the item boxes, everything an item leaves on the road, and the bubbles round karts are drawn (M9.5, M9.15), as plain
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
  /** Everything on the road or over it: `position` is the road's point under it, `heading` the way it goes, `age` its steps since it was used. `key` names it (its owner and number), for its own way of lying and flapping. `onRoad` gives the road round it too (M9.15): `half` its width there, which a wave is stretched to, and how far it has risen a blast's reach away, for a Conch's ring. */
  things: (RoadPlace & { key: string; kind: ThingKind; age: number; half?: number; rise?: number })[];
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

/** About a Conch's reach along the road, in metres: how far off `onRoad` looks for a rise. */
const ROUND = 15;

/**
 * The place `along` metres round the lap and `off` right of its middle (`roadPoint`), for the drawing; with half the road's
 * width there, and how far the road has risen, over how it lies there, a blast's reach ahead or behind (0 on a crest).
 */
export function onRoad(world: RoadWorld, along: number, off: number): RoadPlace & { half: number; rise: number } {
  const point = roadPoint(world, along, off);
  const { position } = point;
  const normal = roadUp(point);
  const over = (by: number): number => dot(sub(roadPoint(world, along + by, off).position, position), normal);
  return { position, normal, heading: Math.atan2(-point.forward.x, -point.forward.z), half: halfRoad(world, along), rise: Math.max(0, over(ROUND), over(-ROUND)) };
}

/** Half the road's width `along` metres round the lap (M9.15): how far a wave reaches either side of the middle. */
export function halfRoad(world: RoadWorld, along: number): number {
  const { line } = world.track.candidates[world.track.winnerIndex]!;
  const { width } = world.road;
  const at = (((along % line.length) + line.length) % line.length) / line.spacing;
  const i = Math.min(Math.floor(at), line.count - 1);
  return (width[i]! + (width[(i + 1) % line.count]! - width[i]!) * (at - i)) / 2;
}

/** A share from 0 up to 1 that a name always gives. */
function shareOf(key: string): number {
  let h = 0x811c9dc5;
  for (let k = 0; k < key.length; k++) h = Math.imul(h ^ key.charCodeAt(k), 0x01000193);
  h = Math.imul(h ^ (h >>> 15), 0x2c1b3c6d);
  return ((h ^ (h >>> 13)) >>> 0) / 4294967296;
}

/**
 * Writes instance `k`'s matrix: facing `heading` on a surface whose up is `normal`, tipped forward by `roll` or up on its
 * right by `lean`, `size` as big (or that much across, up and along), `lift` over `position`.
 */
function write(out: Float32Array, k: number, position: Vec3, normal: Vec3, heading: number, lift: number, size: number | readonly [number, number, number], roll = 0, lean = 0): void {
  const flat = { x: -Math.sin(heading), y: 0, z: -Math.cos(heading) };
  const forward = unit(sub(flat, scale(normal, dot(flat, normal))));
  let right = cross(forward, normal);
  let up = normal;
  let back = scale(forward, -1);
  if (roll !== 0) {
    // Rolling forward, the top goes to the front.
    const c = Math.cos(roll);
    const s = Math.sin(roll);
    [up, back] = [sub(scale(normal, c), scale(back, s)), { x: back.x * c + normal.x * s, y: back.y * c + normal.y * s, z: back.z * c + normal.z * s }];
  }
  if (lean !== 0) {
    const c = Math.cos(lean);
    const s = Math.sin(lean);
    [right, up] = [add(scale(right, c), scale(up, s)), sub(scale(up, c), scale(right, s))];
  }
  const o = k * 16;
  [right, up, back].forEach((axis, c) => {
    const by = typeof size === 'number' ? size : size[c]!;
    out[o + c * 4] = axis.x * by;
    out[o + c * 4 + 1] = axis.y * by;
    out[o + c * 4 + 2] = axis.z * by;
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

/** A Conch's blast `age` steps after it was blown (M9.15): how far its ring has spread, quickly at first, and how much of it is seen, 1 until it is out and then fading to 0. */
export function blastAt(age: number, { conch }: Pick<ItemsLook, 'conch'>): { radius: number; shown: number } {
  const { from, grow } = conch.ring;
  const left = 1 - clamp01(age / grow);
  return { radius: from + (conch.radius - from) * (1 - left * left), shown: 1 - ease((age - grow) / (conch.life - grow)) };
}

/** Writes a matrix for each thing of `kind` to be seen into `out`, one after another; gives how many. */
export function placeThings(things: ItemsShown['things'], kind: ThingKind, look: ItemsLook, out: Float32Array): number {
  let count = 0;
  for (const thing of things) {
    if (thing.kind !== kind || (kind === 'conch' && thing.age >= look.conch.life)) continue;
    const size = Math.max(1e-3, ease(thing.age / look.appear));
    const { position, normal } = thing;
    if (kind === 'seaweed') write(out, count, position, normal, thing.heading + shareOf(thing.key) * Math.PI * 2, -look.seaweed.sink, size);
    else if (kind === 'coconut') write(out, count, position, normal, thing.heading, look.coconut.radius * size, size, (thing.age * look.coconut.roll) % (Math.PI * 2));
    else if (kind === 'crab') {
      // Its face back along the road, to the karts that come: its crossing is then sideways, as crabs walk.
      const phase = (thing.age / look.crab.step) * Math.PI;
      write(out, count, position, normal, thing.heading + Math.PI, look.crab.bob * Math.abs(Math.sin(phase)), size, 0, look.crab.sway * Math.cos(phase));
    } else if (kind === 'conch') {
      write(out, count, position, normal, thing.heading, look.conch.height, size * ease((look.conch.life - thing.age) / look.conch.fall));
    } else if (kind === 'wave') {
      // Up out of the road, as wide as ever.
      const tall = look.wave.height * size;
      write(out, count, position, normal, thing.heading, 0, [thing.half ?? look.wave.half, tall, tall], look.wave.roll * Math.sin((thing.age / look.wave.beat) * Math.PI * 2));
    } else {
      const { height, bob, beat } = look[kind];
      const rise = bob * Math.sin((thing.age / beat) * Math.PI * 2 + shareOf(thing.key) * Math.PI * 2);
      // Level whatever the road does under it.
      write(out, count, position, { x: 0, y: 1, z: 0 }, thing.heading, height + rise, size);
    }
    count++;
  }
  return count;
}

/** Writes a matrix and how much of it is seen for the ring of each Conch's blast (M9.15), lying on the road as it slopes; gives how many. */
export function placeRings(things: ItemsShown['things'], look: ItemsLook, out: Float32Array, whole: Float32Array): number {
  let count = 0;
  for (const thing of things) {
    if (thing.kind !== 'conch') continue;
    const { radius, shown } = blastAt(thing.age, look);
    if (shown <= 0) continue;
    // In a dip the road rises towards the ring as it spreads.
    const lift = (thing.rise ?? 0) * (radius / look.conch.radius) ** 2;
    write(out, count, thing.position, thing.normal, thing.heading, lift, [radius, 1, radius]);
    whole[count++] = shown;
  }
  return count;
}

/** How far a gull's or a parrot's wings are turned about their shoulders at a moment, in radians, up positive (`bendWing`). */
export function flapAngle(moment: number, key: string, look: Pick<ItemsLook, 'gull' | 'parrot'>, kind: 'gull' | 'parrot' = 'gull'): number {
  const { beat, high, low } = look[kind];
  const wave = Math.sin((moment / beat + shareOf(key)) * Math.PI * 2);
  return (high + low) / 2 + ((high - low) / 2) * wave;
}

/**
 * Where a point of a gull or a parrot goes as its wings turn by `angle`: past `shoulder` metres either side of its middle it is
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
