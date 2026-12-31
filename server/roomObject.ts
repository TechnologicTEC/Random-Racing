/**
 * One room (M8.3): a Durable Object that keeps the room's state, turns what its sockets do into the room's events,
 * steps the room's rules (`src/net/room.ts`) and does what they say: messages sent, kart records and item events passed
 * on, sockets closed, and the next alarm set. The rules decide everything; this is only the Cloudflare side of them.
 *
 * The sockets use the Hibernation API, so a quiet room costs nothing while its players stay connected. Each socket
 * carries its connection's name (`conn`) in its attachment, and is tagged with it to be found again. The room's state
 * is kept in storage as one value, so it survives hibernation; while awake it is also held in memory.
 *
 * Storage writes are counted on the free plan (100,000 rows a day, `setAlarm` one row too), and kart records arrive
 * about 20 times a second from every player. So a step that tells anyone something (a welcome, the room, "go", the
 * results, the host, a refusal) is saved at once, but kart records and pongs, which change only the records and the
 * times things were heard, are saved at most once a second; item events (M9), of which the room keeps nothing, are never
 * a reason to save (`saves.ts`); and an alarm already set early enough is left as it is
 * (one that wakes the room for nothing is harmless: the rules see nothing due).
 */
import { DurableObject } from 'cloudflare:workers';
import { config } from '../src/config';
import { decodeClient, encodeMessage, packEvents, packKarts, unpackBinary } from '../src/net/protocol';
import { createRoom, nextAlarm, stepRoom, type RoomRules, type RoomState } from '../src/net/room';
import type { ConnId, Outgoing, RefuseReason, RoomEvent } from '../src/net/types';
import { savesNow } from './saves';
import { broughtUpToDate } from './stored';

/** The close code of a socket refused or put out; the reason given with it is the `RefuseReason`, as the `refused` message just before it says. */
export const CLOSE_REFUSED = 4000;

/** What the room keeps in storage, under one key so a save is one row written. */
interface Stored {
  room: RoomState;
  /** How many times faster than real time the room's timers run: 1, except for a test room (`ROOM_TEST`). */
  speed: number;
}
const KEY = 'room';

/** What each socket carries through hibernation. */
interface Attachment {
  conn: ConnId;
  /** Whether it has said hello: its first `hello` is its joining; any later one is only a message. */
  hello: boolean;
}

/** The online times the room's rules read, in seconds: divided by a test room's speed. */
const TIMES = ['fadeAfter', 'rejoinWithin', 'takeOverAfter', 'loadWait', 'startLead', 'endAfter', 'resultsFor', 'idleClose'] as const;

/** The room's rules from the game's own config; a test room's run `speed` times faster, its message limit raised with them. */
export function rulesFor(speed: number): RoomRules {
  const online = { ...config.online, maxRate: config.online.maxRate * speed };
  for (const key of TIMES) online[key] = config.online[key] / speed;
  return { online, sim: { race: { countdown: config.sim.race.countdown / speed } } };
}

/** A socket answered only to say why it cannot come in, then closed. */
export function refusedSocket(why: RefuseReason): Response {
  const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
  server.accept();
  server.send(encodeMessage({ type: 'refused', why }));
  server.close(CLOSE_REFUSED, why);
  return new Response(null, { status: 101, webSocket: client });
}

