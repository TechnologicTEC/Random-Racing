/**
 * The link to the game server (M8.6b): a `Link` over a browser WebSocket, made from `src/net/protocol.ts` alone.
 *
 * `createRoom` asks the server for a new room (`POST /rooms`). `createServerLink` connects to one
 * (`ws(s)://.../rooms/CODE`), says `hello` with the token kept for that room in the tab's `sessionStorage` (so a
 * reloaded page comes back in its own slot), pings for the shared clock, and tries again after a dropped connection with
 * the same token. `linkProblem` turns every way it can close into the one plain line the player sees.
 *
 * Nothing of the browser is touched directly: the WebSocket, `fetch`, the clock, the timers and the storage come in
 * through `LinkOptions`, defaulting to the browser's, so the tests run in Node with a fake socket and a fake clock.
 */
import type { OnlineConfig } from '../config';
import { encodeMessage, decodeServer, EVENT_LIMIT, normaliseCode, packEvents, packKarts, PROTOCOL, unpackBinary } from '../net/protocol';
import type { ClientMessage, EventRecord, KartRecord, Link, LinkStatus, RefuseReason, ServerMessage } from '../net/types';

/** The parts of a browser WebSocket the link uses. */
export interface SocketLike {
  binaryType: string;
  onopen: ((ev: Event) => unknown) | null;
  onmessage: ((ev: MessageEvent) => unknown) | null;
  onclose: ((ev: CloseEvent) => unknown) | null;
  onerror: ((ev: Event) => unknown) | null;
  send(data: string | Uint8Array<ArrayBuffer>): void;
  close(): void;
}

/** The parts of `sessionStorage` the link uses. */
export type TokenStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

/** What the link needs from the page; each defaults to the browser's own. */
export interface LinkDeps {
  WebSocket: new (url: string) => SocketLike;
  /** The game's own clock in ms (`performance.now()`): pings' `t` and every message's `receivedAt`. */
  now: () => number;
  setTimeout: (run: () => void, ms: number) => unknown;
  clearTimeout: (id: unknown) => void;
  /** Where each room's token is kept; null to keep it only while the link lasts. */
  storage: TokenStorage | null;
}

export interface LinkOptions extends Partial<LinkDeps> {
  /**
   * Whether to ping quickly (every `FAST_PING_MS`) rather than every `online.pingEvery`: the page passes
   * `() => !clock.settled`. Without it, the link pings quickly until `SETTLE_PONGS` pongs have come back.
   */
  fastPings?: () => boolean;
}

/** What `createRoom` needs; each defaults to the browser's own. */
export interface RoomDeps {
  fetch: (url: string, init: { method: string }) => Promise<{ ok: boolean; status: number; json(): Promise<unknown> }>;
  /** Minutes the player's clock is ahead of UTC when the server's daily limit comes back (00:00 UTC). */
  utcOffset: () => number;
}

/** Pings this often (ms) while the shared clock is settling. */
const FAST_PING_MS = 200;
/** Without a `fastPings` option, pings are quick until this many pongs have come back (the clock's own count). */
const SETTLE_PONGS = 5;
/** A socket not welcomed into its room this long (ms) after it was made is given up, as a drop. */
const CONNECT_WAIT_MS = 5000;
/** A ping left this long (ms) with nothing at all heard from the server means the connection is dead: a drop. */
const SILENT_MS = 5000;
/** Room messages kept while not yet welcomed, sent once in; older ones beyond this are forgotten. */
const QUEUE_MOST = 32;
/** Where a room's token is kept in `sessionStorage`. */
const TOKEN_KEY = 'seedCircuit.roomToken.';

const UNREACHABLE = "Can't reach the game server.";

/** Every way a link can close, in one plain line for the player; null for leaving, and while it is open or connecting. */
export function linkProblem(status: LinkStatus): string | null {
  if (status.state !== 'closed') return null;
  return PROBLEMS[status.why];
}

const PROBLEMS: Record<RefuseReason | 'unreachable' | 'left', string | null> = {
  full: 'That room is full: 8 players are already in it.',
  unknown: 'There is no room with that code. Check it, or the room may have closed.',
  protocol: 'Your game is out of date: reload the page.',
  origin: 'The game server only lets in the game from its own address.',
  rate: 'The room cut you off for sending too many messages. Join again.',
  size: 'The room cut you off for sending a message too big. Join again.',
  closed: 'The room has closed.',
  unreachable: UNREACHABLE,
  left: null,
};

/**
 * Cloudflare's free plan stops answering after 100,000 requests a day, until 00:00 UTC. The line the player sees then,
 * with that time on their own clock (`offset`: minutes ahead of UTC).
 */
export function busyMessage(offset: number): string {
  const minutes = (((Math.round(offset) % 1440) + 1440) % 1440);
  const hour = Math.floor(minutes / 60);
  const minute = minutes % 60;
  let when: string;
  if (minute === 0 && hour === 12) when = '12 noon';
  else if (minute === 0 && hour === 0) when = '12 midnight';
  else when = `${hour % 12 === 0 ? 12 : hour % 12}${minute === 0 ? '' : `:${String(minute).padStart(2, '0')}`} ${hour < 12 ? 'am' : 'pm'}`;
  return `The game server is busy today. Try again after ${when}.`;
}

