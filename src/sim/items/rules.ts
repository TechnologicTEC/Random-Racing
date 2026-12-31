import type { GameConfig } from '../../config';
import type { Hasher } from '../../core/hash';
import { clamp, smoothstep } from '../../core/scalar';
import { bandOf, dealItem } from './deal';
import type { RoadWorld } from './road';
import { placeBoxes, type RowsWorld } from './rows';
import { EFFECT, itemNumber, THING_KINDS, type BoxSpot, type ItemAsk, type ItemKart, type ItemKind, type ItemNews, type ItemsState, type ItemStep, type KartAid, type KartItems, type Thing, type ThingKind } from './types';

/**
 * The power-ups' rules (M9.2): boxes taken, items used, and what they do to the karts, a step at a time beside the
 * race. Plain numbers in and out, no physics: a kart is its place on the lap, a thing on the road likewise.
 *
 * Every change to a race's items is one piece of news (`ItemNews`), and `apply` is the only place that makes it. The
 * computer that drives a kart decides what happens to it, applies that and tells the others, who apply the same; so all
 * of them come to the same state once all news is in. For that, `apply` may be given news twice or out of order.
 */

/** The items' times in whole steps, worked out once. */
export interface ItemSteps {
  back: number;
  gust: number;
  gale: number;
  /** After a Gale: held to the road while it slows. */
  settle: number;
  bubble: number;
  /** Seaweed cannot hit its owner before this, and is gone after `seaweed`. */
  arm: number;
  seaweed: number;
  coconut: number;
  gull: number;
  crab: number;
  conch: number;
  /** Its flight, and the wait for word of what it found. */
  parrot: number;
  wave: number;
  /** A hit: spun out for `spin`, then nothing hits the kart for `safe` more. */
  spin: number;
  safe: number;
  /** News dated further ahead of the clock than this is passed over. */
  ahead: number;
}

/** What a race's items go by, the same for the whole race: made once from the island, the config and the race's seed. */
export interface ItemRules {
  /** Where the boxes stand, in the order of `ItemsState.boxes`. */
  boxes: BoxSpot[];
  steps: ItemSteps;
  items: GameConfig['items'];
  /** One step, in seconds. */
  dt: number;
  seed: number;
  /** The lap's length in metres, and half the road's width at each of its samples, `spacing` metres apart. */
  length: number;
  spacing: number;
  half: Float64Array;
}

/**
 * The clock may go on by up to this many steps at once (a small correction of the shared clock) and what happened
 * between is judged. Further is a jump, as after the tab was hidden: nothing it skipped is judged.
 */
const MOST_STEPS = 6;

/**
 * Two locks against news no honest race sends (the room drops most of it first). An owner's things on the road at once:
 * past this its oldest go. And how far ahead of the clock news may be dated, in seconds: a box taken in a far-off step
 * would never be shut, or never be back.
 */
const MOST_THINGS = 16;
const NEWS_AHEAD = 2;

export function createItemRules(world: RowsWorld & RoadWorld, cfg: Pick<GameConfig, 'items' | 'sim'>, seed: number): ItemRules {
  const { items } = cfg;
  const steps = (seconds: number): number => Math.round(seconds * cfg.sim.stepsPerSecond);
  const { line } = world.track.candidates[world.track.winnerIndex]!;
  return {
    boxes: placeBoxes(world, cfg),
    steps: {
      back: steps(items.back),
      gust: steps(items.gust.time),
      gale: steps(items.gale.time),
      settle: steps(items.gale.settle.time),
      bubble: steps(items.bubble.time),
      arm: steps(items.seaweed.arm),
      seaweed: steps(items.seaweed.time),
      coconut: steps(items.coconut.time),
      gull: steps(items.gull.time),
      crab: steps(items.crab.time),
      conch: steps(items.conch.time),
      parrot: steps(items.parrot.time + items.parrot.wait),
      wave: steps(items.wave.time),
      spin: steps(items.hit.time),
      safe: steps(items.hit.safe),
      ahead: steps(NEWS_AHEAD),
    },
    items,
    dt: 1 / cfg.sim.stepsPerSecond,
    seed,
    length: line.length,
    spacing: line.spacing,
    half: world.road.width.map((width) => width / 2),
  };
}

/** A race's items at the start of its countdown: every box standing, every hand empty. */
export function startItems(rules: ItemRules, count: number): ItemsState {
  return {
    clock: 0,
    boxes: rules.boxes.map(() => ({ backAt: 0 })),
    karts: Array.from({ length: count }, () => ({
      held: null,
      tookAt: -1,
      readyAt: -1,
      robbedAt: -1,
      usedAt: -1,
      used: null,
      gustUntil: -1,
      galeUntil: -1,
      bubbleUntil: -1,
      hitAt: -1,
      poppedAt: -1,
      safeUntil: -1,
      pressed: false,
    })),
    things: [],
  };
}