export class RoomObject extends DurableObject<Env> {
  /** The room as stored; null for no room (never opened, or closed and its storage deleted). */
  private stored: Stored | null;
  private rules: RoomRules;
  /** The alarm set, as far as this instance knows; read from storage on waking. */
  private alarmAt: number | null = null;
  /** When the room was last saved, by the server's clock. */
  private savedAt = -Infinity;

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    const stored = ctx.storage.kv.get<Stored>(KEY);
    this.stored = stored ? { ...stored, room: broughtUpToDate(stored.room) } : null;
    this.rules = rulesFor(this.stored?.speed ?? 1);
    void ctx.blockConcurrencyWhile(async () => {
      this.alarmAt = await ctx.storage.getAlarm();
    });
  }

  /** Opens a new room under `code` (asked by the Worker); false if this one is already open. */
  async open(code: string, speed: number): Promise<boolean> {
    if (this.stored) return false;
    const now = Date.now();
    this.stored = { room: createRoom(code, now), speed };
    this.rules = rulesFor(speed);
    this.save(now);
    await this.wake(nextAlarm(this.stored.room, now, this.rules));
    return true;
  }

  /** A game's WebSocket, passed on by the Worker once its address is checked. */
  override async fetch(): Promise<Response> {
    if (!this.stored) return refusedSocket('unknown');
    const [client, server] = Object.values(new WebSocketPair()) as [WebSocket, WebSocket];
    const conn = crypto.randomUUID();
    this.ctx.acceptWebSocket(server, [conn]);
    server.serializeAttachment({ conn, hello: false } satisfies Attachment);
    return new Response(null, { status: 101, webSocket: client });
  }

  override async webSocketMessage(ws: WebSocket, data: string | ArrayBuffer): Promise<void> {
    const now = Date.now();
    const attachment = ws.deserializeAttachment() as Attachment | null;
    if (!attachment) return;
    await this.apply(eventOf(ws, attachment, data), now, ws);
  }

  override async webSocketClose(ws: WebSocket, code: number): Promise<void> {
    // The close answered, so the game's socket finishes closing: `wrangler dev`'s runtime does not answer it itself,
    // whatever the compatibility date says. Harmless where it does (the call is then ignored).
    try {
      ws.close(code === 1005 || code === 1006 || code === 1015 ? 1000 : code, 'closed');
    } catch {
      // Closed already.
    }
    await this.gone(ws);
  }

  override async webSocketError(ws: WebSocket): Promise<void> {
    await this.gone(ws);
  }

  override async alarm(): Promise<void> {
    this.alarmAt = null;
    await this.apply({ type: 'alarm' }, Date.now());
  }

  private async gone(ws: WebSocket): Promise<void> {
    const attachment = ws.deserializeAttachment() as Attachment | null;
    if (attachment) await this.apply({ type: 'close', conn: attachment.conn }, Date.now());
  }

  /** One step of the room's rules, at `now` (the server's clock, taken once for the event), and what it asks for. */
  private async apply(event: RoomEvent, now: number, from?: WebSocket): Promise<void> {
    const stored = this.stored;
    if (!stored) {
      if (from) closeWith(from, 'closed');
      return;
    }
    const step = stepRoom(stored.room, event, now, random, this.rules);
    stored.room = step.room;
    for (const out of step.send) this.deliver(out);
    if (step.room.closed) {
      await this.shut();
      return;
    }
    if (savesNow(event, step.send, now - this.savedAt)) this.save(now);
    await this.wake(step.alarm);
  }

  private deliver(out: Outgoing): void {
    switch (out.kind) {
      case 'send': {
        const text = encodeMessage(out.message);
        for (const conn of out.to) sendTo(this.socket(conn), text);
        return;
      }
      case 'relay': {
        const bytes = packKarts(out.records);
        for (const conn of out.to) sendTo(this.socket(conn), bytes);
        return;
      }
      case 'events': {
        const bytes = packEvents(out.events);
        for (const conn of out.to) sendTo(this.socket(conn), bytes);
        return;
      }
      case 'close': {
        const ws = this.socket(out.conn);
        if (ws) closeWith(ws, out.why, false);
        return;
      }
    }
  }

  private socket(conn: ConnId): WebSocket | undefined {
    return this.ctx.getWebSockets(conn)[0];
  }

  private save(now: number): void {
    if (!this.stored) return;
    this.ctx.storage.kv.put(KEY, this.stored);
    this.savedAt = now;
  }

  /**
   * Makes sure the room is woken by `at`. An alarm already set no later than that is kept, even one due now (it is
   * about to run, and sets the next).
   */
  private async wake(at: number | null): Promise<void> {
    if (at === null) return;
    if (this.alarmAt !== null && this.alarmAt <= at) return;
    this.alarmAt = at;
    await this.ctx.storage.setAlarm(at);
  }

  /** The room closed (empty for `online.idleClose`): anyone still connected without having joined is put out, and its storage deleted (its alarm with it). */
  private async shut(): Promise<void> {
    for (const ws of this.ctx.getWebSockets()) closeWith(ws, 'closed');
    this.stored = null;
    this.alarmAt = null;
    await this.ctx.storage.deleteAll();
  }
}

/** What a socket's message is to the room: its first hello its joining, then messages, kart records, item events, or something unreadable. */
function eventOf(ws: WebSocket, attachment: Attachment, data: string | ArrayBuffer): RoomEvent {
  const conn = attachment.conn;
  if (typeof data !== 'string') {
    const bytes = data.byteLength;
    const binary = unpackBinary(data);
    if (binary === null) return { type: 'unreadable', conn, bytes };
    return binary.kind === 'karts' ? { type: 'karts', conn, records: binary.records, bytes } : { type: 'events', conn, events: binary.events, bytes };
  }
  const bytes = encoder.encode(data).byteLength;
  const message = decodeClient(data);
  if (message === null) return { type: 'unreadable', conn, bytes };
  if (message.type === 'hello' && !attachment.hello) {
    ws.serializeAttachment({ ...attachment, hello: true } satisfies Attachment);
    return { type: 'join', conn, hello: message };
  }
  return { type: 'message', conn, message, bytes };
}

const encoder = new TextEncoder();

function sendTo(ws: WebSocket | undefined, data: string | Uint8Array): void {
  try {
    ws?.send(data);
  } catch {
    // Closing already: its close event follows.
  }
}

/** Closes a socket with its reason; `tell` first sends the `refused` message (the room's rules send their own). */
function closeWith(ws: WebSocket, why: RefuseReason, tell = true): void {
  try {
    if (tell) ws.send(encodeMessage({ type: 'refused', why }));
    ws.close(CLOSE_REFUSED, why);
  } catch {
    // Closed already.
  }
}

/** A number from 0 up to 1 for the room's rules (tokens, the grid). */
function random(): number {
  return crypto.getRandomValues(new Uint32Array(1))[0]! / 2 ** 32;
}
