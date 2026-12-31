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
 */
import type { GameConfig } from '../config';
import { createRng, type Rng } from '../core/rng';
import { decodeClient, decodeServer, encodeMessage, EVENT_LIMIT, packEvents, packKarts, PROTOCOL, unpackBinary } from '../net/protocol';
import { createRoom, stepRoom, type RoomState } from '../net/room';
import type { ClientMessage, ConnId, EventRecord, KartRecord, Link, LinkStatus, RefuseReason, ResultLine, RoomEvent, ServerMessage } from '../net/types';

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
  /** Cut off from now: nothing gets through either way, what is on its way included. */
  cut(): void;
  /** The cut over: connects again with its token (`hello` with it), as the page's link does after a drop. */
  reconnect(): void;
  /** The page thrown away: its socket closes after what it already sent, with no `leave`. Nothing more reaches it. */
  drop(): void;
}

/** Kart records the server took from one game and passed on. */
export interface Relayed {
  /** Server time it arrived. */
  at: number;
  /** The link's name. */
  from: string;
  records: readonly KartRecord[];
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
    for (const handler of link.messageHandlers) handler(message, at);
    if (message.type === 'welcome' && link.status.state !== 'open') {
      setStatus(link, { state: 'open' });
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
        },
        close() {
          if (link.conn && link.welcomed) toServer(link, { type: 'leave' });
          closeSocket(link);
          setStatus(link, { state: 'closed', why: 'left' });
        },
        cut() {
          if (link.conn) link.conn.lost = true;
          link.cutOff = true;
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
