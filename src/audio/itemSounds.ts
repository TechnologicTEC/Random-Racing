import type { GameConfig, SoundConfig } from '../config';
import type { ItemKind, ItemsState, KartItems, Thing, ThingKind } from '../sim/items/types';
import type { ItemSoundName } from './soundFiles';

/**
 * The items' sounds (M9.8), pure: what to play is worked out from a race's items frame to frame, by the steps they are
 * stamped with, and nothing here feeds back into the race. Your own kart's items are heard, and the hits and pops of
 * the others near the camera, quieter with distance.
 *
 * The page keeps what it heard last (`hearItems`) and asks what to play for the change since (`itemCues`). It passes
 * null when nothing is to be heard (paused, a card, the run-on behind the results), and the next frame is then a first.
 */

/** What the items' sounds go by. */
export interface ItemSoundSetup {
  sound: SoundConfig['items'];
  stepsPerSecond: number;
  /** How many seconds before it arrives a gull is warned of (`config.items.gull.warn`). */
  warn: number;
}

export function itemSoundSetup(cfg: Pick<GameConfig, 'sound' | 'sim' | 'items'>): ItemSoundSetup {
  return { sound: cfg.sound.items, stepsPerSecond: cfg.sim.stepsPerSecond, warn: cfg.items.gull.warn };
}

/** What the page has in a frame. */
export interface ItemsNow {
  state: ItemsState;
  /** Which kart is yours; null while watching. */
  you: number | null;
  /** How far each kart is from the camera in metres, in field order; one left out, or not drawn (Infinity), is not heard. */
  away: readonly number[];
  /** Seconds until a gull reaches your kart (`gullArrives`), or null. */
  gullIn: number | null;
}

/** A frame's items as they were heard, kept for the next. */
export interface ItemsHeard {
  clock: number;
  you: number | null;
  karts: readonly KartItems[];
  away: readonly number[];
  things: readonly Thing[];
  /** The gulls flying at you that have come within the warning, by `keyOf`: one stays here until it is gone, so it is warned of once. */
  near: readonly string[];
}

/** A sound to start now. */
export interface ItemCue {
  sound: ItemSoundName;
  gain: number;
}

type Gain = keyof SoundConfig['items']['gains'];

/** What using each of your items plays; nothing for a Bubble, which is seen (a pop as it goes up would sound like it bursting). */
const USED: Readonly<Record<ItemKind, readonly [ItemSoundName, Gain] | null>> = {
  gust: ['gust', 'gust'],
  gale: ['gust', 'gale'],
  seaweed: ['seaweed', 'seaweed'],
  coconut: ['coconut', 'coconut'],
  gull: ['gull', 'gull'],
  bubble: null,
  // Their sounds are M9.16's.
  crab: null,
  conch: null,
  parrot: null,
  wave: null,
};

/** What a hit plays, by what hit the kart. */
const STRUCK: Readonly<Record<ThingKind, readonly (readonly [ItemSoundName, Gain])[]>> = {
  seaweed: [['seaweed', 'squelch']],
  coconut: [['coconut', 'knock']],
  gull: [['coconut', 'knock'], ['gull', 'cry']],
  crab: [],
  conch: [],
  parrot: [],
  wave: [],
};

/**
 * What is heard of a frame, for `itemCues` and to keep. Of several gulls flying at you the first let go is taken to be
 * the one that arrives first: they all fly at one speed.
 */
export function hearItems(before: ItemsHeard | null, now: ItemsNow, setup: ItemSoundSetup): ItemsHeard {
  const { state, you, away, gullIn } = now;
  const coming = you === null ? [] : state.things.filter((thing) => thing.kind === 'gull' && thing.target === you).map(keyOf);
  const near = coming.filter((key, i) => before?.near.includes(key) || (i === 0 && gullIn !== null && gullIn <= setup.warn));
  return { clock: state.clock, you, karts: state.karts, away, things: state.things, near };
}

/**
 * What to play for what has happened since the frame before: once an event, however many steps the frame held, and
 * nothing for what was already so when a race is first heard (`before` null), after a restart, or over a jump of the
 * clock. One of each sound at most, its loudest, and `most` in all: yours before the others', then the loudest.
 */
