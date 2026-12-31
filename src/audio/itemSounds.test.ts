import { describe, expect, it } from 'vitest';
import { rollPicture } from '../app/itemCard';
import { config } from '../config';
import type { RoadWorld } from '../sim/items/road';
import type { RowsWorld } from '../sim/items/rows';
import { createItemRules, gullArrives, startItems, stepItems } from '../sim/items/rules';
import { ITEM_KINDS, type ItemKart, type ItemKind, type ItemsState, type KartItems, type Thing, type ThingKind } from '../sim/items/types';
import { hearItems, itemCues, itemSoundSetup, type ItemCue, type ItemsHeard, type ItemsNow } from './itemSounds';

const SPS = config.sim.stepsPerSecond;
const cfg = config.sound.items;
const { gains } = cfg;
const setup = itemSoundSetup(config);
const WARN = config.items.gull.warn;

const EMPTY: KartItems = { held: null, tookAt: -1, readyAt: -1, robbedAt: -1, usedAt: -1, used: null, gustUntil: -1, galeUntil: -1, bubbleUntil: -1, hitAt: -1, poppedAt: -1, safeUntil: -1, pressed: false };
const thing = (kind: ThingKind, over: Partial<Thing> = {}): Thing => ({ id: 1, kind, owner: 1, bornAt: 90, along: 0, off: 0, target: -1, ...over });

interface Seen {
  clock?: number;
  /** What each kart has besides nothing: yours first, then the others. */
  karts?: Partial<KartItems>[];
  things?: Thing[];
  you?: number | null;
  /** Metres from the camera; every other kart is out of hearing unless given. */
  away?: number[];
  gullIn?: number | null;
  waveIn?: number | null;
}

/** What the page has in a frame: three karts, yours the first, at step 100 unless given. */
function seen({ clock = 100, karts = [], things = [], you = 0, away = [7, 500, 500], gullIn = null, waveIn = null }: Seen = {}): ItemsNow {
  const state: ItemsState = { clock, boxes: [], karts: [0, 1, 2].map((k) => ({ ...EMPTY, ...karts[k] })), things };
  return { state, you, away, gullIn, waveIn };
}

/** The cues of each frame, one after another, from no race before. */
function heardOver(frames: readonly (ItemsNow | null)[]): ItemCue[][] {
  let before: ItemsHeard | null = null;
  return frames.map((frame) => {
    const now: ItemsHeard | null = frame && hearItems(before, frame, setup);
    const cues = now ? itemCues(before, now, setup) : [];
    before = now;
    return cues;
  });
}

/** The cues of the second of two frames; then of the same again, which must be none. */
function change(from: Seen, to: Seen): ItemCue[] {
  const [first, second, again] = heardOver([seen(from), seen({ clock: 101, ...to }), seen({ clock: 101, ...to })]);
  expect(first).toEqual([]);
  expect(again, 'the same state again').toEqual([]);
  return second!;
}

