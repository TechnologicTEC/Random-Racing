import { config, type OnlineConfig } from '../config';
import { formatSeedCode } from '../core/seedCode';
import { normaliseCode } from '../net/protocol';
import type { PlayerView, RaceView, RoomSettings, RoomView } from '../net/types';
import type { Skill } from '../sim/racers';
import { DEFAULT_SETTINGS, itemsName, settingRow, SKILLS, skillName, type SettingRow, type Settings } from './settings';

/**
 * The screens of the 3D page as a pure state machine (M4.4): the title, a new island loading, a race (its countdown
 * and laps), free driving, paused, the results, the favourites (M5.5), and the settings and controls cards (M6.6b);
 * since M7.5a the Single player card, and a race against the computer racers beside the time trial; since M8.7a the
 * Multiplayer card, a room's lobby, an online race, watching one, the online card Esc opens and the online results.
 * Every move between them is named, and a move a screen does not allow gives null, so the page can never end up
 * somewhere it should not be (no pause on the results, say). The page shows the screen the machine is in; this file
 * knows nothing of the page, nor of the network: in a room the server's news comes in as moves (`go`, `raceEnded`,
 * `backToLobby`, `lost`), which the page makes.
 */

/** What the car is being driven for: a race, or freely with no clock. */
export type DriveKind = 'race' | 'free';

export type Screen =
  | { name: 'title' }
  /** The Single player card (M7.5a): its three modes, a race against the racers, the time trial and free driving (M7.7a). */
  | { name: 'single' }
  /** The Race card (M7.7a), opened from the Single player card's Race: the racers, their skill and the items, and Start. */
  | { name: 'raceSetup' }
  /**
   * A new island on its way from the worker. It comes in on the title card (Tane, M4.0: the plain address and N open
   * it), or, picked from the favourites (`then: 'race'`), straight into a race.
   */
  | { name: 'loading'; then?: 'race' }
  /** A race: the time trial (against your ghost), or against the computer racers (`racers`, M7.5a). */
  | { name: 'race'; racers?: true }
  | { name: 'free' }
  /** Paused, with what it paused to go back to. */
  | { name: 'paused'; from: DriveKind; racers?: true }
  | { name: 'results'; racers?: true }
  /** The favourites' own card (Tane, M5.0): a list to race one from or remove one. */
  | { name: 'favourites' }
  /** The settings card (M6.6b), opened from the title or the pause, and the card listing the controls, opened from it. */
  | { name: 'settings'; from: SettingsFrom }
  | { name: 'controls'; from: SettingsFrom }
  /** The Multiplayer card (M8.7a): your name, Host a room, Join a room by its code, Back. */
  | { name: 'multiplayer' }
  /** The name card (M8.7a): a room's link opened with no name kept asks for one, then joins the room `code`. */
  | { name: 'yourName'; code: string }
  /** In a room between races (M8.7a): its lobby. Also while the link to the room opens, before the room is known. */
  | { name: 'lobby' }
  /** "Leave room?" (M8.7a): Esc in the lobby asks first, so a stray Esc never leaves the room. Stay, or Leave room. */
  | { name: 'leaveRoom' }
  /** Racing online (M8.7a). */
  | { name: 'online' }
  /** Watching a race joined too late for, or still loading when it went (M8.7a); in the next one. */
  | { name: 'watching' }
  /**
   * Esc in an online race (M8.7a), or while watching one (`watching`): Resume, Settings, Leave room. The race goes on
   * underneath, the kart coasting with nothing pressed.
   */
  | { name: 'onlineMenu'; watching?: true }
  /** An online race's results (M8.7a): filling in as people finish, then the server's, then everyone back in the lobby. */
  | { name: 'onlineResults' };

/** Where the settings card was opened from, and goes back to: the title, a pause, or the online card (M8.7a). */
export type SettingsFrom = { name: 'title' } | { name: 'paused'; from: DriveKind; racers?: true } | { name: 'onlineMenu'; watching?: true };

