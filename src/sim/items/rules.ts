import type { GameConfig } from '../../config';
import type { Hasher } from '../../core/hash';
import { clamp, smoothstep } from '../../core/scalar';
import { bandOf, dealItem } from './deal';
import type { RoadWorld } from './road';
import { robTarget } from './rob';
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
  /** What a box gave cannot be used before this. */
  roll: number;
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
  /** A Crab cannot hit its owner before `crabArm`. */
  crabArm: number;
  crab: number;
  conch: number;
  /** A Parrot is at its target after `flight`, and gone after `parrot`: its flight, and the wait for word of what it found. */
  flight: number;
  parrot: number;
  wave: number;
  /** A Wave does not hit a kart whose Bubble took a hit within this: it is still going by. */
  passing: number;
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

/**
 * How long a Wave may take to go by a kart, in seconds: over twice what one at top speed needs. A state says when a
 * Bubble last popped but not on what, so within this a Wave spares the kart, whatever took the Bubble.
 */
const PASSING = 0.5;

export function createItemRules(world: RowsWorld & RoadWorld, cfg: Pick<GameConfig, 'items' | 'sim'>, seed: number): ItemRules {
  const { items } = cfg;
  const steps = (seconds: number): number => Math.round(seconds * cfg.sim.stepsPerSecond);
  const { line } = world.track.candidates[world.track.winnerIndex]!;
  return {
    boxes: placeBoxes(world, cfg),
    steps: {
      back: steps(items.back),
      roll: steps(items.roll),
      gust: steps(items.gust.time),
      gale: steps(items.gale.time),
      settle: steps(items.gale.settle.time),
      bubble: steps(items.bubble.time),
      arm: steps(items.seaweed.arm),
      seaweed: steps(items.seaweed.time),
      coconut: steps(items.coconut.time),
      gull: steps(items.gull.time),
      crabArm: steps(items.crab.arm),
      crab: steps(items.crab.time),
      conch: steps(items.conch.time),
      flight: steps(items.parrot.time),
      parrot: steps(items.parrot.time + items.parrot.wait),
      wave: steps(items.wave.time),
      passing: steps(PASSING),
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
 * the things that meet them. An item is used before a box is reached, so one hand serves for both on one step, and before
 * a Parrot comes for it. A clock that stands still or is put back takes no time: only the news counts, and the state's
 * clock stays.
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
      // A press while spun out is lost, as one before "go" is: a hit costs its whole second. So is one while the item rolls.
      const free = racing && !gone && !(effectOf(kart, clock, rules) & EFFECT.spun);
      if (judged[k] && free && press && !kart.pressed && usable(kart, clock)) {
        const news = useOf(k, kart.held!, next, karts, rules);
        if (news) decide(news);
      }
      kart.pressed = press;
    });
    next.karts.forEach((kart, k) => {
      const at = karts[k]!;
      if (!judged[k] || !at.racing || at.gone || at.away || kart.held !== null) return;
      // Its hand is kept free for what its Parrot brings.
      if (next.things.some((thing) => thing.kind === 'parrot' && thing.owner === k)) return;
      const box = rules.boxes.findIndex((spot, b) => standsAt(next.boxes[b]!.backAt, clock, rules) && reachesBox(at, spot, clock - from, rules));
      if (box < 0) return;
      // Its place, the leader and the number racing are those of the karts still in the race.
      const still = karts.filter((other) => !other.gone).sort((a, b) => a.place - b.place);
      const item = dealItem(rules.seed, k, box, clock, bandOf(still.indexOf(at) + 1, still.length, rules), still[0]!.metres - at.metres, rules, kart.used);
      decide({ type: 'take', kart: k, clock, item, id: box, along: 0, off: 0, other: -1 });
    });
  }
  const blasts = next.things.filter((thing) => thing.kind === 'conch' && judged[thing.owner]);
  for (const thing of [...next.things]) {
    // A thing first heard of just now has been on its way since it was let go: it is judged from then.
    const since = before.has(thing) || jumped ? Math.max(from, thing.bornAt) : thing.bornAt;
    // A Conch clears what is in its blast before that can meet its owner. What meets another kart on this step does.
    const clearers = goesOn(thing.kind) ? [] : blasts.map((blast) => blast.owner).filter((owner) => blasted(thingPlace(thing, clock, karts, rules), karts[owner]!, 0, rules) !== null);
    const met = meetings(thing, since, next, ask, clearers, rules);
    met.forEach(decide);
    if (met.length === 0 && clearers.length > 0) decide({ type: 'block', kart: clearers[0]!, clock, item: thing.kind, id: thing.id, along: 0, off: 0, other: thing.owner });
  }

  const struck = new Set(told.filter((news) => news.type === 'hit').map((news) => news.kart));
  return { state: next, told, aids: next.karts.map((kart, k) => (judged[k] ? aidOf(kart, clock, struck.has(k), rules) : null)) };
}

