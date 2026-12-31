import { describe, expect, it } from 'vitest';
import { normaliseCode } from '../net/protocol';
import type { PlayerView, RaceView, RoomSettings, RoomView } from '../net/types';
import { DEFAULT_SETTINGS, type Settings } from './settings';
import {
  againstRacers,
  backMove,
  cameraFree,
  cardRows,
  changeRoomSetting,
  choiceAfter,
  codeProblem,
  firstChoice,
  inRoom,
  linkScreen,
  lobbyCard,
  lobbyPlayers,
  menuFor,
  MOVES,
  move,
  multiplayerCard,
  nameCard,
  playersLine,
  raceGoesOn,
  raceMove,
  raceSetupCard,
  roomRacersMost,
  roomSettingLines,
  setupAfter,
  singleCard,
  steps,
  waitingFor,
  type Move,
  type RaceSetup,
  type Screen,
} from './screens';

const TITLE: Screen = { name: 'title' };
const RACE: Screen = { name: 'race' };
const FREE: Screen = { name: 'free' };
const RESULTS: Screen = { name: 'results' };
const pausedFrom = (from: 'race' | 'free'): Screen => ({ name: 'paused', from });
const LOADING: Screen = { name: 'loading' };
/** A favourite's island being built, to race once it is in (M5.5). */
const LOADING_TO_RACE: Screen = { name: 'loading', then: 'race' };
const FAVOURITES: Screen = { name: 'favourites' };
/** The settings card and the controls card (M6.6b), opened from the title or the pause. */
const settingsFrom = (from: 'title' | 'race' | 'free'): Screen => ({ name: 'settings', from: from === 'title' ? TITLE : { name: 'paused', from } });
const controlsFrom = (from: 'title' | 'race' | 'free'): Screen => ({ name: 'controls', from: from === 'title' ? TITLE : { name: 'paused', from } });
/** The Single player card (M7.5a), and a race against the racers: its pause, the settings opened from that, its results. */
const SINGLE: Screen = { name: 'single' };
/** The Race card (M7.7a): the racers and skill, and Start. */
const RACE_SETUP: Screen = { name: 'raceSetup' };
const RACERS: Screen = { name: 'race', racers: true };
const PAUSED_RACERS: Screen = { name: 'paused', from: 'race', racers: true };
const SETTINGS_RACERS: Screen = { name: 'settings', from: { name: 'paused', from: 'race', racers: true } };
const CONTROLS_RACERS: Screen = { name: 'controls', from: { name: 'paused', from: 'race', racers: true } };
const RESULTS_RACERS: Screen = { name: 'results', racers: true };
/** Online with friends (M8.7a): the Multiplayer card, the name card a room's link opens, and the room's screens. */
const MULTIPLAYER: Screen = { name: 'multiplayer' };
const YOUR_NAME: Screen = { name: 'yourName', code: 'KWPT' };
const LOBBY: Screen = { name: 'lobby' };
const ONLINE: Screen = { name: 'online' };
const WATCHING: Screen = { name: 'watching' };
const ONLINE_MENU: Screen = { name: 'onlineMenu' };
const WATCHING_MENU: Screen = { name: 'onlineMenu', watching: true };
const ONLINE_RESULTS: Screen = { name: 'onlineResults' };
/** Esc in the lobby asks first (M8.7a): Stay, or Leave room. */
const LEAVE_ROOM: Screen = { name: 'leaveRoom' };
const SETTINGS_ONLINE: Screen = { name: 'settings', from: { name: 'onlineMenu' } };
const CONTROLS_ONLINE: Screen = { name: 'controls', from: { name: 'onlineMenu' } };
const SETTINGS_WATCHING: Screen = { name: 'settings', from: { name: 'onlineMenu', watching: true } };
const CONTROLS_WATCHING: Screen = { name: 'controls', from: { name: 'onlineMenu', watching: true } };
/** Every screen of a room: the server's moves (the race's end, back to the lobby) and a lost room reach each. */
const ROOM_RACE_END = { raceEnded: ONLINE_RESULTS, backToLobby: LOBBY, lost: MULTIPLAYER } as const;

/**
 * Every move from every screen (M4.4): what it leads to, null where it is not allowed. A move left out of a screen's
 * row is not allowed there.
 */
