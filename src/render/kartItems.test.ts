import { beforeAll, describe, expect, it } from 'vitest';
import { config } from '../config';
import type { DrawnKart } from '../net/types';
import { loadRapier } from '../sim/physics/rapier';
import { createSimOn, type CarState } from '../sim/sim';
import { hold } from '../testing/simDriving';
import { flatGround } from '../testing/testGrounds';
import { kartPose, type KartPose } from './carShape';
import { hitStars, spinTurn, windSprites, type KartItemLook } from './kartItems';
import { shownKart } from './remoteKarts';

const NOTHING: KartItemLook = { spin: 0, bubble: 0, gust: false, gale: false, hitFor: -1 };
const look = config.render.items.kart;

let state: CarState;
let resting: KartPose;
beforeAll(async () => {
  const rapier = await loadRapier();
  const ground = flatGround();
  const sim = createSimOn(rapier, ground.course, config, ground.start);
  hold(sim, {}, 2);
  state = sim.state();
  resting = kartPose(state, config);
  sim.free();
});
const posed = (item?: KartItemLook, moment = 600) => kartPose({ ...state, step: 600 }, config, [], moment, item);

describe('a kart spun out by a hit (M9.5)', () => {
  it('turns once right round over the spin-out, fast at first, and ends facing as it did', () => {
    expect(spinTurn(0)).toBe(0);
    expect(spinTurn(1)).toBeCloseTo(Math.PI * 2, 9);
    expect(spinTurn(0.5)).toBeGreaterThan(Math.PI);
    for (let k = 1; k <= 20; k++) expect(spinTurn(k / 20)).toBeGreaterThan(spinTurn((k - 1) / 20));
    // It settles: the last tenth turns less than the first.
    expect(spinTurn(1) - spinTurn(0.9)).toBeLessThan(spinTurn(0.1));
  });

  it('is only drawn turned: the kart’s own place and turn stay the simulation’s', () => {
    const pose = posed({ ...NOTHING, spin: 0.3 });
    expect(pose.spun).toBeCloseTo(spinTurn(0.3), 9);
    expect(pose.position).toEqual(posed().position);
    expect(pose.rotation).toEqual(posed().rotation);
  });
});

describe('the stars of a hit', () => {
  it('are a few small ones over the kart, spreading and fading, then none', () => {
    const { count, life, size } = look.stars;
    const early = hitStars(2, look.stars, 4);
    const late = hitStars(life - 2, look.stars, 4);
    expect(early).toHaveLength(count);
    expect(count).toBeLessThanOrEqual(8);
    for (const star of early) {
      expect(star.kind).toBe('star');
      expect(star.width).toBeLessThanOrEqual(size);
    }
    const spread = (stars: typeof early) => Math.max(...stars.map((star) => Math.hypot(star.at.x, star.at.z)));
    expect(spread(late)).toBeGreaterThan(spread(early));
    expect(late[0]!.alpha).toBeLessThan(early[0]!.alpha);
    expect(hitStars(life, look.stars, 4)).toEqual([]);
    expect(hitStars(-1, look.stars, 4)).toEqual([]);
  });
});

describe('the wind of a gust and a gale', () => {
  it('is pale streaks running back past the kart, by the moment alone', () => {
    const gust = windSprites(100, false, look);
    expect(gust).toHaveLength(look.gust.count);
    for (const streak of gust) {
      expect(streak.kind).toBe('wind');
      expect(streak.alpha).toBeLessThanOrEqual(look.gust.alpha);
      // Beside the kart, never through it.
      expect(Math.abs(streak.at.x)).toBeGreaterThan(0.7);
      // Leaning out to its own side, so the camera straight behind sees its length and not a dot.
      expect(streak.axis.x * Math.sign(streak.at.x)).toBeGreaterThan(0.3);
    }
    expect(windSprites(100, false, look)).toEqual(gust);
    // A step later each has run further back, but for one that has begun again.
    const next = windSprites(101, false, look);
    expect(next.filter((streak, k) => streak.at.z > gust[k]!.at.z).length).toBeGreaterThanOrEqual(gust.length - 1);
  });

  it('whirls round the kart in a gale', () => {
    const now = windSprites(100, true, look);
    const next = windSprites(101, true, look);
    expect(now).toHaveLength(look.gale.count);
    now.forEach((streak, k) => {
      const turn = (at: { x: number; y: number }) => Math.atan2(at.y - look.gale.lift, at.x);
      const by = turn(next[k]!.at) - turn(streak.at);
      expect(((by + Math.PI * 3) % (Math.PI * 2)) - Math.PI).toBeCloseTo(look.gale.whirl, 6);
    });
  });
});

describe('a kart’s pose with what items do to it', () => {
  it('is exactly today’s without the argument, and nothing is added while nothing acts on it', () => {
    const today = kartPose(state, config);
    expect(Object.keys(today).sort()).toEqual(['lean', 'position', 'rotation', 'sprites', 'squash', 'wheels']);
    expect(kartPose(state, config, [], state.step, undefined)).toStrictEqual(today);
    expect(posed(NOTHING).sprites).toEqual([]);
    expect(posed(NOTHING).spun).toBe(0);
  });

  it('carries its bubble for the view', () => {
    expect(posed({ ...NOTHING, bubble: 0.7 }).bubble).toBe(0.7);
  });

  it('has the boost’s flame and pale streaks in a gust, and more in a gale', () => {
    for (const item of [{ ...NOTHING, gust: true }, { ...NOTHING, gale: true }]) {
      const kinds = posed(item).sprites.map((sprite) => sprite.kind);
      expect(kinds.filter((kind) => kind === 'flame')).toHaveLength(4);
      expect(kinds).toContain('wind');
      // Not the burst of letting go of a slide.
      expect(kinds).not.toContain('star');
    }
  });

  it('keeps the drift’s own boost flame when it is on one already', () => {
    const boosting = { ...state, drift: { ...state.drift, boostLeft: 0.4, boostTier: 3 as const } };
    const flames = (item?: KartItemLook) => kartPose(boosting, config, [], boosting.step, item).sprites.filter((sprite) => sprite.kind === 'flame');
    expect(flames({ ...NOTHING, gust: true })).toEqual(flames());
  });

  it('comes to a kart from the network the same way, its effects fading with the distance', () => {
    const kart: DrawnKart = {
      slot: 3,
      position: { x: 0, y: 0.56, z: 0 },
      rotation: { x: 0, y: 0, z: 0, w: 1 },
      velocity: { x: 0, y: 0, z: -15 },
      spin: { x: 0, y: 0, z: 0 },
      steer: 0,
      drift: { phase: 'none', dir: 0, tier: 0, boostTier: 0 },
      flags: { passing: false, respawning: false },
      item: 0,
      effect: 0,
      fade: 1,
    };
    const item = { ...NOTHING, spin: 0.4, bubble: 1, hitFor: 5 };
    const near = shownKart(kart, 600, resting, config, { x: 0, y: 2, z: 6 }, [], 1, 600, item)!;
    expect(near.pose.spun).toBeCloseTo(spinTurn(0.4), 9);
    expect(near.pose.bubble).toBe(1);
    expect(near.pose.sprites.some((sprite) => sprite.kind === 'star')).toBe(true);
    const far = shownKart(kart, 600, resting, config, { x: 0, y: 2, z: 300 }, [], 1, 600, item)!;
    expect(far.pose.sprites).toEqual([]);
    // The spin and the bubble are what others need to see from far off.
    expect(far.pose.spun).toBeCloseTo(spinTurn(0.4), 9);
    expect(far.pose.bubble).toBe(1);
  });
});
