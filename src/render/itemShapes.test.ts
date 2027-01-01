import { describe, expect, it } from 'vitest';
import { bakeShape, ITEM_MODELS, pictureAt, ringShape, standInShape, waveShape, type ItemModel, type ItemModelKind, type RawMesh } from './itemShapes';
import { toLinear } from './palette';

const KINDS: ItemModelKind[] = ['box', 'seaweed', 'coconut', 'gull', 'crab', 'conch', 'parrot'];
const PLAIN: ItemModel = { file: 'x.glb', turn: [0, 0, 0], stretch: [1, 1, 1], across: 'x', size: 1, stand: 0.5, bright: 1 };

/** One triangle in the xy plane, 2 wide and 1 high. */
const triangle = (over: Partial<RawMesh> = {}): RawMesh => ({ positions: [0, 0, 0, 2, 0, 0, 2, 1, 0], index: null, uvs: null, colours: null, colour: [1, 1, 1], picture: null, ...over });

/** How far a shape reaches along each axis: [least, most] of x, y and z. */
function extent(positions: ArrayLike<number>): [number, number][] {
  return [0, 1, 2].map((axis) => {
    let least = Infinity;
    let most = -Infinity;
    for (let v = axis; v < positions.length; v += 3) {
      least = Math.min(least, positions[v]!);
      most = Math.max(most, positions[v]!);
    }
    return [least, most];
  });
}

describe('an item model baked into one shape (M9.5)', () => {
  it('gives every triangle corners of its own in one colour, so it is flat', () => {
    // A square of two triangles sharing two corners.
    const square = triangle({ positions: [0, 0, 0, 1, 0, 0, 1, 1, 0, 0, 1, 0], index: [0, 1, 2, 0, 2, 3], colour: [0.2, 0.4, 0.6] });
    const shape = bakeShape([square], PLAIN);
    expect(shape.positions).toHaveLength(18);
    expect(Array.from(shape.indices)).toEqual([0, 1, 2, 3, 4, 5]);
    for (let v = 0; v < 6; v++) {
      expect(shape.colors[v * 3]).toBeCloseTo(0.2, 6);
      expect(shape.colors[v * 3 + 1]).toBeCloseTo(0.4, 6);
      expect(shape.colors[v * 3 + 2]).toBeCloseTo(0.6, 6);
    }
  });

  it('merges every mesh of the file, each in its own material’s colour', () => {
    const shape = bakeShape([triangle({ colour: [1, 0, 0] }), triangle({ colour: [0, 0, 1] })], PLAIN);
    expect(shape.positions).toHaveLength(18);
    expect(Array.from(shape.colors.slice(0, 3))).toEqual([1, 0, 0]);
    expect(Array.from(shape.colors.slice(9, 12))).toEqual([0, 0, 1]);
  });

  it('reads a face’s colour from the picture at its middle, in linear light, times the material’s and the corners’ colours', () => {
    // Two pixels side by side: the left red, the right a middle grey. The face's middle is in the right one.
    const picture = { width: 2, height: 1, data: [255, 0, 0, 255, 128, 128, 128, 255] };
    const shape = bakeShape([triangle({ picture, uvs: [0.6, 0, 0.9, 0, 0.9, 1], colour: [0.5, 1, 1], colours: [1, 1, 0.5, 1, 1, 0.5, 1, 1, 0.5] })], PLAIN);
    const grey = toLinear(128 / 255);
    expect(shape.colors[0]).toBeCloseTo(grey * 0.5, 6);
    expect(shape.colors[1]).toBeCloseTo(grey, 6);
    expect(shape.colors[2]).toBeCloseTo(grey * 0.5, 6);
  });

  it('reads a picture from its top row down, as glTF has it, and round again past its edges', () => {
    const picture = { width: 1, height: 2, data: [255, 255, 255, 255, 0, 0, 0, 255] };
    expect(pictureAt(picture, 0.5, 0.25)).toEqual([1, 1, 1]);
    expect(pictureAt(picture, 0.5, 0.75)).toEqual([0, 0, 0]);
    expect(pictureAt(picture, 3.5, -0.75)).toEqual([1, 1, 1]);
    expect(pictureAt(picture, 1, 1)).toEqual([1, 1, 1]);
  });

  it('is brightened by its table entry, never past white', () => {
    const shape = bakeShape([triangle({ colour: [0.2, 0.4, 0.8] })], { ...PLAIN, bright: 2 });
    expect(shape.colors[0]).toBeCloseTo(0.4, 6);
    expect(shape.colors[1]).toBeCloseTo(0.8, 6);
    expect(shape.colors[2]).toBe(1);
  });

  it('is sized along the axis its table entry names, and stands as far up as it says', () => {
    const middle = bakeShape([triangle()], { ...PLAIN, size: 4 });
    expect(extent(middle.positions)).toEqual([[-2, 2], [-1, 1], [0, 0]]);
    const base = bakeShape([triangle()], { ...PLAIN, across: 'y', size: 3, stand: 0 });
    expect(extent(base.positions)).toEqual([[-3, 3], [0, 3], [0, 0]]);
    expect(base.top).toBe(3);
    expect(base.reach).toBeCloseTo(3, 6);
  });

  it('is turned before it is stretched and sized: a beak along +x turned to the front, -z', () => {
    // Turned a quarter about y, +x goes to -z; then twice as wide.
    const shape = bakeShape([triangle({ positions: [0, 0, 0, 2, 0, 0, 0, 0, 1] })], { ...PLAIN, turn: [0, Math.PI / 2, 0], stretch: [2, 1, 1], across: 'z', size: 2 });
    const [x, , z] = extent(shape.positions);
    expect(z![1] - z![0]).toBeCloseTo(2, 6);
    expect(x![1] - x![0]).toBeCloseTo(2, 6);
    // The beak (the second corner) is at the front.
    expect(shape.positions[5]).toBeCloseTo(-1, 6);
  });
});

