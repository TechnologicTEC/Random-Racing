import type { GameConfig, PhysicsConfig } from '../config';
import { createHasher } from '../core/hash';
import type { WorldResult } from '../gen/types';
import { createRacer, type Racer, type Skill } from './bot/racer';
import { createField, type CarState, type Field } from './field';
import { gridPoses } from './grid';
import { BOT } from './bot/bot';
import { makeInput, NEUTRAL_INPUT, type InputRecord } from './input';
import { createRacerCare, type RacerCare } from './items/racerCare';
import { createItemUser, type ItemUser } from './items/racerUse';
import { createItemRules, effectOf, hashItems, startItems, stepItems, type ItemRules } from './items/rules';
import { EFFECT, type ItemKart, type ItemKind, type ItemNews, type ItemsState, type KartItems } from './items/types';
import type { Rapier } from './physics/rapier';
import type { Pose } from './start';
import { placesOf, raceMetres } from './places';
import { raceSteps } from './race';

export type { Skill } from './bot/racer';

/** How a race against computer racers is set up (M7.4). */
export interface RacingSetup {
  /** How many racers race the player, 0 to 7. */
  racers: number;
  /** How well they drive. */
  skill: Skill;
  /** The player's place on the grid, from 0 (the front row's middle), held to the last slot; the racers fill the rest in order. */
  yourSlot: number;
  /**
   * The player's kart driven by a racer too, for tests: `true` at the race's skill, a skill at that one (M7.6: a Hard
   * stand-in among Easy racers finishes well ahead, for `npm run perf`'s run-on behind the results).
   */
  standIn?: boolean | Skill;
  /**
   * Which karts are players' (M8.4b: several in an online race), by kart; `[0]` when not given. The race has these and
   * `racers` more: every other kart is a racer, numbered for its spread in kart order. A stand-in drives every player's
   * kart moved here.
   */
  players?: readonly number[];
  /** Which karts are moved from the network (M8.4b, `FieldOptions.remote`), one flag a kart; none when not given. */
  remote?: readonly boolean[];
  /**
   * Each kart's grid slot as the server drew it (M8.4b), one a kart, from 0 (the front row's middle), each slot once.
   * When not given, kart 0 in `yourSlot` and the rest in order.
   */
  grid?: readonly number[];
  /**
   * Race with items (M9.6): boxes on the road and what they give, dealt from this seed (another for each race). Without
   * it there are none, and every step is as it was before M9.
   */
  items?: { seed: number };
}

/** How a kart taken over is set going (`Field.takeOver`). */
export type TakeOver = Parameters<Field['takeOver']>[1];

/** What a kart's record from its own computer says of its items (online, M9.10), and when. */
export interface ItemsTold {
  /** What it holds (`KartRecord.item`), and what acts on it (the `EFFECT` bits). */
  held: ItemKind | null;
  effect: number;
  /** The step of the item clock the record was taken after. */
  clock: number;
}

/** A race against computer racers: the field, kart 0 the player's, and a racer driving each other kart inside the step. */
export interface Racing {
  /** The karts, kart 0 the player's, then the racers in their grid order. */
  field: Field;
  /**
   * Moves the race on one step: the player's kart with `yours` (with a stand-in, its racer's instead), each racer with what
   * it asks for. A kart moved from the network is moved by `field.moveRemote` before the step, and asked nothing.
   *
   * @param clock with items, the step of the item clock this is (`ItemAsk.clock`; online the shared clock's): the
   *   steps taken, this one counted, when not given
   */
  step(yours: InputRecord, clock?: number): void;
  /**
   * Takes over a kart moved from the network (M8.4b, `Field.takeOver`): from then on it is driven here, a racer's kart by
   * its racer (a new host's), a player's by `yours` (your own kart after a reload).
   *
   * A kart that was passing through the others then (`moveRemote`) is away for the items' rules for as long as one put back.
   *
   * @param told with items, what its last record says of them. It keeps what this computer has heard of it, news not yet
   *   stepped included; the record counts where it is newer than all of that, so news that never came (a dropped
   *   connection, or a computer that has just joined) is made up for. What acts on it by its record alone runs for its
   *   whole time from now
   * @param now the step of the item clock now: online the shared clock's, which is further on than `items().clock` on a
   *   computer that has just joined or was held up; `items().clock` when not given
   */
  takeOver(k: number, from: TakeOver, told?: ItemsTold, now?: number): void;
  /**
   * What the newest record of a kart driven elsewhere says of its items: on the next step, once the news heard has been
   * counted, what it holds is put right if the record is newer than all news of it. Nothing for a kart driven here.
   */
  correct(k: number, told: ItemsTold): void;
  /** Whether a kart is no longer in the race (`ItemKart.gone`: its player has left, or gone silent), until said otherwise. */
  gone(k: number, gone: boolean): void;
  /** Each kart's place, kart 0's first, 1 the leader (`placesOf`). */
  places(): number[];
  /** The race's items as they are now (M9.6), never changed afterwards; null in a race without them. */
  items(): ItemsState | null;
  /** What the items go by: the boxes' places, the times in steps; null in a race without them. */
  readonly itemRules: ItemRules | null;
  /** Each kart as the items' rules see it now, for `thingPlace` and `gullArrives`. */
  itemKarts(): ItemKart[];
  /** News from other computers, for the next step. */
  hear(news: readonly ItemNews[]): void;
  /** What has happened to the karts driven here since this was last asked, for the other computers and the sounds. */
  tell(): ItemNews[];
  /**
   * Online: news from `tell` that is settled, as every other computer has it or never needs it. Until then the race can
   * go back on it (`forget`).
   */
  settle(news: readonly ItemNews[]): void;
  /**
   * Online: goes back on news from `tell`, not yet settled, that the others will never hear of (decided for the racers
   * after the room had made another computer the host): the items are as if it had not happened, and all else had.
   */
  forget(news: readonly ItemNews[]): void;
  /** The field's fingerprint; with items, theirs mixed in after it. */
  hash(): string;
  /** Hands the physics engine's memory back. */
  free(): void;
}

