import { describe, expect, it } from 'vitest';
import { choosePage, fakeRoomAsked, gridSlot, nextCamera, onlineAddress, openingCamera, openingScreen, racingAddress, roomLink, switchAddress } from './route';

const page = (query: string) => choosePage(new URLSearchParams(query));
/** In developer mode (`dev=1`, Tane after M6.6b), where the lab and the contact sheets open. */
const dev = (query: string) => page(`${query}&dev=1`);
const BASE = 'http://127.0.0.1:5173/';

describe('choosePage: which page an address opens', () => {
  it('opens the 3D view by default, with or without a seed or 3D options', () => {
    for (const query of ['', '?seed=5', '?seed=5&cam=orbit&time=13:00', '?view=3d&seed=5', '?quality=low']) {
      expect(page(query), query).toEqual({ kind: 'world' });
    }
  });

  it('keeps ?view=3d on the 3D view even beside sheet options, as before', () => {
    expect(dev('?view=3d&sheet=20')).toEqual({ kind: 'world' });
    expect(dev('?view=3d&seeds=5,99')).toEqual({ kind: 'world' });
  });

  it('opens the lab and the contact sheets only in developer mode (dev=1): otherwise the game', () => {
    for (const query of ['?lab=1', '?lab=1&seed=5', '?seed=5&candidate=7', '?minRadius=30', '?sheet=20&from=7', '?seeds=5,99', '?lab=1&dev=0']) {
      expect(page(query), query).toEqual({ kind: 'world' });
    }
  });

  it('opens the lab with lab=1, and for options only the lab understands', () => {
    for (const query of ['?lab=1', '?lab=1&seed=5', '?seed=5&candidate=7', '?minRadius=30', '?seed=9&gapWidths=4']) {
      expect(dev(query), query).toEqual({ kind: 'lab' });
    }
  });

  it('opens a contact sheet of a run of seeds', () => {
    expect(dev('?sheet=20&from=7')).toEqual({ kind: 'sheet', seeds: Array.from({ length: 20 }, (_, i) => 7 + i), run: { from: 7, count: 20 } });
    expect(dev('?sheet=3')).toEqual({ kind: 'sheet', seeds: [1, 2, 3], run: { from: 1, count: 3 } });
    expect(dev('?sheet=3&from=-3')).toEqual({ kind: 'sheet', seeds: [1, 2, 3], run: { from: 1, count: 3 } });
    expect(dev('?sheet=3&from=0')).toEqual({ kind: 'sheet', seeds: [0, 1, 2], run: { from: 0, count: 3 } });
  });

  it('holds a run to 100 seeds', () => {
    const sheet = dev('?sheet=500');
    expect(sheet.kind).toBe('sheet');
    if (sheet.kind === 'sheet') expect(sheet.seeds).toHaveLength(100);
  });

  it('opens a contact sheet of chosen seeds, reading share codes too, before anything but view=3d', () => {
    expect(dev('?seeds=5,99,v0-31337')).toEqual({ kind: 'sheet', seeds: [5, 99, 31337], run: null });
    expect(dev('?lab=1&seeds=5')).toEqual({ kind: 'sheet', seeds: [5], run: null });
    expect(dev('?sheet=20&seeds=5')).toEqual({ kind: 'sheet', seeds: [5], run: null });
  });

  it('ignores a seed list or a sheet size that holds nothing usable', () => {
    expect(dev('?seeds=junk')).toEqual({ kind: 'world' });
    expect(dev('?sheet=0')).toEqual({ kind: 'world' });
    expect(dev('?sheet=junk&lab=1')).toEqual({ kind: 'lab' });
  });
});