/**
 * Moves a race's items on to `ask.clock`. The state given is left as it was.
 *
 * In order: the news heard; what has run out; then for the karts judged here, the items used, the boxes reached, and
 * the things that meet them. An item is used before a box is reached, so one hand serves for both on one step. A clock
 * that stands still or is put back takes no time: only the news counts, and the state's clock stays.
 */
export function stepItems(state: ItemsState, ask: ItemAsk, rules: ItemRules): ItemStep {
  const clock = Math.max(state.clock, ask.clock);
  const { karts, judged } = ask;
  const next: ItemsState = { clock, boxes: state.boxes.map((box) => ({ ...box })), karts: state.karts.map((kart) => ({ ...kart })), things: [...state.things] };
  const told: ItemNews[] = [];
  /** Something decided here: it is so at once, and is told to the others. */
  const decide = (news: ItemNews): void => {
    apply(next, news, rules);
    told.push(news);
  };

  // The oldest first, so a thing is let go before it hits, whatever order the messages came in; each sender's own order is kept.
  const before = new Set(state.things);
  for (const news of [...ask.heard].sort((a, b) => a.clock - b.clock)) if (news.clock <= clock + rules.steps.ahead) apply(next, news, rules);

  // A kart that has finished (or not begun) has nothing and nothing acts on it. Seen again each step, so news of it that
  // comes after its finish was seen here changes nothing.
  next.karts.forEach((kart, k) => {
    if (!karts[k]!.racing) Object.assign(kart, { held: null, gustUntil: -1, galeUntil: -1, bubbleUntil: -1, hitAt: -1, safeUntil: -1 });
  });
  next.things = next.things.filter((thing) => clock < thing.bornAt + rules.steps[thing.kind]);

  const jumped = clock - state.clock > MOST_STEPS;
  // Meetings are judged over the time from here to now.
  const from = jumped ? clock - 1 : state.clock;
  if (clock > state.clock) {
    next.karts.forEach((kart, k) => {
      const { press, racing, gone } = karts[k]!;
      // A press while spun out is lost, as one before "go" is: a hit costs its whole second.
      const free = racing && !gone && !(effectOf(kart, clock, rules) & EFFECT.spun);
      if (judged[k] && free && press && !kart.pressed && kart.held !== null) decide(useOf(k, kart.held, clock, karts, rules));
      kart.pressed = press;
    });
    next.karts.forEach((kart, k) => {
      const at = karts[k]!;
      if (!judged[k] || !at.racing || at.gone || at.away || kart.held !== null) return;
      const box = rules.boxes.findIndex((spot, b) => standsAt(next.boxes[b]!.backAt, clock, rules) && reachesBox(at, spot, clock - from, rules));
      if (box < 0) return;
      // Its place, the leader and the number racing are those of the karts still in the race.
      const still = karts.filter((other) => !other.gone).sort((a, b) => a.place - b.place);
      const item = dealItem(rules.seed, k, box, clock, bandOf(still.indexOf(at) + 1, still.length, rules), still[0]!.metres - at.metres, rules);
      decide({ type: 'take', kart: k, clock, item, id: box, along: 0, off: 0, other: -1 });
    });
  }
  for (const thing of [...next.things]) {
    // A thing first heard of just now has been on its way since it was let go: it is judged from then.
    const since = before.has(thing) || jumped ? Math.max(from, thing.bornAt) : thing.bornAt;
    const news = meeting(thing, since, next, ask, rules);
    if (news) decide(news);
  }

  const struck = new Set(told.filter((news) => news.type === 'hit').map((news) => news.kart));
  return { state: next, told, aids: next.karts.map((kart, k) => (judged[k] ? aidOf(kart, clock, struck.has(k), rules) : null)) };
}

/** The news of a kart using its item. */
function useOf(k: number, item: ItemKind, clock: number, karts: readonly ItemKart[], rules: ItemRules): ItemNews {
  const at = karts[k]!;
  const along = wrap(item === 'seaweed' ? at.along - rules.items.seaweed.drop : at.along, rules.length);
  // Seaweed and a coconut are held to the road, for a kart beside it; a gull flies from where the kart is.
  const half = rules.half[Math.floor(along / rules.spacing) % rules.half.length]!;
  const off = item === 'seaweed' || item === 'coconut' ? clamp(at.off, -half, half) : at.off;
  const ahead = item === 'gull' ? nextAhead(at, karts) : -1;
  // Rounded as the message carries them, so a thing is in exactly the same place on every computer.
  const start = isThing(item) ? { id: clock & 0xffff, along: Math.fround(along), off: Math.fround(off) } : { id: 0, along: 0, off: 0 };
  return { type: 'use', kart: k, clock, item, ...start, other: ahead };
}

