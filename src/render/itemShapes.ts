import type { ThingKind } from '../sim/items/types';
import { block } from './carShape';
import { ITEM_STAND_INS, toLinear, WAVE, type Rgb } from './palette';
import { createShapeBuilder, type Shape } from './treeShapes';

/**
 * The item boxes and items as plain triangle data (M9.5): which file each is drawn from, how a file's meshes are baked
 * into one flat-coloured shape, and the plain stand-ins made here for until a file is there. No Three.js, so it can be
 * tested on its own; `itemModels.ts` reads the files, `itemsView.ts` draws the shapes.
 */

/** What is drawn from a model file: the box, and everything an item leaves on the road but the Big Wave. That, the bubbles and the Conch's ring are made in code. */
export type ItemModelKind = 'box' | Exclude<ThingKind, 'wave'>;

/** A model file and how it is fitted: turned, then stretched, then sized. Swapping a file changes its line here alone. */
export interface ItemModel {
  /** In `public/items/`, listed in its LICENSE.md: copied unchanged, or cut down to what is read here (`tools/cutModel.mjs`). */
  file: string;
  /** Turned about x, then y, then z, in radians, so its front is -z, its right +x and its top +y. */
  turn: readonly [number, number, number];
  /** Stretched by this much along x, y and z once turned. */
  stretch: readonly [number, number, number];
  /** `size` metres along this axis. */
  across: 'x' | 'y' | 'z';
  size: number;
  /** How far up it its own zero is, as a share of its height: 0 its base, 0.5 its middle. Along x and z it is always the middle. */
  stand: number;
  /** Its colours times this, held to white: a file made for a paler scene can be too dark here. */
  bright: number;
}

const QUARTER = Math.PI / 2;

/** The seven files (authors, licences and sources in `public/items/LICENSE.md`); Tane may pick others. */
export const ITEM_MODELS: Readonly<Record<ItemModelKind, ItemModel>> = {
  box: { file: 'crate.glb', turn: [0, 0, 0], stretch: [1, 1, 1], across: 'y', size: 1.2, stand: 0, bright: 1.9 },
  // Laid over on its back, spread wide and pressed low, as kelp washed ashore: 2.4 m long, about 2.4 m wide and 0.45 m high.
  seaweed: { file: 'kelp.glb', turn: [QUARTER, 0, 0], stretch: [2, 0.42, 1], across: 'z', size: 2.4, stand: 0, bright: 1.6 },
  coconut: { file: 'coconut.glb', turn: [0, 0, 0], stretch: [1, 1, 1], across: 'y', size: 0.8, stand: 0.5, bright: 1.5 },
  // Its beak points along +x in the file. Its zero is at its shoulders, which its wings turn about (`bendWing`).
  gull: { file: 'gull.glb', turn: [0, QUARTER, 0], stretch: [1, 1, 1], across: 'x', size: 1.45, stand: 0.55, bright: 1 },
  // Its face along +x in the file, as the gull's beak.
  crab: { file: 'crab.glb', turn: [0, QUARTER, 0], stretch: [1, 1, 1], across: 'x', size: 1.6, stand: 0, bright: 1 },
  // Its spire up in the file; leant over as a shell is held to be blown.
  conch: { file: 'conch.glb', turn: [0, 0, 0.6], stretch: [1, 1, 1], across: 'y', size: 0.85, stand: 0, bright: 1.2 },
  parrot: { file: 'parrot.glb', turn: [0, QUARTER, 0], stretch: [1, 1, 1], across: 'x', size: 1.7, stand: 0.3, bright: 1 },
};

/** A picture's pixels: red, green, blue and alpha from 0 to 255, from its top row down. */
export interface Picture {
  width: number;
  height: number;
  data: ArrayLike<number>;
}