/**
 * `favourites` opens the favourites' card; `raceSeed` races a favourite of another island, built first; `star` saves
 * the island as a favourite or takes it off, and stays on the card it was pressed on. `single` opens the Single player
 * card, where `start` is the time trial and `raceSetup` opens the Race card (M7.7a), whose `racers` starts a race against
 * the computer racers (M7.5a).
 *
 * Online (M8.7a): `multiplayer` opens the Multiplayer card; `host` and `join` go into a room's lobby; `startOnline` is
 * the host's Start race (`start` is the time trial's), which asks the server and stays in the lobby; `leave` leaves the
 * room; `askLeave` is Esc in the lobby, which asks first (the "Leave room?" card, whose Stay is `back`). The server's
 * news: `go` (into the race) or `watch` (`raceMove`), `raceEnded` (its results), `backToLobby`, and
 * `lost` (the room refused you, closed, or could not be reached: back on the Multiplayer card, with the page's message).
 * `finished` is your own kart's finish, online as in single player.
 */
export type Move =
  | 'single'
  | 'raceSetup'
  | 'racers'
  | 'start'
  | 'freeDrive'
  | 'favourites'
  | 'pause'
  | 'resume'
  | 'restart'
  | 'star'
  | 'quit'
  | 'newTrack'
  | 'enterSeed'
  | 'raceSeed'
  | 'loaded'
  | 'finished'
  | 'settings'
  | 'controls'
  | 'back'
  | 'multiplayer'
  | 'host'
  | 'join'
  | 'startOnline'
  | 'leave'
  | 'askLeave'
  | 'go'
  | 'watch'
  | 'raceEnded'
  | 'backToLobby'
  | 'lost';

/** Every move, in a fixed order. */
export const MOVES: readonly Move[] = [
  'single',
  'raceSetup',
  'racers',
  'start',
  'freeDrive',
  'favourites',
  'pause',
  'resume',
  'restart',
  'star',
  'quit',
  'newTrack',
  'enterSeed',
  'raceSeed',
  'loaded',
  'finished',
  'settings',
  'controls',
  'back',
  'multiplayer',
  'host',
  'join',
  'startOnline',
  'leave',
  'askLeave',
  'go',
  'watch',
  'raceEnded',
  'backToLobby',
  'lost',
];

const TITLE: { name: 'title' } = { name: 'title' };
const SINGLE: Screen = { name: 'single' };
const RACE_SETUP: Screen = { name: 'raceSetup' };
const RACERS: Screen = { name: 'race', racers: true };
const LOADING: Screen = { name: 'loading' };
const LOADING_TO_RACE: Screen = { name: 'loading', then: 'race' };
const RACE: Screen = { name: 'race' };
const FREE: Screen = { name: 'free' };
const FAVOURITES: Screen = { name: 'favourites' };
const MULTIPLAYER: Screen = { name: 'multiplayer' };
const LOBBY: Screen = { name: 'lobby' };
const ONLINE: Screen = { name: 'online' };
const WATCHING: Screen = { name: 'watching' };
const ONLINE_RESULTS: Screen = { name: 'onlineResults' };

/**
 * The moves every screen of an online race has, whatever card is over it (M8.7a): your kart's finish (not while
 * watching) and the server's end of the race bring the results; the room back in its lobby, or lost, ends the race's
 * screens wherever the player is. Null for a move that is none of these.
 */
function roomRaceMove(m: Move, watching: boolean): Screen | null {
  if ((m === 'finished' && !watching) || m === 'raceEnded') return ONLINE_RESULTS;
  if (m === 'backToLobby') return LOBBY;
  if (m === 'lost') return MULTIPLAYER;
  return null;
}

