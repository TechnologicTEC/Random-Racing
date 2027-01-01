import { describe, expect, it } from 'vitest';
import { config } from '../config';
import { decodeClient, encodeMessage, EVENT_LIMIT, packEvents, packKarts, PROTOCOL, unpackBinary } from '../net/protocol';
import type { ClientMessage, EventRecord, KartRecord, LinkStatus, RefuseReason, RoomView, ServerMessage } from '../net/types';
import { busyMessage, createRoom, createServerLink, linkProblem, type LinkOptions, type SocketLike } from './online';

// ---------------------------------------------------------------- Fakes: a clock with timers, a WebSocket, storage

/** The game's own clock and its timers, moved on by hand. */
function fakeTime() {
  let now = 0;
  let nextId = 1;
  const timers = new Map<number, { at: number; fn: () => void }>();
  return {
    now: () => now,
    setTimeout: (fn: () => void, ms: number): number => {
      const id = nextId++;
      timers.set(id, { at: now + ms, fn });
      return id;
    },
    clearTimeout: (id: unknown): void => void timers.delete(id as number),
    /** Moves the clock on by `ms`, running each timer when its time comes. */
    advance(ms: number): void {
      const end = now + ms;
      for (;;) {
        let first: [number, { at: number; fn: () => void }] | null = null;
        for (const entry of timers) if (entry[1].at <= end && (first === null || entry[1].at < first[1].at)) first = entry;
        if (first === null) break;
        timers.delete(first[0]);
        now = first[1].at;
        first[1].fn();
      }
      now = end;
    },
  };
}

class FakeSocket implements SocketLike {
  static made: FakeSocket[] = [];
  binaryType = 'blob';
  onopen: ((ev: Event) => unknown) | null = null;
  onmessage: ((ev: MessageEvent) => unknown) | null = null;
  onclose: ((ev: CloseEvent) => unknown) | null = null;
  onerror: ((ev: Event) => unknown) | null = null;
  sent: (string | Uint8Array)[] = [];
  closed = false;
  constructor(public url: string) {
    FakeSocket.made.push(this);
  }
  send(data: string | Uint8Array): void {
    if (this.closed) throw new Error('sent on a closed socket');
    this.sent.push(data);
  }
  close(): void {
    this.closed = true;
  }
  /** The server's side: the socket opens. */
  open(): void {
    this.onopen?.({} as Event);
  }
  receive(message: ServerMessage | Uint8Array): void {
    const data = message instanceof Uint8Array ? message.slice().buffer : encodeMessage(message);
    this.onmessage?.({ data } as MessageEvent);
  }
  /** The connection drops (or never opened): the browser fires an error, then the close. */
  drop(): void {
    this.closed = true;
    this.onerror?.({} as Event);
    this.onclose?.({} as CloseEvent);
  }
  /** What the game sent as room messages, in order. */
  messages(): ClientMessage[] {
    return this.sent.filter((d): d is string => typeof d === 'string').map((d) => decodeClient(d)!);
  }
}

function fakeStorage(): Pick<Storage, 'getItem' | 'setItem' | 'removeItem'> & { items: Map<string, string> } {
  const items = new Map<string, string>();
  return { items, getItem: (k) => items.get(k) ?? null, setItem: (k, v) => void items.set(k, v), removeItem: (k) => void items.delete(k) };
}

const ROOM: RoomView = {
  code: 'KWPT',
  phase: 'lobby',
  players: [{ slot: 1, name: 'Tane', host: true, status: 'ready' }],
  settings: { seed: 7, version: 1, racers: 3, skill: 'normal', items: true },
  race: null,
  endsAt: null,
};