/** The kart a gull let go now flies to: the next one ahead still in the race; -1 when there is none, or it has finished. */
function nextAhead(at: ItemKart, karts: readonly ItemKart[]): number {
  let next = -1;
  for (const [k, kart] of karts.entries()) {
    if (!kart.gone && kart.place < at.place && (next < 0 || kart.place > karts[next]!.place)) next = k;
  }
  return next >= 0 && karts[next]!.racing ? next : -1;
}

/**
 * Whether a box stands for a kart that reaches it at `clock`. One taken on this same step still does: two karts there
 * together both get an item. So does one whose taking lies ahead, by a computer whose clock runs a little early.
 */
function standsAt(backAt: number, clock: number, rules: ItemRules): boolean {
  return backAt <= clock || backAt - rules.steps.back >= clock;
}

/** Whether a kart came within reach of a box in the last `steps` steps. */
function reachesBox(kart: ItemKart, box: BoxSpot, steps: number, rules: ItemRules): boolean {
  const { reach } = rules.items.rows;
  return Math.abs(kart.off - box.off) <= reach && entered(shortWay(kart.along - box.along, rules.length), kart.speed * steps * rules.dt, -reach, reach) !== null;
}

/**
 * Whether a thing meets a kart judged here between step `since` and now, and what comes of it; null if it meets none.
 *
 * Seaweed and coconuts hit the first kart they reach, but pass one that nothing can hit and stay. A gull has its target
 * alone: reaching it is the end of the gull, whatever comes of it, but a target that has finished, or gone from the race,
 * lets it fly on. A Bubble takes the hit.
 */
function meeting(thing: Thing, since: number, state: ItemsState, { karts, judged }: ItemAsk, rules: ItemRules): ItemNews | null {
  const { clock } = state;
  // The four of M9.13 do nothing yet: their rules are M9.14's, and no box gives them before.
  if (thing.kind === 'crab' || thing.kind === 'conch' || thing.kind === 'parrot' || thing.kind === 'wave') return null;
  const gull = thing.kind === 'gull';
  const here = thingAlong(thing, clock, rules);
  let met = -1;
  let soonest = Infinity;
  for (const [k, kart] of karts.entries()) {
    if (!judged[k] || !kart.racing || kart.gone) continue;
    if (gull ? k !== thing.target : k === thing.owner && thing.kind === 'coconut') continue;
    if (!gull && (kart.away || shielded(state.karts[k]!, clock))) continue;
    if (thing.kind !== 'gull' && Math.abs(kart.off - thing.off) > rules.items[thing.kind].reach) continue;
    const start = k === thing.owner ? Math.max(since, thing.bornAt + rules.steps.arm) : since;
    if (start >= clock) continue;
    // How far ahead of the thing the kart is, and by how much that changed since `start`. Where the kart was then is
    // worked back from its speed: the rules are told only where it is.
    const ahead = shortWay(kart.along - here, rules.length);
    const change = (kart.speed - speedOf(thing.kind, rules)) * (clock - start) * rules.dt;
    // A gull strikes as it comes level; a step of its flight past that makes up for what the kart's speed does not say.
    const [behind, before] = thing.kind === 'gull' ? [-rules.items.gull.speed * rules.dt, 0] : [-rules.items[thing.kind].reach, rules.items[thing.kind].reach];
    const when = entered(ahead, change, behind, before);
    if (when === null) continue;
    // As a step of the clock, so karts judged from different steps compare.
    const at = start + when * (clock - start);
    if (at < soonest) [met, soonest] = [k, at];
  }
  if (met < 0) return null;
  const items = state.karts[met]!;
  // What nothing can hit needs no Bubble, and keeps it.
  const type = karts[met]!.away || shielded(items, clock) ? 'block' : clock < items.bubbleUntil ? 'pop' : 'hit';
  return { type, kart: met, clock, item: thing.kind, id: thing.id, along: 0, off: 0, other: thing.owner };
}

/**
 * When a gap that is now `now`, having changed by `change`, was first from `low` to `high`: as a share of that time, 0
 * its start and 1 now; null if it never was. This is the sweep that lets nothing fast pass through a kart.
 */
function entered(now: number, change: number, low: number, high: number): number | null {
  const then = now - change;
  if (then >= low && then <= high) return 0;
  if (then > high) return now <= high ? (high - then) / change : null;
  return now >= low ? (low - then) / change : null;
}

