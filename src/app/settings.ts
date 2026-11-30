import type { ChaseConfig, SettingsConfig, SoundConfig, WorldConfig } from '../config';
import { config } from '../config';
import { formatClock, lightName } from '../debug/trackLab/format';
import type { QualityLevel } from '../render/quality';

/**
 * The player's settings (M6.6a), pure: the record kept in `localStorage`, the settings card's rows and what each
 * change makes, and what the settings do to the sound, the chase camera and the time of day. **Drawing and sound
 * only**: nothing here reaches the simulation or the generator, so ghosts, seeds and the bot never change.
 */

/** How far behind the car the chase camera stands (Tane, 2026-12-01: three steps, the middle today's camera). */
export type CameraDistance = 'near' | 'middle' | 'far';

export interface Settings {
  /** How much the page draws (`render/quality.ts`). */
  quality: QualityLevel;
  /** The music's and the effects' volumes, in whole percents of today's balance (`config.sound`), 0 to 100. */
  music: number;
  effects: number;
  /** Everything silent (M). */
  muted: boolean;
  /** The time of day on every island, in hours, or null for the one each seed chooses. */
  time: number | null;
  camera: CameraDistance;
}

export const DEFAULT_SETTINGS: Readonly<Settings> = { quality: 'high', music: 100, effects: 100, muted: false, time: null, camera: 'middle' };

/** Where the settings are kept, as JSON. */
export const SETTINGS_KEY = 'seedCircuit.settings';
/** Where the quality level was kept before M6.6; read while there is no record yet. */
export const OLD_QUALITY_KEY = 'seedCircuit.quality';

const CAMERAS: readonly CameraDistance[] = ['near', 'middle', 'far'];

type Storing = Pick<Storage, 'getItem' | 'setItem'> | null;

/**
 * The settings kept in a `localStorage`-like storage. Each field is read on its own: one that cannot be read, or lies
 * out of its range, gets its default and the rest are kept. With no record yet, the quality level kept before M6.6 is
 * used. A storage the browser refused reads as the defaults.
 */
