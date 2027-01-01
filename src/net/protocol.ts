/**
 * What goes over the network (M8.1): each kart's state as a fixed binary record, about 20 times a second; the room's
 * messages as JSON text; and the small rules both ends must agree on (room codes, names, the message version).
 *
 * Pure: no clock, no chance, nothing of the page. The game and the server (`server/`) both use it.
 *
 * A binary message is one byte for its kind, one for how many records follow, then the records. Kinds: `1` karts
 * (`KART_BYTES` each), `2` item events (M9, 22 bytes each). A message of any other kind, or the wrong length, is skipped.
 */
import { itemOf } from '../sim/items/types';
import type {
  BinaryMessage,
  ClientMessage,
  EventRecord,
  KartRecord,
  PlayerView,
  RaceView,
  RefuseReason,
  ResultLine,
  RoomSettings,
  RoomView,
  ServerMessage,
} from './types';

/** The message version. A game whose `hello` gives another is refused (`helloProblem`) and told to reload the page. 2: items (M9). */
export const PROTOCOL = 2;

/** The most kart records one message carries: a whole race. */
export const BUNDLE_LIMIT = 8;
/** The most events one message carries. */
export const EVENT_LIMIT = 32;

const KIND_KARTS = 1;
const KIND_EVENTS = 2;
const HEADER = 2;

/** The bytes one kart record takes. */
export const KART_BYTES = 57;
const EVENT_BYTES = 22;
/** The kinds of event, each sent as its place here plus one. */
const EVENT_TYPES = ['take', 'use', 'hit', 'block', 'pop', 'rob'] as const;

const DRIFT_PHASES = ['none', 'hop', 'slide'] as const;
const RACE_PHASES = ['countdown', 'racing', 'finished'] as const;
const SKILLS = ['easy', 'normal', 'hard'] as const;
const REFUSALS: readonly RefuseReason[] = ['full', 'unknown', 'protocol', 'origin', 'rate', 'size', 'closed'];
const ROOM_PHASES = ['lobby', 'loading', 'racing', 'results'] as const;
const STATUSES = ['loading', 'ready', 'racing', 'watching', 'gone', 'left'] as const;

/** Rounding of the packed numbers: velocity in centimetres a second, spin in milliradians a second, a turn's parts in 32767ths. */
const VELOCITY_SCALE = 100;
const SPIN_SCALE = 1000;
const TURN_SCALE = 32767;
const INT16 = 32767;

const FLAG_PASSING = 1;
const FLAG_RESPAWNING = 2;
const FLAG_STARTED = 4;
const FLAG_MISSED = 8;

// ---------------------------------------------------------------- Binary

/** Packs kart records into one binary message: a player's own kart, or the host's kart and its racers together. */
export function packKarts(records: readonly KartRecord[]): Uint8Array {
  if (records.length < 1 || records.length > BUNDLE_LIMIT) throw new Error(`A kart message carries 1 to ${BUNDLE_LIMIT} karts, not ${records.length}`);
  const bytes = new Uint8Array(HEADER + records.length * KART_BYTES);
  const view = new DataView(bytes.buffer);
  view.setUint8(0, KIND_KARTS);
  view.setUint8(1, records.length);
  records.forEach((record, k) => writeKart(view, HEADER + k * KART_BYTES, record));
  return bytes;
}

/** Packs item events into one binary message (M9). */
export function packEvents(events: readonly EventRecord[]): Uint8Array {
  if (events.length < 1 || events.length > EVENT_LIMIT) throw new Error(`An event message carries 1 to ${EVENT_LIMIT} events, not ${events.length}`);
  const bytes = new Uint8Array(HEADER + events.length * EVENT_BYTES);
  const view = new DataView(bytes.buffer);
  view.setUint8(0, KIND_EVENTS);
  view.setUint8(1, events.length);
  events.forEach((event, k) => {
    const at = HEADER + k * EVENT_BYTES;
    view.setUint8(at, EVENT_TYPES.indexOf(event.type) + 1);
    view.setUint8(at + 1, event.slot);
    view.setFloat64(at + 2, event.time, true);
    view.setUint8(at + 10, event.item);
    view.setUint16(at + 11, event.id, true);
    view.setFloat32(at + 13, event.along, true);
    view.setFloat32(at + 17, event.off, true);
    view.setUint8(at + 21, event.other);
  });
  return bytes;
}