/** Whether a kart holds an item it can use now: not one still rolling, nor one that news dated ahead of this clock brought it. */
function usable({ held, readyAt, tookAt }: KartItems, clock: number): boolean {
  return held !== null && clock >= readyAt && clock > tookAt;
}

/** The news of a kart using its item; null for a Parrot with nobody to rob, which is kept. */
function useOf(k: number, item: ItemKind, { clock, karts: held }: ItemsState, karts: readonly ItemKart[], rules: ItemRules): ItemNews | null {
  const at = karts[k]!;
  const target = item === 'gull' ? nextAhead(at, karts) : item === 'parrot' ? robTarget(k, karts, held, clock) : -1;
  if (item === 'parrot' && target < 0) return null;
  const along = wrap(item === 'seaweed' || item === 'crab' ? at.along - rules.items[item].drop : at.along, rules.length);
  // Rounded as the message carries them, so a thing is in exactly the same place on every computer.
  const start = isThing(item) ? { id: clock & 0xffff, along: Math.fround(along), off: Math.fround(startOff(item, at.off, along, rules)) } : { id: 0, along: 0, off: 0 };
  return { type: 'use', kart: k, clock, item, ...start, other: target };
}

/**
 * How far across a thing starts, its kart at `off`. Seaweed, a coconut and a crab are held to the road, for a kart beside
 * it, a crab inside where it turns; a Wave is the road's whole width; the rest start where the kart is.
 */
