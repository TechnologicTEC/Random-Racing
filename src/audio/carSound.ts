import type { SoundConfig } from '../config';
import { GROUND_KINDS, noiseSamples, soundTargets, type GroundKind, type Heard, type SoundTargets } from './sound';

/**
 * The car's sound on the page (M6.4b), in Web Audio with nothing downloaded: the screech's and the ground's noise
 * playing on and set each frame, and a whoosh or a thud started when `hearCar` says so. No engine (M6.4c, Tane at
 * check-in 2). Browsers allow no sound before the first key or click, so nothing is built until `start`.
 */
export interface CarSound {
  /** Builds the sound and starts it. Call it on a key or a click (a browser allows no sound before); again, nothing. */
  start(): void;
  setMuted(muted: boolean): void;
  muted(): boolean;
  /** One frame: what is heard from the car, or null when it is not heard (paused, a menu, another camera). */
  play(heard: Heard | null): void;
  /** What the sound is set to now, for browser tests and the console. */
  status(): SoundStatus;
}

export interface SoundStatus {
  /** Whether `start` has built the sound. */
  started: boolean;
  /** The audio context's own state, or `none` before it is built. */
  context: AudioContextState | 'none';
  muted: boolean;
  /** Whether the car was heard in the last frame. */
  heard: boolean;
  /** What the sounds were last set to; null before the first frame after `start`. */
  targets: SoundTargets | null;
  /** How many whooshes and thuds have been started. */
  whooshes: number;
  thuds: number;
}

/** How quickly a sound eases to what it is set to, in seconds: quick enough to follow the car, slow enough not to click. */
const EASE = 0.03;
/** Seconds of noise in the looped buffer. */
const NOISE_SECONDS = 2;

/** One ground's sound: its gain, and for a knocked one the square wave that knocks it on and off. */
interface GroundVoice {
  level: GainNode;
  knock: OscillatorNode | null;
}

interface Graph {
  context: AudioContext;
  master: GainNode;
  screechFilter: BiquadFilterNode;
  screech: GainNode;
  ground: Record<GroundKind, GroundVoice>;
  noise: AudioBuffer;
}

/** The grounds knocked on and off (rock and snow in grains, a kerb by its stripes, a deck by its planks); grass and sand are steady. */
const KNOCKED: ReadonlySet<GroundKind> = new Set(['rock', 'snow', 'kerb', 'wood']);