/** Reads a binary message; null for one of an unknown kind, the wrong length or a value out of range. Never throws. */
export function unpackBinary(data: Uint8Array | ArrayBuffer): BinaryMessage | null {
  const bytes = data instanceof Uint8Array ? data : new Uint8Array(data);
  if (bytes.length < HEADER) return null;
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  const kind = view.getUint8(0);
  const count = view.getUint8(1);
  if (kind === KIND_KARTS) {
    if (count < 1 || count > BUNDLE_LIMIT || bytes.length !== HEADER + count * KART_BYTES) return null;
    const records: KartRecord[] = [];
    for (let k = 0; k < count; k++) {
      const record = readKart(view, HEADER + k * KART_BYTES);
      if (record === null) return null;
      records.push(record);
    }
    return { kind: 'karts', records };
  }
  if (kind === KIND_EVENTS) {
    if (count < 1 || count > EVENT_LIMIT || bytes.length !== HEADER + count * EVENT_BYTES) return null;
    const events: EventRecord[] = [];
    for (let k = 0; k < count; k++) {
      const event = readEvent(view, HEADER + k * EVENT_BYTES);
      if (event === null) return null;
      events.push(event);
    }
    return { kind: 'event', events };
  }
  return null;
}

/** One event; null for an unknown type or item, or a number that is not finite. */
function readEvent(view: DataView, at: number): EventRecord | null {
  const type = EVENT_TYPES[view.getUint8(at) - 1];
  const time = view.getFloat64(at + 2, true);
  const item = view.getUint8(at + 10);
  const along = view.getFloat32(at + 13, true);
  const off = view.getFloat32(at + 17, true);
  if (type === undefined || itemOf(item) === null || !Number.isFinite(time) || !Number.isFinite(along) || !Number.isFinite(off)) return null;
  return { type, slot: view.getUint8(at + 1), time, item, id: view.getUint16(at + 11, true), along, off, other: view.getUint8(at + 21) };
}

function writeKart(view: DataView, at: number, record: KartRecord): void {
  view.setUint8(at, record.slot);
  view.setFloat64(at + 1, record.time, true);
  view.setFloat32(at + 9, record.position.x, true);
  view.setFloat32(at + 13, record.position.y, true);
  view.setFloat32(at + 17, record.position.z, true);
  // A turn and its opposite are the same turn: keep the one with w at or above 0.
  const { x, y, z, w } = record.rotation;
  const sign = w < 0 ? -1 : 1;
  view.setInt16(at + 21, clampInt16(sign * x * TURN_SCALE), true);
  view.setInt16(at + 23, clampInt16(sign * y * TURN_SCALE), true);
  view.setInt16(at + 25, clampInt16(sign * z * TURN_SCALE), true);
  view.setInt16(at + 27, clampInt16(sign * w * TURN_SCALE), true);
  view.setInt16(at + 29, clampInt16(record.velocity.x * VELOCITY_SCALE), true);
  view.setInt16(at + 31, clampInt16(record.velocity.y * VELOCITY_SCALE), true);
  view.setInt16(at + 33, clampInt16(record.velocity.z * VELOCITY_SCALE), true);
  view.setInt16(at + 35, clampInt16(record.spin.x * SPIN_SCALE), true);
  view.setInt16(at + 37, clampInt16(record.spin.y * SPIN_SCALE), true);
  view.setInt16(at + 39, clampInt16(record.spin.z * SPIN_SCALE), true);
  view.setInt8(at + 41, Math.max(-127, Math.min(127, Math.round(record.steer))));
  const drift = record.drift;
  view.setUint8(at + 42, DRIFT_PHASES.indexOf(drift.phase) | ((drift.dir + 1) << 2) | (drift.tier << 4) | (drift.boostTier << 6));
  const race = record.race;
  view.setUint8(
    at + 43,
    (record.flags.passing ? FLAG_PASSING : 0) | (record.flags.respawning ? FLAG_RESPAWNING : 0) | (race.started ? FLAG_STARTED : 0) | (race.missed ? FLAG_MISSED : 0),
  );
  view.setUint8(at + 44, RACE_PHASES.indexOf(race.phase));
  view.setUint8(at + 45, race.laps);
  view.setUint8(at + 46, race.next);
  view.setFloat32(at + 47, race.along, true);
  view.setFloat32(at + 51, race.total, true);
  view.setUint8(at + 55, record.item);
  view.setUint8(at + 56, record.effect);
}

