/**
 * The room's rules (M8.2): one function from (the room, what happened, the time) to (the room after it, what to send,
 * when to be woken next). The server (`server/`, M8.3) keeps the room, turns each socket's doings into a `RoomEvent`,
 * and does what comes back; the fake relay in tests (M8.6a) does the same in one process.
 *
 * Pure: the time and the randomness come in as arguments, and the room is plain data that survives `JSON.stringify`
 * then `JSON.parse` unchanged (the server stores it). The room given is never changed.
 *
 * What it covers: joining (slots 1 to 8, lowest free first; names; a token to come back with), the host and what only the
 * host may do (the island, the racers and their skill, Start), the phases (lobby, loading, racing with its countdown,
 * results), watchers, the start, kart records passed on and kept, item events passed on (M9), the race's end and its
 * results, silence, drop-outs and coming back, handing the host on, closing an idle room, and the limits on what one
 * connection may send.
 */
import type { GameConfig, RaceConfig } from '../config';
import { itemOf } from '../sim/items/types';
import { placesOf, type PlaceInput } from '../sim/places';
import type { RaceState } from '../sim/race';
import { cleanName, helloProblem } from './protocol';
import type {
  ClientMessage,
  ConnId,
  EventRecord,
  KartRecord,
  Outgoing,
  PlayerView,
  RaceView,
  RefuseReason,
  ResultLine,
  RoomEvent,
  RoomPhase,
  RoomSettings,
  RoomStep,
  RoomView,
  ServerMessage,
} from './types';

/** What the room's rules read of the config: `config.online`, and the race's countdown ("go" comes after it). */
export type RoomRules = Pick<GameConfig, 'online'> & { sim: { race: Pick<RaceConfig, 'countdown'> } };

/** Letters a token is made of. */
const TOKEN_LETTERS = 'abcdefghijklmnopqrstuvwxyz';
/** A token's letters drawn at random; then 4 more count the room's joins, so two tokens are never the same. */
const TOKEN_DRAWN = 12;
const TOKEN_COUNTED = 4;
/** The rate limit counts messages in windows of this many milliseconds ("in one second"). */
const RATE_WINDOW = 1000;
/**
 * What an item event (M9) may say: the server is open to anyone, and a box taken or a thing let go far in the future
 * would never come back or go away on any computer. Its time at most this far ahead of the room's, and this far behind
 * (ms: a shared clock is right to a few hundredths of a second, and a message held up on a bad line is seconds late);
 * its place at most this far along the lap and to either side of the road (metres); its number and item as they are
 * packed.
 */
const EVENT_AHEAD = 1000;
const EVENT_BEHIND = 10_000;
const EVENT_ALONG = 10_000;
const EVENT_OFF = 100;
const EVENT_ID = 65_535;
/**
 * The most of one connection's events passed on in one window of the rate limit; the rest are dropped. A host with 7
 * racers told of 18 in its busiest second (the ten items' rules, 8 karts bunched up and using every item at once, six
 * hours of it: a Conch that hit all seven others; 17 with the first six). A computer sends 32 a second at most (`session.ts`).
 */
const EVENTS_PASSED = 40;
/** A new room's settings, until the host sends theirs. */
const FIRST_SETTINGS: RoomSettings = { seed: 0, version: 1, racers: 7, skill: 'normal', items: true };

/** Someone in the room: a player, or a watcher of the race under way. */
export interface RoomMember {
  slot: number;
  name: string;
  /** Given in `welcome`; a `hello` with it takes the slot back within `online.rejoinWithin` of going. */
  token: string;
  /** Joining order, for handing the host on. */
  joined: number;
  /** The connection now, or null when there is none. */
  conn: ConnId | null;
  /** `here`; `gone` (closed, or silent for `online.fadeAfter` in a race), since `goneAt`; `left` for good. */
  presence: 'here' | 'gone' | 'left';
  /** When anything was last heard from it, in shared-clock ms. */
  heardAt: number;
  goneAt: number | null;
  /** A player in the race under way or just shown (set at "go", cleared back in the lobby); a watcher otherwise. */
  racing: boolean;
  /** The island it last said it had built, and that island's lap length (metres). Reset by each new connection. */
  loaded: { seed: number; version: number; lapLength: number } | null;
  /** The rate limit's window: when it began, and the messages counted in it. */
  rateFrom: number;
  rateCount: number;
  /** The item events of its passed on in that window. */
  eventCount: number;
}