/**
 * How long the records of a kart a Parrot brought something may still say its hand is empty (M9.17), in seconds from
 * when this computer heard of it. The robbed kart's computer decides it, so for a moment the robber's own does not know;
 * the server tells all at once, so it does about when this one does. After this a record that says "empty" is believed.
 */
export const LOOT_HEARD = 1;

/** What a Parrot last brought a kart: the step of the robbery, and the step it was heard of here. */
interface Brought {
  at: number;
  heard: number;
}

/** The player's kart alone, as in M7. */
const KART_0: readonly number[] = [0];
/** The most karts in a race: a grid of 8 (M7.3). */
const MOST_KARTS = 8;

/** Where each racer's pace sits in the spread, racer 1's first: spread out, so neighbours on the grid differ. */
const SPREAD_ORDER = [0.5, 1, 0, 0.75, 0.25, 0.875, 0.125];

/**
 * Racer `racer`'s own spread (M7.4b, from 1): its skill's pace is multiplied by this, from `1 - racers.spread / 2` to
 * `1 + racers.spread / 2`, each of the seven its own. A stand-in for the player has none.
 */
export function racerSpread(racer: number, cfg: Pick<PhysicsConfig, 'racers'>): number {
  return 1 + cfg.racers.spread * (SPREAD_ORDER[(racer - 1) % SPREAD_ORDER.length]! - 0.5);
}

/** The settings a race against racers reads: the physics, the generator's drift corners the racers slide through, and the items. */
export type RacingConfig = PhysicsConfig & Pick<GameConfig, 'track' | 'items'>;

/**
 * A race against computer racers on an island (M7.4): a 3-lap race of the player's kart and `racers` more on the grid
 * (`gridPoses`), the player in `yourSlot`. Each racer drives the racing lane (`racers.lanes`) nearest its grid slot. Racers are asked
 * what to press inside the step, from the karts' states as they are before it, so the race is decided by the player's
 * inputs, the island, the config and the setup alone, and is the same on every computer.
 */