const TABLE: Array<[string, Screen, Partial<Record<Move, Screen>>]> = [
  // M7.5a: the title offers Single player; the time trial and free driving are on its card. M8.7a: and Multiplayer.
  ['the title', TITLE, { single: SINGLE, multiplayer: MULTIPLAYER, favourites: FAVOURITES, settings: settingsFrom('title'), newTrack: LOADING, enterSeed: LOADING }],
  // M7.7a (Tane, at the check-in: the three ways to drive read as modes): Race opens its own card, which starts the race.
  ['the Single player card', SINGLE, { raceSetup: RACE_SETUP, start: RACE, freeDrive: FREE, back: TITLE }],
  ['the Race card', RACE_SETUP, { racers: RACERS, back: SINGLE }],
  // Tane, M4.0: the plain address and N open the title card, so a new island always comes in on it.
  ['loading', LOADING, { loaded: TITLE, newTrack: LOADING, enterSeed: LOADING }],
  // A favourite of another island (M5.5): built, then raced at once. Esc while it builds lands on the title instead,
  // and another island asked for is shown on the title as usual.
  ['loading to race', LOADING_TO_RACE, { loaded: RACE, quit: LOADING, newTrack: LOADING, enterSeed: LOADING }],
  // Tane, M5.0: Favourites is its own card. Racing the island shown starts at once; another island is built first.
  ['the favourites', FAVOURITES, { start: RACE, raceSeed: LOADING_TO_RACE, quit: TITLE }],
  ['the race', RACE, { pause: pausedFrom('race'), restart: RACE, finished: RESULTS }],
  ['free driving', FREE, { pause: pausedFrom('free'), restart: FREE, newTrack: LOADING }],
  // The star stays on the card it was pressed on.
  ['paused in a race', pausedFrom('race'), { resume: RACE, restart: RACE, star: pausedFrom('race'), settings: settingsFrom('race'), quit: TITLE }],
  ['paused in free driving', pausedFrom('free'), { resume: FREE, restart: FREE, star: pausedFrom('free'), settings: settingsFrom('free'), quit: TITLE }],
  // M6.6b: the settings card goes back where it came from; the controls card back to the settings.
  ['the settings from the title', settingsFrom('title'), { controls: controlsFrom('title'), back: TITLE }],
  ['the settings from a race’s pause', settingsFrom('race'), { controls: controlsFrom('race'), back: pausedFrom('race') }],
  ['the settings from free driving’s pause', settingsFrom('free'), { controls: controlsFrom('free'), back: pausedFrom('free') }],
  ['the controls from the title', controlsFrom('title'), { back: settingsFrom('title') }],
  ['the controls from a pause', controlsFrom('race'), { back: settingsFrom('race') }],
  ['the results', RESULTS, { restart: RACE, star: RESULTS, newTrack: LOADING, quit: TITLE }],
  // A race against the racers (M7.5a) keeps being one through its pause, the settings, a restart and its results.
  ['a race against the racers', RACERS, { pause: PAUSED_RACERS, restart: RACERS, finished: RESULTS_RACERS }],
  ['paused in a race against the racers', PAUSED_RACERS, { resume: RACERS, restart: RACERS, star: PAUSED_RACERS, settings: SETTINGS_RACERS, quit: TITLE }],
  ['the settings from a race against the racers', SETTINGS_RACERS, { controls: CONTROLS_RACERS, back: PAUSED_RACERS }],
  ['the controls from a race against the racers', CONTROLS_RACERS, { back: SETTINGS_RACERS }],
  ['the results of a race against the racers', RESULTS_RACERS, { restart: RACERS, star: RESULTS_RACERS, newTrack: LOADING, quit: TITLE }],
  // M8.7a: online with friends. The Multiplayer card hosts or joins a room; a room's link with no name kept asks for one.
  ['the Multiplayer card', MULTIPLAYER, { host: LOBBY, join: LOBBY, back: TITLE }],
  ['the name card of a room’s link', YOUR_NAME, { join: LOBBY, back: TITLE }],
  // The host's Start asks the server; the server, not the player, moves the lobby on: into the race, or watching it.
  // Its Leave room row leaves at once (chosen on purpose); Esc asks first.
  ['the lobby', LOBBY, { startOnline: LOBBY, go: ONLINE, watch: WATCHING, leave: MULTIPLAYER, askLeave: LEAVE_ROOM, lost: MULTIPLAYER }],
  // Stay goes back to the lobby; the race starting while it is open takes the player in as from the lobby.
  ['the Leave room? card', LEAVE_ROOM, { back: LOBBY, leave: MULTIPLAYER, go: ONLINE, watch: WATCHING, lost: MULTIPLAYER }],
  // Esc opens the online card over the race, which goes on; finishing, or the server's end, brings the results.
  ['an online race', ONLINE, { pause: ONLINE_MENU, finished: ONLINE_RESULTS, ...ROOM_RACE_END }],
  ['watching a race', WATCHING, { pause: WATCHING_MENU, ...ROOM_RACE_END }],
  ['the online card in a race', ONLINE_MENU, { resume: ONLINE, settings: SETTINGS_ONLINE, leave: MULTIPLAYER, finished: ONLINE_RESULTS, ...ROOM_RACE_END }],
  ['the online card while watching', WATCHING_MENU, { resume: WATCHING, settings: SETTINGS_WATCHING, leave: MULTIPLAYER, ...ROOM_RACE_END }],
  ['the settings from the online card', SETTINGS_ONLINE, { controls: CONTROLS_ONLINE, back: ONLINE_MENU, finished: ONLINE_RESULTS, ...ROOM_RACE_END }],
  ['the controls from the online card', CONTROLS_ONLINE, { back: SETTINGS_ONLINE, finished: ONLINE_RESULTS, ...ROOM_RACE_END }],
  ['the settings from the online card while watching', SETTINGS_WATCHING, { controls: CONTROLS_WATCHING, back: WATCHING_MENU, ...ROOM_RACE_END }],
  ['the controls from the online card while watching', CONTROLS_WATCHING, { back: SETTINGS_WATCHING, ...ROOM_RACE_END }],
  // The results fill in as people finish; the server's end keeps them, and then everyone is back in the lobby.
  ['the online results', ONLINE_RESULTS, { star: ONLINE_RESULTS, leave: MULTIPLAYER, ...ROOM_RACE_END }],
];

