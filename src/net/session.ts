/**
 * One computer's side of an online race (M8.6a), without the page: the field of every kart in the race, stepped on the
 * shared clock; your kart (and the racers, on the host's computer) sent every `online.sendEvery` steps; everyone else's
 * karts put in the field from what they send; the places worked out from everyone's latest records; the racers taken
 * over when this computer is made host, and let go when another is.
 *
 * **The karts.** Kart k of the field is the race's k-th slot in slot order (`slots`; slot k + 1 when the race's karts are
 * slots 1 to n). The host's computer drives its own kart and the racers (`createRacing`, M7's racers, with the other
 * players' karts remote); every other computer drives its own kart alone, every other kart remote. A remote kart is moved
 * each step to where its smoother puts it at the end of that step (`Smoother.ahead`), with the race its computer sent;
 * one silent past `online.fadeAfter` passes through (it is no longer drawn).
 *
 * **The time.** The field's step 0 is the start of the countdown, `startAt` less the countdown, on the shared clock; a
 * step's record is stamped with its own time on that clock. Each frame steps the field to the shared clock's now, at
 * most `sim.maxStepsPerFrame` steps; when it is further behind than that (a hidden tab, a hitch), the rest is skipped:
 * every kart driven here is held where it was and its race's time runs on (Claude's call, "times are on the shared
 * clock"). A session started late (a reloaded page, or one made after the countdown began) takes its kart over from the
 * server's last record of it (`rejoin`), or from its grid place with nothing recorded yet, its race's clock the shared
 * one. The race times it sends and shows are on the shared clock: each kart driven here keeps how far its race's own
 * clock is behind the shared one (`shift`), and the steps skipped in its lap and sector so far and in each lap and
 * sector it has finished, so lap and sector times count the skipped time as the total does.
 *
 * **The referee.** Places during the race come from every kart's latest record, your own the last one sent, so every
 * computer works them out from the same numbers. The final results are the server's (`results`), read from the records.
 *
 * **The items** (M9.10), in a race the host chose with them: the rules run here beside the field (`createRacing`), their
 * clock the shared clock's step, their seed the race's `startAt`, so every computer deals alike. Only the karts driven
 * here are judged here; what happens to them goes to the others as events, one message at most with each message of
 * karts and ahead of it, and theirs are counted on the next step. What a kart holds and what acts on it go in its record
 * too: they put right what the news lost in a dropped connection would have said, and a racer taken over goes on with
 * them. A kart whose player has left, or that has gone silent, counts for nothing (`goneNow`).
 * News is kept until a ping sent after it is answered: the server had it by then. What a broken connection lost is sent
 * again when the link is open, ahead of the first records, and news heard twice counts once. The room takes news of the
 * racers from its host alone, so a computer that is host no longer goes back on what it had decided for them and never
 * knew to be taken (`forgetLost`).
 * A Parrot's robbery (M9.17) is decided where the robbed kart is driven, and is the one piece of news that fills another
 * computer's hand. Should the robber's records still say "empty" a second later, it never heard: it is told again
 * (`tellLoot`). One that nobody could be told of in time is gone back on, so the item is not lost.
 *
 * Pure: the time comes in as arguments (the page's own clock, turned into the shared one by the `Clock`).
 */
import type { GameConfig } from '../config';
import type { WorldResult } from '../gen/types';
import type { Skill } from '../sim/bot/racer';
import type { CarState, RaceTakeover } from '../sim/field';
import { NEUTRAL_INPUT, type InputRecord } from '../sim/input';
import type { BodyMotion } from '../sim/physics/carBody';
import type { Rapier } from '../sim/physics/rapier';
import { placesOf, type PlaceInput } from '../sim/places';
import { raceSteps, type RaceState } from '../sim/race';
import { effectOf, type ItemRules } from '../sim/items/rules';
import { itemNumber, itemOf, type ItemKart, type ItemNews, type ItemsState } from '../sim/items/types';
import { createRacing, LOOT_HEARD, type ItemsTold, type RacingConfig } from '../sim/racers';
import { createClock } from './clock';
import { packKarts, unpackBinary } from './protocol';
import { createSmoother, type AdaptiveSmoother } from './smooth';
import type { Clock, DrawnKart, EventRecord, KartRecord, Link, RaceView, ResultLine, RoomView } from './types';

/** What a session reads of the config: the race's physics and racers, and `config.online`. */
export type SessionConfig = RacingConfig & Pick<GameConfig, 'online'>;