describe('itemCues: your own kart (M9.8)', () => {
  it('plays a box taken once', () => {
    expect(change({}, { karts: [{ held: 'gust', tookAt: 101 }] })).toEqual([{ sound: 'box', gain: gains.box }]);
  });

  it.each<[ItemKind, ItemCue[]]>([
    ['gust', [{ sound: 'gust', gain: gains.gust }]],
    ['gale', [{ sound: 'gust', gain: gains.gale }]],
    ['seaweed', [{ sound: 'seaweed', gain: gains.seaweed }]],
    ['coconut', [{ sound: 'coconut', gain: gains.coconut }]],
    ['gull', [{ sound: 'gull', gain: gains.gull }]],
    ['bubble', []],
    ['crab', [{ sound: 'crab', gain: gains.crab }]],
    ['conch', [{ sound: 'conch', gain: gains.conch }]],
    ['parrot', [{ sound: 'parrot', gain: gains.parrot }]],
    ['wave', [{ sound: 'wave', gain: gains.wave }]],
  ])('plays a %s used once', (used, cues) => {
    expect(change({ karts: [{ held: used, tookAt: 50 }] }, { karts: [{ tookAt: 50, used, usedAt: 101 }] })).toEqual(cues);
  });

  it('plays the same item used again', () => {
    const used = (usedAt: number): Partial<KartItems>[] => [{ used: 'gust', usedAt }];
    expect(change({ karts: used(80) }, { karts: used(101) })).toHaveLength(1);
  });

  it('plays a bubble popped by a hit, and nothing for one whose time ran out', () => {
    expect(change({ karts: [{ bubbleUntil: 300 }] }, { karts: [{ poppedAt: 101 }] })).toEqual([{ sound: 'bubble', gain: gains.pop }]);
    expect(change({ karts: [{ bubbleUntil: 101 }] }, { karts: [{ bubbleUntil: 101 }] })).toEqual([]);
  });

  it('plays a hit by what hit it: the squelch, the knock, or the cry and the knock', () => {
    const hit = [{ hitAt: 101 }];
    expect(change({ things: [thing('seaweed')] }, { karts: hit })).toEqual([{ sound: 'seaweed', gain: gains.squelch }]);
    expect(change({ things: [thing('coconut')] }, { karts: hit })).toEqual([{ sound: 'coconut', gain: gains.knock }]);
    expect(change({ things: [thing('gull', { target: 0 })] }, { karts: hit })).toEqual([
      { sound: 'coconut', gain: gains.knock },
      { sound: 'gull', gain: gains.cry },
    ]);
  });

  it('plays the knock for a hit by something never seen', () => {
    expect(change({ things: [] }, { karts: [{ hitAt: 101 }] })).toEqual([{ sound: 'coconut', gain: gains.knock }]);
  });

  it('is as loud wherever the camera is', () => {
    expect(change({}, { karts: [{ poppedAt: 101 }], away: [1000, 500, 500] })).toEqual([{ sound: 'bubble', gain: gains.pop }]);
  });
});

describe('itemCues: what hit a kart, from what has gone from the road (M9.8)', () => {
  const hit = [{ hitAt: 101 }];
  const near = [7, 5, 500];

  it('is not what still lies there', () => {
    const lying = thing('seaweed', { id: 2 });
    expect(change({ things: [lying, thing('coconut')] }, { karts: hit, things: [lying] })).toEqual([{ sound: 'coconut', gain: gains.knock }]);
  });

  it('is not a gull after another kart, nor its own coconut', () => {
    expect(change({ things: [thing('gull', { target: 2 }), thing('seaweed', { id: 2 })] }, { karts: hit })).toEqual([{ sound: 'seaweed', gain: gains.squelch }]);
    expect(change({ things: [thing('coconut', { owner: 0 }), thing('seaweed', { id: 2 })] }, { karts: hit })).toEqual([{ sound: 'seaweed', gain: gains.squelch }]);
  });

  it('is one thing a kart, when two are hit in one frame', () => {
    const cues = change({ things: [thing('gull', { owner: 2, target: 1 }), thing('seaweed', { id: 2 })], away: near }, { karts: [{ hitAt: 101 }, { hitAt: 101 }], away: near });
    expect(cues).toContainEqual({ sound: 'seaweed', gain: gains.squelch });
    expect(cues).toContainEqual({ sound: 'gull', gain: gains.cry * cfg.others });
  });

  it('may be a thing let go and spent within one frame', () => {
    const cues = change({ things: [thing('seaweed', { id: 9, bornAt: 1 })] }, { clock: 104, karts: [{ hitAt: 104 }, { used: 'gull', usedAt: 102 }], things: [thing('seaweed', { id: 9, bornAt: 1 })] });
    expect(cues.map((cue) => cue.sound).sort()).toEqual(['coconut', 'gull']);
  });
});