export function createCarSound(cfg: SoundConfig, makeContext: () => AudioContext = () => new AudioContext()): CarSound {
  let graph: Graph | null = null;
  let muted = false;
  let heardLast = false;
  let targets: SoundTargets | null = null;
  let whooshes = 0;
  let thuds = 0;

  const build = (): Graph => {
    const context = makeContext();
    const at = (node: AudioNode, ...next: AudioNode[]): void => {
      let from = node;
      for (const to of next) {
        from.connect(to);
        from = to;
      }
    };
    const gain = (value: number): GainNode => {
      const node = context.createGain();
      node.gain.value = value;
      return node;
    };
    const filter = (type: BiquadFilterType, frequency: number, q = 1): BiquadFilterNode => {
      const node = context.createBiquadFilter();
      node.type = type;
      node.frequency.value = frequency;
      node.Q.value = q;
      return node;
    };
    const samples = noiseSamples(context.sampleRate * NOISE_SECONDS);
    const noise = context.createBuffer(1, samples.length, context.sampleRate);
    noise.copyToChannel(samples, 0);
    const loop = (): AudioBufferSourceNode => {
      const source = context.createBufferSource();
      source.buffer = noise;
      source.loop = true;
      return source;
    };

    const master = gain(muted ? 0 : cfg.master);
    master.connect(context.destination);

    // The screech: noise through a narrow band.
    const screech = gain(0);
    const screechFilter = filter('bandpass', cfg.screech.filter[0], 6);
    const screechNoise = loop();
    at(screechNoise, screechFilter, screech, master);
    const sources: AudioScheduledSourceNode[] = [screechNoise];

    // The ground (M6.4c): noise through each kind's own band; a knocked one is switched on and off by a square wave on
    // its gain (from 0 to 1, at the knocks a second the car's speed gives).
    const ground = {} as Record<GroundKind, GroundVoice>;
    for (const kind of GROUND_KINDS) {
      const tone = cfg.ground[kind];
      const level = gain(0);
      const source = loop();
      sources.push(source);
      if (!KNOCKED.has(kind)) {
        at(source, filter('bandpass', tone.filter, tone.q), level, master);
        ground[kind] = { level, knock: null };
        continue;
      }
      const knocked = gain(0.5);
      at(source, filter('bandpass', tone.filter, tone.q), level, knocked, master);
      const knock = context.createOscillator();
      knock.type = 'square';
      knock.frequency.value = 1;
      const depth = gain(0.5);
      knock.connect(depth);
      depth.connect(knocked.gain);
      sources.push(knock);
      ground[kind] = { level, knock };
    }

    for (const source of sources) source.start();
    return { context, master, screechFilter, screech, ground, noise };
  };

  /** A boost's whoosh: noise through a band rising from `from` to `to`, swelling in and fading out (`whooshAt`). */
  const whoosh = (g: Graph, tier: 1 | 2 | 3): void => {
    const { context } = g;
    const now = context.currentTime;
    const { length, from, to, attack, tiers } = cfg.boost;
    const source = context.createBufferSource();
    source.buffer = g.noise;
    const band = context.createBiquadFilter();
    band.type = 'bandpass';
    band.Q.value = 1.2;
    band.frequency.setValueAtTime(from, now);
    band.frequency.exponentialRampToValueAtTime(to, now + length);
    const level = context.createGain();
    level.gain.setValueAtTime(0, now);
    level.gain.linearRampToValueAtTime(tiers[tier - 1], now + attack);
    level.gain.linearRampToValueAtTime(0, now + length);
    source.connect(band);
    band.connect(level);
    level.connect(g.master);
    source.start(now);
    source.stop(now + length);
    whooshes++;
  };

  /** A hit's thud: a low tone falling and dying away. */
  const thud = (g: Graph, strength: number): void => {
    const { context } = g;
    const now = context.currentTime;
    const { pitch, drop, length } = cfg.thud;
    const tone = context.createOscillator();
    tone.type = 'sine';
    tone.frequency.setValueAtTime(pitch, now);
    tone.frequency.exponentialRampToValueAtTime(drop, now + length);
    const level = context.createGain();
    level.gain.setValueAtTime(strength, now);
    level.gain.exponentialRampToValueAtTime(0.001, now + length);
    tone.connect(level);
    level.connect(g.master);
    tone.start(now);
    tone.stop(now + length);
    thuds++;
  };

  const ease = (param: AudioParam, value: number, now: number): void => {
    param.setTargetAtTime(value, now, EASE);
  };

  return {
    start() {
      if (!graph) graph = build();
      if (graph.context.state === 'suspended') void graph.context.resume();
    },
    setMuted(next) {
      muted = next;
    },
    muted: () => muted,
    play(heard) {
      heardLast = heard !== null;
      if (!graph) return;
      const g = graph;
      targets = soundTargets(heard, muted, cfg, targets);
      const now = g.context.currentTime;
      ease(g.master.gain, targets.master, now);
      ease(g.screechFilter.frequency, targets.screech.filter, now);
      ease(g.screech.gain, targets.screech.gain, now);
      for (const kind of GROUND_KINDS) {
        const voice = g.ground[kind];
        const target = targets.ground[kind];
        ease(voice.level.gain, target.gain, now);
        if (voice.knock && target.rate > 0) ease(voice.knock.frequency, target.rate, now);
      }
      if (heard?.whoosh) whoosh(g, heard.whoosh);
      if (heard && heard.thud > 0) thud(g, heard.thud);
    },
    status: () => ({
      started: graph !== null,
      context: graph ? graph.context.state : 'none',
      muted,
      heard: heardLast,
      targets,
      whooshes,
      thuds,
    }),
  };
}