/** The screen a move leads to, or null if this screen does not allow it. */
export function move(screen: Screen, m: Move): Screen | null {
  switch (screen.name) {
    case 'title':
      // The time trial and free driving are on the Single player card (M7.5a); Multiplayer is its own card (M8.7a),
      // shown on the title only once the page can go online (`menuFor`).
      if (m === 'single') return SINGLE;
      if (m === 'multiplayer') return MULTIPLAYER;
      if (m === 'favourites') return FAVOURITES;
      if (m === 'settings') return { name: 'settings', from: TITLE };
      if (m === 'newTrack' || m === 'enterSeed') return LOADING;
      return null;
    case 'loading':
      if (m === 'loaded') return screen.then === 'race' ? RACE : TITLE;
      // Another island asked for while one is on its way: that one is shown instead, on the title.
      if (m === 'newTrack' || m === 'enterSeed') return LOADING;
      // Esc while a favourite is built to race: it comes in on the title instead.
      if (m === 'quit' && screen.then === 'race') return LOADING;
      return null;
    case 'single':
      if (m === 'raceSetup') return RACE_SETUP;
      if (m === 'start') return RACE;
      if (m === 'freeDrive') return FREE;
      if (m === 'back') return TITLE;
      return null;
    case 'raceSetup':
      if (m === 'racers') return RACERS;
      if (m === 'back') return SINGLE;
      return null;
    case 'favourites':
      // The favourite picked is the island shown: race it at once. Another is built first, then raced.
      if (m === 'start') return RACE;
      if (m === 'raceSeed') return LOADING_TO_RACE;
      if (m === 'quit') return TITLE;
      return null;
    case 'race':
      // A race against the racers stays one through its pause, a restart and its results (M7.5a).
      if (m === 'pause') return screen.racers ? { name: 'paused', from: 'race', racers: true } : { name: 'paused', from: 'race' };
      if (m === 'restart') return screen.racers ? RACERS : RACE;
      if (m === 'finished') return screen.racers ? { name: 'results', racers: true } : { name: 'results' };
      return null;
    case 'free':
      if (m === 'pause') return { name: 'paused', from: 'free' };
      if (m === 'restart') return FREE;
      if (m === 'newTrack') return LOADING;
      return null;
    case 'paused':
      if (m === 'resume' || m === 'restart') return screen.from === 'free' ? FREE : screen.racers ? RACERS : RACE;
      if (m === 'star') return screen;
      if (m === 'settings') return { name: 'settings', from: screen };
      if (m === 'quit') return TITLE;
      return null;
    case 'settings':
      if (m === 'controls') return { name: 'controls', from: screen.from };
      if (m === 'back') return screen.from;
      // Opened from the online card, the race goes on underneath (M8.7a).
      return screen.from.name === 'onlineMenu' ? roomRaceMove(m, screen.from.watching === true) : null;
    case 'controls':
      if (m === 'back') return { name: 'settings', from: screen.from };
      return screen.from.name === 'onlineMenu' ? roomRaceMove(m, screen.from.watching === true) : null;
    case 'results':
      if (m === 'restart') return screen.racers ? RACERS : RACE;
      if (m === 'star') return screen;
      if (m === 'newTrack') return LOADING;
      if (m === 'quit') return TITLE;
      return null;
    case 'multiplayer':
      if (m === 'host' || m === 'join') return LOBBY;
      if (m === 'back') return TITLE;
      return null;
    case 'yourName':
      if (m === 'join') return LOBBY;
      if (m === 'back') return TITLE;
      return null;
    case 'lobby':
      // The host's Start asks the server; the server moves everyone on, into the race or watching it.
      if (m === 'startOnline') return screen;
      if (m === 'go') return ONLINE;
      if (m === 'watch') return WATCHING;
      if (m === 'leave' || m === 'lost') return MULTIPLAYER;
      // Esc asks first; the card's own Leave room row was chosen on purpose and leaves at once.
      if (m === 'askLeave') return { name: 'leaveRoom' };
      return null;
    case 'leaveRoom':
      if (m === 'back') return LOBBY;
      if (m === 'leave' || m === 'lost') return MULTIPLAYER;
      // The race starting while the card is open takes the player in, as from the lobby.
      if (m === 'go') return ONLINE;
      if (m === 'watch') return WATCHING;
      return null;
    case 'online':
      // Esc does not pause an online race: it opens the online card over it.
      if (m === 'pause') return { name: 'onlineMenu' };
      return roomRaceMove(m, false);
    case 'watching':
      if (m === 'pause') return { name: 'onlineMenu', watching: true };
      return roomRaceMove(m, true);
    case 'onlineMenu':
      if (m === 'resume') return screen.watching ? WATCHING : ONLINE;
      if (m === 'settings') return { name: 'settings', from: screen };
      if (m === 'leave') return MULTIPLAYER;
      return roomRaceMove(m, screen.watching === true);
    case 'onlineResults':
      // The server's end of the race comes after your own finish: the results stay, now the server's.
      if (m === 'star' || m === 'raceEnded') return screen;
      if (m === 'leave' || m === 'lost') return MULTIPLAYER;
      if (m === 'backToLobby') return LOBBY;
      return null;
  }
}