/** One mesh of a model file, its node's place and turn already applied. */
export interface RawMesh {
  positions: ArrayLike<number>;
  /** Three corners a triangle, or null when the positions are in that order already. */
  index: ArrayLike<number> | null;
  uvs: ArrayLike<number> | null;
  /** Its corners' own colours, in linear light, or null. */
  colours: ArrayLike<number> | null;
  /** Its material's colour, in linear light. */
  colour: Rgb;
  picture: Picture | null;
}

/** A picture's colour at a point of it, in linear light: its nearest pixel, `v` from the top down as glTF has it, round again past its edges. */
export function pictureAt(picture: Picture, u: number, v: number): Rgb {
  const pixel = (at: number, size: number): number => Math.min(size - 1, Math.floor((at - Math.floor(at)) * size));
  const k = (pixel(v, picture.height) * picture.width + pixel(u, picture.width)) * 4;
  return [toLinear(picture.data[k]! / 255), toLinear(picture.data[k + 1]! / 255), toLinear(picture.data[k + 2]! / 255)];
}

/** Sizes and stands a shape's corners as its table entry says, in place. */
function fit(positions: Float32Array | number[], { across, size, stand }: Pick<ItemModel, 'across' | 'size' | 'stand'>): void {
  const least = [Infinity, Infinity, Infinity];
  const most = [-Infinity, -Infinity, -Infinity];
  for (let v = 0; v < positions.length; v++) {
    least[v % 3] = Math.min(least[v % 3]!, positions[v]!);
    most[v % 3] = Math.max(most[v % 3]!, positions[v]!);
  }
  const axis = 'xyz'.indexOf(across);
  const by = size / (most[axis]! - least[axis]!);
  const zero = [0.5, stand, 0.5].map((share, k) => least[k]! + (most[k]! - least[k]!) * share);
  for (let v = 0; v < positions.length; v++) positions[v] = (positions[v]! - zero[v % 3]!) * by;
}

/** A shape's highest point and its furthest from its upright axis. */
function measured(positions: Float32Array, colors: Float32Array, indices: Uint32Array): Shape {
  let top = -Infinity;
  let reach = 0;
  for (let v = 0; v < positions.length; v += 3) {
    top = Math.max(top, positions[v + 1]!);
    reach = Math.max(reach, Math.hypot(positions[v]!, positions[v + 2]!));
  }
  return { positions, colors, indices, top, reach };
}

/**
 * A file's meshes as one shape: each triangle with corners of its own in one colour (its material's, times its corners'
 * own, times its picture's at the triangle's middle), so it is flat as everything else is and needs no picture; turned,
 * stretched, sized and stood as its table entry says.
 */
export function bakeShape(meshes: readonly RawMesh[], model: ItemModel): Shape {
  const corners = meshes.map((mesh) => mesh.index?.length ?? mesh.positions.length / 3);
  const total = corners.reduce((sum, count) => sum + count, 0);
  const positions = new Float32Array(total * 3);
  const colors = new Float32Array(total * 3);
  const [cx, cy, cz] = model.turn.map(Math.cos) as [number, number, number];
  const [sx, sy, sz] = model.turn.map(Math.sin) as [number, number, number];
  let out = 0;
  meshes.forEach((mesh, m) => {
    for (let t = 0; t + 2 < corners[m]!; t += 3) {
      const face = [0, 1, 2].map((k) => (mesh.index ? mesh.index[t + k]! : t + k));
      const middle = (list: ArrayLike<number>, of: number, size: number): number => face.reduce((sum, v) => sum + list[v * size + of]!, 0) / 3;
      const own = mesh.colours ? [0, 1, 2].map((c) => middle(mesh.colours!, c, 3)) : [1, 1, 1];
      const seen = mesh.picture && mesh.uvs ? pictureAt(mesh.picture, middle(mesh.uvs, 0, 2), middle(mesh.uvs, 1, 2)) : [1, 1, 1];
      const colour = mesh.colour.map((c, k) => Math.min(1, c * own[k]! * seen[k]! * model.bright));
      for (const v of face) {
        const x = mesh.positions[v * 3]!;
        const y = mesh.positions[v * 3 + 1]!;
        const z = mesh.positions[v * 3 + 2]!;
        const [y1, z1] = [y * cx - z * sx, y * sx + z * cx];
        const [x2, z2] = [x * cy + z1 * sy, z1 * cy - x * sy];
        positions[out] = (x2 * cz - y1 * sz) * model.stretch[0];
        positions[out + 1] = (x2 * sz + y1 * cz) * model.stretch[1];
        positions[out + 2] = z2 * model.stretch[2];
        colors.set(colour, out);
        out += 3;
      }
    }
  });
  fit(positions, model);
  return measured(positions, colors, Uint32Array.from({ length: total }, (_, k) => k));
}