/** The player's clock's minutes ahead of UTC at the next 00:00 UTC. */
function nextResetOffset(): number {
  const now = new Date();
  const reset = new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate() + 1));
  return -reset.getTimezoneOffset();
}

/** The server's address for `fetch`: `ws` and `wss` read as `http` and `https`, without a closing slash. */
function httpAddress(server: string): string {
  const url = new URL(server);
  if (url.protocol === 'ws:') url.protocol = 'http:';
  if (url.protocol === 'wss:') url.protocol = 'https:';
  return `${url.origin}${url.pathname.replace(/\/+$/, '')}`;
}

/** The room's WebSocket address: `http` and `https` read as `ws` and `wss`. */
function socketAddress(server: string, code: string): string {
  const http = httpAddress(server);
  return `${http.replace(/^http/, 'ws')}/rooms/${code}`;
}

/** Asks the server for a new room: its code, or the one plain line saying why not. Never throws. */
export async function createRoom(server: string, deps: Partial<RoomDeps> = {}): Promise<{ code: string } | { problem: string }> {
  const fetcher = deps.fetch ?? ((url, init) => globalThis.fetch(url, init));
  let answer: Awaited<ReturnType<RoomDeps['fetch']>>;
  try {
    answer = await fetcher(`${httpAddress(server)}/rooms`, { method: 'POST' });
  } catch {
    return { problem: UNREACHABLE };
  }
  if (answer.status === 429 || answer.status >= 500) return { problem: busyMessage((deps.utcOffset ?? nextResetOffset)()) };
  if (answer.status === 403) return { problem: PROBLEMS.origin! };
  const unreadable = { problem: `The game server gave an answer this game can't read (${answer.status}). Try reloading the page.` };
  if (!answer.ok) return unreadable;
  let body: unknown;
  try {
    body = await answer.json();
  } catch {
    return unreadable;
  }
  const typed = typeof body === 'object' && body !== null ? (body as { code?: unknown }).code : undefined;
  const code = typeof typed === 'string' ? normaliseCode(typed) : null;
  return code === null ? unreadable : { code };
}

/**
 * The game's link to room `code` on `server` (an `http`, `https`, `ws` or `wss` address). It connects at once.
 *
 * - Status: `connecting` at first and while trying again; `open` once the room has welcomed it; `closed` for good. A
 *   status handler is told the status as it stands when added, then every change.
 * - Room messages sent before the welcome are kept and sent after it, in order; karts and item events are sent only
 *   while open, a list of events too long for one message as several.
 * - Every server message reaches `onMessage` (the `welcome`, pongs and a `refused` too), with the game's own time it
 *   came; kart messages reach `onKarts` and event messages (M9) `onEvents`; anything unreadable is dropped.
 * - A drop (the socket closing, not welcomed within 5 s, or a ping unanswered for 5 s) tries again after each of
 *   `cfg.reconnect`'s waits in turn, with the same token, then closes as `unreachable`. The waits start again once a
 *   connection is welcomed. A `refused` closes for good with its reason and forgets the room's token.
 * - `close()` says `leave` if open, closes, forgets the token, and the status is `closed` `left`. A page being
 *   reloaded must not call it, or the player leaves the room instead of coming back to their slot.
 */