/** Whether nothing can hit a kart: in a Gale, or safe after a hit. */
function shielded(kart: KartItems, clock: number): boolean {
  return clock < kart.galeUntil || clock < kart.safeUntil;
}

/**
 * Makes one piece of news so. News may come twice, late or out of order, and may name what is not known here; each part
 * of the state is kept by the newest step that touched it, so the order does not matter.
 *
 * Two things cannot be told from the news alone, and right themselves when the thing's time is up: a thing whose hit was
 * heard in an earlier step than its use, and a use heard again after both its thing is gone and its kart has used
 * another item. Neither happens over one room's server, which passes everything on in order.
 */
function apply(state: ItemsState, news: ItemNews, rules: ItemRules): void {
  const kart = state.karts[news.kart];
  if (!kart) return;
  const { steps } = rules;
  const { clock, item } = news;
  switch (news.type) {
    case 'take': {
      const box = state.boxes[news.id];
      if (box) box.backAt = Math.max(box.backAt, clock + steps.back);
      if (clock < kart.tookAt) return;
      kart.tookAt = clock;
      // On one step an item is used before another is taken.
      if (clock >= kart.usedAt) kart.held = item;
      return;
    }
    case 'use': {
      const again = kart.usedAt === clock && kart.used === item && news.id === (clock & 0xffff);
      if (clock >= kart.usedAt) {
        kart.usedAt = clock;
        kart.used = item;
      }
      if (kart.tookAt < clock) kart.held = null;
      // A hit ends the Gusts used up to it, and a pop the Bubbles.
      if (item === 'gust' && clock > kart.hitAt) kart.gustUntil = Math.max(kart.gustUntil, clock + steps.gust);
      if (item === 'gale') kart.galeUntil = Math.max(kart.galeUntil, clock + steps.gale);
      if (item === 'bubble' && clock > kart.poppedAt) kart.bubbleUntil = Math.max(kart.bubbleUntil, clock + steps.bubble);
      if (isThing(item) && !again) addThing(state, { id: news.id, kind: item, owner: news.kart, bornAt: clock, along: news.along, off: news.off, target: item === 'gull' ? news.other : -1 }, rules);
      return;
    }
    case 'hit':
      removeThing(state, news);
      kart.hitAt = Math.max(kart.hitAt, clock);
      kart.safeUntil = Math.max(kart.safeUntil, clock + steps.spin + steps.safe);
      if (kart.gustUntil - steps.gust <= clock) kart.gustUntil = -1;
      return;
    case 'pop':
      removeThing(state, news);
      kart.poppedAt = Math.max(kart.poppedAt, clock);
      if (kart.bubbleUntil - steps.bubble <= clock) kart.bubbleUntil = -1;
      return;
    case 'block':
      removeThing(state, news);
      return;
  }
}

/**
 * Puts a thing on the road, unless it is there already or its time is up. They are kept in one order everywhere: the
 * oldest first, then by owner and number. An owner keeps its newest `MOST_THINGS`, and the newer of two with one number,
 * so which are left does not depend on the order they were heard in.
 */
function addThing(state: ItemsState, thing: Thing, rules: ItemRules): void {
  if (state.clock >= thing.bornAt + rules.steps[thing.kind]) return;
  const same = state.things.find((other) => other.owner === thing.owner && other.id === thing.id);
  if (same && same.bornAt >= thing.bornAt) return;
  const things = state.things.filter((other) => other !== same);
  const at = things.findIndex((other) => (other.bornAt - thing.bornAt || other.owner - thing.owner || other.id - thing.id) > 0);
  things.splice(at < 0 ? things.length : at, 0, thing);
  if (things.filter((other) => other.owner === thing.owner).length > MOST_THINGS) things.splice(things.findIndex((other) => other.owner === thing.owner), 1);
  state.things = things;
}

/** Takes away the thing that a hit, a pop or a block names. */
function removeThing(state: ItemsState, { id, other }: ItemNews): void {
  state.things = state.things.filter((thing) => thing.owner !== other || thing.id !== id);
}

