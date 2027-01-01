import { describe, expect, it } from 'vitest';
import type { Clock, Link, LinkStatus, RaceView, RoomSettings, RoomView, ServerMessage } from '../net/types';
import {
  DEV_SERVER,
  copyLine,
  followRoom,
  hostSettings,
  islandAfter,
  islandLine,
  joiningLine,
  loadedToSend,
  phaseLine,
  roomServer,
  sameRoomSettings,
  slotCss,
  type RoomMove,
} from './lobby';
import { changeRoomSetting } from './screens';

/** A link the test drives: what the page sends is kept, and the server's messages and statuses are pushed in. */
function fakeLink() {
  const sent: unknown[] = [];
  const messages: ((m: ServerMessage, at: number) => void)[] = [];
  const statuses: ((s: LinkStatus) => void)[] = [];
  let status: LinkStatus = { state: 'connecting' };
  let closed = 0;
  const link: Link = {
    send: (m) => sent.push(m),
    sendKarts: () => undefined,
    sendEvents: () => undefined,
    onMessage: (h) => messages.push(h),
    onKarts: () => undefined,
    onEvents: () => undefined,
    onStatus: (h) => {
      statuses.push(h);
      h(status);
    },
    close: () => {
      closed++;
    },
  };
  return {
    link,
    sent,
    closed: () => closed,
    hear: (m: ServerMessage, at = 0) => messages.forEach((h) => h(m, at)),
    become: (s: LinkStatus) => {
      status = s;
      statuses.forEach((h) => h(s));
    },
  };
}

function fakeClock() {
  const pongs: number[][] = [];
  const clock: Clock = { addPong: (sent, server, received) => pongs.push([sent, server, received]), now: (t) => t, settled: false };
  return { clock, pongs };
}

const view = (over: Partial<RoomView> = {}): RoomView => ({
  code: 'KWPT',
  phase: 'lobby',
  players: [
    { slot: 1, name: 'Tane', host: true, status: 'ready' },
    { slot: 2, name: 'Sam', host: false, status: 'loading' },
  ],
  settings: { seed: 48213, version: 1, racers: 5, skill: 'normal', items: true },
  race: null,
  endsAt: null,
  ...over,
});

const race = (players: number[]): RaceView => ({ seed: 48213, version: 1, skill: 'normal', items: true, startAt: 5000, grid: [0, 1, -1, -1, -1, -1, -1, -1], players, racers: [] });

function follow() {
  const fake = fakeLink();
  const { clock, pongs } = fakeClock();
  const moves: RoomMove[] = [];
  let changes = 0;
  const welcomes: boolean[] = [];
  const room = followRoom(fake.link, clock, { changed: () => changes++, move: (m) => moves.push(m), welcomed: (first) => welcomes.push(first) });
  return { fake, room, moves, pongs, welcomes, changes: () => changes };
}

describe('the game server the page talks to', () => {
  it('is the address’s server= first (developer mode, already read by onlineAddress)', () => {
    expect(roomServer('http://127.0.0.1:9999', 'https://rooms.example', true)).toBe('http://127.0.0.1:9999');
  });
  it('then the build’s VITE_ROOM_SERVER', () => {
    expect(roomServer(null, 'https://rooms.example', false)).toBe('https://rooms.example');
    expect(roomServer(null, 'https://rooms.example', true)).toBe('https://rooms.example');
  });
  it('then the local server in development, and none in a build without one (no Multiplayer)', () => {
    expect(roomServer(null, undefined, true)).toBe(DEV_SERVER);
    expect(DEV_SERVER).toBe('http://127.0.0.1:8787');
    expect(roomServer(null, '', true)).toBe(DEV_SERVER);
    expect(roomServer(null, undefined, false)).toBeNull();
    expect(roomServer(null, '  ', false)).toBeNull();
  });
});

