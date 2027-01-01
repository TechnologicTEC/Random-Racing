import type { ChaseConfig, OnlineConfig, SettingsConfig, SoundConfig, WorldConfig } from '../config';
import { config } from '../config';
import { cleanName } from '../net/protocol';
import type { QualityLevel } from '../render/quality';
import type { Skill } from '../sim/racers';

/**
 * The player's settings (M6.6a), pure: the record kept in `localStorage`, the settings card's rows and what each
 * change makes, and what the settings do to the sound, the chase camera and the time of day. **Drawing and sound
 * only**, but for the racers, their skill (M7.5a) and the items (M9.7), which the page reads when a race against the
 * racers starts from the Race card, and your name online (M8.7a): nothing here reaches the time trial's simulation or the
 * generator, so ghosts, seeds and the bot never change.
 */

/** How far behind the car the chase camera stands (Tane, 2026-12-01: three steps, the middle today's camera). */
export type CameraDistance = 'near' | 'middle' | 'far';

/** The times of day a player may pick (Tane, M6.6c), at the hours in `config.settings.periods`. */
export type TimePeriod = 'dawn' | 'morning' | 'midday' | 'sunset';

/** The periods in the order of the day. */
export const TIME_PERIODS: readonly TimePeriod[] = ['dawn', 'morning', 'midday', 'sunset'];

const PERIOD_NAMES: Record<TimePeriod, string> = { dawn: 'Dawn', morning: 'Morning', midday: 'Midday', sunset: 'Sunset' };

/** What a time setting is called: the period's name, or the seed's own. */
export function timeName(time: TimePeriod | null): string {
  return time === null ? 'Seed’s own' : PERIOD_NAMES[time];
}

/** The title's time button (M6.6c): the next period round the day, from the last back to the seed's own. */
export function nextPeriod(time: TimePeriod | null): TimePeriod | null {
  if (time === null) return TIME_PERIODS[0]!;
  return TIME_PERIODS[TIME_PERIODS.indexOf(time) + 1] ?? null;
}

export interface Settings {
  /** How much the page draws (`render/quality.ts`). */
  quality: QualityLevel;
  /** The music's and the effects' volumes, in whole percents of today's balance (`config.sound`), 0 to 100. */
  music: number;
  effects: number;
  /** Everything silent (M). */
  muted: boolean;
  /** The time of day on every island, or null for the one each seed chooses. */
  time: TimePeriod | null;
  camera: CameraDistance;
  /** How many computer racers a race from the Single player card has, 1 to 7 (M7.5a), and how well they drive. */
  racers: number;
  skill: Skill;
  /** Whether a race against the racers, or a room you host, has item boxes (Tane, M9: on unless turned off). */
  items: boolean;
  /**
   * Your name online (M8.7a), as the room shows it (`cleanName`, up to `online.nameMax` characters); '' until one is
   * typed, when the Multiplayer card asks for it first. Typed on the Multiplayer card, not on the settings card.
   */
  name: string;
}

/** The most computer racers a race has (Tane, M7.0: 8 karts a race, counting yours). */
export const MOST_RACERS = 7;

export const DEFAULT_SETTINGS: Readonly<Settings> = {
  quality: 'high',
  music: 100,
  effects: 100,
  muted: false,
  time: null,
  camera: 'middle',
  racers: MOST_RACERS,
  skill: 'normal',
  items: true,
  name: '',
};

/** What reading and keeping the settings takes from the config. */
type SettingsReading = { settings: SettingsConfig; world: Pick<WorldConfig, 'sky'>; online: Pick<OnlineConfig, 'nameMax'> };

/** Where the settings are kept, as JSON. */
export const SETTINGS_KEY = 'seedCircuit.settings';
/** Where the quality level was kept before M6.6; read while there is no record yet. */
export const OLD_QUALITY_KEY = 'seedCircuit.quality';

const CAMERAS: readonly CameraDistance[] = ['near', 'middle', 'far'];
/** The skills in order, the easiest first. */
export const SKILLS: readonly Skill[] = ['easy', 'normal', 'hard'];
const SKILL_NAMES: Record<Skill, string> = { easy: 'Easy', normal: 'Normal', hard: 'Hard' };

/** What a skill is called on the cards. */
export function skillName(skill: Skill): string {
  return SKILL_NAMES[skill];
}

/** What the items setting is called on the cards (M9.7). */
export function itemsName(items: boolean): string {
  return items ? 'On' : 'Off';
}

type Storing = Pick<Storage, 'getItem' | 'setItem'> | null;