function readKart(view: DataView, at: number): KartRecord | null {
  const driftByte = view.getUint8(at + 42);
  const phase = DRIFT_PHASES[driftByte & 3];
  const dir = ((driftByte >> 2) & 3) - 1;
  const racePhase = RACE_PHASES[view.getUint8(at + 44)];
  if (phase === undefined || dir > 1 || racePhase === undefined) return null;
  const qx = view.getInt16(at + 21, true);
  const qy = view.getInt16(at + 23, true);
  const qz = view.getInt16(at + 25, true);
  const qw = view.getInt16(at + 27, true);
  const length = Math.sqrt(qx * qx + qy * qy + qz * qz + qw * qw);
  if (length === 0) return null;
  const flags = view.getUint8(at + 43);
  return {
    slot: view.getUint8(at),
    time: view.getFloat64(at + 1, true),
    position: { x: view.getFloat32(at + 9, true), y: view.getFloat32(at + 13, true), z: view.getFloat32(at + 17, true) },
    rotation: { x: qx / length, y: qy / length, z: qz / length, w: qw / length },
    velocity: {
      x: view.getInt16(at + 29, true) / VELOCITY_SCALE,
      y: view.getInt16(at + 31, true) / VELOCITY_SCALE,
      z: view.getInt16(at + 33, true) / VELOCITY_SCALE,
    },
    spin: { x: view.getInt16(at + 35, true) / SPIN_SCALE, y: view.getInt16(at + 37, true) / SPIN_SCALE, z: view.getInt16(at + 39, true) / SPIN_SCALE },
    steer: view.getInt8(at + 41),
    drift: { phase, dir: dir as -1 | 0 | 1, tier: ((driftByte >> 4) & 3) as 0 | 1 | 2 | 3, boostTier: ((driftByte >> 6) & 3) as 0 | 1 | 2 | 3 },
    flags: { passing: (flags & FLAG_PASSING) !== 0, respawning: (flags & FLAG_RESPAWNING) !== 0 },
    race: {
      phase: racePhase,
      started: (flags & FLAG_STARTED) !== 0,
      missed: (flags & FLAG_MISSED) !== 0,
      laps: view.getUint8(at + 45),
      next: view.getUint8(at + 46),
      along: view.getFloat32(at + 47, true),
      total: view.getFloat32(at + 51, true),
    },
    item: view.getUint8(at + 55),
    effect: view.getUint8(at + 56),
  };
}

function clampInt16(value: number): number {
  return Math.max(-INT16, Math.min(INT16, Math.round(value)));
}

// ---------------------------------------------------------------- JSON

/** A room message as text. */
export function encodeMessage(message: ClientMessage | ServerMessage): string {
  return JSON.stringify(message);
}

/** Reads a message from a game; null for anything that is not one, in full. Never throws. */
export function decodeClient(text: string): ClientMessage | null {
  const m = parse(text);
  if (m === null) return null;
  switch (m.type) {
    case 'hello':
      if (!isNumber(m.protocol) || typeof m.name !== 'string' || !(m.token === undefined || typeof m.token === 'string')) return null;
      return m.token === undefined ? { type: 'hello', protocol: m.protocol, name: m.name } : { type: 'hello', protocol: m.protocol, name: m.name, token: m.token };
    case 'settings': {
      const settings = readSettings(m.settings);
      return settings === null ? null : { type: 'settings', settings };
    }
    case 'start':
      return { type: 'start' };
    case 'loaded':
      return isNumber(m.seed) && isNumber(m.version) && isNumber(m.lapLength) && m.lapLength > 0
        ? { type: 'loaded', seed: m.seed, version: m.version, lapLength: m.lapLength }
        : null;
    case 'ping':
      return isNumber(m.t) ? { type: 'ping', t: m.t } : null;
    case 'leave':
      return { type: 'leave' };
    default:
      return null;
  }
}

