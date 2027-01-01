/**
 * M8.9: an online race for `npm run perf`, played in the page with no game server (`fakeroom=1`, with `dev=1` only).
 *
 * The room is the fake relay (`fakeRelay.ts`: `room.ts` run in memory, as the server runs it) on the page's own clock,
 * pumped from the page between frames. Seven friends join it first (slots 1 to 7, the first the host), so the page is
 * slot 8; the host sets the island and no racers, and presses Start once the page has built the island. Their karts
 * come from a race recorded here before the race (`recordRace`: M7.6's race of 8, every kart a Hard racer, the page's
 * kart at the back of the grid): each friend sends the recorded kart on its own grid place, a record every
 * `online.sendEvery` steps from the countdown's start, stamped with its time on the shared clock, as a page sends its
 * kart. Each link is 30 ms ± 10 ms each way, so a friend's kart reaches the page 60 ms ± 20 ms after it was sent.
 *
 * With `items` (M9.10) the race is recorded with them: each friend's records say what its kart holds and what acts on it,
 * and the news of its boxes, items and hits goes out ahead of them, as a page sends it. What the friends' karts did is
 * the recording's: only the page's own kart is judged here. By themselves these racers left the road empty of items nine
 * tenths of the time, so the friends are dealt extra ones as it is recorded (M9.11, `EXTRA_EVERY`), and the page has
 * every kind to draw.
 *
 * The page runs everything else as in a real online race: the lobby followed, the session stepped on the shared clock,
 * the karts smoothed and drawn with their name tags, the places. Its own kart is driven by `standin=` (a racer).
 */
import type { GameConfig } from '../config';
import type { WorldResult } from '../gen/types';
import { roomView } from '../net/room';
import { eventOf } from '../net/session';
import type { KartRecord, RaceView } from '../net/types';
import type { CarState } from '../sim/field';
import { NEUTRAL_INPUT } from '../sim/input';
import { effectOf } from '../sim/items/rules';
import { itemNumber, type ItemKind, type ItemNews } from '../sim/items/types';
import type { Rapier } from '../sim/physics/rapier';
import { raceSteps } from '../sim/race';
import { createRacing, type Racing } from '../sim/racers';
import { createFakeRelay, type FakeLink, type FakeRelay, type LinkConditions } from './fakeRelay';

/** The seven friends, in the order they join (slots 1 to 7; the first is the host). */
export const PERF_NAMES = ['Sam', 'Alex', 'Kiri', 'Mia', 'Tom', 'Ana', 'Lee'] as const;

/** Each link, each way: 30 ms ± 10 ms, so 60 ms ± 20 ms from a friend's page to yours. */
export const PERF_LINK: Required<Pick<LinkConditions, 'delay' | 'jitter'>> = { delay: 30, jitter: 10 };

/**
 * How long the race is recorded after "go" (s): past `npm run perf`'s last frames timed, 55 s after go. Recording holds
 * the page for several seconds in the lobby (in Node, about 9 s on seeds 1, 7 and 8 for 70 s on a busy laptop).
 */
export const PERF_AFTER_GO = 60;

/** The grid the race is recorded on: your kart (kart 0) at the back, the racers in front in order (M7.6's race of 8). */
const RECORDED_GRID = [7, 0, 1, 2, 3, 4, 5, 6];

/**
 * The fake relay's seed: it draws the room's tokens and the grid. With this one, the page (slot 8, the last to join) is
 * drawn the back of the grid, as in M7.6's race of 8, so the chase camera starts behind the pack (the test checks it).
 */
const RELAY_SEED = 10;

/** What the recorded race's items are dealt from. The page's own are dealt from the race it joins. */
const ITEMS_SEED = 7;

/**
 * In a recorded race with items, a friend with an empty hand is given one this often (s), each friend and each kind in
 * turn. Measured on seeds 1, 7 and 8 with the ten items, for the minute after "go": something on the road 69% to 89% of
 * the first ten seconds (nothing can be used for two of them) and 89% to 100% after; 1.6 to 4.5 things at once, 10 at most.
 */
const EXTRA_EVERY = 1;
/** The extra items in turn: all ten, those that lie on the road longest most often. */
const EXTRAS: readonly ItemKind[] = ['seaweed', 'crab', 'gull', 'wave', 'bubble', 'coconut', 'crab', 'parrot', 'seaweed', 'conch', 'gull', 'wave', 'gust', 'crab', 'gale'];
/** The box an extra item is said to come from: none there is, so no box is shut. */
const NO_BOX = 60_000;

