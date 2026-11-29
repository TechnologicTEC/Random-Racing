import type { GameConfig, SoundConfig } from '../config';
import type { BridgeKind, BridgeSpan } from '../gen/types';
import type { CarState } from '../sim/sim';
import type { DriftView, WheelState } from '../sim/car/car';
import { inputFractions } from '../sim/input';

/**
 * What the car sounds like, worked out from the simulation's state (M6.4a). Pure: no Web Audio here, and nothing here
 * feeds back into the simulation, so sound can never change a race, a ghost or a fingerprint. The page (M6.4b) turns
 * what `hearCar` gives each frame into oscillators, filtered noise and gains.
 */

/** The parts of the car's state the sounds are worked out from. */
export type SoundCar = Pick<CarState, 'step' | 'speed' | 'input' | 'drift' | 'wheels' | 'touch'>;

/** What the sounds need besides their own settings. */
export interface SoundSetup {
  sound: SoundConfig;
  /** The car's top speed on the road, in m/s: the engine's highest note. */
  topSpeed: number;
  stepsPerSecond: number;
  /** A plank's width along a wooden deck, in metres: one knock of the rumble each. */
  plank: number;
}

export function soundSetup(cfg: Pick<GameConfig, 'sound' | 'car' | 'sim' | 'road'>): SoundSetup {
  return { sound: cfg.sound, topSpeed: cfg.car.engine.topSpeed, stepsPerSecond: cfg.sim.stepsPerSecond, plank: cfg.road.bridges.look.plank };
}

const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));

/** The engine's two tones and their loudness at a speed (either way) and a throttle (0 to 1). */
export function engineNote(speed: number, throttle: number, topSpeed: number, cfg: SoundConfig): { pitch: number; second: number; gain: number } {
  const { low, high, second, rev, idle, throttle: byThrottle, speed: bySpeed } = cfg.engine;
  const share = clamp01(Math.abs(speed) / topSpeed);
  const pitch = low + (high - low) * (share + rev * throttle * (1 - share));
  return { pitch, second: pitch * second, gain: idle + byThrottle * throttle + bySpeed * share };
}

/** The tyres' screech: silent unless the car slides with a wheel down, fast enough; louder and brighter by tier. */
export function screech(drift: DriftView, speed: number, wheels: readonly WheelState[], cfg: SoundConfig): { gain: number; filter: number } {
  const { least, full, tiers, filter } = cfg.screech;
  const fast = Math.abs(speed);
  const filterHz = filter[drift.tier];
  if (drift.phase !== 'slide' || fast < least || !wheels.some((wheel) => wheel.touching)) return { gain: 0, filter: filterHz };
  return { gain: tiers[drift.tier] * clamp01(fast / full), filter: filterHz };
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
  engine: { pitch: number; second: number; gain: number };
  screech: { gain: number; filter: number };
  /** The wooden deck's rumble: its gain, and its knocks a second. */
  rumble: { gain: number; rate: number };
  /** The tier of a boost that started since the last frame, 0 with none: its whoosh starts now. */
  whoosh: 0 | 1 | 2 | 3;
  /** The gain of a thud to play now, 0 with none. */
  thud: number;
}

/** What the page sets its sounds to in a frame (M6.4b): the volume of everything, and what plays on. */
export interface SoundTargets {
  master: number;
  engine: Heard['engine'];
  screech: Heard['screech'];
  rumble: Heard['rumble'];
}

const SILENT_ENGINE = { pitch: 0, second: 0, gain: 0 };

/**
 * What to set the sounds to: what is heard, at the configured volume, or the car silenced when it is not heard
 * (`null`: paused, a menu, another camera), and everything at nothing when muted. A silenced sound keeps its pitch
 * (`was`, the last targets), so it fades out on the note it had rather than sliding to another.
 */
export function soundTargets(heard: Heard | null, muted: boolean, cfg: SoundConfig, was: SoundTargets | null = null): SoundTargets {
  const master = muted ? 0 : cfg.master;
  if (heard) return { master, engine: heard.engine, screech: heard.screech, rumble: heard.rumble };
  const engine = was?.engine ?? SILENT_ENGINE;
  return {
    master,
    engine: { ...engine, gain: 0 },
    screech: { filter: was?.screech.filter ?? cfg.screech.filter[0], gain: 0 },
    rumble: { rate: was?.rumble.rate ?? 0, gain: 0 },
  };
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
  const { sound, topSpeed, stepsPerSecond, plank } = setup;
  // A simulation that went back (a reset, a restore) starts afresh: nothing before it starts a sound now.
  const was = car.step < memory.step ? { ...QUIET, step: car.step, speed: Math.abs(car.speed) } : memory;
  const fast = Math.abs(car.speed);
  const { drift } = car;

  const whoosh = drift.boostTier > 0 && (was.boostTier === 0 || drift.boostLeft > was.boostLeft) && car.step !== was.step ? drift.boostTier : 0;
  const newHit = car.touch !== null && car.step - was.touched >= sound.thud.again * stepsPerSecond;
  const thud = newHit && was.speed >= sound.thud.least ? sound.thud.gain * clamp01(was.speed / sound.thud.full) : 0;

  const heard: Heard = {
    engine: engineNote(car.speed, inputFractions(car.input).throttle, topSpeed, sound),
    screech: screech(drift, car.speed, car.wheels, sound),
    rumble: { gain: wood ? sound.rumble.gain * clamp01(fast / sound.rumble.full) : 0, rate: fast / plank },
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
