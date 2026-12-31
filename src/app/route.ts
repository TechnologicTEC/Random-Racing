import type { OnlineConfig } from '../config';
import { config } from '../config';
import { parseSeedInput } from '../core/seedCode';
import { cleanName, normaliseCode } from '../net/protocol';
import type { Skill } from '../sim/racers';

/** The pages the game can show. */
export type Page =
  | { kind: 'world' }
  | { kind: 'lab' }
  /** A contact sheet: a run of seeds (`run` set), or a chosen list (`run` null). */
  | { kind: 'sheet'; seeds: number[]; run: { from: number; count: number } | null };

/** The most seeds one contact sheet shows. */
const SHEET_MOST = 100;

/** Address options only the lab understands: an address with one of them opens the lab, so links from before step 16 still work. */
const LAB_ONLY = ['candidate', 'minRadius', 'gapWidths'] as const;

/** Developer mode (Tane after M6.6b): `dev=1` in the address. The lab, the sheets, the tuning panel and the frame times need it. */
export function devMode(params: URLSearchParams): boolean {
  return params.get('dev') === '1';
}

/**
 * Which page an address opens. The 3D view is the default; in developer mode `?lab=1` opens the
 * track lab, `?sheet=20&from=1` and `?seeds=5,99` contact sheets. `?view=3d`,
 * from before the 3D view was the default, still opens it whatever else is asked.
 */
export function choosePage(params: URLSearchParams): Page {
  if (params.get('view') === '3d') return { kind: 'world' };
  // The lab and the contact sheets are ours, not the players' (Tane after M6.6b): only in developer mode.
  if (!devMode(params)) return { kind: 'world' };
  const listed = (params.get('seeds') ?? '')
    .split(',')
    .map((text) => parseSeedInput(text)?.seed)
    .filter((seed): seed is number => seed !== undefined)
    .slice(0, SHEET_MOST);
  if (listed.length > 0) return { kind: 'sheet', seeds: listed, run: null };
  const sheet = Number(params.get('sheet'));
  if (Number.isInteger(sheet) && sheet > 0) {
    const asked = Number(params.get('from') ?? '1');
    const from = Number.isInteger(asked) && asked >= 0 ? asked : 1;
    const count = Math.min(sheet, SHEET_MOST);
    return { kind: 'sheet', seeds: Array.from({ length: count }, (_, i) => from + i), run: { from, count } };
  }
  if (params.get('lab') === '1' || LAB_ONLY.some((name) => params.has(name))) return { kind: 'lab' };
  return { kind: 'world' };
}

/** The cameras of the 3D view: behind the car while driving, flying the lap, or circling a point. */
export type CameraMode = 'chase' | 'fly' | 'orbit';

/**
 * Which camera the 3D view opens with: `cam=orbit` circles the island;
 * `cam=fly`, or a point of the lap (`lap=0.3`), flies the lap; anything else,
 * the plain address and `cam=chase` among them, drives. A close view (`look=`,
 * `at=`) is chosen once the island is in, and circles.
 */
export function openingCamera(params: URLSearchParams): CameraMode {
  if (params.get('cam') === 'orbit') return 'orbit';
  if (params.get('cam') === 'fly' || params.has('lap')) return 'fly';
  return 'chase';
}

/** What the 3D view opens on (M4.4): the title card, free driving, a time trial, or a race against the racers (M7.5a). */
export type OpeningScreen = 'title' | 'free' | 'race' | 'racers';

/** Options that ask for a camera or a place: an address with one of them opens free, so its picture is as it was. */
const VIEW_OPTIONS = ['cam', 'lap', 'look', 'at'] as const;

/**
 * What the 3D view opens on: `mode=race` races at once, `mode=free` drives freely with no clock, and so does an
 * address that asks for a camera or a place (`cam=`, `lap=`, `look=`, `at=`); `mode=racers` races against the
 * computer racers at once (M7.5a; `mode=race` stays the time trial, so every address from before works as it did). Any
 * other address, the plain one among them, opens on the title card over the circling island (Tane, M4.0).
 */
export function openingScreen(params: URLSearchParams): OpeningScreen {
  if (params.get('mode') === 'race') return 'race';
  if (params.get('mode') === 'racers') return 'racers';
  if (params.get('mode') === 'free' || VIEW_OPTIONS.some((name) => params.has(name))) return 'free';
  return 'title';
}

/** The race against the racers an address asks for (M7.5a); null for anything left out or not readable. */
export interface RacingAddress {
  /** `racers=1` to `racers=7`. */
  racers: number | null;
  /** `skill=easy`, `normal` or `hard`. */
  skill: Skill | null;
  /** `grid=1` and on: your place on the grid, 1 the front (`gridSlot` holds it to the field's last slot). */
  grid: number | null;
  /** `standin=easy`, `normal` or `hard`: your kart driven by a racer of that skill (M7.6, for `npm run perf`). */
  standIn: Skill | null;
  /** `items=1` or `items=0`: with item boxes or without (M9.7), whatever the settings say. */
  items: boolean | null;
}

