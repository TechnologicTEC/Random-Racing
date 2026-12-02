import { describe, expect, it } from 'vitest';
import { config } from '../config';
import { NEUTRAL_INPUT, makeInput } from '../sim/input';
import type { DriftView, WheelState } from '../sim/car/car';
import {
  GROUND_KINDS,
  groundSound,
  hearCar,
  noiseSamples,
  QUIET,
  screech,
  soundSetup,
  soundTargets,
  whooshAt,
  type Ground,
  type GroundKind,
  type SoundCar,
} from './sound';

const cfg = config.sound;
const top = config.car.engine.topSpeed;
const SPS = config.sim.stepsPerSecond;
const setup = soundSetup(config);

const STILL: DriftView = { phase: 'none', dir: 0, tier: 0, angle: 0, hop: 0, boostLeft: 0, boostTier: 0, ended: null, ends: 0 };
const wheel = (touching: boolean, surface: WheelState['surface'] = 'road'): WheelState => ({ touching, squash: touching ? 0.1 : 0, surface: touching ? surface : null, at: { x: 0, y: 0, z: 0 } });
const DOWN = [wheel(true), wheel(true), wheel(true), wheel(true)];
const UP = [wheel(false), wheel(false), wheel(false), wheel(false)];
const sliding = (tier: 0 | 1 | 2 | 3): DriftView => ({ ...STILL, phase: 'slide', dir: 1, tier });

/** The car at a step, going at a speed, with what else is given. */
const car = (step: number, speed: number, more: Partial<SoundCar> = {}): SoundCar => ({ step, speed, input: NEUTRAL_INPUT, drift: STILL, wheels: DOWN, touch: null, ...more });

describe('groundSound: the ground under the wheels (M6.4c; rock and snow only since M6.4f, Tane)', () => {
  const g = cfg.ground;
  const on = (surface: WheelState['surface'], count = 4): WheelState[] =>
    [0, 1, 2, 3].map((i) => (i < count ? wheel(true, surface) : wheel(false)));
  const quiet = (heard: Ground, but: GroundKind | null = null) => {
    for (const kind of GROUND_KINDS) if (kind !== but) expect(heard[kind].gain, kind).toBe(0);
  };

  it('has a sound for rock and snow only', () => {
    expect([...GROUND_KINDS]).toEqual(['rock', 'snow']);
  });

  it('is silent driving along the road, and on grass, sand and kerbs (Tane, M6.4f)', () => {
    for (const speed of [0, 10, 30, top]) quiet(groundSound(DOWN, speed, setup));
    for (const surface of ['grass', 'sand', 'kerb'] as const) quiet(groundSound(on(surface), g.full, setup));
  });

  it('gives rock and snow each its own sound, at its own loudness, and only that one', () => {
    for (const kind of GROUND_KINDS) {
      const heard = groundSound(on(kind), g.full, setup);
      expect(heard[kind].gain, kind).toBeCloseTo(g[kind].gain, 9);
      quiet(heard, kind);
    }
  });

  it('gets louder with the speed, from nothing at its least to its full loudness, either way', () => {
    const at = (speed: number) => groundSound(on('rock'), speed, setup).rock.gain;
    expect(at(0)).toBe(0);
    expect(at(g.least)).toBe(0);
    let last = 0;
    for (let speed = g.least + 1; speed <= g.full; speed += 2) {
      expect(at(speed)).toBeGreaterThan(last);
      last = at(speed);
    }
    expect(at(g.full * 2)).toBeCloseTo(g.rock.gain, 9);
    expect(groundSound(on('rock'), -12, setup)).toEqual(groundSound(on('rock'), 12, setup));
  });

  it('gets louder with more wheels on it, and is silent in the air', () => {
    const wheels = (count: number) => groundSound(on('snow', count), g.full, setup).snow.gain;
    expect(wheels(2)).toBeCloseTo(wheels(4) / 2, 9);
    expect(wheels(1)).toBeLessThan(wheels(2));
    quiet(groundSound(UP, g.full, setup));
    // Two wheels on rock and two on the road: half the rock, nothing from the road.
    const half = groundSound([wheel(true, 'rock'), wheel(true, 'rock'), wheel(true), wheel(true)], g.full, setup);
    expect(half.rock.gain).toBeCloseTo(g.rock.gain / 2, 9);
    quiet(half, 'rock');
  });

  it('crunches over snow in grains', () => {
    expect(groundSound(on('snow'), 20, setup).snow.rate).toBeCloseTo(20 / g.snow.every, 9);
  });

  it('plays the gravel recording on rock faster with the speed, from its slowest at its least to its fastest at full (M6.4g)', () => {
    const rate = (speed: number) => groundSound(on('rock'), speed, setup).rock.rate;
    expect(rate(0)).toBeCloseTo(g.rock.rate[0], 9);
    expect(rate(g.full)).toBeCloseTo(g.rock.rate[1], 9);
    expect(rate(g.full * 2)).toBeCloseTo(g.rock.rate[1], 9);
    expect(rate((g.least + g.full) / 2)).toBeGreaterThan(g.rock.rate[0]);
    expect(rate((g.least + g.full) / 2)).toBeLessThan(g.rock.rate[1]);
    expect(g.rock.rate[1]).toBeGreaterThan(g.rock.rate[0]);
  });
});