describe('switchAddress: where the L key goes', () => {
  it('goes from the 3D view to the lab on the same seed, keeping the 3D options and developer mode', () => {
    const next = new URL(switchAddress(`${BASE}?seed=42&cam=orbit&time=13:00&dev=1`, 'lab'));
    expect(next.searchParams.get('lab')).toBe('1');
    expect(next.searchParams.get('dev')).toBe('1');
    expect(next.searchParams.get('seed')).toBe('42');
    expect(next.searchParams.get('cam')).toBe('orbit');
    expect(next.searchParams.get('time')).toBe('13:00');
    expect(choosePage(next.searchParams)).toEqual({ kind: 'lab' });
  });

  it('leaves view=3d behind on the way to the lab, or the lab would not open', () => {
    const next = new URL(switchAddress(`${BASE}?view=3d&seed=42&dev=1`, 'lab'));
    expect(next.searchParams.has('view')).toBe(false);
    expect(choosePage(next.searchParams)).toEqual({ kind: 'lab' });
  });

  it('goes from the lab to the 3D view on the same seed, dropping what only the lab understands', () => {
    const next = new URL(switchAddress(`${BASE}?lab=1&seed=48213&candidate=7&minRadius=30&gapWidths=4&cam=orbit&dev=1`, 'world'));
    expect([...next.searchParams.keys()].sort()).toEqual(['cam', 'dev', 'seed']);
    expect(next.searchParams.get('seed')).toBe('48213');
    expect(choosePage(next.searchParams)).toEqual({ kind: 'world' });
  });

  it('comes back to the page it started on', () => {
    const start = `${BASE}?seed=7&still=1&dev=1`;
    const there = switchAddress(start, 'lab');
    const back = new URL(switchAddress(there, 'world'));
    expect(choosePage(back.searchParams)).toEqual({ kind: 'world' });
    expect(back.searchParams.get('seed')).toBe('7');
    expect(back.searchParams.get('still')).toBe('1');
  });

  it('keeps the path, so the game still works when served from a folder', () => {
    expect(new URL(switchAddress('http://example.com/racing/?seed=3', 'lab')).pathname).toBe('/racing/');
  });
});

describe('openingCamera: which camera the 3D view opens with', () => {
  const camera = (query: string) => openingCamera(new URLSearchParams(query));

  it('flies the lap for cam=fly, and circles for cam=orbit', () => {
    expect(camera('?seed=5&cam=fly')).toBe('fly');
    expect(camera('?seed=5&cam=orbit')).toBe('orbit');
  });

  it('flies the lap when a point of the lap is asked for, whatever else', () => {
    expect(camera('?seed=5&lap=0.3')).toBe('fly');
    expect(camera('?seed=5&still=1&lap=0')).toBe('fly');
  });

  it('drives at the plain address, and for cam=chase', () => {
    expect(camera('')).toBe('chase');
    expect(camera('?seed=5&still=1')).toBe('chase');
    expect(camera('?seed=5&cam=chase')).toBe('chase');
    expect(camera('?seed=5&cam=nonsense')).toBe('chase');
  });
});

describe('openingScreen: what the 3D view opens on (M4.4)', () => {
  const screen = (query: string) => openingScreen(new URLSearchParams(query));

  it('races straight away for mode=race', () => {
    expect(screen('?seed=7&mode=race')).toBe('race');
    expect(screen('?seed=7&still=1&mode=race')).toBe('race');
  });

  it('drives freely for mode=free', () => {
    expect(screen('?seed=7&mode=free')).toBe('free');
    expect(screen('?seed=7&still=1&mode=free')).toBe('free');
  });

  it('drives freely for an address that asks for a camera or a place, so its picture is as it was', () => {
    for (const query of ['?seed=7&cam=fly', '?seed=7&cam=orbit', '?seed=7&cam=chase', '?seed=7&lap=0.3', '?seed=7&look=start', '?seed=7&at=10,20']) {
      expect(screen(query), query).toBe('free');
    }
  });

  it('opens on the title card at the plain address, or with a seed and nothing else (Tane, M4.0)', () => {
    expect(screen('')).toBe('title');
    expect(screen('?seed=7')).toBe('title');
    expect(screen('?seed=7&still=1&time=07:30')).toBe('title');
    expect(screen('?seed=7&mode=nonsense')).toBe('title');
  });

  it('races against the racers at once for mode=racers (M7.5a), while mode=race stays the time trial', () => {
    expect(screen('?seed=7&mode=racers')).toBe('racers');
    expect(screen('?seed=7&still=1&mode=racers&racers=7&skill=hard&grid=4')).toBe('racers');
    expect(screen('?seed=7&mode=race&racers=3')).toBe('race');
  });
});