/** The room as the server keeps it. Plain data. */
export interface RoomState {
  code: string;
  /** Closed after `online.idleClose` with nobody in it: every join is refused. */
  closed: boolean;
  phase: RoomPhase;
  settings: RoomSettings;
  /** In slot order. Players who left mid-race stay until the room is back in the lobby, for the results. */
  members: RoomMember[];
  host: number | null;
  /** Joins so far, for each member's `joined` and the end of its token. */
  joins: number;
  /** While loading: the slots of the players in the room when Start was pressed. */
  entrants: number[];
  /** While loading: when the race goes whoever has loaded (`online.loadWait` after Start). */
  loadUntil: number | null;
  /** The race under way or last run. */
  race: RaceView | null;
  /** The race's lap length, from the players' `loaded` messages: for placing karts by distance. */
  lapLength: number;
  /** Each racing slot's last kart record, in slot order. */
  records: KartRecord[];
  /** The karts finished, with their race times in steps. */
  finishes: { slot: number; total: number }[];
  /** The race's players who left it, by slot: kept apart from the members, as a late joiner may take such a slot. */
  raceLeft: number[];
  /** The race's players' names as they were at "go", for the results (a late joiner may take a leaver's slot). */
  raceNames: { slot: number; name: string }[];
  /** When the race ends whatever happens: `online.endAfter` after the first player finished. */
  endsAt: number | null;
  /** While showing the results: when the room goes back to its lobby. */
  resultsUntil: number | null;
  /** Since when no one has been connected; null while someone is. */
  emptySince: number | null;
}

/** A new room, empty, in its lobby. */
export function createRoom(code: string, now: number): RoomState {
  return {
    code,
    closed: false,
    phase: 'lobby',
    settings: { ...FIRST_SETTINGS },
    members: [],
    host: null,
    joins: 0,
    entrants: [],
    loadUntil: null,
    race: null,
    lapLength: 1,
    records: [],
    finishes: [],
    raceLeft: [],
    raceNames: [],
    endsAt: null,
    resultsUntil: null,
    emptySince: now,
  };
}

/** The room as everyone in it sees it. */
export function roomView(room: RoomState): RoomView {
  return {
    code: room.code,
    phase: room.phase,
    players: room.members.map((m) => ({ slot: m.slot, name: m.name, host: room.host === m.slot, status: statusOf(room, m) })),
    settings: { ...room.settings },
    race: room.race && copy(room.race),
    endsAt: room.endsAt,
  };
}

/** When the room next needs waking (an `alarm` event): the earliest pending timer after `now`, or null. */
export function nextAlarm(room: RoomState, now: number, cfg: RoomRules): number | null {
  if (room.closed) return null;
  const o = cfg.online;
  const times: number[] = [];
  if (room.phase === 'loading' && room.loadUntil !== null) times.push(room.loadUntil);
  if (room.phase === 'racing' && room.race) {
    for (const m of room.members) {
      if (!m.racing || m.presence !== 'here' || m.conn === null) continue;
      times.push(m.heardAt + ms(o.fadeAfter));
      if (m.slot === room.host) times.push(m.heardAt + ms(o.takeOverAfter));
    }
    if (room.endsAt !== null) times.push(room.endsAt);
  }
  for (const m of room.members) if (m.presence === 'gone' && m.goneAt !== null) times.push(m.goneAt + ms(o.rejoinWithin));
  if (room.phase === 'results' && room.resultsUntil !== null) times.push(room.resultsUntil);
  if (room.emptySince !== null && !connected(room).length) times.push(room.emptySince + ms(o.idleClose));
  const ahead = times.filter((t) => t > now);
  return ahead.length ? Math.min(...ahead) : null;
}