/** Reads a message from the server; null for anything that is not one, in full. Never throws. */
export function decodeServer(text: string): ServerMessage | null {
  const m = parse(text);
  if (m === null) return null;
  switch (m.type) {
    case 'welcome': {
      const room = readRoom(m.room);
      if (!isNumber(m.slot) || typeof m.token !== 'string' || room === null) return null;
      if (m.rejoin === undefined) return { type: 'welcome', slot: m.slot, token: m.token, room };
      const rejoin = readKartJson(m.rejoin);
      return rejoin === null ? null : { type: 'welcome', slot: m.slot, token: m.token, room, rejoin };
    }
    case 'room': {
      const room = readRoom(m.room);
      return room === null ? null : { type: 'room', room };
    }
    case 'go': {
      const race = readRace(m.race);
      return race === null ? null : { type: 'go', race };
    }
    case 'results': {
      if (!Array.isArray(m.order)) return null;
      const order = m.order.map(readResult);
      return order.every((line): line is ResultLine => line !== null) ? { type: 'results', order } : null;
    }
    case 'host':
      return isNumber(m.slot) ? { type: 'host', slot: m.slot } : null;
    case 'pong':
      return isNumber(m.t) && isNumber(m.server) ? { type: 'pong', t: m.t, server: m.server } : null;
    case 'refused':
      return REFUSALS.includes(m.why as RefuseReason) ? { type: 'refused', why: m.why as RefuseReason } : null;
    default:
      return null;
  }
}

/** Why a `hello` cannot join, before anything about the room is looked at: another message version. Null if it can. */
export function helloProblem(hello: Extract<ClientMessage, { type: 'hello' }>): RefuseReason | null {
  return hello.protocol === PROTOCOL ? null : 'protocol';
}

type Loose = Record<string, unknown>;

function parse(text: string): (Loose & { type: unknown }) | null {
  let value: unknown;
  try {
    value = JSON.parse(text);
  } catch {
    return null;
  }
  return isObject(value) && typeof value.type === 'string' ? (value as Loose & { type: unknown }) : null;
}