describe('following a room over its link', () => {
  it('knows nothing before the welcome, then the slot, the room and whether it is the host', () => {
    const { fake, room, welcomes } = follow();
    expect(room.view()).toBeNull();
    expect(room.slot()).toBeNull();
    expect(room.host()).toBe(false);
    fake.hear({ type: 'welcome', slot: 1, token: 't', room: view() });
    expect(room.slot()).toBe(1);
    expect(room.view()?.code).toBe('KWPT');
    expect(room.host()).toBe(true);
    expect(welcomes).toEqual([true]);
    fake.hear({ type: 'welcome', slot: 1, token: 't', room: view() });
    expect(welcomes).toEqual([true, false]);
  });

  it('keeps the room up to date and says so', () => {
    const { fake, room, changes } = follow();
    fake.hear({ type: 'welcome', slot: 2, token: 't', room: view() });
    const before = changes();
    fake.hear({ type: 'room', room: view({ settings: { seed: 7, version: 1, racers: 2, skill: 'hard', items: true } }) });
    expect(room.view()?.settings).toEqual({ seed: 7, version: 1, racers: 2, skill: 'hard', items: true });
    expect(changes()).toBeGreaterThan(before);
    expect(room.host()).toBe(false);
    // Made host: the room message that follows says so.
    fake.hear({ type: 'host', slot: 2 });
    fake.hear({ type: 'room', room: view({ players: [{ slot: 2, name: 'Sam', host: true, status: 'ready' }] }) });
    expect(room.host()).toBe(true);
  });

  it('feeds the pongs to the shared clock with the time each came', () => {
    const { fake, pongs } = follow();
    fake.hear({ type: 'pong', t: 100, server: 5000 }, 140);
    expect(pongs).toEqual([[100, 5000, 140]]);
  });

  it('turns the server’s race news into the screens’ moves: go or watch, the results, back to the lobby', () => {
    const { fake, moves } = follow();
    fake.hear({ type: 'welcome', slot: 2, token: 't', room: view() });
    fake.hear({ type: 'room', room: view({ phase: 'loading' }) });
    fake.hear({ type: 'go', race: race([1, 2]) });
    expect(moves).toEqual(['go']);
    fake.hear({ type: 'room', room: view({ phase: 'racing', race: race([1, 2]) }) });
    fake.hear({ type: 'results', order: [] });
    fake.hear({ type: 'room', room: view({ phase: 'results', race: race([1, 2]) }) });
    fake.hear({ type: 'room', room: view({ phase: 'lobby', race: race([1, 2]) }) });
    expect(moves).toEqual(['go', 'raceEnded', 'backToLobby']);
    // A race without you in it (you were still loading): you watch.
    fake.hear({ type: 'go', race: race([1]) });
    expect(moves.at(-1)).toBe('watch');
  });

  it('a welcome into a race under way: watch it, or go back into it with your slot (a reload)', () => {
    const late = follow();
    late.fake.hear({ type: 'welcome', slot: 3, token: 't', room: view({ phase: 'racing', race: race([1, 2]) }) });
    expect(late.moves).toEqual(['watch']);
    // Given the slot of a player who left the race (M9.19): the race has the slot, but not you.
    const instead = follow();
    const players: RoomView['players'] = [{ slot: 1, name: 'Tane', host: true, status: 'racing' }, { slot: 2, name: 'Kiri', host: false, status: 'watching' }];
    instead.fake.hear({ type: 'welcome', slot: 2, token: 't', room: view({ phase: 'racing', race: race([1, 2]), players }) });
    expect(instead.moves).toEqual(['watch']);
    const back = follow();
    back.fake.hear({ type: 'welcome', slot: 2, token: 't', room: view({ phase: 'racing', race: race([1, 2]) }) });
    expect(back.moves).toEqual(['go']);
  });

  it('a closed link is lost, with the plain line why; leaving on purpose is not', () => {
    const { fake, room, moves } = follow();
    expect(room.problem()).toBeNull();
    fake.become({ state: 'closed', why: 'full' });
    expect(moves).toEqual(['lost']);
    expect(room.problem()).toBe('That room is full: 8 players are already in it.');
    const left = follow();
    left.fake.become({ state: 'closed', why: 'left' });
    expect(left.moves).toEqual([]);
    const gone = follow();
    gone.fake.become({ state: 'closed', why: 'unreachable' });
    expect(gone.room.problem()).toBe("Can't reach the game server.");
  });

  it('the host’s settings are sent and shown at once; the server’s next room message has the last word', () => {
    const { fake, room } = follow();
    fake.hear({ type: 'welcome', slot: 1, token: 't', room: view() });
    room.setSettings({ seed: 9, version: 1, racers: 3, skill: 'easy', items: true });
    expect(fake.sent).toEqual([{ type: 'settings', settings: { seed: 9, version: 1, racers: 3, skill: 'easy', items: true } }]);
    expect(room.view()?.settings).toEqual({ seed: 9, version: 1, racers: 3, skill: 'easy', items: true });
    fake.hear({ type: 'room', room: view({ settings: { seed: 9, version: 1, racers: 2, skill: 'easy', items: true } }) });
    expect(room.view()?.settings.racers).toBe(2);
  });

  describe('the host’s settings changed again before the room has answered (M9.12)', () => {
    const first = view().settings;
    const fewer = { ...first, racers: 4 };
    const hard = { ...fewer, skill: 'hard' as const };
    /** A host who has gone down to 4 racers, then up to Hard, with neither answered yet. */
    const hurried = () => {
      const made = follow();
      made.fake.hear({ type: 'welcome', slot: 1, token: 't', room: view() });
      made.room.setSettings(fewer);
      made.room.setSettings(hard);
      return made;
    };

    it('an answer to an earlier change does not undo the later ones, so the next step builds on what is shown', () => {
      const { fake, room } = hurried();
      fake.hear({ type: 'room', room: view({ settings: fewer }) });
      expect(room.view()?.settings).toEqual(hard);
      room.setSettings(changeRoomSetting(room.view()!.settings, 'items', 1, 2));
      expect(fake.sent.at(-1)).toEqual({ type: 'settings', settings: { ...hard, items: false } });
      fake.hear({ type: 'room', room: view({ settings: hard }) });
      expect(room.view()?.settings).toEqual({ ...hard, items: false });
      // All answered: the room's word again, whatever it is.
      fake.hear({ type: 'room', room: view({ settings: { ...hard, items: false } }) });
      fake.hear({ type: 'room', room: view({ settings: fewer }) });
      expect(room.view()?.settings).toEqual(fewer);
    });

    it('there and back again: the answer to the way there does not undo the way back', () => {
      const { fake, room } = follow();
      fake.hear({ type: 'welcome', slot: 1, token: 't', room: view() });
      room.setSettings(fewer);
      room.setSettings(first);
      fake.hear({ type: 'room', room: view({ settings: fewer }) });
      expect(room.view()?.settings).toEqual(first);
      fake.hear({ type: 'room', room: view({ settings: first }) });
      expect(room.view()?.settings).toEqual(first);
    });

    it('a player joining meanwhile is shown, with the racers held to the places left', () => {
      const made = follow();
      const alone = [view().players[0]!];
      made.fake.hear({ type: 'welcome', slot: 1, token: 't', room: view({ players: alone, settings: { ...first, racers: 7 } }) });
      made.room.setSettings({ ...first, racers: 7, skill: 'hard' });
      made.fake.hear({ type: 'room', room: view({ settings: { ...first, racers: 6 } }) });
      expect(made.room.view()?.players).toHaveLength(2);
      expect(made.room.view()?.settings).toEqual({ ...first, racers: 6, skill: 'hard' });
      made.fake.hear({ type: 'room', room: view({ settings: { ...first, racers: 6, skill: 'hard' } }) });
      made.fake.hear({ type: 'room', room: view({ settings: first }) });
      expect(made.room.view()?.settings).toEqual(first);
    });

    it('the room has the last word once it leaves the lobby, once you are not its host, and when it welcomes you again', () => {
      const started = hurried();
      started.fake.hear({ type: 'room', room: view({ phase: 'loading' }) });
      expect(started.room.view()?.settings).toEqual(first);
      const passed = hurried();
      const players = view().players.map((p) => ({ ...p, host: p.slot === 2 }));
      passed.fake.hear({ type: 'room', room: view({ players }) });
      expect(passed.room.view()?.settings).toEqual(first);
      const back = hurried();
      back.fake.hear({ type: 'welcome', slot: 1, token: 't', room: view() });
      expect(back.room.view()?.settings).toEqual(first);
      back.fake.hear({ type: 'room', room: view() });
      expect(back.room.view()?.settings).toEqual(first);
    });
  });

  it('keeps the last results the server sent', () => {
    const { fake, room } = follow();
    expect(room.results()).toBeNull();
    fake.hear({ type: 'results', order: [{ slot: 1, name: 'Tane', total: 3000, left: false }] });
    expect(room.results()).toEqual([{ slot: 1, name: 'Tane', total: 3000, left: false }]);
  });

  it('never moves for anything else the server says', () => {
    const { fake, moves } = follow();
    fake.hear({ type: 'welcome', slot: 1, token: 't', room: view() });
    fake.hear({ type: 'room', room: view() });
    fake.hear({ type: 'host', slot: 1 });
    fake.hear({ type: 'pong', t: 1, server: 2 });
    expect(moves).toEqual([]);
  });
});