/** One step of the room's rules: what `event` at `now` does to `room`. */
export function stepRoom(room: RoomState, event: RoomEvent, now: number, random: () => number, cfg: RoomRules): RoomStep<RoomState> {
  const step: Step = { room: copy(room), now, random, cfg, send: [], welcomes: [] };
  const r = step.room;

  switch (event.type) {
    case 'join':
      tick(step);
      join(step, event.conn, event.hello);
      break;
    case 'close': {
      tick(step);
      const m = byConn(r, event.conn);
      if (m) disconnect(step, m);
      break;
    }
    case 'alarm':
      tick(step);
      break;
    default: {
      const m = byConn(r, event.conn);
      if (!m) {
        tick(step);
        break;
      }
      const why = overLimit(m, event.bytes, step);
      if (why) {
        step.send.push({ kind: 'send', to: [event.conn], message: { type: 'refused', why } });
        step.send.push({ kind: 'close', conn: event.conn, why });
        disconnect(step, m);
        tick(step);
        break;
      }
      if (event.type !== 'unreadable') heard(m, step, event.type === 'karts');
      tick(step);
      if (event.type === 'message') message(step, m, event.message);
      else if (event.type === 'karts') karts(step, m, event.records);
      else if (event.type === 'events') events(step, m, event.events);
    }
  }
  settle(step);

  // The welcomes, then the host and the room for everyone else when they changed.
  const view = roomView(r);
  for (const w of step.welcomes) {
    const m = r.members.find((x) => x.slot === w.slot);
    if (!m || m.conn !== w.conn) continue;
    const welcome: ServerMessage = w.rejoin ? { type: 'welcome', slot: m.slot, token: m.token, room: view, rejoin: w.rejoin } : { type: 'welcome', slot: m.slot, token: m.token, room: view };
    step.send.push({ kind: 'send', to: [w.conn], message: welcome });
  }
  const everyone = connected(r);
  if (r.host !== room.host && r.host !== null && everyone.length) step.send.push({ kind: 'send', to: everyone, message: { type: 'host', slot: r.host } });
  const welcomed = step.welcomes.map((w) => w.conn);
  const others = everyone.filter((c) => !welcomed.includes(c));
  if (others.length && JSON.stringify(view) !== JSON.stringify(roomView(room))) step.send.push({ kind: 'send', to: others, message: { type: 'room', room: view } });

  return { room: r, send: step.send, alarm: nextAlarm(r, now, cfg) };
}

// ---------------------------------------------------------------- Inside one step

interface Step {
  room: RoomState;
  now: number;
  random: () => number;
  cfg: RoomRules;
  send: Outgoing[];
  /** Connections let in on this step, welcomed once the step is done (so the room they are shown is the final one). */
  welcomes: { conn: ConnId; slot: number; rejoin: KartRecord | null }[];
}

/** Whatever the time alone brings: the load wait, silence, gone to left, the race's end, back to the lobby, closing. */
function tick(step: Step): void {
  const { room: r, now } = step;
  const o = step.cfg.online;
  if (r.phase === 'loading' && r.loadUntil !== null && now >= r.loadUntil) go(step);
  if (r.phase === 'racing' && r.race) {
    for (const m of r.members) {
      if (m.racing && m.presence === 'here' && m.conn !== null && now - m.heardAt >= ms(o.fadeAfter)) {
        m.presence = 'gone';
        m.goneAt = m.heardAt + ms(o.fadeAfter);
      }
    }
    const host = member(r, r.host);
    if (host && host.presence === 'here' && host.conn !== null && now - host.heardAt >= ms(o.takeOverAfter)) {
      const next = candidates(r).find((m) => m.slot !== host.slot && now - m.heardAt < ms(o.takeOverAfter));
      if (next) r.host = next.slot;
    }
  }
  for (const m of r.members) {
    if (m.presence === 'gone' && m.goneAt !== null && now - m.goneAt >= ms(o.rejoinWithin)) {
      // A connection still open (a laptop asleep, a tab hidden) is no longer wanted: closed.
      if (m.conn !== null) step.send.push({ kind: 'close', conn: m.conn, why: 'closed' });
      leaves(r, m);
    }
  }
  if (r.phase === 'racing' && r.endsAt !== null && now >= r.endsAt) endRace(step);
  settle(step);
  if (r.phase === 'results' && r.resultsUntil !== null && now >= r.resultsUntil) toLobby(step);
  if (!r.closed && r.emptySince !== null && !connected(r).length && now - r.emptySince >= ms(o.idleClose)) r.closed = true;
}