describe('itemCues: the other karts (M9.8)', () => {
  const popped = (metres: number, you: number | null = 0): ItemCue[] => change({ you }, { you, karts: [{}, { poppedAt: 101 }], away: [7, metres, 500] });

  it('plays their hits and pops near you, quieter with distance, silent past the range', () => {
    expect(popped(0)).toEqual([{ sound: 'bubble', gain: gains.pop * cfg.others }]);
    expect(popped(cfg.full)).toEqual([{ sound: 'bubble', gain: gains.pop * cfg.others }]);
    const half = popped((cfg.full + cfg.none) / 2);
    expect(half[0]!.gain).toBeCloseTo((gains.pop * cfg.others) / 2, 9);
    expect(popped(cfg.none)).toEqual([]);
    expect(popped(Infinity)).toEqual([]);
    const hit = change({ things: [thing('seaweed')] }, { karts: [{}, { hitAt: 101 }], away: [7, 0, 500] });
    expect(hit).toEqual([{ sound: 'seaweed', gain: gains.squelch * cfg.others }]);
  });

  it('plays nothing for their boxes and the items they use, however near', () => {
    for (const used of ITEM_KINDS) {
      expect(change({}, { karts: [{}, { tookAt: 101, used, usedAt: 101 }], away: [7, 0, 0] }), used).toEqual([]);
    }
  });

  it('are all there is while watching: every kart by its distance, none as yours', () => {
    expect(popped(0, null)).toEqual([{ sound: 'bubble', gain: gains.pop * cfg.others }]);
    expect(change({ you: null }, { you: null, karts: [{ tookAt: 101, used: 'gale', usedAt: 101 }], away: [0, 0, 0] })).toEqual([]);
    expect(change({ you: null }, { you: null, karts: [{ poppedAt: 101 }], away: [cfg.none, 0, 0] })).toEqual([]);
  });

  it('are silent when the page does not say how far away they are', () => {
    expect(change({}, { karts: [{}, { poppedAt: 101 }], away: [7] })).toEqual([]);
  });
});

describe('itemCues: the gull on its way to you (M9.8)', () => {
  const gull = thing('gull', { target: 0 });
  const coming = (clock: number, gullIn: number | null, things = [gull]): ItemsNow => seen({ clock, gullIn, things });
  const cry: ItemCue = { sound: 'gull', gain: gains.warning };

  it('cries once as it comes within the warning, not before', () => {
    expect(heardOver([coming(100, WARN + 1), coming(110, WARN + 0.1), coming(120, WARN), coming(130, WARN - 0.5), coming(140, 0.1)])).toEqual([[], [], [cry], [], []]);
  });

  it('does not cry again for a gull that falls back out of the warning and comes in again, as when you use a Gust', () => {
    expect(heardOver([coming(100, 3), coming(110, 1.9), coming(120, 2.6), coming(130, null), coming(140, 1.9)]).flat()).toEqual([cry]);
  });

  it('cries for one let go already within the warning', () => {
    expect(heardOver([seen(), coming(101, 0.8)])).toEqual([[], [cry]]);
  });

  it('cries again for the next gull, once the first has gone', () => {
    const next = thing('gull', { id: 2, owner: 2, bornAt: 95, target: 0 });
    expect(heardOver([coming(100, 3, [gull, next]), coming(110, 1.9, [gull, next]), coming(120, 1, [gull, next]), coming(130, 1.8, [next]), coming(131, 1.8, [next])])).toEqual([[], [cry], [], [cry], []]);
  });

  it('does not cry for a gull after another kart, nor while watching', () => {
    expect(heardOver([seen(), seen({ clock: 101, things: [thing('gull', { target: 1 })] })]).flat()).toEqual([]);
    expect(heardOver([seen({ you: null }), seen({ clock: 101, you: null, gullIn: 1, things: [gull] })]).flat()).toEqual([]);
  });

  it('does not cry for one already near when the race is first seen', () => {
    expect(heardOver([coming(100, 1), coming(101, 0.9)]).flat()).toEqual([]);
  });
});