function isObject(value: unknown): value is Loose {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isNumberList(value: unknown): value is number[] {
  return Array.isArray(value) && value.every(isNumber);
}

function readSettings(value: unknown): RoomSettings | null {
  if (!isObject(value)) return null;
  const { seed, version, racers, skill, items } = value;
  if (typeof items !== 'boolean') return null;
  if (!isNumber(seed) || !isNumber(version) || !isNumber(racers) || !SKILLS.includes(skill as RoomSettings['skill'])) return null;
  return { seed, version, racers, skill: skill as RoomSettings['skill'], items };
}

function readRace(value: unknown): RaceView | null {
  if (!isObject(value)) return null;
  const { seed, version, skill, items, startAt, grid, players, racers } = value;
  if (typeof items !== 'boolean') return null;
  if (!isNumber(seed) || !isNumber(version) || !SKILLS.includes(skill as RaceView['skill']) || !isNumber(startAt)) return null;
  if (!isNumberList(grid) || !isNumberList(players) || !isNumberList(racers)) return null;
  return { seed, version, skill: skill as RaceView['skill'], items, startAt, grid, players, racers };
}

function readPlayer(value: unknown): PlayerView | null {
  if (!isObject(value)) return null;
  const { slot, name, host, status } = value;
  if (!isNumber(slot) || typeof name !== 'string' || typeof host !== 'boolean' || !STATUSES.includes(status as PlayerView['status'])) return null;
  return { slot, name, host, status: status as PlayerView['status'] };
}

function readRoom(value: unknown): RoomView | null {
  if (!isObject(value)) return null;
  const { code, phase, players, settings, race, endsAt } = value;
  if (typeof code !== 'string' || !ROOM_PHASES.includes(phase as RoomView['phase']) || !Array.isArray(players)) return null;
  const list = players.map(readPlayer);
  const readSettingsValue = readSettings(settings);
  const readRaceValue = race === null ? null : readRace(race);
  if (!list.every((p): p is PlayerView => p !== null) || readSettingsValue === null || (race !== null && readRaceValue === null)) return null;
  if (!(endsAt === null || isNumber(endsAt))) return null;
  return { code, phase: phase as RoomView['phase'], players: list, settings: readSettingsValue, race: readRaceValue, endsAt };
}

function readResult(value: unknown): ResultLine | null {
  if (!isObject(value)) return null;
  const { slot, name, total, left } = value;
  if (!isNumber(slot) || typeof name !== 'string' || !(total === null || isNumber(total)) || typeof left !== 'boolean') return null;
  return { slot, name, total, left };
}

function readVec(value: unknown): { x: number; y: number; z: number } | null {
  return isObject(value) && isNumber(value.x) && isNumber(value.y) && isNumber(value.z) ? { x: value.x, y: value.y, z: value.z } : null;
}

/** A kart record sent as JSON (a `welcome`'s `rejoin`). */
function readKartJson(value: unknown): KartRecord | null {
  if (!isObject(value)) return null;
  const position = readVec(value.position);
  const velocity = readVec(value.velocity);
  const spin = readVec(value.spin);
  const r = value.rotation;
  const drift = value.drift;
  const flags = value.flags;
  const race = value.race;
  if (position === null || velocity === null || spin === null || !isObject(r) || !isObject(drift) || !isObject(flags) || !isObject(race)) return null;
  if (!isNumber(r.x) || !isNumber(r.y) || !isNumber(r.z) || !isNumber(r.w)) return null;
  if (!isNumber(value.slot) || !isNumber(value.time) || !isNumber(value.steer) || !isNumber(value.item) || !isNumber(value.effect)) return null;
  if (!DRIFT_PHASES.includes(drift.phase as KartRecord['drift']['phase']) || ![-1, 0, 1].includes(drift.dir as number)) return null;
  if (![0, 1, 2, 3].includes(drift.tier as number) || ![0, 1, 2, 3].includes(drift.boostTier as number)) return null;
  if (typeof flags.passing !== 'boolean' || typeof flags.respawning !== 'boolean') return null;
  if (!RACE_PHASES.includes(race.phase as KartRecord['race']['phase']) || typeof race.started !== 'boolean' || typeof race.missed !== 'boolean') return null;
  if (!isNumber(race.laps) || !isNumber(race.next) || !isNumber(race.along) || !isNumber(race.total)) return null;
  return {
    slot: value.slot,
    time: value.time,
    position,
    rotation: { x: r.x, y: r.y, z: r.z, w: r.w },
    velocity,
    spin,
    steer: value.steer,
    drift: {
      phase: drift.phase as KartRecord['drift']['phase'],
      dir: drift.dir as -1 | 0 | 1,
      tier: drift.tier as 0 | 1 | 2 | 3,
      boostTier: drift.boostTier as 0 | 1 | 2 | 3,
    },
    flags: { passing: flags.passing, respawning: flags.respawning },
    race: {
      phase: race.phase as KartRecord['race']['phase'],
      started: race.started,
      missed: race.missed,
      laps: race.laps,
      next: race.next,
      along: race.along,
      total: race.total,
    },
    item: value.item,
    effect: value.effect,
  };
}

// ---------------------------------------------------------------- Codes and names

/** The letters a room code is made of: A to Z without I and O, which read as 1 and 0. */
export const ROOM_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

/** The letters in a room code. */
export const CODE_LENGTH = 4;

/** A typed room code as the server knows it (in capitals, without spaces), or null if it cannot be one. */
export function normaliseCode(text: string): string | null {
  const code = text.replace(/\s+/g, '').toUpperCase();
  if (code.length !== CODE_LENGTH) return null;
  for (const letter of code) if (!ROOM_LETTERS.includes(letter)) return null;
  return code;
}

/**
 * A typed name as it is shown: letters (any language), digits, spaces and `-_'` kept, anything else a space; spaces run
 * together; trimmed; cut to `max` characters. An empty result is the room's to name ("Player 3").
 */
export function cleanName(text: string, max: number): string {
  const kept = text.normalize('NFC').replace(/[^\p{L}\p{M}\p{N} \-_']/gu, ' ').replace(/\s+/g, ' ').trim();
  return [...kept].slice(0, max).join('').trim();
}
