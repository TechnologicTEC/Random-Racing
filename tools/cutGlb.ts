/**
 * Cuts a model file (GLB) down to what the game reads of it (M9.15): the positions, the triangles and a colour, of the
 * materials named. No normals (everything here is flat shaded) and no pictures: each triangle's colour is read from the
 * picture once, here, and written on its corners. For `cutModel.mjs`; pure, so it can be tested without files.
 */

/** A picture's pixels: red, green, blue and alpha from 0 to 255, from its top row down. */
export interface CutPicture {
  width: number;
  height: number;
  data: ArrayLike<number>;
}

/** As much of a glTF file's description as is read or written here. */
export interface GltfJson {
  asset: { version: string; generator?: string; copyright?: string };
  scene?: number;
  scenes?: { nodes?: number[] }[];
  nodes?: { mesh?: number; children?: number[]; matrix?: number[]; translation?: number[]; rotation?: number[]; scale?: number[] }[];
  meshes?: { name?: string; primitives: { attributes: Record<string, number>; indices?: number; material?: number; mode?: number }[] }[];
  materials?: { name?: string; pbrMetallicRoughness?: { baseColorFactor?: number[]; baseColorTexture?: { index: number }; metallicFactor?: number; roughnessFactor?: number } }[];
  accessors?: { bufferView?: number; byteOffset?: number; componentType: number; normalized?: boolean; count: number; type: string; min?: number[]; max?: number[] }[];
  bufferViews?: { buffer: number; byteOffset?: number; byteLength: number; byteStride?: number; target?: number }[];
  buffers?: { byteLength: number }[];
  images?: { bufferView?: number; mimeType?: string; uri?: string }[];
  textures?: { source?: number }[];
}

const GLB = 0x46546c67;
const JSON_CHUNK = 0x4e4f534a;
const BIN_CHUNK = 0x004e4942;
const PARTS: Readonly<Record<string, number>> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
const FLOAT = 5126;
const BYTE = 5121;
const SHORT = 5123;
const INT = 5125;

/** A GLB file's description, its bytes, and a reader of any of its lists of numbers. */
export function readGlb(file: Uint8Array): { json: GltfJson; bin: Uint8Array; numbers: (accessor: number) => number[] } {
  const view = new DataView(file.buffer, file.byteOffset, file.byteLength);
  if (view.getUint32(0, true) !== GLB) throw new Error('Not a GLB file');
  const jsonLength = view.getUint32(12, true);
  const json = JSON.parse(new TextDecoder().decode(file.subarray(20, 20 + jsonLength))) as GltfJson;
  const start = 28 + jsonLength;
  const bin = file.subarray(start, start + view.getUint32(20 + jsonLength, true));
  const numbers = (index: number): number[] => {
    const { bufferView, byteOffset = 0, componentType, normalized, count, type } = json.accessors![index]!;
    const { byteOffset: from = 0, byteStride } = json.bufferViews![bufferView!]!;
    const parts = PARTS[type]!;
    const size = { [FLOAT]: 4, [BYTE]: 1, [SHORT]: 2, [INT]: 4 }[componentType];
    if (!size) throw new Error(`Numbers of kind ${componentType} are not read here`);
    const at = (k: number): number => {
      const o = start + from + byteOffset + Math.floor(k / parts) * (byteStride ?? size * parts) + (k % parts) * size;
      if (componentType === FLOAT) return view.getFloat32(o, true);
      if (componentType === INT) return view.getUint32(o, true);
      const whole = size === 1 ? view.getUint8(o) : view.getUint16(o, true);
      return normalized ? whole / (size === 1 ? 255 : 65535) : whole;
    };
    return Array.from({ length: count * parts }, (_, k) => at(k));
  };
  return { json, bin, numbers };
}