describe('itemCues: hit by a Crab, a Conch or a Wave (M9.16)', () => {
  const hit = [{ hitAt: 101 }];
  const near = [7, 12, 500];

  it('plays a Crab’s nip and the knock for one that has gone from the road', () => {
    const cues = change({ things: [thing('crab')] }, { karts: hit });
    expect(cues).toEqual([{ sound: 'coconut', gain: gains.knock }, { sound: 'crab', gain: gains.nip }]);
    // Your own can hit you too, once it is armed.
    expect(change({ things: [thing('crab', { owner: 0 })] }, { karts: hit })).toEqual(cues);
  });

  it('plays a Conch’s blast and the knock, its blast still there: it hits more than one', () => {
    const blast = thing('conch');
    const cues = [{ sound: 'coconut', gain: gains.knock }, { sound: 'conch', gain: gains.blast }];
    expect(change({ away: near }, { karts: hit, things: [blast], away: near })).toEqual(cues);
    // On its last step, and one blown and over between two frames.
    expect(change({ things: [blast], away: near }, { karts: hit, away: near })).toEqual(cues);
    expect(change({ away: near }, { karts: [hit[0]!, { used: 'conch', usedAt: 101 }], away: near })).toEqual(cues);
  });

  it('takes a hit near a blast for the blast’s, whatever that cleared from the road as well', () => {
    expect(change({ things: [thing('seaweed', { id: 2 })], away: near }, { karts: hit, things: [thing('conch')], away: near }).map((cue) => cue.sound)).toEqual(['coconut', 'conch']);
  });

  it('does not take a Conch for what hit its own kart, or one far from it', () => {
    expect(change({ away: near }, { karts: hit, things: [thing('conch', { owner: 0 })], away: near }).map((cue) => cue.sound)).toEqual(['coconut']);
    const far = [7, 7 + 3 * config.items.conch.radius, 500];
    expect(change({ away: far }, { karts: hit, things: [thing('conch')], away: far }).map((cue) => cue.sound)).toEqual(['coconut']);
  });

  it('plays a Wave’s crash and the knock, the Wave rolling on, but not for the kart that let it go, nor when something else has gone', () => {
    const out = { things: [thing('wave')] };
    expect(change(out, { karts: hit, ...out })).toEqual([{ sound: 'coconut', gain: gains.knock }, { sound: 'wave', gain: gains.crash }]);
    expect(change({ things: [thing('wave', { owner: 0 })] }, { karts: hit, things: [thing('wave', { owner: 0 })] })).toEqual([{ sound: 'coconut', gain: gains.knock }]);
    expect(change({ things: [thing('wave'), thing('seaweed', { id: 2 })] }, { karts: hit, ...out })).toEqual([{ sound: 'seaweed', gain: gains.squelch }]);
  });

  it('is heard at a distance for the others, one crash for all a Wave reaches in a frame', () => {
    const out = { things: [thing('wave')], away: [7, 500, 0] };
    expect(change({ ...out, you: null }, { ...out, you: null, karts: [{ hitAt: 101 }, {}, { hitAt: 101 }] })).toEqual([{ sound: 'coconut', gain: gains.knock * cfg.others }, { sound: 'wave', gain: gains.crash * cfg.others }]);
    const half = change({ things: [thing('crab')] }, { karts: [{}, {}, { hitAt: 101 }], away: [7, 500, (cfg.full + cfg.none) / 2] });
    expect(half.find((cue) => cue.sound === 'crab')!.gain).toBeCloseTo((gains.nip * cfg.others) / 2, 9);
  });
});

describe('itemCues: the Parrot (M9.16)', () => {
  it('squawks as it takes your item, and as it brings you one, in place of the box and with no landing', () => {
    expect(change({ karts: [{ held: 'gust', tookAt: 50, readyAt: 60 }] }, { karts: [{ tookAt: 50, readyAt: 60, robbedAt: 101 }] })).toEqual([{ sound: 'parrot', gain: gains.robbed }]);
    expect(change({ karts: [{ used: 'parrot', usedAt: 60 }] }, { karts: [{ used: 'parrot', usedAt: 60, held: 'gust', tookAt: 101, readyAt: 101 }] })).toEqual([{ sound: 'parrot', gain: gains.brought }]);
  });

  it('is not heard when it robs or serves another kart', () => {
    expect(change({}, { karts: [{}, { robbedAt: 101 }, { held: 'gust', tookAt: 101, readyAt: 101 }], away: [7, 0, 0] })).toEqual([]);
  });
});

