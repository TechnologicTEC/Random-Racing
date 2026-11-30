import { describe, expect, it } from 'vitest';
import { config } from '../config';
import { hashHandling } from '../sim/record';
import settingsSource from './settings.ts?raw';
import {
  CONTROLS,
  DEFAULT_SETTINGS,
  OLD_QUALITY_KEY,
  SETTINGS_KEY,
  changeSetting,
  chaseFor,
  farthestBack,
  readSettings,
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
const changed: Settings = { quality: 'low', music: 30, effects: 70, muted: true, time: 18.5, camera: 'far' };

describe('the settings record (M6.6a)', () => {
  it('starts at High, both volumes full, not muted, the seed’s own time and the middle camera', () => {
    expect(DEFAULT_SETTINGS).toEqual({ quality: 'high', music: 100, effects: 100, muted: false, time: null, camera: 'middle' });
    expect(readSettings(memory())).toEqual(DEFAULT_SETTINGS);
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
    const bad = { ...changed, quality: 'ultra', music: 140, effects: -5, muted: 'yes', time: 3, camera: 'miles' };
    expect(readSettings(memory({ [SETTINGS_KEY]: JSON.stringify(bad) }))).toEqual(DEFAULT_SETTINGS);
    const one = { ...changed, music: 'loud' };
    expect(readSettings(memory({ [SETTINGS_KEY]: JSON.stringify(one) }))).toEqual({ ...changed, music: 100 });
    // A volume between the steps is rounded to a whole percent; a time between them is kept.
    const between = { ...changed, music: 33.4, time: 13.1 };
    expect(readSettings(memory({ [SETTINGS_KEY]: JSON.stringify(between) }))).toMatchObject({ music: 33, time: 13.1 });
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
    expect(rows.map((r) => r.row)).toEqual(['quality', 'music', 'effects', 'sound', 'time', 'camera', 'controls', 'back']);
    expect(rows.map((r) => r.value)).toEqual(['High', '100%', '100%', 'On', 'Seed’s own', 'Middle', '', '']);
    expect(rows.filter((r) => r.changes).map((r) => r.row)).toEqual(['quality', 'music', 'effects', 'sound', 'time', 'camera']);
    expect(settingRows(changed).map((r) => r.value)).toEqual(['Low', '30%', '70%', 'Muted', '18:30 · afternoon light', 'Far', '', '']);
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

  it('steps the time of day by half an hour from the seed’s own through the day, held at the ends', () => {
    let s: Settings = DEFAULT_SETTINGS;
    const seen: Array<number | null> = [s.time];
    for (let k = 0; k < 40; k++) {
      s = changeSetting(s, 'time', 1);
      seen.push(s.time);
    }
    const day = Array.from({ length: (latest - earliest) / config.settings.timeStep + 1 }, (_, k) => earliest + k * config.settings.timeStep);
    expect(seen.slice(0, day.length + 1)).toEqual([null, ...day]);
    expect(s.time).toBe(latest);
    for (let k = 0; k < 40; k++) s = changeSetting(s, 'time', -1);
    expect(s.time).toBeNull();
    expect(changeSetting({ ...DEFAULT_SETTINGS, time: earliest }, 'time', -1).time).toBeNull();
    // A time the slider left between the steps goes to the step either side.
    expect(changeSetting({ ...DEFAULT_SETTINGS, time: 13.1 }, 'time', 1).time).toBe(13.5);
    expect(changeSetting({ ...DEFAULT_SETTINGS, time: 13.1 }, 'time', -1).time).toBe(13);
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
    expect(timeFor(9, { ...DEFAULT_SETTINGS, time: 18 }, 12)).toBe(9);
    expect(timeFor(null, { ...DEFAULT_SETTINGS, time: 18 }, 12)).toBe(18);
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
    for (const control of CONTROLS) expect(control.keys.length + control.pad.length).toBeGreaterThan(0);
  });
});
