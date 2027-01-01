/**
 * The lobby on the page (M8.7c), its parts that need no page: which game server to talk to, a room followed over its
 * link (the room as last heard, your slot, and the server's news turned into the screens' moves), when to tell the room
 * the island is built, the host's Island row, and the lobby's lines. `worldPage.ts` draws the cards from these.
 */
import { formatSeedCode } from '../core/seedCode';
import type { Clock, ClientMessage, Link, LinkStatus, RaceView, ResultLine, RoomSettings, RoomView } from '../net/types';
import { slotColour } from '../render/remoteKarts';
import { linkProblem } from './online';
import { raceMove, roomRacersMost, type Move } from './screens';
import type { Settings } from './settings';

/** The game server `npm run server` runs on the laptop: the page's default in development. */
export const DEV_SERVER = 'http://127.0.0.1:8787';

/**
 * The game server's address: the address's `server=` (developer mode only, already read by `onlineAddress`), else the
 * build's own (`VITE_ROOM_SERVER`, set for the live site and the preview), else the laptop's in development. Null for a
 * build given none: the page then has no Multiplayer.
 */
export function roomServer(fromAddress: string | null, built: unknown, development: boolean): string | null {
  if (fromAddress) return fromAddress;
  if (typeof built === 'string' && built.trim() !== '') return built.trim();
  return development ? DEV_SERVER : null;
}

/** The server's news as moves between the screens (`screens.ts`). */
export type RoomMove = Extract<Move, 'go' | 'watch' | 'raceEnded' | 'backToLobby' | 'lost'>;

/** What the page is told as the room is followed. */
export interface RoomNews {
  /** The room as shown changed: a welcome, a room message, a new host, the host's own settings. */
  changed(): void;
  /** A move for the screens, from the server's news. */
  move(m: RoomMove): void;
  /** Welcomed into the room: `first` the first time, false after the link joined again (a drop, the same slot). */
  welcomed(first: boolean): void;
}

/** A room as the page follows it over its link. */
export interface RoomFollow {
  /** The room as last heard, with the host's own settings shown at once; null until welcomed. */
  view(): RoomView | null;
  /** Your slot in the room; null until welcomed. */
  slot(): number | null;
  /** Whether you are the room's host. */
  host(): boolean;
  /** The link's status as last told. */
  status(): LinkStatus;
  /** Whether the room has welcomed the link at least once. */
  welcomed(): boolean;
  /** The race the server last set going, or null. */
  race(): RaceView | null;
  /** The last results the server sent, or null. */
  results(): ResultLine[] | null;
  /** Why the link closed, in one plain line; null while it is open or connecting, and after leaving on purpose. */
  problem(): string | null;
  /**
   * The host's settings: sent, and shown at once. The room has the last word, but not with an answer to an earlier change
   * while a later one is on its way (M9.12): the next step would be made from what that answer shows, and undo the later.
   */
  setSettings(settings: RoomSettings): void;
}

/**
 * Follows a room over its link: the welcome (your slot), the room messages, the pongs (fed to the shared clock), and
 * the race's news as moves: `go` or `watch` (`raceMove`), `raceEnded` on the results, `backToLobby` when the room is back
 * in its lobby, and `lost` when the link closes for any reason but leaving. A welcome into a race under way is a `go`
 * when you race in it (a reload), a `watch` otherwise, even in the slot of a player who left it (M9.19).
 */
export function followRoom(link: Link, clock: Clock, news: RoomNews): RoomFollow {
  let view: RoomView | null = null;
  let slot: number | null = null;
  let status: LinkStatus = { state: 'connecting' };
  let welcomes = 0;
  let race: RaceView | null = null;
  let results: ResultLine[] | null = null;

  /** The host's own settings sent and not yet answered by the room, the oldest first, and the room's from before them. */
  let asked: RoomSettings[] = [];
  let before: RoomSettings | null = null;

  const hosts = (room: RoomView): boolean => room.players.some((p) => p.slot === slot && p.host);
  const isHost = (): boolean => view !== null && hosts(view);
  /** The room as heard, with the host's own newest settings while it has answered only older ones. */
  const withAsked = (room: RoomView): RoomView => {
    if (room.phase !== 'lobby' || !hosts(room)) asked = [];
    // The room holds the racers to the places left, which a player joining meanwhile changes.
    const held = (s: RoomSettings): RoomSettings => ({ ...s, racers: Math.min(s.racers, roomRacersMost(room)) });
    if (asked.length > 0 && before && !sameRoomSettings(room.settings, held(before))) {
      const answered = asked.findIndex((s) => sameRoomSettings(room.settings, held(s)));
      asked = answered < 0 ? [] : asked.slice(answered + 1);
      before = room.settings;
    }
    const newest = asked.at(-1);
    return newest ? { ...room, settings: held(newest) } : room;
  };

  link.onMessage((message, receivedAt) => {
    switch (message.type) {
      case 'welcome': {
        const phase = view?.phase ?? null;
        slot = message.slot;
        asked = [];
        view = message.room;
        welcomes += 1;
        news.changed();
        news.welcomed(welcomes === 1);
        if (message.room.phase === 'racing' && message.room.race) {
          race = message.room.race;
          news.move(raceMove(message.room.race, message.slot, message.room.players));
        } else if (message.room.phase === 'lobby' && phase !== null && phase !== 'lobby') {
          news.move('backToLobby');
        }
        return;
      }
      case 'room': {
        const phase = view?.phase ?? null;
        view = withAsked(message.room);
        news.changed();
        if (message.room.phase === 'lobby' && phase !== null && phase !== 'lobby') news.move('backToLobby');
        return;
      }
      case 'host':
        news.changed();
        return;
      case 'go':
        race = message.race;
        if (slot !== null) news.move(raceMove(message.race, slot, view?.players ?? []));
        return;
      case 'results':
        results = message.order;
        news.move('raceEnded');
        return;
      case 'pong':
        clock.addPong(message.t, message.server, receivedAt);
        return;
      case 'refused':
        // The status that follows says it (`problem`).
        return;
    }
  });
  link.onStatus((next) => {
    status = next;
    news.changed();
    if (next.state === 'closed' && next.why !== 'left') news.move('lost');
  });

  return {
    view: () => view,
    slot: () => slot,
    host: isHost,
    status: () => status,
    welcomed: () => welcomes > 0,
    race: () => race,
    results: () => results,
    problem: () => linkProblem(status),
    setSettings(settings) {
      link.send({ type: 'settings', settings });
      if (view) {
        if (asked.length === 0) before = view.settings;
        asked.push({ ...settings });
        view = { ...view, settings: { ...settings } };
      }
      news.changed();
    },
  };
}

