import { beforeAll, describe, expect, it } from 'vitest';
import { config } from '../config';
import type { DrawnKart } from '../net/types';
import { loadRapier } from '../sim/physics/rapier';
import { createSimOn } from '../sim/sim';
import { hold } from '../testing/simDriving';
import { flatGround } from '../testing/testGrounds';
import { kartPose, type KartPose } from './carShape';
import { KART, RACER_COLOURS } from './palette';
import { kartOpacity, remoteCar, shownKart, slotColour } from './remoteKarts';

const EPS = 1e-9;
const view = config.render.online;
const RESPAWN_SHOWN = view.respawnShown;

/** The kart settled at rest, as the page keeps it (`restingKart`). */
let resting: KartPose;
beforeAll(async () => {
  const rapier = await loadRapier();
  const ground = flatGround();
  const sim = createSimOn(rapier, ground.course, config, ground.start);
  hold(sim, {}, 2);
  resting = kartPose(sim.state(), config);
  sim.free();
});

/** A kart from the network, standing still at the middle of the world, facing -z. */
function drawn(over: Partial<DrawnKart> = {}): DrawnKart {
  return {
    slot: 2,
    position: { x: 10, y: 0.56, z: -4 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    velocity: { x: 0, y: 0, z: -15 },
    spin: { x: 0, y: 0, z: 0 },
    steer: 0,
    drift: { phase: 'none', dir: 0, tier: 0, boostTier: 0 },
    flags: { passing: false, respawning: false },
    item: 0,
    effect: 0,
    fade: 1,
    ...over,
  };
}

describe('a kart’s colour by its room slot (M8.7b)', () => {
  it('is the kart’s own yellow-orange in slot 1, and the racers’ colours in order from slot 2', () => {
    expect(slotColour(1)).toEqual(KART.body);
    for (let slot = 2; slot <= 8; slot++) expect(slotColour(slot)).toEqual(RACER_COLOURS[slot - 2]);
  });

  it('gives every slot of a room a different colour', () => {
    const seen = new Set([1, 2, 3, 4, 5, 6, 7, 8].map((slot) => slotColour(slot).join(',')));
    expect(seen.size).toBe(8);
  });
});

describe('how solid a kart from the network is drawn (M8.7b)', () => {
  it('is solid while heard from, see-through as it fades, and gone at 0', () => {
    expect(kartOpacity(drawn(), view)).toBe(1);
    expect(kartOpacity(drawn({ fade: 0.4 }), view)).toBeCloseTo(0.4, 12);
    expect(kartOpacity(drawn({ fade: 0 }), view)).toBe(0);
    expect(kartOpacity(drawn({ fade: -1 }), view)).toBe(0);
    expect(kartOpacity(drawn({ fade: 2 }), view)).toBe(1);
  });

  it('is see-through while waiting to be put back', () => {
    const waiting = drawn({ flags: { passing: false, respawning: true } });
    expect(kartOpacity(waiting, view)).toBe(RESPAWN_SHOWN);
    expect(RESPAWN_SHOWN).toBeGreaterThan(0);
    expect(RESPAWN_SHOWN).toBeLessThan(1);
    expect(kartOpacity({ ...waiting, fade: 0.5 }, view)).toBeCloseTo(0.5 * RESPAWN_SHOWN, 12);
  });
});

describe('a kart from the network as the drawing reads it (M8.7b)', () => {
  it('stands its wheels where the resting kart’s are, so it sits on the road as the racers do', () => {
    const pose = kartPose(remoteCar(drawn(), 100, resting, config), config);
    expect(pose.position).toEqual(drawn().position);
    pose.wheels.forEach((wheel, i) => {
      expect(Math.abs(wheel.at.x - resting.wheels[i]!.at.x)).toBeLessThan(EPS);
      expect(Math.abs(wheel.at.y - resting.wheels[i]!.at.y)).toBeLessThan(EPS);
      expect(Math.abs(wheel.at.z - resting.wheels[i]!.at.z)).toBeLessThan(EPS);
    });
    expect(pose.lean).toBe(0);
    expect(pose.squash).toBe(1);
    expect(pose.sprites).toEqual([]);
  });

  it('does the same turned and moved', () => {
    const turned = drawn({ rotation: { x: 0, y: Math.sin(0.6), z: 0, w: Math.cos(0.6) }, position: { x: -30, y: 12, z: 80 } });
    const pose = kartPose(remoteCar(turned, 100, resting, config), config);
    pose.wheels.forEach((wheel, i) => {
      expect(Math.abs(wheel.at.x - resting.wheels[i]!.at.x)).toBeLessThan(1e-6);
      expect(Math.abs(wheel.at.y - resting.wheels[i]!.at.y)).toBeLessThan(1e-6);
      expect(Math.abs(wheel.at.z - resting.wheels[i]!.at.z)).toBeLessThan(1e-6);
    });
  });

  it('turns its front wheels with its steering, as your kart’s turn', () => {
    const right = kartPose(remoteCar(drawn({ steer: 127 }), 100, resting, config), config);
    expect(right.wheels[0]!.turn).toBeCloseTo(-config.render.car.steerAngle, 9);
    expect(right.wheels[1]!.turn).toBeCloseTo(-config.render.car.steerAngle, 9);
    expect(right.wheels[2]!.turn).toBe(0);
  });

  it('leans out of a slide, counter-steers, and throws sparks of its tier', () => {
    const sliding = drawn({ steer: 127, drift: { phase: 'slide', dir: 1, tier: 2, boostTier: 0 } });
    const pose = kartPose(remoteCar(sliding, 100, resting, config), config);
    // Out of a slide to the right: leaned left, wholly, as the record cannot say how far the nose has swung.
    expect(pose.lean).toBeCloseTo(config.render.car.lean, 12);
    expect(pose.wheels[0]!.turn).toBeCloseTo(config.render.car.counterSteer, 9);
    expect(pose.sprites.some((sprite) => sprite.kind === 'streak')).toBe(true);
  });

  it('shows the flame of the boost it is on, without the burst of letting go, which the record cannot time', () => {
    const boosting = drawn({ drift: { phase: 'none', dir: 0, tier: 0, boostTier: 3 } });
    const sprites = kartPose(remoteCar(boosting, 100, resting, config), config).sprites;
    expect(sprites.some((sprite) => sprite.kind === 'flame')).toBe(true);
    expect(sprites.some((sprite) => sprite.kind === 'star')).toBe(false);
  });

  it('leaves tyre smoke behind a slide on the road from its last steps', () => {
    const sliding = drawn({ drift: { phase: 'slide', dir: 1, tier: 1, boostTier: 0 } });
    const trail = Array.from({ length: 30 }, (_, k) => {
      const at = 70 + k;
      return remoteCar({ ...sliding, position: { x: 10, y: 0.56, z: -4 + (100 - at) * 0.25 } }, at, resting, config);
    });
    const pose = kartPose(remoteCar(sliding, 100, resting, config), config, trail, 100);
    expect(pose.sprites.some((sprite) => sprite.kind === 'smoke')).toBe(true);
    // Dust on grass instead.
    const grassy = trail.map((car) => ({ ...car, wheels: car.wheels.map((wheel) => ({ ...wheel, surface: 'grass' as const })) }));
    const onGrass = kartPose(remoteCar(sliding, 100, resting, config), config, grassy, 100).sprites.filter((sprite) => sprite.kind === 'smoke');
    expect(onGrass.length).toBeGreaterThan(0);
    expect(onGrass[0]!.colour).not.toEqual(pose.sprites.find((sprite) => sprite.kind === 'smoke')!.colour);
  });
});

describe('a kart from the network ready for the view (M8.7b)', () => {
  const eye = { x: 10, y: 3, z: 2 };
  const sliding = drawn({ drift: { phase: 'slide', dir: 1, tier: 3, boostTier: 0 } });

  it('is in its slot’s colour, solid, with its effects near the camera', () => {
    const shown = shownKart(sliding, 100, resting, config, eye)!;
    expect(shown.colour).toEqual(slotColour(2));
    expect(shown.opacity).toBe(1);
    expect(shown.pose.sprites.length).toBeGreaterThan(0);
    expect(shownKart(drawn({ slot: 5 }), 100, resting, config, eye)!.colour).toEqual(RACER_COLOURS[3]);
  });

  it('is nothing once faded out altogether', () => {
    expect(shownKart({ ...sliding, fade: 0 }, 100, resting, config, eye)).toBeNull();
  });

  it('fades its effects with it', () => {
    const whole = shownKart(sliding, 100, resting, config, eye)!;
    const half = shownKart({ ...sliding, fade: 0.5 }, 100, resting, config, eye)!;
    expect(half.opacity).toBeCloseTo(0.5, 12);
    expect(half.pose.sprites.length).toBe(whole.pose.sprites.length);
    half.pose.sprites.forEach((sprite, k) => expect(sprite.alpha).toBeCloseTo(whole.pose.sprites[k]!.alpha * 0.5, 9));
  });

  it('draws no effects far from the camera, as the racers (render.racers)', () => {
    const far = { x: 10, y: 3, z: -4 + config.render.racers.effectsWithin + 5 };
    expect(shownKart(sliding, 100, resting, config, far)!.pose.sprites).toEqual([]);
  });

  it('thins its smoke in a pack by the share given (M7.7d)', () => {
    const trail = Array.from({ length: 30 }, (_, k) => remoteCar({ ...sliding, position: { x: 10, y: 0.56, z: -4 + (30 - k) * 0.25 } }, 70 + k, resting, config));
    const alone = shownKart(sliding, 100, resting, config, eye, trail)!;
    const packed = shownKart(sliding, 100, resting, config, eye, trail, 0.5)!;
    const smoke = (kart: typeof alone) => kart.pose.sprites.filter((sprite) => sprite.kind === 'smoke');
    expect(smoke(alone).length).toBeGreaterThan(0);
    smoke(packed).forEach((sprite, k) => expect(sprite.alpha).toBeCloseTo(smoke(alone)[k]!.alpha * 0.5, 9));
  });
});