/** What acts on a kart this step, for the field; null for nothing. */
function aidOf(kart: KartItems, clock: number, hit: boolean, rules: ItemRules): KartAid | null {
  const effect = effectOf(kart, clock, rules);
  const { gust, gale, hit: spin } = rules.items;
  // A Gale is the stronger: a Gust used in one waits behind it.
  const pushed = effect & EFFECT.gale ? gale : effect & EFFECT.gust ? gust : null;
  // A Gale just over: pushed to its own top speed and no more, so it holds the road while it slows (`gale.settle`).
  const settling = kart.galeUntil >= 0 && clock >= kart.galeUntil && clock < kart.galeUntil + rules.steps.settle && !(effect & EFFECT.spun);
  const push = pushed ? { top: pushed.top, accel: pushed.accel, anyGround: pushed === gale } : settling ? { top: 1, accel: gale.settle.accel, anyGround: false } : null;
  const slow = effect & EFFECT.spun ? { to: spin.to, rate: spin.rate } : null;
  return push || slow || hit ? { push, slow, hit } : null;
}

/** What acts on a kart at a step, as the bits of `EFFECT`. */
export function effectOf(kart: KartItems, clock: number, rules: ItemRules): number {
  const spun = kart.hitAt >= 0 && clock < kart.hitAt + rules.steps.spin;
  return (spun ? EFFECT.spun : 0) | (clock < kart.bubbleUntil ? EFFECT.bubble : 0) | (clock < kart.gustUntil ? EFFECT.gust : 0) | (clock < kart.galeUntil ? EFFECT.gale : 0);
}

/**
 * Where a thing is at a step: for judging and for drawing. How far along comes from its launch and the clock alone, so
 * it is the same on every computer. Seaweed lies still and a coconut keeps its lane; a gull eases across to its target,
 * the whole way there as it arrives, by the share of the way to it that it has flown.
 */
export function thingPlace(thing: Thing, clock: number, karts: readonly ItemKart[], rules: ItemRules): { along: number; off: number } {
  const along = thingAlong(thing, clock, rules);
  const target = karts[thing.target];
  if (!target) return { along, off: thing.off };
  const flown = speedOf(thing.kind, rules) * Math.max(0, clock - thing.bornAt) * rules.dt;
  const left = Math.abs(shortWay(target.along - along, rules.length));
  const share = flown > 0 ? smoothstep(0, 1, flown / (flown + left)) : 0;
  return { along, off: thing.off + (target.off - thing.off) * share };
}

/**
 * How long until a gull reaches a kart, in seconds at the speeds they have now, for the warning and the racers; the
 * soonest of several, and null when none is coming or none will get there in its time.
 */
export function gullArrives(state: ItemsState, kart: number, karts: readonly ItemKart[], rules: ItemRules): number | null {
  const target = karts[kart];
  if (!target?.racing || target.gone) return null;
  let soonest: number | null = null;
  for (const thing of state.things) {
    if (thing.kind !== 'gull' || thing.target !== kart) continue;
    const ahead = shortWay(target.along - thingAlong(thing, state.clock, rules), rules.length);
    const closing = rules.items.gull.speed - target.speed;
    if (ahead < 0 || closing <= 0) continue;
    const seconds = ahead / closing;
    if (seconds >= (thing.bornAt + rules.steps.gull - state.clock) * rules.dt) continue;
    if (soonest === null || seconds < soonest) soonest = seconds;
  }
  return soonest;
}

/** Mixes a race's items into a fingerprint. */
export function hashItems(hasher: Hasher, state: ItemsState): void {
  hasher.numbers([state.clock, state.karts.length, state.things.length]);
  hasher.numbers(state.boxes.map((box) => box.backAt));
  for (const kart of state.karts) {
    hasher.numbers([itemNumber(kart.held), kart.tookAt, kart.readyAt, kart.robbedAt, kart.usedAt, itemNumber(kart.used), kart.gustUntil, kart.galeUntil, kart.bubbleUntil, kart.hitAt, kart.poppedAt, kart.safeUntil, kart.pressed ? 1 : 0]);
  }
  for (const thing of state.things) hasher.numbers([thing.id, itemNumber(thing.kind), thing.owner, thing.bornAt, thing.along, thing.off, thing.target]);
}

const isThing = (item: ItemKind): item is ThingKind => (THING_KINDS as readonly ItemKind[]).includes(item);

/** How fast a thing goes along the lap, in metres per second. */
const speedOf = (kind: ThingKind, rules: ItemRules): number => (kind === 'coconut' || kind === 'gull' || kind === 'wave' ? rules.items[kind].speed : 0);

const thingAlong = (thing: Thing, clock: number, rules: ItemRules): number =>
  wrap(thing.along + speedOf(thing.kind, rules) * Math.max(0, clock - thing.bornAt) * rules.dt, rules.length);

const wrap = (along: number, length: number): number => ((along % length) + length) % length;

/** A distance along the lap taken the short way round: from minus half the lap to half. */
const shortWay = (metres: number, length: number): number => {
  const ahead = wrap(metres, length);
  return ahead > length / 2 ? ahead - length : ahead;
};
