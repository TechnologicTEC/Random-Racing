import type { SoundConfig } from '../config';
import { cueNotes, TONE_CUES, type CueName, type ToneCue } from './cues';
import { GROUND_KINDS, noiseSamples, soundTargets, type GroundKind, type Heard, type SoundTargets } from './sound';
import { ITEM_SOUNDS, SOUND_FILES, type ItemSoundFile, type ItemSoundName, type SoundFileName } from './soundFiles';

/**
 * The car's and the race's sound on the page (M6.4b), in Web Audio: the screech's and the snow's noise playing on and
 * set each frame, a whoosh or a thud started when `hearCar` says so, the lap's chime, and since M6.4g the recorded
 * sounds Tane picked (`soundFiles.ts`): the countdown, the gravel under the wheels on rock, and the finish; since M6.4h
 * the music, and since M9.8 the items' files. No engine (M6.4c, Tane at check-in 2). Browsers allow no sound before the
 * first key or click, so nothing is built, and no file fetched, until `start`.
 */
export interface CarSound {
  /** Builds the sound, fetches its files and starts it. Call it on a key or a click (a browser allows no sound before); again, nothing. */
  start(): void;
  setMuted(muted: boolean): void;
  muted(): boolean;
  /** The effects' and the music's volumes (M6.6b, the player's settings: `soundLevels`); `config.sound`'s until set. */
  setLevels(levels: SoundLevels): void;
  /** One frame: what is heard from the car, or null when it is not heard (paused, a menu, another camera). */
  play(heard: Heard | null): void;
  /** Plays a cue made in code now (M6.4e): nothing before `start`, nor for a cue with no tone (the countdown and the finish are files). */
  cue(name: CueName): void;
  /** Whether a sound file has been fetched and decoded. */
  ready(name: FilePlayed): boolean;
  /**
   * Plays a sound file once, from `from` seconds into it (M6.4g; an item's from past its silence unless said, M9.8), at
   * `gain` of its loudness, 0 to 1, to its end or for its `part` (M9.16); false, and nothing played, if it is not ready.
   */
  playFile(name: FilePlayed, from?: number, gain?: number): boolean;
  /**
   * The music for this frame (M6.4h): a file in `public/sounds/` to loop at `level` of the music's volume, or null for
   * none. A new track fades the old one out and the new one in (at once after silence, M6.4i); a new level eases in;
   * nothing before `start`.
   */
  setMusic(path: string | null, level: number): void;
  /** What the sound is set to now, for browser tests and the console. */
  status(): SoundStatus;
}

/** The race's sound files played once, as cues (the gravel loops under the wheels instead). */
type RaceFile = 'countdown' | 'finish';
/** Every sound file played once: the race's and the items' (M9.8). */
export type FilePlayed = RaceFile | ItemSoundName;

export type FileState = 'none' | 'loading' | 'ready' | 'failed';

/** The effects' and the music's volumes, as `config.sound.effects` and `music` are. */
export interface SoundLevels {
  effects: number;
  music: number;
}

export interface SoundStatus {
  /** Whether `start` has built the sound. */
  started: boolean;
  /** The audio context's own state, or `none` before it is built. */
  context: AudioContextState | 'none';
  muted: boolean;
  /** The effects' and the music's volumes set (M6.6b). */
  levels: SoundLevels;
  /** Whether the car was heard in the last frame. */
  heard: boolean;
  /** What the sounds were last set to; null before the first frame after `start`. */
  targets: SoundTargets | null;
  /** How many whooshes and thuds have been started. */
  whooshes: number;
  thuds: number;
  /** How many of each cue made in code have been played (M6.4e). */
  cues: Record<ToneCue, number>;
  /** Where each sound file is: not asked for before `start`, then loading, then ready or failed (M6.4g). */
  files: Record<SoundFileName, FileState>;
  /** How many times each file played as a cue has been played (M6.4g). */
  played: Record<RaceFile, number>;
  /** The items' sound files (M9.8): where each is, and how many times it has been played. */
  items: { files: Record<ItemSoundName, FileState>; played: Record<ItemSoundName, number> };
  /** The music (M6.4h): the track wanted (its path in `public/sounds/`), whether it is playing, and its gain (`music` times the level asked for). */
  music: { track: string | null; playing: boolean; level: number };
}

