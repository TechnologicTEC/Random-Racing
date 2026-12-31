/**
 * Test helper (M8.6a): the game server in memory. It runs the room's rules (`room.ts`: `createRoom`, `stepRoom`) as the
 * server does (M8.3), on a shared fake clock, and gives each game a `Link` as the page's will (`src/app/online.ts`): the
 * same messages, packed and read back as they go over the wire, with the hello on connecting, room messages kept until
 * the welcome, kart records and item events (M9) only while open, and pings for the shared clock (quick until a few pongs have come back,
 * then every `online.pingEvery`).
 *
 * Each link has its own delay each way, jitter, loss and clock offset. A WebSocket is ordered and reliable, so nothing
 * is lost or overtaken: a message "lost" is sent again a round trip later, holding back those behind it. A link can be
 * cut off (nothing gets through either way until it reconnects with its token, as the page's link does after a drop) or
 * dropped (the page thrown away: its socket closes with no `leave`).
 *
 * Deterministic: the jitter and loss come from the seeded generator, and time moves only when `runTo` is called.
 *
 * `OnlineHarness` (M8.6a; here since M9.10) is a whole online race on it: every player's page at their own computer,
 * drawing frames, without the page.
 */
import type { GameConfig } from '../config';
import { createRng, type Rng } from '../core/rng';
import { decodeClient, decodeServer, encodeMessage, EVENT_LIMIT, packEvents, packKarts, PROTOCOL, unpackBinary } from '../net/protocol';
import { createRoom, stepRoom, type RoomState } from '../net/room';
import { createClock } from '../net/clock';
import { createSession, type Session } from '../net/session';
import type { ClientMessage, Clock, ConnId, EventRecord, KartRecord, Link, LinkStatus, RaceView, RefuseReason, ResultLine, RoomEvent, RoomView, ServerMessage } from '../net/types';
import type { WorldResult } from '../gen/types';
import type { Skill } from '../sim/bot/racer';
import { NEUTRAL_INPUT, type InputRecord } from '../sim/input';
import type { Rapier } from '../sim/physics/rapier';

/** How a game's connection behaves. Times in ms. */
export interface LinkConditions {
  /** One way, each way (default 40). */
  delay?: number;
  /** Each message's delay is up to this much shorter or longer (default 0). */
  jitter?: number;
  /** The share of messages lost on the way and sent again a round trip later (default 0). */
  loss?: number;
  /** The game's own clock less the server's (default 0). */
  offset?: number;
}

/** What a game has been sent: bytes as they went over the wire (text, packed karts or packed events), and how many messages. */
export interface Received {
  bytes: number;
  messages: number;
  /** Of `bytes`, those in kart messages, and those in item event messages (M9). */
  kartBytes: number;
  eventBytes: number;
}

/** A game's link to the fake server, with the test's handles on it. */
export interface FakeLink extends Link {
  readonly name: string;
  /** The game's own clock now (ms): the server's time plus the link's offset. */
  localNow(): number;
  /** The slot and token from the last welcome; 0 and null before one. */
  readonly slot: number;
  readonly token: string | null;
  readonly state: LinkStatus['state'];
  readonly received: Received;
  /**
   * Cut off from now: nothing gets through either way, what is on its way included. The link says so (`connecting`),
   * unless `noticed` is false: a dead line the page still takes for open until it connects again.
   */
  cut(noticed?: boolean): void;
  /** The cut over: connects again with its token (`hello` with it), as the page's link does after a drop. */
  reconnect(): void;
  /** The page thrown away: its socket closes after what it already sent, with no `leave`. Nothing more reaches it. */
  drop(): void;
  /** Hands the game item events as if they had just come from the server (M9.10): a test puts an item in a kart's hand. */
  give(events: readonly EventRecord[]): void;
}

/** Kart records the server took from one game and passed on. */
export interface Relayed {
  /** Server time it arrived. */
  at: number;
  /** The link's name. */
  from: string;
  records: readonly KartRecord[];
}

/** Item events the server took from one game and passed on (M9.10). */
export interface RelayedEvents {
  at: number;
  from: string;
  events: readonly EventRecord[];
}

