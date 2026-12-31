/**
 * The game server (M8.3) through `wrangler dev`, as games reach it: rooms made over HTTP, players over WebSockets.
 * Node's own `WebSocket` and `fetch`; no browser. Run with `npm run server:test` (playwright.server.config.ts starts
 * the server on port 8788 with `ROOM_TEST` on, so a test room may ask for its timers sped up).
 */
import { expect, test } from '@playwright/test';
import { PROTOCOL, ROOM_LETTERS, decodeServer, encodeMessage, packEvents, packKarts, unpackBinary } from '../src/net/protocol';
import { createRoom as newRoom, roomView, stepRoom, type RoomState } from '../src/net/room';
import { SAVE_EVERY, savesNow } from '../server/saves';
import { broughtUpToDate } from '../server/stored';
import type { ClientMessage, EventRecord, KartRecord, LinkStatus, RoomView, ServerMessage } from '../src/net/types';
import { createRoom as createRoomOverLink, createServerLink, type RoomDeps } from '../src/app/online';
import { config } from '../src/config';

const HTTP = 'http://127.0.0.1:8788';
const WS = 'ws://127.0.0.1:8788';
/** The game on the development server: one of the addresses the server lets in. */
const ORIGIN = 'http://127.0.0.1:5173';

type Message<K extends ServerMessage['type']> = Extract<ServerMessage, { type: K }>;

/** One game's connection to a room, keeping everything it is sent. */
class Client {
  readonly ws: WebSocket;
  readonly messages: ServerMessage[] = [];
  /** Each binary message's records, while `keep` is on. */
  readonly karts: KartRecord[][] = [];
  /** Each event message's events (M9). */
  readonly events: EventRecord[][] = [];
  keep = true;
  /** Per sending slot: records received, and records that came in out of order (by their `time`). */
  readonly heard = new Map<number, { count: number; last: number; disorder: number }>();
  closed: { code: number; reason: string } | null = null;
  readonly opened: Promise<void>;
  slot = 0;
  token = '';

  constructor(code: string, origin: string | null = ORIGIN) {
    const init = origin === null ? undefined : { headers: { Origin: origin } };
    this.ws = new WebSocket(`${WS}/rooms/${code}`, init as unknown as string[]);
    this.ws.binaryType = 'arraybuffer';
    this.ws.onmessage = (event: MessageEvent) => {
      if (typeof event.data === 'string') {
        const message = decodeServer(event.data);
        if (message) this.messages.push(message);
        return;
      }
      const binary = unpackBinary(new Uint8Array(event.data as ArrayBuffer));
      if (binary?.kind === 'event') this.events.push(binary.events);
      if (binary?.kind !== 'karts') return;
      if (this.keep) this.karts.push(binary.records);
      for (const record of binary.records) {
        const h = this.heard.get(record.slot) ?? { count: 0, last: -1, disorder: 0 };
        if (record.time <= h.last) h.disorder += 1;
        h.count += 1;
        h.last = record.time;
        this.heard.set(record.slot, h);
      }
    };
    this.ws.onclose = (event: CloseEvent) => (this.closed = { code: event.code, reason: event.reason });
    this.opened = new Promise((resolve, reject) => {
      this.ws.onopen = () => resolve();
      this.ws.onerror = () => reject(new Error('The WebSocket did not open'));
    });
  }

  send(message: ClientMessage): void {
    this.ws.send(encodeMessage(message));
  }

  sendKarts(records: readonly KartRecord[]): void {
    this.ws.send(packKarts(records));
  }

  sendEvents(events: readonly EventRecord[]): void {
    this.ws.send(packEvents(events));
  }

  /** The newest message of a type, once one has come. */
  async next<K extends ServerMessage['type']>(type: K, timeout = 10_000): Promise<Message<K>> {
    return waitFor(`a "${type}" message`, () => this.latest(type), timeout);
  }

  latest<K extends ServerMessage['type']>(type: K): Message<K> | undefined {
    return this.messages.filter((m): m is Message<K> => m.type === type).at(-1);
  }

  /** The room as last sent to it, in a welcome or a room message. */
  view(): RoomView | undefined {
    const last = this.messages.filter((m) => m.type === 'welcome' || m.type === 'room').at(-1);
    return last && (last.type === 'welcome' || last.type === 'room') ? last.room : undefined;
  }