/**
 * Whether the simulation takes steps on this screen: only while the car is driven. Paused takes none and records nothing.
 * Online (M8.7a) only the race itself is driven: under the online card the kart coasts with nothing pressed, though the
 * race goes on (`raceGoesOn`).
 */
export function steps(screen: Screen): boolean {
  return screen.name === 'race' || screen.name === 'free' || screen.name === 'online';
}

/**
 * Whether an online race goes on, stepped by the shared clock, on this screen (M8.7a): in the race, under the online card
 * and the settings opened from it (Esc does not pause it), while watching, and behind the results as the others finish.
 */
export function raceGoesOn(screen: Screen): boolean {
  if (screen.name === 'settings' || screen.name === 'controls') return screen.from.name === 'onlineMenu';
  return screen.name === 'online' || screen.name === 'watching' || screen.name === 'onlineMenu' || screen.name === 'onlineResults';
}

/**
 * Whether the screen is in a room (M8.7a): its lobby and every screen of its races. An online race has no ghost, sets
 * no island best and saves no ghost; G and T do nothing in it.
 */
export function inRoom(screen: Screen): boolean {
  return screen.name === 'lobby' || screen.name === 'leaveRoom' || raceGoesOn(screen);
}

/** Whether C (and the controller's Y) may change the camera: only in free driving. In a race the race is driven, not watched. */
export function cameraFree(screen: Screen): boolean {
  return screen.name === 'free';
}

/**
 * What Esc and the controller's B do on a screen: pause the driving, resume from the pause, leave the results or the
 * favourites, or race no favourite once its island is in. Online (M8.7a): the online card over a race or watching and
 * back from it, back from the Multiplayer and name cards. Esc never leaves a room at once: in the lobby it asks first
 * ("Leave room?", where Esc again stays), and on the online results it does nothing (they go back to the lobby by
 * themselves after `online.resultsFor`).
 */
export function backMove(screen: Screen): Move | null {
  if (screen.name === 'race' || screen.name === 'free' || screen.name === 'online' || screen.name === 'watching') return 'pause';
  if (screen.name === 'paused' || screen.name === 'onlineMenu') return 'resume';
  if (screen.name === 'results' || screen.name === 'favourites') return 'quit';
  if (screen.name === 'loading' && screen.then === 'race') return 'quit';
  if (screen.name === 'lobby') return 'askLeave';
  if (
    screen.name === 'settings' ||
    screen.name === 'controls' ||
    screen.name === 'single' ||
    screen.name === 'raceSetup' ||
    screen.name === 'multiplayer' ||
    screen.name === 'yourName' ||
    screen.name === 'leaveRoom'
  ) {
    return 'back';
  }
  return null;
}