const SKILL_WORDS: readonly Skill[] = ['easy', 'normal', 'hard'];

/**
 * Reads `racers=`, `skill=`, `items=`, `grid=` and `standin=`: the race `mode=racers` opens, and `grid=` your place in every race
 * against the racers (for tests); `standin=` hands your kart in the race `mode=racers` opens to a racer (M7.6, for tests).
 */
export function racingAddress(params: URLSearchParams): RacingAddress {
  const whole = (name: string): number | null => {
    const text = params.get(name);
    if (text === null || !/^\d+$/.test(text)) return null;
    return Number(text);
  };
  const racers = whole('racers');
  const grid = whole('grid');
  const skill = params.get('skill');
  const standIn = params.get('standin');
  const items = params.get('items');
  return {
    racers: racers !== null && racers >= 1 && racers <= 7 ? racers : null,
    skill: SKILL_WORDS.includes(skill as Skill) ? (skill as Skill) : null,
    grid: grid !== null && grid >= 1 ? grid : null,
    standIn: SKILL_WORDS.includes(standIn as Skill) ? (standIn as Skill) : null,
    items: items === '1' ? true : items === '0' ? false : null,
  };
}

/** What an address says about racing online (M8.7a). */
export interface OnlineAddress {
  /** `room=KWPT`: the room a friend's link names, as the server knows codes (any case and spaces read); null without one. */
  room: string | null;
  /** `room=` is there but cannot be a room's code: the page tells the player, in one plain line. */
  roomProblem: boolean;
  /** `server=`, with `dev=1` only (for tests): the game server's address (`http`, `https`, `ws` or `wss`); null otherwise. */
  server: string | null;
  /** `name=`, with `dev=1` only (for tests): your name for this visit, as the room shows it; null for none. */
  name: string | null;
}

const SERVER_PROTOCOLS = ['http:', 'https:', 'ws:', 'wss:'];

/**
 * Reads `room=`, and in developer mode `server=` and `name=` (M8.7a). What the page opens on is not changed here
 * (`openingScreen`): the page that goes online (M8.7c) looks at `room` first, and opens the room's link on the name card
 * or straight into the room (`linkScreen`).
 */
export function onlineAddress(params: URLSearchParams, cfg: { online: Pick<OnlineConfig, 'nameMax'> } = config): OnlineAddress {
  const typed = params.get('room');
  const room = typed === null ? null : normaliseCode(typed);
  const dev = devMode(params);
  const name = dev ? cleanName(params.get('name') ?? '', cfg.online.nameMax) : '';
  return { room, roomProblem: typed !== null && room === null, server: dev ? serverAddress(params.get('server')) : null, name: name === '' ? null : name };
}

/**
 * `fakeroom=1`, with `dev=1` only (M8.9, for `npm run perf`): the room a `room=` link names is played in the page, with
 * seven friends' karts from a recorded race (`src/testing/perfRoom.ts`), and no game server.
 */
export function fakeRoomAsked(params: URLSearchParams): boolean {
  return devMode(params) && params.get('fakeroom') === '1';
}

/** A game server's address as given, if it reads as one; null otherwise. */
function serverAddress(text: string | null): string | null {
  if (text === null) return null;
  try {
    return SERVER_PROTOCOLS.includes(new URL(text).protocol) ? text : null;
  } catch {
    return null;
  }
}

/** The link that brings a friend into a room (M8.7a): the game's own address with `room=` alone, so it opens just the room. */
export function roomLink(href: string, code: string): string {
  const url = new URL(href);
  url.search = '';
  url.hash = '';
  url.searchParams.set('room', code);
  return url.toString();
}

/** Your place on the grid (`grid=`, 1 the front) as a slot from 0, held to the last of `karts` slots when it is beyond them. */
export function gridSlot(grid: number, karts: number): number {
  return Math.max(0, Math.min(Math.floor(grid), karts) - 1);
}

/** The camera C changes to: driving, flying, circling, and back to driving. */
export function nextCamera(mode: CameraMode): CameraMode {
  return mode === 'chase' ? 'fly' : mode === 'fly' ? 'orbit' : 'chase';
}

/**
 * The address the L key goes to: the same seed on the other page. The 3D
 * view's options are kept both ways, so coming back finds them again; the
 * lab's own options are left behind, or the address would open the lab again.
 */
export function switchAddress(href: string, to: 'world' | 'lab'): string {
  const url = new URL(href);
  url.searchParams.delete('view');
  if (to === 'lab') {
    url.searchParams.set('lab', '1');
  } else {
    url.searchParams.delete('lab');
    for (const name of LAB_ONLY) url.searchParams.delete(name);
  }
  return url.toString();
}