/** A connection the server closed. */
export interface Closed {
  at: number;
  /** The link's name. */
  name: string;
  why: RefuseReason;
}

export interface FakeRelay {
  /** The server's time (the shared clock), ms. */
  now(): number;
  /** Runs everything due, in order, up to server time `time`, and stays there. */
  runTo(time: number): void;
  /** A game connects (its hello on its way at once); with `token`, a page come back. */
  connect(name: string, conditions?: LinkConditions, token?: string): FakeLink;
  /** The room as the server keeps it now. */
  room(): RoomState;
  /** Every kart message the server took and passed on, in order. */
  readonly relayed: readonly Relayed[];
  /** Every item event message it passed on, in order. */
  readonly events: readonly RelayedEvents[];
  /** Every connection the server closed (refused, over its limits, replaced, or gone too long), in order. */
  readonly closes: readonly Closed[];
  /** The last results the server sent, and when; null before any. */
  readonly results: ResultLine[] | null;
  readonly resultsAt: number | null;
}

/** Pings this often (ms) until `SETTLE_PONGS` pongs have come back, as the page's link does. */
const FAST_PING_MS = 200;
const SETTLE_PONGS = 5;

interface Pending {
  at: number;
  order: number;
  run: () => void;
}

/** One way along a link: messages leave in order and arrive in order. */
interface Way {
  last: number;
}

interface Conn {
  id: ConnId;
  link: LinkImpl;
  /** Closed by the server or by the page. */
  closed: boolean;
  /** Cut off: what it carries is lost, and it is never used again (a reconnect makes a new one). */
  lost: boolean;
}

interface LinkImpl extends FakeLink {
  conn: Conn | null;
  conditions: Required<LinkConditions>;
  rng: Rng;
  up: Way;
  down: Way;
  cutOff: boolean;
  welcomed: boolean;
  pongs: number;
  /** Room messages sent before the welcome, kept to send after it. */
  kept: ClientMessage[];
  status: LinkStatus;
  messageHandlers: ((message: ServerMessage, receivedAt: number) => void)[];
  kartHandlers: ((records: readonly KartRecord[], receivedAt: number) => void)[];
  eventHandlers: ((events: readonly EventRecord[], receivedAt: number) => void)[];
  statusHandlers: ((status: LinkStatus) => void)[];
  receivedCount: Received;
  welcomeSlot: number;
  welcomeToken: string | null;
}