describe('itemCues: the Wave on its way to you (M9.16)', () => {
  const WAVE_WARN = config.items.wave.warn;
  const wave = thing('wave');
  const coming = (clock: number, waveIn: number | null, things = [wave]): ItemsNow => seen({ clock, waveIn, things });
  const roar: ItemCue = { sound: 'wave', gain: gains.roar };

  it('is warned of once as it comes within the warning, not before', () => {
    expect(heardOver([coming(100, WAVE_WARN + 1), coming(110, WAVE_WARN + 0.1), coming(120, WAVE_WARN), coming(130, 1), coming(140, 0.1), coming(145, null)])).toEqual([[], [], [roar], [], [], []]);
  });

  it('is not warned of again when you leave the road and come back, or pull away for a moment', () => {
    expect(heardOver([coming(100, 3), coming(110, 1.9), coming(120, null), coming(130, 1.5), coming(140, 2.6), coming(150, 1.9)]).flat()).toEqual([roar]);
  });

  it('is warned of when let go already within the warning', () => {
    expect(heardOver([seen(), coming(101, 0.8)])).toEqual([[], [roar]]);
  });

  it('is one warning for two together, and another for the next once the first has passed', () => {
    const next = thing('wave', { id: 2, owner: 2, bornAt: 115 });
    expect(heardOver([coming(100, 1.9), coming(101, 1.9)]).flat()).toEqual([]);
    expect(heardOver([coming(100, 3), coming(110, 1.9), coming(116, 1.8, [wave, next]), coming(140, 0.1, [wave, next]), coming(150, 0.4, [wave, next])]).flat()).toEqual([roar]);
    expect(heardOver([coming(100, 3), coming(110, 1.9), coming(145, null), coming(150, 3, [wave, next]), coming(160, 1.9, [wave, next])]).flat()).toEqual([roar, roar]);
  });

  it('is not warned of for your own, nor while watching, nor by a page that does not say', () => {
    expect(heardOver([seen(), coming(101, 1, [thing('wave', { owner: 0 })])]).flat()).toEqual([]);
    expect(heardOver([seen({ you: null }), seen({ clock: 101, you: null, waveIn: 1, things: [wave] })]).flat()).toEqual([]);
    const { waveIn: _, ...without } = coming(101, null);
    expect(heardOver([seen(), without]).flat()).toEqual([]);
  });
});

describe('itemCues: the roll (M9.16)', () => {
  const ROLL = Math.round(config.items.roll * SPS);
  const rolling = (tookAt: number, over: Partial<KartItems> = {}): Partial<KartItems>[] => [{ held: 'gull', tookAt, readyAt: tookAt + ROLL, ...over }];
  const count = (heard: readonly ItemCue[][], sound: string): number => heard.flat().filter((cue) => cue.sound === sound).length;
  /** A box taken at step 101 and its roll, heard at `fps` frames a second. */
  const roll = (fps: number, over: Partial<KartItems> = {}, you: number | null = 0): { frames: ItemsNow[]; heard: ItemCue[][] } => {
    const frames = Array.from({ length: Math.ceil(2.5 * fps) }, (_, k) => {
      const clock = 100 + Math.floor((k * SPS) / fps);
      return seen({ clock, you, away: [0, 0, 0], karts: clock < 101 ? [] : rolling(101, over) });
    });
    return { frames, heard: heardOver(frames) };
  };

  it.each([30, 60, 144])('ticks once a picture and chimes once as it lands, at %i frames a second', (fps) => {
    const { frames, heard } = roll(fps);
    const pictures = new Set(frames.map(({ state }) => rollPicture(state.karts[0]!, state.clock)?.count).filter((n) => n !== undefined));
    // At 30 a second a frame holds two steps, and no picture is that short: all are seen.
    expect(pictures.size).toBe(17);
    expect(count(heard, 'tick')).toBe(17);
    expect(count(heard, 'land')).toBe(1);
    expect(count(heard, 'box')).toBe(1);
    // The chime is in the frame the item lands, after the last tick.
    const landed = heard.findIndex((cues) => cues.some((cue) => cue.sound === 'land'));
    expect(frames[landed]!.state.clock).toBeGreaterThanOrEqual(101 + ROLL);
    expect(frames[landed - 1]!.state.clock).toBeLessThan(101 + ROLL);
    expect(count(heard.slice(landed), 'tick')).toBe(0);
  });

  it('ticks for the pictures seen when a slow frame passes one over', () => {
    const { frames, heard } = roll(9);
    const pictures = new Set(frames.map(({ state }) => rollPicture(state.karts[0]!, state.clock)?.count).filter((n) => n !== undefined));
    expect(pictures.size).toBeLessThan(17);
    expect(count(heard, 'tick')).toBe(pictures.size);
  });

  it('is quiet: a tick under everything else of yours', () => {
    const { tick, ...others } = gains;
    for (const [name, gain] of Object.entries(others)) expect(gain, name).toBeGreaterThan(tick);
    expect(change({ clock: 101, karts: rolling(101) }, { clock: 106, karts: rolling(101) })).toEqual([{ sound: 'tick', gain: tick }]);
  });

  it('is only yours: no tick or chime for another kart’s, or while watching', () => {
    const others = Array.from({ length: 140 }, (_, k) => seen({ clock: 100 + k, away: [7, 0, 0], karts: k < 1 ? [] : [{}, ...rolling(101)] }));
    expect(heardOver(others).flat()).toEqual([]);
    expect(roll(60, {}, null).heard.flat()).toEqual([]);
  });

  it('does not begin again, or chime late, when the race is heard again part way (after a pause, a card)', () => {
    const at = (clock: number): ItemsNow => seen({ clock, karts: rolling(101) });
    // Paused at step 110: its frames are not heard, and the first after is a first.
    expect(heardOver([at(109), null, at(110), at(110), at(111)]).flat()).toEqual([]);
    expect(heardOver([at(200), null, at(101 + ROLL), at(102 + ROLL)]).flat()).toEqual([]);
    // A jump of the clock over the landing.
    expect(heardOver([at(110), at(110 + ROLL), at(111 + ROLL)]).flat()).toEqual([]);
  });

  it('has no landing for an item taken away before it (the finish)', () => {
    expect(change({ clock: 100 + ROLL, karts: rolling(101) }, { clock: 101 + ROLL, karts: rolling(101, { held: null }) })).toEqual([]);
  });

  it('chimes too when the item is used on the step it lands', () => {
    const cues = change({ clock: 100 + ROLL, karts: rolling(101) }, { clock: 101 + ROLL, karts: rolling(101, { held: null, used: 'gull', usedAt: 101 + ROLL }) });
    expect(cues.map((cue) => cue.sound).sort()).toEqual(['gull', 'land']);
  });

  it('never keeps a hit from being heard: the tick is the one let go at the cap', () => {
    const cues = change(
      { clock: 101, karts: rolling(101), things: [thing('gull', { target: 1, owner: 2 }), thing('seaweed', { id: 2 })], away: [0, 0, 0] },
      { clock: 106, karts: [...rolling(101), { hitAt: 106 }, { hitAt: 106 }], away: [0, 0, 0] },
    );
    expect(cues.map((cue) => cue.sound).sort()).toEqual(['coconut', 'gull', 'seaweed']);
  });
});