describe('move: the screens and the moves between them', () => {
  for (const [name, screen, allowed] of TABLE) {
    for (const m of MOVES) {
      const expected = allowed[m] ?? null;
      it(`${name}: ${m} ${expected ? `leads to ${expected.name}` : 'is not allowed'}`, () => {
        expect(move(screen, m)).toEqual(expected);
      });
    }
  }

  it('names every move', () => {
    expect([...MOVES].sort()).toEqual(
      [
        'back', 'controls', 'enterSeed', 'favourites', 'finished', 'freeDrive', 'loaded', 'newTrack', 'pause', 'quit', 'raceSeed', 'raceSetup', 'racers', 'restart', 'resume', 'settings', 'single', 'star', 'start',
        // M8.7a: online. The host's Start is `startOnline`, since `start` is the time trial's.
        'multiplayer', 'host', 'join', 'startOnline', 'leave', 'askLeave', 'go', 'watch', 'raceEnded', 'backToLobby', 'lost',
      ].sort(),
    );
  });

  it('leaves every single player screen’s moves as they were: no online move from any of them but the title’s Multiplayer (M8.7a)', () => {
    const online: Move[] = ['multiplayer', 'host', 'join', 'startOnline', 'leave', 'askLeave', 'go', 'watch', 'raceEnded', 'backToLobby', 'lost'];
    const single = [SINGLE, RACE_SETUP, LOADING, LOADING_TO_RACE, FAVOURITES, RACE, FREE, pausedFrom('race'), pausedFrom('free'), RESULTS, RACERS, PAUSED_RACERS, RESULTS_RACERS];
    for (const screen of [...single, settingsFrom('title'), settingsFrom('race'), controlsFrom('free'), SETTINGS_RACERS, CONTROLS_RACERS]) {
      for (const m of online) expect(move(screen, m), `${screen.name} ${m}`).toBeNull();
    }
    for (const m of online) expect(move(TITLE, m)).toEqual(m === 'multiplayer' ? MULTIPLAYER : null);
  });

  it('never pauses the results, nor finishes anything but a race', () => {
    expect(move(RESULTS, 'pause')).toBeNull();
    for (const screen of [TITLE, FREE, pausedFrom('race'), RESULTS]) expect(move(screen, 'finished')).toBeNull();
  });
});

