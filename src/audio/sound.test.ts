import { describe, expect, it } from 'vitest';
import { config } from '../config';
import { NEUTRAL_INPUT, makeInput } from '../sim/input';
import type { DriftView, WheelState } from '../sim/car/car';
import { engineNote, hearCar, noiseSamples, onWoodenDeck, QUIET, screech, soundSetup, soundTargets, whooshAt, type SoundCar } from './sound';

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

describe('engineNote: the engine s two tones', () => {
  it('rises in pitch with the speed, from its lowest at rest to its highest at top speed', () => {
    expect(engineNote(0, 0, top, cfg).pitch).toBeCloseTo(cfg.engine.low, 9);
    expect(engineNote(top, 0, top, cfg).pitch).toBeCloseTo(cfg.engine.high, 9);
    let last = -Infinity;
    for (let speed = 0; speed <= top; speed += 2) {
      const { pitch } = engineNote(speed, 0, top, cfg);
      expect(pitch).toBeGreaterThan(last);
      last = pitch;
    }
  });

  it('is the same going backwards, and holds at its highest above top speed (a boost)', () => {
    expect(engineNote(-6, 0.5, top, cfg)).toEqual(engineNote(6, 0.5, top, cfg));
    expect(engineNote(top * 1.15, 0, top, cfg).pitch).toBeCloseTo(cfg.engine.high, 9);
  });

  it('revs a little with the throttle, even standing on the start line', () => {
    const idle = engineNote(0, 0, top, cfg);
    const revved = engineNote(0, 1, top, cfg);
    expect(revved.pitch).toBeGreaterThan(idle.pitch);
    expect(revved.pitch).toBeLessThan(cfg.engine.high);
    expect(revved.gain).toBeGreaterThan(idle.gain);
    expect(idle.gain).toBeGreaterThan(0);
  });

  it('plays its second tone at a fixed step above the first', () => {
    for (const speed of [0, 20, top]) {
      const note = engineNote(speed, 0.5, top, cfg);
      expect(note.second).toBeCloseTo(note.pitch * cfg.engine.second, 9);
    }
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

describe('onWoodenDeck: whether the car is on a wooden bridge', () => {
  const bridges = { spans: [{ startIndex: 100, sampleCount: 40 }, { startIndex: 990, sampleCount: 20 }], kinds: ['wood', 'concrete'] as const };
  const count = 1000;

  it('is when the car is over a wooden span with a wheel on the road', () => {
    expect(onWoodenDeck(120, bridges, count, DOWN)).toBe(true);
    expect(onWoodenDeck(139, bridges, count, DOWN)).toBe(true);
    expect(onWoodenDeck(140, bridges, count, DOWN)).toBe(false);
    expect(onWoodenDeck(99, bridges, count, DOWN)).toBe(false);
  });

  it('is not on a concrete span, even one that wraps past the start line', () => {
    expect(onWoodenDeck(995, bridges, count, DOWN)).toBe(false);
    expect(onWoodenDeck(5, { spans: bridges.spans, kinds: ['concrete', 'wood'] }, count, DOWN)).toBe(true);
  });

  it('is not when the car is in the air, or on the ground under the bridge', () => {
    expect(onWoodenDeck(120, bridges, count, UP)).toBe(false);
    expect(onWoodenDeck(120, bridges, count, [wheel(true, 'grass'), wheel(true, 'sand'), wheel(false), wheel(false)])).toBe(false);
  });
});

describe('soundTargets: what the page sets the sounds to each frame (M6.4b)', () => {
  const heard = hearCar(QUIET, car(10, 30, { drift: sliding(2), input: makeInput({ throttle: 1 }) }), true, setup).heard;

  it('passes on what is heard, at the configured volume', () => {
    const targets = soundTargets(heard, false, cfg);
    expect(targets.master).toBe(cfg.master);
    expect(targets.engine).toEqual(heard.engine);
    expect(targets.screech).toEqual(heard.screech);
    expect(targets.rumble).toEqual(heard.rumble);
  });

  it('silences the car when it is not heard (paused, on a menu, another camera), keeping the pitches where they were', () => {
    const targets = soundTargets(null, false, cfg);
    expect(targets.engine.gain).toBe(0);
    expect(targets.screech.gain).toBe(0);
    expect(targets.rumble.gain).toBe(0);
    expect(targets.master).toBe(cfg.master);
  });

  it('turns everything down to nothing when muted', () => {
    expect(soundTargets(heard, true, cfg).master).toBe(0);
    expect(soundTargets(heard, true, cfg).engine).toEqual(heard.engine);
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
  it('runs the engine and nothing else on a quiet drive', () => {
    const { heard } = hearCar(QUIET, car(10, 20), false, setup);
    expect(heard.engine).toEqual(engineNote(20, 0, top, cfg));
    expect(heard.screech.gain).toBe(0);
    expect(heard.rumble.gain).toBe(0);
    expect(heard.whoosh).toBe(0);
    expect(heard.thud).toBe(0);
  });

  it('reads the throttle from the driver s input', () => {
    const { heard } = hearCar(QUIET, car(10, 0, { input: makeInput({ throttle: 1 }) }), false, setup);
    expect(heard.engine).toEqual(engineNote(0, 1, top, cfg));
  });

  it('whooshes once when a boost starts, at its tier, and again when a new one starts while it runs', () => {
    let memory = hearCar(QUIET, car(1, 30), false, setup).memory;
    const started = hearCar(memory, car(2, 30, { drift: { ...STILL, boostTier: 2, boostLeft: 1 } }), false, setup);
    expect(started.heard.whoosh).toBe(2);
    const running = hearCar(started.memory, car(3, 31, { drift: { ...STILL, boostTier: 2, boostLeft: 1 - 1 / SPS } }), false, setup);
    expect(running.heard.whoosh).toBe(0);
    memory = running.memory;
    const again = hearCar(memory, car(4, 32, { drift: { ...STILL, boostTier: 3, boostLeft: 1.6 } }), false, setup);
    expect(again.heard.whoosh).toBe(3);
  });

  it('thuds on a new hit, as hard as the car was going, but not again while it scrapes along', () => {
    let memory = hearCar(QUIET, car(1, 25), false, setup).memory;
    const hit = hearCar(memory, car(2, 12, { touch: 'wall' }), false, setup);
    expect(hit.heard.thud).toBeGreaterThan(0);
    memory = hit.memory;
    for (let step = 3; step < 3 + cfg.thud.again * SPS - 1; step++) {
      const scrape = hearCar(memory, car(step, 12, { touch: 'wall' }), false, setup);
      expect(scrape.heard.thud).toBe(0);
      memory = scrape.memory;
    }
    const soft = hearCar(hearCar(QUIET, car(1, 8), false, setup).memory, car(2, 6, { touch: 'tree' }), false, setup);
    expect(soft.heard.thud).toBeGreaterThan(0);
    expect(soft.heard.thud).toBeLessThan(hit.heard.thud);
    const crawl = hearCar(hearCar(QUIET, car(1, cfg.thud.least - 0.5), false, setup).memory, car(2, 0, { touch: 'wall' }), false, setup);
    expect(crawl.heard.thud).toBe(0);
  });

  it('thuds again on a hit after the car has been clear of walls for long enough', () => {
    let memory = hearCar(QUIET, car(1, 25), false, setup).memory;
    memory = hearCar(memory, car(2, 12, { touch: 'wall' }), false, setup).memory;
    const later = 2 + cfg.thud.again * SPS;
    memory = hearCar(memory, car(later - 1, 25), false, setup).memory;
    expect(hearCar(memory, car(later, 20, { touch: 'rock' }), false, setup).heard.thud).toBeGreaterThan(0);
  });

  it('starts fresh when the simulation goes back in time: no whoosh or thud from what came before', () => {
    let memory = hearCar(QUIET, car(500, 30, { drift: { ...STILL, boostTier: 1, boostLeft: 0.2 } }), false, setup).memory;
    const back = hearCar(memory, car(0, 0, { touch: 'wall' }), false, setup);
    expect(back.heard.thud).toBe(0);
    memory = back.memory;
    expect(memory.step).toBe(0);
  });

  it('screeches in a slide and rumbles on a wooden deck', () => {
    const { heard } = hearCar(QUIET, car(10, 30, { drift: sliding(3) }), true, setup);
    expect(heard.screech).toEqual(screech(sliding(3), 30, DOWN, cfg));
    expect(heard.rumble.gain).toBeGreaterThan(0);
    // One knock per plank.
    expect(heard.rumble.rate).toBeCloseTo(30 / config.road.bridges.look.plank, 9);
  });

  it('rumbles louder the faster the car crosses, up to a limit', () => {
    const at = (speed: number): number => hearCar(QUIET, car(10, speed), true, setup).heard.rumble.gain;
    expect(at(5)).toBeLessThan(at(15));
    expect(at(cfg.rumble.full)).toBeCloseTo(cfg.rumble.gain, 9);
    expect(at(cfg.rumble.full * 2)).toBeCloseTo(cfg.rumble.gain, 9);
  });
});