/** How quickly a sound eases to what it is set to, in seconds: quick enough to follow the car, slow enough not to click. */
const EASE = 0.03;
/** Seconds of noise in the looped buffer. */
const NOISE_SECONDS = 2;
/** Seconds the music takes to fade out from one track before the next (M6.4h). */
const MUSIC_FADE = 0.6;

/** One ground's sound: its gain; for snow the square wave that knocks it on and off; for rock the gravel recording, once loaded. */
interface GroundVoice {
  level: GainNode;
  knock: OscillatorNode | null;
  recording: AudioBufferSourceNode | null;
}

const isItem = (name: FilePlayed): name is ItemSoundName => name in ITEM_SOUNDS;

interface Graph {
  context: AudioContext;
  master: GainNode;
  /** Every effect goes through this, at `effects` (M6.4h). */
  effects: GainNode;
  /** The music: an audio element streaming the track, through its own gain (M6.4h). */
  music: { element: HTMLAudioElement; level: GainNode };
  screechFilter: BiquadFilterNode;
  screech: GainNode;
  ground: Record<GroundKind, GroundVoice>;
  noise: AudioBuffer;
  files: Partial<Record<SoundFileName | ItemSoundName, AudioBuffer>>;
}

export interface CarSoundOptions {
  /** Where the site is served from (`import.meta.env.BASE_URL`): the files are in `sounds/` under it. */
  base?: string;
  makeContext?: () => AudioContext;
  /** Fetches a file's bytes. */
  loadBytes?: (url: string) => Promise<ArrayBuffer>;
}