describe('racingAddress: the race against the racers an address asks for (M7.5a)', () => {
  const asked = (query: string) => racingAddress(new URLSearchParams(query));

  it('reads the racers, the skill and your place on the grid', () => {
    expect(asked('?mode=racers&racers=7&skill=hard&grid=4')).toEqual({ racers: 7, skill: 'hard', grid: 4, standIn: null, items: null });
    expect(asked('?racers=1&skill=easy&grid=1')).toEqual({ racers: 1, skill: 'easy', grid: 1, standIn: null, items: null });
    expect(asked('?skill=normal')).toEqual({ racers: null, skill: 'normal', grid: null, standIn: null, items: null });
  });

  it('leaves out anything it cannot read: racers other than 1 to 7, an unknown skill, a place that is not a whole number from 1', () => {
    expect(asked('')).toEqual({ racers: null, skill: null, grid: null, standIn: null, items: null });
    for (const racers of ['0', '8', '2.5', 'many', '']) expect(asked(`?racers=${racers}`).racers, racers).toBeNull();
    for (const skill of ['expert', 'Hard', '']) expect(asked(`?skill=${skill}`).skill, skill).toBeNull();
    for (const grid of ['0', '-1', '1.5', 'front', '']) expect(asked(`?grid=${grid}`).grid, grid).toBeNull();
    // A place past the last slot is read: it is held to the last slot of the race's field (`gridSlot`).
    expect(asked('?grid=8').grid).toBe(8);
    expect(asked('?grid=20').grid).toBe(20);
  });

  it('reads standin=, a racer of that skill driving your kart (M7.6, for npm run perf), and nothing else for it', () => {
    expect(asked('?mode=racers&racers=7&skill=easy&grid=1&standin=hard')).toEqual({ racers: 7, skill: 'easy', grid: 1, standIn: 'hard', items: null });
    for (const skill of ['easy', 'normal', 'hard'] as const) expect(asked(`?standin=${skill}`).standIn, skill).toBe(skill);
    for (const text of ['1', 'true', 'Hard', 'expert', '']) expect(asked(`?standin=${text}`).standIn, text).toBeNull();
  });

  it('reads items=1 and items=0, the race with items or without (M9.7), and leaves out anything else', () => {
    expect(asked('?mode=racers&items=1').items).toBe(true);
    expect(asked('?mode=racers&items=0').items).toBe(false);
    for (const text of ['', '2', 'on', 'off', 'true', '01']) expect(asked(`?items=${text}`).items, text).toBeNull();
    expect(asked('?mode=racers').items).toBeNull();
  });
});