/** Who this computer is in the race, and how it starts. */
export interface SessionStart {
  /** Your room slot. Not one of the race's players (none of its karts, or a racer's given to a late joiner): you watch, every kart remote. */
  slot: number;
  /**
   * Whether the room has you watching this race (your `status` in it): you came too late. Your slot alone does not say
   * so: with all eight held, a late joiner is given that of a player who left (M9.17). Not watching when not given.
   */
  watching?: boolean;
  /** Whether you are the host as the race starts (the room's `host`); the session follows `host` and `room` messages after. */
  host: boolean;
  /** The race, from `go` (or the welcome of a page come back mid-race). */
  race: RaceView;
  /**
   * The shared clock, already fed with pongs (the page makes it with the link, so it has settled before "go"). Without
   * one the session makes its own and feeds it the pongs it hears.
   */
  clock?: Clock;
  /** Your kart's last record, from the welcome of a page come back mid-race: your kart is taken over from it. */
  rejoin?: KartRecord;
  /** Your kart driven by a racer (tests; `npm run perf`): `true` at the race's skill, or at the skill given. */
  standIn?: boolean | Skill;
}

/** One computer's side of an online race. */
export interface Session {
  /** The race as the server set it going. */
  readonly race: RaceView;
  /** The room slot of each kart of the field, in field order (slot order). */
  readonly slots: readonly number[];
  /** Your kart's place in the field (`slots`), or -1 while watching. */
  readonly yours: number;
  /** The shared clock the session steps by. */
  readonly clock: Clock;
  /** Whether this computer runs the racers now. */
  readonly host: boolean;
  /** Whether you are out of the race: back after `online.rejoinWithin`, given another slot. Your kart is no longer sent. */
  readonly left: boolean;
  /** The server's results, once sent; null until then. */
  readonly results: ResultLine[] | null;
  /** When the race ends whatever happens (60 s after the first finish), in shared-clock ms; null until then. */
  readonly endsAt: number | null;
  /** The shared clock's time at the page's own time `localNow` (ms). */
  now(localNow: number): number;
  /**
   * Steps the race to the shared clock's now, at most `sim.maxStepsPerFrame` steps, your kart driven by `input`, and
   * sends what is due. Further behind than that, the karts driven here are held and their race time runs on.
   */
  frame(localNow: number, input: InputRecord): void;
  /** Your kart after the last step, its race's times on the shared clock; null while watching. */
  you(): CarState | null;
  /** Every kart after the last step, and before it, in field order (remote karts where they are bumped into). */
  states(): CarState[];
  previous(): CarState[];
  /** How far from `previous` to `states` to draw karts driven here at `localNow` (0 to 1): the page's blend. */
  blend(localNow: number): number;
  /** Whether each kart is driven here (your own, and the racers on the host's computer), in field order. */
  driven(): readonly boolean[];
  /**
   * Every kart but yours as it is drawn at `localNow`: remote ones smoothed, a little behind (`Smoother.drawn`); the
   * racers driven here blended between their last two steps; a kart not heard from yet where it stands.
   */
  kartsToDraw(localNow: number): DrawnKart[];
  /**
   * How far behind the race each kart was drawn by the last `kartsToDraw`, in steps, in field order (M9.11): 0 for one
   * driven here, `Smoother.drawn`'s for the others. What an item does to a kart is drawn at the kart's own moment.
   */
  behind(): number[];
  /** Each kart's place, in field order, 1 the leader: from every kart's latest record (`placesOf`). */
  places(): number[];
  /**
   * The race's items after the last step (M9.10), by kart in field order, never changed afterwards; null in a race
   * without them. Their clock is the shared clock's step. A kart's stamps here are what its look and its sounds go by,
   * your own and everyone else's; what another computer's kart holds and has acting on it is in `kartsToDraw` too.
   */
  items(): ItemsState | null;
  /** What the items go by (the boxes' places, the times in steps), the same for the whole race; null without them. */
  readonly itemRules: ItemRules | null;
  /** Every kart as the items' rules see it after the last step, in field order: for `thingPlace` and `gullArrives`. */
  itemKarts(): ItemKart[];
  /** The kart of a room slot (its place in the field, as `Thing.owner` and `Thing.target` have it; `slots` is the way back); -1 for a slot not in the race. */
  kartOf(slot: number): number;
  /** Hands the physics engine's memory back; the session hears nothing more. */
  free(): void;
}

const STILL = Object.freeze({ x: 0, y: 0, z: 0 });
/** Records kept of each slot for the places: 2 s at 20 a second. */
const HISTORY = 40;
/** A kart whose newest record is older than this (ms) no longer holds back the moment the places are read at. */
const PLACES_SILENT = 1000;

/** News older than this (ms) is not sent: the room refuses any over 10 s old when it arrives (`room.ts`). */
const NEWS_KEPT = 9000;
/** The most events sent in one message and in any one second: the room passes on 40 a second from one connection. */
const NEWS_AT_ONCE = 32;
/** A ping to learn that news has arrived goes out this often (ms) at most: they count towards `online.maxRate`. */
const NEWS_PING = 200;
/** How long news heard is remembered (ms), so the same sent again is known: longer than it could still be sent. */
const HEARD_KEPT = 15_000;

