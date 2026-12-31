/**
 * The shapes Milestone 8's parts share (M8.1): what goes over the network, what the room's rules take and give, and
 * what the page's link, the smoothing and the shared clock look like from outside. Types only.
 *
 * Built first so the parts built at the same time agree (`docs/plan/M8-online.md`, "Who builds what, and when"). A part
 * that finds one wrong says so to the lead, who changes it here; parts never change this file themselves.
 *
 * The room's own state (`RoomState`) belongs to `room.ts` (M8.2), which keeps it plain data: it must survive being
 * stored and read back by the server (`JSON.stringify` and `JSON.parse`).
 */
import type { Skill } from '../sim/bot/racer';
import type { ItemNews } from '../sim/items/types';
import type { DriftPhase } from '../sim/car/drift';
import type { BodyMotion } from '../sim/physics/carBody';
import type { Quat, Vec3 } from '../sim/quat';
import type { RacePhase } from '../sim/race';

// ---------------------------------------------------------------- What a kart sends, about 20 times a second

/**
 * One kart as its own computer last saw it: enough to draw it (its body, steering, drift and boost), to bump into it
 * (where it most likely is now), and to place it in the race (`placesOf` reads `race` and the distance round the lap).
 * Packed as a fixed binary record (`packKarts`, `KART_BYTES`).
 */
export interface KartRecord {
  /** The room slot of the kart, 1 to 8: a player's own, or one of the host's racers. */
  slot: number;
  /** When it was taken, in milliseconds on the shared clock (the server's time, `Clock`). */
  time: number;
  position: Vec3;
  rotation: Quat;
  /** Metres per second. */
  velocity: Vec3;
  /** Radians per second about each axis. */
  spin: Vec3;
  /** The steering asked for, as the input record has it (-127 to 127): for the front wheels' angle when drawn. */
  steer: number;
  drift: KartDrift;
  flags: KartFlags;
  race: KartRace;
  /** The item the kart holds (M9, `itemNumber`); 0 for none. */
  item: number;
  /** What is acting on the kart (M9, the bits of `EFFECT`): spun out, a bubble, a gust, a gale. */
  effect: number;
}

/** A kart's drift and boost, as far as the others draw them. */
export interface KartDrift {
  phase: DriftPhase;
  dir: -1 | 0 | 1;
  /** The tier the slide's charge has reached (1 blue, 2 orange, 3 purple), 0 otherwise. */
  tier: 0 | 1 | 2 | 3;
  /** The tier of the boost running, 0 with none. */
  boostTier: 0 | 1 | 2 | 3;
}

export interface KartFlags {
  /** Put back a moment ago and passing through every other kart (M7.2): the others must not meet it either. */
  passing: boolean;
  /** Waiting to be put back (out of the water, flipped, stuck, or R): drawn fading, as on its own computer. */
  respawning: boolean;
}

/** As much of a kart's race as `placesOf` and `raceMetres` read, and a new host needs to take a racer over. */
export interface KartRace {
  phase: RacePhase;
  /** Whether it has crossed the start line since "go". */
  started: boolean;
  /** Whether it went past its next line without going through it. */
  missed: boolean;
  /** Laps finished. */
  laps: number;
  /** The line to go through next: 0 the start line, then the lap gates in order. */
  next: number;
  /** Metres along the lap from the start line. */
  along: number;
  /** The whole race's time in steps (with fractions) once finished; 0 until then. */
  total: number;
}

/**
 * Something that happened with an item (M9.1): a box taken, an item used, a kart hit or a hit blocked. `ItemNews` with
 * the karts as room slots and the moment as shared-clock time.
 */
export interface EventRecord {
  type: ItemNews['type'];
  /** The room slot of the kart that took, used, was hit, popped, blocked or was robbed. */
  slot: number;
  /** Milliseconds on the shared clock. */
  time: number;
  /** The item (`itemNumber`), 1 to 10. */
  item: number;
  /** The box taken, or the thing's number (0 to 65535). */
  id: number;
  /** Where a thing starts, in metres along the lap and right of the centre line. */
  along: number;
  off: number;
  /** The room slot a gull or a parrot flies to, or of the thing's owner; 0 for none. */
  other: number;
}

/** A binary message as read (`unpackBinary`). */
export type BinaryMessage = { kind: 'karts'; records: KartRecord[] } | { kind: 'event'; events: EventRecord[] };

