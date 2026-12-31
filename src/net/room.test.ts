import { describe, expect, it } from 'vitest';
import { config } from '../config';
import { placesOf, type PlaceInput } from '../sim/places';
import { EVENT_LIMIT, packEvents, packKarts, PROTOCOL } from './protocol';
import { createRoom, roomView, stepRoom, type RoomRules, type RoomState } from './room';
import { ITEM_KINDS } from '../sim/items/types';
import type { ClientMessage, EventRecord, KartRecord, KartRace, Outgoing, RoomEvent, RoomSettings, ServerMessage } from './types';

const cfg: RoomRules = { online: config.online, sim: { race: { countdown: config.sim.race.countdown } } };
const S = 1000;
const T0 = 1_800_000_000_000;

/** A room driven by events, checking after every step that it survives being stored and read back. */
class Harness {
  room: RoomState;
  now = T0;
  last: { send: Outgoing[]; alarm: number | null } = { send: [], alarm: null };
  random: () => number;

  constructor(random: () => number = () => 0.5) {
    this.room = createRoom('ABCD', this.now);
    this.random = random;
  }

  step(event: RoomEvent): Outgoing[] {
    const before = JSON.stringify(this.room);
    const result = stepRoom(this.room, event, this.now, this.random, cfg);
    expect(JSON.stringify(this.room)).toBe(before); // the room given is never changed
    expect(JSON.parse(JSON.stringify(result.room))).toStrictEqual(result.room);
    this.room = result.room;
    this.last = { send: result.send, alarm: result.alarm };
    return result.send;
  }

  at(time: number): this {
    this.now = time;
    return this;
  }

  wait(seconds: number): this {
    this.now += seconds * S;
    return this;
  }

  /**
   * Lets whole seconds pass, each of the connections given heard from once a second: a player racing sends its kart
   * (its last record again, so nothing about it changes), anyone else pings.
   */
  pass(seconds: number, conns: string[]): this {
    for (let k = 0; k < seconds; k++) {
      this.wait(1);
      for (const conn of conns) {
        const m = this.room.members.find((x) => x.conn === conn);
        if (this.room.phase === 'racing' && m?.racing) this.karts(conn, [this.room.records.find((r) => r.slot === m.slot) ?? kart(m.slot)]);
        else this.say(conn, { type: 'ping', t: k });
      }
    }
    return this;
  }

  join(conn: string, name = conn, token?: string, protocol = PROTOCOL): Outgoing[] {
    const hello: Extract<ClientMessage, { type: 'hello' }> = token === undefined ? { type: 'hello', protocol, name } : { type: 'hello', protocol, name, token };
    return this.step({ type: 'join', conn, hello });
  }

  say(conn: string, message: ClientMessage, bytes = 60): Outgoing[] {
    return this.step({ type: 'message', conn, message, bytes });
  }

  karts(conn: string, records: KartRecord[], bytes = 2 + 57 * records.length): Outgoing[] {
    return this.step({ type: 'karts', conn, records, bytes });
  }

  events(conn: string, events: EventRecord[], bytes = 2 + 22 * events.length): Outgoing[] {
    return this.step({ type: 'events', conn, events, bytes });
  }

  close(conn: string): Outgoing[] {
    return this.step({ type: 'close', conn });
  }

  alarm(): Outgoing[] {
    return this.step({ type: 'alarm' });
  }

  /** Steps to the alarm the room last asked for and wakes it. */
  toAlarm(): Outgoing[] {
    expect(this.last.alarm).not.toBeNull();
    this.now = this.last.alarm!;
    return this.alarm();
  }

  settings(conn: string, over: Partial<RoomSettings>): Outgoing[] {
    return this.say(conn, { type: 'settings', settings: { ...this.room.settings, ...over } });
  }

  loaded(conn: string, seed = this.room.settings.seed, version = this.room.settings.version, lapLength = 1000): Outgoing[] {
    return this.say(conn, { type: 'loaded', seed, version, lapLength });
  }

  view() {
    return roomView(this.room);
  }

  status(slot: number) {
    return this.view().players.find((p) => p.slot === slot)?.status;
  }
}

/** The messages sent to one connection, in order. */
function to(sent: Outgoing[], conn: string): ServerMessage[] {
  return sent.flatMap((o) => (o.kind === 'send' && o.to.includes(conn) ? [o.message] : []));
}

function ofType<T extends ServerMessage['type']>(sent: Outgoing[], conn: string, type: T): Extract<ServerMessage, { type: T }>[] {
  return to(sent, conn).filter((m): m is Extract<ServerMessage, { type: T }> => m.type === type);
}

function closes(sent: Outgoing[]): { conn: string; why: string }[] {
  return sent.flatMap((o) => (o.kind === 'close' ? [{ conn: o.conn, why: o.why }] : []));
}

function relays(sent: Outgoing[]): Extract<Outgoing, { kind: 'relay' }>[] {
  return sent.filter((o): o is Extract<Outgoing, { kind: 'relay' }> => o.kind === 'relay');
}

function passed(sent: Outgoing[]): Extract<Outgoing, { kind: 'events' }>[] {
  return sent.filter((o): o is Extract<Outgoing, { kind: 'events' }> => o.kind === 'events');
}

/** A Gull used by the kart in `slot`. */
function news(slot: number, over: Partial<EventRecord> = {}): EventRecord {
  return { type: 'use', slot, time: T0 + 234.5, item: 5, id: 678, along: 321.5, off: -2.25, other: 1, ...over };
}

