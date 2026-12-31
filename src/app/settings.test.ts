import { describe, expect, it } from 'vitest';
import { config } from '../config';
import { hashHandling } from '../sim/record';
import settingsSource from './settings.ts?raw';
import {
  CONTROLS,
  controlsFor,
  DEFAULT_SETTINGS,
  OLD_QUALITY_KEY,
  SETTINGS_KEY,
  changeSetting,
  chaseFor,
  farthestBack,
  nextPeriod,
  readSettings,
  setName,
  settingRows,
  soundLevels,
  timeFor,
  writeSettings,
  type Settings,
} from './settings';

/** A `localStorage` stand-in. */
function memory(entries: Record<string, string> = {}): Pick<Storage, 'getItem' | 'setItem'> & { entries: Record<string, string> } {
  return {
    entries,
    getItem: (key) => entries[key] ?? null,
    setItem: (key, value) => {
      entries[key] = value;
    },
  };
}

/** A storage the browser refused: every call throws. */
const refused: Pick<Storage, 'getItem' | 'setItem'> = {
  getItem: () => {
    throw new Error('refused');
  },
  setItem: () => {
    throw new Error('refused');
  },
};

const [earliest, latest] = config.world.sky.hours;
const changed: Settings = { quality: 'low', music: 30, effects: 70, muted: true, time: 'sunset', camera: 'far', racers: 3, skill: 'hard', items: false, name: 'Tane' };