/**
 * The settings kept in a `localStorage`-like storage. Each field is read on its own: one that cannot be read, or lies
 * out of its range, gets its default and the rest are kept. With no record yet, the quality level kept before M6.6 is
 * used. A storage the browser refused reads as the defaults.
 */
export function readSettings(storage: Storing, cfg: SettingsReading = config): Settings {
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
  const volume = (value: unknown, fallback: number): number =>
    typeof value === 'number' && Number.isFinite(value) && value >= 0 && value <= 100 ? Math.round(value) : fallback;
  return {
    quality: r.quality === 'high' || r.quality === 'low' ? r.quality : DEFAULT_SETTINGS.quality,
    music: volume(r.music, DEFAULT_SETTINGS.music),
    effects: volume(r.effects, DEFAULT_SETTINGS.effects),
    muted: typeof r.muted === 'boolean' ? r.muted : DEFAULT_SETTINGS.muted,
    time: readTime(r.time, cfg),
    camera: CAMERAS.includes(r.camera as CameraDistance) ? (r.camera as CameraDistance) : DEFAULT_SETTINGS.camera,
    // A record kept before M7.5a has neither: 7 racers at Normal.
    racers: typeof r.racers === 'number' && Number.isInteger(r.racers) && r.racers >= 1 && r.racers <= MOST_RACERS ? r.racers : DEFAULT_SETTINGS.racers,
    skill: SKILLS.includes(r.skill as Skill) ? (r.skill as Skill) : DEFAULT_SETTINGS.skill,
    // A record kept before M9.7 has none: On.
    items: typeof r.items === 'boolean' ? r.items : DEFAULT_SETTINGS.items,
    // A record kept before M8 has none: the Multiplayer card asks for it on first use.
    name: typeof r.name === 'string' ? cleanName(r.name, cfg.online.nameMax) : DEFAULT_SETTINGS.name,
  };
}

/** The settings with a typed name kept as the room shows it (M8.7a): cleaned and cut. The record given is never changed. */
export function setName(settings: Settings, typed: string, cfg: { online: Pick<OnlineConfig, 'nameMax'> } = config): Settings {
  return { ...settings, name: cleanName(typed, cfg.online.nameMax) };
}

/**
 * A kept time of day: a period's name, or a number of hours kept before M6.6c read as the nearest period (so a time
 * chosen then carries over); anything else, or hours out of the day, the seed's own.
 */
function readTime(value: unknown, cfg: { settings: SettingsConfig; world: Pick<WorldConfig, 'sky'> }): TimePeriod | null {
  if (TIME_PERIODS.includes(value as TimePeriod)) return value as TimePeriod;
  const [earliest, latest] = cfg.world.sky.hours;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < earliest || value > latest) return null;
  let nearest: TimePeriod = TIME_PERIODS[0]!;
  for (const period of TIME_PERIODS) if (Math.abs(cfg.settings.periods[period] - value) < Math.abs(cfg.settings.periods[nearest] - value)) nearest = period;
  return nearest;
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
export type SettingRow = 'quality' | 'music' | 'effects' | 'sound' | 'time' | 'camera' | 'racers' | 'skill' | 'items' | 'controls' | 'back';

export interface SettingRowView {
  row: SettingRow;
  label: string;
  /** The setting's value as the card says it; empty for Controls and Back. */
  value: string;
  /** Whether left and right change it. */
  changes: boolean;
}

const CAMERA_NAMES: Record<CameraDistance, string> = { near: 'Near', middle: 'Middle', far: 'Far' };

/** One setting's row with its value, as the settings card and the Single player card say it. */
export function settingRow(settings: Settings, row: Exclude<SettingRow, 'controls' | 'back'>): SettingRowView {
  return settingRows(settings).find((view) => view.row === row)!;
}

/**
 * The settings card's rows, in order: each setting with its value, then Controls and Back. The racers, their skill
 * (M7.5a) and the items (M9.7) are on the Race card too; changed here, from a race's pause, they are for the next race started from
 * that card, not the one paused.
 */
export function settingRows(settings: Settings): SettingRowView[] {
  const setting = (row: SettingRow, label: string, value: string): SettingRowView => ({ row, label, value, changes: true });
  return [
    setting('quality', 'Quality', settings.quality === 'high' ? 'High' : 'Low'),
    setting('music', 'Music', `${settings.music}%`),
    setting('effects', 'Effects', `${settings.effects}%`),
    setting('sound', 'Sound', settings.muted ? 'Muted' : 'On'),
    setting('time', 'Time of day', timeName(settings.time)),
    setting('camera', 'Camera', CAMERA_NAMES[settings.camera]),
    setting('racers', 'Racers', String(settings.racers)),
    setting('skill', 'Skill', skillName(settings.skill)),
    setting('items', 'Items', itemsName(settings.items)),
    { row: 'controls', label: 'Controls', value: '', changes: false },
    { row: 'back', label: 'Back', value: '', changes: false },
  ];
}