describe('telling the room the island is built', () => {
  const settings = { seed: 7, version: 1, racers: 3, skill: 'normal' as const, items: true };
  it('once the island built is the room’s, with its lap’s length', () => {
    expect(loadedToSend(settings, { seed: 7, version: 1, lapLength: 2610.5 }, null)).toEqual({
      message: { type: 'loaded', seed: 7, version: 1, lapLength: 2610.5 },
      key: '7:1',
    });
  });
  it('never for an older island (the host changed it while this one was built), nor before one is built', () => {
    expect(loadedToSend(settings, { seed: 8, version: 1, lapLength: 2000 }, null)).toBeNull();
    expect(loadedToSend(settings, { seed: 7, version: 0, lapLength: 2000 }, null)).toBeNull();
    expect(loadedToSend(settings, null, null)).toBeNull();
  });
  it('only once for the same island (until the page forgets it: a new welcome)', () => {
    expect(loadedToSend(settings, { seed: 7, version: 1, lapLength: 2000 }, '7:1')).toBeNull();
    expect(loadedToSend(settings, { seed: 7, version: 1, lapLength: 2000 }, '8:1')).not.toBeNull();
  });
});

describe('the host’s Island row', () => {
  const favourites = [
    { seed: 11, generator: 1 },
    { seed: 22, generator: 0 },
    { seed: 33, generator: 1 },
    { seed: 44, generator: 1 },
  ];
  it('left and right step through the favourites of this generator, round from the last to the first', () => {
    expect(islandAfter(favourites, 11, 1, 1)).toBe(33);
    expect(islandAfter(favourites, 33, 1, 1)).toBe(44);
    expect(islandAfter(favourites, 44, 1, 1)).toBe(11);
    expect(islandAfter(favourites, 11, -1, 1)).toBe(44);
  });
  it('from an island that is no favourite: right the first, left the last', () => {
    expect(islandAfter(favourites, 500, 1, 1)).toBe(11);
    expect(islandAfter(favourites, 500, -1, 1)).toBe(44);
  });
  it('none to step to: nothing', () => {
    expect(islandAfter([], 500, 1, 1)).toBeNull();
    expect(islandAfter([{ seed: 11, generator: 1 }], 11, 1, 1)).toBeNull();
    expect(islandAfter([{ seed: 22, generator: 0 }], 11, 1, 1)).toBeNull();
  });
  it('says the island by its name once known, and always its code', () => {
    expect(islandLine({ seed: 48213, version: 1 }, 'Coral Bay')).toBe('Coral Bay · v1-48213');
    expect(islandLine({ seed: 48213, version: 1 }, null)).toBe('v1-48213');
  });
});

