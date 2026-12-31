import { describe, expect, it } from 'vitest';
import { config } from '../config';
import { generateWorld } from '../gen';
import { roadPoint, roadUp } from '../sim/items/road';
import type { Vec3 } from '../sim/quat';
import { cross, dot, length } from '../sim/vec';
import { bendWing, boxScale, flapAngle, onRoad, placeBoxes, placeBubbles, placeThings, type ItemsShown } from './itemPlaces';
import { ITEMS_LOOK } from './itemsLook';

const look = ITEMS_LOOK;
const UP: Vec3 = { x: 0, y: 1, z: 0 };
/** Long enough ago that nothing is still popping or growing. */
const LONG = 1000;
type Box = ItemsShown['boxes'][number];
type Shown = ItemsShown['things'][number];
const box = (over: Partial<Box> = {}): Box => ({ position: { x: 5, y: 2, z: -3 }, normal: UP, up: true, since: LONG, ...over });
const thing = (over: Partial<Shown> = {}): Shown => ({ key: '1:40', kind: 'coconut', position: { x: 0, y: 0, z: 0 }, normal: UP, heading: 0, age: LONG, ...over });
/** An instance's matrix as its columns: where x, y and z go, and its place. */
const columns = (m: Float32Array, k = 0) => {
  const [x, y, z, at] = [0, 4, 8, 12].map((c) => ({ x: m[k * 16 + c]!, y: m[k * 16 + c + 1]!, z: m[k * 16 + c + 2]! }));
  return { x: x!, y: y!, z: z!, at: at! };
};

describe('a place on the road for the drawing (M9.5)', () => {
  const world = generateWorld(1, config);

  it('is the road’s point, its up, and the way the lap goes there', () => {
    for (const along of [0, 210.3, 777]) {
      const point = roadPoint(world, along, 4);
      const place = onRoad(world, along, 4);
      expect(place.position).toEqual(point.position);
      expect(place.normal).toEqual(roadUp(point));
      // A heading of h faces -z turned by h about the up axis.
      const flat = Math.hypot(point.forward.x, point.forward.z);
      expect(-Math.sin(place.heading)).toBeCloseTo(point.forward.x / flat, 9);
      expect(-Math.cos(place.heading)).toBeCloseTo(point.forward.z / flat, 9);
    }
  });
});

describe('the boxes’ places', () => {
  const out = new Float32Array(16 * 4);

  it('stand just clear of the road, whole, and turn slowly with the moment', () => {
    expect(placeBoxes([box()], 0, look, out)).toBe(1);
    const first = columns(out);
    expect(first.at.x).toBe(5);
    expect(first.at.y).toBeCloseTo(2 + look.box.gap, 5);
    expect(first.at.z).toBe(-3);
    for (const axis of [first.x, first.y, first.z]) expect(length(axis)).toBeCloseTo(1, 5);
    placeBoxes([box()], 60, look, out);
    // A second later it has turned by a second's worth, and slowly.
    expect(Math.acos(dot(first.x, columns(out).x))).toBeCloseTo(60 * look.box.turn, 4);
    expect(look.box.turn * 60).toBeLessThan(Math.PI / 2);
  });

  it('stand square to a tilted road, never inside out', () => {
    const normal = { x: 0.1, y: Math.sqrt(1 - 0.05), z: -0.2 };
    placeBoxes([box({ normal })], 37, look, out);
    const { x, y, z } = columns(out);
    expect(dot(y, normal)).toBeCloseTo(1, 5);
    expect(dot(cross(x, y), z)).toBeCloseTo(1, 5);
  });

  it('are left out once popped, so a row has a gap', () => {
    const boxes = [box(), box({ up: false, position: { x: 1, y: 0, z: 0 } }), box({ position: { x: 9, y: 0, z: 0 } })];
    expect(placeBoxes(boxes, 0, look, out)).toBe(2);
    expect(columns(out, 1).at.x).toBe(9);
  });

  it('swell and pop when taken, and grow back', () => {
    const { pop, grow, swell } = look.box;
    expect(boxScale(false, 0, look)).toBe(1);
    const sizes = Array.from({ length: pop + 1 }, (_, k) => boxScale(false, k, look));
    expect(Math.max(...sizes)).toBeGreaterThan(1);
    expect(Math.max(...sizes)).toBeLessThanOrEqual(1 + swell);
    expect(sizes.at(-1)).toBe(0);
    expect(boxScale(false, pop + 50, look)).toBe(0);
    expect(boxScale(true, 0, look)).toBe(0);
    expect(boxScale(true, grow / 2, look)).toBeGreaterThan(0.3);
    expect(boxScale(true, grow, look)).toBe(1);
    expect(boxScale(true, LONG, look)).toBe(1);
  });
});