// ---------------------------------------------------------------- The room

/** Where a room is: choosing (lobby), loading the island, racing (the countdown included), or showing the results. */
export type RoomPhase = 'lobby' | 'loading' | 'racing' | 'results';

/** What the host chooses in the lobby. A new room holds placeholder settings until the host sends its own (`createRoom`). */
export interface RoomSettings {
  seed: number;
  /** The generator version of the island (`v1-48213`'s 1). */
  version: number;
  /** Computer racers filling the empty places: 0 up to 8 minus the players. */
  racers: number;
  skill: Skill;
  /** Whether the race has item boxes (M9; Tane: on unless the host turns them off). */
  items: boolean;
}

/** A player as everyone in the room sees them. Their colour is their slot's (slot 1 the kart's own, then `RACER_COLOURS`). */
export interface PlayerView {
  slot: number;
  name: string;
  host: boolean;
  /**
   * `loading` the island, `ready` (loaded, in the lobby), `racing`, `watching` (joined too late for this race),
   * `gone` (silent: back within `online.rejoinWithin`, or `left` after it).
   */
  status: 'loading' | 'ready' | 'racing' | 'watching' | 'gone' | 'left';
}

/** One race, as the server set it going. */
export interface RaceView {
  seed: number;
  version: number;
  skill: Skill;
  /** Whether it has item boxes (M9). */
  items: boolean;
  /** When "go" is, in milliseconds on the shared clock. The countdown runs before it. */
  startAt: number;
  /** Each kart's grid slot (0 the front row's middle), by room slot: `grid[slot - 1]`; 8 long, -1 for a slot with no kart in the race. */
  grid: number[];
  /** The room slots racing as players, and as computer racers (run by the host). */
  players: number[];
  racers: number[];
}

/** The room as everyone in it sees it. */
export interface RoomView {
  code: string;
  phase: RoomPhase;
  players: PlayerView[];
  settings: RoomSettings;
  /** The race under way or just run; null in the lobby before the first. */
  race: RaceView | null;
  /** When the race ends whatever happens (60 s after the first player finished), in shared-clock ms; null until then. */
  endsAt: number | null;
}

/** One line of the results, first place first. */
export interface ResultLine {
  slot: number;
  /**
   * The player's name as it was in the race (a late joiner may have taken the slot since); '' for a computer racer, whose
   * name the game gives from its own list by slot.
   */
  name: string;
  /** The race's time in steps (with fractions); null for a kart placed by distance. */
  total: number | null;
  /** The player left during the race. */
  left: boolean;
}

/** Why the server would not let a connection in, or closed it. */
export type RefuseReason =
  | 'full' // 8 players already
  | 'unknown' // no room with that code
  | 'protocol' // another game version: reload the page
  | 'origin' // not the game's own address
  | 'rate' // too many messages a second
  | 'size' // a message too big
  | 'closed'; // the room closed

/** What a game sends the server, as JSON text. */
export type ClientMessage =
  | { type: 'hello'; protocol: number; name: string; token?: string }
  | { type: 'settings'; settings: RoomSettings } // host only
  | { type: 'start' } // host only
  /** The island is built. Its lap's length lets the server place karts not finished by distance (`placesOf`). */
  | { type: 'loaded'; seed: number; version: number; lapLength: number }
  | { type: 'ping'; t: number } // t: the game's own clock, in ms
  | { type: 'leave' };

/** What the server sends a game, as JSON text. */
export type ServerMessage =
  /** You are in: your slot, the token to come back with, the room; coming back mid-race, your kart's last record too. */
  | { type: 'welcome'; slot: number; token: string; room: RoomView; rejoin?: KartRecord }
  | { type: 'room'; room: RoomView }
  | { type: 'go'; race: RaceView }
  | { type: 'results'; order: ResultLine[] }
  | { type: 'host'; slot: number }
  | { type: 'pong'; t: number; server: number }
  | { type: 'refused'; why: RefuseReason };

// ---------------------------------------------------------------- The room's rules (room.ts, M8.2)

/** One connection to a room, as the server names it. */
export type ConnId = string;