export function createFakeRelay(cfg: GameConfig, options: { seed?: number; code?: string } = {}): FakeRelay {
  const rng = createRng(options.seed ?? 1, 'world').fork('fake-relay');
  const roomRandom = rng.fork('room');
  let now = 0;
  let order = 0;
  let queue: Pending[] = [];
  let room = createRoom(options.code ?? 'TEST', now);
  let alarm: number | null = null;
  let conns = 0;
  let links = 0;
  const byId = new Map<ConnId, Conn>();
  const relayed: Relayed[] = [];
  const events: RelayedEvents[] = [];
  const closes: Closed[] = [];
  let results: ResultLine[] | null = null;
  let resultsAt: number | null = null;

  const schedule = (at: number, run: () => void): void => {
    const item = { at, order: order++, run };
    // Kept in time order, then the order they were made in.
    let i = queue.length;
    while (i > 0 && (queue[i - 1]!.at > at || (queue[i - 1]!.at === at && queue[i - 1]!.order > item.order))) i--;
    queue = [...queue.slice(0, i), item, ...queue.slice(i)];
  };

  /** When a message sent now along `way` arrives: after the delay and jitter, a resend's round trip if lost, never before the one ahead. */
  const arrival = (link: LinkImpl, way: Way): number => {
    const { delay, jitter, loss } = link.conditions;
    let at = now + delay + jitter * (2 * link.rng.next() - 1);
    if (loss > 0 && link.rng.next() < loss) at += 2 * delay + 2 * jitter;
    at = Math.max(at, way.last, now);
    way.last = at;
    return at;
  };

  // ---------------------------------------------------------------- The server's side

  /** One room event at the server's time now, and everything it asks for. */
  const apply = (event: RoomEvent, from: Conn | null): void => {
    const step = stepRoom(room, event, now, () => roomRandom.next(), cfg);
    room = step.room;
    alarm = step.alarm;
    for (const out of step.send) {
      if (out.kind === 'send') {
        if (out.message.type === 'results') {
          results = out.message.order;
          resultsAt = now;
        }
        const text = encodeMessage(out.message);
        for (const id of out.to) toGame(id, text);
      } else if (out.kind === 'relay') {
        if (from) relayed.push({ at: now, from: from.link.name, records: out.records });
        const bytes = packKarts(out.records);
        for (const id of out.to) toGame(id, bytes);
      } else if (out.kind === 'events') {
        if (from) events.push({ at: now, from: from.link.name, events: out.events });
        const bytes = packEvents(out.events);
        for (const id of out.to) toGame(id, bytes);
      } else {
        const conn = byId.get(out.conn);
        if (conn) closes.push({ at: now, name: conn.link.name, why: out.why });
        if (conn && !conn.closed) {
          // The server closes the socket after what it sent before.
          const at = arrival(conn.link, conn.link.down);
          conn.closed = true;
          schedule(at, () => serverClosed(conn, out.why));
        }
      }
    }
  };

  /** A message from the server on its way to a game. */
  const toGame = (id: ConnId, payload: string | Uint8Array): void => {
    const conn = byId.get(id);
    if (!conn || conn.closed) return;
    const link = conn.link;
    if (link.cutOff) return;
    schedule(arrival(link, link.down), () => fromServer(conn, payload));
  };

  // ---------------------------------------------------------------- The game's side

  const setStatus = (link: LinkImpl, status: LinkStatus): void => {
    link.status = status;
    for (const handler of link.statusHandlers) handler(status);
  };

  /** A message reaching a game. */
  const fromServer = (conn: Conn, payload: string | Uint8Array): void => {
    const link = conn.link;
    if (link.conn !== conn || link.cutOff || conn.lost) return;
    const at = link.localNow();
    link.receivedCount.bytes += payload.length;
    link.receivedCount.messages += 1;
    if (typeof payload !== 'string') {
      const read = unpackBinary(payload);
      if (read?.kind === 'karts') {
        link.receivedCount.kartBytes += payload.length;
        for (const handler of link.kartHandlers) handler(read.records, at);
      } else if (read?.kind === 'event') {
        link.receivedCount.eventBytes += payload.length;
        for (const handler of link.eventHandlers) handler(read.events, at);
      }
      return;
    }
    const message = decodeServer(payload);
    if (!message) return;
    if (message.type === 'welcome') {
      link.welcomed = true;
      link.welcomeSlot = message.slot;
      link.welcomeToken = message.token;
    } else if (message.type === 'pong') link.pongs += 1;
    else if (message.type === 'refused') link.welcomeToken = null;
    // Open first, then the welcome told, then what waited: in the order of the page's link (`online.ts`).
    const opened = message.type === 'welcome' && link.status.state !== 'open';
    if (opened) setStatus(link, { state: 'open' });
    for (const handler of link.messageHandlers) handler(message, at);
    if (opened) {
      const kept = link.kept;
      link.kept = [];
      for (const m of kept) toServer(link, m);
      ping(link, conn);
    }
  };

  /** The server closed a game's socket. */
  const serverClosed = (conn: Conn, why: Extract<LinkStatus, { state: 'closed' }>['why']): void => {
    const link = conn.link;
    if (link.conn !== conn) return;
    link.conn = null;
    link.welcomed = false;
    setStatus(link, { state: 'closed', why });
  };

  /** A room message from a game to the server, as JSON text. */
  const toServer = (link: LinkImpl, message: ClientMessage): void => {
    const conn = link.conn;
    if (!conn || conn.closed || link.cutOff) return;
    const text = encodeMessage(message);
    schedule(arrival(link, link.up), () => {
      if (conn.closed || conn.lost) return;
      const read = decodeClient(text);
      apply(read ? { type: 'message', conn: conn.id, message: read, bytes: text.length } : { type: 'unreadable', conn: conn.id, bytes: text.length }, conn);
    });
  };

  /** A packed message from a game to the server, dropped unless its link is open. */
  const toServerPacked = (link: LinkImpl, bytes: Uint8Array): void => {
    const conn = link.conn;
    if (!conn || conn.closed || !link.welcomed || link.cutOff) return;
    schedule(arrival(link, link.up), () => {
      if (conn.closed || conn.lost) return;
      const read = unpackBinary(bytes);
      const from = { conn: conn.id, bytes: bytes.length };
      if (read?.kind === 'karts') apply({ type: 'karts', records: read.records, ...from }, conn);
      else if (read?.kind === 'event') apply({ type: 'events', events: read.events, ...from }, conn);
      else apply({ type: 'unreadable', ...from }, conn);
    });
  };

  /** Pings from a welcomed connection, quick until the clock has had a few pongs. */
  const ping = (link: LinkImpl, conn: Conn): void => {
    if (link.conn !== conn || conn.closed) return;
    toServer(link, { type: 'ping', t: link.localNow() });
    const wait = link.pongs < SETTLE_PONGS ? FAST_PING_MS : cfg.online.pingEvery * 1000;
    schedule(now + wait, () => ping(link, conn));
  };

  /** A new socket for a link, its hello on its way. */
  const open = (link: LinkImpl, token: string | undefined): void => {
    const conn: Conn = { id: `c${++conns}`, link, closed: false, lost: false };
    byId.set(conn.id, conn);
    link.conn = conn;
    link.welcomed = false;
    link.cutOff = false;
    setStatus(link, { state: 'connecting' });
    const hello: Extract<ClientMessage, { type: 'hello' }> = token === undefined ? { type: 'hello', protocol: PROTOCOL, name: link.name } : { type: 'hello', protocol: PROTOCOL, name: link.name, token };
    const text = encodeMessage(hello);
    schedule(arrival(link, link.up), () => {
      const read = decodeClient(text);
      if (read?.type === 'hello' && !conn.closed) apply({ type: 'join', conn: conn.id, hello: read }, conn);
    });
  };

  /** The page's end of a socket gone: the server hears the close after what was sent before it. */
  const closeSocket = (link: LinkImpl): void => {
    const conn = link.conn;
    if (!conn) return;
    link.conn = null;
    link.welcomed = false;
    if (conn.closed) return;
    schedule(arrival(link, link.up), () => {
      if (conn.closed) return;
      conn.closed = true;
      apply({ type: 'close', conn: conn.id }, conn);
    });
  };

  const relay: FakeRelay = {
    now: () => now,
    runTo(time) {
      for (;;) {
        const next = queue[0];
        const wake = alarm;
        const nextAt = Math.min(next ? next.at : Infinity, wake ?? Infinity);
        if (nextAt > time) break;
        now = Math.max(now, nextAt);
        if (wake !== null && (!next || wake < next.at)) {
          alarm = null;
          apply({ type: 'alarm' }, null);
        } else {
          queue = queue.slice(1);
          next!.run();
        }
      }
      now = Math.max(now, time);
    },
    connect(name, conditions = {}, token) {
      const link = {} as LinkImpl;
      Object.assign(link, {
        name,
        conn: null,
        conditions: { delay: conditions.delay ?? 40, jitter: conditions.jitter ?? 0, loss: conditions.loss ?? 0, offset: conditions.offset ?? 0 },
        rng: rng.fork(`link-${++links}`),
        up: { last: 0 },
        down: { last: 0 },
        cutOff: false,
        welcomed: false,
        pongs: 0,
        kept: [],
        status: { state: 'connecting' },
        messageHandlers: [],
        kartHandlers: [],
        eventHandlers: [],
        statusHandlers: [],
        receivedCount: { bytes: 0, messages: 0, kartBytes: 0, eventBytes: 0 },
        welcomeSlot: 0,
        welcomeToken: token ?? null,
        localNow: () => now + link.conditions.offset,
        send(message: ClientMessage) {
          if (!link.conn) return;
          if (link.welcomed) toServer(link, message);
          else link.kept.push(message);
        },
        sendKarts(records: readonly KartRecord[]) {
          if (records.length > 0) toServerPacked(link, packKarts(records));
        },
        sendEvents(events: readonly EventRecord[]) {
          for (let k = 0; k < events.length; k += EVENT_LIMIT) toServerPacked(link, packEvents(events.slice(k, k + EVENT_LIMIT)));
        },
        onMessage(handler: (message: ServerMessage, receivedAt: number) => void) {
          link.messageHandlers.push(handler);
        },
        onKarts(handler: (records: readonly KartRecord[], receivedAt: number) => void) {
          link.kartHandlers.push(handler);
        },
        onEvents(handler: (events: readonly EventRecord[], receivedAt: number) => void) {
          link.eventHandlers.push(handler);
        },
        onStatus(handler: (status: LinkStatus) => void) {
          link.statusHandlers.push(handler);
          handler(link.status);
        },
        close() {
          if (link.conn && link.welcomed) toServer(link, { type: 'leave' });
          closeSocket(link);
          setStatus(link, { state: 'closed', why: 'left' });
        },
        cut(noticed = true) {
          if (link.conn) link.conn.lost = true;
          link.cutOff = true;
          if (!noticed) return;
          link.welcomed = false;
          setStatus(link, { state: 'connecting' });
        },
        reconnect() {
          // The old socket is given up; the server finds out when the new one says hello with the token.
          link.conn = null;
          open(link, link.welcomeToken ?? undefined);
        },
        drop() {
          closeSocket(link);
          link.cutOff = true;
          link.kartHandlers = [];
          link.eventHandlers = [];
          link.messageHandlers = [];
          link.statusHandlers = [];
        },
        give(given: readonly EventRecord[]) {
          for (const handler of link.eventHandlers) handler(given, link.localNow());
        },
      });
      Object.defineProperties(link, {
        slot: { get: () => link.welcomeSlot },
        token: { get: () => link.welcomeToken },
        state: { get: () => link.status.state },
        received: { get: () => ({ ...link.receivedCount }) },
      });
      open(link, token);
      return link;
    },
    room: () => room,
    relayed,
    events,
    closes,
    get results() {
      return results;
    },
    get resultsAt() {
      return resultsAt;
    },
  };
  return relay;
}