describe('the settings record (M6.6a)', () => {
  it('starts at High, both volumes full, not muted, the seed’s own time, the middle camera, 7 racers at Normal, with items', () => {
    expect(DEFAULT_SETTINGS).toEqual({ quality: 'high', music: 100, effects: 100, muted: false, time: null, camera: 'middle', racers: 7, skill: 'normal', items: true, name: '' });
    expect(readSettings(memory())).toEqual(DEFAULT_SETTINGS);
  });

  it('reads a record kept before M8 with no name, keeping everything else, so the name is asked for on first use (M8.7a)', () => {
    const { name: _name, ...before } = changed;
    expect(readSettings(memory({ [SETTINGS_KEY]: JSON.stringify(before) }))).toEqual({ ...before, name: '' });
  });

  it('reads a kept name as the room shows it: cleaned and cut to 12 characters; anything but text as no name (M8.7a)', () => {
    const read = (name: unknown) => readSettings(memory({ [SETTINGS_KEY]: JSON.stringify({ ...changed, name }) })).name;
    expect(read('Tane')).toBe('Tane');
    expect(read('  Tane <3  ')).toBe('Tane 3');
    expect(read('Alexandra-Jones')).toBe('Alexandra-Jo');
    expect(read('Zoë')).toBe('Zoë');
    for (const name of [7, null, true, ['Tane'], '   ']) expect(read(name), String(name)).toBe('');
  });

  it('keeps a typed name cleaned as the room shows it, never changing the record given (M8.7a)', () => {
    expect(setName(DEFAULT_SETTINGS, '  Sam  ')).toEqual({ ...DEFAULT_SETTINGS, name: 'Sam' });
    expect(setName(changed, 'a very long name indeed').name).toBe('a very long');
    expect(setName(changed, '!!!').name).toBe('');
    expect(changed.name).toBe('Tane');
    expect(DEFAULT_SETTINGS.name).toBe('');
  });

  it('reads a record kept before the racers (M7.5a) as 7 racers at Normal, keeping everything else in it', () => {
    const { racers: _racers, skill: _skill, ...before } = changed;
    expect(readSettings(memory({ [SETTINGS_KEY]: JSON.stringify(before) }))).toEqual({ ...before, racers: 7, skill: 'normal' });
  });

  it('reads racers that are not a whole number from 1 to 7, or a skill it does not know, as 7 and Normal', () => {
    for (const racers of [0, 8, -1, 2.5, '3', null]) {
      expect(readSettings(memory({ [SETTINGS_KEY]: JSON.stringify({ ...changed, racers }) })).racers, String(racers)).toBe(7);
    }
    for (const racers of [1, 4, 7]) expect(readSettings(memory({ [SETTINGS_KEY]: JSON.stringify({ ...changed, racers }) })).racers).toBe(racers);
    for (const skill of ['expert', '', 3, null]) {
      expect(readSettings(memory({ [SETTINGS_KEY]: JSON.stringify({ ...changed, skill }) })).skill, String(skill)).toBe('normal');
    }
    for (const skill of ['easy', 'normal', 'hard'] as const) expect(readSettings(memory({ [SETTINGS_KEY]: JSON.stringify({ ...changed, skill }) })).skill).toBe(skill);
  });

  it('reads a record kept before the items (M9.7), or with anything but on or off for them, as On, keeping everything else', () => {
    const { items: _items, ...before } = changed;
    expect(readSettings(memory({ [SETTINGS_KEY]: JSON.stringify(before) }))).toEqual({ ...before, items: true });
    const read = (items: unknown) => readSettings(memory({ [SETTINGS_KEY]: JSON.stringify({ ...changed, items }) })).items;
    for (const items of ['off', 0, null, 'false', []]) expect(read(items), String(items)).toBe(true);
    expect(read(false)).toBe(false);
    expect(read(true)).toBe(true);
  });

  it('reads back what was written', () => {
    const storage = memory();
    expect(writeSettings(storage, changed)).toBe(true);
    expect(JSON.parse(storage.entries[SETTINGS_KEY]!)).toEqual(changed);
    expect(readSettings(storage)).toEqual(changed);
  });

  it('reads text that is not a record as the defaults', () => {
    expect(readSettings(memory({ [SETTINGS_KEY]: 'not json' }))).toEqual(DEFAULT_SETTINGS);
    expect(readSettings(memory({ [SETTINGS_KEY]: '[1, 2]' }))).toEqual(DEFAULT_SETTINGS);
    expect(readSettings(memory({ [SETTINGS_KEY]: 'null' }))).toEqual(DEFAULT_SETTINGS);
  });

  it('puts back the default of a field it cannot read and keeps the others', () => {
    const bad = { ...changed, quality: 'ultra', music: 140, effects: -5, muted: 'yes', time: 'noonish', camera: 'miles', racers: 12, skill: 'wild', items: 'maybe', name: 12 };
    expect(readSettings(memory({ [SETTINGS_KEY]: JSON.stringify(bad) }))).toEqual(DEFAULT_SETTINGS);
    const one = { ...changed, music: 'loud' };
    expect(readSettings(memory({ [SETTINGS_KEY]: JSON.stringify(one) }))).toEqual({ ...changed, music: 100 });
    // A volume between the steps is rounded to a whole percent.
    const between = { ...changed, music: 33.4 };
    expect(readSettings(memory({ [SETTINGS_KEY]: JSON.stringify(between) }))).toMatchObject({ music: 33 });
  });

  it('reads a time kept in hours (M6.6b) as the nearest period (M6.6c), and one out of the day as the seed’s own', () => {
    const read = (time: unknown) => readSettings(memory({ [SETTINGS_KEY]: JSON.stringify({ ...changed, time }) })).time;
    expect(read(7.5)).toBe('dawn');
    expect(read(8.5)).toBe('morning');
    expect(read(15)).toBe('midday');
    expect(read(18.5)).toBe('sunset');
    expect(read(3)).toBeNull();
    expect(read(null)).toBeNull();
    for (const period of ['dawn', 'morning', 'midday', 'sunset'] as const) expect(read(period)).toBe(period);
  });

  it('keeps a quality chosen before M6.6, when there is no record yet', () => {
    expect(readSettings(memory({ [OLD_QUALITY_KEY]: 'low' })).quality).toBe('low');
    // Once there is a record, it is the one read.
    const both = memory({ [OLD_QUALITY_KEY]: 'low', [SETTINGS_KEY]: JSON.stringify(DEFAULT_SETTINGS) });
    expect(readSettings(both).quality).toBe('high');
  });

  it('reads a refused storage as the defaults and says the write was not kept', () => {
    expect(readSettings(refused)).toEqual(DEFAULT_SETTINGS);
    expect(readSettings(null)).toEqual(DEFAULT_SETTINGS);
    expect(writeSettings(refused, changed)).toBe(false);
    expect(writeSettings(null, changed)).toBe(false);
  });
});