describe('screech: the tyres in a slide', () => {
  it('is silent unless the car is sliding', () => {
    expect(screech(STILL, 30, DOWN, cfg).gain).toBe(0);
    expect(screech({ ...STILL, phase: 'hop' }, 30, DOWN, cfg).gain).toBe(0);
  });

  it('gets louder and brighter tier by tier', () => {
    const heard = ([0, 1, 2, 3] as const).map((tier) => screech(sliding(tier), 30, DOWN, cfg));
    for (let k = 1; k < 4; k++) {
      expect(heard[k]!.gain).toBeGreaterThan(heard[k - 1]!.gain);
      expect(heard[k]!.filter).toBeGreaterThan(heard[k - 1]!.filter);
    }
    expect(heard[0]!.gain).toBeGreaterThan(0);
  });

  it('is silent sliding off the road: only tyres on the road or a kerb squeal (the ground has its own sound)', () => {
    const grass = [wheel(true, 'grass'), wheel(true, 'grass'), wheel(true, 'grass'), wheel(true, 'grass')];
    expect(screech(sliding(2), 30, grass, cfg).gain).toBe(0);
    const kerb = [wheel(true, 'kerb'), wheel(true, 'grass'), wheel(false), wheel(false)];
    expect(screech(sliding(2), 30, kerb, cfg).gain).toBeGreaterThan(0);
  });

  it('is silent with every wheel off the ground, and when the car is too slow to squeal', () => {
    expect(screech(sliding(2), 30, UP, cfg).gain).toBe(0);
    expect(screech(sliding(2), cfg.screech.least - 0.1, DOWN, cfg).gain).toBe(0);
    expect(screech(sliding(2), cfg.screech.full / 2, DOWN, cfg).gain).toBeLessThan(screech(sliding(2), cfg.screech.full, DOWN, cfg).gain);
  });
});

describe('whooshAt: a boost s rising whoosh', () => {
  it('rises in pitch over its length, and is gone at its end', () => {
    let last = -Infinity;
    for (let t = 0; t < cfg.boost.length; t += 0.05) {
      const { filter } = whooshAt(t, 2, cfg);
      expect(filter).toBeGreaterThan(last);
      last = filter;
    }
    expect(whooshAt(0, 2, cfg).filter).toBeCloseTo(cfg.boost.from, 6);
    expect(whooshAt(cfg.boost.length, 2, cfg).gain).toBe(0);
    expect(whooshAt(cfg.boost.length + 1, 2, cfg).gain).toBe(0);
  });

  it('swells in and fades out, and is louder for a higher tier', () => {
    expect(whooshAt(0, 1, cfg).gain).toBe(0);
    expect(whooshAt(cfg.boost.attack, 1, cfg).gain).toBeCloseTo(cfg.boost.tiers[0], 9);
    expect(whooshAt(cfg.boost.attack, 3, cfg).gain).toBeGreaterThan(whooshAt(cfg.boost.attack, 1, cfg).gain);
  });
});

describe('soundTargets: what the page sets the sounds to each frame (M6.4b)', () => {
  const heard = hearCar(QUIET, car(10, 30, { drift: sliding(2), input: makeInput({ throttle: 1 }) }), setup).heard;

  it('passes on what is heard, at the configured volume', () => {
    const targets = soundTargets(heard, false, cfg);
    expect(targets.master).toBe(cfg.master);
    expect(targets.screech).toEqual(heard.screech);
    expect(targets.ground).toEqual(heard.ground);
    expect(targets).not.toHaveProperty('engine');
  });

  it('silences the car when it is not heard (paused, on a menu, another camera), keeping the rates where they were', () => {
    const was = soundTargets(heard, false, cfg);
    const targets = soundTargets(null, false, cfg, was);
    expect(targets.screech.gain).toBe(0);
    expect(targets.screech.filter).toBe(was.screech.filter);
    for (const kind of GROUND_KINDS) {
      expect(targets.ground[kind].gain).toBe(0);
      expect(targets.ground[kind].rate).toBe(was.ground[kind].rate);
    }
    expect(targets.master).toBe(cfg.master);
    for (const kind of GROUND_KINDS) expect(soundTargets(null, false, cfg).ground[kind]).toEqual({ gain: 0, rate: 0 });
  });

  it('turns everything down to nothing when muted', () => {
    expect(soundTargets(heard, true, cfg).master).toBe(0);
    expect(soundTargets(heard, true, cfg).ground).toEqual(heard.ground);
  });
});