// ---------------------------------------------------------------- A whole online race, without the page

/** One person at their own computer. */
export interface OnlinePlayer {
  name: string;
  link: FakeLink;
  clock: Clock;
  conditions: LinkConditions;
  standIn: boolean | Skill;
  /** What they press, when no stand-in drives. */
  input: InputRecord;
  /** The race as `go` (or a welcome back mid-race) gave it. */
  race: RaceView | null;
  rejoin: KartRecord | undefined;
  /** The slot the room gave, and who it says is host. */
  slot: number;
  hostSlot: number | null;
  /** Whether the room has them watching the race. */
  watching: boolean;
  session: Session | null;
  /** Whether the page is drawing frames: false while stopped, hidden or thrown away. */
  running: boolean;
  /** Whether a session may be made for it now (a reloaded page waits while it builds the island). */
  ready: boolean;
}

export interface OnlinePlayerSpec {
  name: string;
  conditions: LinkConditions;
  /** Driven by a racer (as when not given), or by `input`. */
  standIn?: boolean | Skill;
}

/** The race an `OnlineHarness` sets going: the racers, whether with items, and the relay's seed (it draws the grid). */
export interface OnlineHarnessRace {
  racers: number;
  items: boolean;
  seed?: number;
}

/** How often a page draws. */
const FRAME = 1000 / 60;