/**
 * The settings after one step on a row (1 right, -1 left): a volume by `volumeStep`, held to 0 and 100; the quality,
 * the sound and the items flipped; the time of day through the seed's own and the periods, held at the ends; the camera nearer
 * or farther, held at the ends; the racers one more or fewer, from 1 to 7; the skill easier or harder, held at the ends.
 * Controls and Back change nothing. The record given is never changed.
 */
export function changeSetting(
  settings: Settings,
  row: SettingRow,
  step: 1 | -1,
  cfg: { settings: SettingsConfig } = config,
): Settings {
  const { volumeStep } = cfg.settings;
  switch (row) {
    case 'quality':
      return { ...settings, quality: settings.quality === 'high' ? 'low' : 'high' };
    case 'items':
      return { ...settings, items: !settings.items };
    case 'sound':
      return { ...settings, muted: !settings.muted };
    case 'music':
    case 'effects': {
      const now = settings[row];
      const next = step > 0 ? (Math.floor(now / volumeStep) + 1) * volumeStep : (Math.ceil(now / volumeStep) - 1) * volumeStep;
      return { ...settings, [row]: Math.min(100, Math.max(0, next)) };
    }
    case 'time': {
      // The seed's own first, then the periods; held at the ends.
      const order: Array<TimePeriod | null> = [null, ...TIME_PERIODS];
      const k = Math.min(order.length - 1, Math.max(0, order.indexOf(settings.time) + step));
      return { ...settings, time: order[k]! };
    }
    case 'camera': {
      const k = Math.min(CAMERAS.length - 1, Math.max(0, CAMERAS.indexOf(settings.camera) + step));
      return { ...settings, camera: CAMERAS[k]! };
    }
    case 'racers':
      return { ...settings, racers: Math.min(MOST_RACERS, Math.max(1, settings.racers + step)) };
    case 'skill': {
      const k = Math.min(SKILLS.length - 1, Math.max(0, SKILLS.indexOf(settings.skill) + step));
      return { ...settings, skill: SKILLS[k]! };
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

/** The hour of a time setting, or null for the seed's own. */
export function periodHour(time: TimePeriod | null, cfg: SettingsConfig = config.settings): number | null {
  return time === null ? null : cfg.periods[time];
}

/** The time of day an island opens at: the address's (a shared link), else the period set, else the seed's own. */
export function timeFor(addressTime: number | null, settings: Settings, seedHour: number, cfg: SettingsConfig = config.settings): number {
  return addressTime ?? periodHour(settings.time, cfg) ?? seedHour;
}

/** One row of the controls card: what it does, its keys and its controller buttons. */
export interface Control {
  action: string;
  keys: string;
  pad: string;
  /** Only in developer mode (`dev=1`, Tane after M6.6b). */
  dev?: true;
}

/** The controls card (M6.6): the brief's controls table, then the page's own keys. Shown only; nothing can be changed. */
export const CONTROLS: readonly Control[] = [
  { action: 'Accelerate', keys: 'W or Up', pad: 'Right trigger' },
  { action: 'Brake and reverse', keys: 'S or Down', pad: 'Left trigger' },
  { action: 'Steer', keys: 'A and D, or Left and Right', pad: 'Left stick' },
  { action: 'Drift', keys: 'Space or Shift (hold)', pad: 'Right bumper (hold)' },
  { action: 'Use an item (races only)', keys: 'E', pad: 'Left bumper' },
  { action: 'Back to the last checkpoint', keys: 'R', pad: 'Back / View' },
  { action: 'Change camera', keys: 'C', pad: 'Y' },
  { action: 'Pause', keys: 'Esc', pad: 'Start / Menu' },
  { action: 'Show or hide the ghost', keys: 'G', pad: 'X' },
  { action: 'Menus', keys: 'Up, Down, Enter, Esc', pad: 'D-pad or stick, A, B' },
  { action: 'Mute', keys: 'M', pad: '' },
  { action: 'Quality', keys: 'Q', pad: '' },
  { action: 'New island', keys: 'N', pad: '' },
  { action: 'Tune the car', keys: 'T', pad: '', dev: true },
  { action: 'Frame times', keys: 'F', pad: '', dev: true },
  { action: 'The track lab', keys: 'L', pad: '', dev: true },
];

/** The controls card's rows: every one in developer mode, otherwise those a player has. */
export function controlsFor(dev: boolean): readonly Control[] {
  return dev ? CONTROLS : CONTROLS.filter((control) => !control.dev);
}