/** The friends join this far apart (ms of the relay's clock), so they take slots 1 to 7 in order. */
const JOIN_GAP = 50;
/** The relay's clock when the page connects: the friends have joined and the host's settings are in. */
const SETTLED = 1000;

/** One kart of the recorded race: its grid place, and its records as a page sends them, timed from the countdown's start (ms), slot 0. */
export interface RecordedKart {
  grid: number;
  records: KartRecord[];
  /** What happened to it with items, in order, karts and steps as in the recording. */
  news: ItemNews[];
}

/**
 * Records M7.6's race of 8 (7 Hard racers and a Hard stand-in at the back of the grid) from the countdown's start to
 * `afterGo` seconds after "go": each kart's record every `online.sendEvery` steps, as `session.ts` sends a kart.
 * With `items`, a race with them, and more of them than its boxes give (`EXTRA_EVERY`).
 */
export function recordRace(rapier: Rapier, world: WorldResult, cfg: GameConfig, afterGo: number, items = false): RecordedKart[] {
  const sps = cfg.sim.stepsPerSecond;
  const steps = raceSteps(cfg.sim.race, sps).countdown + Math.round(afterGo * sps);
  const passSteps = Math.max(1, Math.round(cfg.racers.passThrough * sps));
  const racing = createRacing(rapier, world, cfg, { racers: 7, skill: 'hard', yourSlot: 7, standIn: 'hard', grid: RECORDED_GRID, ...(items ? { items: { seed: ITEMS_SEED } } : {}) });
  const karts: RecordedKart[] = RECORDED_GRID.map((grid) => ({ grid, records: [], news: [] }));
  const extraEvery = Math.round(EXTRA_EVERY * sps);
  const go = raceSteps(cfg.sim.race, sps).countdown;
  let extras = 0;
  try {
    for (let step = 1; step <= steps; step++) {
      const held = racing.items();
      if (held && step > go && (step - go) % extraEvery === 0) {
        const k = 1 + (((step - go) / extraEvery - 1) % (karts.length - 1));
        if (held.karts[k]!.held === null) {
          const extra: ItemNews = { type: 'take', kart: k, clock: held.clock, item: EXTRAS[extras++ % EXTRAS.length]!, id: NO_BOX, along: 0, off: 0, other: -1 };
          racing.hear([extra]);
          karts[k]!.news.push(extra);
        }
      }
      racing.step(NEUTRAL_INPUT);
      for (const news of racing.tell()) karts[news.kart]!.news.push(news);
      if (step % cfg.online.sendEvery !== 0) continue;
      const time = (step * 1000) / sps;
      racing.field.states().forEach((state, k) => karts[k]!.records.push(recordOf(racing, k, state, time, passSteps)));
    }
  } finally {
    racing.free();
  }
  return karts;
}

/** A kart's state as a page sends it (`session.ts`), its race's times its own (no shift: it started on time). */
function recordOf(racing: Racing, k: number, state: CarState, time: number, passSteps: number): KartRecord {
  const items = racing.items();
  const kart = items?.karts[k];
  const d = state.drift;
  const r = state.race!;
  const placed = state.respawn.placedAt;
  return {
    slot: 0,
    time,
    position: { ...state.position },
    rotation: { ...state.rotation },
    velocity: { ...state.velocity },
    spin: { ...state.spin },
    steer: state.input.steer,
    drift: { phase: d.phase, dir: d.dir, tier: d.tier, boostTier: d.boostTier },
    flags: { passing: placed >= 0 && state.step - placed <= passSteps, respawning: state.respawn.waitLeft > 0 },
    race: {
      phase: r.phase,
      started: r.started,
      missed: r.missed,
      laps: r.laps.length,
      next: r.next,
      along: state.progress?.along ?? 0,
      total: r.phase === 'finished' ? r.total : 0,
    },
    item: itemNumber(kart?.held ?? null),
    effect: items && kart ? effectOf(kart, items.clock, racing.itemRules!) : 0,
  };
}

/** A room of seven friends, played in the page. */
export interface PerfRoom {
  /** The page's link into the room (once): it joins as slot 8. */
  connect(name: string): FakeLink;
  /**
   * The room's island built here, and the physics engine in: the race recorded (once; a few seconds), and the friends
   * say they have the island. Anything else is ignored.
   */
  prepare(rapier: Rapier, world: WorldResult): void;
  /**
   * Runs the room to the page's clock `localNow` (ms; `performance.now()`): each friend's records sent at their times,
   * everything on its way delivered, and the host's Start once the page has the island.
   */
  pump(localNow: number): void;
  /** The race, once the room has said "go"; null before. */
  readonly race: RaceView | null;
  /** The relay, for tests. */
  readonly relay: FakeRelay;
}