describe('itemCues: never twice, never late (M9.8)', () => {
  const busy: Partial<KartItems>[] = [{ held: 'gust', tookAt: 95, used: 'gale', usedAt: 90, hitAt: 80, poppedAt: 99 }, { hitAt: 99 }, { poppedAt: 100 }];
  const near = [0, 0, 0];

  it('plays nothing for what was already so when a race is first seen, or seen again after a stretch with nothing', () => {
    expect(heardOver([seen({ karts: busy, away: near }), seen({ clock: 101, karts: busy, away: near })]).flat()).toEqual([]);
    expect(heardOver([seen({ away: near }), null, seen({ clock: 101, karts: busy, away: near })]).flat()).toEqual([]);
  });

  it('plays an event once, however many steps the frame held', () => {
    const later = 100 + config.sim.maxStepsPerFrame;
    expect(heardOver([seen(), seen({ clock: later, karts: [{ tookAt: 102 }] }), seen({ clock: later + 5, karts: [{ tookAt: 102 }] })])).toEqual([[], [{ sound: 'box', gain: gains.box }], []]);
  });

  it('plays nothing from a jump of the clock, and goes on from there', () => {
    const jumped = 100 + SPS * 5;
    expect(
      heardOver([seen(), seen({ clock: jumped, karts: [{ tookAt: jumped, hitAt: jumped }] }), seen({ clock: jumped + 1, karts: [{ tookAt: jumped, hitAt: jumped, poppedAt: jumped + 1 }] })]),
    ).toEqual([[], [], [{ sound: 'bubble', gain: gains.pop }]]);
  });

  it('plays nothing for news that comes long after it happened, but does for news a moment late (online)', () => {
    const hitAt = (at: number): ItemCue[] => change({ clock: 500 }, { clock: 501, karts: [{}, { hitAt: at }], away: near });
    expect(hitAt(501 - SPS * cfg.late - 1)).toEqual([]);
    expect(hitAt(501 - SPS * 0.2)).toHaveLength(1);
  });

  it('plays nothing on a restart, when the clock and every stamp go back', () => {
    expect(heardOver([seen({ clock: 5000, karts: [{ tookAt: 4990, hitAt: 4999 }] }), seen({ clock: 0 }), seen({ clock: 1 })]).flat()).toEqual([]);
  });

  it('plays nothing at the finish, when what acts on a kart is taken away', () => {
    expect(change({ karts: [{ held: 'gull', hitAt: 90, gustUntil: 150 }] }, {})).toEqual([]);
  });
});