  /** Why it was refused, once its socket has closed. */
  async refusal(): Promise<string> {
    await waitFor('the socket to close', () => this.closed);
    return this.latest('refused')?.why ?? `closed without a reason (${this.closed!.code})`;
  }
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor<T>(what: string, get: () => T, timeout = 10_000): Promise<NonNullable<T>> {
  const end = Date.now() + timeout;
  for (;;) {
    const value = get();
    if (value) return value as NonNullable<T>;
    if (Date.now() > end) throw new Error(`Timed out waiting for ${what}`);
    await sleep(10);
  }
}

/** A new room's code. `speed` (test rooms only) runs its timers that many times faster. */
async function createRoom(speed?: number): Promise<string> {
  const response = await fetch(`${HTTP}/rooms`, {
    method: 'POST',
    headers: { Origin: ORIGIN, 'Content-Type': 'application/json' },
    body: speed === undefined ? undefined : JSON.stringify({ speed }),
  });
  expect(response.status).toBe(201);
  const { code } = (await response.json()) as { code: string };
  return code;
}

/** A player in: connected, said hello, welcomed. */
async function join(code: string, name: string, token?: string): Promise<Client> {
  const client = new Client(code);
  await client.opened;
  client.send(token === undefined ? { type: 'hello', protocol: PROTOCOL, name } : { type: 'hello', protocol: PROTOCOL, name, token });
  const welcome = await client.next('welcome');
  client.slot = welcome.slot;
  client.token = welcome.token;
  return client;
}

/** Players joined one after the other, so their slots are 1, 2, 3... in order. */
async function joinAll(code: string, count: number): Promise<Client[]> {
  const clients: Client[] = [];
  for (let k = 0; k < count; k++) clients.push(await join(code, `Player ${k + 1}`));
  return clients;
}

/** The host picks seed 7 with no racers, everyone loads it, the host presses Start: every player has "go". */
async function startRace(clients: Client[]): Promise<Message<'go'>> {
  const host = clients[0]!;
  host.send({ type: 'settings', settings: { seed: 7, version: 1, racers: 0, skill: 'normal', items: true } });
  for (const c of clients) c.send({ type: 'loaded', seed: 7, version: 1, lapLength: 1000 });
  await waitFor('everyone ready', () => {
    const view = host.view();
    return view?.settings.seed === 7 && view.players.length === clients.length && view.players.every((p) => p.status === 'ready');
  });
  host.send({ type: 'start' });
  const gos = await Promise.all(clients.map((c) => c.next('go')));
  return gos[0]!;
}

/** A kart record of `slot`; `time` doubles as its number in a run of messages. */
function kart(slot: number, time: number): KartRecord {
  return {
    slot,
    time,
    position: { x: slot, y: 1, z: time % 1000 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    velocity: { x: 12, y: 0, z: 0 },
    spin: { x: 0, y: 0, z: 0 },
    steer: 0,
    drift: { phase: 'none', dir: 0, tier: 0, boostTier: 0 },
    flags: { passing: false, respawning: false },
    race: { phase: 'racing', started: true, missed: false, laps: 0, next: 1, along: 10, total: 0 },
    item: 0,
    effect: 0,
  };
}

/** An item event of `slot` at `time` (the server's clock); `id` its number in a run of them. */
function news(slot: number, id: number, time = 1234.5): EventRecord {
  return { type: 'use', slot, time, item: 5, id, along: 321.5, off: -2.25, other: 1 };
}

function closeAll(clients: Client[]): void {
  for (const c of clients) c.ws.close();
}

test('the server answers at its root', async () => {
  const response = await fetch(`${HTTP}/`);
  expect(response.status).toBe(200);
});

test('a room is made, three join, and a kart message reaches the other two, stamped with its sender\'s slot, never its sender', async () => {
  const response = await fetch(`${HTTP}/rooms`, { method: 'POST', headers: { Origin: ORIGIN } });
  expect(response.status).toBe(201);
  expect(response.headers.get('access-control-allow-origin')).toBe(ORIGIN);
  const { code } = (await response.json()) as { code: string };
  expect(code).toHaveLength(4);
  for (const letter of code) expect(ROOM_LETTERS).toContain(letter);

  const clients = await joinAll(code, 3);
  const [a, b, c] = clients as [Client, Client, Client];
  expect(clients.map((x) => x.slot)).toEqual([1, 2, 3]);
  expect(a.view()!.players.find((p) => p.slot === 1)!.host).toBe(true);
  await startRace(clients);

  b.sendKarts([kart(b.slot, 1)]);
  await waitFor('b\'s kart at a and c', () => a.karts.length === 1 && c.karts.length === 1);
  expect(a.karts[0]).toHaveLength(1);
  expect(a.karts[0]![0]!.slot).toBe(2);
  expect(a.karts[0]![0]!.time).toBe(1);
  expect(c.karts[0]![0]!.slot).toBe(2);

  // A record claiming another player's slot is not passed on; the host's own is.
  b.sendKarts([kart(3, 2)]);
  a.sendKarts([kart(a.slot, 3)]);
  await waitFor('a\'s kart at b and c', () => b.karts.length === 1 && c.karts.length === 2);
  await sleep(300);
  expect(b.karts.map((m) => m[0]!.slot)).toEqual([1]);
  expect(a.karts.map((m) => m[0]!.slot)).toEqual([2]);
  expect(c.karts.map((m) => m.map((r) => [r.slot, r.time]))).toEqual([[[2, 1]], [[1, 3]]]);

  // The shared clock's pings are answered with the server's time.
  const before = Date.now();
  a.send({ type: 'ping', t: 1234 });
  const pong = await a.next('pong');
  expect(pong.t).toBe(1234);
  expect(Math.abs(pong.server - before)).toBeLessThan(5000);
  closeAll(clients);
});

test('item events (M9.4) reach the other two in order, never their sender, and only for the sender\'s own kart', async () => {
  const code = await createRoom();
  const clients = await joinAll(code, 3);
  const [a, b, c] = clients as [Client, Client, Client];
  await startRace(clients);

  // Twenty messages of two (the 40 a second the room passes on), a kart between them, and in the middle one claiming
  // another player's slot and one dated a minute ahead.
  const now = Date.now();
  for (let k = 0; k < 20; k++) {
    b.sendEvents([news(2, 2 * k, now), news(2, 2 * k + 1, now)]);
    if (k === 10) b.sendEvents([news(3, 999, now), news(2, 998, now + 60_000)]);
    if (k % 4 === 0) b.sendKarts([kart(2, k + 1)]);
  }
  const all = Array.from({ length: 40 }, (_, id) => news(2, id, now));
  await waitFor('b\'s events at a and c', () => a.events.flat().length >= 40 && c.events.flat().length >= 40);
  // One back the other way, so anything meant for b has come by now.
  a.sendEvents([news(1, 7, now)]);
  await waitFor('a\'s event at b and c', () => b.events.length === 1 && c.events.flat().length === 41);
  expect(a.events.flat()).toEqual(all);
  expect(b.events).toEqual([[news(1, 7, now)]]);
  expect(c.events.flat()).toEqual([...all, news(1, 7, now)]);
  for (const x of clients) expect(x.closed).toBeNull();
  closeAll(clients);
});

test('item events are no reason to write to storage; karts still are, once a second (M9.4)', () => {
  const events = { type: 'events', conn: 'c', events: [news(1, 1)], bytes: 24 } as const;
  const karts = { type: 'karts', conn: 'c', records: [kart(1, 1)], bytes: 59 } as const;
  const passedOn = [{ kind: 'events', to: ['d'], events: [news(1, 1)] }] as const;
  expect(savesNow({ ...events, events: [...events.events] }, passedOn, 60_000)).toBe(false);
  expect(savesNow({ ...karts, records: [...karts.records] }, [], SAVE_EVERY)).toBe(true);
  expect(savesNow({ ...karts, records: [...karts.records] }, [], SAVE_EVERY - 1)).toBe(false);
  // Something told on the same step (the host handed on, say) is still saved at once.
  expect(savesNow({ ...events, events: [...events.events] }, [...passedOn, { kind: 'send', to: ['d'], message: { type: 'host', slot: 2 } }], 0)).toBe(true);
});

test('a room stored by version 1.2.0, from before the items, is brought up to date as it is read (M9.4)', () => {
  // A room mid-race as today's rules keep it, then as 1.2.0 kept it: without the fields added since.
  const rules = { online: config.online, sim: config.sim };
  let room = newRoom('ABCD', 1000);
  const hello = { type: 'hello', protocol: PROTOCOL, name: 'Ana' } as const;
  room = stepRoom(room, { type: 'join', conn: 'a', hello }, 1000, () => 0.5, rules).room;
  room = stepRoom(room, { type: 'message', conn: 'a', message: { type: 'loaded', seed: 0, version: 1, lapLength: 1000 }, bytes: 60 }, 1100, () => 0.5, rules).room;
  const old = (from: RoomState): RoomState => {
    const copy = JSON.parse(JSON.stringify(from)) as { settings: { items?: boolean }; race: { items?: boolean } | null; members: { eventCount?: number }[] };
    delete copy.settings.items;
    if (copy.race) delete copy.race.items;
    for (const m of copy.members) delete m.eventCount;
    return copy as unknown as RoomState;
  };
  const readable = (r: RoomState) => decodeServer(encodeMessage({ type: 'welcome', slot: 1, token: 'tok', room: roomView(r) })) !== null;

  // In the lobby: items on, as for a new room, and no race to fill.
  const lobby = old(room);
  expect(readable(lobby)).toBe(false);
  expect(broughtUpToDate(lobby)).toEqual(room);
  expect(readable(broughtUpToDate(lobby))).toBe(true);
  expect(lobby.settings.items).toBeUndefined(); // the one given is left as it was

  // Racing: the race under way was started without items, and stays so; the next has them.
  room = stepRoom(room, { type: 'message', conn: 'a', message: { type: 'start' }, bytes: 20 }, 1200, () => 0.5, rules).room;
  expect(room.phase).toBe('racing');
  const racing = old(room);
  expect(readable(racing)).toBe(false);
  expect(broughtUpToDate(racing)).toEqual({ ...room, race: { ...room.race!, items: false } });
  expect(readable(broughtUpToDate(racing))).toBe(true);

  // One stored by this version is left as it is, whichever way its items are set.
  for (const items of [true, false]) {
    const now: RoomState = { ...room, settings: { ...room.settings, items }, race: { ...room.race!, items: !items } };
    expect(broughtUpToDate(now)).toEqual(now);
  }
});

test('the host\'s socket closed mid-race makes the next player host', async () => {
  const code = await createRoom();
  const clients = await joinAll(code, 3);
  const [a, b, c] = clients as [Client, Client, Client];
  await startRace(clients);
  a.ws.close();
  expect((await b.next('host')).slot).toBe(2);
  expect((await c.next('host')).slot).toBe(2);
  await waitFor('b shown as host', () => b.view()?.players.find((p) => p.slot === 2)?.host);
  closeAll([b, c]);
});

test('a player back mid-race with their token has their slot and their kart\'s last record', async () => {
  const code = await createRoom();
  const clients = await joinAll(code, 2);
  const [a, b] = clients as [Client, Client];
  const go = await startRace(clients);
  b.sendKarts([kart(b.slot, 42)]);
  await waitFor('b\'s kart at a', () => a.karts.length === 1);
  b.ws.close();
  await waitFor('b gone', () => a.view()?.players.find((p) => p.slot === 2)?.status === 'gone');

  const back = await join(code, 'Back again', b.token);
  const welcome = back.latest('welcome')!;
  expect(welcome.slot).toBe(2);
  expect(welcome.rejoin?.slot).toBe(2);
  expect(welcome.rejoin?.time).toBe(42);
  expect(welcome.room.race?.startAt).toBe(go.race.startAt);
  closeAll([a, back]);
});

test('an unknown code, a 9th player, another message version and a foreign address are refused', async () => {
  // An unknown code: one never opened (a random one), and one that cannot be a code.
  const unopened = Array.from({ length: 4 }, () => ROOM_LETTERS[Math.floor(Math.random() * ROOM_LETTERS.length)]).join('');
  expect(await new Client(unopened).refusal()).toBe('unknown');
  expect(await new Client('AB1').refusal()).toBe('unknown');

  // A 9th player.
  const code = await createRoom();
  const eight = await joinAll(code, 8);
  expect(eight.map((c) => c.slot)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  const ninth = new Client(code);
  await ninth.opened;
  ninth.send({ type: 'hello', protocol: PROTOCOL, name: 'Ninth' });
  expect(await ninth.refusal()).toBe('full');
  closeAll(eight);

  // Another message version: a newer one, and version 1.2's, from before the power-ups.
  for (const protocol of [PROTOCOL + 1, 1]) {
    const other = new Client(await createRoom());
    await other.opened;
    other.send({ type: 'hello', protocol, name: 'Old page' });
    expect(await other.refusal()).toBe('protocol');
  }

  // A foreign address, or none, at the socket and when making a room.
  const open = await createRoom();
  expect(await new Client(open, 'https://example.com').refusal()).toBe('origin');
  expect(await new Client(open, null).refusal()).toBe('origin');
  const foreign = await fetch(`${HTTP}/rooms`, { method: 'POST', headers: { Origin: 'https://example.com' } });
  expect(foreign.status).toBe(403);
  expect(foreign.headers.get('access-control-allow-origin')).toBeNull();
  const none = await fetch(`${HTTP}/rooms`, { method: 'POST' });
  expect(none.status).toBe(403);
  // A browser's question before a POST with a JSON body is answered for the game's own address.
  const preflight = await fetch(`${HTTP}/rooms`, {
    method: 'OPTIONS',
    headers: { Origin: ORIGIN, 'Access-Control-Request-Method': 'POST', 'Access-Control-Request-Headers': 'content-type' },
  });
  expect(preflight.status).toBe(204);
  expect(preflight.headers.get('access-control-allow-origin')).toBe(ORIGIN);
});

test('the game\'s own link (M8.6b) makes a room, two join, karts go both ways, pings are answered, and leaving shows', async () => {
  // As a page on the development server: every request with its address.
  const fetchAsGame: RoomDeps['fetch'] = (url, init) => fetch(url, { ...init, headers: { Origin: ORIGIN } });
  class GameSocket extends WebSocket {
    constructor(url: string) {
      super(url, { headers: { Origin: ORIGIN } } as unknown as string[]);
    }
  }
  const made = await createRoomOverLink(HTTP, { fetch: fetchAsGame });
  expect('code' in made).toBe(true);
  const code = (made as { code: string }).code;

  /** One game's link and everything it was told. */
  const player = (name: string) => {
    const link = createServerLink(HTTP, code, name, config.online, { WebSocket: GameSocket, storage: null });
    const seen = { statuses: [] as LinkStatus[], messages: [] as ServerMessage[], karts: [] as KartRecord[] };
    link.onStatus((s) => seen.statuses.push(s));
    link.onMessage((m) => seen.messages.push(m));
    link.onKarts((records) => seen.karts.push(...records));
    const latest = <K extends ServerMessage['type']>(type: K) => seen.messages.filter((m): m is Message<K> => m.type === type).at(-1);
    const view = () => {
      const last = seen.messages.filter((m) => m.type === 'welcome' || m.type === 'room').at(-1);
      return last && (last.type === 'welcome' || last.type === 'room') ? last.room : undefined;
    };
    return { link, seen, latest, view };
  };

  const a = player('Ana');
  const aWelcome = await waitFor('Ana welcomed', () => a.latest('welcome'));
  const b = player('Ben');
  const bWelcome = await waitFor('Ben welcomed', () => b.latest('welcome'));
  expect([aWelcome.slot, bWelcome.slot]).toEqual([1, 2]);
  expect(a.seen.statuses).toEqual([{ state: 'connecting' }, { state: 'open' }]);
  expect(b.seen.statuses).toEqual([{ state: 'connecting' }, { state: 'open' }]);
  const names = await waitFor('both in the room at Ana', () => {
    const players = a.view()?.players;
    return players?.length === 2 ? players.map((p) => [p.slot, p.name]) : null;
  });
  expect(names).toEqual([
    [1, 'Ana'],
    [2, 'Ben'],
  ]);

  // The link pinged as soon as it was in, and the server answered.
  const pong = await waitFor('a pong', () => a.latest('pong'));
  expect(Math.abs(pong.server - Date.now())).toBeLessThan(5000);

  // A race, so the room passes karts on.
  a.link.send({ type: 'settings', settings: { seed: 7, version: 1, racers: 0, skill: 'normal', items: true } });
  a.link.send({ type: 'loaded', seed: 7, version: 1, lapLength: 1000 });
  b.link.send({ type: 'loaded', seed: 7, version: 1, lapLength: 1000 });
  await waitFor('both ready', () => a.view()?.settings.seed === 7 && a.view()!.players.every((p) => p.status === 'ready'));
  a.link.send({ type: 'start' });
  await waitFor('go at both', () => a.latest('go') && b.latest('go'));

  b.link.sendKarts([kart(2, 11)]);
  a.link.sendKarts([kart(1, 22)]);
  await waitFor('each kart at the other', () => a.seen.karts.length === 1 && b.seen.karts.length === 1);
  expect([a.seen.karts[0]!.slot, a.seen.karts[0]!.time]).toEqual([2, 11]);
  expect([b.seen.karts[0]!.slot, b.seen.karts[0]!.time]).toEqual([1, 22]);

  // Ben leaves: the link says so, and Ana's room shows him gone.
  b.link.close();
  expect(b.seen.statuses.at(-1)).toEqual({ state: 'closed', why: 'left' });
  await waitFor('Ben gone at Ana', () => {
    const ben = a.view()?.players.find((p) => p.slot === 2);
    return ben === undefined || ben.status === 'gone' || ben.status === 'left';
  });
  a.link.close();
});

test('an empty room closes once its idle time has passed', async () => {
  // 200 times faster: `online.idleClose` 600 s becomes 3 s.
  const code = await createRoom(200);
  const first = await join(code, 'First');
  first.ws.close();
  await sleep(1000);
  // Not yet closed: someone can still come in (which starts its idle time again).
  const second = await join(code, 'Second');
  second.ws.close();
  await waitFor('the second socket closed', () => second.closed);
  await sleep(4500);
  const late = new Client(code);
  expect(await late.refusal()).toBe('unknown');
});

test('a 5-minute race\'s worth of kart messages from 8 connections passes without one dropped', async () => {
  // Sped up 10 times: the room's timers and its message limit (60 a second becomes 600) with it. Each connection
  // sends its kart 20 times a second of race (every 3 steps at 60), so every 5 ms here: 6,000 messages each in 30 s.
  const speed = 10;
  const raceSeconds = 300;
  const perSecond = 20;
  const count = raceSeconds * perSecond;
  const every = 1000 / perSecond / speed;
  const code = await createRoom(speed);
  const clients = await joinAll(code, 8);
  for (const c of clients) c.keep = false;
  await startRace(clients);

  const started = Date.now();
  await Promise.all(
    clients.map(async (c) => {
      let from = performance.now();
      let sent = 0;
      while (sent < count) {
        // Keep to the schedule; after a stall, carry on from now rather than rushing to catch up (the limit is per second).
        let due = Math.min(count, Math.floor((performance.now() - from) / every) + 1);
        if (due - sent > 20) {
          from = performance.now() - sent * every;
          due = sent + 1;
        }
        while (sent < due) c.sendKarts([kart(c.slot, ++sent)]);
        await sleep(1);
      }
    }),
  );
  const sentIn = Date.now() - started;
  await waitFor(
    'every message at every other connection',
    () => clients.every((c) => clients.every((o) => o === c || c.heard.get(o.slot)?.count === count)),
    60_000,
  ).catch(() => undefined);
  const deliveredIn = Date.now() - started;

  let received = 0;
  for (const c of clients) {
    expect(c.closed).toBeNull();
    expect(c.latest('refused')).toBeUndefined();
    for (const o of clients) {
      if (o === c) {
        expect(c.heard.get(c.slot)).toBeUndefined();
        continue;
      }
      const h = c.heard.get(o.slot);
      expect(h?.count, `slot ${c.slot} hearing slot ${o.slot}`).toBe(count);
      expect(h?.disorder).toBe(0);
      received += h?.count ?? 0;
    }
  }
  console.log(`8 connections: ${8 * count} kart messages sent in ${(sentIn / 1000).toFixed(1)} s, ${received} received (${(deliveredIn / 1000).toFixed(1)} s), none dropped`);
  closeAll(clients);
});