/**
 * Whether the screen is part of a race against the computer racers (M7.5a): the race, its pause, the settings and
 * controls opened from that, its results. Such a race has no ghost, sets no island best and saves no ghost; G does
 * nothing in it, nor T (the tuning panel, kept for the time trial and free driving).
 */
export function againstRacers(screen: Screen): boolean {
  if (screen.name === 'settings' || screen.name === 'controls') return screen.from.name === 'paused' && screen.from.racers === true;
  return (screen.name === 'race' || screen.name === 'paused' || screen.name === 'results') && screen.racers === true;
}

/** One choice on a menu card: what it says, and the move it makes. */
export interface Choice {
  label: string;
  move: Move;
}

/** What the menus offer besides single player. */
export interface MenuOptions {
  /**
   * Whether Multiplayer is on the title (M8.7a). Off until the page can go online (M8.7c): hidden, not greyed out, as
   * M7.5a decided, since a choice that does nothing reads as broken.
   */
  online: boolean;
}

/**
 * The choices on a screen's card, in order; none while driving or loading, nor on the favourites, the settings, the
 * controls, the Single player card or the Race card (those cards list their own rows: `cardRows`); online (M8.7a), the
 * online card and the online results, while the Multiplayer card, the name card and the lobby list their own rows.
 *
 * @param starred whether the island shown is a favourite: the star on the pause and results cards is filled
 * @param options whether Multiplayer is on the title (off when not given)
 */
export function menuFor(screen: Screen, starred = false, options: MenuOptions = { online: false }): Choice[] {
  const star: Choice = { label: starred ? '★ Favourite' : '☆ Favourite', move: 'star' };
  const leave: Choice = { label: 'Leave room', move: 'leave' };
  switch (screen.name) {
    case 'title':
      return [
        { label: 'Single player', move: 'single' },
        ...(options.online ? [{ label: 'Multiplayer', move: 'multiplayer' } satisfies Choice] : []),
        { label: 'Favourites', move: 'favourites' },
        { label: 'Settings', move: 'settings' },
        { label: 'New island', move: 'newTrack' },
      ];
    case 'onlineMenu':
      return [{ label: 'Resume', move: 'resume' }, { label: 'Settings', move: 'settings' }, leave];
    case 'onlineResults':
      return [star, leave];
    case 'leaveRoom':
      // Stay first, and chosen: a second stray Enter keeps the player in the room.
      return [{ label: 'Stay', move: 'back' }, leave];
    case 'paused':
      return [
        { label: 'Resume', move: 'resume' },
        { label: 'Restart', move: 'restart' },
        star,
        { label: 'Settings', move: 'settings' },
        { label: 'Quit to title', move: 'quit' },
      ];
    case 'results':
      return [{ label: 'Race again', move: 'restart' }, star, { label: 'New island', move: 'newTrack' }, { label: 'Title', move: 'quit' }];
    default:
      return [];
  }
}

/** The choice `step` places on from `index` (1 down, -1 up) among `count`, round from the last to the first and back. */
export function choiceAfter(index: number, count: number, step: 1 | -1): number {
  if (count <= 0) return 0;
  return (((index + step) % count) + count) % count;
}

/** A row of the Single player card (M7.5a) or the Race card (M7.7a): a choice that makes a move, or a setting that left and right change. */
export interface SingleRow {
  label: string;
  /** One of the three ways to drive (M7.7a: Race, Time trial, Free drive), shown larger, its note under it. */
  mode: boolean;
  /** What a choice is, said quietly beside it; a setting's value. */
  note: string;
  /** The move a choice makes; null for a setting. */
  move: Move | null;
  /** The setting a row changes (as on the settings card: left, right, and Enter a step on); null for a choice. */
  setting: Extract<SettingRow, 'racers' | 'skill' | 'items'> | null;
  /** What is typed on the row (M8.7a): your name, or a room's code to join. Only on rows typed in. */
  typed?: 'name' | 'code';
  /**
   * The room's setting the row changes (M8.7a, the host's lobby): left and right step the racers, skill and
   * items (`changeRoomSetting`) and choose the island, sent to the server, never the player's own settings. Only on those rows.
   */
  room?: RoomRow;
}