/**
 * What follows from the room as it now is: "go" once everyone still here has loaded (so one still loading who drops out
 * holds no one up), the race over once every player is in or gone for good, members who left let go, a host, and
 * whether anyone is connected.
 */
function settle(step: Step): void {
  const r = step.room;
  if (r.phase === 'loading') goIfLoaded(step);
  if (r.phase === 'racing' && r.race) {
    const finished = r.finishes.map((f) => f.slot);
    if (r.race.players.every((slot) => finished.includes(slot) || r.raceLeft.includes(slot))) endRace(step);
  }
  const gone = r.members.filter((m) => m.presence === 'left' && !inRace(r, m)).map((m) => m.slot);
  if (gone.length) {
    r.members = r.members.filter((m) => !gone.includes(m.slot));
    r.entrants = r.entrants.filter((slot) => !gone.includes(slot));
    if (gone.includes(r.host ?? 0)) r.host = null;
  }
  const host = member(r, r.host);
  if (!host || host.presence !== 'here' || host.conn === null) {
    const next = candidates(r)[0];
    if (next) r.host = next.slot;
  }
  if (connected(r).length) r.emptySince = null;
  else if (r.emptySince === null) r.emptySince = step.now;
}

function join(step: Step, conn: ConnId, hello: Extract<ClientMessage, { type: 'hello' }>): void {
  const r = step.room;
  const o = step.cfg.online;
  const refusal = helloProblem(hello) ?? (r.closed ? 'closed' : null);
  if (refusal) return refuse(step, conn, refusal);
  if (byConn(r, conn)) return;

  // Coming back: a token of someone not yet left takes their slot again, with their name.
  const back = hello.token === undefined ? undefined : r.members.find((m) => m.token === hello.token && m.presence !== 'left');
  if (back) {
    // Its old connection, if still open (a tab duplicated with its session), is no longer wanted.
    if (back.conn !== null) step.send.push({ kind: 'close', conn: back.conn, why: 'closed' });
    back.conn = conn;
    back.presence = 'here';
    back.goneAt = null;
    back.heardAt = step.now;
    back.loaded = null;
    startCounting(back, step.now);
    const record = r.phase === 'racing' ? (r.records.find((rec) => rec.slot === back.slot) ?? null) : null;
    step.welcomes.push({ conn, slot: back.slot, rejoin: record && copy(record) });
    return;
  }

  // Full at 8 players not left. Racers only fill places for this race: a late joiner may take a racer's slot (the racer
  // runs on in it until the race ends), and failing that the slot of a player who left the race.
  if (r.members.filter((x) => x.presence !== 'left').length >= o.maxPlayers) return refuse(step, conn, 'full');
  const racerSlots = (r.phase === 'racing' || r.phase === 'results') && r.race ? r.race.racers : [];
  const free = freeSlots(r, o.maxPlayers);
  const slot = free.find((s) => !racerSlots.includes(s)) ?? free[0] ?? r.members.find((x) => x.presence === 'left')?.slot;
  if (slot === undefined) return refuse(step, conn, 'full');
  r.members = r.members.filter((x) => x.slot !== slot);
  const m: RoomMember = {
    slot,
    name: nameFor(r, hello.name, slot, o.nameMax),
    token: tokenFor(r.joins, step.random),
    joined: r.joins,
    conn,
    presence: 'here',
    heardAt: step.now,
    goneAt: null,
    racing: false,
    loaded: null,
    rateFrom: step.now,
    rateCount: 1,
    eventCount: 0,
  };
  r.joins += 1;
  r.members = [...r.members, m].sort((a, b) => a.slot - b.slot);
  holdRacers(r, o.maxPlayers);
  step.welcomes.push({ conn, slot, rejoin: null });
}