describe('noiseSamples: the noise the screech, rumble and whoosh are made from (M6.4b)', () => {
  it('is the same every time, between -1 and 1, centred on 0 and never stuck', () => {
    const noise = noiseSamples(20000);
    expect(noise).toEqual(noiseSamples(20000));
    expect(noise).toHaveLength(20000);
    let sum = 0;
    for (const v of noise) {
      expect(v).toBeGreaterThanOrEqual(-1);
      expect(v).toBeLessThanOrEqual(1);
      sum += v;
    }
    expect(Math.abs(sum / noise.length)).toBeLessThan(0.02);
    expect(new Set(noise).size).toBeGreaterThan(19000);
  });
});

describe('hearCar: everything heard from the car, frame by frame', () => {
  it('hears nothing on a quiet drive along the road, full throttle or not: no engine (Tane at check-in 2)', () => {
    for (const input of [NEUTRAL_INPUT, makeInput({ throttle: 1 })]) {
      const { heard } = hearCar(QUIET, car(10, 20, { input }), setup);
      expect(heard).not.toHaveProperty('engine');
      expect(heard.screech.gain).toBe(0);
      for (const kind of GROUND_KINDS) expect(heard.ground[kind].gain).toBe(0);
      expect(heard.whoosh).toBe(0);
      expect(heard.thud).toBe(0);
    }
  });

  it('hears the ground under the wheels', () => {
    const rock = [wheel(true, 'rock'), wheel(true, 'rock'), wheel(true, 'rock'), wheel(true, 'rock')];
    const { heard } = hearCar(QUIET, car(10, 20, { wheels: rock }), setup);
    expect(heard.ground).toEqual(groundSound(rock, 20, setup));
    expect(heard.ground.rock.gain).toBeGreaterThan(0);
  });

  it('whooshes once when a boost starts, at its tier, and again when a new one starts while it runs', () => {
    let memory = hearCar(QUIET, car(1, 30), setup).memory;
    const started = hearCar(memory, car(2, 30, { drift: { ...STILL, boostTier: 2, boostLeft: 1 } }), setup);
    expect(started.heard.whoosh).toBe(2);
    const running = hearCar(started.memory, car(3, 31, { drift: { ...STILL, boostTier: 2, boostLeft: 1 - 1 / SPS } }), setup);
    expect(running.heard.whoosh).toBe(0);
    memory = running.memory;
    const again = hearCar(memory, car(4, 32, { drift: { ...STILL, boostTier: 3, boostLeft: 1.6 } }), setup);
    expect(again.heard.whoosh).toBe(3);
  });

  it('thuds on a new hit, as hard as the car was going, but not again while it scrapes along', () => {
    let memory = hearCar(QUIET, car(1, 25), setup).memory;
    const hit = hearCar(memory, car(2, 12, { touch: 'wall' }), setup);
    expect(hit.heard.thud).toBeGreaterThan(0);
    memory = hit.memory;
    for (let step = 3; step < 3 + cfg.thud.again * SPS - 1; step++) {
      const scrape = hearCar(memory, car(step, 12, { touch: 'wall' }), setup);
      expect(scrape.heard.thud).toBe(0);
      memory = scrape.memory;
    }
    const soft = hearCar(hearCar(QUIET, car(1, 8), setup).memory, car(2, 6, { touch: 'tree' }), setup);
    expect(soft.heard.thud).toBeGreaterThan(0);
    expect(soft.heard.thud).toBeLessThan(hit.heard.thud);
    const crawl = hearCar(hearCar(QUIET, car(1, cfg.thud.least - 0.5), setup).memory, car(2, 0, { touch: 'wall' }), setup);
    expect(crawl.heard.thud).toBe(0);
  });

  it('thuds again on a hit after the car has been clear of walls for long enough', () => {
    let memory = hearCar(QUIET, car(1, 25), setup).memory;
    memory = hearCar(memory, car(2, 12, { touch: 'wall' }), setup).memory;
    const later = 2 + cfg.thud.again * SPS;
    memory = hearCar(memory, car(later - 1, 25), setup).memory;
    expect(hearCar(memory, car(later, 20, { touch: 'rock' }), setup).heard.thud).toBeGreaterThan(0);
  });

  it('starts fresh when the simulation goes back in time: no whoosh or thud from what came before', () => {
    let memory = hearCar(QUIET, car(500, 30, { drift: { ...STILL, boostTier: 1, boostLeft: 0.2 } }), setup).memory;
    const back = hearCar(memory, car(0, 0, { touch: 'wall' }), setup);
    expect(back.heard.thud).toBe(0);
    memory = back.memory;
    expect(memory.step).toBe(0);
  });

  it('screeches in a slide on the road', () => {
    const { heard } = hearCar(QUIET, car(10, 30, { drift: sliding(3) }), setup);
    expect(heard.screech).toEqual(screech(sliding(3), 30, DOWN, cfg));
  });
});
