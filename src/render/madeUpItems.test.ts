import { describe, expect, it } from 'vitest';
import { config } from '../config';
import { generateWorld } from '../gen';
import { rotate, type Vec3 } from '../sim/quat';
import { startPose } from '../sim/start';
import { dot, sub } from '../sim/vec';
import { itemsAddress, madeUpItems, YOURS } from './madeUpItems';

const params = (text: string) => new URLSearchParams(text);

describe('the made-up items’ address (M9.5, look=items with dev=1)', () => {
  it('is off without look=items or without developer mode', () => {
    expect(itemsAddress(params('look=items'), false)).toBeNull();
    expect(itemsAddress(params('look=pack'), true)).toBeNull();
    expect(itemsAddress(params(''), true)).toBeNull();
  });

  it('is near by default, and far or in a tunnel if asked', () => {
    expect(itemsAddress(params('look=items'), true)).toEqual({ view: 'near', you: null });
    expect(itemsAddress(params('look=items&view=far'), true)!.view).toBe('far');
    expect(itemsAddress(params('look=items&view=tunnel'), true)!.view).toBe('tunnel');
    expect(itemsAddress(params('look=items&view=other'), true)!.view).toBe('near');
    for (const view of ['blast', 'blown', 'wave'] as const) expect(itemsAddress(params(`look=items&view=${view}`), true)!.view).toBe(view);
    expect(itemsAddress(params('look=items&view=toString'), true)!.view).toBe('near');
  });

  it('puts one thing on your own kart if asked', () => {
    expect(itemsAddress(params('look=items&you=bubble'), true)!.you).toEqual(YOURS.bubble);
    expect(itemsAddress(params('look=items&you=gale'), true)!.you!.gale).toBe(true);
    expect(itemsAddress(params('look=items&you=gust'), true)!.you!.gust).toBe(true);
    expect(itemsAddress(params('look=items&you=hit'), true)!.you!.hitFor).toBeGreaterThanOrEqual(0);
    for (const text of ['you=', 'you=other', 'you=toString']) expect(itemsAddress(params(`look=items&${text}`), true)!.you).toBeNull();
  });
});