/** A piece of news as it is sent (M9.10): its karts as room slots (`slots`, by kart; 0 for none), its step as the time `timeOf` gives. */
export function eventOf(news: ItemNews, slots: readonly number[], timeOf: (step: number) => number): EventRecord {
  const { type, kart, clock, item, id, along, off, other } = news;
  return { type, slot: slots[kart]!, time: timeOf(clock), item: itemNumber(item), id, along, off, other: slots[other] ?? 0 };
}

/**
 * Starts this computer's side of a race: the field built (every kart on its grid slot), nothing stepped until the
 * countdown begins on the shared clock.
 */
export function createSession(rapier: Rapier, world: WorldResult, cfg: SessionConfig, link: Link, me: SessionStart): Session {
  const race = me.race;
  const sps = cfg.sim.stepsPerSecond;
  const countdown = raceSteps(cfg.sim.race, sps).countdown;
  /** The shared time of the field's step 0: the countdown's start. */
  const zero = race.startAt - (countdown * 1000) / sps;
  const timeOf = (sharedStep: number): number => zero + (sharedStep * 1000) / sps;
  const stepAt = (now: number): number => Math.floor(((now - zero) * sps) / 1000);
  /** The step a record or an event was stamped with (`timeOf`). */
  const stepOf = (time: number): number => Math.round(((time - zero) * sps) / 1000);
  const fadeAfter = cfg.online.fadeAfter * 1000;
  const passSteps = Math.max(1, Math.round(cfg.racers.passThrough * sps));
  const lootSteps = Math.round(LOOT_HEARD * sps);
  const lapLength = world.track.candidates[world.track.winnerIndex]!.line.length;

  const slots = [...race.players, ...race.racers].sort((a, b) => a - b);
  // Only a player of the race has a kart: a late joiner given a racer's slot (none other free) watches, the racer running
  // on, and so does one given a leaver's.
  const yours = !me.watching && race.players.includes(me.slot) ? slots.indexOf(me.slot) : -1;
  const isRacer = slots.map((slot) => race.racers.includes(slot));
  const players = slots.flatMap((slot, k) => (race.players.includes(slot) ? [k] : []));
  const remote = slots.map((_, k) => k !== yours && (!isRacer[k] || !me.host));
  const racing = createRacing(rapier, world, cfg, {
    racers: race.racers.length,
    skill: race.skill,
    yourSlot: 0,
    players,
    remote,
    grid: slots.map((slot) => race.grid[slot - 1]!),
    ...(me.standIn ? { standIn: me.standIn } : {}),
    ...(race.items ? { items: { seed: race.startAt } } : {}),
  });
  const field = racing.field;
  const { itemRules } = racing;

  const ownClock = !me.clock;
  const clock = me.clock ?? createClock();
  const smoothers = new Map<number, AdaptiveSmoother>();
  slots.forEach((slot, k) => {
    if (k !== yours) smoothers.set(slot, createSmoother(cfg.online));
  });
  /** Which karts are driven here now. */
  const driven = remote.map((r) => !r);
  /** For each kart driven here, the shared race clock less its own race's clock (steps). */
  const shift = slots.map(() => 0);
  /**
   * For each kart driven here, the steps skipped (`skip`) in its lap and its sector so far, and in each lap and sector
   * it has finished (in `laps` and `splits` order; none for those finished before it was taken over here).
   */
  const skipped = slots.map(() => ({ lap: 0, sector: 0, laps: [] as number[], splits: [] as number[] }));
  /** For each kart taken over here: passing through the others until this field step (its put-back is not its own). */
  const passUntil = slots.map(() => -1);
  /** The race each remote kart was last told. */
  const told: (RaceTakeover | null)[] = slots.map(() => null);
  /** Each slot's last records, received or sent from here (as the others read them), oldest first: for the places. */
  const history = new Map<number, KartRecord[]>();
  const remember = (record: KartRecord): void => {
    const list = history.get(record.slot) ?? [];
    if (list.length && list[list.length - 1]!.time >= record.time) return;
    history.set(record.slot, list.length >= HISTORY ? [...list.slice(list.length - HISTORY + 1), record] : [...list, record]);
  };

  /** What has happened to the karts driven here and is not sent yet (or is to be sent again), and what is sent but not known to have arrived: `ping`, the ping sent after it, null before that. */
  let unsent: ItemNews[] = [];
  let sent: { news: ItemNews; ping: number | null }[] = [];
  /** How many events went out when, in the last second; and when the last ping for them did, on the page's own clock. */
  let lately: { time: number; count: number }[] = [];
  let pinged = -Infinity;
  let localTime = 0;
  let linkOpen = false;
  /** What has gone out at least once: it may have arrived, though no answer came. */
  const wentOut = new WeakSet<ItemNews>();
  /** Robberies told or heard lately whose robber is not known to have the item, and the step after which its records should show it (M9.17). */
  let loot: { news: ItemNews; by: number }[] = [];
  /** News heard lately, with its time. */
  const heard = new Map<string, number>();
  /** The race's players the room last said are gone or have left, by slot. */
  let away: number[] = [];
  /** From when each kart driven elsewhere was to be heard from (shared-clock ms), while nothing has come. */
  const due = slots.map(() => zero);

  let fieldStep = 0;
  /** The shared steps skipped (and, after a late start, the shared step of field step 0): field step n is shared step n + offset. */
  let offset = 0;
  let begun = false;
  let host = me.host;
  let wantHost = me.host;
  let left = false;
  let freed = false;
  let results: ResultLine[] | null = null;
  let endsAt: number | null = null;
  let after = field.states();
  let before = after;

  const seeRoom = (room: RoomView): void => {
    endsAt = room.endsAt;
    const named = room.players.find((p) => p.host);
    if (named) wantHost = named.slot === me.slot && !left;
    // A slot whose player is not racing: gone, left, or left and taken by a late joiner, who watches.
    if (room.phase === 'racing') away = race.players.filter((slot) => room.players.find((p) => p.slot === slot)?.status !== 'racing');
  };

  link.onMessage((message, receivedAt) => {
    if (freed) return;
    switch (message.type) {
      case 'pong':
        if (ownClock) clock.addPong(message.t, message.server, receivedAt);
        arrived(message.t);
        break;
      case 'host':
        wantHost = message.slot === me.slot && !left;
        break;
      case 'room':
        seeRoom(message.room);
        break;
      case 'welcome':
        // Back after a drop: the same slot carries on; another means you had left, and now watch. So does your own given
        // again to watch from, with all eight held (M9.17): the room would pass on nothing of a kart you drove.
        if (message.slot !== me.slot || (yours >= 0 && message.room.players.find((p) => p.slot === me.slot)?.status === 'watching')) {
          left = true;
          wantHost = false;
        }
        seeRoom(message.room);
        break;
      case 'results':
        results = message.order;
        break;
      default:
        break;
    }
  });

  link.onKarts((records, receivedAt) => {
    if (freed) return;
    const at = clock.now(receivedAt);
    for (const record of records) {
      if (!smoothers.has(record.slot)) continue;
      smoothers.get(record.slot)!.add(record, at);
      remember(record);
    }
  });

  link.onStatus((status) => {
    linkOpen = status.state === 'open';
    // Whatever was on its way may be lost.
    if (!linkOpen) [unsent, sent] = [[...sent.map(({ news }) => news), ...unsent], []];
  });

  /** A ping of ours answered: the news sent before it arrived. That of racers no longer ours to run may have come too late. */
  function arrived(ping: number): void {
    const [there, waiting] = [sent.filter((one) => one.ping === ping), sent.filter((one) => one.ping !== ping)];
    if (!there.length) return;
    const taken = there.filter(({ news }) => news.kart === yours || wantHost);
    sent = [...there.filter((one) => !taken.includes(one)), ...waiting];
    racing.settle(taken.map(({ news }) => news));
  }

  link.onEvents((events, receivedAt) => {
    if (freed || !itemRules) return;
    const at = clock.now(receivedAt);
    for (const [key, time] of heard) if (time < at - HEARD_KEPT) heard.delete(key);
    const fresh = events.filter(({ type, slot, time, id, other }) => {
      // A robbery told again is for whoever missed it, and changes nothing for the rest.
      if (type === 'rob') return true;
      const key = `${type} ${slot} ${time} ${id} ${other}`;
      if (heard.has(key)) return false;
      heard.set(key, time);
      return true;
    });
    const news = fresh.flatMap(({ type, slot, time, item, id, along, off, other }): ItemNews[] => {
      const kart = slots.indexOf(slot);
      const kind = itemOf(item);
      return kart < 0 || kind === null ? [] : [{ type, kart, clock: stepOf(time), item: kind, id, along, off, other: slots.indexOf(other) }];
    });
    racing.hear(news);
    noteLoot(news);
  });

  /** What a kart's record says of its items. */
  const toldBy = (record: KartRecord): ItemsTold => ({ held: itemOf(record.item), effect: record.effect, clock: stepOf(record.time) });

  /**
   * Whether a kart is out of the race for the items at shared time `end`: its player gone or left, or nothing heard of it
   * for `online.fadeAfter` (it is no longer drawn). One that has finished keeps its place in front. Yours once you are out.
   */
  function goneNow(k: number, end: number): boolean {
    if (driven[k]) return k === yours && left;
    if (told[k]?.phase === 'finished') return false;
    const smoother = smoothers.get(slots[k]!);
    const silent = smoother?.latest() ? smoother.silentFor(end) : end - due[k]!;
    return away.includes(slots[k]!) || silent > fadeAfter;
  }

  /** The shared race clock (steps since "go", negative before it) at the field's step now. */
  const raceClock = (): number => fieldStep + offset - countdown;

  /**
   * Takes over kart k (remote in the field now) from `motion` and `race`, its race's clock the shared one; its items as
   * its last `record` has them, at shared step `now`.
   */
  function takeOver(k: number, motion: BodyMotion, kartRace: RaceTakeover, record: KartRecord | null, now: number): void {
    const clockNow = raceClock();
    racing.takeOver(k, { motion, race: kartRace, clock: clockNow }, record ? toldBy(record) : undefined, now);
    const state = field.states()[k]!.race!;
    shift[k] = state.phase === 'finished' ? 0 : state.phase === 'countdown' ? clockNow + state.countdownLeft : clockNow - state.clock;
    // Taken over in the countdown after the shared "go", its own "go" comes that much late: as if skipped in lap 1.
    const late = state.phase === 'countdown' ? shift[k]! : 0;
    skipped[k] = { lap: late, sector: late, laps: state.laps.map(() => 0), splits: state.splits.map(() => 0) };
    driven[k] = true;
    told[k] = null;
  }

  /** A late start: the field's step 0 is now; every kart driven here taken over where it stands, or yours from its record. */
  function lateStart(sharedStep: number): void {
    offset = sharedStep - fieldStep;
    due.fill(timeOf(sharedStep));
    const states = field.states();
    slots.forEach((_, k) => {
      if (!driven[k]) return;
      const record = k === yours ? me.rejoin : undefined;
      const state = states[k]!;
      const motion = still(record ?? state);
      const kartRace: RaceTakeover = record
        ? { ...record.race }
        : { phase: raceClock() < 0 ? 'countdown' : 'racing', started: false, missed: false, laps: 0, next: 0, along: state.progress?.along ?? 0, total: 0 };
      field.moveRemote(k, motion, record !== undefined, kartRace);
      takeOver(k, motion, kartRace, record ?? null, sharedStep);
      if (record) passUntil[k] = fieldStep + passSteps;
    });
    after = field.states();
    before = after;
  }

  /**
   * Made host: the racers taken over where they are here; no longer host: let go to the new host's records. `now` is the
   * shared step the next step follows (further on than the field's while a hitch or a hidden tab is still to be skipped).
   */
  function followHost(now: number): void {
    if (wantHost === host) return;
    host = wantHost;
    const states = field.states();
    slots.forEach((slot, k) => {
      if (!isRacer[k]) return;
      const state = states[k]!;
      if (host && !driven[k]) {
        takeOver(k, motionOf(state), told[k] ?? raceOf(k, state), smoothers.get(slot)?.latest() ?? null, now);
        // What the last host sent is behind us now; whatever the next sends starts afresh.
        smoothers.set(slot, createSmoother(cfg.online));
      } else if (!host && driven[k]) {
        field.moveRemote(k, still(state), false, raceOf(k, state));
        driven[k] = false;
        told[k] = raceOf(k, state);
        due[k] = timeOf(now);
      }
    });
    after = field.states();
  }

  /** Skips `steps` of the field: the karts driven here held, their race's time running on. */
  function skip(steps: number): void {
    offset += steps;
    slots.forEach((_, k) => {
      if (!driven[k] || after[k]!.race?.phase === 'finished') return;
      shift[k]! += steps;
      skipped[k]!.lap += steps;
      skipped[k]!.sector += steps;
    });
  }

  /** The laps and sectors each kart driven here finished on the last step, with the steps skipped in them. */
  function noteFinished(): void {
    slots.forEach((_, k) => {
      const r = after[k]!.race;
      if (!driven[k] || !r) return;
      const s = skipped[k]!;
      while (s.splits.length < r.splits.length) {
        s.splits.push(s.sector);
        s.sector = 0;
      }
      while (s.laps.length < r.laps.length) {
        s.laps.push(s.lap);
        s.lap = 0;
      }
    });
  }

  function stepOnce(input: InputRecord): void {
    const end = timeOf(fieldStep + offset + 1);
    slots.forEach((slot, k) => {
      if (driven[k]) return;
      const smoother = smoothers.get(slot);
      const latest = smoother?.latest();
      if (!smoother || !latest) return;
      const faded = smoother.silentFor(end) > fadeAfter;
      field.moveRemote(k, smoother.ahead(end)!, latest.flags.passing || faded, latest.race);
      told[k] = latest.race;
      if (itemRules) racing.correct(k, toldBy(latest));
    });
    if (itemRules) slots.forEach((_, k) => racing.gone(k, goneNow(k, end)));
    racing.step(yours < 0 || left ? NEUTRAL_INPUT : input, fieldStep + offset + 1);
    const news = racing.tell();
    unsent.push(...news);
    noteLoot(news);
    fieldStep++;
    before = after;
    after = field.states();
    noteFinished();
    if ((fieldStep + offset) % cfg.online.sendEvery === 0) send();
  }

  /** Whether this computer speaks for a kart: your own, and the racers' on the host's. */
  const speaksFor = (k: number): boolean => (k === yours ? !left : host && isRacer[k]!);

  function noteLoot(news: readonly ItemNews[]): void {
    for (const one of news) if (one.type === 'rob' && !loot.some(({ news: known }) => sameRobbery(known, one))) loot.push({ news: one, by: one.clock + lootSteps });
  }

  /**
   * Tells the robbers of karts spoken for here once more what was taken for them, while their own records say they never
   * heard: a line that was down, or a page reloaded, as it was told. It is counted here again too, as by everyone.
   */
  function tellLoot(): void {
    const state = racing.items();
    if (!state) return;
    const now = fieldStep + offset;
    const latestOf = (kart: number): KartRecord | null | undefined => smoothers.get(slots[kart]!)?.latest();
    loot = loot.filter(({ news }) => {
      const kart = state.karts[news.other];
      if (!kart || driven[news.other] || timeOf(news.clock) < timeOf(now) - NEWS_KEPT) return false;
      // It has shown the item, or has used it, or taken another since.
      const record = latestOf(news.other);
      const shown = record && stepOf(record.time) >= news.clock && itemOf(record.item) === news.item;
      return !shown && kart.usedAt <= news.clock && kart.tookAt <= news.clock;
    });
    for (const one of loot) {
      const { news } = one;
      const record = latestOf(news.other);
      if (!speaksFor(news.kart) || !record || stepOf(record.time) <= one.by) continue;
      const again = { ...news };
      wentOut.add(again);
      unsent.push(again);
      racing.hear([again]);
      one.by = now + lootSteps;
    }
  }

  /** Sends the news waiting, the oldest first, as much as the room takes now, and pings after it. */
  function sendNews(): void {
    const time = timeOf(fieldStep + offset);
    const old = unsent.filter((one) => timeOf(one.clock) < time - NEWS_KEPT);
    if (old.length) {
      // A robbery nobody ever heard of never happened: its kart has the item again.
      const undone = old.filter((one) => one.type === 'rob' && !wentOut.has(one));
      racing.forget(undone);
      loot = loot.filter(({ news }) => !undone.includes(news));
      racing.settle(old.filter((one) => !undone.includes(one)));
      unsent = unsent.filter((one) => !old.includes(one));
    }
    lately = lately.filter((one) => one.time > time - 1000);
    const room = NEWS_AT_ONCE - lately.reduce((sum, one) => sum + one.count, 0);
    const going = unsent.slice(0, Math.max(0, room));
    if (going.length) {
      unsent = unsent.slice(going.length);
      lately.push({ time, count: going.length });
      for (const one of going) wentOut.add(one);
      link.sendEvents(going.map((one) => eventOf(one, slots, timeOf)));
      sent.push(...going.map((news) => ({ news, ping: null })));
    }
    if (sent.some((one) => one.ping === null) && localTime - pinged >= NEWS_PING) {
      pinged = localTime;
      link.send({ type: 'ping', t: localTime });
      sent = sent.map((one) => (one.ping === null ? { ...one, ping: localTime } : one));
    }
  }

  /** Goes back on news of karts this computer speaks for no longer, unless it is known to have been taken. */
  function forgetLost(): void {
    const lost = [...sent.map(({ news }) => news), ...unsent].filter(({ kart }) => !speaksFor(kart));
    if (!lost.length) return;
    racing.forget(lost);
    loot = loot.filter(({ news }) => !lost.includes(news));
    sent = sent.filter(({ news }) => speaksFor(news.kart));
    unsent = unsent.filter(({ kart }) => speaksFor(kart));
  }

  /** Your kart, and the racers on the host's computer, sent as one message, after the news of their items as another. */
  function send(): void {
    if (results !== null) {
      // Nothing more is passed on.
      racing.settle([...sent.map(({ news }) => news), ...unsent]);
      [unsent, sent] = [[], []];
      return;
    }
    if (itemRules && linkOpen) {
      tellLoot();
      sendNews();
    }
    const time = timeOf(fieldStep + offset);
    const records: KartRecord[] = [];
    slots.forEach((slot, k) => {
      if (!driven[k] || !speaksFor(k)) return;
      records.push(recordOf(slot, k, after[k]!, time));
    });
    if (!records.length) return;
    link.sendKarts(records);
    // Kept as the others will read them, so places are worked out from the same numbers everywhere.
    const read = unpackBinary(packKarts(records));
    if (read?.kind === 'karts') for (const record of read.records) remember(record);
  }

  function recordOf(slot: number, k: number, state: CarState, time: number): KartRecord {
    const d = state.drift;
    const placed = state.respawn.placedAt;
    return {
      slot,
      time,
      position: { ...state.position },
      rotation: { ...state.rotation },
      velocity: { ...state.velocity },
      spin: { ...state.spin },
      steer: state.input.steer,
      drift: { phase: d.phase, dir: d.dir, tier: d.tier, boostTier: d.boostTier },
      flags: {
        passing: (placed >= 0 && state.step - placed <= passSteps) || state.step <= passUntil[k]!,
        respawning: state.respawn.waitLeft > 0,
      },
      race: raceOf(k, state),
      ...itemsNow(k),
    };
  }

  /** What a kart holds and what acts on it after the last step, as it is sent and drawn. */
  function itemsNow(k: number): Pick<KartRecord, 'item' | 'effect'> {
    const state = racing.items();
    if (!state || !itemRules) return { item: 0, effect: 0 };
    const kart = state.karts[k]!;
    return { item: itemNumber(kart.held), effect: effectOf(kart, state.clock, itemRules) };
  }

  /** A kart's race as it is sent: its time on the shared clock. */
  function raceOf(k: number, state: CarState): RaceTakeover {
    const r = state.race!;
    return {
      phase: r.phase,
      started: r.started,
      missed: r.missed,
      laps: r.laps.length,
      next: r.next,
      along: state.progress?.along ?? 0,
      total: r.phase === 'finished' ? r.total + shift[k]! : 0,
    };
  }

  /**
   * The record each slot's place is read from: every kart at one moment, so computers that hear karts after different
   * delays still compare like with like. The moment is the newest this computer has a record of from every kart still
   * sending (records are stamped on the shared clock at the same steps everywhere); a kart silent for longer than
   * `PLACES_SILENT` (gone, stopped) is read from its last record, and holds no one back.
   */
  function placeRecords(): (KartRecord | null)[] {
    const now = timeOf(fieldStep + offset);
    const lists = slots.map((slot) => history.get(slot) ?? []);
    let moment = Infinity;
    for (const list of lists) {
      const newest = list[list.length - 1];
      if (newest && newest.time >= now - PLACES_SILENT) moment = Math.min(moment, newest.time);
    }
    return lists.map((list) => {
      if (!list.length) return null;
      let i = list.length - 1;
      while (i > 0 && list[i]!.time > moment) i--;
      return list[i]!;
    });
  }

  /** How far the shared clock's now is past the last step, in steps (0 to 1). */
  function blend(localNow: number): number {
    const at = ((clock.now(localNow) - zero) * sps) / 1000 - (fieldStep + offset);
    return Math.min(1, Math.max(0, at));
  }

  /**
   * A state's race times moved onto the shared clock: its clock and total by all the steps skipped; the start of its lap
   * and sector by those skipped before they began, and each finished lap and sector lengthened by those skipped in it.
   */
  function shared(k: number, state: CarState): CarState {
    const r = state.race;
    if (!r) return state;
    const s = shift[k]!;
    const skips = driven[k] ? skipped[k]! : null;
    const within = (list: readonly number[], skippedIn: readonly number[] | undefined): readonly number[] =>
      skippedIn?.length ? list.map((time, i) => time + (skippedIn[i] ?? 0)) : list;
    return {
      ...state,
      race: {
        ...r,
        clock: r.clock + s,
        lapStart: r.lapStart + s - (skips?.lap ?? 0),
        sectorStart: r.sectorStart + s - (skips?.sector ?? 0),
        laps: within(r.laps, skips?.laps),
        splits: within(r.splits, skips?.splits),
        total: r.phase === 'finished' ? r.total + s : r.total,
      },
    };
  }

  return {
    race,
    slots,
    yours,
    clock,
    get host() {
      return host;
    },
    get left() {
      return left;
    },
    get results() {
      return results;
    },
    get endsAt() {
      return endsAt;
    },
    now: (localNow) => clock.now(localNow),
    frame(localNow, input) {
      if (freed) return;
      localTime = localNow;
      const want = stepAt(clock.now(localNow)) - offset;
      if (!begun) {
        begun = true;
        if (want > cfg.sim.maxStepsPerFrame) lateStart(want + offset);
      }
      const behind = stepAt(clock.now(localNow)) - offset - fieldStep;
      followHost(fieldStep + offset + Math.max(0, behind - cfg.sim.maxStepsPerFrame));
      forgetLost();
      if (behind <= 0) return;
      const steps = Math.min(behind, cfg.sim.maxStepsPerFrame);
      if (behind > steps) skip(behind - steps);
      for (let n = 0; n < steps; n++) stepOnce(input);
    },
    you: () => (yours < 0 ? null : shared(yours, after[yours]!)),
    states: () => after.map((state, k) => shared(k, state)),
    previous: () => before.map((state, k) => shared(k, state)),
    blend,
    driven: () => [...driven],
    kartsToDraw(localNow) {
      const now = clock.now(localNow);
      const x = blend(localNow);
      return slots.flatMap((slot, k) => {
        if (k === yours) return [];
        if (!driven[k]) {
          const drawn = smoothers.get(slot)?.drawn(now);
          if (drawn) return [drawn];
        }
        return [{ ...drawnOf(slot, before[k]!, after[k]!, x), ...itemsNow(k) }];
      });
    },
    behind: () => slots.map((slot, k) => (driven[k] || !smoothers.get(slot)?.latest() ? 0 : smoothers.get(slot)!.behind() * sps)),
    places() {
      const records = placeRecords();
      const inputs: PlaceInput[] = slots.map((_, k) => {
        const record = records[k];
        return record ? placeInputOf(record) : { race: null, progress: after[k]!.progress };
      });
      return placesOf(inputs, lapLength);
    },
    items: () => racing.items(),
    itemRules,
    itemKarts: () => racing.itemKarts(),
    kartOf: (slot) => slots.indexOf(slot),
    free() {
      if (freed) return;
      freed = true;
      racing.free();
    },
  };
}

