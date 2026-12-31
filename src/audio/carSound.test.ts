import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../config';
import { createCarSound, type CarSound } from './carSound';
import { ITEM_SOUNDS, SOUND_FILES, type ItemSoundFile, type ItemSoundName } from './soundFiles';

/**
 * The recorded files as the page plays them (M9.8), on a made-up Web Audio that only writes down what was started: which
 * file, from where in it, at what gain, and when it is stopped if it is not left to its end. What is heard is for the browser and the ear.
 */
interface Started {
  file: string;
  from: number;
  gain: number;
  /** When it stops, and the loudness it is taken to on the way, each with its time. */
  until?: number;
  fade?: [number, number][];
}

const ITEMS = Object.keys(ITEM_SOUNDS) as ItemSoundName[];

/** A made-up audio context: every node connects to the next, and a file played once is written down with its gain. */
function fakeContext(started: Started[]): AudioContext {
  const param = () => {
    const moves: [number, number][] = [];
    const note = (value: number, at: number): void => void moves.push([value, at]);
    return { value: 0, moves, setTargetAtTime() {}, setValueAtTime: note, linearRampToValueAtTime: note, exponentialRampToValueAtTime() {} };
  };
  const node = () => {
    const made = {
      gain: param(),
      frequency: param(),
      Q: param(),
      playbackRate: param(),
      buffer: null as { file?: string } | null,
      loop: false,
      next: null as { gain: ReturnType<typeof param> } | null,
      written: null as Started | null,
      connect(to: { gain: ReturnType<typeof param> }) {
        made.next = to;
      },
      start(_when = 0, from = 0) {
        if (made.buffer?.file === undefined || made.loop) return;
        made.written = { file: made.buffer.file, from, gain: made.next!.gain.value };
        started.push(made.written);
      },
      stop(at = 0) {
        if (made.written) Object.assign(made.written, { until: at, fade: made.next!.gain.moves });
      },
    };
    return made;
  };
  return {
    state: 'running',
    currentTime: 0,
    sampleRate: 100,
    destination: node(),
    createGain: node,
    createBiquadFilter: node,
    createBufferSource: node,
    createOscillator: node,
    createMediaElementSource: node,
    createBuffer: () => ({ copyToChannel() {} }),
    decodeAudioData: async (bytes: ArrayBuffer) => ({ duration: 2, file: new TextDecoder().decode(bytes) }),
  } as unknown as AudioContext;
}