/** The room's settings on the host's lobby (M8.7a). */
export type RoomRow = 'island' | 'racers' | 'skill' | 'items';

const choiceRow = (label: string, note: string, m: Move, mode = false): SingleRow => ({ label, mode, note, move: m, setting: null });

/**
 * The Single player card's rows, in order: its three modes (Tane, at the check-in: they must read as three ways to
 * drive, not one and two settings, M7.7a), each saying what it is, then Back. Race opens the Race card.
 */
export function singleCard(_settings: Settings): SingleRow[] {
  return [
    choiceRow('Race', 'You against the racers, 3 laps', 'raceSetup', true),
    choiceRow('Time trial', '3 laps against your ghost', 'start', true),
    choiceRow('Free drive', 'The island, no clock', 'freeDrive', true),
    choiceRow('Back', '', 'back'),
  ];
}

/** The Race card's rows, in order (M7.7a): the Racers, Skill and Items (M9.7) settings with their values, Start, Back. */
export function raceSetupCard(settings: Settings): SingleRow[] {
  const setting = (row: 'racers' | 'skill' | 'items'): SingleRow => {
    const view = settingRow(settings, row);
    return { label: view.label, mode: false, note: view.value, move: null, setting: row };
  };
  return [setting('racers'), setting('skill'), setting('items'), choiceRow('Start', '', 'racers'), choiceRow('Back', '', 'back')];
}

/**
 * The Multiplayer card's rows, in order (M8.7a): your name (typed; the kept one beside it), Host a room, Join a room
 * (its code typed), Back.
 */
export function multiplayerCard(settings: Settings): SingleRow[] {
  return [
    { label: 'Your name', mode: false, note: settings.name, move: null, setting: null, typed: 'name' },
    choiceRow('Host a room', '', 'host'),
    { ...choiceRow('Join a room', '', 'join'), typed: 'code' },
    choiceRow('Back', '', 'back'),
  ];
}

/** The name card's rows (M8.7a), for a room's link opened with no name kept: your name, then into the room it names. */
export function nameCard(code: string, settings: Settings): SingleRow[] {
  return [
    { label: 'Your name', mode: false, note: settings.name, move: null, setting: null, typed: 'name' },
    choiceRow(`Join room ${code}`, '', 'join'),
    choiceRow('Back', '', 'back'),
  ];
}

/**
 * Where a room's link opens (M8.7a): on the name card first only when no name is kept (`name` is the kept one, or the
 * address's `name=`), otherwise straight into the room. The page then joins the room `code`.
 */
export function linkScreen(code: string, name: string): Screen {
  return name === '' ? { name: 'yourName', code } : LOBBY;
}

/**
 * What is wrong with a room's code as typed (M8.7a), in a sentence, or null when it can be one: any case, and spaces,
 * are read as the server reads them (`normaliseCode`, which gives the code to join).
 */
export function codeProblem(text: string): string | null {
  if (text.trim() === '') return 'Type the room’s code: 4 letters.';
  return normaliseCode(text) === null ? 'A room’s code is 4 letters, like KWPT.' : null;
}

/** The room as the lobby shows it to you (M8.7a): the server's view of it, and your slot in it. */
export interface LobbyRoom {
  view: RoomView;
  slot: number;
}

const leaveRow = (): SingleRow => choiceRow('Leave room', '', 'leave');

/**
 * The lobby's rows, in order (M8.7a). The host's: the Island, Racers, Skill and Items rows (the room's settings, left and
 * right change them), Start race, Leave room. Everyone else's: Leave room alone, the room's settings shown as lines
 * (`roomSettingLines`) with who they wait for (`waitingFor`).
 */
