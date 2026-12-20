import { describe, expect, it } from 'vitest';
import { DEFAULT_SETTINGS, type Settings } from './settings';
import {
  againstRacers,
  backMove,
  cameraFree,
  cardRows,
  choiceAfter,
  firstChoice,
  menuFor,
  MOVES,
  move,
  raceSetupCard,
  setupAfter,
  singleCard,
  steps,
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

/**
 * Every move from every screen (M4.4): what it leads to, null where it is not allowed. A move left out of a screen's
 * row is not allowed there.
 */
const TABLE: Array<[string, Screen, Partial<Record<Move, Screen>>]> = [
  // M7.5a: the title offers Single player (Multiplayer joins it in M8); the time trial and free driving are on its card.
  ['the title', TITLE, { single: SINGLE, favourites: FAVOURITES, settings: settingsFrom('title'), newTrack: LOADING, enterSeed: LOADING }],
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
      ['back', 'controls', 'enterSeed', 'favourites', 'finished', 'freeDrive', 'loaded', 'newTrack', 'pause', 'quit', 'raceSeed', 'raceSetup', 'racers', 'restart', 'resume', 'settings', 'single', 'star', 'start'].sort(),
    );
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
  });

  it('offers only moves the screen allows', () => {
    for (const [, screen] of TABLE) for (const choice of menuFor(screen)) expect(move(screen, choice.move), choice.label).not.toBeNull();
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
  it('offers the Racers and Skill settings with their values, Start and Back', () => {
    const card = raceSetupCard(DEFAULT_SETTINGS);
    expect(card.map((row) => row.label)).toEqual(['Racers', 'Skill', 'Start', 'Back']);
    expect(card.map((row) => row.move)).toEqual([null, null, 'racers', 'back']);
    expect(card.map((row) => row.setting)).toEqual(['racers', 'skill', null, null]);
    expect(card.map((row) => row.mode)).toEqual([false, false, false, false]);
    expect(card[0]!.note).toBe('7');
    expect(card[1]!.note).toBe('Normal');
    const changed: Settings = { ...DEFAULT_SETTINGS, racers: 2, skill: 'hard' };
    expect(raceSetupCard(changed)[0]!.note).toBe('2');
    expect(raceSetupCard(changed)[1]!.note).toBe('Hard');
  });

  it('offers only moves the card allows', () => {
    for (const row of raceSetupCard(DEFAULT_SETTINGS)) if (row.move) expect(move(RACE_SETUP, row.move), row.label).not.toBeNull();
  });

  it('opens on Start, so Enter twice from the Single player card starts a race; every other card on its first row', () => {
    expect(raceSetupCard(DEFAULT_SETTINGS)[firstChoice(RACE_SETUP)]!.label).toBe('Start');
    for (const screen of [TITLE, SINGLE, FAVOURITES, settingsFrom('title'), pausedFrom('race'), RESULTS]) expect(firstChoice(screen)).toBe(0);
  });

  it('gives the rows of the cards that list their own (the Single player and Race cards), none for the rest', () => {
    expect(cardRows(SINGLE, DEFAULT_SETTINGS)).toEqual(singleCard(DEFAULT_SETTINGS));
    expect(cardRows(RACE_SETUP, DEFAULT_SETTINGS)).toEqual(raceSetupCard(DEFAULT_SETTINGS));
    for (const screen of [TITLE, RACE, FAVOURITES, settingsFrom('title'), RESULTS]) expect(cardRows(screen, DEFAULT_SETTINGS)).toBeNull();
  });
});

describe('the setup of a race against the racers (M7.5a)', () => {
  const drawn: number[] = [];
  /** The page's draw of your place: here always the third slot, and each draw noted with the karts it drew among. */
  const draw = (karts: number): number => {
    drawn.push(karts);
    return 2;
  };
  const wanted: Pick<Settings, 'racers' | 'skill'> = { racers: 5, skill: 'easy' };
  const raced: RaceSetup = { racers: 3, skill: 'hard', yourSlot: 1 };

  it('starts a new race from the Race card with the settings and a place drawn among all the karts', () => {
    drawn.length = 0;
    expect(setupAfter('racers', RACE_SETUP, null, wanted, draw)).toEqual({ racers: 5, skill: 'easy', yourSlot: 2 });
    expect(drawn).toEqual([6]);
    // A race before it is forgotten.
    expect(setupAfter('racers', RACE_SETUP, raced, wanted, draw)).toEqual({ racers: 5, skill: 'easy', yourSlot: 2 });
    // Opening the Race card is not a race yet.
    expect(setupAfter('raceSetup', SINGLE, raced, wanted, draw)).toBeNull();
  });

  it('keeps the race’s own racers, skill and place on Restart and Race again, whatever the settings now say', () => {
    drawn.length = 0;
    expect(setupAfter('restart', RACERS, raced, wanted, draw)).toEqual(raced);
    expect(setupAfter('restart', PAUSED_RACERS, raced, wanted, draw)).toEqual(raced);
    expect(setupAfter('restart', RESULTS_RACERS, raced, wanted, draw)).toEqual(raced);
    // Through the pause, the settings opened from it (where the racers and skill may be changed), and back.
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