describe('the settings a new room starts with', () => {
  it('the island shown, and the host’s own racers, skill and items, the racers held to the places left', () => {
    expect(hostSettings(42, 1, { racers: 7, skill: 'hard', items: true }, view())).toEqual({ seed: 42, version: 1, racers: 6, skill: 'hard', items: true });
    expect(hostSettings(42, 1, { racers: 3, skill: 'easy', items: false }, view())).toEqual({ seed: 42, version: 1, racers: 3, skill: 'easy', items: false });
  });
});

describe('whether the host’s settings are the room’s already (M9.7)', () => {
  const now: RoomSettings = { seed: 7, version: 1, racers: 3, skill: 'normal', items: true };
  it('the same, so nothing is sent: a step past the end, the same seed typed', () => {
    expect(sameRoomSettings(now, { ...now })).toBe(true);
  });
  it('not the same when any one of them differs, the items alone among them', () => {
    const others: Required<RoomSettings> = { seed: 8, version: 0, racers: 4, skill: 'hard', items: false };
    for (const key of Object.keys(others) as (keyof RoomSettings)[]) {
      expect(sameRoomSettings(now, { ...now, [key]: others[key] }), key).toBe(false);
      expect(sameRoomSettings({ ...now, [key]: others[key] }, now), key).toBe(false);
    }
  });
  it('so turning the items off on the lobby’s row is sent', () => {
    expect(sameRoomSettings(now, changeRoomSetting(now, 'items', 1, 2))).toBe(false);
  });
});

describe('the lobby’s lines', () => {
  it('while the link opens', () => {
    expect(joiningLine(null, { state: 'connecting' }, false)).toBe('Making a room…');
    expect(joiningLine('KWPT', { state: 'connecting' }, false)).toBe('Joining room KWPT…');
    expect(joiningLine('KWPT', { state: 'connecting' }, true)).toBe('Lost the connection: joining again…');
    expect(joiningLine('KWPT', { state: 'open' }, true)).toBe('');
  });
  it('the room link: copied or not', () => {
    expect(copyLine('copied')).toBe('Link copied ✓ · C copies it again');
    expect(copyLine(null)).toBe('C copies the link');
    expect(copyLine('failed')).toBe('Copy the link above to send it');
  });
  it('the room’s phase, when not in the lobby', () => {
    expect(phaseLine(view())).toBeNull();
    expect(phaseLine(view({ phase: 'loading' }))).toBe('Starting: loading the island…');
    expect(phaseLine(view({ phase: 'racing' }))).toBe('A race is on.');
    expect(phaseLine(view({ phase: 'results' }))).toBe('The race is over: everyone is back here soon.');
  });
  it('each slot’s colour as the page draws it: slot 1 the kart’s own, then the racers’', () => {
    expect(slotCss(1)).toBe('rgb(250, 184, 31)');
    expect(slotCss(2)).toBe('rgb(219, 36, 41)');
    expect(slotCss(8)).toBe('rgb(242, 242, 237)');
  });
});