export function lobbyCard(view: RoomView, slot: number): SingleRow[] {
  if (!isHost(view, slot)) return [leaveRow()];
  // In the order of the lines, which they are paired with.
  const rows: RoomRow[] = ['island', 'racers', 'skill', 'items'];
  return [
    ...roomSettingLines(view).map((line, k): SingleRow => ({ label: line.label, mode: false, note: line.value, move: null, setting: null, room: rows[k]! })),
    choiceRow('Start race', '', 'startOnline'),
    leaveRow(),
  ];
}

/** The room's island, racers, skill and items as the lobby says them (M8.7a): the island by its code (`v1-48213`). */
export function roomSettingLines(view: RoomView): Array<{ label: string; value: string }> {
  const { seed, version, racers, skill, items } = view.settings;
  return [
    { label: 'Island', value: formatSeedCode(seed, version) },
    { label: 'Racers', value: String(racers) },
    { label: 'Skill', value: skillName(skill) },
    { label: 'Items', value: itemsName(items) },
  ];
}

/** A player as the lobby lists them (M8.7a); their colour is their slot's. */
export interface LobbyPlayer {
  slot: number;
  name: string;
  host: boolean;
  /** Your own row. */
  you: boolean;
  /** How far they are: 'loading…', 'ready', 'racing', 'watching' or 'gone' (silent, and back within 30 s or left). */
  status: string;
}

const STATUS_WORDS: Record<PlayerView['status'], string> = {
  loading: 'loading…',
  ready: 'ready',
  racing: 'racing',
  watching: 'watching',
  gone: 'gone',
  left: 'left',
};

/** The players in the room, in the server's order, yours and the host marked (M8.7a); those who left are not listed. */
export function lobbyPlayers(view: RoomView, slot: number): LobbyPlayer[] {
  return inTheRoom(view).map((p) => ({ slot: p.slot, name: p.name, host: p.host, you: p.slot === slot, status: STATUS_WORDS[p.status] }));
}

/** How full the room is (M8.7a): "Players 3/8". */
export function playersLine(view: RoomView, cfg: { online: Pick<OnlineConfig, 'maxPlayers'> } = config): string {
  return `Players ${inTheRoom(view).length}/${cfg.online.maxPlayers}`;
}

/** Who the lobby waits for to start (M8.7a): "Waiting for Tane", to everyone but the host; null for the host. */
export function waitingFor(view: RoomView, slot: number): string | null {
  if (isHost(view, slot)) return null;
  const host = view.players.find((p) => p.host);
  return host ? `Waiting for ${host.name}` : 'Waiting for the host';
}

/** The most racers the room can have (M8.7a): its places left once every player has one. */
export function roomRacersMost(view: RoomView, cfg: { online: Pick<OnlineConfig, 'maxPlayers'> } = config): number {
  return Math.max(0, cfg.online.maxPlayers - inTheRoom(view).length);
}

/**
 * The room's settings after one step on the host's lobby (M8.7a; 1 right, -1 left): the racers one more or fewer, held
 * from 0 to the places left by `players`; the skill easier or harder, held at the ends; the items on or off, either
 * way (M9.7). The island is chosen by the page. The settings given are never changed.
 */
export function changeRoomSetting(
  settings: RoomSettings,
  row: Exclude<RoomRow, 'island'>,
  step: 1 | -1,
  players: number,
  cfg: { online: Pick<OnlineConfig, 'maxPlayers'> } = config,
): RoomSettings {
  switch (row) {
    case 'racers': {
      const most = Math.max(0, cfg.online.maxPlayers - players);
      return { ...settings, racers: Math.min(most, Math.max(0, settings.racers + step)) };
    }
    case 'skill': {
      const k = Math.min(SKILLS.length - 1, Math.max(0, SKILLS.indexOf(settings.skill) + step));
      return { ...settings, skill: SKILLS[k]! };
    }
    case 'items':
      return { ...settings, items: !settings.items };
  }
}