interface Friend {
  link: FakeLink;
  /** The recorded kart on this friend's grid place, once the race is known. */
  records: KartRecord[] | null;
  next: number;
  /** Its kart's news, sent ahead of the record they are in. */
  news: ItemNews[];
}

/**
 * The room for island `seed` (generator `version`), made at the page's clock `localNow`: the friends joined and the
 * host's settings in, the page's link not yet made. `afterGo` is how long the race is recorded after "go" (s); `items`,
 * whether it is a race with items (not, when not given).
 */
export function createPerfRoom(cfg: GameConfig, options: { seed: number; version: number; code: string; localNow: number; afterGo?: number; items?: boolean }): PerfRoom {
  const { seed, version } = options;
  const afterGo = options.afterGo ?? PERF_AFTER_GO;
  const items = options.items ?? false;
  // The relay's clock is the page's less `base`: the friends joined in the second before the room was made.
  const base = options.localNow - SETTLED;
  const conditions: LinkConditions = { ...PERF_LINK, offset: base };
  const relay = createFakeRelay(cfg, { seed: RELAY_SEED, code: options.code });
  const friends: Friend[] = PERF_NAMES.map((name, i) => {
    relay.runTo(i * JOIN_GAP);
    return { link: relay.connect(name, conditions), records: null, next: 0, news: [] };
  });
  const host = friends[0]!.link;
  // Kept by the link until the host is welcomed.
  host.send({ type: 'settings', settings: { seed, version, racers: 0, skill: 'hard', items } });
  let race: RaceView | null = null;
  host.onMessage((message) => {
    if (message.type === 'go') race = message.race;
  });
  relay.runTo(SETTLED);
  const countdownMs = (raceSteps(cfg.sim.race, cfg.sim.stepsPerSecond).countdown * 1000) / cfg.sim.stepsPerSecond;

  let page: FakeLink | null = null;
  let recorded: RecordedKart[] | null = null;
  let started = false;

  /** Each friend's records due by relay time `now` sent at their own times, oldest first across the friends. */
  const sendDue = (now: number, going: RaceView, karts: RecordedKart[]): void => {
    const zero = going.startAt - countdownMs;
    /** The slot in this race of each recorded kart: the one on its grid place. */
    const slots = karts.map((kart) => going.grid.indexOf(kart.grid) + 1);
    const stepMs = 1000 / cfg.sim.stepsPerSecond;
    for (const friend of friends) {
      if (friend.records !== null) continue;
      const own = karts.find((kart) => kart.grid === going.grid[friend.link.slot - 1]);
      friend.records = own?.records ?? [];
      friend.news = [...(own?.news ?? [])];
    }
    for (;;) {
      let due: Friend | null = null;
      for (const friend of friends) {
        const record = friend.records![friend.next];
        if (record && zero + record.time <= now && (!due || record.time < due.records![due.next]!.time)) due = friend;
      }
      if (!due) return;
      const record = due.records![due.next++]!;
      const time = zero + record.time;
      relay.runTo(time);
      const later = due.news.findIndex((news) => news.clock * stepMs > record.time + stepMs / 2);
      const news = due.news.splice(0, later < 0 ? due.news.length : later);
      if (news.length) due.link.sendEvents(news.map((one) => eventOf(one, slots, (step) => zero + step * stepMs)));
      due.link.sendKarts([{ ...record, slot: due.link.slot, time }]);
    }
  };

  return {
    connect(name) {
      if (page) throw new Error('The page is in the room already');
      page = relay.connect(name, conditions);
      return page;
    },
    prepare(rapier, world) {
      if (recorded || world.seed !== seed || world.generatorVersion !== version) return;
      recorded = recordRace(rapier, world, cfg, afterGo, items);
      const lapLength = world.track.candidates[world.track.winnerIndex]!.line.length;
      for (const friend of friends) friend.link.send({ type: 'loaded', seed, version, lapLength });
    },
    pump(localNow) {
      const now = localNow - base;
      if (race && recorded) sendDue(now, race, recorded);
      relay.runTo(now);
      if (started || !recorded || !page || page.slot === 0) return;
      const room = relay.room();
      const you = roomView(room).players.find((player) => player.slot === page!.slot);
      if (room.phase === 'lobby' && you?.status === 'ready') {
        host.send({ type: 'start' });
        started = true;
      }
    },
    get race() {
      return race;
    },
    relay,
  };
}