function refuse(step: Step, conn: ConnId, why: RefuseReason): void {
  step.send.push({ kind: 'send', to: [conn], message: { type: 'refused', why } });
  step.send.push({ kind: 'close', conn, why });
}

function message(step: Step, m: RoomMember, msg: ClientMessage): void {
  const r = step.room;
  const isHost = r.host === m.slot;
  switch (msg.type) {
    case 'settings':
      if (!isHost || r.phase !== 'lobby') return;
      r.settings = { seed: msg.settings.seed, version: msg.settings.version, racers: Math.floor(msg.settings.racers), skill: msg.settings.skill, items: msg.settings.items };
      holdRacers(r, step.cfg.online.maxPlayers);
      return;
    case 'start':
      if (!isHost || r.phase !== 'lobby') return;
      r.phase = 'loading';
      r.entrants = r.members.filter((x) => x.presence === 'here').map((x) => x.slot);
      r.loadUntil = step.now + ms(step.cfg.online.loadWait);
      goIfLoaded(step);
      return;
    case 'loaded':
      m.loaded = { seed: msg.seed, version: msg.version, lapLength: msg.lapLength };
      goIfLoaded(step);
      return;
    case 'ping':
      step.send.push({ kind: 'send', to: [m.conn!], message: { type: 'pong', t: msg.t, server: step.now } });
      return;
    case 'leave':
      m.goneAt = step.now;
      leaves(r, m);
      return;
    case 'hello':
      return;
  }
}

/** Kart records: a player's own kept and passed on; the host's racers too; anything else dropped. A finish read from them. */
function karts(step: Step, m: RoomMember, records: readonly KartRecord[]): void {
  const r = step.room;
  const race = r.race;
  if (r.phase !== 'racing' || !race) return;
  const kept = records.filter((rec) => finiteRecord(rec) && speaksFor(r, race, m, rec.slot)).map((rec) => copy(rec));
  if (!kept.length) return;
  for (const rec of kept) {
    r.records = [...r.records.filter((x) => x.slot !== rec.slot), rec].sort((a, b) => a.slot - b.slot);
    if (rec.race.phase === 'finished' && !r.finishes.some((f) => f.slot === rec.slot)) {
      r.finishes.push({ slot: rec.slot, total: rec.race.total });
      if (race.players.includes(rec.slot) && r.endsAt === null) r.endsAt = step.now + ms(step.cfg.online.endAfter);
    }
  }
  const to = connected(r).filter((c) => c !== m.conn);
  if (to.length) step.send.push({ kind: 'relay', to, records: kept });
}

/**
 * Item events (M9), passed on in order while a race with items runs: a player's own, and the host's racers' too;
 * anything else dropped, as is one that cannot be true and any over `EVENTS_PASSED` a second. None is kept: a page that
 * was away has missed them.
 */
function events(step: Step, m: RoomMember, list: readonly EventRecord[]): void {
  const r = step.room;
  const race = r.race;
  if (r.phase !== 'racing' || !race || !race.items) return;
  const most = step.cfg.online.maxPlayers;
  const kept = list.filter((event) => soundEvent(event, step.now, most) && speaksFor(r, race, m, event.slot)).slice(0, EVENTS_PASSED - m.eventCount);
  m.eventCount += kept.length;
  const to = connected(r).filter((c) => c !== m.conn);
  if (kept.length && to.length) step.send.push({ kind: 'events', to, events: kept });
}

/** Whether a member's computer drives the kart in `slot`: a racing player's own, or one of the racers for the host. */
function speaksFor(r: RoomState, race: RaceView, m: RoomMember, slot: number): boolean {
  return (m.racing && slot === m.slot) || (r.host === m.slot && race.racers.includes(slot));
}

