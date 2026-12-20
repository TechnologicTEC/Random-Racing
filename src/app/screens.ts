import type { Skill } from '../sim/racers';
import { settingRow, type SettingRow, type Settings } from './settings';

/**
 * The screens of the 3D page as a pure state machine (M4.4): the title, a new island loading, a race (its countdown
 * and laps), free driving, paused, the results, the favourites (M5.5), and the settings and controls cards (M6.6b);
 * since M7.5a the Single player card, and a race against the computer racers beside the time trial. Every move between
 * them is named, and a move a screen does not allow gives null, so the page can never end up somewhere it should not be
 * (no pause on the results, say). The page shows the screen the machine is in; this file knows nothing of the page.
 */

/** What the car is being driven for: a race, or freely with no clock. */
export type DriveKind = 'race' | 'free';

export type Screen =
  | { name: 'title' }
  /** The Single player card (M7.5a): its three modes, a race against the racers, the time trial and free driving (M7.7a). */
  | { name: 'single' }
  /** The Race card (M7.7a), opened from the Single player card's Race: the racers and their skill, and Start. */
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
  | { name: 'controls'; from: SettingsFrom };

/** Where the settings card was opened from, and goes back to. */
export type SettingsFrom = { name: 'title' } | { name: 'paused'; from: DriveKind; racers?: true };

/**
 * `favourites` opens the favourites' card; `raceSeed` races a favourite of another island, built first; `star` saves
 * the island as a favourite or takes it off, and stays on the card it was pressed on. `single` opens the Single player
 * card, where `start` is the time trial and `raceSetup` opens the Race card (M7.7a), whose `racers` starts a race against
 * the computer racers (M7.5a).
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
  | 'back';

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

/** The screen a move leads to, or null if this screen does not allow it. */
export function move(screen: Screen, m: Move): Screen | null {
  switch (screen.name) {
    case 'title':
      // The time trial and free driving are on the Single player card (M7.5a); Multiplayer joins the title in M8.
      if (m === 'single') return SINGLE;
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
      return null;
    case 'controls':
      if (m === 'back') return { name: 'settings', from: screen.from };
      return null;
    case 'results':
      if (m === 'restart') return screen.racers ? RACERS : RACE;
      if (m === 'star') return screen;
      if (m === 'newTrack') return LOADING;
      if (m === 'quit') return TITLE;
      return null;
  }
}

/** Whether the simulation takes steps on this screen: only while the car is driven. Paused takes none and records nothing. */
export function steps(screen: Screen): boolean {
  return screen.name === 'race' || screen.name === 'free';
}

/** Whether C (and the controller's Y) may change the camera: only in free driving. In a race the race is driven, not watched. */
export function cameraFree(screen: Screen): boolean {
  return screen.name === 'free';
}

/**
 * What Esc and the controller's B do on a screen: pause the driving, resume from the pause, leave the results or the
 * favourites, or race no favourite once its island is in.
 */
export function backMove(screen: Screen): Move | null {
  if (screen.name === 'race' || screen.name === 'free') return 'pause';
  if (screen.name === 'paused') return 'resume';
  if (screen.name === 'results' || screen.name === 'favourites') return 'quit';
  if (screen.name === 'loading' && screen.then === 'race') return 'quit';
  if (screen.name === 'settings' || screen.name === 'controls' || screen.name === 'single' || screen.name === 'raceSetup') return 'back';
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

/**
 * The choices on a screen's card, in order; none while driving or loading, nor on the favourites, the settings, the
 * controls, the Single player card or the Race card (those cards list their own rows: `cardRows`).
 *
 * @param starred whether the island shown is a favourite: the star on the pause and results cards is filled
 */
export function menuFor(screen: Screen, starred = false): Choice[] {
  const star: Choice = { label: starred ? '★ Favourite' : '☆ Favourite', move: 'star' };
  switch (screen.name) {
    case 'title':
      return [
        { label: 'Single player', move: 'single' },
        { label: 'Favourites', move: 'favourites' },
        { label: 'Settings', move: 'settings' },
        { label: 'New island', move: 'newTrack' },
      ];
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
  setting: Extract<SettingRow, 'racers' | 'skill'> | null;
}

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

/** The Race card's rows, in order (M7.7a): the Racers and Skill settings with their values, Start, Back. */
export function raceSetupCard(settings: Settings): SingleRow[] {
  const setting = (row: 'racers' | 'skill'): SingleRow => {
    const view = settingRow(settings, row);
    return { label: view.label, mode: false, note: view.value, move: null, setting: row };
  };
  return [setting('racers'), setting('skill'), choiceRow('Start', '', 'racers'), choiceRow('Back', '', 'back')];
}

/** The rows of a card that lists its own (the Single player card and the Race card); null for any other screen. */
export function cardRows(screen: Screen, settings: Settings): SingleRow[] | null {
  if (screen.name === 'single') return singleCard(settings);
  if (screen.name === 'raceSetup') return raceSetupCard(settings);
  return null;
}

/** The row a card opens on: the Race card on Start (M7.7a), so Enter twice from the Single player card races; any other on its first. */
export function firstChoice(screen: Screen): number {
  return screen.name === 'raceSetup' ? 2 : 0;
}

/** How a race against the racers is set up (M7.5a): how many, how well they drive, and your place on the grid (0 the front). */
export interface RaceSetup {
  racers: number;
  skill: Skill;
  yourSlot: number;
  /** Your kart driven by a racer of this skill (`standin=`, M7.6, for tests); only in the race the address opens. */
  standIn?: Skill;
}

/**
 * The setup of the race against the racers a move leads to (M7.5a), or null when it leads off such a race. Start on the
 * Race card (M7.7a) starts a new one: the racers and skill set, and your place drawn by the page among all the karts
 * (`draw(karts)`, a slot from 0; the simulation never draws a number). Every other move on such a race keeps the race's
 * own, so Restart and Race again keep its racers, skill and place even when the settings were changed on its pause card:
 * those are for the next race from the Race card. A move the screen does not allow changes nothing.
 */
export function setupAfter(
  m: Move,
  before: Screen,
  current: RaceSetup | null,
  wanted: Pick<Settings, 'racers' | 'skill'>,
  draw: (karts: number) => number,
): RaceSetup | null {
  const next = move(before, m);
  if (!next) return current;
  if (!againstRacers(next)) return null;
  if (m === 'racers') return { racers: wanted.racers, skill: wanted.skill, yourSlot: draw(wanted.racers + 1) };
  return current;
}