const RECORD: KartRecord = {
  slot: 2,
  time: 1234.5,
  position: { x: 1, y: 2, z: 3 },
  rotation: { x: 0, y: 0, z: 0, w: 1 },
  velocity: { x: 10, y: 0, z: -2 },
  spin: { x: 0, y: 0.5, z: 0 },
  steer: -40,
  drift: { phase: 'slide', dir: 1, tier: 2, boostTier: 0 },
  flags: { passing: false, respawning: false },
  race: { phase: 'racing', started: true, missed: false, laps: 1, next: 3, along: 412.5, total: 0 },
  item: 0,
  effect: 0,
};

const EVENT: EventRecord = { type: 'use', slot: 2, time: 1234.5, item: 5, id: 678, along: 321.5, off: -2.25, other: 1 };

const welcome = (token = 'tok-1'): ServerMessage => ({ type: 'welcome', slot: 1, token, room: ROOM });

function setUp(extra: Partial<LinkOptions> = {}) {
  FakeSocket.made = [];
  const time = fakeTime();
  const storage = fakeStorage();
  const options: LinkOptions = {
    WebSocket: FakeSocket,
    now: time.now,
    setTimeout: time.setTimeout,
    clearTimeout: time.clearTimeout,
    storage,
    ...extra,
  };
  const link = createServerLink('https://rooms.example.dev', 'KWPT', 'Tane', config.online, options);
  const statuses: LinkStatus[] = [];
  link.onStatus((s) => statuses.push(s));
  const messages: { message: ServerMessage; at: number }[] = [];
  link.onMessage((message, at) => messages.push({ message, at }));
  const socket = (k = FakeSocket.made.length - 1): FakeSocket => FakeSocket.made[k];
  return { link, time, storage, statuses, messages, socket };
}

// ---------------------------------------------------------------- The link