describe('what each screen does', () => {
  it('takes steps only while racing or driving freely', () => {
    expect(steps(RACE)).toBe(true);
    expect(steps(FREE)).toBe(true);
    expect(steps(RACERS)).toBe(true);
    for (const screen of [TITLE, SINGLE, RACE_SETUP, LOADING, LOADING_TO_RACE, FAVOURITES, pausedFrom('race'), pausedFrom('free'), RESULTS, settingsFrom('race'), controlsFrom('free'), PAUSED_RACERS, RESULTS_RACERS]) {
      expect(steps(screen)).toBe(false);
    }
  });

  it('lets C change the camera only while driving freely: in a race it does nothing', () => {
    expect(cameraFree(FREE)).toBe(true);
    for (const screen of [TITLE, SINGLE, RACE_SETUP, RACE, RACERS, FAVOURITES, pausedFrom('race'), RESULTS, settingsFrom('free'), controlsFrom('free')]) expect(cameraFree(screen)).toBe(false);
  });

  it('gives Esc (and the controller’s B) a move on each screen', () => {
    expect(backMove(RACE)).toBe('pause');
    expect(backMove(FREE)).toBe('pause');
    expect(backMove(pausedFrom('race'))).toBe('resume');
    expect(backMove(RESULTS)).toBe('quit');
    expect(backMove(TITLE)).toBeNull();
    expect(backMove(LOADING)).toBeNull();
  });

  it('takes Esc back to the title from the favourites, and from a favourite being built to race', () => {
    expect(backMove(FAVOURITES)).toBe('quit');
    expect(backMove(LOADING_TO_RACE)).toBe('quit');
  });

  it('takes Esc back from the Single player card to the title, and pauses and resumes a race against the racers (M7.5a)', () => {
    expect(backMove(SINGLE)).toBe('back');
    expect(backMove(RACE_SETUP)).toBe('back');
    expect(backMove(RACERS)).toBe('pause');
    expect(backMove(PAUSED_RACERS)).toBe('resume');
    expect(backMove(RESULTS_RACERS)).toBe('quit');
    expect(backMove(SETTINGS_RACERS)).toBe('back');
  });

  it('knows a race against the racers on every screen of it, and nothing else as one (M7.5a)', () => {
    for (const screen of [RACERS, PAUSED_RACERS, SETTINGS_RACERS, CONTROLS_RACERS, RESULTS_RACERS]) expect(againstRacers(screen)).toBe(true);
    for (const screen of [TITLE, SINGLE, RACE_SETUP, RACE, FREE, pausedFrom('race'), pausedFrom('free'), RESULTS, FAVOURITES, LOADING_TO_RACE, settingsFrom('race'), settingsFrom('title')]) {
      expect(againstRacers(screen)).toBe(false);
    }
  });

  it('online (M8.7a): drives only in the race, with the race going on under every card of it and while watching', () => {
    expect(steps(ONLINE)).toBe(true);
    // Esc does not pause an online race: the kart coasts with nothing pressed, so nothing is read from the keys.
    for (const screen of [MULTIPLAYER, YOUR_NAME, LOBBY, LEAVE_ROOM, WATCHING, ONLINE_MENU, WATCHING_MENU, SETTINGS_ONLINE, CONTROLS_ONLINE, ONLINE_RESULTS]) expect(steps(screen), screen.name).toBe(false);
    expect(raceGoesOn(LEAVE_ROOM)).toBe(false);
    for (const screen of [ONLINE, WATCHING, ONLINE_MENU, WATCHING_MENU, SETTINGS_ONLINE, CONTROLS_ONLINE, SETTINGS_WATCHING, CONTROLS_WATCHING, ONLINE_RESULTS]) {
      expect(raceGoesOn(screen), screen.name).toBe(true);
    }
    for (const screen of [TITLE, MULTIPLAYER, YOUR_NAME, LOBBY, RACE, RACERS, FREE, pausedFrom('race'), PAUSED_RACERS, RESULTS, RESULTS_RACERS, settingsFrom('race'), SETTINGS_RACERS]) {
      expect(raceGoesOn(screen), screen.name).toBe(false);
    }
  });

  it('knows the screens of a room, where no ghost, best or tuning panel belongs (M8.7a)', () => {
    for (const screen of [LOBBY, LEAVE_ROOM, ONLINE, WATCHING, ONLINE_MENU, WATCHING_MENU, SETTINGS_ONLINE, CONTROLS_ONLINE, SETTINGS_WATCHING, CONTROLS_WATCHING, ONLINE_RESULTS]) {
      expect(inRoom(screen), screen.name).toBe(true);
      expect(againstRacers(screen), screen.name).toBe(false);
      expect(cameraFree(screen), screen.name).toBe(false);
    }
    for (const screen of [TITLE, MULTIPLAYER, YOUR_NAME, SINGLE, RACE, RACERS, FREE, pausedFrom('race'), RESULTS, settingsFrom('title'), settingsFrom('race'), SETTINGS_RACERS, FAVOURITES]) {
      expect(inRoom(screen), screen.name).toBe(false);
    }
  });

  it('gives Esc a move on the online screens (M8.7a): back from the cards, the online card over a race, and never out of the room at once', () => {
    expect(backMove(MULTIPLAYER)).toBe('back');
    expect(backMove(YOUR_NAME)).toBe('back');
    // The lobby asks first, and Esc again on that card stays.
    expect(backMove(LOBBY)).toBe('askLeave');
    expect(move(LOBBY, 'askLeave')).toEqual(LEAVE_ROOM);
    expect(backMove(LEAVE_ROOM)).toBe('back');
    expect(move(LEAVE_ROOM, 'back')).toEqual(LOBBY);
    expect(backMove(ONLINE)).toBe('pause');
    expect(backMove(WATCHING)).toBe('pause');
    expect(backMove(ONLINE_MENU)).toBe('resume');
    expect(backMove(WATCHING_MENU)).toBe('resume');
    expect(backMove(SETTINGS_ONLINE)).toBe('back');
    expect(backMove(CONTROLS_WATCHING)).toBe('back');
    // The results go back to the lobby by themselves (`online.resultsFor`): Esc does nothing there.
    expect(backMove(ONLINE_RESULTS)).toBeNull();
    for (const [, screen] of TABLE) {
      const m = backMove(screen);
      if (m) expect(move(screen, m), `${screen.name} ${m}`).not.toBeNull();
      // No screen of a room is left by Esc.
      if (inRoom(screen)) expect(m, screen.name).not.toBe('leave');
    }
  });

  it('takes Esc back from the controls to the settings, and from the settings where they were opened (M6.6b)', () => {
    for (const from of ['title', 'race', 'free'] as const) {
      expect(backMove(settingsFrom(from))).toBe('back');
      expect(backMove(controlsFrom(from))).toBe('back');
    }
  });
});