export function readSettings(storage: Storing, world: Pick<WorldConfig, 'sky'> = config.world): Settings {
  let text: string | null = null;
  let oldQuality: string | null = null;
  try {
    text = storage?.getItem(SETTINGS_KEY) ?? null;
    if (text === null) oldQuality = storage?.getItem(OLD_QUALITY_KEY) ?? null;
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
  if (text === null) return { ...DEFAULT_SETTINGS, quality: oldQuality === 'low' ? 'low' : 'high' };
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    return { ...DEFAULT_SETTINGS };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return { ...DEFAULT_SETTINGS };
  const r = parsed as Record<string, unknown>;
  const [earliest, latest] = world.sky.hours;
  const volume = (value: unknown, fallback: number): number =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100 ? Math.round(value) : fallback;
  return {
    quality: r.quality === 'high' || r.quality === 'low' ? r.quality : DEFAULT_SETTINGS.quality,
    music: volume(r.music, DEFAULT_SETTINGS.music),
    effects: volume(r.effects, DEFAULT_SETTINGS.effects),
    muted: typeof r.muted === 'boolean' ? r.muted : DEFAULT_SETTINGS.muted,
    time: typeof r.time === 'number' && Number.isFinite(r.time) && r.time >= earliest && r.time <= latest ? r.time : null,
    camera: CAMERAS.includes(r.camera as CameraDistance) ? (r.camera as CameraDistance) : DEFAULT_SETTINGS.camera,
  };
}

/** Keeps the settings; false when the browser refused (they then last until the page is closed). */
export function writeSettings(storage: Storing, settings: Settings): boolean {
  if (!storage) return false;
  try {
    storage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    return true;
  } catch {
    return false;
  }
}

/** One row of the settings card. */
export type SettingRow = 'quality' | 'music' | 'effects' | 'sound' | 'time' | 'camera' | 'controls' | 'back';

export interface SettingRowView {
  row: SettingRow;
  label: string;
  /** The setting's value as the card says it; empty for Controls and Back. */
  value: string;
  /** Whether left and right change it. */
  changes: boolean;
}

const CAMERA_NAMES: Record<CameraDistance, string> = { near: 'Near', middle: 'Middle', far: 'Far' };

/** The settings card's rows, in order: each setting with its value, then Controls and Back. */
export function settingRows(settings: Settings): SettingRowView[] {
  const setting = (row: SettingRow, label: string, value: string): SettingRowView => ({ row, label, value, changes: true });
  return [
    setting('quality', 'Quality', settings.quality === 'high' ? 'High' : 'Low'),
    setting('music', 'Music', `${settings.music}%`),
    setting('effects', 'Effects', `${settings.effects}%`),
    setting('sound', 'Sound', settings.muted ? 'Muted' : 'On'),
    setting('time', 'Time of day', settings.time === null ? 'Seed’s own' : `${formatClock(settings.time)} · ${lightName(settings.time)}`),
    setting('camera', 'Camera', CAMERA_NAMES[settings.camera]),
    { row: 'controls', label: 'Controls', value: '', changes: false },
    { row: 'back', label: 'Back', value: '', changes: false },
  ];
}

/**
 * The settings after one step on a row (1 right, -1 left): a volume by `volumeStep`, held to 0 and 100; the quality
 * and the sound flipped; the time of day by `timeStep` through the hours seeds pick from, the seed's own before the
 * earliest, held at the ends; the camera nearer or farther, held at the ends. Controls and Back change nothing. The
 * record given is never changed.
 */
export function changeSetting(
  settings: Settings,
  row: SettingRow,
  step: 1 | -1,
  cfg: { settings: SettingsConfig; world: Pick<WorldConfig, 'sky'> } = config,
): Settings {
  const { volumeStep, timeStep } = cfg.settings;
  switch (row) {
    case 'quality':
      return { ...settings, quality: settings.quality === 'high' ? 'low' : 'high' };
    case 'sound':
      return { ...settings, muted: !settings.muted };
    case 'music':
    case 'effects': {
      const now = settings[row];
      const next = step > 0 ? (Math.floor(now / volumeStep) + 1) * volumeStep : (Math.ceil(now / volumeStep) - 1) * volumeStep;
      return { ...settings, [row]: Math.min(100, Math.max(0, next)) };
    }
    case 'time': {
      const [earliest, latest] = cfg.world.sky.hours;
      const now = settings.time;
      if (now === null) return step > 0 ? { ...settings, time: earliest } : settings;
      // In steps from the earliest; a time between them goes to the step either side (a tiny margin for sums).
      const steps = (now - earliest) / timeStep;
      const k = step > 0 ? Math.floor(steps + 1e-9) + 1 : Math.ceil(steps - 1e-9) - 1;
      if (k < 0) return { ...settings, time: null };
      return { ...settings, time: Math.min(latest, earliest + k * timeStep) };
    }
    case 'camera': {
      const k = Math.min(CAMERAS.length - 1, Math.max(0, CAMERAS.indexOf(settings.camera) + step));
      return { ...settings, camera: CAMERAS[k]! };
    }
    case 'controls':
    case 'back':
      return settings;
  }
}

/** The sound's volumes with the settings: everything (0 when muted), the effects and the music, at full today's balance. */
export function soundLevels(sound: Pick<SoundConfig, 'master' | 'effects' | 'music'>, settings: Settings): { master: number; effects: number; music: number } {
  return {
    master: settings.muted ? 0 : sound.master,
    effects: (sound.effects * settings.effects) / 100,
    music: (sound.music * settings.music) / 100,
  };
}

/** The chase camera at the distance set: its distance behind the car and its height scaled, the rest as given. */
export function chaseFor(chase: ChaseConfig, settings: Settings, cfg: SettingsConfig = config.settings): ChaseConfig {
  const scale = cfg.camera[settings.camera];
  if (scale === 1) return chase;
  return { ...chase, back: chase.back * scale, height: chase.height * scale };
}

/** How far behind the car the chase camera stands at its farthest setting: how far round a tunnel's room must reach. */
export function farthestBack(chase: ChaseConfig, cfg: SettingsConfig = config.settings): number {
  return chase.back * Math.max(...CAMERAS.map((c) => cfg.camera[c]));
}

/** The time of day an island opens at: the address's (a shared link), else the setting's, else the seed's own. */
export function timeFor(addressTime: number | null, settings: Settings, seedHour: number): number {
  return addressTime ?? settings.time ?? seedHour;
}

/** One row of the controls card: what it does, its keys and its controller buttons. */
export interface Control {
  action: string;
  keys: string;
  pad: string;
}

/** The controls card (M6.6): the brief's controls table, then the page's own keys. Shown only; nothing can be changed. */
export const CONTROLS: readonly Control[] = [
  { action: 'Accelerate', keys: 'W or Up', pad: 'Right trigger' },
  { action: 'Brake and reverse', keys: 'S or Down', pad: 'Left trigger' },
  { action: 'Steer', keys: 'A and D, or Left and Right', pad: 'Left stick' },
  { action: 'Drift', keys: 'Space or Shift (hold)', pad: 'Right bumper (hold)' },
  { action: 'Back to the last checkpoint', keys: 'R', pad: 'Back / View' },
  { action: 'Change camera', keys: 'C', pad: 'Y' },
  { action: 'Pause', keys: 'Esc', pad: 'Start / Menu' },
  { action: 'Show or hide the ghost', keys: 'G', pad: 'X' },
  { action: 'Menus', keys: 'Up, Down, Enter, Esc', pad: 'D-pad or stick, A, B' },
  { action: 'Mute', keys: 'M', pad: '' },
  { action: 'Quality', keys: 'Q', pad: '' },
  { action: 'New island', keys: 'N', pad: '' },
  { action: 'Tune the car', keys: 'T', pad: '' },
  { action: 'Frame times', keys: 'F', pad: '' },
  { action: 'The track lab', keys: 'L', pad: '' },
];