/** A room of players at their computers, one race set going, and frames of 1/60 s for every page drawing. */
export class OnlineHarness {
  readonly relay: FakeRelay;
  readonly players: OnlinePlayer[] = [];
  private frames = 0;

  constructor(
    private readonly rapier: Rapier,
    private readonly world: WorldResult,
    private readonly cfg: GameConfig,
    specs: readonly OnlinePlayerSpec[],
    { racers, items, seed = 11 }: OnlineHarnessRace,
  ) {
    this.relay = createFakeRelay(cfg, { seed });
    // One after another, so the slots follow the order they join in.
    for (const spec of specs) {
      this.players.push(this.join(spec));
      this.wait(300);
    }
    this.wait(1000);
    this.players.forEach((p, i) => {
      if (p.slot !== i + 1) throw new Error(`${p.name} is in slot ${p.slot}, not ${i + 1}`);
    });
    const host = this.players[0]!;
    const island = { seed: world.seed, version: world.generatorVersion };
    const lapLength = world.track.candidates[world.track.winnerIndex]!.line.length;
    host.link.send({ type: 'settings', settings: { ...island, racers, skill: 'normal', items } });
    for (const p of this.players) p.link.send({ type: 'loaded', ...island, lapLength });
    host.link.send({ type: 'start' });
    while (this.players.some((p) => !p.session)) this.frame();
  }