/**
 * What the server's race means for you (M8.7a): `go` when it has you as a player, `watch` otherwise (joined late, or still
 * loading). Your slot alone does not say so: a late joiner may be given that of a player who left, and the room's
 * `players` then have it as watching (M9.19).
 */
export function raceMove(race: RaceView, slot: number, players: readonly PlayerView[]): 'go' | 'watch' {
  return race.players.includes(slot) && !watchesRace(slot, players) ? 'go' : 'watch';
}

/** Whether the room has the player in a slot watching its race. */
export function watchesRace(slot: number, players: readonly PlayerView[]): boolean {
  return players.find((p) => p.slot === slot)?.status === 'watching';
}

function isHost(view: RoomView, slot: number): boolean {
  return view.players.some((p) => p.slot === slot && p.host);
}

function inTheRoom(view: RoomView): PlayerView[] {
  return view.players.filter((p) => p.status !== 'left');
}

/**
 * The rows of a card that lists its own (the Single player card and the Race card; M8.7a the Multiplayer card, the name
 * card and the lobby); null for any other screen. The lobby's rows need the room (`room`); before it is known, while
 * the link opens, the lobby has Leave room alone.
 */
export function cardRows(screen: Screen, settings: Settings, room?: LobbyRoom | null): SingleRow[] | null {
  if (screen.name === 'single') return singleCard(settings);
  if (screen.name === 'raceSetup') return raceSetupCard(settings);
  if (screen.name === 'multiplayer') return multiplayerCard(settings);
  if (screen.name === 'yourName') return nameCard(screen.code, settings);
  if (screen.name === 'lobby') return room ? lobbyCard(room.view, room.slot) : [leaveRow()];
  return null;
}

/**
 * The row a card opens on: the Race card on Start (M7.7a), so Enter twice from the Single player card races; the
 * Multiplayer card on your name until one is kept, then on Host a room; the host's lobby on Start race (M8.7a); any
 * other on its first.
 */
export function firstChoice(screen: Screen, settings?: Settings, room?: LobbyRoom | null): number {
  if (screen.name === 'raceSetup') return Math.max(0, raceSetupCard(settings ?? DEFAULT_SETTINGS).findIndex((row) => row.move === 'racers'));
  if (screen.name === 'multiplayer') return settings && settings.name !== '' ? 1 : 0;
  if (screen.name === 'lobby' && room) return Math.max(0, lobbyCard(room.view, room.slot).findIndex((row) => row.move === 'startOnline'));
  return 0;
}

/** How a race against the racers is set up (M7.5a): how many, how well they drive, your place on the grid (0 the front), and whether it has item boxes (M9.7). */
export interface RaceSetup {
  racers: number;
  skill: Skill;
  yourSlot: number;
  items: boolean;
  /** Your kart driven by a racer of this skill (`standin=`, M7.6, for tests); only in the race the address opens. */
  standIn?: Skill;
}

/**
 * The setup of the race against the racers a move leads to (M7.5a), or null when it leads off such a race. Start on the
 * Race card (M7.7a) starts a new one: the racers, skill and items set, and your place drawn by the page among all the karts
 * (`draw(karts)`, a slot from 0; the simulation never draws a number). Every other move on such a race keeps the race's
 * own, so Restart and Race again keep its racers, skill, items and place even when the settings were changed on its pause card:
 * those are for the next race from the Race card. A move the screen does not allow changes nothing.
 */
export function setupAfter(
  m: Move,
  before: Screen,
  current: RaceSetup | null,
  wanted: Pick<Settings, 'racers' | 'skill' | 'items'>,
  draw: (karts: number) => number,
): RaceSetup | null {
  const next = move(before, m);
  if (!next) return current;
  if (!againstRacers(next)) return null;
  if (m === 'racers') return { racers: wanted.racers, skill: wanted.skill, yourSlot: draw(wanted.racers + 1), items: wanted.items };
  return current;
}