describe('the table of item models', () => {
  it('has a file for each kind drawn as a model, each its own', () => {
    expect(Object.keys(ITEM_MODELS).sort()).toEqual([...KINDS].sort());
    expect(new Set(KINDS.map((kind) => ITEM_MODELS[kind].file)).size).toBe(7);
  });
});

describe('the stand-ins, until a file is there', () => {
  it.each(KINDS)('%s: a few triangles in the size its model has', (kind) => {
    const shape = standInShape(kind);
    const { across, size, stand } = ITEM_MODELS[kind];
    expect(shape.indices.length / 3).toBeLessThanOrEqual(120);
    const reach = extent(shape.positions);
    const [least, most] = reach['xyz'.indexOf(across)]!;
    expect(most - least).toBeCloseTo(size, 4);
    const [bottom, top] = reach[1]!;
    expect(bottom).toBeCloseTo(-stand * (top - bottom), 5);
  });

  it('are plain: every triangle in one colour', () => {
    for (const kind of KINDS) {
      const { colors, indices } = standInShape(kind);
      for (let t = 0; t < indices.length; t += 3) {
        const at = (k: number) => Array.from(colors.slice(indices[t + k]! * 3, indices[t + k]! * 3 + 3));
        expect(at(1)).toEqual(at(0));
        expect(at(2)).toEqual(at(0));
      }
    }
  });
});

/** Whether every triangle of a shape is in one colour. */
const plain = ({ colors, indices }: { colors: Float32Array; indices: Uint32Array }): boolean => {
  for (let t = 0; t < indices.length; t += 3) {
    const [a, b, c] = [0, 1, 2].map((k) => Array.from(colors.slice(indices[t + k]! * 3, indices[t + k]! * 3 + 3)).join());
    if (a !== b || b !== c) return false;
  }
  return true;
};