describe('the link to the game server', () => {
  it('opens the room\'s socket from the server address, reading binary as array buffers', () => {
    const { socket } = setUp();
    expect(socket().url).toBe('wss://rooms.example.dev/rooms/KWPT');
    expect(socket().binaryType).toBe('arraybuffer');
    FakeSocket.made = [];
    createServerLink('http://127.0.0.1:8787/', 'ABCD', 'Ana', config.online, { WebSocket: FakeSocket, storage: fakeStorage(), ...fakeTime() });
    expect(FakeSocket.made[0].url).toBe('ws://127.0.0.1:8787/rooms/ABCD');
  });

  it('says connecting, then hello once open, then open on the welcome, with a ping straight after', () => {
    const { socket, statuses, messages, time } = setUp();
    expect(statuses).toEqual([{ state: 'connecting' }]);
    expect(socket().sent).toEqual([]);
    time.advance(30);
    socket().open();
    expect(socket().messages()).toEqual([{ type: 'hello', protocol: PROTOCOL, name: 'Tane' }]);
    time.advance(40);
    socket().receive(welcome());
    expect(statuses).toEqual([{ state: 'connecting' }, { state: 'open' }]);
    expect(messages).toEqual([{ message: welcome(), at: 70 }]);
    expect(socket().messages()).toEqual([
      { type: 'hello', protocol: PROTOCOL, name: 'Tane' },
      { type: 'ping', t: 70 },
    ]);
  });

  it('keeps messages sent before the welcome and sends them after it, in order', () => {
    const { link, socket } = setUp();
    link.send({ type: 'settings', settings: ROOM.settings });
    socket().open();
    link.send({ type: 'start' });
    expect(socket().messages().map((m) => m.type)).toEqual(['hello']);
    socket().receive(welcome());
    expect(socket().messages().map((m) => m.type)).toEqual(['hello', 'ping', 'settings', 'start']);
    link.send({ type: 'loaded', seed: 7, version: 1, lapLength: 1500 });
    expect(socket().messages().at(-1)).toEqual({ type: 'loaded', seed: 7, version: 1, lapLength: 1500 });
  });

  it('pings every 0.2 s while the clock is not settled, then every pingEvery, with the game\'s own time', () => {
    let settled = false;
    const { socket, time } = setUp({ fastPings: () => !settled });
    socket().open();
    socket().receive(welcome());
    const pings = () => socket().messages().filter((m) => m.type === 'ping');
    time.advance(1000);
    expect(pings().map((m) => (m as { t: number }).t)).toEqual([0, 200, 400, 600, 800, 1000]);
    settled = true;
    time.advance(200);
    expect(pings()).toHaveLength(7); // the ping at 1200 was already due; the next waits pingEvery
    time.advance(config.online.pingEvery * 1000 - 1);
    expect(pings()).toHaveLength(7);
    time.advance(1);
    expect(pings()).toHaveLength(8);
    expect(pings().at(-1)).toEqual({ type: 'ping', t: 1200 + config.online.pingEvery * 1000 });
  });

  it('pings quickly until five pongs are back when the caller gives no clock', () => {
    const { socket, time } = setUp();
    socket().open();
    socket().receive(welcome());
    const pings = () => socket().messages().filter((m) => m.type === 'ping').length;
    for (let k = 0; k < 5; k++) {
      socket().receive({ type: 'pong', t: time.now(), server: 5000 });
      time.advance(200);
    }
    expect(pings()).toBe(6);
    time.advance(1000);
    expect(pings()).toBe(6);
    time.advance(1000);
    expect(pings()).toBe(7);
  });

  it('passes pongs and every room message on with the game\'s time it came; unreadable text is dropped', () => {
    const { socket, time, messages } = setUp();
    socket().open();
    socket().receive(welcome());
    time.advance(55);
    socket().receive({ type: 'pong', t: 0, server: 90_000 });
    socket().onmessage?.({ data: '{"type":"nonsense"}' } as MessageEvent);
    socket().onmessage?.({ data: 'not json' } as MessageEvent);
    socket().receive({ type: 'host', slot: 1 });
    expect(messages.map((m) => [m.message.type, m.at])).toEqual([
      ['welcome', 0],
      ['pong', 55],
      ['host', 55],
    ]);
  });

  it('sends karts packed and hands karts received on; unreadable binary is ignored, and events are not karts', () => {
    const { link, socket, time } = setUp();
    const got: { records: readonly KartRecord[]; at: number }[] = [];
    link.onKarts((records, at) => got.push({ records, at }));
    link.sendKarts([RECORD]); // not open yet: dropped, never kept
    socket().open();
    socket().receive(welcome());
    link.sendKarts([RECORD]);
    const binary = socket().sent.filter((d): d is Uint8Array => d instanceof Uint8Array);
    expect(binary).toHaveLength(1);
    expect(unpackBinary(binary[0])).toEqual(unpackBinary(packKarts([RECORD])));
    time.advance(20);
    socket().receive(packKarts([RECORD, { ...RECORD, slot: 3 }]));
    socket().receive(Uint8Array.from([2, 1, 0])); // an event message of the wrong length
    socket().receive(Uint8Array.from([9, 1]));
    socket().receive(packEvents([EVENT]));
    expect(got).toHaveLength(1);
    expect(got[0].at).toBe(20);
    expect(got[0].records.map((r) => r.slot)).toEqual([2, 3]);
  });

  it('sends events packed and hands events received on to every handler, with the time they came (M9.4)', () => {
    const { link, socket, time } = setUp();
    const got: { events: readonly EventRecord[]; at: number }[] = [];
    const also: number[] = [];
    let karts = 0;
    link.onEvents((events, at) => got.push({ events, at }));
    link.onEvents((events) => also.push(events.length));
    link.onKarts(() => karts++);
    socket().open();
    socket().receive(welcome());
    const list: EventRecord[] = [EVENT, { ...EVENT, type: 'hit', slot: 3 }];
    link.sendEvents(list);
    const binary = socket().sent.filter((d): d is Uint8Array => d instanceof Uint8Array);
    expect(binary.map((b) => unpackBinary(b))).toEqual([{ kind: 'event', events: list }]);
    time.advance(35);
    socket().receive(packEvents(list));
    socket().receive(Uint8Array.from([2, 1, 0])); // an event message of the wrong length
    socket().receive(packKarts([RECORD]));
    expect(got).toEqual([{ events: list, at: 35 }]);
    expect(also).toEqual([2]);
    expect(karts).toBe(1);
  });

  it('splits a list of events too long for one message, in order, and sends nothing for an empty one', () => {
    const { link, socket } = setUp();
    socket().open();
    socket().receive(welcome());
    const before = socket().sent.length;
    link.sendEvents([]);
    expect(socket().sent).toHaveLength(before);
    const many = Array.from({ length: 2 * EVENT_LIMIT + 1 }, (_, k): EventRecord => ({ ...EVENT, id: k }));
    link.sendEvents(many);
    const messages = socket().sent.slice(before).map((d) => unpackBinary(d as Uint8Array));
    const lists = messages.map((m) => (m?.kind === 'event' ? m.events : []));
    expect(lists.map((l) => l.length)).toEqual([EVENT_LIMIT, EVENT_LIMIT, 1]);
    expect(lists.flat()).toEqual(many);
  });

  it('drops events before the welcome, while reconnecting and once closed, never keeping them', () => {
    const { link, socket, time } = setUp();
    const binary = () => FakeSocket.made.flatMap((s) => s.sent).filter((d) => d instanceof Uint8Array);
    link.sendEvents([EVENT]);
    socket().open();
    link.sendEvents([EVENT]);
    socket().receive(welcome());
    expect(binary()).toEqual([]);
    socket().drop();
    link.sendEvents([EVENT]);
    time.advance(500);
    socket().open();
    link.sendEvents([EVENT]);
    socket().receive(welcome());
    expect(FakeSocket.made).toHaveLength(2);
    expect(binary()).toEqual([]);
    link.sendEvents([EVENT]);
    expect(binary()).toHaveLength(1);
    link.close();
    link.sendEvents([EVENT]);
    expect(binary()).toHaveLength(1);
  });

  it('keeps the token for this room in session storage, and comes back with it after a drop', () => {
    const { socket, storage } = setUp();
    socket().open();
    socket().receive(welcome('tok-9'));
    expect([...storage.items.values()]).toEqual(['tok-9']);
    expect([...storage.items.keys()][0]).toContain('KWPT');
    socket().drop();
    expect(FakeSocket.made).toHaveLength(1);
  });

  it('reconnects after a drop with the same token, after waits of 0.5, 1, 2 and 4 s, then gives up as unreachable', () => {
    const { socket, time, statuses } = setUp();
    socket().open();
    socket().receive(welcome('tok-9'));
    socket().drop();
    expect(statuses.at(-1)).toEqual({ state: 'connecting' });
    const waits: number[] = [];
    for (const wait of config.online.reconnect) {
      const before = FakeSocket.made.length;
      const from = time.now();
      while (FakeSocket.made.length === before) time.advance(10);
      waits.push(time.now() - from);
      socket().open();
      expect(socket().messages()[0]).toEqual({ type: 'hello', protocol: PROTOCOL, name: 'Tane', token: 'tok-9' });
      socket().drop();
      expect(wait).toBeGreaterThan(0);
    }
    expect(waits).toEqual([500, 1000, 2000, 4000]);
    expect(statuses).toEqual([{ state: 'connecting' }, { state: 'open' }, { state: 'connecting' }, { state: 'closed', why: 'unreachable' }]);
    time.advance(60_000);
    expect(FakeSocket.made).toHaveLength(5);
  });

  it('starts the waits again once a reconnect is welcomed', () => {
    const { socket, time, statuses } = setUp();
    socket().open();
    socket().receive(welcome());
    socket().drop();
    time.advance(500);
    socket().open();
    socket().drop();
    time.advance(1000);
    socket().open();
    socket().receive(welcome());
    expect(statuses.at(-1)).toEqual({ state: 'open' });
    socket().drop();
    time.advance(499);
    expect(FakeSocket.made).toHaveLength(3);
    time.advance(1);
    expect(FakeSocket.made).toHaveLength(4);
  });

  it('with no server at all, tries the same waits and then says it cannot reach the game server', () => {
    const { socket, time, statuses } = setUp();
    socket().drop();
    for (let k = 0; k < 4; k++) {
      const before = FakeSocket.made.length;
      while (FakeSocket.made.length === before) time.advance(10);
      socket().drop();
    }
    expect(FakeSocket.made).toHaveLength(5);
    const last = statuses.at(-1)!;
    expect(last).toEqual({ state: 'closed', why: 'unreachable' });
    expect(linkProblem(last)).toContain("Can't reach the game server");
  });

  it('gives up on a socket that opens but is not welcomed within 5 s, as a drop', () => {
    const { socket, time } = setUp();
    socket().open();
    time.advance(4999);
    expect(socket().closed).toBe(false);
    time.advance(1);
    expect(socket().closed).toBe(true);
    time.advance(500);
    expect(FakeSocket.made).toHaveLength(2);
  });

  it('drops a connection whose pings go unanswered for over 5 s, and reconnects', () => {
    const { socket, time, statuses } = setUp({ fastPings: () => false });
    socket().open();
    socket().receive(welcome());
    time.advance(4000);
    socket().receive({ type: 'pong', t: 2000, server: 1 }); // heard: the wait starts again from the next ping
    time.advance(6000);
    expect(socket(0).closed).toBe(false);
    time.advance(2000);
    expect(socket(0).closed).toBe(true);
    expect(statuses.at(-1)).toEqual({ state: 'connecting' });
    time.advance(500);
    expect(FakeSocket.made).toHaveLength(2);
  });

  it.each<[RefuseReason]>([['full'], ['unknown'], ['protocol'], ['origin'], ['rate'], ['size'], ['closed']])(
    "a refusal (%s) closes the link for good with that reason, and forgets the room's token",
    (why) => {
      const { socket, time, statuses, storage, messages } = setUp();
      socket().open();
      socket().receive(welcome());
      socket().receive({ type: 'refused', why });
      expect(messages.at(-1)!.message).toEqual({ type: 'refused', why });
      expect(statuses.at(-1)).toEqual({ state: 'closed', why });
      expect(socket().closed).toBe(true);
      socket().drop();
      time.advance(60_000);
      expect(FakeSocket.made).toHaveLength(1);
      expect(storage.items.size).toBe(0);
      expect(statuses.filter((s) => s.state === 'closed')).toHaveLength(1);
    },
  );

  it('close() sends leave when open, closes the socket and says left, and nothing comes after', () => {
    const { link, socket, time, statuses, storage } = setUp();
    socket().open();
    socket().receive(welcome());
    link.close();
    expect(socket().messages().at(-1)).toEqual({ type: 'leave' });
    expect(socket().closed).toBe(true);
    expect(statuses.at(-1)).toEqual({ state: 'closed', why: 'left' });
    expect(storage.items.size).toBe(0);
    link.send({ type: 'start' });
    link.close();
    time.advance(60_000);
    expect(FakeSocket.made).toHaveLength(1);
    expect(statuses).toHaveLength(3);
  });

  it('close() while waiting to reconnect stops the waits', () => {
    const { link, socket, time, statuses } = setUp();
    socket().drop();
    link.close();
    time.advance(60_000);
    expect(FakeSocket.made).toHaveLength(1);
    expect(statuses).toEqual([{ state: 'connecting' }, { state: 'closed', why: 'left' }]);
  });

  it('tells a status handler added late where the link stands', () => {
    const { link, socket } = setUp();
    socket().open();
    socket().receive(welcome());
    const late: LinkStatus[] = [];
    link.onStatus((s) => late.push(s));
    expect(late).toEqual([{ state: 'open' }]);
  });
});