describe('the items sound files on the page (M9.8)', () => {
  let started: Started[];
  let asked: string[];
  beforeEach(() => {
    started = [];
    asked = [];
    vi.stubGlobal('Audio', class {});
  });
  afterEach(() => vi.unstubAllGlobals());

  /** The page's sound, each file's bytes its own address; `load` may refuse one, or never answer. */
  const make = (load: (url: string) => Promise<void> = async () => undefined): CarSound =>
    createCarSound(config.sound, {
      base: '/there/',
      makeContext: () => fakeContext(started),
      loadBytes: async (url) => {
        asked.push(url);
        await load(url);
        return new TextEncoder().encode(url).buffer as ArrayBuffer;
      },
    });
  const loaded = async (sound: CarSound): Promise<void> => {
    sound.start();
    await vi.waitFor(() => expect([...Object.values(sound.status().files), ...Object.values(sound.status().items.files)]).not.toContain('loading'));
  };

  it('are asked for only after the first key or click, with the others', async () => {
    const sound = make();
    expect(asked).toEqual([]);
    expect(Object.values(sound.status().items.files)).toEqual(ITEMS.map(() => 'none'));
    await loaded(sound);
    expect([...asked].sort()).toEqual([...Object.values(SOUND_FILES), ...Object.values(ITEM_SOUNDS)].map((file) => `/there/sounds/${file.path}`).sort());
    for (const name of ITEMS) expect(sound.ready(name), name).toBe(true);
  });

  it('are counted apart, so what is said of the others stays as it was', async () => {
    const sound = make();
    await loaded(sound);
    expect(sound.status().files).toEqual({ countdown: 'ready', gravel: 'ready', finish: 'ready' });
    sound.playFile('gull');
    expect(sound.status().played).toEqual({ countdown: 0, finish: 0 });
    expect(sound.status().items.played).toEqual({ box: 0, gust: 0, seaweed: 0, coconut: 0, gull: 1, bubble: 0, crab: 0, conch: 0, parrot: 0, wave: 0, tick: 0, land: 0 });
  });

  it('play past the silence they begin with, brought to one loudness, times the gain asked for', async () => {
    const sound = make();
    await loaded(sound);
    for (const name of ITEMS) {
      const { path, from, peak, part }: ItemSoundFile = ITEM_SOUNDS[name];
      started.length = 0;
      expect(sound.playFile(name, undefined, 0.25), name).toBe(true);
      const ends = part && { until: part.length, fade: [[0.25 / peak, part.length - part.fade], [0, part.length]] };
      expect(started, name).toEqual([{ file: `/there/sounds/${path}`, from, gain: 0.25 / peak, ...ends }]);
    }
    expect(ITEM_SOUNDS.bubble.from).toBeGreaterThan(0.13);
  });

  it('stop part way, faded out, where a recording runs on past the sound wanted: the horn and the parakeet (M9.16)', () => {
    const parts = ITEMS.filter((name) => (ITEM_SOUNDS[name] as ItemSoundFile).part);
    expect(parts).toEqual(['conch', 'parrot']);
    for (const name of parts) {
      const { part }: ItemSoundFile = ITEM_SOUNDS[name];
      expect(part!.length, name).toBeLessThanOrEqual(1.2);
      expect(part!.fade, name).toBeLessThan(part!.length);
    }
  });

  it('take a gain from 0 to 1 only', async () => {
    const sound = make();
    await loaded(sound);
    sound.playFile('box', undefined, 7);
    sound.playFile('box', undefined, -1);
    expect(started.map((one) => one.gain)).toEqual([1 / ITEM_SOUNDS.box.peak, 0]);
  });

  it('leave the countdown and the finish as they were, at their own gain from where they are asked for', async () => {
    const sound = make();
    await loaded(sound);
    sound.playFile('countdown', 1.5);
    sound.playFile('finish');
    sound.playFile('finish', 0, 0.5);
    const { countdown, finish } = config.sound.files;
    expect(started.map(({ from, gain }) => [from, gain])).toEqual([[1.5, countdown], [0, finish], [0, finish * 0.5]]);
  });

  it('play nothing, and break nothing, before the sound starts, while they load and when they fail', async () => {
    const early = make();
    expect(early.playFile('gull')).toBe(false);
    const waiting = make(() => new Promise(() => undefined));
    waiting.start();
    expect(waiting.playFile('gull', undefined, 1)).toBe(false);
    expect(waiting.status().items.files.gull).toBe('loading');
    const failing = make(async (url) => {
      if (url.includes('/items/gull')) throw new Error('404');
    });
    await loaded(failing);
    expect(failing.playFile('gull', undefined, 1)).toBe(false);
    expect(failing.status().items.files).toMatchObject({ gull: 'failed', box: 'ready' });
    expect(failing.playFile('box')).toBe(true);
    expect(started).toHaveLength(1);
  });
});

describe('config.sound.items: on the restrained side (M9.8)', () => {
  const { gains, others, full, none, late, most } = config.sound.items;

  it('keeps every gain audible, and none above the countdown', () => {
    for (const [name, gain] of Object.entries(gains)) {
      expect(gain, name).toBeGreaterThan(0);
      expect(gain, name).toBeLessThanOrEqual(config.sound.files.countdown);
    }
  });

  it('is louder for a Gale than a Gust, for being hit than for hitting out, and for you than the others', () => {
    expect(gains.gale).toBeGreaterThan(gains.gust);
    expect(gains.squelch).toBeGreaterThan(gains.seaweed);
    expect(gains.knock).toBeGreaterThan(gains.coconut);
    expect(gains.cry).toBeGreaterThan(gains.gull);
    // The four of M9.16: losing an item is louder than gaining one.
    expect(gains.nip).toBeGreaterThan(gains.crab);
    expect(gains.blast).toBeGreaterThan(gains.conch);
    expect(gains.crash).toBeGreaterThan(gains.wave);
    expect(gains.robbed).toBeGreaterThan(gains.brought);
    expect(others).toBeLessThan(1);
  });

  it('fades over a distance, hears a frame at its longest, and starts a few sounds at once at most', () => {
    expect(none).toBeGreaterThan(full);
    expect(late * config.sim.stepsPerSecond).toBeGreaterThan(config.sim.maxStepsPerFrame);
    expect(most).toBeGreaterThanOrEqual(2);
    expect(most).toBeLessThanOrEqual(4);
  });
});
