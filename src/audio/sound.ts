import type { GameConfig, SoundConfig } from '../config';
import type { BridgeKind, BridgeSpan } from '../gen/types';
import type { CarState } from '../sim/sim';
import type { DriftView, WheelState } from '../sim/car/car';

/**
 * What the car sounds like, worked out from the simulation's state (M6.4a). Pure: no Web Audio here, and nothing here
 * feeds back into the simulation, so sound can never change a race, a ghost or a fingerprint. The page (M6.4b) turns
 * what `hearCar` gives each frame into filtered noise and gains. No engine (Tane at check-in 2, 2026-11-30: "it sounds
 * like a hum"): what is heard is what happens, the slide, the boost, a hit and the ground under the wheels (M6.4c).
 */

/** The parts of the car's state the sounds are worked out from. */
export type SoundCar = Pick<CarState, 'step' | 'speed' | 'input' | 'drift' | 'wheels' | 'touch'>;

/** What the sounds need besides their own settings. */
export interface SoundSetup {
  sound: SoundConfig;
  stepsPerSecond: number;
  /** A plank's width along a wooden deck, in metres: one knock of the rumble each. */
  plank: number;
  /** A kerb's red or white block, in metres: one knock of its rattle each. */
  stripe: number;
}

export function soundSetup(cfg: Pick<GameConfig, 'sound' | 'sim' | 'road'>): SoundSetup {
  return { sound: cfg.sound, stepsPerSecond: cfg.sim.stepsPerSecond, plank: cfg.road.bridges.look.plank, stripe: cfg.road.kerbStripe };
}

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/** The tyres' screech: silent unless the car slides with a wheel on the road or a kerb, fast enough; louder and brighter by tier. */
export function screech(drift: DriftView, speed: number, wheels: readonly WheelState[], cfg: SoundConfig): { gain: number; filter: number } {
  const { least, full, tiers, filter } = cfg.screech;
  const fast = Math.abs(speed);
  const filterHz = filter[drift.tier];
  const onRoad = wheels.some((wheel) => wheel.touching && (wheel.surface === 'road' || wheel.surface === 'kerb'));
  if (drift.phase !== 'slide' || fast < least || !onRoad) return { gain: 0, filter: filterHz };
  return { gain: tiers[drift.tier] * clamp01(fast / full), filter: filterHz };
}

/** The grounds with a sound of their own (M6.4c): off the road, a kerb and a wooden deck. The road itself is silent. */
export const GROUND_KINDS = ['grass', 'sand', 'rock', 'snow', 'kerb', 'wood'] as const;
export type GroundKind = (typeof GROUND_KINDS)[number];

/** Each ground's sound: its gain, and its knocks a second (0 for a steady sound). */
export type Ground = Record<GroundKind, { gain: number; rate: number }>;

/**
 * The ground under the wheels (M6.4c, Tane at check-in 2): each kind at its own loudness by the share of the wheels
 * touching it, from nothing at `ground.least` m/s to full at `ground.full`. Grass and sand are steady; rock and snow
 * crunch, a knock every `every` metres; a kerb rattles a knock a stripe; a wooden deck (`wood`, from `onWoodenDeck`)
 * rumbles a knock a plank, in place of the road under it. The road is silent, and so is the air.
 */
export function groundSound(wheels: readonly WheelState[], speed: number, wood: boolean, setup: SoundSetup): Ground {
  const g = setup.sound.ground;
  const fast = Math.abs(speed);
  const pace = clamp01((fast - g.least) / (g.full - g.least));
  const share = (surface: WheelState['surface']): number =>
    wheels.length === 0 ? 0 : wheels.filter((wheel) => wheel.touching && wheel.surface === surface).length / wheels.length;
  const at = (kind: GroundKind, on: number, every: number) => ({ gain: g[kind].gain * on * pace, rate: every > 0 ? fast / every : 0 });
  return {
    grass: at('grass', share('grass'), 0),
    sand: at('sand', share('sand'), 0),
    rock: at('rock', share('rock'), g.rock.every),
    snow: at('snow', share('snow'), g.snow.every),
    kerb: at('kerb', share('kerb'), setup.stripe),
    wood: at('wood', wood ? share('road') : 0, setup.plank),
  };
}

/** A boost's whoosh `t` seconds after it started: rising in pitch, swelling in, fading out by its end. */
export function whooshAt(t: number, tier: 1 | 2 | 3, cfg: SoundConfig): { gain: number; filter: number } {
  const { length, from, to, attack, tiers } = cfg.boost;
  const at = Math.min(Math.max(t, 0), length);
  const filter = from * Math.pow(to / from, at / length);
  if (t >= length) return { gain: 0, filter };
  const swell = at < attack ? at / attack : 1 - (at - attack) / (length - attack);
  return { gain: tiers[tier - 1] * swell, filter };
}