/** While loading: "go" once every player who pressed into the race and is still here has built the island chosen. */
function goIfLoaded(step: Step): void {
  const r = step.room;
  if (r.phase !== 'loading') return;
  const waiting = r.entrants.map((slot) => member(r, slot)).filter((m) => m && m.presence === 'here' && !loadedNow(r, m));
  if (!waiting.length) go(step);
}

/** The race set going: the players who have loaded, racers in the free slots, a random grid, and "go" for everyone. */
function go(step: Step): void {
  const r = step.room;
  const o = step.cfg.online;
  const ready = r.entrants
    .map((slot) => member(r, slot))
    .filter((m): m is RoomMember => m !== undefined && m.presence === 'here' && loadedNow(r, m));
  r.entrants = [];
  r.loadUntil = null;
  if (!ready.length) {
    r.phase = 'lobby';
    return;
  }
  const players = ready.map((m) => m.slot).sort((a, b) => a - b);
  const racers = freeSlots(r, o.maxPlayers).slice(0, Math.max(0, r.settings.racers));
  const karts = [...players, ...racers].sort((a, b) => a - b);
  const places = shuffled(karts.length, step.random);
  const grid = new Array<number>(o.maxPlayers).fill(-1);
  karts.forEach((slot, k) => (grid[slot - 1] = places[k]!));
  const { seed, version, skill, items } = r.settings;
  r.race = { seed, version, skill, items, startAt: step.now + ms(o.startLead + step.cfg.sim.race.countdown), grid, players, racers };
  r.lapLength = [...ready].sort((a, b) => a.joined - b.joined)[0]!.loaded!.lapLength;
  r.phase = 'racing';
  r.records = [];
  r.finishes = [];
  r.raceLeft = [];
  r.raceNames = ready.map((m) => ({ slot: m.slot, name: m.name })).sort((a, b) => a.slot - b.slot);
  r.endsAt = null;
  r.resultsUntil = null;
  for (const m of r.members) m.racing = players.includes(m.slot);
  // Silence is measured from kart records while racing; the karts run from the countdown's start, startLead from now.
  for (const m of ready) m.heardAt = step.now + ms(o.startLead);
  const everyone = connected(r);
  if (everyone.length) step.send.push({ kind: 'send', to: everyone, message: { type: 'go', race: copy(r.race) } });
}

function endRace(step: Step): void {
  const r = step.room;
  r.phase = 'results';
  r.resultsUntil = step.now + ms(step.cfg.online.resultsFor);
  const everyone = connected(r);
  if (everyone.length) step.send.push({ kind: 'send', to: everyone, message: { type: 'results', order: resultsOf(r) } });
}

function toLobby(step: Step): void {
  const r = step.room;
  r.phase = 'lobby';
  r.resultsUntil = null;
  r.endsAt = null;
  r.records = [];
  r.finishes = [];
  r.raceLeft = [];
  settle(step);
  for (const m of r.members) m.racing = false;
  holdRacers(r, step.cfg.online.maxPlayers);
}

/**
 * The final places: finished karts by their time, then the rest by how far they got, as `placesOf` places them from each
 * slot's last record (a kart never heard from is last). Ties go to the lower slot.
 */
function resultsOf(r: RoomState): ResultLine[] {
  const race = r.race!;
  const karts = [...race.players, ...race.racers].sort((a, b) => a - b);
  const places = placesOf(
    karts.map((slot) => placeInput(r, slot)),
    r.lapLength,
  );
  const order = karts.map((slot, k) => ({ slot, place: places[k]! })).sort((a, b) => a.place - b.place);
  return order.map(({ slot }) => ({
    slot,
    name: r.raceNames.find((n) => n.slot === slot)?.name ?? '',
    total: r.finishes.find((f) => f.slot === slot)?.total ?? null,
    left: r.raceLeft.includes(slot),
  }));
}