export function createCarSound(cfg: SoundConfig, options: CarSoundOptions = {}): CarSound {
  const base = options.base ?? '/';
  const makeContext = options.makeContext ?? (() => new AudioContext());
  const loadBytes =
    options.loadBytes ??
    (async (url: string) => {
      const response = await fetch(url);
      if (!response.ok) throw new Error(`${url}: ${response.status}`);
      return response.arrayBuffer();
    });
  let graph: Graph | null = null;
  let muted = false;
  let levels: SoundLevels = { effects: cfg.effects, music: cfg.music };
  /** The music's level asked for last (`setMusic`), before the music's volume. */
  let musicAsked = 0;
  let heardLast = false;
  let targets: SoundTargets | null = null;
  let whooshes = 0;
  let thuds = 0;
  const cues = Object.fromEntries(TONE_CUES.map((name) => [name, 0])) as Record<ToneCue, number>;
  const files = Object.fromEntries(Object.keys(SOUND_FILES).map((name) => [name, 'none'])) as Record<SoundFileName, FileState>;
  const played: Record<RaceFile, number> = { countdown: 0, finish: 0 };
  const itemNames = Object.keys(ITEM_SOUNDS) as ItemSoundName[];
  const itemFiles = Object.fromEntries(itemNames.map((name) => [name, 'none'])) as Record<ItemSoundName, FileState>;
  const itemsPlayed = Object.fromEntries(itemNames.map((name) => [name, 0])) as Record<ItemSoundName, number>;
  let musicTrack: string | null = null;
  let musicLevel = 0;
  /** A track change waiting for the old one to fade out. */
  let musicSwap: ReturnType<typeof setTimeout> | null = null;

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
    const effects = gain(levels.effects);
    effects.connect(master);
    // The music (M6.4h): streamed, so only the track wanted is fetched, looping.
    const element = new Audio();
    element.loop = true;
    const musicLevel = gain(0);
    context.createMediaElementSource(element).connect(musicLevel);
    musicLevel.connect(master);

    // The screech: noise through a narrow band.
    const screech = gain(0);
    const screechFilter = filter('bandpass', cfg.screech.filter[0], 6);
    const screechNoise = loop();
    at(screechNoise, screechFilter, screech, effects);
    const sources: AudioScheduledSourceNode[] = [screechNoise];

    // Snow (M6.4c): noise through its band, switched on and off by a square wave on its gain (from 0 to 1, at the knocks
    // a second the car's speed gives). Rock (M6.4g): the gravel recording, looped, once it has loaded.
    const snowTone = cfg.ground.snow;
    const snowLevel = gain(0);
    const snowNoise = loop();
    const knocked = gain(0.5);
    at(snowNoise, filter('bandpass', snowTone.filter, snowTone.q), snowLevel, knocked, effects);
    const knock = context.createOscillator();
    knock.type = 'square';
    knock.frequency.value = 1;
    const depth = gain(0.5);
    knock.connect(depth);
    depth.connect(knocked.gain);
    sources.push(snowNoise, knock);
    const rockLevel = gain(0);
    rockLevel.connect(effects);
    const ground: Record<GroundKind, GroundVoice> = {
      rock: { level: rockLevel, knock: null, recording: null },
      snow: { level: snowLevel, knock, recording: null },
    };

    for (const source of sources) source.start();
    return { context, master, effects, music: { element, level: musicLevel }, screechFilter, screech, ground, noise, files: {} };
  };

  /** Fetches and decodes every sound file (M6.4g; the items' too, M9.8); the gravel starts looping, silent, as soon as it is ready. */
  const load = (g: Graph): void => {
    const fetchInto = <Name extends SoundFileName | ItemSoundName>(name: Name, path: string, states: Record<Name, FileState>): void => {
      states[name] = 'loading';
      loadBytes(`${base}sounds/${path}`)
        .then((bytes) => g.context.decodeAudioData(bytes))
        .then((buffer) => {
          g.files[name] = buffer;
          states[name] = 'ready';
          if (name === 'gravel') {
            const recording = g.context.createBufferSource();
            recording.buffer = buffer;
            recording.loop = true;
            recording.connect(g.ground.rock.level);
            recording.start();
            g.ground.rock.recording = recording;
          }
        })
        .catch(() => {
          states[name] = 'failed';
        });
    };
    for (const name of Object.keys(SOUND_FILES) as SoundFileName[]) fetchInto(name, SOUND_FILES[name].path, files);
    for (const name of itemNames) fetchInto(name, ITEM_SOUNDS[name].path, itemFiles);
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
    level.connect(g.effects);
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
    level.connect(g.effects);
    tone.start(now);
    tone.stop(now + length);
    thuds++;
  };

  /** A cue made in code (M6.4e): each of its notes a tone on the cue's wave, starting quickly and dying away over its length. */
  const playCue = (g: Graph, name: ToneCue): void => {
    const { context } = g;
    const now = context.currentTime;
    for (const note of cueNotes(name, cfg)) {
      const start = now + note.at;
      const end = start + note.length;
      const tone = context.createOscillator();
      tone.type = cfg.cues[name].wave;
      tone.frequency.value = note.pitch;
      const level = context.createGain();
      level.gain.setValueAtTime(0, start);
      level.gain.linearRampToValueAtTime(note.gain, start + 0.005);
      level.gain.exponentialRampToValueAtTime(0.001, end);
      tone.connect(level);
      level.connect(g.effects);
      tone.start(start);
      tone.stop(end);
    }
    cues[name]++;
  };

  const ease = (param: AudioParam, value: number, now: number): void => {
    param.setTargetAtTime(value, now, EASE);
  };

  return {
    start() {
      if (!graph) {
        graph = build();
        load(graph);
      }
      // Caught (M6.9c): Firefox rejects a resume still pending when the page is left, "Navigated away from page".
      if (graph.context.state === 'suspended') void graph.context.resume().catch(() => undefined);
    },
    setMuted(next) {
      muted = next;
    },
    muted: () => muted,
    setLevels(next) {
      const before = levels;
      levels = { ...next };
      if (!graph) return;
      const now = graph.context.currentTime;
      if (before.effects !== levels.effects) ease(graph.effects.gain, levels.effects, now);
      if (before.music !== levels.music && musicTrack !== null) {
        musicLevel = levels.music * musicAsked;
        if (musicSwap === null) ease(graph.music.level.gain, musicLevel, now);
      }
    },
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
        if (voice.recording && target.rate > 0) ease(voice.recording.playbackRate, target.rate, now);
      }
      if (heard?.whoosh) whoosh(g, heard.whoosh);
      if (heard && heard.thud > 0) thud(g, heard.thud);
    },
    cue(name: CueName) {
      if (graph && (TONE_CUES as readonly string[]).includes(name)) playCue(graph, name as ToneCue);
    },
    ready: (name) => (isItem(name) ? itemFiles[name] : files[name]) === 'ready',
    playFile(name, from = isItem(name) ? ITEM_SOUNDS[name].from : 0, gain = 1) {
      const buffer = graph?.files[name];
      if (!graph || !buffer) return false;
      const { context } = graph;
      const source = context.createBufferSource();
      source.buffer = buffer;
      const level = context.createGain();
      level.gain.value = (isItem(name) ? 1 / ITEM_SOUNDS[name].peak : cfg.files[name]) * Math.max(0, Math.min(gain, 1));
      source.connect(level);
      level.connect(graph.effects);
      const now = context.currentTime;
      source.start(now, Math.max(0, Math.min(from, buffer.duration)));
      const { part }: Partial<ItemSoundFile> = isItem(name) ? ITEM_SOUNDS[name] : {};
      if (part) {
        level.gain.setValueAtTime(level.gain.value, now + part.length - part.fade);
        level.gain.linearRampToValueAtTime(0, now + part.length);
        source.stop(now + part.length);
      }
      if (isItem(name)) itemsPlayed[name]++;
      else played[name]++;
      return true;
    },
    setMusic(path, level) {
      if (!graph) return;
      const { context, music } = graph;
      const now = context.currentTime;
      musicAsked = level;
      const wanted = path === null ? 0 : levels.music * level;
      if (path === musicTrack) {
        // Lowered and raised over a moment, not at once (M6.4i: under the countdown).
        if (wanted !== musicLevel && musicSwap === null) music.level.gain.setTargetAtTime(wanted, now, MUSIC_FADE / 4);
        musicLevel = wanted;
        return;
      }
      // Only a track still heard (or fading out) is waited for; after silence the new one starts at once (M6.4i: the
      // results loop after the quiet from the finish line).
      const heard = musicTrack !== null || musicSwap !== null;
      musicTrack = path;
      musicLevel = wanted;
      if (musicSwap !== null) clearTimeout(musicSwap);
      // The old track fades out, then the new one starts and fades in.
      music.level.gain.setTargetAtTime(0, now, MUSIC_FADE / 4);
      musicSwap = setTimeout(() => {
        musicSwap = null;
        if (musicTrack === null) {
          music.element.pause();
          return;
        }
        music.element.src = `${base}sounds/${musicTrack}`;
        void music.element.play().catch(() => undefined);
        music.level.gain.setTargetAtTime(musicLevel, context.currentTime, MUSIC_FADE / 4);
      }, heard && music.element.src ? MUSIC_FADE * 1000 : 0);
    },
    status: () => ({
      started: graph !== null,
      context: graph ? graph.context.state : 'none',
      muted,
      levels: { ...levels },
      heard: heardLast,
      targets,
      whooshes,
      thuds,
      cues: { ...cues },
      files: { ...files },
      played: { ...played },
      items: { files: { ...itemFiles }, played: { ...itemsPlayed } },
      music: { track: musicTrack, playing: graph !== null && !graph.music.element.paused, level: musicTrack === null ? 0 : musicLevel },
    }),
  };
}