/**
 * Whether the car is on a wooden bridge: over one of the lap's wooden spans (they may wrap past the start line) with a
 * wheel on the road, so not in the air and not on the ground under the bridge.
 *
 * @param near the lap's sample nearest the car (`progress.near`)
 * @param count how many samples the lap has
 */
export function onWoodenDeck(
  near: number,
  bridges: { spans: readonly BridgeSpan[]; kinds: readonly BridgeKind[] },
  count: number,
  wheels: readonly WheelState[],
): boolean {
  if (!wheels.some((wheel) => wheel.touching && wheel.surface === 'road')) return false;
  return bridges.spans.some((span, s) => bridges.kinds[s] === 'wood' && (near - span.startIndex + count) % count < span.sampleCount);
}

/** What the sounds remember from one frame to the next. */
export interface SoundMemory {
  /** The simulation's step last heard; -1 before any. */
  step: number;
  /** The car's speed then, in m/s: a hit is as hard as the car was going before it. */
  speed: number;
  /** The step of the last touch of a wall, the gate, a tree or a rock. */
  touched: number;
  boostTier: 0 | 1 | 2 | 3;
  boostLeft: number;
}

export const QUIET: SoundMemory = Object.freeze({ step: -1, speed: 0, touched: -Infinity, boostTier: 0, boostLeft: 0 });

/** Everything heard from the car in one frame: what plays on, and what starts now. */
export interface Heard {
  screech: { gain: number; filter: number };
  /** The ground under the wheels (`groundSound`). */
  ground: Ground;
  /** The tier of a boost that started since the last frame, 0 with none: its whoosh starts now. */
  whoosh: 0 | 1 | 2 | 3;
  /** The gain of a thud to play now, 0 with none. */
  thud: number;
}

/** What the page sets its sounds to in a frame (M6.4b): the volume of everything, and what plays on. */
export interface SoundTargets {
  master: number;
  screech: Heard['screech'];
  ground: Ground;
}

/**
 * What to set the sounds to: what is heard, at the configured volume, or the car silenced when it is not heard
 * (`null`: paused, a menu, another camera), and everything at nothing when muted. A silenced sound keeps its filter and
 * its knocks (`was`, the last targets), so it fades out as it was rather than sliding to another.
 */
export function soundTargets(heard: Heard | null, muted: boolean, cfg: SoundConfig, was: SoundTargets | null = null): SoundTargets {
  const master = muted ? 0 : cfg.master;
  if (heard) return { master, screech: heard.screech, ground: heard.ground };
  const ground = {} as Ground;
  for (const kind of GROUND_KINDS) ground[kind] = { gain: 0, rate: was?.ground[kind].rate ?? 0 };
  return { master, screech: { filter: was?.screech.filter ?? cfg.screech.filter[0], gain: 0 }, ground };
}

/**
 * White noise for the screech, the rumble and the whoosh, made in code (no sound files: the brief's pillar 4), the same
 * every time: a small generator of its own, not `Math.random`.
 */
export function noiseSamples(count: number): Float32Array<ArrayBuffer> {
  const out = new Float32Array(count);
  let state = 0x2545f491;
  for (let i = 0; i < count; i++) {
    // xorshift32
    state ^= state << 13;
    state ^= state >>> 17;
    state ^= state << 5;
    out[i] = (state >>> 0) / 2147483647.5 - 1;
  }
  return out;
}

/**
 * Everything heard from the car as it is now, and what to remember for the next frame.
 *
 * @param wood whether the car is on a wooden deck (`onWoodenDeck`)
 */
export function hearCar(memory: SoundMemory, car: SoundCar, wood: boolean, setup: SoundSetup): { heard: Heard; memory: SoundMemory } {
  const { sound, stepsPerSecond } = setup;
  // A simulation that went back (a reset, a restore) starts afresh: nothing before it starts a sound now.
  const was = car.step < memory.step ? { ...QUIET, step: car.step, speed: Math.abs(car.speed) } : memory;
  const fast = Math.abs(car.speed);
  const { drift } = car;

  const whoosh = drift.boostTier > 0 && (was.boostTier === 0 || drift.boostLeft > was.boostLeft) && car.step !== was.step ? drift.boostTier : 0;
  const newHit = car.touch !== null && car.step - was.touched >= sound.thud.again * stepsPerSecond;
  const thud = newHit && was.speed >= sound.thud.least ? sound.thud.gain * clamp01(was.speed / sound.thud.full) : 0;

  const heard: Heard = {
    screech: screech(drift, car.speed, car.wheels, sound),
    ground: groundSound(car.wheels, car.speed, wood, setup),
    whoosh,
    thud,
  };
  return {
    heard,
    memory: {
      step: car.step,
      speed: fast,
      touched: car.touch !== null ? car.step : was.touched,
      boostTier: drift.boostTier,
      boostLeft: drift.boostLeft,
    },
  };
}