export function createRacing(rapier: Rapier, world: WorldResult, cfg: RacingConfig, setup: RacingSetup): Racing {
  const players = setup.players ?? KART_0;
  const most = MOST_KARTS - players.length;
  if (!Number.isInteger(setup.racers) || setup.racers < 0 || setup.racers > most) throw new Error(`A race has 0 to ${most} racers, not ${setup.racers}`);
  const count = setup.racers + players.length;
  const isPlayer = new Array<boolean>(count).fill(false);
  for (const k of players) {
    if (!Number.isInteger(k) || k < 0 || k >= count || isPlayer[k]) throw new Error(`Players' karts are different karts of the ${count}, not ${players.join(', ')}`);
    isPlayer[k] = true;
  }
  if (setup.remote && setup.remote.length !== count) throw new Error(`A race of ${count} karts needs ${count} remote flags`);
  let slots: number[];
  let poses: Pose[];
  if (setup.grid) {
    // The slots the server drew (M8.4b), each kart's own.
    const grid = setup.grid;
    if (grid.length !== count || new Set(grid).size !== count || grid.some((slot) => !Number.isInteger(slot) || slot < 0 || slot >= MOST_KARTS)) {
      throw new Error(`A grid gives each of the ${count} karts its own slot, 0 to ${MOST_KARTS - 1}: not ${grid.join(', ')}`);
    }
    slots = [...grid];
    poses = gridPoses(world, cfg, Math.max(...grid) + 1);
  } else {
    poses = gridPoses(world, cfg, count);
    const yourSlot = Math.min(Math.max(0, Math.floor(setup.yourSlot)), count - 1);
    // The player's slot first, then every other slot in order for the racers.
    slots = [yourSlot, ...poses.map((_, slot) => slot).filter((slot) => slot !== yourSlot)];
  }
  const inner = createField(rapier, world, cfg, { starts: slots.map((slot) => poses[slot]!), race: true, ...(setup.remote ? { remote: setup.remote } : {}), climbs: setup.items !== undefined });
  // Each racer's own lane: the racing lane nearest its grid slot's place across the road, the one nearer the middle on a tie.
  const across = cfg.racers.grid.lanes;
  const laneOf = (slot: number): number => {
    const x = across[slot % across.length]!;
    return [...cfg.racers.lanes].sort((a, b) => Math.abs(a - x) - Math.abs(b - x) || Math.abs(a) - Math.abs(b))[0]!;
  };
  const standInSkill = typeof setup.standIn === 'string' ? setup.standIn : setup.skill;
  // A racer for each racer's kart, numbered in kart order for its spread (in M7 kart k is racer k), and with a stand-in
  // one for each player's kart, at pace 1.
  let racer = 0;
  const drivers: (Racer | null)[] = slots.map((slot, k) => {
    if (isPlayer[k]) return setup.standIn ? createRacer(world, cfg, { lane: laneOf(slot), skill: standInSkill, pace: 1 }) : null;
    racer++;
    return createRacer(world, cfg, { lane: laneOf(slot), skill: setup.skill, pace: racerSpread(racer, cfg) });
  });
  // Karts moved from the network are asked nothing, until taken over.
  const remote = slots.map((_, k) => setup.remote?.[k] === true);
  const lapLength = world.track.candidates[world.track.winnerIndex]!.line.length;
  // The karts the items' rules judge here: those driven here. One handed to another computer (`moveRemote`) is not.
  const judged = remote.map((far) => !far);
  /** Whether each kart moved from the network was last told as passing through the others. */
  const passing = remote.map(() => false);
  /** For a kart taken over while passing through the others, the field's step then; -1 for the rest. */
  const passingFrom = remote.map(() => -1);
  const field: Field = {
    ...inner,
    moveRemote(k, motion, passes, race) {
      inner.moveRemote(k, motion, passes, race);
      judged[k] = false;
      passing[k] = passes;
    },
  };
  const itemRules = setup.items ? createItemRules(world, cfg, setup.items.seed) : null;
  let items = itemRules && startItems(itemRules, count);
  const users: (ItemUser | null)[] = drivers.map((driver, k) => (driver && itemRules ? createItemUser(world, itemRules, isPlayer[k] ? standInSkill : setup.skill) : null));
  const cares: (RacerCare | null)[] = drivers.map((driver) => (driver && itemRules ? createRacerCare(world, cfg) : null));
  let heard: ItemNews[] = [];
  let told: ItemNews[] = [];
  const isGone = remote.map(() => false);
  /** What the records of karts driven elsewhere say of their items, for the next step. */
  let corrections: { k: number; told: ItemsTold }[] = [];
  /** What a Parrot last brought each kart, as told here or heard of; null for nothing. */
  const brought: (Brought | null)[] = remote.map(() => null);
  const noteLoot = (news: readonly ItemNews[], clock: number): void => {
    for (const one of news) if (one.type === 'rob' && one.other >= 0 && one.clock >= (brought[one.other]?.at ?? 0)) brought[one.other] = { at: one.clock, heard: clock };
  };
  const lootSteps = Math.round(LOOT_HEARD * cfg.sim.stepsPerSecond);
  const nobody = remote.map(() => false);
  /**
   * In a race with karts moved from the network, what is needed to go back on news told and not settled (`unsettled`): the
   * items before the first of it, and all news counted since, in order. Null and none while all is settled.
   */
  const unsettled = new Set<ItemNews>();
  let before: ItemsState | null = null;
  let since: ItemNews[] = [];
  const settled = (news: readonly ItemNews[]): void => {
    for (const one of news) unsettled.delete(one);
    if (unsettled.size === 0) [before, since] = [null, []];
  };
  const passSteps = Math.round(cfg.racers.passThrough * cfg.sim.stepsPerSecond);
  /** Every kart as the items' rules see it, the button as it was on the last step. */
  const seen = (states: readonly CarState[]): ItemKart[] => {
    const places = placesOf(states, lapLength);
    return states.map((state, k) => ({
      along: state.progress!.along,
      off: state.progress!.off,
      speed: state.speed,
      place: places[k]!,
      metres: raceMetres(state, lapLength),
      racing: state.race!.phase === 'racing',
      away: judged[k] ? isAway(state, passSteps, passingFrom[k]!) : passing[k]!,
      ...(isGone[k] ? { gone: true } : {}),
      press: state.input.item === 1,
    }));
  };
  return {
    field,
    itemRules,
    step(yours, clock) {
      const states = field.states();
      const asked = drivers.map((driver, k) => {
        if (remote[k]) return NEUTRAL_INPUT;
        if (!driver) return yours;
        const wanted = driver(k, states, players);
        return makeInput(cares[k]?.(states[k]!, wanted) ?? wanted);
      });
      if (!itemRules || !items) {
        field.step(asked);
        return;
      }
      const now = items;
      const karts = seen(states);
      const inputs = asked.map((input, k): InputRecord => {
        const user = users[k];
        return user && judged[k] ? { ...input, item: user(k, states[k]!.drift.boostLeft > 0, karts, now) ? 1 : 0 } : input;
      });
      const asking = karts.map((kart, k) => {
        const input = inputs[k]!;
        // R going down puts the kart back on this very step.
        const placed = kart.racing && input.reset === 1 && states[k]!.input.reset === 0;
        return { ...kart, away: kart.away || placed, press: judged[k]! && input.item === 1 };
      });
      const next = stepItems(now, { clock: clock ?? states[0]!.step + 1, karts: asking, judged, heard }, itemRules);
      items = next.state;
      noteLoot([...heard, ...next.told], items.clock);
      for (const { k, told: record } of corrections) {
        // One that has finished has nothing, though the record of that very step may still say so.
        if (!judged[k] && karts[k]!.racing) items = withKart(items, k, corrected(items.karts[k]!, record, brought[k]!, lootSteps));
      }
      corrections = [];
      if (setup.remote && (before || next.told.length)) {
        before ??= now;
        since.push(...heard, ...next.told);
        for (const one of next.told) unsettled.add(one);
      }
      heard = [];
      told.push(...next.told);
      field.step(inputs, next.aids);
    },
    takeOver(k, from, record, now) {
      field.takeOver(k, from);
      remote[k] = false;
      judged[k] = true;
      const states = field.states();
      passingFrom[k] = passing[k] ? states[k]!.step : -1;
      if (itemRules && items && record) {
        const clock = Math.max(items.clock, now ?? items.clock);
        // The kart as it is once the news waiting is counted. The news waits on: the next step counts it for everything.
        const known = heard.length ? stepItems(items, { clock, karts: seen(states), judged: nobody, heard }, itemRules).state.karts[k]! : items.karts[k]!;
        noteLoot(heard, clock);
        items = withKart(items, k, believed(corrected(known, record, brought[k]!, lootSteps), record, clock, itemRules));
      }
    },
    correct(k, record) {
      if (itemRules) corrections.push({ k, told: record });
    },
    gone(k, gone) {
      isGone[k] = gone;
    },
    places: () => placesOf(field.states(), lapLength),
    items: () => items,
    itemKarts: () => seen(field.states()),
    hear(news) {
      if (itemRules) heard.push(...news);
    },
    tell() {
      const news = told;
      told = [];
      return news;
    },
    settle: settled,
    forget(news) {
      if (!itemRules || !items || !before || !news.length) return;
      const gone = new Set(news);
      since = since.filter((one) => !gone.has(one));
      // News alone makes the state (`rules.ts`), so counting the rest again from there gives what the others have.
      items = stepItems(before, { clock: items.clock, karts: seen(field.states()), judged: nobody, heard: since }, itemRules).state;
      settled(news);
    },
    hash() {
      if (!items) return field.hash();
      const hasher = createHasher().text(field.hash());
      hashItems(hasher, items);
      return hasher.digest();
    },
    free: () => field.free(),
  };
}