describe('the things’ places', () => {
  const out = new Float32Array(16 * 4);
  const placed = (over: Partial<Shown>) => {
    placeThings([thing(over)], over.kind ?? 'coconut', look, out);
    return columns(out);
  };

  it('puts only the kind asked for, one after another', () => {
    const things = [thing({ kind: 'seaweed' }), thing(), thing({ kind: 'gull' }), thing({ position: { x: 7, y: 0, z: 0 } })];
    expect(placeThings(things, 'coconut', look, out)).toBe(2);
    expect(columns(out, 1).at.x).toBeCloseTo(7, 5);
    expect(placeThings(things, 'gull', look, out)).toBe(1);
    expect(placeThings([], 'gull', look, out)).toBe(0);
  });

  it('rolls a coconut forward on the road, its middle its own radius up', () => {
    const before = placed({ age: 200 });
    expect(before.at.y).toBeCloseTo(look.coconut.radius, 5);
    // Heading 0 goes to -z: over a fifth of a radian its top moves that way.
    const after = placed({ age: 200 + 0.2 / look.coconut.roll });
    expect(cross(before.y, after.y).x).toBeCloseTo(-Math.sin(0.2), 4);
  });

  it('flies a gull over its place on the road, facing its heading', () => {
    const gull = placed({ kind: 'gull', heading: Math.PI / 2 });
    expect(gull.at.y).toBeGreaterThan(1.4);
    expect(gull.at.y).toBeLessThan(2.1);
    expect(gull.y.y).toBeCloseTo(1, 5);
    // Its front, -z, goes to -x with a quarter turn to the left.
    expect(gull.z.x).toBeCloseTo(1, 5);
  });

  it('lays each clump of seaweed its own way round, the same way every time', () => {
    const first = placed({ kind: 'seaweed', key: '1:40' });
    const other = placed({ kind: 'seaweed', key: '2:41' });
    expect(placed({ kind: 'seaweed', key: '1:40' })).toEqual(first);
    expect(dot(first.x, other.x)).toBeLessThan(0.99);
  });

  it('grows each from nothing over its first steps, so none pops in', () => {
    expect(length(placed({ age: 0 }).x)).toBeLessThan(0.05);
    expect(length(placed({ age: look.appear }).x)).toBeCloseTo(1, 5);
  });
});

describe('a gull’s wings', () => {
  it('beat by the step, between their highest and lowest, each gull at its own moment', () => {
    const { beat, high, low } = look.gull;
    const angles = Array.from({ length: beat }, (_, k) => flapAngle(k, '3:9', look));
    expect(Math.max(...angles)).toBeCloseTo(high, 1);
    expect(Math.min(...angles)).toBeCloseTo(low, 1);
    expect(flapAngle(beat + 5, '3:9', look)).toBeCloseTo(flapAngle(5, '3:9', look), 9);
    expect(flapAngle(5, '3:9', look)).not.toBeCloseTo(flapAngle(5, '4:7', look), 3);
  });

  it('bend about the shoulders: the body stays, both tips move alike, and no wing grows longer', () => {
    const { shoulder } = look.gull;
    expect(bendWing(0.5 * shoulder, 0.1, 0.7, shoulder)).toEqual([0.5 * shoulder, 0.1]);
    const right = bendWing(0.6, 0.3, 0.5, shoulder);
    const left = bendWing(-0.6, 0.3, 0.5, shoulder);
    expect(left[0]).toBeCloseTo(-right[0], 12);
    expect(left[1]).toBeCloseTo(right[1], 12);
    // A turn upwards lifts the tip.
    expect(right[1]).toBeGreaterThan(0.3);
    expect(Math.hypot(right[0] - shoulder, right[1])).toBeCloseTo(Math.hypot(0.6 - shoulder, 0.3), 12);
    expect(bendWing(0.6, 0.3, 0, shoulder)[0]).toBeCloseTo(0.6, 12);
  });
});

describe('the bubbles round karts', () => {
  const out = new Float32Array(16 * 2);
  const whole = new Float32Array(2);
  const at = { position: { x: 1, y: 2, z: 3 }, rotation: { x: 0, y: 0, z: 0, w: 1 } };

  it('stand round their karts, as solid as they are whole, swelling as they pop', () => {
    expect(placeBubbles([{ ...at, whole: 1 }, { ...at, whole: 0.5 }], look, out, whole)).toBe(2);
    expect(Array.from(whole)).toEqual([1, 0.5]);
    const first = columns(out);
    expect(length(first.x)).toBeCloseTo(look.bubble.radius, 5);
    expect(first.at.x).toBe(1);
    expect(first.at.y).toBeCloseTo(2 + look.bubble.lift, 5);
    expect(length(columns(out, 1).x)).toBeGreaterThan(look.bubble.radius);
  });

  it('leave out a kart with none', () => {
    expect(placeBubbles([{ ...at, whole: 0 }], look, out, whole)).toBe(0);
  });
});