/**
 * The plain shape drawn until a kind's file is there, or for good if it never comes: a cube with darker edges, a low
 * clump, a ball, two birds, a crab and a shell, in the size its file is fitted to (`ITEM_MODELS`).
 */
export function standInShape(kind: ItemModelKind): Shape {
  const b = createShapeBuilder();
  const { crate, crateEdge, seaweed, coconut, gull, gullWing, gullBeak, crab, crabEye, conch, conchBand, parrot, parrotWing, parrotBeak } = ITEM_STAND_INS;
  if (kind === 'box') {
    block(b, [-0.47, 0.47, -0.47, 0.47, 0.03], [-0.47, 0.47, -0.47, 0.47, 0.97], crate);
    // Its frame: a flat dark board at the bottom and the top.
    for (const y of [0, 0.88]) block(b, [-0.5, 0.5, -0.5, 0.5, y], [-0.5, 0.5, -0.5, 0.5, y + 0.12], crateEdge);
  } else if (kind === 'seaweed') {
    b.ball(0, 0, 0, 0.5, 0.12, 0.7, seaweed);
    b.ball(0.55, 0, 0.35, 0.4, 0.09, 0.5, seaweed);
    b.ball(-0.5, 0, -0.35, 0.42, 0.1, 0.5, seaweed);
  } else if (kind === 'coconut') {
    b.ball(0, 0, 0, 0.4, 0.4, 0.4, coconut, { split: true });
  } else if (kind === 'crab') {
    block(b, [-0.4, 0.4, -0.3, 0.3, 0.14], [-0.3, 0.3, -0.2, 0.22, 0.4], crab);
    for (const side of [-1, 1]) {
      const across = (x0: number, x1: number): number[] => (side < 0 ? [-x1, -x0] : [x0, x1]);
      for (const z of [-0.06, 0.2]) block(b, [...across(0.6, 0.68), z - 0.04, z + 0.04, 0], [...across(0.34, 0.44), z - 0.04, z + 0.04, 0.3], crab); // legs
      block(b, [...across(0.4, 0.8), -0.75, -0.35, 0.12], [...across(0.46, 0.74), -0.7, -0.4, 0.3], crab); // a claw
      block(b, [...across(0.12, 0.19), -0.24, -0.17, 0.38], [...across(0.13, 0.18), -0.23, -0.18, 0.66], crabEye);
    }
  } else if (kind === 'conch') {
    // A fat spindle in bands: a spire above, its narrow foot below, leant as the file's is.
    const rings = [[0, 0.03], [0.32, 0.26], [0.52, 0.3], [0.66, 0.2], [0.84, 0.12], [1, 0.02]] as const;
    const lean = ITEM_MODELS.conch.turn[2];
    const SIDES = 7;
    for (let k = 0; k + 1 < rings.length; k++) {
      const colour = k % 2 === 0 ? conch : conchBand;
      const at = (ring: number, s: number): number => {
        const [y, radius] = rings[ring]!;
        const x = Math.cos((s / SIDES) * Math.PI * 2) * radius;
        return b.vertex(x * Math.cos(lean) - y * Math.sin(lean), x * Math.sin(lean) + y * Math.cos(lean), Math.sin((s / SIDES) * Math.PI * 2) * radius, colour);
      };
      for (let s = 0; s < SIDES; s++) {
        const [p, q, r, t] = [at(k, s), at(k + 1, s), at(k + 1, s + 1), at(k, s + 1)];
        b.triangle(p, q, r);
        b.triangle(p, r, t);
      }
    }
  } else {
    const [body, wing, beak] = kind === 'gull' ? [gull, gullWing, gullBeak] : [parrot, parrotWing, parrotBeak];
    block(b, [-0.11, 0.11, -0.45, 0.55, -0.16], [-0.07, 0.07, -0.4, 0.6, 0.06], body); // body and tail
    block(b, [-0.07, 0.07, -0.62, -0.4, -0.06], [-0.05, 0.05, -0.6, -0.42, 0.1], body); // head
    block(b, [-0.025, 0.025, -0.76, -0.6, -0.02], [-0.02, 0.02, -0.72, -0.6, 0.03], beak);
    for (const side of [-1, 1]) {
      // A wing: a thin flat board out and up from the shoulder, seen from above and below.
      const at = (x: number, y: number, z: number): number => b.vertex(side * x, y, z, wing);
      const [a, c, d, e] = [at(0.08, 0, -0.22), at(0.72, 0.3, -0.05), at(0.72, 0.3, 0.12), at(0.08, 0, 0.18)];
      for (const [p, q, r] of [[a, c, d], [a, d, e], [a, d, c], [a, e, d]] as const) b.triangle(p!, q!, r!);
    }
  }
  const shape = b.finish();
  fit(shape.positions, ITEM_MODELS[kind]);
  return measured(shape.positions, shape.colors, shape.indices);
}