describe('the made-up scene', () => {
  const world = generateWorld(7, config);
  const you = startPose(world, config);
  const forward = rotate(you.rotation, { x: 0, y: 0, z: -1 });
  const ahead = (at: Vec3): number => dot(sub(at, you.position), forward);
  const scene = madeUpItems(world, config, 'near')!;

  it('has a full row ahead of your kart with one box gone', () => {
    const { boxes } = scene.shown;
    expect(boxes).toHaveLength(config.items.rows.boxes.length);
    expect(boxes.filter((box) => !box.up)).toHaveLength(1);
    for (const box of boxes) {
      expect(ahead(box.position)).toBeGreaterThan(8);
      expect(ahead(box.position)).toBeLessThan(30);
    }
  });

  it('has each thing an item leaves ahead, once, but for a Conch’s blast', () => {
    expect(scene.shown.things.map((thing) => thing.kind).sort()).toEqual(['coconut', 'crab', 'gull', 'parrot', 'seaweed', 'wave']);
    expect(new Set(scene.shown.things.map((thing) => thing.key)).size).toBe(6);
    for (const thing of scene.shown.things) expect(ahead(thing.position)).toBeGreaterThan(3);
  });

  it('has one friend in a bubble, one spun out and one in a gale, standing on the road apart from each other', () => {
    expect(scene.karts.filter(({ item }) => item.bubble > 0)).toHaveLength(1);
    expect(scene.karts.filter(({ item }) => item.spin > 0 && item.hitFor >= 0)).toHaveLength(1);
    expect(scene.karts.filter(({ item }) => item.gale)).toHaveLength(1);
    const places = [you.position, ...scene.karts.map(({ kart }) => kart.position)];
    places.forEach((a, k) => {
      for (const b of places.slice(k + 1)) expect(Math.hypot(a.x - b.x, a.z - b.z)).toBeGreaterThan(3);
    });
    expect(scene.watch).toBeNull();
  });

  it('is the same every time', () => {
    expect(madeUpItems(world, config, 'near')).toEqual(scene);
  });

  it('has a Conch blown by your own kart with view=blast, and by a friend ahead with view=blown (M9.15)', () => {
    const own = madeUpItems(world, config, 'blast')!;
    const [blast] = own.shown.things;
    expect(own.shown.things).toHaveLength(1);
    expect(blast!.kind).toBe('conch');
    expect(blast!.age).toBeLessThan(config.render.items.conch.life);
    expect(Math.abs(ahead(blast!.position))).toBeLessThan(1);
    // A friend in it, spun out, and one out of its reach.
    const away = own.karts.map(({ kart, item }) => ({ away: Math.hypot(kart.position.x - blast!.position.x, kart.position.z - blast!.position.z), spun: item.spin > 0 }));
    expect(away.some(({ away: far, spun }) => spun && far < config.items.conch.radius)).toBe(true);
    expect(away.some(({ away: far, spun }) => !spun && far > config.items.conch.radius)).toBe(true);
    const theirs = madeUpItems(world, config, 'blown')!;
    const [other] = theirs.shown.things;
    expect(other!.kind).toBe('conch');
    expect(ahead(other!.position)).toBeGreaterThan(config.items.conch.radius);
    expect(theirs.karts.some(({ kart }) => Math.hypot(kart.position.x - other!.position.x, kart.position.z - other!.position.z) < 0.5)).toBe(true);
  });

  it('has a Big Wave about to reach a kart that looks back at it with view=wave (M9.15)', () => {
    const { shown, karts, watch } = madeUpItems(world, config, 'wave')!;
    const [wave] = shown.things;
    expect(wave!.kind).toBe('wave');
    expect(wave!.half).toBeGreaterThanOrEqual(config.track.roadWidth / 2);
    const looking = karts.find(({ kart }) => kart.slot === watch)!.kart;
    const sight = rotate(looking.rotation, { x: 0, y: 0, z: -1 });
    const to = dot(sub(wave!.position, looking.position), sight);
    expect(to).toBeGreaterThan(8);
    expect(to).toBeLessThan(40);
    // It comes the other way.
    expect(sight.x * -Math.sin(wave!.heading) + sight.z * -Math.cos(wave!.heading)).toBeLessThan(-0.9);
  });

  it('puts the row about 100 m from the camera with view=far', () => {
    const far = madeUpItems(world, config, 'far')!;
    const { line } = world.track.candidates[world.track.winnerIndex]!;
    // Measured along the lap from your kart; the camera is a few metres behind it.
    expect(far.rowAhead).toBeGreaterThan(85);
    expect(far.rowAhead).toBeLessThan(100);
    expect(far.rowAhead).toBeLessThan(line.length);
    expect(far.karts).toEqual([]);
  });

  it('is in the lap’s longest tunnel with view=tunnel, watched from a kart of its own there, and nothing on an island with none', () => {
    expect(madeUpItems(world, config, 'tunnel')).toBeNull();
    const mountain = generateWorld(11, config);
    const inside = madeUpItems(mountain, config, 'tunnel')!;
    expect(inside.watch).toBe(1);
    expect(inside.karts.some(({ kart }) => kart.slot === 1)).toBe(true);
    const { line } = mountain.track.candidates[mountain.track.winnerIndex]!;
    const span = mountain.road.tunnels.spans.reduce((a, b) => (b.sampleCount > a.sampleCount ? b : a));
    // Each box is nearest a sample of the lap that is under the lid.
    for (const box of inside.shown.boxes) {
      let nearest = 0;
      let best = Infinity;
      for (let i = 0; i < line.count; i++) {
        const away = Math.hypot(line.x[i]! - box.position.x, line.z[i]! - box.position.z);
        if (away < best) [nearest, best] = [i, away];
      }
      expect((nearest - span.startIndex + line.count) % line.count).toBeLessThan(span.sampleCount);
    }
  });
});