/** Whether two pieces of news tell of the same Parrot's robbery. */
function sameRobbery(a: ItemNews, b: ItemNews): boolean {
  return a.kart === b.kart && a.other === b.other && a.clock === b.clock && a.id === b.id;
}

function motionOf(state: BodyMotion): BodyMotion {
  return { position: { ...state.position }, rotation: { ...state.rotation }, velocity: { ...state.velocity }, spin: { ...state.spin } };
}

/** Where a kart is, at rest. */
function still(state: BodyMotion): BodyMotion {
  return { position: { ...state.position }, rotation: { ...state.rotation }, velocity: { ...STILL }, spin: { ...STILL } };
}

/** A kart driven here as it is drawn: blended between its last two steps, as the page blends its own; its items are the session's to add. */
function drawnOf(slot: number, a: CarState, b: CarState, x: number): Omit<DrawnKart, 'item' | 'effect'> {
  const mix = (p: number, q: number): number => p + (q - p) * x;
  const flip = a.rotation.x * b.rotation.x + a.rotation.y * b.rotation.y + a.rotation.z * b.rotation.z + a.rotation.w * b.rotation.w < 0 ? -1 : 1;
  const q = {
    x: mix(a.rotation.x, flip * b.rotation.x),
    y: mix(a.rotation.y, flip * b.rotation.y),
    z: mix(a.rotation.z, flip * b.rotation.z),
    w: mix(a.rotation.w, flip * b.rotation.w),
  };
  const n = Math.sqrt(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w);
  const d = b.drift;
  return {
    slot,
    position: { x: mix(a.position.x, b.position.x), y: mix(a.position.y, b.position.y), z: mix(a.position.z, b.position.z) },
    rotation: { x: q.x / n, y: q.y / n, z: q.z / n, w: q.w / n },
    velocity: { ...b.velocity },
    spin: { ...b.spin },
    steer: b.input.steer,
    drift: { phase: d.phase, dir: d.dir, tier: d.tier, boostTier: d.boostTier },
    flags: { passing: false, respawning: b.respawn.waitLeft > 0 },
    fade: 1,
  };
}

/** What `placesOf` reads, from a kart's record, as the server reads it (`room.ts`). */
function placeInputOf(record: KartRecord): PlaceInput {
  const kr = record.race;
  const race: RaceState = {
    phase: kr.phase,
    countdownLeft: 0,
    pressedOn: 0,
    startBoost: false,
    clock: 0,
    lap: kr.laps + 1,
    started: kr.started,
    next: kr.next,
    missed: kr.missed,
    lapStart: 0,
    sectorStart: 0,
    laps: new Array<number>(kr.laps).fill(0),
    splits: [],
    total: kr.total,
    finishedSteps: 0,
  };
  return { race, progress: { near: 0, along: kr.along, off: 0, next: 0, passed: 0 } };
}