/**
 * Whether a kart is waiting to be put back (the step that puts it back is the wait's last), or passing through the
 * others since it was, or since it was taken over here while passing (`from`, -1 if not). A kart still inside another
 * when that time is over passes on until it is clear (`Field`); the items count it as back.
 */
function isAway({ respawn, step }: CarState, passSteps: number, from: number): boolean {
  const since = Math.max(respawn.placedAt, from);
  return respawn.waitLeft > 0 || (since >= 0 && step - since < passSteps);
}

const withKart = (items: ItemsState, k: number, kart: KartItems): ItemsState => ({ ...items, karts: items.karts.map((own, i) => (i === k ? kart : own)) });

/**
 * A kart's items with what it holds put right by its record, if that is newer than all news of its boxes and items, a
 * robbery included (`Racing.correct`). A computer sends its news ahead of the record that shows it, so a newer record
 * that says otherwise means news that never came. The record's own step stands in for the news', and an item known only
 * so counts as landed.
 *
 * What a Parrot brought (`loot`) is the one thing a kart's own computer may be the last to hear of: a record that says
 * "empty" is passed over for `lootSteps`. After that it is as if the item had never come, so that the same robbery told
 * again puts it back just as it was.
 */
function corrected(kart: KartItems, { held, clock }: ItemsTold, loot: Brought | null, lootSteps: number): KartItems {
  if (held === kart.held || clock < Math.max(kart.tookAt, kart.usedAt, kart.robbedAt)) return kart;
  if (held !== null) return { ...kart, held, tookAt: clock, readyAt: clock };
  if (loot?.at !== kart.tookAt) return { ...kart, held, usedAt: clock };
  return clock <= loot.heard + lootSteps ? kart : { ...kart, held, tookAt: kart.tookAt - 1 };
}