export function createServerLink(
  server: string,
  code: string,
  name: string,
  cfg: Pick<OnlineConfig, 'pingEvery' | 'reconnect'>,
  options: LinkOptions = {},
): Link {
  const Socket: new (url: string) => SocketLike = options.WebSocket ?? globalThis.WebSocket;
  const now = options.now ?? (() => performance.now());
  const later = options.setTimeout ?? ((run: () => void, ms: number) => globalThis.setTimeout(run, ms));
  const cancel = options.clearTimeout ?? ((id: unknown) => globalThis.clearTimeout(id as ReturnType<typeof globalThis.setTimeout>));
  const storage = options.storage !== undefined ? options.storage : browserStorage();
  const address = socketAddress(server, code);
  const key = TOKEN_KEY + code;

  const messageHandlers: ((message: ServerMessage, receivedAt: number) => void)[] = [];
  const kartHandlers: ((records: readonly KartRecord[], receivedAt: number) => void)[] = [];
  const eventHandlers: ((events: readonly EventRecord[], receivedAt: number) => void)[] = [];
  const statusHandlers: ((status: LinkStatus) => void)[] = [];

  let status: LinkStatus = { state: 'connecting' };
  let socket: SocketLike | null = null;
  let welcomed = false;
  /** Reconnect waits used since the last welcome. */
  let tries = 0;
  let pongs = 0;
  /** When the first ping since anything was last heard went out; null when nothing is waiting for an answer. */
  let unansweredSince: number | null = null;
  let queue: ClientMessage[] = [];
  let timer: unknown = null;
  let token = readToken();

  function readToken(): string | null {
    try {
      return storage?.getItem(key) ?? null;
    } catch {
      return null;
    }
  }
  function keepToken(value: string | null): void {
    token = value;
    try {
      if (value === null) storage?.removeItem(key);
      else storage?.setItem(key, value);
    } catch {
      // Storage refused (a private window, say): the token lasts as long as this link.
    }
  }

  function setStatus(next: LinkStatus): void {
    if (next.state === status.state) return;
    status = next;
    for (const handler of statusHandlers) handler(next);
  }

  function setTimer(run: () => void, ms: number): void {
    if (timer !== null) cancel(timer);
    timer = later(() => {
      timer = null;
      run();
    }, ms);
  }
  function stopTimer(): void {
    if (timer !== null) cancel(timer);
    timer = null;
  }

  function letGo(): void {
    if (socket === null) return;
    socket.onopen = socket.onmessage = socket.onclose = socket.onerror = null;
    socket.close();
    socket = null;
  }

  function sendNow(message: ClientMessage): void {
    socket?.send(encodeMessage(message));
  }

  function connect(): void {
    welcomed = false;
    unansweredSince = null;
    const s = new Socket(address);
    socket = s;
    s.binaryType = 'arraybuffer';
    s.onopen = () => sendNow(token === null ? { type: 'hello', protocol: PROTOCOL, name } : { type: 'hello', protocol: PROTOCOL, name, token });
    s.onmessage = (ev) => heard(ev.data);
    s.onclose = () => drop();
    s.onerror = () => undefined; // the close follows
    setTimer(drop, CONNECT_WAIT_MS);
  }

  /** The connection is gone without a refusal: try again after the next wait, or give up. */
  function drop(): void {
    letGo();
    welcomed = false;
    stopTimer();
    if (tries >= cfg.reconnect.length) {
      setStatus({ state: 'closed', why: 'unreachable' });
      return;
    }
    setStatus({ state: 'connecting' });
    setTimer(connect, cfg.reconnect[tries] * 1000);
    tries += 1;
  }

  function finish(why: RefuseReason | 'left'): void {
    stopTimer();
    letGo();
    welcomed = false;
    queue = [];
    keepToken(null);
    setStatus({ state: 'closed', why });
  }

  function ping(): void {
    const at = now();
    if (unansweredSince !== null && at - unansweredSince > SILENT_MS) {
      drop();
      return;
    }
    if (unansweredSince === null) unansweredSince = at;
    sendNow({ type: 'ping', t: at });
    const fast = options.fastPings ? options.fastPings() : pongs < SETTLE_PONGS;
    setTimer(ping, fast ? FAST_PING_MS : cfg.pingEvery * 1000);
  }

  function heard(data: unknown): void {
    const at = now();
    unansweredSince = null;
    if (typeof data === 'string') {
      const message = decodeServer(data);
      if (message === null) return;
      if (message.type === 'welcome') {
        welcomed = true;
        tries = 0;
        keepToken(message.token);
        setStatus({ state: 'open' });
      }
      if (message.type === 'pong') pongs += 1;
      for (const handler of messageHandlers) handler(message, at);
      if (message.type === 'refused') finish(message.why);
      else if (message.type === 'welcome' && status.state === 'open') {
        ping();
        const waiting = queue;
        queue = [];
        for (const m of waiting) sendNow(m);
      }
      return;
    }
    if (!(data instanceof ArrayBuffer) && !(data instanceof Uint8Array)) return;
    const message = unpackBinary(data);
    if (message?.kind === 'karts') for (const handler of kartHandlers) handler(message.records, at);
    else if (message?.kind === 'event') for (const handler of eventHandlers) handler(message.events, at);
  }

  connect();

  return {
    send(message) {
      if (status.state === 'closed') return;
      if (welcomed) sendNow(message);
      else queue = [...queue, message].slice(-QUEUE_MOST);
    },
    sendKarts(records) {
      // `packKarts` makes its bytes over a plain ArrayBuffer (never a shared one), as a WebSocket sends.
      if (welcomed && records.length > 0) socket?.send(packKarts(records) as Uint8Array<ArrayBuffer>);
    },
    sendEvents(events) {
      if (!welcomed) return;
      for (let k = 0; k < events.length; k += EVENT_LIMIT) socket?.send(packEvents(events.slice(k, k + EVENT_LIMIT)) as Uint8Array<ArrayBuffer>);
    },
    onMessage(handler) {
      messageHandlers.push(handler);
    },
    onKarts(handler) {
      kartHandlers.push(handler);
    },
    onEvents(handler) {
      eventHandlers.push(handler);
    },
    onStatus(handler) {
      statusHandlers.push(handler);
      handler(status);
    },
    close() {
      if (status.state === 'closed') return;
      if (welcomed) sendNow({ type: 'leave' });
      finish('left');
    },
  };
}

/** The tab's `sessionStorage`, or null where there is none (Node) or it is refused. */
function browserStorage(): TokenStorage | null {
  try {
    return typeof sessionStorage === 'undefined' ? null : sessionStorage;
  } catch {
    return null;
  }
}