describe('itemCues: a frame with much in it (M9.8)', () => {
  it('starts one of each sound, the loudest, and no more than the cap, yours before the others', () => {
    const at = 101;
    const cues = change(
      { things: [thing('gull', { target: 0 }), thing('seaweed', { id: 2 })], away: [0, 0, 0] },
      { karts: [{ tookAt: at, used: 'gale', usedAt: at, hitAt: at }, { hitAt: at }, { poppedAt: at }], away: [0, 0, 0] },
    );
    expect(cues).toHaveLength(cfg.most);
    // Yours, the loudest first; the box, the squelch and the pop of the others left out.
    expect(cues).toEqual([
      { sound: 'coconut', gain: gains.knock },
      { sound: 'gust', gain: gains.gale },
      { sound: 'gull', gain: gains.cry },
    ]);
  });

  it('starts one knock for two at once', () => {
    const two = change({ away: [0, 0, 10] }, { karts: [{}, { hitAt: 101 }, { hitAt: 101 }], away: [0, 40, 0] });
    expect(two).toEqual([{ sound: 'coconut', gain: gains.knock * cfg.others }]);
  });
});

/** The real rules (M9.2) on a made-up straight lap of 2,000 m, heard at several steps a frame. */
describe('itemCues with the rules themselves (M9.8)', () => {
  const LENGTH = 2000;
  const count = LENGTH / 2;
  const world = {
    track: { winnerIndex: 0, candidates: [{ line: { count, spacing: 2, length: LENGTH, curvature: new Float64Array(count) } }] },
    road: { width: new Float64Array(count).fill(20), cross: new Float64Array(count), lapGates: { samples: [200, 400, 600, 800] }, tunnels: { spans: [] } },
  } as unknown as RowsWorld & RoadWorld;
  const rules = createItemRules(world, config, 99);
  const clear = rules.boxes[0]!.along + 50;

  /** Two karts, yours `ahead` metres before the other, which has `item` and uses it; every cue in `seconds` at `perFrame` steps a frame. */
  function heardFrom(item: ItemKind, ahead: number, perFrame: number, seconds = 3): string[] {
    const kart = (along: number, place: number): ItemKart => ({ along, off: 0, speed: 0, place, metres: along, racing: true, away: false, press: false });
    const karts = [kart(clear + ahead, 1), kart(clear, 2)];
    let state = startItems(rules, 2);
    state = { ...state, karts: state.karts.map((k, i) => (i === 1 ? { ...k, held: item } : k)) };
    const heard: string[] = [];
    let before: ItemsHeard | null = null;
    for (let step = 0; step <= seconds * SPS; step++) {
      if (step % perFrame === 0) {
        const now = hearItems(before, { state, you: 0, away: [7, 7 + ahead], gullIn: gullArrives(state, 0, karts, rules) }, setup);
        heard.push(...itemCues(before, now, setup).map((cue) => cue.sound));
        before = now;
      }
      karts[1]!.press = step === 1;
      state = stepItems(state, { clock: state.clock + 1, karts, judged: [true, true], heard: [] }, rules).state;
    }
    return heard;
  }

  it.each([1, 2, 5])('knocks once for a coconut that hits you, from afar and from right behind, at %i steps a frame', (perFrame) => {
    expect(heardFrom('coconut', 40, perFrame)).toEqual(['coconut']);
    expect(heardFrom('coconut', 1, perFrame)).toEqual(['coconut']);
  });

  it.each([1, 2, 5])('cries as a gull comes near, then knocks and cries as it hits, at %i steps a frame', (perFrame) => {
    expect(heardFrom('gull', 200, perFrame, 4)).toEqual(['gull', 'coconut', 'gull']);
  });
});