describe('the menus', () => {
  it('offers Single player, Favourites, Settings and a new island on the title (M7.5a; Multiplayer hidden until M8)', () => {
    expect(menuFor(TITLE)).toEqual([
      { label: 'Single player', move: 'single' },
      { label: 'Favourites', move: 'favourites' },
      { label: 'Settings', move: 'settings' },
      { label: 'New island', move: 'newTrack' },
    ]);
  });

  it('keeps Multiplayer off the title until the page can go online, and puts it after Single player once it can (M8.7a)', () => {
    expect(menuFor(TITLE, false, { online: false })).toEqual(menuFor(TITLE));
    expect(menuFor(TITLE, true, { online: false })).toEqual(menuFor(TITLE));
    expect(menuFor(TITLE, false, { online: true })).toEqual([
      { label: 'Single player', move: 'single' },
      { label: 'Multiplayer', move: 'multiplayer' },
      { label: 'Favourites', move: 'favourites' },
      { label: 'Settings', move: 'settings' },
      { label: 'New island', move: 'newTrack' },
    ]);
    // Going online changes no other card.
    for (const screen of [pausedFrom('race'), RESULTS, PAUSED_RACERS, RESULTS_RACERS]) expect(menuFor(screen, true, { online: true })).toEqual(menuFor(screen, true));
  });

  it('offers Resume, Settings and Leave room on the online card, over a race or while watching (M8.7a)', () => {
    for (const screen of [ONLINE_MENU, WATCHING_MENU]) {
      expect(menuFor(screen)).toEqual([
        { label: 'Resume', move: 'resume' },
        { label: 'Settings', move: 'settings' },
        { label: 'Leave room', move: 'leave' },
      ]);
    }
  });

  it('asks before Esc leaves the lobby: Stay, chosen, then Leave room (M8.7a)', () => {
    expect(menuFor(LEAVE_ROOM)).toEqual([
      { label: 'Stay', move: 'back' },
      { label: 'Leave room', move: 'leave' },
    ]);
    expect(menuFor(LEAVE_ROOM)[firstChoice(LEAVE_ROOM)]!.label).toBe('Stay');
    expect(cardRows(LEAVE_ROOM, DEFAULT_SETTINGS)).toBeNull();
  });

  it('offers to star the island or leave the room on the online results; the server takes everyone back to the lobby (M8.7a)', () => {
    expect(menuFor(ONLINE_RESULTS)).toEqual([
      { label: '☆ Favourite', move: 'star' },
      { label: 'Leave room', move: 'leave' },
    ]);
    expect(menuFor(ONLINE_RESULTS, true)[0]).toEqual({ label: '★ Favourite', move: 'star' });
  });

  it('offers to resume, restart, star the island, the settings or go back to the title when paused', () => {
    for (const from of ['race', 'free'] as const) {
      expect(menuFor(pausedFrom(from))).toEqual([
        { label: 'Resume', move: 'resume' },
        { label: 'Restart', move: 'restart' },
        { label: '☆ Favourite', move: 'star' },
        { label: 'Settings', move: 'settings' },
        { label: 'Quit to title', move: 'quit' },
      ]);
    }
  });

  it('offers to race again, star the island, a new island or the title on the results', () => {
    expect(menuFor(RESULTS_RACERS)).toEqual(menuFor(RESULTS));
    expect(menuFor(PAUSED_RACERS)).toEqual(menuFor(pausedFrom('race')));
    expect(menuFor(RESULTS)).toEqual([
      { label: 'Race again', move: 'restart' },
      { label: '☆ Favourite', move: 'star' },
      { label: 'New island', move: 'newTrack' },
      { label: 'Title', move: 'quit' },
    ]);
  });

  it('fills the star once the island is a favourite', () => {
    expect(menuFor(RESULTS, true)[1]).toEqual({ label: '★ Favourite', move: 'star' });
    expect(menuFor(pausedFrom('race'), true)[2]).toEqual({ label: '★ Favourite', move: 'star' });
    expect(menuFor(TITLE, true)).toEqual(menuFor(TITLE));
  });

  it('has no menu of choices while driving or loading, nor on the favourites, the settings or the controls (those cards list their own rows)', () => {
    for (const screen of [RACE, RACERS, FREE, LOADING, LOADING_TO_RACE, FAVOURITES, SINGLE, RACE_SETUP, settingsFrom('title'), controlsFrom('race')]) expect(menuFor(screen)).toEqual([]);
    // M8.7a: the Multiplayer card, the name card and the lobby list their own rows; the race and watching have no card.
    for (const screen of [MULTIPLAYER, YOUR_NAME, LOBBY, ONLINE, WATCHING, SETTINGS_ONLINE, CONTROLS_WATCHING]) expect(menuFor(screen, false, { online: true })).toEqual([]);
  });

  it('offers only moves the screen allows', () => {
    for (const [, screen] of TABLE) {
      for (const online of [false, true]) for (const choice of menuFor(screen, false, { online })) expect(move(screen, choice.move), choice.label).not.toBeNull();
    }
  });

  it('moves the choice up and down, round from the last to the first', () => {
    expect(choiceAfter(0, 3, 1)).toBe(1);
    expect(choiceAfter(2, 3, 1)).toBe(0);
    expect(choiceAfter(0, 3, -1)).toBe(2);
    expect(choiceAfter(1, 3, -1)).toBe(0);
    expect(choiceAfter(0, 0, 1)).toBe(0);
  });
});

describe('the Single player card (M7.5a; its three modes alone since M7.7a)', () => {
  it('offers the three modes, Race, Time trial and Free drive, each saying what it is, then Back', () => {
    const card = singleCard(DEFAULT_SETTINGS);
    expect(card.map((row) => row.label)).toEqual(['Race', 'Time trial', 'Free drive', 'Back']);
    expect(card.map((row) => row.move)).toEqual(['raceSetup', 'start', 'freeDrive', 'back']);
    expect(card.map((row) => row.setting)).toEqual([null, null, null, null]);
    expect(card.map((row) => row.mode)).toEqual([true, true, true, false]);
    for (const row of card.slice(0, 3)) expect(row.note, row.label).not.toBe('');
  });

  it('offers only moves the card allows', () => {
    for (const row of singleCard(DEFAULT_SETTINGS)) if (row.move) expect(move(SINGLE, row.move), row.label).not.toBeNull();
  });
});