/** What `placesOf` reads, built from a slot's last record and its finish. */
function placeInput(r: RoomState, slot: number): PlaceInput {
  const finish = r.finishes.find((f) => f.slot === slot);
  const record = r.records.find((rec) => rec.slot === slot);
  if (!record && !finish) return { race: null, progress: null };
  const kr = record?.race ?? { phase: 'finished' as const, started: true, missed: false, laps: 0, next: 0, along: 0, total: 0 };
  const race: RaceState = {
    phase: finish ? 'finished' : kr.phase,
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
    total: finish ? finish.total : 0,
    finishedSteps: 0,
  };
  return { race, progress: { near: 0, along: kr.along, off: 0, next: 0, passed: 0 } };
}

/** A member gone for good. A player of the race under way or just shown is kept on its results as having left. */
function leaves(r: RoomState, m: RoomMember): void {
  m.presence = 'left';
  m.conn = null;
  if (inRace(r, m) && !r.raceLeft.includes(m.slot)) r.raceLeft.push(m.slot);
}

/** A connection's leaving: gone at once, keeping the slot for `online.rejoinWithin`. */
function disconnect(step: Step, m: RoomMember): void {
  m.conn = null;
  if (m.presence === 'here') {
    m.presence = 'gone';
    m.goneAt = step.now;
  }
}

/**
 * Something heard from a member: it counts as heard, and one gone silent is back. While racing, a player is heard only
 * through its kart records: a hidden tab keeps its timers and would go on pinging with its kart stopped, and item events
 * say nothing of where a kart is. Anywhere else, and from a watcher, any message counts.
 */
function heard(m: RoomMember, step: Step, kartRecords: boolean): void {
  if (step.room.phase === 'racing' && m.racing && !kartRecords) return;
  if (m.presence === 'gone' && m.goneAt !== null && step.now - m.goneAt < ms(step.cfg.online.rejoinWithin)) {
    m.presence = 'here';
    m.goneAt = null;
  }
  m.heardAt = step.now;
}

/** Counts one message against the limits: one too big, or one too many this second, closes the connection. */
function overLimit(m: RoomMember, bytes: number, step: Step): RefuseReason | null {
  const o = step.cfg.online;
  if (bytes > o.maxBytes) return 'size';
  if (step.now - m.rateFrom >= RATE_WINDOW || step.now < m.rateFrom) startCounting(m, step.now, 0);
  m.rateCount += 1;
  return m.rateCount > o.maxRate ? 'rate' : null;
}

function startCounting(m: RoomMember, now: number, count = 1): void {
  m.rateFrom = now;
  m.rateCount = count;
  m.eventCount = 0;
}

// ---------------------------------------------------------------- Small helpers

function statusOf(r: RoomState, m: RoomMember): PlayerView['status'] {
  if (m.presence !== 'here') return m.presence;
  switch (r.phase) {
    case 'lobby':
      return loadedNow(r, m) ? 'ready' : 'loading';
    case 'loading':
      return !r.entrants.includes(m.slot) ? 'watching' : loadedNow(r, m) ? 'ready' : 'loading';
    default:
      return m.racing ? 'racing' : 'watching';
  }
}

/** Whether a member has built the island now chosen: an earlier island's `loaded` does not count. */
function loadedNow(r: RoomState, m: RoomMember | undefined): boolean {
  return !!m?.loaded && m.loaded.seed === r.settings.seed && m.loaded.version === r.settings.version;
}

/** Whether a member is a player in the race under way or just shown. */
function inRace(r: RoomState, m: RoomMember): boolean {
  return (r.phase === 'racing' || r.phase === 'results') && m.racing;
}

/** Who could be host, in order: here and connected, the race's players before its watchers, then by joining order. */
function candidates(r: RoomState): RoomMember[] {
  const watching = (m: RoomMember) => (r.phase === 'loading' ? !r.entrants.includes(m.slot) : r.phase === 'lobby' ? false : !inRace(r, m));
  return r.members
    .filter((m) => m.presence === 'here' && m.conn !== null)
    .sort((a, b) => Number(watching(a)) - Number(watching(b)) || a.joined - b.joined);
}