describe('onlineAddress: the room a link names, and the test options (M8.7a)', () => {
  const asked = (query: string) => onlineAddress(new URLSearchParams(query));

  it('reads room= as the server knows codes: in capitals, spaces dropped', () => {
    for (const query of ['?room=KWPT', '?room=kwpt', '?room=KwPt', '?room=%20kw%20pt%20', '?seed=7&room=kwpt&mode=race']) {
      expect(asked(query), query).toEqual({ room: 'KWPT', roomProblem: false, server: null, name: null });
    }
  });

  it('reads no room without room=, and says so when room= cannot be a code, for the page to tell the player', () => {
    expect(asked('')).toEqual({ room: null, roomProblem: false, server: null, name: null });
    expect(asked('?seed=7&mode=racers')).toEqual({ room: null, roomProblem: false, server: null, name: null });
    for (const code of ['', 'KWP', 'KWPTS', 'KW1T', 'KWOT', 'KWIT']) {
      expect(asked(`?room=${code}`), code).toEqual({ room: null, roomProblem: true, server: null, name: null });
    }
  });

  it('reads server= and name= in developer mode only (dev=1, for tests): the game server’s address and a name for this visit', () => {
    expect(asked('?room=KWPT&server=http://127.0.0.1:8787&name=Sam')).toEqual({ room: 'KWPT', roomProblem: false, server: null, name: null });
    expect(asked('?room=KWPT&server=http://127.0.0.1:8787&name=Sam&dev=1')).toEqual({ room: 'KWPT', roomProblem: false, server: 'http://127.0.0.1:8787', name: 'Sam' });
    for (const server of ['ws://127.0.0.1:8787', 'wss://rooms.example.workers.dev', 'https://rooms.example.workers.dev/']) {
      expect(asked(`?dev=1&server=${encodeURIComponent(server)}`).server, server).toBe(server);
    }
    for (const server of ['', 'rooms', 'ftp://127.0.0.1', 'javascript:alert(1)', '127.0.0.1:8787']) expect(asked(`?dev=1&server=${encodeURIComponent(server)}`).server, server).toBeNull();
    // The name as the room shows it; one that cleans to nothing is no name.
    expect(asked('?dev=1&name=%20%20Alexandra-Jones!').name).toBe('Alexandra-Jo');
    for (const name of ['', '%20', '!!!']) expect(asked(`?dev=1&name=${name}`).name, name).toBeNull();
  });

  it('leaves what the page opens on as it is: a room’s link opens the title until the page goes online', () => {
    for (const query of ['?room=KWPT', '?room=kwpt&seed=7', '?room=KW1T']) expect(openingScreen(new URLSearchParams(query)), query).toBe('title');
    expect(page('?room=KWPT')).toEqual({ kind: 'world' });
    expect(page('?room=KWPT&dev=1&lab=1')).toEqual({ kind: 'lab' });
  });
});

describe('fakeRoomAsked: the room played in the page, for npm run perf (M8.9)', () => {
  const asked = (query: string) => fakeRoomAsked(new URLSearchParams(query));

  it('is asked for with fakeroom=1 in developer mode only', () => {
    expect(asked('?room=PERF&fakeroom=1&dev=1')).toBe(true);
    expect(asked('?room=PERF&fakeroom=1')).toBe(false);
    for (const query of ['?dev=1', '?room=PERF&dev=1', '?fakeroom=0&dev=1', '?fakeroom=yes&dev=1']) expect(asked(query), query).toBe(false);
  });
});

describe('roomLink: the link that brings a friend into the room (M8.7a)', () => {
  it('is the game’s own address with only the room, whatever else the page was opened with', () => {
    expect(roomLink(`${BASE}?seed=42&mode=race&dev=1&room=ABCD#x`, 'KWPT')).toBe(`${BASE}?room=KWPT`);
    expect(roomLink(BASE, 'KWPT')).toBe(`${BASE}?room=KWPT`);
  });

  it('keeps the path, so it works on the hosted game served from a folder', () => {
    expect(roomLink('https://technologictec.github.io/Random-Racing/?seed=7', 'KWPT')).toBe('https://technologictec.github.io/Random-Racing/?room=KWPT');
  });

  it('is read back as the same room', () => {
    expect(onlineAddress(new URL(roomLink(`${BASE}?seed=3`, 'KWPT')).searchParams).room).toBe('KWPT');
  });
});

describe('gridSlot: your place on the grid as a slot (M7.5a)', () => {
  it('counts 1 as the front, slot 0', () => {
    expect(gridSlot(1, 8)).toBe(0);
    expect(gridSlot(4, 8)).toBe(3);
    expect(gridSlot(8, 8)).toBe(7);
  });

  it('holds a place beyond the grid to its last slot: grid=8 with 2 racers is the third slot', () => {
    expect(gridSlot(8, 3)).toBe(2);
    expect(gridSlot(20, 8)).toBe(7);
    expect(gridSlot(2, 2)).toBe(1);
  });
});

describe('nextCamera: what C changes to', () => {
  it('goes driving, flying, circling, and back to driving', () => {
    expect(nextCamera('chase')).toBe('fly');
    expect(nextCamera('fly')).toBe('orbit');
    expect(nextCamera('orbit')).toBe('chase');
  });
});