describe('the Race card (M7.7a)', () => {
  it('offers the Racers, Skill and Items settings with their values, Start and Back', () => {
    const card = raceSetupCard(DEFAULT_SETTINGS);
    expect(card.map((row) => row.label)).toEqual(['Racers', 'Skill', 'Items', 'Start', 'Back']);
    expect(card.map((row) => row.move)).toEqual([null, null, null, 'racers', 'back']);
    expect(card.map((row) => row.setting)).toEqual(['racers', 'skill', 'items', null, null]);
    expect(card.map((row) => row.mode)).toEqual([false, false, false, false, false]);
    expect(card.map((row) => row.note)).toEqual(['7', 'Normal', 'On', '', '']);
    const changed: Settings = { ...DEFAULT_SETTINGS, racers: 2, skill: 'hard', items: false };
    expect(raceSetupCard(changed).map((row) => row.note)).toEqual(['2', 'Hard', 'Off', '', '']);
  });

  it('offers only moves the card allows', () => {
    for (const row of raceSetupCard(DEFAULT_SETTINGS)) if (row.move) expect(move(RACE_SETUP, row.move), row.label).not.toBeNull();
  });

  it('opens on Start, so Enter twice from the Single player card starts a race; every other card on its first row', () => {
    expect(raceSetupCard(DEFAULT_SETTINGS)[firstChoice(RACE_SETUP)]!.label).toBe('Start');
    // Three settings above it since the Items row (M9.7), whatever they are set to.
    expect(firstChoice(RACE_SETUP)).toBe(3);
    expect(firstChoice(RACE_SETUP, { ...DEFAULT_SETTINGS, racers: 1, items: false })).toBe(3);
    for (const screen of [TITLE, SINGLE, FAVOURITES, settingsFrom('title'), pausedFrom('race'), RESULTS]) expect(firstChoice(screen)).toBe(0);
  });

  it('gives the rows of the cards that list their own (the Single player and Race cards), none for the rest', () => {
    expect(cardRows(SINGLE, DEFAULT_SETTINGS)).toEqual(singleCard(DEFAULT_SETTINGS));
    expect(cardRows(RACE_SETUP, DEFAULT_SETTINGS)).toEqual(raceSetupCard(DEFAULT_SETTINGS));
    for (const screen of [TITLE, RACE, FAVOURITES, settingsFrom('title'), RESULTS]) expect(cardRows(screen, DEFAULT_SETTINGS)).toBeNull();
  });
});

const player = (slot: number, name: string, host = false, status: PlayerView['status'] = 'ready'): PlayerView => ({ slot, name, host, status });
const roomOf = (players: PlayerView[], settings: Partial<RoomSettings> = {}): RoomView => ({
  code: 'KWPT',
  phase: 'lobby',
  players,
  settings: { seed: 48213, version: 1, racers: 5, skill: 'normal', items: true, ...settings },
  race: null,
  endsAt: null,
});
/** The plan's lobby: Tane hosting, Sam ready, Alex still loading the island. */
const THREE = roomOf([player(1, 'Tane', true), player(2, 'Sam'), player(3, 'Alex', false, 'loading')]);

describe('the Multiplayer card (M8.7a)', () => {
  const named: Settings = { ...DEFAULT_SETTINGS, name: 'Tane' };

  it('offers your name (typed), Host a room, Join a room (its code typed) and Back', () => {
    const card = multiplayerCard(named);
    expect(card.map((row) => row.label)).toEqual(['Your name', 'Host a room', 'Join a room', 'Back']);
    expect(card.map((row) => row.move)).toEqual([null, 'host', 'join', 'back']);
    expect(card.map((row) => row.typed ?? null)).toEqual(['name', null, 'code', null]);
    expect(card.map((row) => row.setting)).toEqual([null, null, null, null]);
    expect(card[0]!.note).toBe('Tane');
    expect(multiplayerCard(DEFAULT_SETTINGS)[0]!.note).toBe('');
  });

  it('opens on your name the first time, when none is kept, and on Host a room after', () => {
    expect(firstChoice(MULTIPLAYER, DEFAULT_SETTINGS)).toBe(0);
    expect(firstChoice(MULTIPLAYER)).toBe(0);
    expect(multiplayerCard(named)[firstChoice(MULTIPLAYER, named)]!.label).toBe('Host a room');
  });

  it('offers only moves the card allows', () => {
    for (const row of multiplayerCard(named)) if (row.move) expect(move(MULTIPLAYER, row.move), row.label).not.toBeNull();
  });

  it('finds a room by its code typed in any case, with spaces, and says plainly what is wrong with one that cannot be a code', () => {
    for (const typed of ['KWPT', 'kwpt', 'KwPt', ' kw pt ', 'K W P T']) {
      expect(codeProblem(typed), typed).toBeNull();
      expect(normaliseCode(typed), typed).toBe('KWPT');
    }
    expect(codeProblem('')).toBe('Type the room’s code: 4 letters.');
    expect(codeProblem('   ')).toBe('Type the room’s code: 4 letters.');
    for (const typed of ['KWP', 'KWPTS', 'KW1T', 'KWIT', 'KWOT', 'KW-T']) expect(codeProblem(typed), typed).toBe('A room’s code is 4 letters, like KWPT.');
  });
});

describe('a room’s link (M8.7a)', () => {
  it('opens the name card first only when no name is kept, and goes straight into the room when one is', () => {
    expect(linkScreen('KWPT', '')).toEqual({ name: 'yourName', code: 'KWPT' });
    expect(linkScreen('KWPT', 'Tane')).toEqual(LOBBY);
  });

  it('asks for your name on the name card, then joins the room the link named', () => {
    const card = nameCard('KWPT', DEFAULT_SETTINGS);
    expect(card.map((row) => row.label)).toEqual(['Your name', 'Join room KWPT', 'Back']);
    expect(card.map((row) => row.move)).toEqual([null, 'join', 'back']);
    expect(card.map((row) => row.typed ?? null)).toEqual(['name', null, null]);
    expect(firstChoice(YOUR_NAME, DEFAULT_SETTINGS)).toBe(0);
    for (const row of card) if (row.move) expect(move(YOUR_NAME, row.move), row.label).not.toBeNull();
  });
});