  now(): number {
    return this.relay.now();
  }

  /** Links a computer to the room; with a token, the same page come back. */
  join(spec: OnlinePlayerSpec, token?: string): OnlinePlayer {
    const link = this.relay.connect(spec.name, spec.conditions, token);
    const p: OnlinePlayer = {
      name: spec.name,
      link,
      clock: createClock(),
      conditions: spec.conditions,
      standIn: spec.standIn ?? true,
      input: NEUTRAL_INPUT,
      race: null,
      rejoin: undefined,
      slot: 0,
      hostSlot: null,
      watching: false,
      session: null,
      running: true,
      ready: true,
    };
    const seeRoom = (room: RoomView): void => {
      p.hostSlot = room.players.find((x) => x.host)?.slot ?? p.hostSlot;
      p.watching = room.players.find((x) => x.slot === p.slot)?.status === 'watching';
    };
    link.onMessage((message, at) => {
      if (message.type === 'pong') p.clock.addPong(message.t, message.server, at);
      else if (message.type === 'welcome') {
        p.slot = message.slot;
        seeRoom(message.room);
        if (message.room.phase === 'racing' && message.room.race) p.race = message.room.race;
        p.rejoin = message.rejoin;
      } else if (message.type === 'room') seeRoom(message.room);
      else if (message.type === 'host') p.hostSlot = message.slot;
      else if (message.type === 'go') p.race = message.race;
    });
    return p;
  }

  /** One frame: the network moves on 1/60 s, then every page drawing frames its race. */
  frame(): void {
    this.frames++;
    this.relay.runTo(this.frames * FRAME);
    for (const p of this.players) {
      if (!p.running) continue;
      if (!p.session && p.race && p.ready && p.slot > 0) {
        p.session = createSession(this.rapier, this.world, this.cfg, p.link, {
          slot: p.slot,
          watching: p.watching,
          host: p.hostSlot === p.slot,
          race: p.race,
          clock: p.clock,
          ...(p.rejoin ? { rejoin: p.rejoin } : {}),
          ...(p.standIn ? { standIn: p.standIn } : {}),
        });
      }
      p.session?.frame(p.link.localNow(), p.input);
    }
  }

  /** Frames for `ms`, calling `each` after every frame. */
  wait(ms: number, each?: () => void): void {
    const until = this.now() + ms;
    while (this.now() < until) {
      this.frame();
      each?.();
    }
  }

  /** Frames until `done`, at most `limit` ms. */
  until(done: () => boolean, limit: number, each?: () => void): void {
    const end = this.now() + limit;
    while (!done() && this.now() < end) {
      this.frame();
      each?.();
    }
  }

  /** A player's page thrown away, its slot's token kept: `join` with it opens the page again. */
  throwAway(p: OnlinePlayer): string {
    const token = p.link.token!;
    p.link.drop();
    p.session!.free();
    p.running = false;
    return token;
  }

  /** Every page has the server's results. */
  resultsEverywhere(): boolean {
    return this.relay.results !== null && this.players.filter((p) => p.running && p.session).every((p) => p.session!.results !== null);
  }

  /** The laps a player's own kart has finished, as its own session has it. */
  laps(p: OnlinePlayer): number {
    return p.session?.you()?.race?.laps.length ?? 0;
  }

  free(): void {
    for (const p of this.players) p.session?.free();
  }
}