function kart(slot: number, race: Partial<KartRace> = {}, time = 0): KartRecord {
  return {
    slot,
    time,
    position: { x: slot, y: 0, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    velocity: { x: 0, y: 0, z: 20 },
    spin: { x: 0, y: 0, z: 0 },
    steer: 0,
    drift: { phase: 'none', dir: 0, tier: 0, boostTier: 0 },
    flags: { passing: false, respawning: false },
    race: { phase: 'racing', started: true, missed: false, laps: 0, next: 1, along: 100, total: 0, ...race },
    item: 0,
    effect: 0,
  };
}

/** A room with players a, b, c... all loaded on seed 7 and the given racers, in the lobby. */
function lobbyOf(count: number, racers = 0, random?: () => number): Harness {
  const h = new Harness(random);
  const names = 'abcdefgh'.slice(0, count).split('');
  for (const n of names) h.join(n);
  h.settings('a', { seed: 7, version: 1, racers, skill: 'normal' });
  for (const n of names) h.loaded(n);
  return h;
}

/** As `lobbyOf`, then started: racing, with "go" sent. */
function racingOf(count: number, racers = 0, random?: () => number): Harness {
  const h = lobbyOf(count, racers, random);
  h.say('a', { type: 'start' });
  expect(h.room.phase).toBe('racing');
  return h;
}

describe('joining', () => {
  it('welcomes the first player in slot 1 as host, with a token of 16 letters', () => {
    const h = new Harness();
    const sent = h.join('a', 'Tane');
    const [welcome] = ofType(sent, 'a', 'welcome');
    expect(welcome?.slot).toBe(1);
    expect(welcome?.token).toMatch(/^[a-z]{16}$/);
    expect(welcome?.room.players).toEqual([{ slot: 1, name: 'Tane', host: true, status: 'loading' }]);
    expect(welcome?.rejoin).toBeUndefined();
    expect(ofType(sent, 'a', 'host')).toEqual([{ type: 'host', slot: 1 }]);
  });

  it('tells everyone already in about the new player', () => {
    const h = new Harness();
    h.join('a', 'Tane');
    const sent = h.join('b', 'Sam');
    const rooms = ofType(sent, 'a', 'room');
    expect(rooms).toHaveLength(1);
    expect(rooms[0]!.room.players.map((p) => [p.slot, p.name, p.host])).toEqual([
      [1, 'Tane', true],
      [2, 'Sam', false],
    ]);
    expect(ofType(sent, 'b', 'welcome')[0]?.slot).toBe(2);
    expect(ofType(sent, 'b', 'room')).toEqual([]);
  });

  it('refuses a 9th player as full', () => {
    const h = new Harness();
    for (let k = 1; k <= 8; k++) h.join(`p${k}`);
    const sent = h.join('p9');
    expect(ofType(sent, 'p9', 'refused')).toEqual([{ type: 'refused', why: 'full' }]);
    expect(closes(sent)).toEqual([{ conn: 'p9', why: 'full' }]);
    expect(h.view().players).toHaveLength(8);
  });

  it('refuses another message version by name, before anything else', () => {
    const h = new Harness();
    const sent = h.join('a', 'Tane', undefined, PROTOCOL + 1);
    expect(ofType(sent, 'a', 'refused')).toEqual([{ type: 'refused', why: 'protocol' }]);
    expect(closes(sent)).toEqual([{ conn: 'a', why: 'protocol' }]);
    expect(h.view().players).toEqual([]);
  });

  it('reuses freed slots lowest first', () => {
    const h = new Harness();
    for (const n of ['a', 'b', 'c', 'd']) h.join(n);
    h.say('b', { type: 'leave' });
    h.say('c', { type: 'leave' });
    expect(h.view().players.map((p) => p.slot)).toEqual([1, 4]);
    expect(ofType(h.join('e'), 'e', 'welcome')[0]?.slot).toBe(2);
    expect(ofType(h.join('f'), 'f', 'welcome')[0]?.slot).toBe(3);
    expect(ofType(h.join('g'), 'g', 'welcome')[0]?.slot).toBe(5);
  });

  it('names an empty name, or one of only spaces, after its slot', () => {
    const h = new Harness();
    h.join('a', '');
    h.join('b', '     ');
    h.join('c', '***');
    expect(h.view().players.map((p) => p.name)).toEqual(['Player 1', 'Player 2', 'Player 3']);
  });

  it('cleans names and numbers a repeated one', () => {
    const h = new Harness();
    h.join('a', '  Tane  ');
    h.join('b', 'Tane');
    h.join('c', 'tane');
    h.join('d', 'Alexandrina12345');
    h.join('e', 'Alexandrina1');
    expect(h.view().players.map((p) => p.name)).toEqual(['Tane', 'Tane 2', 'tane 3', 'Alexandrina1', 'Alexandrin 2']);
  });
});

describe('settings, host only', () => {
  it('lets only the host change the island, racers, skill and items', () => {
    const h = new Harness();
    h.join('a');
    h.join('b');
    const before = h.view().settings;
    const ignored = h.settings('b', { seed: 99, racers: 2, skill: 'hard' });
    expect(h.view().settings).toEqual(before);
    expect(ignored).toEqual([]);
    const sent = h.settings('a', { seed: 99, version: 1, racers: 2, skill: 'hard', items: false });
    expect(h.view().settings).toEqual({ seed: 99, version: 1, racers: 2, skill: 'hard', items: false });
    expect(ofType(sent, 'b', 'room')[0]?.room.settings.seed).toBe(99);
  });

  it('ignores a guest turning items off, and gives the race the host’s choice', () => {
    const h = lobbyOf(2);
    expect(h.settings('b', { items: false })).toEqual([]);
    expect(h.view().settings.items).toBe(true);
    h.settings('a', { items: false });
    expect(h.settings('b', { items: true })).toEqual([]);
    h.say('a', { type: 'start' });
    expect(h.view().race?.items).toBe(false);
  });

  it('holds racers to 8 minus the players, and down again as people join', () => {
    const h = new Harness();
    h.join('a');
    h.settings('a', { racers: 9 });
    expect(h.view().settings.racers).toBe(7);
    h.settings('a', { racers: -2 });
    expect(h.view().settings.racers).toBe(0);
    h.settings('a', { racers: 7 });
    h.join('b');
    h.join('c');
    expect(h.view().settings.racers).toBe(5);
    h.settings('a', { racers: 7 });
    expect(h.view().settings.racers).toBe(5);
    for (const n of ['d', 'e', 'f', 'g', 'h']) h.join(n);
    expect(h.view().settings.racers).toBe(0);
  });

  it('sets everyone back to loading when the island changes, until they load that island', () => {
    const h = lobbyOf(2);
    expect([h.status(1), h.status(2)]).toEqual(['ready', 'ready']);
    h.settings('a', { racers: 3, skill: 'hard' });
    expect([h.status(1), h.status(2)]).toEqual(['ready', 'ready']);
    h.settings('a', { seed: 8 });
    expect([h.status(1), h.status(2)]).toEqual(['loading', 'loading']);
    h.loaded('a', 8, 1);
    expect([h.status(1), h.status(2)]).toEqual(['ready', 'loading']);
  });

  it('does not count a guest still loading the last island once the host has changed it', () => {
    const h = lobbyOf(2);
    h.settings('a', { seed: 8 });
    h.loaded('a', 8, 1);
    h.settings('a', { seed: 9 });
    h.loaded('a', 9, 1);
    // The guest's island 8 arrives late: it is not the island now chosen.
    h.loaded('b', 8, 1);
    expect(h.status(2)).toBe('loading');
    h.say('a', { type: 'start' });
    expect(h.room.phase).toBe('loading');
    h.loaded('b', 8, 1);
    expect(h.room.phase).toBe('loading');
    const sent = h.loaded('b', 9, 1);
    expect(h.room.phase).toBe('racing');
    expect(ofType(sent, 'b', 'go')[0]?.race.players).toEqual([1, 2]);
  });
});

describe('the start', () => {
  it('lets only the host start, and goes at once with everyone loaded', () => {
    const h = lobbyOf(3, 2);
    expect(h.say('b', { type: 'start' })).toEqual([]);
    expect(h.room.phase).toBe('lobby');
    const sent = h.say('a', { type: 'start' });
    expect(h.room.phase).toBe('racing');
    for (const conn of ['a', 'b', 'c']) {
      const [go] = ofType(sent, conn, 'go');
      expect(go?.race).toMatchObject({ seed: 7, version: 1, skill: 'normal', players: [1, 2, 3], racers: [4, 5] });
      expect(go?.race.startAt).toBe(h.now + (cfg.online.startLead + cfg.sim.race.countdown) * S);
    }
    expect(h.view().players.map((p) => p.status)).toEqual(['racing', 'racing', 'racing']);
  });

  it('draws the grid from the random function given', () => {
    const first = racingOf(2, 2, () => 0);
    // Fisher-Yates with every draw 0: [0,1,2,3] becomes [1,2,3,0].
    expect(first.view().race?.grid).toEqual([1, 2, 3, 0, -1, -1, -1, -1]);
    const last = racingOf(2, 2, () => 0.999);
    expect(last.view().race?.grid).toEqual([0, 1, 2, 3, -1, -1, -1, -1]);
    let n = 0;
    const mixed = racingOf(3, 5, () => ((n = (n * 7 + 3) % 11) / 11));
    expect([...mixed.view().race!.grid].sort()).toEqual([0, 1, 2, 3, 4, 5, 6, 7]);
  });

  it('waits 15 s for one still loading, then goes with that one watching', () => {
    const h = new Harness();
    h.join('a');
    h.join('b');
    h.settings('a', { seed: 7, version: 1, racers: 1 });
    h.loaded('a');
    const startedAt = h.now;
    h.say('a', { type: 'start' });
    expect(h.room.phase).toBe('loading');
    expect(h.last.alarm).toBe(startedAt + cfg.online.loadWait * S);
    expect([h.status(1), h.status(2)]).toEqual(['ready', 'loading']);
    h.wait(5).say('b', { type: 'ping', t: 1 });
    expect(h.room.phase).toBe('loading');
    const sent = h.toAlarm();
    expect(h.room.phase).toBe('racing');
    const [go] = ofType(sent, 'b', 'go');
    expect(go?.race.players).toEqual([1]);
    expect(go?.race.racers).toEqual([3]);
    expect([h.status(1), h.status(2)]).toEqual(['racing', 'watching']);
  });

  it('has a player joining while loading watch the race', () => {
    const h = new Harness();
    h.join('a');
    h.settings('a', { seed: 7, version: 1, racers: 0 });
    h.join('b');
    h.say('a', { type: 'start' });
    h.join('c');
    h.loaded('c');
    h.loaded('b');
    h.loaded('a');
    expect(h.room.phase).toBe('racing');
    expect(h.view().race?.players).toEqual([1, 2]);
    expect(h.status(3)).toBe('watching');
  });

  it('has a player joining in the countdown or the race watch it, until the next lobby', () => {
    const h = racingOf(2, 3);
    const sent = h.wait(1).join('late');
    const [welcome] = ofType(sent, 'late', 'welcome');
    // Slots 3 to 5 are the racers'.
    expect(welcome?.slot).toBe(6);
    expect(welcome?.room.phase).toBe('racing');
    expect(welcome?.room.race?.players).toEqual([1, 2]);
    expect(h.status(6)).toBe('watching');
    h.wait(30).karts('a', [kart(1, { phase: 'finished', total: 6000 })]);
    h.karts('b', [kart(2, { phase: 'finished', total: 6100 })]);
    expect(h.room.phase).toBe('results');
    expect(h.status(6)).toBe('watching');
    h.toAlarm();
    expect(h.room.phase).toBe('lobby');
    expect(h.status(6)).toBe('loading');
    h.loaded('late');
    expect(h.status(6)).toBe('ready');
  });
});

describe('a friend joining a race full of racers', () => {
  it("watches in a racer's slot, the racer running on there, and is a player in the next race", () => {
    const h = racingOf(3, 5);
    expect(h.view().race?.racers).toEqual([4, 5, 6, 7, 8]);
    const sent = h.wait(2).join('d', 'Dee');
    const [welcome] = ofType(sent, 'd', 'welcome');
    expect(welcome?.slot).toBe(4);
    expect(h.view().players.find((p) => p.slot === 4)).toEqual({ slot: 4, name: 'Dee', host: false, status: 'watching' });
    expect(h.view().settings.racers).toBe(4);
    // The racer in slot 4 still comes from the host and is passed on, the new watcher too; the watcher's own are not.
    const racers = [4, 5, 6, 7, 8].map((s) => kart(s, { laps: 1, next: 2, along: 100 * s }));
    expect(relays(h.karts('a', [kart(1), ...racers]))).toEqual([{ kind: 'relay', to: ['b', 'c', 'd'], records: [kart(1), ...racers] }]);
    expect(relays(h.karts('d', [kart(4)]))).toEqual([]);
    h.karts('a', [kart(1, { phase: 'finished', total: 3000 }), ...racers]);
    h.karts('b', [kart(2, { phase: 'finished', total: 3100 })]);
    const end = h.karts('c', [kart(3, { phase: 'finished', total: 3200 })]);
    const order = ofType(end, 'd', 'results')[0]!.order;
    expect(order.map((l) => l.slot)).toEqual([1, 2, 3, 8, 7, 6, 5, 4]);
    expect(order.every((l) => !l.left)).toBe(true);
    h.toAlarm();
    expect(h.room.phase).toBe('lobby');
    expect(h.view().players.map((p) => p.slot)).toEqual([1, 2, 3, 4]);
    expect(h.view().settings.racers).toBe(4);
    for (const n of ['a', 'b', 'c', 'd']) h.loaded(n);
    const go = ofType(h.say('a', { type: 'start' }), 'd', 'go')[0]!;
    expect(go.race.players).toEqual([1, 2, 3, 4]);
    expect(go.race.racers).toEqual([5, 6, 7, 8]);
  });

  it('takes an empty slot before a racer’s', () => {
    const h = racingOf(2, 3);
    expect(ofType(h.join('d'), 'd', 'welcome')[0]?.slot).toBe(6);
    expect(ofType(h.join('e'), 'e', 'welcome')[0]?.slot).toBe(7);
    expect(ofType(h.join('f'), 'f', 'welcome')[0]?.slot).toBe(8);
    expect(ofType(h.join('g'), 'g', 'welcome')[0]?.slot).toBe(3);
  });

  it('refuses a 9th player mid-race once 8 players are in', () => {
    const h = racingOf(3, 5);
    for (const n of ['d', 'e', 'f', 'g', 'h']) h.join(n);
    expect(h.view().players.map((p) => p.slot)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    const sent = h.join('i');
    expect(ofType(sent, 'i', 'refused')).toEqual([{ type: 'refused', why: 'full' }]);
  });

  it("lets a joiner take the slot of a player who left mid-race, the results still showing who left", () => {
    const h = racingOf(8, 0);
    h.wait(1).karts('c', [kart(3, { laps: 1, along: 400 })]);
    h.say('c', { type: 'leave' });
    const sent = h.join('late');
    expect(ofType(sent, 'late', 'welcome')[0]?.slot).toBe(3);
    expect(h.status(3)).toBe('watching');
    let end: Outgoing[] = [];
    for (const [k, n] of ['a', 'b', 'd', 'e', 'f', 'g', 'h'].entries()) {
      const slot = n.charCodeAt(0) - 96;
      end = h.karts(n, [kart(slot, { phase: 'finished', total: 3000 + k })]);
    }
    const order = ofType(end, 'late', 'results')[0]!.order;
    expect(order).toHaveLength(8);
    // The leaver's name, though the slot is now the late joiner's.
    expect(h.view().players.find((p) => p.slot === 3)?.name).toBe('late');
    expect(order[7]).toEqual({ slot: 3, name: 'c', total: null, left: true });
  });
});

describe('kart records', () => {
  it("relays a player's own records to every other connection, watchers too, and keeps them", () => {
    const h = racingOf(2, 0);
    h.join('w');
    const record = kart(2, { along: 321 });
    const sent = h.karts('b', [record]);
    expect(relays(sent)).toEqual([{ kind: 'relay', to: ['a', 'w'], records: [record] }]);
    expect(h.room.records).toEqual([record]);
  });

  it("relays the host's racers as sent, and drops anyone's records for slots not theirs", () => {
    const h = racingOf(2, 2);
    const fromHost = h.karts('a', [kart(1), kart(3), kart(4), kart(2)]);
    expect(relays(fromHost)).toEqual([{ kind: 'relay', to: ['b'], records: [kart(1), kart(3), kart(4)] }]);
    const fromGuest = h.karts('b', [kart(3), kart(1)]);
    expect(relays(fromGuest)).toEqual([]);
    expect(h.room.records.map((r) => r.slot).sort()).toEqual([1, 3, 4]);
  });

  it('drops a record with a number that is not finite, so the room stays storable', () => {
    const h = racingOf(2, 0);
    expect(relays(h.karts('b', [kart(2, { along: Number.NaN })]))).toEqual([]);
    expect(relays(h.karts('b', [kart(2, {}, Number.POSITIVE_INFINITY)]))).toEqual([]);
    expect(h.room.records).toEqual([]);
  });

  it('drops records outside a race, and from watchers', () => {
    const h = lobbyOf(2);
    expect(relays(h.karts('a', [kart(1)]))).toEqual([]);
    h.say('a', { type: 'start' });
    h.join('w');
    expect(relays(h.karts('w', [kart(3)]))).toEqual([]);
    expect(h.room.records).toEqual([]);
  });
});

describe('item events (M9.4)', () => {
  it("passes a player's own on to everyone but the sender, watchers too, in order, keeping nothing", () => {
    const h = racingOf(3, 0);
    h.join('w');
    h.karts('b', [kart(2)]);
    const before = JSON.parse(JSON.stringify(h.room)) as RoomState;
    const list = [news(2, { type: 'take', id: 4, other: 0 }), news(2), news(2, { type: 'hit', other: 8 }), news(2, { type: 'block', other: 3 })];
    const sent = h.events('b', list);
    expect(sent).toEqual([{ kind: 'events', to: ['a', 'c', 'w'], events: list }]);
    // Only the sender's counts for its limits move.
    before.members[1]!.rateCount += 1;
    before.members[1]!.eventCount += 4;
    expect(h.room).toEqual(before);
  });

  it("passes the host's racers' too, and drops anyone's for a slot not theirs", () => {
    const h = racingOf(2, 2); // racers in 3 and 4
    expect(passed(h.events('a', [news(3), news(2), news(1), news(4), news(5)]))).toEqual([{ kind: 'events', to: ['b'], events: [news(3), news(1), news(4)] }]);
    expect(h.events('b', [news(3), news(1)])).toEqual([]);
    expect(passed(h.events('b', [news(1), news(2)]))[0]?.events).toEqual([news(2)]);
  });

  it("passes the racers' from the new host once the host is handed over, and no longer from the old one", () => {
    const h = racingOf(2, 1);
    h.wait(2.5).karts('b', [kart(2)]);
    h.wait(1).karts('b', [kart(2)]);
    expect(h.room.host).toBe(2);
    expect(passed(h.events('b', [news(3)]))[0]?.events).toEqual([news(3)]);
    expect(passed(h.events('a', [news(3), news(1)]))[0]?.events).toEqual([news(1)]);
  });

  it('drops one with a slot, another kart or a number out of range, keeping the rest', () => {
    const h = racingOf(2, 1);
    const bad = [
      news(0),
      news(9),
      news(Number.NaN),
      news(1, { other: 9 }),
      news(1, { other: -1 }),
      news(1, { other: 1.5 }),
      news(1, { other: Number.NaN }),
      news(1, { time: Number.NaN }),
      news(1, { along: Number.POSITIVE_INFINITY }),
      news(1, { off: Number.NaN }),
      news(1, { item: Number.NaN }),
      news(1, { id: Number.NEGATIVE_INFINITY }),
    ];
    for (const event of bad) expect(h.events('a', [event])).toEqual([]);
    const good = [news(1, { other: 0 }), news(3, { other: 8 })];
    expect(passed(h.events('a', [good[0]!, ...bad, good[1]!]))[0]?.events).toEqual(good);
  });

  it('drops one dated ahead or long ago, in no possible place, or of no item, so no one can spoil a race for the rest', () => {
    const h = racingOf(2, 0);
    h.pass(20, ['a', 'b']);
    const now = h.now;
    const at = (over: Partial<EventRecord>): EventRecord => news(2, { time: now, ...over });
    const bad = [
      at({ time: now + 1001 }),
      at({ time: now + 1e12 }),
      at({ time: now - 10_001 }),
      at({ time: 0 }),
      at({ along: -0.01 }),
      at({ along: 10_000.5 }),
      at({ off: 100.5 }),
      at({ off: -100.5 }),
      at({ id: -1 }),
      at({ id: 65_536 }),
      at({ id: 1.5 }),
      at({ item: 0 }),
      at({ item: ITEM_KINDS.length + 1 }),
      at({ item: 2.5 }),
    ];
    for (const event of bad) expect(h.events('b', [event]), JSON.stringify(event)).toEqual([]);
    const good = [
      at({ time: now + 1000, along: 0, off: -100, id: 0, item: 1 }),
      at({ time: now - 10_000, along: 10_000, off: 100, id: 65_535, item: ITEM_KINDS.length }),
    ];
    expect(passed(h.events('b', [good[0]!, ...bad, good[1]!]))[0]?.events).toEqual(good);
    expect(h.status(2)).toBe('racing');
  });

  it("passes on at most 40 of one connection's in a second, dropping the rest without cutting it off", () => {
    const h = racingOf(2, 0);
    h.wait(3);
    const from = h.now;
    const run = (count: number, first: number) => Array.from({ length: count }, (_, k) => news(2, { time: from, id: first + k }));
    const ids = (sent: Outgoing[]) => passed(sent).flatMap((o) => o.events.map((e) => e.id));
    // Those that would be dropped anyway do not use it up.
    expect(h.events('b', [news(1), news(2, { item: ITEM_KINDS.length + 1 })])).toEqual([]);
    expect(ids(h.events('b', run(32, 0)))).toHaveLength(32);
    const second = h.wait(0.5).events('b', run(32, 32));
    expect(ids(second)).toEqual([32, 33, 34, 35, 36, 37, 38, 39]);
    const third = h.wait(0.4).events('b', run(5, 64));
    expect(third).toEqual([]);
    // Another connection has its own, and the sender's karts still go through.
    expect(passed(h.events('a', [news(1, { time: from })]))).toHaveLength(1);
    expect(relays(h.karts('b', [kart(2)]))).toHaveLength(1);
    // A new second, by the message limit's own window.
    expect(ids(h.at(from + S).events('b', run(5, 70)))).toHaveLength(5);
    expect(h.status(2)).toBe('racing');
  });

  it('passes nothing on in the lobby, while loading or in the results', () => {
    const h = lobbyOf(2, 1);
    expect(h.events('a', [news(1), news(3)])).toEqual([]);
    h.settings('a', { seed: 8 });
    h.say('a', { type: 'start' });
    expect(h.room.phase).toBe('loading');
    expect(h.events('a', [news(1), news(3)])).toEqual([]);
    for (const conn of ['a', 'b']) h.loaded(conn);
    expect(h.room.phase).toBe('racing');
    expect(passed(h.events('a', [news(1), news(3)]))).toHaveLength(1);
    h.karts('a', [kart(1, { phase: 'finished', total: 1000 })]);
    h.karts('b', [kart(2, { phase: 'finished', total: 1100 })]);
    expect(h.room.phase).toBe('results');
    expect(h.events('a', [news(1), news(3)])).toEqual([]);
  });

  it('passes nothing on in a race with items off', () => {
    const h = lobbyOf(2, 1);
    h.settings('a', { items: false });
    h.say('a', { type: 'start' });
    expect(h.room.race?.items).toBe(false);
    expect(h.events('a', [news(1), news(3)])).toEqual([]);
    expect(h.events('b', [news(2)])).toEqual([]);
  });

  it("drops a watcher's, even for a racer's slot it sits in", () => {
    const h = racingOf(1, 7); // racers in 2 to 8, so a joiner sits in a racer's slot
    h.join('w');
    expect(h.room.members.find((m) => m.conn === 'w')?.slot).toBe(2);
    expect(h.events('w', [news(2), news(1)])).toEqual([]);
    expect(passed(h.events('a', [news(2)]))[0]?.to).toEqual(['w']);
  });

  it('sends nothing at all with nobody else there', () => {
    const h = racingOf(1, 1);
    expect(h.events('a', [news(1), news(2)])).toEqual([]);
  });

  it('hands on a host sending only events for 2 s, its kart records stopped (a hidden tab), and marks it gone after 5 s', () => {
    const h = racingOf(2, 1);
    h.wait(1).karts('a', [kart(1), kart(3)]);
    h.karts('b', [kart(2)]);
    const heardAt = h.now;
    while (h.now < heardAt + 1.9 * S) {
      h.wait(0.1).events('a', [news(1), news(3)]);
      h.karts('b', [kart(2)]);
    }
    expect(h.room.host).toBe(1);
    h.at(heardAt + cfg.online.takeOverAfter * S);
    const sent = h.events('a', [news(1), news(3)]);
    expect(ofType(sent, 'b', 'host')).toEqual([{ type: 'host', slot: 2 }]);
    // The racer is the new host's from this moment.
    expect(passed(sent)[0]?.events).toEqual([news(1)]);
    while (h.now < heardAt + 5 * S) {
      h.wait(0.1).events('a', [news(1)]);
      h.karts('b', [kart(2)]);
    }
    expect(h.status(1)).toBe('gone');
  });

  it('counts them towards the message limit and the size limit', () => {
    const h = racingOf(2, 0);
    h.wait(5);
    for (let k = 0; k < config.online.maxRate; k++) expect(closes(h.events('b', [news(2)]))).toEqual([]);
    expect(closes(h.events('b', [news(2)]))).toEqual([{ conn: 'b', why: 'rate' }]);
    const g = racingOf(2, 0);
    expect(closes(g.events('b', [news(2)], config.online.maxBytes + 1))).toEqual([{ conn: 'b', why: 'size' }]);
    // The fullest message is well inside it.
    expect(packEvents(Array.from({ length: EVENT_LIMIT }, () => news(2))).length).toBe(706);
  });

  it("passes a robbery on from whoever drives the robbed kart, and refuses it from the robber and anyone else (M9.17)", () => {
    const h = racingOf(3, 2); // racers in 4 and 5
    const rob = (slot: number, other: number): EventRecord => news(slot, { type: 'rob', other });
    expect(passed(h.events('b', [rob(2, 3)]))).toEqual([{ kind: 'events', to: ['a', 'c'], events: [rob(2, 3)] }]);
    // The robber says it has b's item; a player says a racer was robbed; the host that a player was.
    expect(h.events('c', [rob(2, 3)])).toEqual([]);
    expect(h.events('b', [rob(4, 2)])).toEqual([]);
    expect(passed(h.events('a', [rob(2, 1), rob(4, 2), rob(5, 4)]))[0]?.events).toEqual([rob(4, 2), rob(5, 4)]);
  });

  it('keeps the busiest second of a host with 7 racers under the limit: 20 kart messages, 20 of events and its pings', () => {
    const h = racingOf(1, 7);
    h.join('w');
    const karts = Array.from({ length: 8 }, (_, k) => kart(k + 1));
    // Two in every message: the 40 a second passed on.
    const events = [news(1), news(8)];
    h.wait(2); // a fresh second: joining and starting are not in it
    let most = 0;
    let kartBytes = 0;
    let eventBytes = 0;
    // Three seconds on end, so the limit's own seconds fall anywhere in them.
    for (let k = 0; k < 60; k++) {
      h.wait(0.05);
      kartBytes += packKarts(karts).length;
      eventBytes += packEvents(events).length;
      expect(closes(h.karts('a', karts))).toEqual([]);
      const sent = h.events('a', events);
      expect(closes(sent)).toEqual([]);
      expect(passed(sent)[0]?.events).toHaveLength(2);
      // Pings 5 a second: a clock still settling, the most there ever are.
      if (k % 4 === 0) expect(closes(h.say('a', { type: 'ping', t: k }))).toEqual([]);
      most = Math.max(most, h.room.members[0]!.rateCount);
    }
    expect(most).toBe(45);
    expect(most).toBeLessThan(config.online.maxRate);
    // A second of it: the most events passed on, beside the kart records.
    expect([eventBytes / 3, kartBytes / 3]).toEqual([920, 9160]);
  });
});

describe("the race's end", () => {
  it('ends 60 s after the first player finishes, racers finishing first not counting', () => {
    const h = racingOf(2, 1);
    h.pass(50, ['a', 'b']);
    h.karts('a', [kart(1), kart(3, { phase: 'finished', total: 2900 })]);
    expect(h.view().endsAt).toBeNull();
    h.pass(2, ['a', 'b']);
    const finishedAt = h.now;
    const sent = h.karts('a', [kart(1, { phase: 'finished', laps: 3, total: 3000 })]);
    expect(h.view().endsAt).toBe(finishedAt + cfg.online.endAfter * S);
    expect(ofType(sent, 'b', 'room')[0]?.room.endsAt).toBe(finishedAt + cfg.online.endAfter * S);
    // b is still racing, and heard from.
    h.pass(59, ['a', 'b']);
    expect(h.room.phase).toBe('racing');
    expect(h.last.alarm).toBe(finishedAt + 60 * S);
    const end = h.toAlarm();
    expect(h.room.phase).toBe('results');
    expect(ofType(end, 'b', 'results')[0]?.order).toEqual([
      { slot: 3, name: '', total: 2900, left: false },
      { slot: 1, name: 'a', total: 3000, left: false },
      { slot: 2, name: 'b', total: null, left: false },
    ]);
  });

  it('ends once every player has finished', () => {
    const h = racingOf(2, 1);
    h.pass(40, ['a', 'b']);
    h.karts('b', [kart(2, { phase: 'finished', total: 2400 })]);
    expect(h.room.phase).toBe('racing');
    const sent = h.wait(1).karts('a', [kart(1, { phase: 'finished', total: 2460 }), kart(3, { laps: 2 })]);
    expect(h.room.phase).toBe('results');
    expect(ofType(sent, 'a', 'results')[0]?.order).toEqual([
      { slot: 2, name: 'b', total: 2400, left: false },
      { slot: 1, name: 'a', total: 2460, left: false },
      { slot: 3, name: '', total: null, left: false },
    ]);
  });

  it('places the finished by time, then the rest by distance as placesOf does', () => {
    const h = racingOf(4, 3);
    const records: Record<number, Partial<KartRace>> = {
      3: { laps: 2, next: 2, along: 500 },
      4: { laps: 2, next: 4, along: 900 },
      5: { laps: 1, next: 3, along: 700 },
      6: { laps: 2, next: 2, along: 450, missed: true },
      7: { laps: 2, next: 2, along: 400 },
    };
    h.pass(20, ['a', 'b', 'c', 'd']);
    h.karts('a', [kart(1, { phase: 'finished', laps: 3, total: 5000 }), ...[5, 6, 7].map((s) => kart(s, records[s]))]);
    h.karts('b', [kart(2, { phase: 'finished', laps: 3, total: 4800 })]);
    h.karts('c', [kart(3, records[3])]);
    h.karts('d', [kart(4, records[4])]);
    h.pass(59, ['a', 'b', 'c', 'd']);
    expect(h.room.phase).toBe('racing');
    const sent = h.toAlarm();
    const order = ofType(sent, 'a', 'results')[0]!.order;
    expect(order.slice(0, 2)).toEqual([
      { slot: 2, name: 'b', total: 4800, left: false },
      { slot: 1, name: 'a', total: 5000, left: false },
    ]);
    // The rest exactly as placesOf orders them.
    const rest = [3, 4, 5, 6, 7];
    const inputs: PlaceInput[] = rest.map((s) => {
      const r = { ...kart(s, records[s]).race };
      return {
        race: { ...r, laps: new Array<number>(r.laps).fill(1), countdownLeft: 0, pressedOn: 0, startBoost: false, clock: 0, lap: r.laps + 1, lapStart: 0, sectorStart: 0, splits: [], finishedSteps: 0 },
        progress: { near: 0, along: r.along, off: 0, next: 0, passed: 0 },
      };
    });
    const places = placesOf(inputs, 1000);
    const expected = rest.slice().sort((x, y) => places[rest.indexOf(x)]! - places[rest.indexOf(y)]!);
    expect(order.slice(2).map((l) => l.slot)).toEqual(expected);
    // More laps first, then more lines this lap, then a missed line counted from that line, then further round.
    expect(expected).toEqual([4, 6, 3, 7, 5]);
    expect(order.slice(2).every((l) => l.total === null && !l.left)).toBe(true);
  });

  it('goes back to the lobby after the results have shown', () => {
    const h = racingOf(1, 0);
    h.wait(30).karts('a', [kart(1, { phase: 'finished', total: 1800 })]);
    expect(h.room.phase).toBe('results');
    const resultsAt = h.now;
    expect(h.last.alarm).toBe(resultsAt + cfg.online.resultsFor * S);
    const sent = h.toAlarm();
    expect(h.room.phase).toBe('lobby');
    expect(ofType(sent, 'a', 'room')[0]?.room.phase).toBe('lobby');
    expect(h.status(1)).toBe('ready');
  });
});

describe('drop-outs and coming back', () => {
  it('marks a player silent for 5 s gone, takes them back within 30 s with their token in the same slot', () => {
    const h = racingOf(2, 0);
    const token = h.room.members.find((m) => m.slot === 2)!.token;
    const record = kart(2, { laps: 1, along: 640 });
    h.pass(10, ['a', 'b']);
    h.karts('b', [record]);
    const lastHeard = h.now;
    for (let k = 0; k < 3; k++) h.wait(1.5).karts('a', [kart(1)]);
    expect(h.status(2)).toBe('racing');
    // The alarm comes at 5 s of silence.
    expect(h.last.alarm).toBe(lastHeard + cfg.online.fadeAfter * S);
    h.toAlarm();
    expect(h.status(2)).toBe('gone');
    h.close('b');
    h.wait(20);
    const sent = h.join('b2', 'someone else', token);
    const [welcome] = ofType(sent, 'b2', 'welcome');
    expect(welcome?.slot).toBe(2);
    expect(welcome?.token).toBe(token);
    expect(welcome?.rejoin).toEqual(record);
    expect(h.status(2)).toBe('racing');
    expect(h.view().players.find((p) => p.slot === 2)?.name).toBe('b');
  });

  it('marks a player gone at once when their connection closes, and left after 30 s', () => {
    const h = racingOf(3, 0);
    const token = h.room.members.find((m) => m.slot === 2)!.token;
    h.pass(10, ['a', 'b', 'c']);
    h.close('b');
    const closedAt = h.now;
    expect(h.status(2)).toBe('gone');
    for (let k = 0; k < 15; k++) {
      h.wait(2).karts('a', [kart(1)]);
      h.karts('c', [kart(3)]);
    }
    expect(h.status(2)).toBe('left');
    expect(h.now - closedAt).toBe(30 * S);
    // Too late: the token no longer takes the slot back; they watch from a new one.
    const sent = h.join('b2', 'b', token);
    expect(ofType(sent, 'b2', 'welcome')[0]?.slot).toBe(4);
    expect(h.status(4)).toBe('watching');
    expect(h.status(2)).toBe('left');
  });

  it('lets a reloaded page take its slot back before its old connection is seen closing', () => {
    const h = racingOf(2, 0);
    const token = h.room.members.find((m) => m.slot === 2)!.token;
    const sent = h.wait(1).join('b-again', 'b', token);
    expect(ofType(sent, 'b-again', 'welcome')[0]?.slot).toBe(2);
    // The old connection (a tab duplicated, say) is no longer wanted: it is closed.
    expect(closes(sent)).toEqual([{ conn: 'b', why: 'closed' }]);
    expect(relays(h.karts('b-again', [kart(2)]))[0]?.to).toEqual(['a']);
    // The old connection closing later changes nothing.
    h.close('b');
    expect(h.status(2)).toBe('racing');
  });

  it('frees a closed connection’s slot in the lobby after 30 s', () => {
    const h = new Harness();
    h.join('a');
    h.join('b');
    h.close('b');
    expect(h.status(2)).toBe('gone');
    expect(h.last.alarm).toBe(h.now + cfg.online.rejoinWithin * S);
    h.toAlarm();
    expect(h.status(2)).toBeUndefined();
    expect(ofType(h.join('c'), 'c', 'welcome')[0]?.slot).toBe(2);
  });

  it('hands the host over at once when its connection closes, by join order', () => {
    const h = new Harness();
    for (const n of ['a', 'b', 'c']) h.join(n);
    h.say('b', { type: 'leave' });
    h.join('d'); // slot 2, joined after c
    const sent = h.close('a');
    expect(ofType(sent, 'c', 'host')).toEqual([{ type: 'host', slot: 3 }]);
    expect(h.view().players.find((p) => p.host)?.slot).toBe(3);
  });

  it('hands the host over after 2 s of silence while racing; the old host back is a player', () => {
    const h = racingOf(3, 2);
    h.wait(1);
    h.karts('a', [kart(1), kart(4), kart(5)]);
    const hostHeard = h.now;
    h.wait(1).karts('b', [kart(2)]);
    h.karts('c', [kart(3)]);
    expect(h.last.alarm).toBe(hostHeard + cfg.online.takeOverAfter * S);
    const sent = h.toAlarm();
    expect(ofType(sent, 'b', 'host')).toEqual([{ type: 'host', slot: 2 }]);
    expect(ofType(sent, 'a', 'host')).toEqual([{ type: 'host', slot: 2 }]);
    // The new host's racers are relayed; the old host's are not.
    expect(relays(h.wait(0.5).karts('b', [kart(2), kart(4), kart(5)]))[0]?.records).toHaveLength(3);
    h.wait(0.5).karts('a', [kart(1), kart(4), kart(5)]);
    expect(relays(h.last.send)[0]?.records).toEqual([kart(1)]);
    expect(h.view().players.map((p) => [p.slot, p.host, p.status])).toEqual([
      [1, false, 'racing'],
      [2, true, 'racing'],
      [3, false, 'racing'],
    ]);
  });

  it('ends the race when the last player leaves, with only watchers left, and sends them the results', () => {
    const h = racingOf(2, 1);
    h.join('w');
    h.wait(10).karts('a', [kart(1, { laps: 1, along: 200 }), kart(3, { laps: 1, along: 300 })]);
    h.say('a', { type: 'leave' });
    expect(h.room.phase).toBe('racing');
    const sent = h.say('b', { type: 'leave' });
    expect(h.room.phase).toBe('results');
    expect(ofType(sent, 'w', 'results')[0]?.order).toEqual([
      { slot: 3, name: '', total: null, left: false },
      { slot: 1, name: 'a', total: null, left: true },
      { slot: 2, name: 'b', total: null, left: true },
    ]);
  });

  it('ends the race when the last players close and are left after 30 s', () => {
    const h = racingOf(2, 0);
    h.join('w');
    h.pass(10, ['a', 'b', 'w']);
    h.close('a');
    h.close('b');
    for (let k = 0; k < 14; k++) h.wait(2).say('w', { type: 'ping', t: k });
    expect(h.room.phase).toBe('racing');
    const sent = h.toAlarm();
    expect(h.room.phase).toBe('results');
    expect(ofType(sent, 'w', 'results')[0]?.order.map((l) => l.left)).toEqual([true, true]);
  });
});

describe("the review's fixes", () => {
  it('counts a player back with their token as heard, so the next event does not mark them gone again', () => {
    const h = racingOf(2, 0);
    const token = h.room.members.find((m) => m.slot === 2)!.token;
    h.pass(5, ['a', 'b']);
    h.close('b');
    const dropped = h.now;
    h.pass(25, ['a']);
    h.join('b2', 'b', token);
    h.pass(1, ['a']);
    expect(h.now - dropped).toBe(26 * S);
    expect(h.status(2)).toBe('racing');
    h.pass(9, ['a']);
    expect(h.status(2)).not.toBe('left');
  });

  it('closes a connection still open once its player has left (a laptop asleep a minute)', () => {
    const h = racingOf(3, 0);
    h.pass(2, ['a', 'b', 'c']);
    h.pass(34, ['a', 'c']);
    expect(h.status(2)).toBe('gone');
    const sent = h.wait(1).karts('a', [kart(1)]);
    expect(h.status(2)).toBe('left');
    expect(closes(sent)).toEqual([{ conn: 'b', why: 'closed' }]);
  });

  it('hands on a racing host that only pings for 2 s, its kart records stopped (a hidden tab)', () => {
    const h = racingOf(2, 0);
    h.wait(1).karts('a', [kart(1)]);
    h.karts('b', [kart(2)]);
    for (let k = 0; k < 4; k++) {
      h.wait(0.5).say('a', { type: 'ping', t: k });
      h.karts('b', [kart(2)]);
    }
    expect(h.view().players.find((p) => p.host)?.slot).toBe(2);
  });

  it('marks a racing player that only pings gone after 5 s', () => {
    const h = racingOf(2, 0);
    h.wait(1).karts('a', [kart(1)]);
    h.karts('b', [kart(2)]);
    for (let k = 0; k < 10; k++) {
      h.wait(0.5).say('b', { type: 'ping', t: k });
      h.karts('a', [kart(1)]);
    }
    expect(h.status(2)).toBe('gone');
    // Its kart records again bring it back.
    h.karts('b', [kart(2)]);
    expect(h.status(2)).toBe('racing');
  });

  it('counts any message as heard in the lobby', () => {
    const h = lobbyOf(2);
    h.wait(20).say('b', { type: 'ping', t: 1 });
    expect(h.room.members.find((m) => m.slot === 2)?.heardAt).toBe(h.now);
  });

  it('goes at once when the only player still loading disconnects', () => {
    const h = new Harness();
    for (const n of ['a', 'b', 'c']) h.join(n);
    h.settings('a', { seed: 7, version: 1, racers: 0 });
    h.loaded('a');
    h.loaded('b');
    h.say('a', { type: 'start' });
    expect(h.room.phase).toBe('loading');
    const sent = h.wait(3).close('c');
    expect(h.room.phase).toBe('racing');
    expect(ofType(sent, 'a', 'go')[0]?.race.players).toEqual([1, 2]);
  });
});

describe('an idle room', () => {
  it('closes 10 minutes after the last person leaves, and then refuses joins', () => {
    const h = new Harness();
    h.join('a');
    h.join('b');
    h.wait(60).say('a', { type: 'leave' });
    h.close('b');
    const emptyAt = h.now;
    expect(h.last.alarm).toBe(emptyAt + cfg.online.rejoinWithin * S);
    h.toAlarm();
    expect(h.last.alarm).toBe(emptyAt + cfg.online.idleClose * S);
    h.toAlarm();
    expect(h.room.closed).toBe(true);
    expect(h.last.alarm).toBeNull();
    const sent = h.join('c');
    expect(ofType(sent, 'c', 'refused')).toEqual([{ type: 'refused', why: 'closed' }]);
    expect(closes(sent)).toEqual([{ conn: 'c', why: 'closed' }]);
  });

  it('stays open when someone comes in before the 10 minutes are up', () => {
    const h = new Harness();
    h.join('a');
    h.say('a', { type: 'leave' });
    h.wait(9 * 60).join('b');
    h.wait(120).alarm();
    expect(h.room.closed).toBe(false);
    expect(h.view().players.map((p) => p.slot)).toEqual([1]);
  });

  it('a new room with nobody in it closes too', () => {
    const h = new Harness();
    h.alarm();
    expect(h.last.alarm).toBe(T0 + cfg.online.idleClose * S);
    h.toAlarm();
    expect(h.room.closed).toBe(true);
  });
});

describe('limits', () => {
  it('closes a connection sending over 60 messages in a second, unreadable ones counted (40 until M9.1)', () => {
    const h = new Harness();
    h.join('a'); // its first message
    h.join('b');
    for (let k = 0; k < config.online.maxRate - 2; k++) expect(closes(h.wait(0.016).say('a', { type: 'ping', t: k }))).toEqual([]);
    expect(closes(h.step({ type: 'unreadable', conn: 'a', bytes: 10 }))).toEqual([]);
    const sent = h.step({ type: 'unreadable', conn: 'a', bytes: 10 });
    expect(closes(sent)).toEqual([{ conn: 'a', why: 'rate' }]);
    expect(h.status(1)).toBe('gone');
    expect(h.view().players.find((p) => p.host)?.slot).toBe(2);
  });

  it('lets 60 messages a second go on and on', () => {
    const h = new Harness();
    h.join('a');
    for (let k = 1; k < 300; k++) expect(closes(h.wait(1 / config.online.maxRate).say('a', { type: 'ping', t: k }))).toEqual([]);
  });

  it('closes a connection sending a message over 1 KB', () => {
    const h = racingOf(2, 0);
    expect(closes(h.say('b', { type: 'ping', t: 1 }, 1024))).toEqual([]);
    expect(closes(h.karts('b', [kart(2)], 1025))).toEqual([{ conn: 'b', why: 'size' }]);
    expect(h.status(2)).toBe('gone');
  });
});

describe('the clock and the alarm', () => {
  it('answers a ping to that connection only', () => {
    const h = new Harness();
    h.join('a');
    h.join('b');
    const sent = h.wait(3).say('b', { type: 'ping', t: 1234.5 });
    expect(sent).toEqual([{ kind: 'send', to: ['b'], message: { type: 'pong', t: 1234.5, server: h.now } }]);
  });

  it('asks for no alarm when nothing is pending', () => {
    const h = lobbyOf(2);
    expect(h.last.alarm).toBeNull();
  });

  it('asks for the earliest pending timer', () => {
    const h = racingOf(2, 0);
    // The race is on: silence counts from the countdown's start, startLead after "go" is sent; 2 s from the host.
    expect(h.last.alarm).toBe(h.now + (cfg.online.startLead + cfg.online.takeOverAfter) * S);
  });
});