describe('the lobby (M8.7a)', () => {
  it('gives the host the Island, Racers, Skill and Items rows (left and right change them), Start race and Leave room, on Start race', () => {
    const card = lobbyCard(THREE, 1);
    expect(card.map((row) => row.label)).toEqual(['Island', 'Racers', 'Skill', 'Items', 'Start race', 'Leave room']);
    expect(card.map((row) => row.move)).toEqual([null, null, null, null, 'startOnline', 'leave']);
    expect(card.map((row) => row.room ?? null)).toEqual(['island', 'racers', 'skill', 'items', null, null]);
    expect(card.map((row) => row.note)).toEqual(['v1-48213', '5', 'Normal', 'On', '', '']);
    expect(lobbyCard(roomOf(THREE.players, { items: false }), 1)[3]).toMatchObject({ label: 'Items', note: 'Off', room: 'items' });
    // Never the player's own settings: the room's are the host's to change, through the server.
    expect(card.map((row) => row.setting)).toEqual([null, null, null, null, null, null]);
    expect(card[firstChoice(LOBBY, DEFAULT_SETTINGS, { view: THREE, slot: 1 })]!.label).toBe('Start race');
    for (const row of card) if (row.move) expect(move(LOBBY, row.move), row.label).not.toBeNull();
  });

  it('gives everyone else only Leave room, with the room’s island, racers, skill and items to read and who they wait for', () => {
    expect(lobbyCard(THREE, 2)).toEqual([{ label: 'Leave room', mode: false, note: '', move: 'leave', setting: null }]);
    expect(firstChoice(LOBBY, DEFAULT_SETTINGS, { view: THREE, slot: 2 })).toBe(0);
    expect(roomSettingLines(THREE)).toEqual([
      { label: 'Island', value: 'v1-48213' },
      { label: 'Racers', value: '5' },
      { label: 'Skill', value: 'Normal' },
      { label: 'Items', value: 'On' },
    ]);
    expect(roomSettingLines(roomOf(THREE.players, { seed: 7, version: 1, racers: 0, skill: 'hard', items: false })).map((line) => line.value)).toEqual(['v1-7', '0', 'Hard', 'Off']);
    expect(waitingFor(THREE, 2)).toBe('Waiting for Tane');
    expect(waitingFor(THREE, 1)).toBeNull();
    expect(waitingFor(roomOf([player(2, 'Sam')]), 2)).toBe('Waiting for the host');
  });

  it('shows only Leave room while the link to the room opens, before the room is known', () => {
    expect(cardRows(LOBBY, DEFAULT_SETTINGS)).toEqual([{ label: 'Leave room', mode: false, note: '', move: 'leave', setting: null }]);
    expect(firstChoice(LOBBY, DEFAULT_SETTINGS)).toBe(0);
  });

  it('lists the players in the room, yours and the host marked, with how far each is; those who left are not in the room', () => {
    expect(lobbyPlayers(THREE, 2)).toEqual([
      { slot: 1, name: 'Tane', host: true, you: false, status: 'ready' },
      { slot: 2, name: 'Sam', host: false, you: true, status: 'ready' },
      { slot: 3, name: 'Alex', host: false, you: false, status: 'loading…' },
    ]);
    const after = roomOf([player(1, 'Tane', true, 'racing'), player(2, 'Sam', false, 'watching'), player(4, 'Kim', false, 'gone'), player(3, 'Alex', false, 'left')]);
    expect(lobbyPlayers(after, 1).map((p) => p.status)).toEqual(['racing', 'watching', 'gone']);
    expect(playersLine(THREE)).toBe('Players 3/8');
    expect(playersLine(after)).toBe('Players 3/8');
  });

  it('holds the room’s racers from 0 to 8 minus the players, a step at a time, and steps the skill as the Race card does', () => {
    const settings: RoomSettings = THREE.settings;
    expect(roomRacersMost(THREE)).toBe(5);
    expect(roomRacersMost(roomOf([player(1, 'Tane', true)]))).toBe(7);
    expect(changeRoomSetting(settings, 'racers', 1, 3).racers).toBe(5);
    expect(changeRoomSetting(settings, 'racers', -1, 3).racers).toBe(4);
    expect(changeRoomSetting({ ...settings, racers: 0 }, 'racers', -1, 3).racers).toBe(0);
    expect(changeRoomSetting({ ...settings, racers: 0 }, 'racers', 1, 8).racers).toBe(0);
    // More racers than places left (players joined since): held to what fits.
    expect(changeRoomSetting({ ...settings, racers: 7 }, 'racers', -1, 3).racers).toBe(5);
    expect(changeRoomSetting(settings, 'skill', 1, 3)).toEqual({ ...settings, skill: 'hard' });
    expect(changeRoomSetting(settings, 'skill', -1, 3)).toEqual({ ...settings, skill: 'easy' });
    expect(changeRoomSetting({ ...settings, skill: 'hard' }, 'skill', 1, 3).skill).toBe('hard');
    const before = structuredClone(settings);
    changeRoomSetting(settings, 'racers', -1, 3);
    expect(settings).toEqual(before);
  });

  it('turns the room’s items on and off, either way, and changes nothing else (M9.7)', () => {
    const settings: RoomSettings = THREE.settings;
    for (const step of [1, -1] as const) {
      expect(changeRoomSetting(settings, 'items', step, 3)).toEqual({ ...settings, items: false });
      expect(changeRoomSetting({ ...settings, items: false }, 'items', step, 3)).toEqual(settings);
    }
    expect(settings.items).toBe(true);
  });

  it('goes into the race when the server’s race has you as a player, and watches it otherwise (joined late, or still loading)', () => {
    const race: RaceView = { seed: 48213, version: 1, skill: 'normal', items: true, startAt: 1000, grid: [0, 1, 2], players: [1, 2], racers: [3] };
    const players = [player(1, 'Tane', true, 'racing'), player(2, 'Sam', false, 'racing'), player(4, 'Kiri', false, 'watching')];
    expect(raceMove(race, 1, players)).toBe('go');
    expect(raceMove(race, 2, players)).toBe('go');
    expect(raceMove(race, 4, players)).toBe('watch');
    expect(raceMove(race, 3, players)).toBe('watch');
  });

  it('watches a race from the slot of a player who left it, as the room says: that kart is not the late joiner’s (M9.19)', () => {
    const race: RaceView = { seed: 48213, version: 1, skill: 'normal', items: true, startAt: 1000, grid: [0, 1, 2], players: [1, 2], racers: [3] };
    expect(raceMove(race, 2, [player(1, 'Tane', true, 'racing'), player(2, 'Kiri', false, 'watching')])).toBe('watch');
    // One whose page the room last had as loading, ready or gone races on in its own slot.
    for (const status of ['loading', 'ready', 'gone', 'racing'] as const) expect(raceMove(race, 2, [player(2, 'Sam', false, status)]), status).toBe('go');
  });

  it('gives the rows of the online cards that list their own, and none for the race, watching, the online card or the results', () => {
    const named: Settings = { ...DEFAULT_SETTINGS, name: 'Tane' };
    expect(cardRows(MULTIPLAYER, named)).toEqual(multiplayerCard(named));
    expect(cardRows(YOUR_NAME, named)).toEqual(nameCard('KWPT', named));
    expect(cardRows(LOBBY, named, { view: THREE, slot: 1 })).toEqual(lobbyCard(THREE, 1));
    for (const screen of [ONLINE, WATCHING, ONLINE_MENU, ONLINE_RESULTS, SETTINGS_ONLINE]) expect(cardRows(screen, named, { view: THREE, slot: 1 })).toBeNull();
  });
});

