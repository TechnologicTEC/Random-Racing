import { describe, expect, it } from 'vitest';
import { cutGlb, readGlb, type CutPicture } from '../../tools/cutGlb';

/** The bytes of a GLB file from its description and its numbers. */
function glb(json: object, bin: Uint8Array): Uint8Array {
  const text = new TextEncoder().encode(JSON.stringify(json));
  const jsonLength = Math.ceil(text.length / 4) * 4;
  const binLength = Math.ceil(bin.length / 4) * 4;
  const out = new Uint8Array(12 + 8 + jsonLength + 8 + binLength).fill(0x20, 20, 20 + jsonLength);
  const view = new DataView(out.buffer);
  [0x46546c67, 2, out.length, jsonLength, 0x4e4f534a].forEach((n, k) => view.setUint32(k * 4, n, true));
  out.set(text, 20);
  view.setUint32(20 + jsonLength, binLength, true);
  view.setUint32(24 + jsonLength, 0x004e4942, true);
  out.set(bin, 28 + jsonLength);
  return out;
}

/** A square of two triangles, its middle corners given twice as a file with normals does, in two materials: `shell` with a picture, `stand` plain. */
function example(node: object = {}): Uint8Array {
  const positions = [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0];
  const uvs = [0, 0, 0.4, 0, 0.4, 1, 0.6, 0, 1, 0, 1, 1];
  const floats = new Float32Array([...positions, ...Array.from({ length: 6 }, () => [0, 0, 1]).flat(), ...uvs]);
  const bin = new Uint8Array(floats.byteLength + 12 + 4);
  bin.set(new Uint8Array(floats.buffer));
  bin.set(new Uint8Array(new Uint16Array([0, 1, 2, 3, 4, 5]).buffer), floats.byteLength);
  bin.set([9, 9, 9, 9], floats.byteLength + 12);
  const primitive = (material: number) => ({ attributes: { POSITION: 0, NORMAL: 1, TEXCOORD_0: 2 }, indices: 3, material });
  return glb(
    {
      asset: { version: '2.0' },
      buffers: [{ byteLength: bin.length }],
      bufferViews: [
        { buffer: 0, byteOffset: 0, byteLength: 72 },
        { buffer: 0, byteOffset: 72, byteLength: 72 },
        { buffer: 0, byteOffset: 144, byteLength: 48 },
        { buffer: 0, byteOffset: 192, byteLength: 12 },
        { buffer: 0, byteOffset: 204, byteLength: 4 },
      ],
      accessors: [
        { bufferView: 0, componentType: 5126, count: 6, type: 'VEC3' },
        { bufferView: 1, componentType: 5126, count: 6, type: 'VEC3' },
        { bufferView: 2, componentType: 5126, count: 6, type: 'VEC2' },
        { bufferView: 3, componentType: 5123, count: 6, type: 'SCALAR' },
      ],
      images: [{ bufferView: 4, mimeType: 'image/png' }],
      textures: [{ source: 0 }],
      materials: [
        { name: 'shell', pbrMetallicRoughness: { baseColorTexture: { index: 0 }, baseColorFactor: [1, 0.5, 1, 1] } },
        { name: 'stand', pbrMetallicRoughness: { baseColorFactor: [0.2, 0.3, 0.4, 1] } },
      ],
      meshes: [{ name: 'thing', primitives: [primitive(0), primitive(1)] }],
      nodes: [{ mesh: 0, ...node }],
      scenes: [{ nodes: [0] }],
      scene: 0,
    },
    bin,
  );
}

/** Its left half white and its right half black. */
const picture: CutPicture = { width: 2, height: 1, data: [255, 255, 255, 255, 0, 0, 0, 255] };
const read = () => picture;

describe('a model file cut down to what the game reads (M9.15, tools/cutGlb.ts)', () => {
  it('keeps only the materials named, and throws for one the file does not have', () => {
    const { json } = readGlb(cutGlb(example(), { keep: ['stand'], credit: 'x', read }));
    expect(json.materials!.map((material) => material.name)).toEqual(['stand']);
    expect(json.meshes![0]!.primitives).toHaveLength(1);
    expect(() => cutGlb(example(), { keep: ['lid'], credit: 'x', read })).toThrow(/lid/);
    expect(readGlb(cutGlb(example(), { keep: [], credit: 'x', read })).json.meshes![0]!.primitives).toHaveLength(2);
  });

  it('keeps positions, corners and the material’s colour, and no normals, picture or picture’s places', () => {
    const { json, numbers } = readGlb(cutGlb(example(), { keep: ['stand'], credit: 'x', read }));
    const { attributes, indices } = json.meshes![0]!.primitives[0]!;
    expect(Object.keys(attributes)).toEqual(['POSITION']);
    expect(json.images).toBeUndefined();
    expect(json.textures).toBeUndefined();
    expect(json.materials![0]!.pbrMetallicRoughness!.baseColorFactor).toEqual([0.2, 0.3, 0.4, 1]);
    // Its triangles as they were, the corners two of them share now one.
    const at = numbers(attributes.POSITION!);
    expect(at).toHaveLength(4 * 3);
    const corners = numbers(indices!).flatMap((v) => at.slice(v * 3, v * 3 + 3));
    expect(corners).toEqual([0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 0, 0, 1, 1, 0, 0, 1, 0]);
    expect(json.accessors![attributes.POSITION!]).toMatchObject({ min: [0, 0, 0], max: [1, 1, 0] });
  });

  it('gives each triangle its picture’s own colour as its corners’, in linear light', () => {
    const { json, numbers } = readGlb(cutGlb(example(), { keep: ['shell'], credit: 'x', read }));
    const { attributes, indices } = json.meshes![0]!.primitives[0]!;
    expect(Object.keys(attributes).sort()).toEqual(['COLOR_0', 'POSITION']);
    const colours = numbers(attributes.COLOR_0!);
    const seen = numbers(indices!).map((v) => colours.slice(v * 4, v * 4 + 3));
    expect(seen.slice(0, 3)).toEqual([[1, 1, 1], [1, 1, 1], [1, 1, 1]]);
    expect(seen.slice(3)).toEqual([[0, 0, 0], [0, 0, 0], [0, 0, 0]]);
    // The material's own colour still goes over it, as in the file.
    expect(json.materials![0]!.pbrMetallicRoughness).toEqual({ baseColorFactor: [1, 0.5, 1, 1] });
  });

  it('says in the file whose it is and that it was changed', () => {
    const { json } = readGlb(cutGlb(example(), { keep: [], credit: '"Thing" by Someone, CC-BY 3.0', read }));
    expect(json.asset.copyright).toBe('"Thing" by Someone, CC-BY 3.0');
    expect(json.asset.generator).toContain('cut down');
  });

  it('is smaller, whole, and the same every time', () => {
    const from = example();
    const once = cutGlb(from, { keep: ['stand'], credit: 'x', read });
    expect(once.length).toBeLessThan(from.length);
    expect(once.length % 4).toBe(0);
    expect(new DataView(once.buffer).getUint32(8, true)).toBe(once.length);
    expect(cutGlb(from, { keep: ['stand'], credit: 'x', read })).toEqual(once);
  });

  it('refuses a file whose parts are moved by their nodes, which it would lose', () => {
    expect(() => cutGlb(example({ translation: [1, 0, 0] }), { keep: [], credit: 'x', read })).toThrow(/moved/);
  });
});