// ---------------------------------------------------------------- The messages a player sees

describe('what the player is told', () => {
  it('has one plain line for every way the link can close, and none for leaving or while it runs', () => {
    const reasons: (RefuseReason | 'unreachable')[] = ['full', 'unknown', 'protocol', 'origin', 'rate', 'size', 'closed', 'unreachable'];
    const lines = reasons.map((why) => linkProblem({ state: 'closed', why }));
    for (const line of lines) {
      expect(line).toBeTypeOf('string');
      expect(line!.length).toBeGreaterThan(10);
      expect(line).not.toContain('\n');
    }
    expect(new Set(lines).size).toBe(lines.length);
    expect(linkProblem({ state: 'closed', why: 'protocol' })).toBe('Your game is out of date: reload the page.');
    expect(linkProblem({ state: 'closed', why: 'unreachable' })).toBe("Can't reach the game server.");
    expect(linkProblem({ state: 'closed', why: 'left' })).toBeNull();
    expect(linkProblem({ state: 'open' })).toBeNull();
    expect(linkProblem({ state: 'connecting' })).toBeNull();
  });

  it('says when the free daily limit comes back, in the player\'s own time', () => {
    expect(busyMessage(13 * 60)).toBe('The game server is busy today. Try again after 1 pm.');
    expect(busyMessage(12 * 60)).toBe('The game server is busy today. Try again after 12 noon.');
    expect(busyMessage(9 * 60 + 30)).toBe('The game server is busy today. Try again after 9:30 am.');
    expect(busyMessage(-5 * 60)).toBe('The game server is busy today. Try again after 7 pm.');
    expect(busyMessage(0)).toBe('The game server is busy today. Try again after 12 midnight.');
  });
});