describe('the setup of a race against the racers (M7.5a)', () => {
  const drawn: number[] = [];
  /** The page's draw of your place: here always the third slot, and each draw noted with the karts it drew among. */
  const draw = (karts: number): number => {
    drawn.push(karts);
    return 2;
  };
  const wanted: Pick<Settings, 'racers' | 'skill' | 'items'> = { racers: 5, skill: 'easy', items: false };
  const raced: RaceSetup = { racers: 3, skill: 'hard', yourSlot: 1, items: true };

  it('starts a new race from the Race card with the settings and a place drawn among all the karts', () => {
    drawn.length = 0;
    expect(setupAfter('racers', RACE_SETUP, null, wanted, draw)).toEqual({ racers: 5, skill: 'easy', yourSlot: 2, items: false });
    expect(drawn).toEqual([6]);
    // A race before it is forgotten.
    expect(setupAfter('racers', RACE_SETUP, raced, wanted, draw)).toEqual({ racers: 5, skill: 'easy', yourSlot: 2, items: false });
    expect(setupAfter('racers', RACE_SETUP, null, { ...wanted, items: true }, draw)?.items).toBe(true);
    // Opening the Race card is not a race yet.
    expect(setupAfter('raceSetup', SINGLE, raced, wanted, draw)).toBeNull();
  });

  it('keeps the race’s own racers, skill, items and place on Restart and Race again, whatever the settings now say', () => {
    drawn.length = 0;
    expect(setupAfter('restart', RACERS, raced, wanted, draw)).toEqual(raced);
    expect(setupAfter('restart', PAUSED_RACERS, raced, wanted, draw)).toEqual(raced);
    expect(setupAfter('restart', RESULTS_RACERS, raced, wanted, draw)).toEqual(raced);
    // Through the pause, the settings opened from it (where the racers, skill and items may be changed), and back.
    expect(setupAfter('pause', RACERS, raced, wanted, draw)).toEqual(raced);
    expect(setupAfter('settings', PAUSED_RACERS, raced, wanted, draw)).toEqual(raced);
    expect(setupAfter('back', SETTINGS_RACERS, raced, wanted, draw)).toEqual(raced);
    expect(setupAfter('resume', PAUSED_RACERS, raced, wanted, draw)).toEqual(raced);
    expect(setupAfter('finished', RACERS, raced, wanted, draw)).toEqual(raced);
    expect(drawn).toEqual([]);
  });

  it('has none for the time trial, free driving or anywhere off a race against the racers', () => {
    expect(setupAfter('start', SINGLE, raced, wanted, draw)).toBeNull();
    expect(setupAfter('freeDrive', SINGLE, raced, wanted, draw)).toBeNull();
    expect(setupAfter('quit', PAUSED_RACERS, raced, wanted, draw)).toBeNull();
    expect(setupAfter('quit', RESULTS_RACERS, raced, wanted, draw)).toBeNull();
    expect(setupAfter('newTrack', RESULTS_RACERS, raced, wanted, draw)).toBeNull();
    expect(setupAfter('restart', RACE, null, wanted, draw)).toBeNull();
  });

  it('changes nothing for a move the screen does not allow', () => {
    expect(setupAfter('racers', TITLE, raced, wanted, draw)).toEqual(raced);
    expect(setupAfter('racers', SINGLE, raced, wanted, draw)).toEqual(raced);
    expect(setupAfter('start', RACERS, raced, wanted, draw)).toEqual(raced);
  });
});