/** One channel of a screen colour (0 to 255) in linear light, as `palette.ts` has it. */
function toLinear(channel: number): number {
  const c = channel / 255;
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** Points spread evenly over a triangle, as shares of its three corners. */
const OVER: readonly (readonly [number, number, number])[] = Array.from({ length: 8 }, (_, a) => Array.from({ length: 8 - a }, (_, b) => [(a + 1 / 3) / 8, (b + 1 / 3) / 8, 1 - (a + b + 2 / 3) / 8] as const)).flat();

/** A picture's colour over a triangle of it, in linear light: the mean of points all over it, so no speck of paint decides a whole facet. */
function over(picture: CutPicture, corners: readonly (readonly [number, number])[]): number[] {
  const pixel = (at: number, size: number): number => Math.min(size - 1, Math.floor((at - Math.floor(at)) * size));
  const sum = [0, 0, 0];
  for (const share of OVER) {
    const [u, v] = [0, 1].map((k) => corners.reduce((total, corner, c) => total + corner[k]! * share[c]!, 0)) as [number, number];
    const k = (pixel(v, picture.height) * picture.width + pixel(u, picture.width)) * 4;
    for (let c = 0; c < 3; c++) sum[c]! += toLinear(picture.data[k + c]!);
  }
  return sum.map((total) => total / OVER.length);
}

export interface CutOptions {
  /** The materials (or meshes) kept, by name; none named keeps them all. */
  keep: readonly string[];
  /** Whose the model is and under what licence: written in the file. */
  credit: string;
  /** Reads a picture in the file (PNG). */
  read: (bytes: Uint8Array) => CutPicture;
}

/** The file cut down; the same file every time from the same one. */
export function cutGlb(file: Uint8Array, { keep, credit, read }: CutOptions): Uint8Array {
  const { json, bin, numbers } = readGlb(file);
  const moved = (json.nodes ?? []).some((node) => node.matrix || node.translation || node.rotation || node.scale);
  if (moved) throw new Error('A part of this file is moved by its node, which is not read here');

  const parts = (json.meshes ?? []).flatMap((mesh) => mesh.primitives.map((primitive) => ({ mesh: mesh.name ?? '', primitive, material: json.materials?.[primitive.material ?? -1] ?? {} })));
  for (const name of keep) if (!parts.some((part) => part.mesh === name || part.material.name === name)) throw new Error(`No material or mesh "${name}" in this file`);
  const kept = keep.length === 0 ? parts : parts.filter((part) => keep.includes(part.mesh) || keep.includes(part.material.name ?? ''));

  const out: GltfJson = {
    asset: { version: '2.0', generator: 'Random Racing, tools/cutModel.mjs: cut down', copyright: credit },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ mesh: 0 }],
    meshes: [{ primitives: [] }],
    materials: [],
    accessors: [],
    bufferViews: [],
    buffers: [],
  };
  const chunks: Uint8Array[] = [];
  let length = 0;
  /** Adds a list of numbers to the file; gives its number. */
  const add = (list: Float32Array | Uint16Array | Uint8Array, accessor: { componentType: number; count: number; type: string; normalized?: boolean; min?: number[]; max?: number[] }, target: number): number => {
    const bytes = new Uint8Array(Math.ceil(list.byteLength / 4) * 4);
    bytes.set(new Uint8Array(list.buffer, list.byteOffset, list.byteLength));
    out.bufferViews!.push({ buffer: 0, byteOffset: length, byteLength: list.byteLength, target });
    chunks.push(bytes);
    length += bytes.length;
    return out.accessors!.push({ bufferView: out.bufferViews!.length - 1, ...accessor }) - 1;
  };

  for (const { primitive, material } of kept) {
    if ((primitive.mode ?? 4) !== 4) throw new Error('Only lists of triangles are read here');
    const from = numbers(primitive.attributes.POSITION!);
    const index = primitive.indices === undefined ? Array.from({ length: from.length / 3 }, (_, k) => k) : numbers(primitive.indices);
    const { baseColorFactor = [1, 1, 1, 1], baseColorTexture } = material.pbrMetallicRoughness ?? {};
    let picture: CutPicture | null = null;
    let uvs: number[] = [];
    if (baseColorTexture) {
      const image = json.images![json.textures![baseColorTexture.index]!.source!]!;
      if (image.bufferView === undefined) throw new Error('A picture beside the file is not read here');
      const { byteOffset = 0, byteLength } = json.bufferViews![image.bufferView]!;
      picture = read(bin.subarray(byteOffset, byteOffset + byteLength));
      uvs = numbers(primitive.attributes.TEXCOORD_0!);
    }
    // Corners in the same place and the same colour are one, now that no normal tells them apart.
    const known = new Map<string, number>();
    const positions: number[] = [];
    const colours: number[] = [];
    const indices: number[] = [];
    for (let t = 0; t + 2 < index.length; t += 3) {
      const face = index.slice(t, t + 3);
      const colour = picture ? over(picture, face.map((v) => [uvs[v * 2]!, uvs[v * 2 + 1]!] as const)).map((c) => Math.round(c * 255)) : [];
      for (const v of face) {
        const place = from.slice(v * 3, v * 3 + 3);
        const key = [...place, ...colour].join();
        let at = known.get(key);
        if (at === undefined) {
          at = positions.length / 3;
          known.set(key, at);
          positions.push(...place);
          if (picture) colours.push(...colour, 255);
        }
        indices.push(at);
      }
    }
    const count = positions.length / 3;
    if (count > 65535) throw new Error('More corners than this writes');
    const each = (pick: (...values: number[]) => number): number[] => [0, 1, 2].map((axis) => positions.reduce((best, value, k) => (k % 3 === axis ? pick(best, value) : best), positions[axis]!));
    const attributes: Record<string, number> = {
      POSITION: add(new Float32Array(positions), { componentType: FLOAT, count, type: 'VEC3', min: each(Math.min), max: each(Math.max) }, 34962),
    };
    if (picture) attributes.COLOR_0 = add(new Uint8Array(colours), { componentType: BYTE, normalized: true, count, type: 'VEC4' }, 34962);
    out.meshes![0]!.primitives.push({
      attributes,
      indices: add(new Uint16Array(indices), { componentType: SHORT, count: indices.length, type: 'SCALAR' }, 34963),
      material: out.materials!.push({ ...(material.name === undefined ? {} : { name: material.name }), pbrMetallicRoughness: { baseColorFactor } }) - 1,
    });
  }
  out.buffers!.push({ byteLength: length });

  const text = new TextEncoder().encode(JSON.stringify(out));
  const jsonLength = Math.ceil(text.length / 4) * 4;
  const whole = new Uint8Array(28 + jsonLength + length).fill(0x20, 20, 20 + jsonLength);
  const view = new DataView(whole.buffer);
  [GLB, 2, whole.length, jsonLength, JSON_CHUNK].forEach((n, k) => view.setUint32(k * 4, n, true));
  whole.set(text, 20);
  view.setUint32(20 + jsonLength, length, true);
  view.setUint32(24 + jsonLength, BIN_CHUNK, true);
  let at = 28 + jsonLength;
  for (const chunk of chunks) {
    whole.set(chunk, at);
    at += chunk.length;
  }
  return whole;
}