function startOff(kind: ThingKind, off: number, along: number, rules: ItemRules): number {
  if (kind === 'wave') return 0;
  if (kind === 'crab') return clamp(off, -turnsAt(along, rules), turnsAt(along, rules));
  const half = halfAt(along, rules);
  return kind === 'seaweed' || kind === 'coconut' ? clamp(off, -half, half) : off;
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
 * What comes of a thing meeting the karts judged here between step `since` and now; empty if it meets none. `clearers`
 * are the karts whose Conch clears it on this step, so it does not meet them.
 *
 * Seaweed, crabs and coconuts hit the first kart they reach, but pass one that nothing can hit and stay. A gull has its
 * target alone: reaching it is the end of the gull, whatever comes of it, but a target that has finished, or gone from
 * the race, lets it fly on. A Conch's blast and a Wave hit every kart they reach, each once, and go on. A Bubble takes
 * the hit.
 */
function meetings(thing: Thing, since: number, state: ItemsState, ask: ItemAsk, clearers: readonly number[], rules: ItemRules): ItemNews[] {
  const { karts, judged } = ask;
  const { clock } = state;
  if (thing.kind === 'parrot') return clearers.includes(thing.target) ? [] : robbery(thing, state, ask, rules);
  const gull = thing.kind === 'gull';
  const lies = thing.kind === 'seaweed' || thing.kind === 'crab';
  const arm = thing.kind === 'crab' ? rules.steps.crabArm : rules.steps.arm;
  let met: number[] = [];
  let soonest = Infinity;
  for (const [k, kart] of karts.entries()) {
    const items = state.karts[k]!;
    if (!judged[k] || !kart.racing || kart.gone || clearers.includes(k)) continue;
    if (gull ? k !== thing.target : k === thing.owner && !lies) continue;
    if (!gull && (kart.away || shielded(items, clock))) continue;
    if (goesOn(thing.kind) && spared(thing, items, clock, rules)) continue;
    const start = k === thing.owner ? Math.max(since, thing.bornAt + arm) : since;
    if (start >= clock) continue;
    const at = reaches(thing, kart, start, clock, karts, rules);
    if (at === null) continue;
    if (goesOn(thing.kind)) met.push(k);
    else if (at < soonest) [met, soonest] = [[k], at];
  }
  return met.map((k) => {
    const items = state.karts[k]!;
    // What nothing can hit needs no Bubble, and keeps it.
    const type = karts[k]!.away || shielded(items, clock) ? 'block' : clock < items.bubbleUntil ? 'pop' : 'hit';
    return { type, kart: k, clock, item: thing.kind, id: thing.id, along: 0, off: 0, other: thing.owner };
  });
}

/**
 * When a thing first reached a kart between step `start` and now, as a step of the clock, so karts judged from different
 * steps compare; null if it did not. Where the kart was at `start` is worked back from its speed: the rules are told only
 * where it is.
 */
function reaches(thing: Thing, kart: ItemKart, start: number, clock: number, karts: readonly ItemKart[], rules: ItemRules): number | null {
  const time = (clock - start) * rules.dt;
  /** From when the kart is `low` to `high` metres ahead of the thing. */
  const comes = (low: number, high: number): number | null =>
    entered(shortWay(kart.along - thingAlong(thing, clock, rules), rules.length), (kart.speed - speedOf(thing.kind, rules)) * time, low, high);
  let when: number | null = null;
  switch (thing.kind) {
    case 'seaweed':
    case 'coconut': {
      const { reach } = rules.items[thing.kind];
      if (Math.abs(kart.off - thing.off) <= reach) when = comes(-reach, reach);
      break;
    }
    case 'gull':
      // It strikes as it comes level; a step of its flight past that makes up for what the kart's speed does not say.
      when = comes(-rules.items.gull.speed * rules.dt, 0);
      break;
    case 'wave':
      if (onRoad(kart, rules)) when = comes(-rules.items.wave.reach, rules.items.wave.reach);
      break;
    case 'conch':
      when = blasted(kart, karts[thing.owner]!, (kart.speed - karts[thing.owner]!.speed) * time, rules);
      break;
    case 'crab':
      return crabReaches(thing, kart, start, clock, rules);
    case 'parrot':
      return null;
  }
  return when === null ? null : start + when * (clock - start);
}

/**
 * When something came into a Conch's blast, as `entered` says it: `place` now, its way along from the kart that blew it
 * having changed by `change`. The blast is round that kart, wherever it goes.
 */
function blasted(place: { along: number; off: number }, owner: ItemKart, change: number, rules: ItemRules): number | null {
  const across = place.off - owner.off;
  const { radius } = rules.items.conch;
  if (Math.abs(across) > radius) return null;
  const most = Math.sqrt(radius * radius - across * across);
  return entered(shortWay(place.along - owner.along, rules.length), change, -most, most);
}

/** As `reaches`, for a Crab: it goes across while the kart goes by, so each step asks for both ways at the same moment. */
function crabReaches(thing: Thing, kart: ItemKart, start: number, clock: number, rules: ItemRules): number | null {
  const { reach } = rules.items.crab;
  const ahead = shortWay(kart.along - thing.along, rules.length);
  const moved = kart.speed * rules.dt;
  for (let step = start + 1; step <= clock; step++) {
    const along = inside(ahead - moved * (clock - step), moved, -reach, reach);
    if (!along) continue;
    const off = crabOff(thing, step, rules);
    const across = inside(kart.off - off, crabOff(thing, step - 1, rules) - off, -reach, reach);
    if (across && Math.max(along[0], across[0]) <= Math.min(along[1], across[1])) return step - 1 + Math.max(along[0], across[0]);
  }
  return null;
}

/**
 * What a Parrot found, once it is at its target, on the computer that drives that: the item it takes (`rob`), or that
 * there was none to take (`block`). It is no hit, so nothing that stops one stops it. An owner that has finished or gone
 * has no use for the item, and its target keeps it.
 */
function robbery(thing: Thing, state: ItemsState, { karts, judged }: ItemAsk, rules: ItemRules): ItemNews[] {
  const { clock } = state;
  const [target, owner] = [karts[thing.target], karts[thing.owner]];
  if (!target || !owner || !judged[thing.target] || clock < thing.bornAt + rules.steps.flight) return [];
  const items = state.karts[thing.target]!;
  const racing = target.racing && !target.gone && owner.racing && !owner.gone;
  const loot = racing && usable(items, clock) && items.held !== 'parrot' ? items.held : null;
  return [{ type: loot ? 'rob' : 'block', kart: thing.target, clock, item: loot ?? 'parrot', id: thing.id, along: 0, off: 0, other: thing.owner }];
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

/** As `entered`, but from when to when; for the last stretch, the same looked at backwards. */
function inside(now: number, change: number, low: number, high: number): [number, number] | null {
  const first = entered(now, change, low, high);
  const last = entered(now - change, -change, low, high);
  return first === null || last === null ? null : [first, 1 - last];
}

/** Whether nothing can hit a kart: in a Gale, or safe after a hit. */
function shielded(kart: KartItems, clock: number): boolean {
  return clock < kart.galeUntil || clock < kart.safeUntil;
}

/**
 * Whether a kart's Bubble has just taken the hit of a blast or a Wave that goes on, which does not hit it again. One hit
 * without a Bubble is safe for longer than either lasts beside it.
 */
function spared(thing: Thing, { poppedAt }: KartItems, clock: number, rules: ItemRules): boolean {
  return poppedAt >= thing.bornAt && (thing.kind === 'conch' || clock - poppedAt < rules.steps.passing);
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
      takes(kart, item, clock, clock + steps.roll);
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
      // A kart takes nothing while its Parrot is out, so one that has since is heard of again, or late: it is over.
      const over = item === 'parrot' && kart.tookAt > clock;
      const target = item === 'gull' || item === 'parrot' ? news.other : -1;
      if (isThing(item) && !again && !over) addThing(state, { id: news.id, kind: item, owner: news.kart, bornAt: clock, along: news.along, off: news.off, target }, rules);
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
    case 'rob': {
      removeThing(state, news);
      kart.robbedAt = Math.max(kart.robbedAt, clock);
      if (kart.tookAt < clock) kart.held = null;
      // Its new owner may have taken a box since the Parrot was given up; on the same step the box counts, on every computer.
      const owner = state.karts[news.other];
      if (owner && clock > owner.tookAt) takes(owner, item, clock, clock);
      return;
    }
  }
}

/** Puts an item in a kart's hand, unless it has used or lost one since. On one step an item is used, or stolen, before another is taken. */
function takes(kart: KartItems, item: ItemKind, clock: number, readyAt: number): void {
  kart.tookAt = clock;
  kart.readyAt = readyAt;
  if (clock >= kart.usedAt && clock >= kart.robbedAt) kart.held = item;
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

/** Takes away the thing that a hit, a pop, a block or a rob names, but for a blast or a Wave: those go on. */
function removeThing(state: ItemsState, { id, other }: ItemNews): void {
  state.things = state.things.filter((thing) => thing.owner !== other || thing.id !== id || goesOn(thing.kind));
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
 * Where a thing is at a step: for judging and for drawing. All but a blast and a parrot go along by their launch and the
 * clock alone, so they are in the same place on every computer. Seaweed lies still, a coconut keeps its lane, a crab goes
 * from edge to edge and a Wave has the whole road. A gull eases across to its target, the whole way there as it arrives,
 * by the share of the way to it that it has flown. A blast is at its owner, and a parrot on its way from its owner to its
 * target, and there once its flight is over.
 */
export function thingPlace(thing: Thing, clock: number, karts: readonly ItemKart[], rules: ItemRules): { along: number; off: number } {
  const along = thingAlong(thing, clock, rules);
  const owner = karts[thing.owner] ?? thing;
  const target = karts[thing.target];
  switch (thing.kind) {
    case 'seaweed':
    case 'coconut':
      return { along, off: thing.off };
    case 'crab':
      return { along, off: crabOff(thing, clock, rules) };
    case 'wave':
      return { along, off: 0 };
    case 'conch':
      return { along: owner.along, off: owner.off };
    case 'gull': {
      if (!target) return { along, off: thing.off };
      const flown = speedOf(thing.kind, rules) * Math.max(0, clock - thing.bornAt) * rules.dt;
      const left = Math.abs(shortWay(target.along - along, rules.length));
      const share = flown > 0 ? smoothstep(0, 1, flown / (flown + left)) : 0;
      return { along, off: thing.off + (target.off - thing.off) * share };
    }
    case 'parrot': {
      if (!target) return { along: owner.along, off: owner.off };
      const share = smoothstep(0, 1, (clock - thing.bornAt) / rules.steps.flight);
      return { along: wrap(owner.along + shortWay(target.along - owner.along, rules.length) * share, rules.length), off: owner.off + (target.off - owner.off) * share };
    }
  }
}

/**
 * How far across a Crab is at a step: from where it was left towards the edge further off, then from edge to edge, turning
 * `edge` short of each. By plain sums from its launch, so the same in every browser.
 */
function crabOff(thing: Thing, clock: number, rules: ItemRules): number {
  const end = turnsAt(thing.along, rules);
  if (end === 0) return 0;
  const from = clamp(thing.off, -end, end);
  // Its way there and back is 4 `end` long, counted from the left turn: out to the right one for the first half, back for the second.
  const begun = from > 0 ? 3 * end - from : from + end;
  const gone = (begun + rules.items.crab.speed * Math.max(0, clock - thing.bornAt) * rules.dt) % (4 * end);
  return gone <= 2 * end ? gone - end : 3 * end - gone;
}

/**
 * How long until a gull reaches a kart, in seconds at the speeds they have now, for the warning and the racers; the
 * soonest of several, and null when none is coming or none will get there in its time.
 */
export function gullArrives(state: ItemsState, kart: number, karts: readonly ItemKart[], rules: ItemRules): number | null {
  return arrives('gull', 0, (thing) => thing.target === kart, state, karts[kart], rules);
}

/** The same for a Wave's crest (M9.14): null too for the kart that sent it, and for one off the road, which it misses. */
export function waveArrives(state: ItemsState, kart: number, karts: readonly ItemKart[], rules: ItemRules): number | null {
  const at = karts[kart];
  return at && onRoad(at, rules) ? arrives('wave', rules.items.wave.reach, (thing) => thing.owner !== kart, state, at, rules) : null;
}

/** How long until the soonest thing of a kind that is `coming` is within `reach` of a kart; null when none will be in its time. */
function arrives(kind: 'gull' | 'wave', reach: number, coming: (thing: Thing) => boolean, state: ItemsState, at: ItemKart | undefined, rules: ItemRules): number | null {
  if (!at?.racing || at.gone) return null;
  let soonest: number | null = null;
  for (const thing of state.things) {
    if (thing.kind !== kind || !coming(thing)) continue;
    const ahead = shortWay(at.along - thingAlong(thing, state.clock, rules), rules.length) - reach;
    const closing = rules.items[kind].speed - at.speed;
    if (ahead < 0 || closing <= 0) continue;
    const seconds = ahead / closing;
    if (seconds >= (thing.bornAt + rules.steps[kind] - state.clock) * rules.dt) continue;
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

/** Whether a thing is not used up by the karts it hits: a Conch's blast and a Wave. */
const goesOn = (kind: ThingKind): boolean => kind === 'conch' || kind === 'wave';

/** Half the road's width at a place on the lap, how far from its middle a Crab turns there, and whether a kart is on it. */
const halfAt = (along: number, rules: ItemRules): number => rules.half[Math.floor(along / rules.spacing) % rules.half.length]!;
const turnsAt = (along: number, rules: ItemRules): number => Math.max(0, halfAt(along, rules) - rules.items.crab.edge);
const onRoad = (kart: ItemKart, rules: ItemRules): boolean => Math.abs(kart.off) <= halfAt(kart.along, rules);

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