/** The slots no member holds, lowest first. */
function freeSlots(r: RoomState, max: number): number[] {
  const held = new Set(r.members.map((m) => m.slot));
  const free: number[] = [];
  for (let slot = 1; slot <= max; slot++) if (!held.has(slot)) free.push(slot);
  return free;
}

/** Racers held to the places the players (not left) leave. */
function holdRacers(r: RoomState, max: number): void {
  const players = r.members.filter((m) => m.presence !== 'left').length;
  r.settings.racers = Math.max(0, Math.min(r.settings.racers, max - players));
}

/** A typed name as shown: cleaned, "Player N" when nothing is left, and " 2", " 3"... after one already in the room (any case). */
function nameFor(r: RoomState, typed: string, slot: number, max: number): string {
  const base = cleanName(typed, max) || `Player ${slot}`;
  const taken = new Set(r.members.map((m) => m.name.toLowerCase()));
  if (!taken.has(base.toLowerCase())) return base;
  for (let n = 2; ; n++) {
    const suffix = ` ${n}`;
    const name = [...base].slice(0, Math.max(1, max - suffix.length)).join('').trim() + suffix;
    if (!taken.has(name.toLowerCase())) return name;
  }
}

function tokenFor(joins: number, random: () => number): string {
  let token = '';
  for (let k = 0; k < TOKEN_DRAWN; k++) token += TOKEN_LETTERS[Math.min(TOKEN_LETTERS.length - 1, Math.floor(random() * TOKEN_LETTERS.length))];
  let n = joins;
  for (let k = 0; k < TOKEN_COUNTED; k++) {
    token += TOKEN_LETTERS[n % TOKEN_LETTERS.length];
    n = Math.floor(n / TOKEN_LETTERS.length);
  }
  return token;
}

/** 0 to count - 1 in a random order (Fisher and Yates), drawn from `random`. */
function shuffled(count: number, random: () => number): number[] {
  const list = Array.from({ length: count }, (_, k) => k);
  for (let i = count - 1; i > 0; i--) {
    const j = Math.min(i, Math.floor(random() * (i + 1)));
    [list[i], list[j]] = [list[j]!, list[i]!];
  }
  return list;
}

/** Every number in a record finite, so the room stays storable and the places sortable. */
function finiteRecord(rec: KartRecord): boolean {
  const numbers = [rec.slot, rec.time, rec.steer, rec.race.laps, rec.race.next, rec.race.along, rec.race.total];
  for (const v of [rec.position, rec.velocity, rec.spin]) numbers.push(v.x, v.y, v.z);
  numbers.push(rec.rotation.x, rec.rotation.y, rec.rotation.z, rec.rotation.w);
  return numbers.every(Number.isFinite);
}

/**
 * Whether an event could be true at `now`: about now, somewhere on or by a road, of a real item, and the other kart it
 * names a room slot or 0 for none (its own slot is checked by `speaksFor`). A number that is not finite passes none of it.
 */
function soundEvent(event: EventRecord, now: number, most: number): boolean {
  const { time, item, id, along, off, other } = event;
  return (
    time <= now + EVENT_AHEAD &&
    time >= now - EVENT_BEHIND &&
    along >= 0 &&
    along <= EVENT_ALONG &&
    Math.abs(off) <= EVENT_OFF &&
    Number.isInteger(id) &&
    id >= 0 &&
    id <= EVENT_ID &&
    itemOf(item) !== null &&
    Number.isInteger(other) &&
    other >= 0 &&
    other <= most
  );
}

function member(r: RoomState, slot: number | null): RoomMember | undefined {
  return slot === null ? undefined : r.members.find((m) => m.slot === slot);
}

function byConn(r: RoomState, conn: ConnId): RoomMember | undefined {
  return r.members.find((m) => m.conn === conn);
}

/** Every connection in the room, in slot order. */
function connected(r: RoomState): ConnId[] {
  return r.members.flatMap((m) => (m.conn === null ? [] : [m.conn]));
}

function ms(seconds: number): number {
  return seconds * 1000;
}

function copy<T>(value: T): T {
  return JSON.parse(JSON.stringify(value)) as T;
}