/**
 * A kart's items, its hand put right already, with what acts on it as its last record has that, `now` the step it is
 * taken over at (`Racing.takeOver`). A robbery changes nothing of that, so one newer than the record does not count.
 */
function believed(kart: KartItems, told: ItemsTold, now: number, rules: ItemRules): KartItems {
  const next = { ...kart };
  if (told.clock < Math.max(kart.usedAt, kart.hitAt, kart.poppedAt)) return next;
  const { steps } = rules;
  const known = effectOf(kart, told.clock, rules);
  const begun = told.effect & ~known;
  const over = known & ~told.effect;
  if (begun & EFFECT.gale) next.galeUntil = now + steps.gale;
  if (begun & EFFECT.gust) next.gustUntil = now + steps.gust;
  if (begun & EFFECT.bubble) next.bubbleUntil = now + steps.bubble;
  if (begun & EFFECT.spun) [next.hitAt, next.safeUntil] = [now, now + steps.spin + steps.safe];
  // Only a hit ends a Gust early, and only a pop a Bubble.
  if (over & EFFECT.gust) next.gustUntil = -1;
  if (over & EFFECT.bubble) [next.bubbleUntil, next.poppedAt] = [-1, told.clock];
  return next;
}

/** How a race against racers ended (`raceToFinish`). */
export interface RacingResult {
  /** The field's fingerprint at the end. */
  hash: string;
  /** Steps taken, the countdown's included. */
  steps: number;
  /** Each kart's race time in steps, kart 0's first; null for one that did not finish. */
  totals: (number | null)[];
  /** Each kart's place at the end. */
  places: number[];
}

/**
 * Races to the end (M7.4b): until every kart has finished, or for half the bot's limit of a lap (`BOT.lapLimit`) a lap
 * after the countdown, the player's kart given nothing (parked; with a stand-in, driven by its racer). The same in every
 * runtime: the browser test of one race of 8 everywhere (`seedCircuit.racingFor`) and the parked player's test use it.
 */
export function raceToFinish(rapier: Rapier, world: WorldResult, cfg: RacingConfig, setup: RacingSetup): RacingResult {
  const racing = createRacing(rapier, world, cfg, setup);
  const limit = raceSteps(cfg.sim.race, cfg.sim.stepsPerSecond).countdown + cfg.sim.race.laps * (BOT.lapLimit / 2) * cfg.sim.stepsPerSecond;
  let steps = 0;
  const parked = setup.players ?? KART_0;
  const done = (): boolean => racing.field.states().every((state, k) => state.race!.phase === 'finished' || (parked.includes(k) && !setup.standIn));
  while (steps < limit && !done()) {
    racing.step(NEUTRAL_INPUT);
    steps++;
  }
  const result = {
    hash: racing.hash(),
    steps,
    totals: racing.field.states().map((state) => (state.race!.phase === 'finished' ? state.race!.total : null)),
    places: racing.places(),
  };
  racing.free();
  return result;
}