// ---------------------------------------------------------------- Making a room

describe('making a room', () => {
  type Answer = { ok: boolean; status: number; json(): Promise<unknown> };
  const answer = (status: number, body: unknown): Answer => ({ ok: status >= 200 && status < 300, status, json: async () => body });

  it('posts to the server\'s rooms and gives back the code', async () => {
    const calls: { url: string; method: string }[] = [];
    const fetch = async (url: string, init: { method: string }): Promise<Answer> => {
      calls.push({ url, method: init.method });
      return answer(200, { code: 'KWPT' });
    };
    expect(await createRoom('https://rooms.example.dev/', { fetch })).toEqual({ code: 'KWPT' });
    expect(await createRoom('ws://127.0.0.1:8787', { fetch })).toEqual({ code: 'KWPT' });
    expect(calls).toEqual([
      { url: 'https://rooms.example.dev/rooms', method: 'POST' },
      { url: 'http://127.0.0.1:8787/rooms', method: 'POST' },
    ]);
  });

  it("says it can't reach the game server when nothing answers", async () => {
    const fetch = async (): Promise<Answer> => {
      throw new TypeError('Failed to fetch');
    };
    expect(await createRoom('https://rooms.example.dev', { fetch })).toEqual({ problem: "Can't reach the game server." });
  });

  it('says the server is busy today when it is over its limit, and when the time comes back', async () => {
    for (const status of [429, 503]) {
      const result = await createRoom('https://rooms.example.dev', { fetch: async () => answer(status, {}), utcOffset: () => 13 * 60 });
      expect(result).toEqual({ problem: 'The game server is busy today. Try again after 1 pm.' });
    }
  });

  it('says so plainly when the server answers with something else', async () => {
    const turnedAway = await createRoom('https://rooms.example.dev', { fetch: async () => answer(403, {}) });
    expect(turnedAway).toEqual({ problem: linkProblem({ state: 'closed', why: 'origin' }) });
    for (const body of [{}, { code: 'K1' }, 'KWPT']) {
      const result = await createRoom('https://rooms.example.dev', { fetch: async () => answer(200, body) });
      expect('problem' in result && result.problem.length > 10).toBe(true);
    }
    const broken = await createRoom('https://rooms.example.dev', {
      fetch: async () => ({ ok: true, status: 200, json: async () => Promise.reject(new SyntaxError('bad')) }),
    });
    expect('problem' in broken).toBe(true);
  });
});