/** An island built on this computer: its seed, generator version and lap length (metres). */
export interface BuiltIsland {
  seed: number;
  version: number;
  lapLength: number;
}

/**
 * The `loaded` message to send now, with the key that says it was sent, or null: only for the island the room has now
 * (an older one, built while the host changed it, never counts), and only once for it (`sent`, the last key sent since
 * the link was last welcomed: the server forgets on every new connection).
 */
export function loadedToSend(settings: Pick<RoomSettings, 'seed' | 'version'>, built: BuiltIsland | null, sent: string | null): { message: ClientMessage; key: string } | null {
  if (!built || built.seed !== settings.seed || built.version !== settings.version) return null;
  const key = `${built.seed}:${built.version}`;
  if (key === sent) return null;
  return { message: { type: 'loaded', seed: built.seed, version: built.version, lapLength: built.lapLength }, key };
}

/**
 * The host's Island row, left (-1) and right (1): the favourite after (or before) the island set, round from the last to
 * the first, among the favourites of this generator only (the others build another island today). From an island that is
 * no favourite, right gives the first and left the last. Null when there is none to step to.
 */
export function islandAfter(favourites: readonly { seed: number; generator: number }[], seed: number, step: 1 | -1, generator: number): number | null {
  const seeds = favourites.filter((f) => f.generator === generator).map((f) => f.seed);
  if (seeds.length === 0) return null;
  const at = seeds.indexOf(seed);
  const next = at < 0 ? (step > 0 ? seeds[0]! : seeds[seeds.length - 1]!) : seeds[(((at + step) % seeds.length) + seeds.length) % seeds.length]!;
  return next === seed ? null : next;
}

/** The island as the lobby says it: "Coral Bay · v1-48213" once its name is known, its code alone until then. */
export function islandLine(island: Pick<RoomSettings, 'seed' | 'version'>, name: string | null): string {
  const code = formatSeedCode(island.seed, island.version);
  return name ? `${name} · ${code}` : code;
}

/** A new room's settings, sent by its host: the island shown, and the host's own racers, skill and items, the racers held to the places left. */
export function hostSettings(seed: number, version: number, mine: Pick<Settings, 'racers' | 'skill' | 'items'>, view: RoomView): RoomSettings {
  return { seed, version, racers: Math.min(mine.racers, roomRacersMost(view)), skill: mine.skill, items: mine.items };
}

/** Whether two rooms' settings are the same in every field (M9.7): the host's are sent only when they are not. */
export function sameRoomSettings(a: RoomSettings, b: RoomSettings): boolean {
  return (Object.keys(a) as (keyof RoomSettings)[]).every((key) => a[key] === b[key]);
}

/** The lobby's line while its link opens: making the room, joining it, or joining again after a drop; '' once in. */
export function joiningLine(code: string | null, status: LinkStatus, welcomedBefore: boolean): string {
  if (status.state === 'open') return '';
  if (code === null) return 'Making a room…';
  return welcomedBefore ? 'Lost the connection: joining again…' : `Joining room ${code}…`;
}

/** Under the room's link: whether it was copied. */
export function copyLine(copied: 'copied' | 'failed' | null): string {
  if (copied === 'copied') return 'Link copied ✓ · C copies it again';
  if (copied === 'failed') return 'Copy the link above to send it';
  return 'C copies the link';
}

/** What the room is doing when it is not in its lobby, in one line; null in the lobby. */
export function phaseLine(view: Pick<RoomView, 'phase'>): string | null {
  switch (view.phase) {
    case 'loading':
      return 'Starting: loading the island…';
    case 'racing':
      return 'A race is on.';
    case 'results':
      return 'The race is over: everyone is back here soon.';
    default:
      return null;
  }
}

/** A slot's colour as the page draws it (`slotColour`: slot 1 the kart's own, then the racers'), for CSS. */
export function slotCss(slot: number): string {
  return `rgb(${slotColour(slot)
    .map((c) => Math.round(c * 255))
    .join(', ')})`;
}