/**
 * The Big Wave's outline (M9.15), a metre high, from its foot behind over its crest and lip and back down its hollow face
 * to its foot in front: [along, up], along with the way it goes negative, as every front here is. It hangs below the road,
 * so its foot never shows a gap as it rocks.
 */
const WAVE_OUTLINE: readonly (readonly [number, number])[] = [
  [1.25, -0.2], [1.05, 0.08], [0.72, 0.36], [0.4, 0.68], [0.16, 0.9], [-0.12, 1], [-0.38, 0.96], [-0.58, 0.82], [-0.66, 0.64],
  [-0.46, 0.74], [-0.22, 0.62], [-0.1, 0.42], [-0.16, 0.2], [-0.4, 0.04], [-0.62, -0.2],
];
/** Its face, from side to side: streaks where the water is drawn up it. */
const WAVE_STREAKS: readonly Rgb[] = [WAVE.hollow, WAVE.high, WAVE.hollow, WAVE.hollow, WAVE.high];
/** The colours of each stretch from one point to the next, taken in turn along the wave: its foam broken by the water's own colour. */
const WAVE_COLOURS: readonly (readonly Rgb[])[] = [
  [WAVE.deep], [WAVE.deep], [WAVE.back], [WAVE.high, WAVE.back, WAVE.high], [WAVE.foam], [WAVE.foam], [WAVE.spray, WAVE.foam, WAVE.spray, WAVE.spray, WAVE.foam], [WAVE.foam],
  [WAVE.spray], [WAVE.back], WAVE_STREAKS, WAVE_STREAKS, WAVE_STREAKS, [WAVE.foam],
];
/** How many equal lengths it is made of, and from one to the next how far its outline shifts, and how far its lip reaches down in fingers of foam: the same few again and again, so it is alike all along. */
const WAVE_LENGTHS = 24;
const WAVE_SHIFTS = [0, 0.06, -0.04, 0.05, -0.06] as const;
const WAVE_FINGERS = [0.02, 0.24, 0.08, 0.3, 0, 0.18, 0.1] as const;

/**
 * The Big Wave, built in code as no free one was good enough (M9.15): a long roller with a curling, foaming lip, in plain
 * facets, one across (half) and one high. Alike all along but for its rounded ends, so it can be stretched to any road.
 */