/** What every computer of an `OnlineHarness` saw happen with the race's items (M9.10), read from its session after each frame. */
export interface ItemsWatch {
  /** To be called after every frame. */
  look(): void;
  /** What one computer saw happen from shared time `from` up to `until` (ms), in order: boxes, takes, uses, hits, pops and robberies, each with its slot and step. */
  seen(p: OnlinePlayer, until: number, from?: number): string[];
  /** For each hit up to `until`, how long after it happened the last computer running showed it (ms), the soonest first. */
  hitDelays(until: number): number[];
  /** How often every computer had been without a change for 0.5 s, and what they differed in then: all are to have the same. */
  quiet(): number;
  disagreed(): string[];
}

/** Watches a race's items on every computer. Its states are compared every sixth frame, once nothing has changed for 0.5 s. */
export function watchItems(h: OnlineHarness, cfg: GameConfig): ItemsWatch {
  const QUIET = 500;
  const race = h.players[0]!.race!;
  const step = 1000 / cfg.sim.stepsPerSecond;
  const timeOf = (clock: number): number => race.startAt - cfg.sim.race.countdown * 1000 + clock * step;
  /** For each computer: everything it saw, by name, with its step and the time it was first there. */
  const saw = new Map<OnlinePlayer, Map<string, { clock: number; at: number }>>();
  const last = new Map<OnlinePlayer, { text: string; at: number }>();
  let frames = 0;
  let quiet = 0;
  const disagreed: string[] = [];
  const shown = (p: OnlinePlayer): string => {
    const { boxes, karts, things } = p.session!.items()!;
    return JSON.stringify([boxes.map((box) => box.backAt), karts.map((kart) => ({ ...kart, pressed: false })), things]);
  };
  return {
    look() {
      const now = h.now();
      const running = h.players.filter((p) => p.running && p.session);
      for (const p of running) {
        const session = p.session!;
        const { boxes, karts } = session.items()!;
        const seen = saw.get(p) ?? new Map<string, { clock: number; at: number }>();
        saw.set(p, seen);
        const note = (what: string, clock: number): void => {
          if (clock >= 0 && !seen.has(`${what} at ${clock}`)) seen.set(`${what} at ${clock}`, { clock, at: now });
        };
        boxes.forEach((box, b) => box.backAt > 0 && note(`box ${b}`, box.backAt - Math.round(cfg.items.back * cfg.sim.stepsPerSecond)));
        karts.forEach((kart, k) => {
          const slot = session.slots[k]!;
          note(`take ${slot}`, kart.tookAt);
          note(`use ${slot} ${kart.used}`, kart.usedAt);
          note(`hit ${slot}`, kart.hitAt);
          note(`pop ${slot}`, kart.poppedAt);
          note(`robbed ${slot}`, kart.robbedAt);
        });
      }
      if (++frames % 6 !== 0) return;
      const texts = running.map((p) => shown(p));
      running.forEach((p, i) => {
        if (last.get(p)?.text !== texts[i]) last.set(p, { text: texts[i]!, at: now });
      });
      if (h.relay.results || running.some((p) => last.get(p)!.at > now - QUIET)) return;
      quiet++;
      texts.forEach((text, i) => {
        if (text !== texts[0]) disagreed.push(`${running[i]!.name} at ${((now - race.startAt) / 1000).toFixed(1)} s: ${text}\n  ${running[0]!.name}: ${texts[0]}`);
      });
    },
    seen: (p, until, from = 0) =>
      [...(saw.get(p) ?? [])]
        .filter(([, { clock }]) => timeOf(clock) <= until && timeOf(clock) >= from)
        .sort(([a, x], [b, y]) => x.clock - y.clock || (a < b ? -1 : 1))
        .map(([what]) => what),
    hitDelays(until) {
      const latest = new Map<string, number>();
      for (const seen of saw.values()) {
        for (const [what, { clock, at }] of seen) {
          if (what.startsWith('hit') && timeOf(clock) <= until) latest.set(what, Math.max(latest.get(what) ?? 0, at - timeOf(clock)));
        }
      }
      return [...latest.values()].sort((a, b) => a - b);
    },
    quiet: () => quiet,
    disagreed: () => disagreed,
  };
}
