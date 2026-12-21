/**
 * The game server's front door (M8.3), a Cloudflare Worker: `POST /rooms` opens a room under a new code, and
 * `GET /rooms/CODE` (a WebSocket) is passed to that room's Durable Object (`RoomObject`), which runs the room.
 * `GET /` says the server is there.
 *
 * Only the game's own addresses may use it: the browser's `Origin` must be one of `ALLOWED_ORIGINS`. Making a room
 * from anywhere else is answered 403; a socket from anywhere else is told `refused { why: 'origin' }` and closed, as are
 * sockets to a code that cannot be one (`unknown`), so the game can say why in plain words.
 *
 * Rooms are placed in Oceania (the `oc` location hint, which counts only when a room is first made).
 */
import { CODE_LENGTH, ROOM_LETTERS, normaliseCode } from '../src/net/protocol';
import { refusedSocket, type RoomObject } from './roomObject';

export { RoomObject } from './roomObject';

/** Codes tried before giving up on making a room (one in use is tried again with another). */
const TRIES = 10;
/** The fastest a test room's timers may run. */
const MAX_TEST_SPEED = 1000;

export default {
  async fetch(request: Request, env: Env): Promise<Response> {
    const url = new URL(request.url);
    const origin = request.headers.get('Origin');
    const allowed = origin !== null && originsOf(env).includes(origin);

    if (url.pathname === '/') return new Response('Random Racing game server\n', { headers: { 'Content-Type': 'text/plain; charset=utf-8' } });

    if (url.pathname === '/rooms') {
      if (!allowed) return new Response('Not from the game\n', { status: 403 });
      const headers = corsHeaders(origin!);
      if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
      if (request.method !== 'POST') return new Response('Rooms are made with POST\n', { status: 405, headers });
      return makeRoom(request, env, headers);
    }

    const socket = /^\/rooms\/([^/]*)$/.exec(url.pathname);
    if (socket) {
      if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('A room is joined with a WebSocket\n', { status: 426 });
      if (!allowed) return refusedSocket('origin');
      const code = normaliseCode(safeDecode(socket[1]!));
      if (code === null) return refusedSocket('unknown');
      try {
        return await roomOf(env, code).fetch(request);
      } catch {
        return new Response('The room could not be reached\n', { status: 503 });
      }
    }

    return new Response('Not found\n', { status: 404 });
  },
} satisfies ExportedHandler<Env>;

/** A room opened under a new code: `{ code }`. A test server (`ROOM_TEST` on) lets the body ask for `{ speed }`. */
async function makeRoom(request: Request, env: Env, headers: Headers): Promise<Response> {
  const speed = env.ROOM_TEST === 'on' ? await testSpeed(request) : 1;
  try {
    for (let k = 0; k < TRIES; k++) {
      const code = newCode();
      if (await roomOf(env, code).open(code, speed)) return json({ code }, 201, headers);
    }
    return json({ error: 'busy' }, 503, headers);
  } catch {
    // Most likely the free plan's daily limit: the game says rooms cannot be made now.
    return json({ error: 'unavailable' }, 503, headers);
  }
}

function roomOf(env: Env, code: string): DurableObjectStub<RoomObject> {
  return env.ROOMS.get(env.ROOMS.idFromName(code), { locationHint: 'oc' });
}

/** A code of `CODE_LENGTH` letters from `ROOM_LETTERS`, each as likely as the others. */
function newCode(): string {
  const letters = ROOM_LETTERS.length;
  const below = Math.floor(256 / letters) * letters;
  let code = '';
  while (code.length < CODE_LENGTH) {
    for (const byte of crypto.getRandomValues(new Uint8Array(CODE_LENGTH))) {
      if (byte < below && code.length < CODE_LENGTH) code += ROOM_LETTERS[byte % letters];
    }
  }
  return code;
}

async function testSpeed(request: Request): Promise<number> {
  try {
    const body = (await request.json()) as { speed?: unknown };
    const speed = body?.speed;
    return typeof speed === 'number' && Number.isFinite(speed) ? Math.max(1, Math.min(MAX_TEST_SPEED, speed)) : 1;
  } catch {
    return 1;
  }
}

function originsOf(env: Env): string[] {
  return env.ALLOWED_ORIGINS.split(',')
    .map((o) => o.trim())
    .filter((o) => o.length > 0);
}

function corsHeaders(origin: string): Headers {
  return new Headers({
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  });
}

function json(body: unknown, status: number, headers: Headers): Response {
  const out = new Headers(headers);
  out.set('Content-Type', 'application/json');
  return new Response(JSON.stringify(body), { status, headers: out });
}

function safeDecode(text: string): string {
  try {
    return decodeURIComponent(text);
  } catch {
    return text;
  }
}
