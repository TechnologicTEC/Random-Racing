import type { ThingKind } from '../sim/items/types';
import { block } from './carShape';
import { ITEM_STAND_INS, toLinear, type Rgb } from './palette';
import { createShapeBuilder, type Shape } from './treeShapes';

/**
 * The item boxes and items as plain triangle data (M9.5): which file each is drawn from, how a file's meshes are baked
 * into one flat-coloured shape, and the plain stand-ins made here for until a file is there. No Three.js, so it can be
 * tested on its own; `itemModels.ts` reads the files, `itemsView.ts` draws the shapes.
 */

/** The things drawn so far: the other four are M9.15's. */
export type DrawnThing = Extract<ThingKind, 'seaweed' | 'coconut' | 'gull'>;

/** What is drawn from a model file: the box, and everything an item leaves on the road. A bubble is made in code. */
export type ItemModelKind = 'box' | DrawnThing;

/** A model file and how it is fitted: turned, then stretched, then sized. Swapping a file changes its line here alone. */
export interface ItemModel {
  /** In `public/items/`, copied unchanged and listed in its LICENSE.md. */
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

/** The four files (authors, licences and sources in `public/items/LICENSE.md`); Tane may pick others. */
export const ITEM_MODELS: Readonly<Record<ItemModelKind, ItemModel>> = {
  box: { file: 'crate.glb', turn: [0, 0, 0], stretch: [1, 1, 1], across: 'y', size: 1.2, stand: 0, bright: 1.9 },
  // Laid over on its back, spread wide and pressed low, as kelp washed ashore: 2.4 m long, about 2.4 m wide and 0.45 m high.
  seaweed: { file: 'kelp.glb', turn: [QUARTER, 0, 0], stretch: [2, 0.42, 1], across: 'z', size: 2.4, stand: 0, bright: 1.6 },
  coconut: { file: 'coconut.glb', turn: [0, 0, 0], stretch: [1, 1, 1], across: 'y', size: 0.8, stand: 0.5, bright: 1.5 },
  // Its beak points along +x in the file. Its zero is at its shoulders, which its wings turn about (`bendWing`).
  gull: { file: 'gull.glb', turn: [0, QUARTER, 0], stretch: [1, 1, 1], across: 'x', size: 1.45, stand: 0.55, bright: 1 },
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
 * clump, a ball and a bird, in the size its file is fitted to (`ITEM_MODELS`).
 */
export function standInShape(kind: ItemModelKind): Shape {
  const b = createShapeBuilder();
  const { crate, crateEdge, seaweed, coconut, gull, gullWing, gullBeak } = ITEM_STAND_INS;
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
  } else {
    block(b, [-0.11, 0.11, -0.45, 0.55, -0.16], [-0.07, 0.07, -0.4, 0.6, 0.06], gull); // body and tail
    block(b, [-0.07, 0.07, -0.62, -0.4, -0.06], [-0.05, 0.05, -0.6, -0.42, 0.1], gull); // head
    block(b, [-0.025, 0.025, -0.76, -0.6, -0.02], [-0.02, 0.02, -0.72, -0.6, 0.03], gullBeak);
    for (const side of [-1, 1]) {
      // A wing: a thin flat board out and up from the shoulder, seen from above and below.
      const at = (x: number, y: number, z: number): number => b.vertex(side * x, y, z, gullWing);
      const [a, c, d, e] = [at(0.08, 0, -0.22), at(0.72, 0.3, -0.05), at(0.72, 0.3, 0.12), at(0.08, 0, 0.18)];
      for (const [p, q, r] of [[a, c, d], [a, d, e], [a, d, c], [a, e, d]] as const) b.triangle(p!, q!, r!);
    }
  }
  const shape = b.finish();
  fit(shape.positions, ITEM_MODELS[kind]);
  return measured(shape.positions, shape.colors, shape.indices);
}

/** The bubble round a kart, one across (half): a faceted ball of 80 triangles. */
export function bubbleShape(): Shape {
  const b = createShapeBuilder();
  b.ball(0, 0, 0, 1, 1, 1, [1, 1, 1] as Rgb, { split: true });
  return b.finish();
}