describe('the settings card’s rows (M6.6a)', () => {
  it('lists the settings in order, each with its value, then Controls and Back', () => {
    const rows = settingRows(DEFAULT_SETTINGS);
    expect(rows.map((r) => r.row)).toEqual(['quality', 'music', 'effects', 'sound', 'time', 'camera', 'racers', 'skill', 'items', 'controls', 'back']);
    expect(rows.map((r) => r.label)).toEqual(['Quality', 'Music', 'Effects', 'Sound', 'Time of day', 'Camera', 'Racers', 'Skill', 'Items', 'Controls', 'Back']);
    expect(rows.map((r) => r.value)).toEqual(['High', '100%', '100%', 'On', 'Seed’s own', 'Middle', '7', 'Normal', 'On', '', '']);
    expect(rows.filter((r) => r.changes).map((r) => r.row)).toEqual(['quality', 'music', 'effects', 'sound', 'time', 'camera', 'racers', 'skill', 'items']);
    expect(settingRows(changed).map((r) => r.value)).toEqual(['Low', '30%', '70%', 'Muted', 'Sunset', 'Far', '3', 'Hard', 'Off', '', '']);
  });

  it('moves the racers one at a time from 1 to 7, held at the ends (M7.5a)', () => {
    expect(changeSetting(DEFAULT_SETTINGS, 'racers', 1).racers).toBe(7);
    expect(changeSetting(DEFAULT_SETTINGS, 'racers', -1).racers).toBe(6);
    expect(changeSetting({ ...DEFAULT_SETTINGS, racers: 1 }, 'racers', -1).racers).toBe(1);
    expect(changeSetting({ ...DEFAULT_SETTINGS, racers: 1 }, 'racers', 1).racers).toBe(2);
    let s: Settings = DEFAULT_SETTINGS;
    for (let k = 0; k < 10; k++) s = changeSetting(s, 'racers', -1);
    expect(s.racers).toBe(1);
  });

  it('steps the skill through Easy, Normal and Hard, held at the ends (M7.5a)', () => {
    expect(changeSetting(DEFAULT_SETTINGS, 'skill', 1).skill).toBe('hard');
    expect(changeSetting(DEFAULT_SETTINGS, 'skill', -1).skill).toBe('easy');
    expect(changeSetting({ ...DEFAULT_SETTINGS, skill: 'hard' }, 'skill', 1).skill).toBe('hard');
    expect(changeSetting({ ...DEFAULT_SETTINGS, skill: 'easy' }, 'skill', -1).skill).toBe('easy');
    expect(settingRows({ ...DEFAULT_SETTINGS, skill: 'easy' })[7]!.value).toBe('Easy');
  });

  it('turns the items on and off, either way (M9.7)', () => {
    for (const step of [1, -1] as const) {
      expect(changeSetting(DEFAULT_SETTINGS, 'items', step)).toEqual({ ...DEFAULT_SETTINGS, items: false });
      expect(changeSetting(changed, 'items', step)).toEqual({ ...changed, items: true });
    }
  });

  it('flips the quality and the sound either way', () => {
    for (const step of [1, -1] as const) {
      expect(changeSetting(DEFAULT_SETTINGS, 'quality', step).quality).toBe('low');
      expect(changeSetting(changed, 'quality', step).quality).toBe('high');
      expect(changeSetting(DEFAULT_SETTINGS, 'sound', step).muted).toBe(true);
      expect(changeSetting(changed, 'sound', step).muted).toBe(false);
    }
  });

  it('moves a volume by 10%, held to 0 and 100', () => {
    expect(changeSetting(DEFAULT_SETTINGS, 'music', -1).music).toBe(90);
    expect(changeSetting(DEFAULT_SETTINGS, 'music', 1).music).toBe(100);
    expect(changeSetting({ ...DEFAULT_SETTINGS, effects: 0 }, 'effects', -1).effects).toBe(0);
    expect(changeSetting({ ...DEFAULT_SETTINGS, effects: 0 }, 'effects', 1).effects).toBe(10);
    // From between the steps to the next step.
    expect(changeSetting({ ...DEFAULT_SETTINGS, music: 33 }, 'music', 1).music).toBe(40);
    expect(changeSetting({ ...DEFAULT_SETTINGS, music: 33 }, 'music', -1).music).toBe(30);
  });

  it('steps the time of day through the seed’s own and four periods (Tane, M6.6c), held at the ends', () => {
    let s: Settings = DEFAULT_SETTINGS;
    const seen: Array<string | null> = [s.time];
    for (let k = 0; k < 6; k++) {
      s = changeSetting(s, 'time', 1);
      seen.push(s.time);
    }
    expect(seen).toEqual([null, 'dawn', 'morning', 'midday', 'sunset', 'sunset', 'sunset']);
    for (let k = 0; k < 6; k++) s = changeSetting(s, 'time', -1);
    expect(s.time).toBeNull();
    expect(settingRows({ ...DEFAULT_SETTINGS, time: 'dawn' })[4]!.value).toBe('Dawn');
    expect(settingRows({ ...DEFAULT_SETTINGS, time: 'morning' })[4]!.value).toBe('Morning');
    expect(settingRows({ ...DEFAULT_SETTINGS, time: 'midday' })[4]!.value).toBe('Midday');
  });

  it('puts the periods at Tane’s hours, all within the hours seeds pick from', () => {
    expect(config.settings.periods).toEqual({ dawn: 7, morning: 9, midday: 13, sunset: 19.25 });
    for (const hour of Object.values(config.settings.periods)) {
      expect(hour).toBeGreaterThanOrEqual(earliest);
      expect(hour).toBeLessThanOrEqual(latest);
    }
  });

  it('steps the title’s time button round: the seed’s own, the periods, then the seed’s own again', () => {
    const seen: Array<string | null> = [];
    let time: Settings['time'] = null;
    for (let k = 0; k < 6; k++) {
      time = nextPeriod(time);
      seen.push(time);
    }
    expect(seen).toEqual(['dawn', 'morning', 'midday', 'sunset', null, 'dawn']);
  });

  it('moves the camera between Near, Middle and Far, held at the ends', () => {
    expect(changeSetting(DEFAULT_SETTINGS, 'camera', 1).camera).toBe('far');
    expect(changeSetting(DEFAULT_SETTINGS, 'camera', -1).camera).toBe('near');
    expect(changeSetting({ ...DEFAULT_SETTINGS, camera: 'far' }, 'camera', 1).camera).toBe('far');
    expect(changeSetting({ ...DEFAULT_SETTINGS, camera: 'near' }, 'camera', -1).camera).toBe('near');
  });

  it('changes nothing on Controls and Back, and never the record given', () => {
    const before = structuredClone(changed);
    expect(changeSetting(changed, 'controls', 1)).toEqual(changed);
    expect(changeSetting(changed, 'back', -1)).toEqual(changed);
    for (const row of settingRows(changed)) changeSetting(changed, row.row, 1);
    expect(changed).toEqual(before);
  });
});