describe('the Big Wave, built in code (M9.15)', () => {
  const { positions, colors, indices } = waveShape();
  const corners = Array.from({ length: positions.length / 3 }, (_, v) => ({ x: positions[v * 3]!, y: positions[v * 3 + 1]!, z: positions[v * 3 + 2]!, pale: Math.min(...colors.slice(v * 3, v * 3 + 3)) }));

  it('is one across either side and one high, its foot in the road, in plain facets', () => {
    const [x, y] = extent(positions);
    expect(x![0]).toBeCloseTo(-1, 6);
    expect(x![1]).toBeCloseTo(1, 6);
    expect(y![1]).toBeCloseTo(1, 1);
    expect(y![0]).toBeLessThan(-0.05);
    expect(plain({ colors, indices })).toBe(true);
    expect(indices.length / 3).toBeLessThanOrEqual(750);
  });

  it('is alike along its length, so stretching it to a wide road does not show', () => {
    // The crest of each eighth of it is as high as the whole's, but for its rounded ends.
    for (let k = 1; k < 7; k++) {
      const part = corners.filter(({ x }) => x >= -1 + k / 4 && x <= -0.75 + k / 4);
      expect(Math.max(...part.map(({ y }) => y))).toBeGreaterThan(0.93);
    }
  });

  it('has a pale lip that curls over to the front, with a hollow under it', () => {
    const lip = corners.filter(({ x, y, pale }) => Math.abs(x) < 0.7 && y > 0.6 && pale > 0.6);
    const front = Math.min(...lip.map(({ z }) => z));
    // Under the lip the blue face lies well behind it.
    const face = corners.filter(({ x, y, pale }) => Math.abs(x) < 0.7 && y > 0.15 && y < 0.5 && pale < 0.3);
    expect(front).toBeLessThan(Math.min(...face.map(({ z }) => z)) - 0.15);
    // Its back is blue, not foam.
    const back = corners.filter(({ y, z }) => z > 0.4 && y > 0.1);
    expect(back.length).toBeGreaterThan(0);
    for (const { pale } of back) expect(pale).toBeLessThan(0.3);
  });
});

describe('the ring of a Conch’s blast (M9.15)', () => {
  it('is a low band round a circle of one, hanging into the ground so it meets it where the road curves away', () => {
    const { positions, indices } = ringShape();
    const [x, y, z] = extent(positions);
    for (const axis of [x!, z!]) {
      expect(axis[1]).toBeCloseTo(1, 1);
      expect(axis[1]).toBeLessThanOrEqual(1);
    }
    expect(y![1]).toBeLessThan(0.5);
    expect(y![0]).toBeLessThan(-0.5);
    // Nothing in its middle, where the kart is.
    for (let v = 0; v < positions.length; v += 3) expect(Math.hypot(positions[v]!, positions[v + 2]!)).toBeGreaterThan(0.75);
    expect(indices.length / 3).toBeLessThanOrEqual(400);
  });

  it('is wound to face outwards, as it is drawn from one side only', () => {
    const { positions, indices } = ringShape();
    const at = (k: number) => [0, 1, 2].map((c) => positions[indices[k]! * 3 + c]!) as [number, number, number];
    for (let t = 0; t < indices.length; t += 3) {
      const [a, b, c] = [at(t), at(t + 1), at(t + 2)];
      const [u, w] = [b.map((n, k) => n - a[k]!), c.map((n, k) => n - a[k]!)] as [number[], number[]];
      const normal = [u[1]! * w[2]! - u[2]! * w[1]!, u[2]! * w[0]! - u[0]! * w[2]!, u[0]! * w[1]! - u[1]! * w[0]!];
      // Away from the middle of the band: up, out from the ring's middle, or in towards it.
      const middle = [0, 1, 2].map((k) => (a[k]! + b[k]! + c[k]!) / 3);
      const round = Math.hypot(middle[0]!, middle[2]!);
      const core = [(middle[0]! / round) * 0.93, -0.4, (middle[2]! / round) * 0.93];
      expect(normal.reduce((sum, n, k) => sum + n * (middle[k]! - core[k]!), 0)).toBeGreaterThan(0);
    }
  });
});