/** What happens to a room: the server turns each socket's doings into one of these for `stepRoom`. */
export type RoomEvent =
  | { type: 'join'; conn: ConnId; hello: Extract<ClientMessage, { type: 'hello' }> }
  | { type: 'message'; conn: ConnId; message: ClientMessage; bytes: number }
  | { type: 'karts'; conn: ConnId; records: KartRecord[]; bytes: number }
  /** Item events (M9). */
  | { type: 'events'; conn: ConnId; events: EventRecord[]; bytes: number }
  /** A message that could not be read (`decodeClient` or `unpackBinary` gave nothing). */
  | { type: 'unreadable'; conn: ConnId; bytes: number }
  | { type: 'close'; conn: ConnId }
  | { type: 'alarm' };

/** What the room's rules ask the server to do. */
export type Outgoing =
  | { kind: 'send'; to: readonly ConnId[]; message: ServerMessage }
  /** Kart records to pass on as one binary message: a player's own stamped with its slot, the host's racers as sent. */
  | { kind: 'relay'; to: readonly ConnId[]; records: readonly KartRecord[] }
  /** Item events to pass on as one binary message (M9): a player's own, or the host's racers', as sent. */
  | { kind: 'events'; to: readonly ConnId[]; events: readonly EventRecord[] }
  | { kind: 'close'; conn: ConnId; why: RefuseReason };

/**
 * What `stepRoom(room, event, now, random)` gives back: the room after it, what to send, and when to be woken next
 * (an `alarm` event, in shared-clock ms), or null for no wake-up.
 */
export interface RoomStep<Room> {
  room: Room;
  send: Outgoing[];
  alarm: number | null;
}

// ---------------------------------------------------------------- The game's side

/**
 * The game's connection to its room: over a browser WebSocket on the page (`createServerLink`, M8.6b), or through the
 * fake relay in tests (`src/testing/fakeRelay.ts`, M8.6a). Times are the game's own clock in ms.
 */
export interface Link {
  send(message: ClientMessage): void;
  sendKarts(records: readonly KartRecord[]): void;
  /** Item events (M9), any number, in order: sent only while open, like karts; otherwise dropped. */
  sendEvents(events: readonly EventRecord[]): void;
  onMessage(handler: (message: ServerMessage, receivedAt: number) => void): void;
  onKarts(handler: (records: readonly KartRecord[], receivedAt: number) => void): void;
  onEvents(handler: (events: readonly EventRecord[], receivedAt: number) => void): void;
  onStatus(handler: (status: LinkStatus) => void): void;
  close(): void;
}

/** `open`; `connecting` (at first, and while trying again after a drop); `closed` for good, with the reason if refused. */
export type LinkStatus = { state: 'connecting' } | { state: 'open' } | { state: 'closed'; why: RefuseReason | 'unreachable' | 'left' };

/** A remote kart as it is drawn: where it was `online.drawBehind` ago, smoothed (M8.5). */
export interface DrawnKart extends BodyMotion {
  slot: number;
  steer: number;
  drift: KartDrift;
  flags: KartFlags;
  /** The item it holds and what acts on it (M9), from its newest record. */
  item: number;
  effect: number;
  /** 1 while it is heard from; falling to 0 once it has been silent for `online.fadeAfter`. */
  fade: number;
}

/** One remote kart's received records, smoothed (M8.5, `createSmoother`). Times are shared-clock ms. */
export interface Smoother {
  /** A record as it arrived. Late or repeated ones change nothing. */
  add(record: KartRecord, receivedAt: number): void;
  /** The kart to draw at shared-clock time `now`: `online.drawBehind` in the past; null before anything arrived. */
  drawn(now: number): DrawnKart | null;
  /** Where it most likely is at `now`, for bumping into: the last record moved on by its velocity, at most `online.aheadMax`. */
  ahead(now: number): BodyMotion | null;
  /** The newest record, for places and for taking the kart over; null before anything arrived. */
  latest(): KartRecord | null;
  /** Milliseconds since the last record arrived, by the shared clock. */
  silentFor(now: number): number;
}

/** The shared clock: the server's time worked out from pings (M8.5, `createClock`). */
export interface Clock {
  /** A pong: `sent` and `received` on the game's own clock, `server` the server's time when it answered. */
  addPong(sent: number, server: number, received: number): void;
  /** The server's time at the game's own time `local`. Before any pong, `local` itself. */
  now(local: number): number;
  /** Whether enough pongs have come in to trust it. */
  readonly settled: boolean;
}
