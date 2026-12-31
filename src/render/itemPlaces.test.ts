import { describe, expect, it } from 'vitest';
import { config } from '../config';
import { generateWorld } from '../gen';
import { roadPoint, roadUp } from '../sim/items/road';
import type { Vec3 } from '../sim/quat';
import { cross, dot, length, sub } from '../sim/vec';
import { bendWing, blastAt, boxScale, flapAngle, halfRoad, onRoad, placeBoxes, placeBubbles, placeRings, placeThings, type ItemsShown } from './itemPlaces';

const look = config.render.items;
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

  it('tells how far the road rises over it a blast’s reach ahead and behind, in a dip, and nothing on a crest (M9.15)', () => {
    const { line, profile } = world.track.candidates[world.track.winnerIndex]!;
    const bend = (i: number): number => profile!.height[(i + 8) % line.count]! + profile!.height[(i - 8 + line.count) % line.count]! - 2 * profile!.height[i]!;
    const places = Array.from({ length: line.count }, (_, i) => i).sort((a, b) => bend(a) - bend(b));
    expect(onRoad(world, places[0]! * line.spacing, 0).rise).toBe(0);
    const dip = places.at(-1)! * line.spacing;
    const place = onRoad(world, dip, 0);
    const reach = config.render.items.conch.radius;
    const over = [reach, -reach].map((by) => dot(sub(roadPoint(world, dip + by, 0).position, place.position), place.normal));
    expect(place.rise).toBeCloseTo(Math.max(...over), 1);
    expect(place.rise).toBeGreaterThan(0.2);
  });

  it('carries half the road’s width, so a wave is as wide as the road wherever it is (M9.15)', () => {
    expect(onRoad(world, 333, 4).half).toBe(halfRoad(world, 333));
  });

  it('is half the road wide where it is, read between two samples as the road itself is (M9.15)', () => {
    const { line } = world.track.candidates[world.track.winnerIndex]!;
    const { width } = world.road;
    expect(halfRoad(world, 40 * line.spacing)).toBeCloseTo(width[40]! / 2, 9);
    expect(halfRoad(world, 40.5 * line.spacing)).toBeCloseTo((width[40]! + width[41]!) / 4, 9);
    expect(halfRoad(world, line.length + 40 * line.spacing)).toBeCloseTo(width[40]! / 2, 6);
    expect(halfRoad(world, -line.spacing / 2)).toBeCloseTo((width[line.count - 1]! + width[0]!) / 4, 6);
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

describe('a Crab (M9.15)', () => {
  const out = new Float32Array(16);
  const crab = (age: number, heading = 0) => {
    placeThings([thing({ kind: 'crab', age, heading })], 'crab', look, out);
    return columns(out);
  };

  it('faces back along the road, to the karts that come, so it goes sideways to and fro', () => {
    // Heading 0 goes to -z: its face, -z of the model, looks to +z.
    const { z } = crab(LONG);
    expect(z.z).toBeLessThan(-0.98);
    expect(Math.abs(z.x)).toBeLessThan(0.05);
  });

  it('scuttles: a small bob and a small tilt from side to side, from its age alone, never into the road', () => {
    const { step, bob, sway } = look.crab;
    const all = Array.from({ length: step * 2 }, (_, k) => crab(LONG + k));
    for (const { at } of all) expect(at.y).toBeGreaterThanOrEqual(0);
    expect(Math.max(...all.map(({ at }) => at.y))).toBeCloseTo(bob, 2);
    expect(bob).toBeLessThan(0.15);
    const tilts = all.map(({ x }) => Math.asin(x.y));
    expect(Math.max(...tilts)).toBeCloseTo(sway, 2);
    expect(Math.min(...tilts)).toBeCloseTo(-sway, 2);
    expect(crab(LONG)).toEqual(all[0]);
  });
});

describe('a Conch’s blast (M9.15)', () => {
  const { conch } = look;
  const out = new Float32Array(16 * 4);
  const whole = new Float32Array(4);
  const blown = (age: number, over: Partial<Shown> = {}) => thing({ kind: 'conch', age, ...over });

  it('lasts and reaches as far as the rules’ own', () => {
    expect(conch.radius).toBe(config.items.conch.radius);
    expect(conch.life).toBe(config.items.conch.time * config.sim.stepsPerSecond);
  });

  it('holds the shell up over its kart, clear of the driver’s head, and is gone with the blast', () => {
    expect(placeThings([blown(conch.life / 2)], 'conch', look, out)).toBe(1);
    const shell = columns(out);
    expect(shell.at.y).toBeCloseTo(conch.height, 5);
    expect(conch.height).toBeGreaterThan(1.6);
    expect(length(shell.x)).toBeCloseTo(1, 5);
    expect(placeThings([blown(conch.life)], 'conch', look, out)).toBe(0);
  });

  it('spreads a ring over the road to the blast’s whole reach, quickly at first, then lets it fade there', () => {
    const { grow } = conch.ring;
    const radii = Array.from({ length: conch.life }, (_, k) => blastAt(k, look));
    radii.slice(1).forEach(({ radius }, k) => expect(radius).toBeGreaterThanOrEqual(radii[k]!.radius));
    expect(radii[0]!.radius).toBeLessThan(3);
    expect(blastAt(grow / 2, look).radius).toBeGreaterThan(conch.radius * 0.6);
    expect(blastAt(grow, look)).toEqual({ radius: conch.radius, shown: 1 });
    expect(blastAt((grow + conch.life) / 2, look).shown).toBeCloseTo(0.5, 5);
    expect(blastAt(conch.life, look).shown).toBe(0);
  });

  it('lifts the ring as it spreads where the road rises round it, so a dip does not bury it', () => {
    const lift = (age: number, rise: number) => {
      placeRings([blown(age, { rise })], look, out, whole);
      return columns(out).at.y;
    };
    expect(lift(conch.ring.grow, 0)).toBeCloseTo(0, 5);
    expect(lift(conch.ring.grow, 0.5)).toBeCloseTo(0.5, 5);
    expect(lift(0, 0.5)).toBeLessThan(0.02);
  });

  it('lays the ring on the road as it slopes, as wide as the blast is and no taller for it', () => {
    const normal = { x: 0.1, y: Math.sqrt(1 - 0.05), z: -0.2 };
    const position = { x: 4, y: 3, z: 2 };
    expect(placeRings([thing(), blown(conch.ring.grow, { normal, position }), blown(conch.life)], look, out, whole)).toBe(1);
    const ring = columns(out);
    expect(length(ring.x)).toBeCloseTo(conch.radius, 4);
    expect(length(ring.z)).toBeCloseTo(conch.radius, 4);
    expect(length(ring.y)).toBeCloseTo(1, 5);
    expect(dot(ring.y, normal)).toBeCloseTo(1, 5);
    expect(ring.at.x).toBeCloseTo(4, 5);
    expect(whole[0]).toBeCloseTo(1, 5);
  });
});

describe('a Parrot (M9.15)', () => {
  it('flies level over the karts, higher than a gull, facing its heading, its wings beating slowly', () => {
    const out = new Float32Array(16);
    placeThings([thing({ kind: 'parrot', heading: Math.PI / 2, normal: { x: 0.2, y: Math.sqrt(0.96), z: 0 } })], 'parrot', look, out);
    const bird = columns(out);
    expect(bird.at.y).toBeGreaterThan(look.gull.height + look.gull.bob);
    expect(bird.at.y).toBeLessThan(3);
    expect(bird.y.y).toBeCloseTo(1, 5);
    expect(bird.z.x).toBeCloseTo(1, 5);
    const { beat, high, low } = look.parrot;
    const angles = Array.from({ length: beat }, (_, k) => flapAngle(k, '3:9', look, 'parrot'));
    expect(Math.max(...angles)).toBeCloseTo(high, 1);
    expect(Math.min(...angles)).toBeCloseTo(low, 1);
  });
});

describe('a Big Wave (M9.15)', () => {
  const out = new Float32Array(16);
  const wave = (over: Partial<Shown> = {}) => {
    placeThings([thing({ kind: 'wave', half: 12, ...over })], 'wave', look, out);
    return columns(out);
  };

  it('is stretched to half the road either side, and no taller or deeper for it', () => {
    expect(length(wave().x)).toBeCloseTo(12, 4);
    expect(length(wave({ half: 9 }).x)).toBeCloseTo(9, 4);
    expect(length(wave().y)).toBeCloseTo(look.wave.height, 4);
    expect(length(wave().z)).toBeCloseTo(look.wave.height, 4);
    // One with no width given is as wide as the road mostly is.
    expect(length(wave({ half: undefined }).x)).toBeCloseTo(config.track.roadWidth / 2, 4);
  });

  it('lies across the road as it slopes and is banked, its front the way it goes', () => {
    const normal = { x: 0.1, y: Math.sqrt(1 - 0.05), z: -0.2 };
    const { x, z } = wave({ normal });
    expect(dot(x, normal)).toBeCloseTo(0, 4);
    expect(z.z).toBeGreaterThan(0);
    expect(dot(cross(x, columns(out).y), z)).toBeGreaterThan(0);
  });

  it('rocks slightly as it rolls, from its age alone', () => {
    const { roll, beat } = look.wave;
    const tips = Array.from({ length: beat }, (_, k) => {
      const { y } = wave({ age: LONG + k });
      return Math.asin(-y.z / length(y));
    });
    expect(Math.max(...tips)).toBeCloseTo(roll, 2);
    expect(Math.min(...tips)).toBeCloseTo(-roll, 2);
    expect(roll).toBeLessThan(0.15);
  });

  it('rises out of the road over its first steps, as wide as ever', () => {
    const { x, y } = wave({ age: 0 });
    expect(length(x)).toBeCloseTo(12, 4);
    expect(length(y)).toBeLessThan(0.05);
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