export function itemCues(before: ItemsHeard | null, now: ItemsHeard, setup: ItemSoundSetup): ItemCue[] {
  const { sound, stepsPerSecond } = setup;
  const late = sound.late * stepsPerSecond;
  if (!before || before.karts.length !== now.karts.length || now.clock < before.clock || now.clock - before.clock > late) return [];
  /** Whether a stamp says something has happened since the frame before; news that comes long after (online) is let go. */
  const fresh = (was: number, is: number): boolean => is > was && now.clock - is <= late;

  const cues: (ItemCue & { yours: boolean })[] = [];
  const hits: number[] = [];
  now.karts.forEach((kart, k) => {
    const was = before.karts[k]!;
    const yours = k === now.you;
    const share = yours ? 1 : sound.others * nearness(now.away[k] ?? Infinity, sound);
    if (yours && fresh(was.tookAt, kart.tookAt)) cues.push({ sound: 'box', gain: sound.gains.box, yours });
    if (yours && fresh(was.usedAt, kart.usedAt)) {
      const used = kart.used && USED[kart.used];
      if (used) cues.push({ sound: used[0], gain: sound.gains[used[1]], yours });
    }
    if (fresh(was.poppedAt, kart.poppedAt)) cues.push({ sound: 'bubble', gain: sound.gains.pop * share, yours });
    if (fresh(was.hitAt, kart.hitAt)) hits.push(k);
  });
  if (hits.length > 0) {
    const gone = spent(before, now);
    for (const k of hits) {
      const share = k === now.you ? 1 : sound.others * nearness(now.away[k] ?? Infinity, sound);
      for (const [name, gain] of STRUCK[struckBy(k, gone)]) cues.push({ sound: name, gain: sound.gains[gain] * share, yours: k === now.you });
    }
  }
  if (now.near.some((key) => !before.near.includes(key))) cues.push({ sound: 'gull', gain: sound.gains.warning, yours: true });

  cues.sort((a, b) => Number(b.yours) - Number(a.yours) || b.gain - a.gain);
  return cues
    .filter((cue, i) => cue.gain > 0 && cues.findIndex((other) => other.sound === cue.sound) === i)
    .slice(0, sound.most)
    .map(({ sound: name, gain }) => ({ sound: name, gain }));
}

/** How much of a sound is heard `distance` metres from the camera: all of it up to `full`, none from `none`, fading between (as `effectShare`, the racers' effects). */
function nearness(distance: number, { full, none }: SoundConfig['items']): number {
  if (distance <= full) return 1;
  if (distance >= none) return 0;
  return (none - distance) / (none - full);
}

/** A thing that has gone, or was let go and spent between two frames: which kart it flew at is then not known. */
type Gone = Pick<Thing, 'kind' | 'owner'> & { target: number | null };

/** The things that have gone from the road since the frame before: what a kart was hit by is one of them. */
function spent(before: ItemsHeard, now: ItemsHeard): Gone[] {
  const there = new Set(now.things.map(keyOf));
  const gone: Gone[] = before.things.filter((thing) => !there.has(keyOf(thing)));
  now.karts.forEach(({ used, usedAt }, owner) => {
    if (used !== 'seaweed' && used !== 'coconut' && used !== 'gull') return;
    const seen = (thing: Thing): boolean => thing.owner === owner && thing.bornAt === usedAt;
    if (usedAt > before.karts[owner]!.usedAt && !now.things.some(seen) && !before.things.some(seen)) gone.push({ kind: used, owner, target: null });
  });
  return gone;
}

/**
 * What hit a kart, taken out of the things gone so that it hits no other: a kart's items do not say. A gull that flew
 * at it first, then a coconut that was not its own, then seaweed. A thing never seen counts as a coconut: its knock
 * suits any hit.
 */
function struckBy(kart: number, gone: Gone[]): ThingKind {
  for (const kind of ['gull', 'coconut', 'seaweed'] as const) {
    const at = gone.findIndex((thing) => thing.kind === kind && (kind !== 'gull' || thing.target === null || thing.target === kart) && (kind === 'seaweed' || thing.owner !== kart));
    if (at < 0) continue;
    gone.splice(at, 1);
    return kind;
  }
  return 'coconut';
}

/** What names a thing: its number and its owner. */
const keyOf = (thing: Thing): string => `${thing.owner}:${thing.id}`;