export function waveShape(): Shape {
  const b = createShapeBuilder();
  /** Point `p` of the outline at the `s`th join: a little ahead or behind, its foam's edges ragged, and lower at the ends. */
  const at = (s: number, p: number, colour: Rgb): number => {
    const [along, up] = WAVE_OUTLINE[p]!;
    const shift = WAVE_SHIFTS[s % WAVE_SHIFTS.length]!;
    const finger = WAVE_FINGERS[s % WAVE_FINGERS.length]!;
    const end = s === 0 || s === WAVE_LENGTHS ? 0.45 : s === 1 || s === WAVE_LENGTHS - 1 ? 0.86 : 1;
    // The edge of the foam on its back; its crest, which only dips; the lip's edge; and the white water at its foot.
    const drop = p === 4 ? shift * 1.8 : p === 5 ? Math.abs(shift) * 0.8 : p === 8 ? finger : p === 7 || p === 9 ? finger * 0.4 : 0;
    const out = p === 13 ? -finger * 0.5 : 0;
    const high = Math.max(0, up);
    return b.vertex((s / WAVE_LENGTHS) * 2 - 1, up < 0 ? up : (up - drop) * end, (along + out + shift * high) * (0.4 + 0.6 * end), colour);
  };
  for (let s = 0; s < WAVE_LENGTHS; s++) {
    for (let p = 0; p + 1 < WAVE_OUTLINE.length; p++) {
      const turns = WAVE_COLOURS[p]!;
      const colour = turns[s % turns.length]!;
      const [a, c, d, e] = [at(s, p, colour), at(s, p + 1, colour), at(s + 1, p + 1, colour), at(s + 1, p, colour)];
      // Cut across one way and then the other, as the ground's facets are.
      if ((s + p) % 2 === 0) {
        b.triangle(a, c, d);
        b.triangle(a, d, e);
      } else {
        b.triangle(a, c, e);
        b.triangle(c, d, e);
      }
    }
  }
  // Its two ends, each closed between its back and its face.
  for (const s of [0, WAVE_LENGTHS]) {
    let [low, high] = [0, WAVE_OUTLINE.length - 1];
    while (high - low > 1) {
      b.triangle(at(s, low, WAVE.back), at(s, low + 1, WAVE.back), at(s, high, WAVE.back));
      low++;
      if (high - low > 1) {
        b.triangle(at(s, low, WAVE.back), at(s, high - 1, WAVE.back), at(s, high, WAVE.back));
        high--;
      }
    }
  }
  return b.finish();
}

/**
 * The ring of a Conch's blast (M9.15), its outside one from the middle, its height in metres: a low ridge of see-through
 * facets, with a skirt either side hanging into the ground, so it still meets the road where that curves away under it.
 */
export function ringShape(): Shape {
  const b = createShapeBuilder();
  const SIDES = 44;
  const outline = [[0.86, -1.4], [0.86, 0.03], [0.93, 0.3], [1, 0.03], [1, -1.4]] as const;
  const at = (s: number, [radius, y]: readonly [number, number]): number => {
    const angle = (s / SIDES) * Math.PI * 2;
    return b.vertex(Math.cos(angle) * radius, y, Math.sin(angle) * radius, [1, 1, 1]);
  };
  for (let s = 0; s < SIDES; s++) {
    for (let p = 0; p + 1 < outline.length; p++) {
      const [a, c, d, e] = [at(s, outline[p]!), at(s, outline[p + 1]!), at(s + 1, outline[p + 1]!), at(s + 1, outline[p]!)];
      b.triangle(a, d, c);
      b.triangle(a, e, d);
    }
  }
  return b.finish();
}

/** The bubble round a kart, one across (half): a faceted ball of 80 triangles. */
export function bubbleShape(): Shape {
  const b = createShapeBuilder();
  b.ball(0, 0, 0, 1, 1, 1, [1, 1, 1] as Rgb, { split: true });
  return b.finish();
}