describe('what the settings change (M6.6a)', () => {
  it('leaves today’s balance at full volume, mutes with a master of 0, and scales each volume', () => {
    expect(soundLevels(config.sound, DEFAULT_SETTINGS)).toEqual({ master: config.sound.master, effects: config.sound.effects, music: config.sound.music });
    expect(soundLevels(config.sound, { ...DEFAULT_SETTINGS, muted: true }).master).toBe(0);
    const half = soundLevels(config.sound, { ...DEFAULT_SETTINGS, music: 50, effects: 0 });
    expect(half.music).toBeCloseTo(config.sound.music / 2, 12);
    expect(half.effects).toBe(0);
  });

  it('keeps today’s chase camera in the middle and moves only its distance and height', () => {
    const chase = config.camera.chase;
    expect(chaseFor(chase, DEFAULT_SETTINGS)).toEqual(chase);
    for (const camera of ['near', 'far'] as const) {
      const scale = config.settings.camera[camera];
      const made = chaseFor(chase, { ...DEFAULT_SETTINGS, camera });
      expect(made.back).toBeCloseTo(chase.back * scale, 12);
      expect(made.height).toBeCloseTo(chase.height * scale, 12);
      expect({ ...made, back: chase.back, height: chase.height }).toEqual(chase);
    }
    expect(config.settings.camera.near).toBeLessThan(1);
    expect(config.settings.camera.far).toBeGreaterThan(1);
    expect(farthestBack(chase)).toBeCloseTo(chase.back * config.settings.camera.far, 12);
  });

  it('opens at the address’s time, else the setting’s, else the seed’s', () => {
    expect(timeFor(9, { ...DEFAULT_SETTINGS, time: 'sunset' }, 12)).toBe(9);
    expect(timeFor(null, { ...DEFAULT_SETTINGS, time: 'sunset' }, 12)).toBe(19.25);
    expect(timeFor(null, { ...DEFAULT_SETTINGS, time: 'dawn' }, 12)).toBe(7);
    expect(timeFor(null, DEFAULT_SETTINGS, 12)).toBe(12);
  });

  it('never touches the simulation: the handling’s fingerprint is the same with every setting changed', () => {
    const before = hashHandling(config);
    for (const camera of ['near', 'middle', 'far'] as const) {
      const s = { ...changed, camera };
      const applied = { ...config, camera: { ...config.camera, chase: chaseFor(config.camera.chase, s) } };
      expect(hashHandling(applied)).toBe(before);
    }
    // Nothing from the simulation or the generator is used but types.
    const imports = [...settingsSource.matchAll(/^import\s+(type\s+)?[^;]*from\s+'([^']+)'/gm)];
    for (const [, typeOnly, from] of imports) if (/\/(sim|gen)\//.test(from!)) expect(typeOnly).toBe('type ');
  });

  it('lists every control of the brief’s table, by key and by button', () => {
    const actions = CONTROLS.map((c) => c.action);
    for (const action of ['Accelerate', 'Brake and reverse', 'Steer', 'Drift', 'Back to the last checkpoint', 'Change camera', 'Pause']) expect(actions).toContain(action);
    expect(CONTROLS.find((c) => c.action === 'Drift')).toMatchObject({ keys: 'Space or Shift (hold)', pad: 'Right bumper (hold)' });
    // M9.7: a player's too, and said to be for races, since nothing is held in the time trial or free driving.
    expect(controlsFor(false).find((c) => c.keys === 'E')).toEqual({ action: 'Use an item (races only)', keys: 'E', pad: 'Left bumper' });
    for (const control of CONTROLS) expect(control.keys.length + control.pad.length).toBeGreaterThan(0);
  });

  it('names the tuning panel, the frame times and the lab only in developer mode (Tane after M6.6b)', () => {
    const devOnly = ['Tune the car', 'Frame times', 'The track lab'];
    expect(controlsFor(true)).toEqual(CONTROLS);
    const players = controlsFor(false).map((c) => c.action);
    for (const action of devOnly) {
      expect(CONTROLS.map((c) => c.action)).toContain(action);
      expect(players).not.toContain(action);
    }
    expect(players).toHaveLength(CONTROLS.length - devOnly.length);
    for (const keys of ['T', 'F', 'L']) expect(controlsFor(false).map((c) => c.keys)).not.toContain(keys);
  });
});
