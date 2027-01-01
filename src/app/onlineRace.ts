import { chaseNext, chaseStart, type ChaseRoomAt, type ChaseView } from '../camera/chase';
import type { ChaseConfig, OnlineViewConfig } from '../config';
import type { DrawnKart, PlayerView, RaceView, ResultLine } from '../net/types';
import { easeShare, packShare, slidingNear } from '../render/carShape';
import type { NameTag } from '../render/nameTags';
import { kartOpacity, slotColour } from '../render/remoteKarts';
import type { RacePhase } from '../sim/race';
import type { Vec3 } from '../sim/quat';
import type { CarState } from '../sim/sim';
import { blendState } from './drive';
import { formatRaceTime } from './raceCard';
import { RACER_NAMES } from './racersCard';

/**
 * The online race on the page (M8.7d), its parts that need no page: the karts' names and tags, the race card's place and
 * end-of-race clock, which kart a watcher follows, the results as they fill in and as the server sends them, the smoke of
 * a pack, and your kart drawn between the session's steps with the chase camera behind it. `worldPage.ts` runs the
 * session (`src/net/session.ts`) in its loop and draws from these.
 */

/**
 * A computer racer's name online, by its room slot: slot 2 the first racer's (`RACER_NAMES`), as its colour is the first
 * racer's (`slotColour`), up to slot 8 the seventh's.
 */
export function racerSlotName(slot: number): string {
  return RACER_NAMES[(((slot - 2) % RACER_NAMES.length) + RACER_NAMES.length) % RACER_NAMES.length]!;
}

/**
 * Each kart of a race by its room slot, slot order: the players by the names the room has for them (`Player N` for one it
 * has lost, whose slot a late joiner watching the race may have by now, M9.19), the racers by `racerSlotName`.
 */
export function raceNames(race: Pick<RaceView, 'players' | 'racers'>, players: readonly (Pick<PlayerView, 'slot' | 'name'> & Partial<Pick<PlayerView, 'status'>>)[]): Map<number, string> {
  const named = new Map(players.filter((p) => p.status !== 'watching').map((p) => [p.slot, p.name]));
  const slots = [...race.players, ...race.racers].sort((a, b) => a - b);
  return new Map(slots.map((slot) => [slot, race.racers.includes(slot) ? racerSlotName(slot) : named.get(slot) || `Player ${slot}`]));
}

/**
 * The name tags over the karts drawn (`Session.kartsToDraw`), one a kart in the same order: a player's name in their
 * slot's colour, as solid as their kart is drawn (`kartOpacity`, with `view`, `render.online`); none over a racer (Tane:
 * players' karts only).
 */
export function nameTags(
  karts: readonly DrawnKart[],
  players: ReadonlySet<number>,
  names: ReadonlyMap<number, string>,
  view: Pick<OnlineViewConfig, 'respawnShown'>,
): (NameTag | null)[] {
  return karts.map((kart) =>
    players.has(kart.slot)
      ? { name: names.get(kart.slot) ?? `Player ${kart.slot}`, colour: slotColour(kart.slot), position: kart.position, opacity: kartOpacity(kart, view) }
      : null,
  );
}

/** The race card's line once the race's end is set (60 s after the first finish): "Race ends in 0:42", rounded up, never below 0:00; '' before. */
export function endsLine(endsAt: number | null, now: number): string {
  if (endsAt === null) return '';
  const left = Math.max(0, Math.ceil((endsAt - now) / 1000));
  return `Race ends in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, '0')}`;
}

/**
 * Your place on the race card: none while watching (`yours` -1); your grid place (`grid` from 0) until "go", since karts
 * side by side on the grid settle millimetres apart (as M7's `yourPlace`); then the session's (`Session.places`).
 */
export function onlinePlace(places: readonly number[], yours: number, race: { phase: RacePhase } | null, grid: number): number | null {
  if (yours < 0) return null;
  if (race?.phase === 'countdown') return grid + 1;
  return places[yours] ?? null;
}

/** The room slot of the best placed player (`players`: room slots), or null with none in the race. */
export function leadingPlayer(slots: readonly number[], places: readonly number[], players: readonly number[]): number | null {
  let best: number | null = null;
  let bestPlace = Infinity;
  slots.forEach((slot, k) => {
    const place = places[k] ?? Infinity;
    if (players.includes(slot) && place < bestPlace) {
      best = slot;
      bestPlace = place;
    }
  });
  return best;
}

/** The kart a watcher follows: its slot, and whether it was chosen with left or right rather than followed as the leader. */
export interface WatchChoice {
  slot: number;
  chosen: boolean;
}

/**
 * The kart watched this frame: one chosen with left or right while it is still drawn (`drawable`, room slots); otherwise
 * the leading player (`leader`), whoever that is now, or the first kart drawn when no player leads; null with none drawn.
 */
export function watchedSlot(prev: WatchChoice | null, drawable: readonly number[], leader: number | null): WatchChoice | null {
  if (prev?.chosen && drawable.includes(prev.slot)) return prev;
  if (leader !== null && drawable.includes(leader)) return { slot: leader, chosen: false };
  const first = drawable[0];
  return first === undefined ? null : { slot: first, chosen: false };
}

/** One row of the online results. */
export interface OnlineRow {
  place: number;
  slot: number;
  name: string;
  /** The race time once finished; "–" while racing; "No time" when placed by distance; "Left" for a player who left. */
  time: string;
  you: boolean;
  finished: boolean;
  left: boolean;
}

/**
 * The online results: the server's (`results`) once they come, in its order, its names (a racer's by its slot); until
 * then the karts in their places as worked out here (`places`, field order with `slots`), each finished one with its
 * time (`races`, on the shared clock), so the list fills in as karts cross the line.
 */
export function onlineStandings(
  slots: readonly number[],
  places: readonly number[],
  races: readonly ({ phase: RacePhase; total: number } | null)[],
  results: readonly ResultLine[] | null,
  names: ReadonlyMap<number, string>,
  yourSlot: number,
  stepsPerSecond: number,
): OnlineRow[] {
  if (results) {
    return results.map((line, k) => ({
      place: k + 1,
      slot: line.slot,
      name: line.name || names.get(line.slot) || racerSlotName(line.slot),
      time: line.left ? 'Left' : line.total !== null ? formatRaceTime(line.total, stepsPerSecond) : 'No time',
      you: line.slot === yourSlot,
      finished: !line.left && line.total !== null,
      left: line.left,
    }));
  }
  return slots
    .map((slot, k) => {
      const race = races[k];
      const finished = race?.phase === 'finished';
      return {
        place: places[k] ?? slots.length,
        slot,
        name: names.get(slot) ?? racerSlotName(slot),
        time: finished ? formatRaceTime(race!.total, stepsPerSecond) : '–',
        you: slot === yourSlot,
        finished,
        left: false,
      };
    })
    .sort((a, b) => a.place - b.place);
}

/** A kart as the pack's smoke reads it: a key to remember it by, where it is, and whether it slides. */
export interface SmokeKart {
  key: number;
  position: Vec3;
  drift: { phase: string };
}

/**
 * Each kart's share of its tyre smoke in a pack (M7.7d's `packShare`, by how many slide within `near` metres), eased
 * from its last share (`prev`, by key) over `seconds` so the smoke does not jump; a kart new to the pack starts at its share.
 */
export function easeSmoke(prev: ReadonlyMap<number, number>, karts: readonly SmokeKart[], seconds: number, near: number, ease: number): Map<number, number> {
  const sliding = slidingNear(karts, near);
  return new Map(
    karts.map((kart, k) => {
      const target = packShare(sliding[k]!);
      const last = prev.get(kart.key);
      return [kart.key, last === undefined ? target : easeShare(last, target, seconds, ease)];
    }),
  );
}

/**
 * Where each kart of a race is drawn (M9.19), in field order (`slots`): yours (kart `yours`, -1 while watching) where you
 * are, the others where the network's are (`Session.kartsToDraw`); null for one that is not drawn.
 */
export function kartsDrawnAt(slots: readonly number[], yours: number, you: Vec3 | null, karts: readonly DrawnKart[]): (Vec3 | null)[] {
  return slots.map((slot, k) => {
    if (k === yours) return you;
    const kart = karts.find((one) => one.slot === slot);
    return kart && kart.fade > 0 ? kart.position : null;
  });
}

/** How far each kart of a race is from the camera (M9.11), for the items' sounds, by where each is drawn; Infinity for one that is not. */
export function kartsAway(drawnAt: readonly (Vec3 | null)[], eye: Vec3): number[] {
  return drawnAt.map((at) => (at ? Math.hypot(at.x - eye.x, at.y - eye.y, at.z - eye.z) : Infinity));
}

/** Your kart drawn online, and the trails of the others, kept from frame to frame. */
export interface OnlineDrawing {
  /**
   * One frame: your kart drawn `blend` of the way from the session's state before its last step to the state after it
   * (none while watching), its newest state kept for the effects (one a step), and the chase camera behind it,
   * `seconds` after the last frame (started afresh behind it at first and where it is put back).
   */
  frame(before: CarState | null, after: CarState | null, blend: number, seconds: number, groundAt: (x: number, z: number) => number, chase: ChaseConfig, room?: ChaseRoomAt): void;
  /** Your kart as drawn now; null while watching. */
  shown(): CarState | null;
  /** Your kart's latest states, one a step, oldest first: what its effects are drawn from. */
  recent(): readonly CarState[];
  /** The moment your kart is drawn at, in its steps; null while watching. */
  moment(): number | null;
  /** The chase camera behind your kart; null while watching. */
  view(): ChaseView | null;
  /** Another kart drawn at `moment` (steps): kept once a step, and its last steps given, oldest first (for its smoke and dust). */
  trail(kart: DrawnKart, moment: number): readonly { step: number; kart: DrawnKart }[];
  /** Forgets the trails of every kart but those in `slots` (karts no longer drawn). */
  forget(slots: readonly number[]): void;
}

/** @param keep how many steps of each kart's trail to keep, at least 1 */
export function createOnlineDrawing(keep: number): OnlineDrawing {
  const most = Math.max(1, keep);
  let recent: CarState[] = [];
  let shown: CarState | null = null;
  let moment: number | null = null;
  let view: ChaseView | null = null;
  const trails = new Map<number, { step: number; kart: DrawnKart }[]>();

  return {
    frame(before, after, blend, seconds, groundAt, chase, room) {
      if (!after) {
        recent = [];
        shown = null;
        moment = null;
        view = null;
        return;
      }
      const last = recent.at(-1);
      const putBack = last !== undefined && last.respawn.respawns !== after.respawn.respawns;
      if (putBack) recent = [];
      if (!last || putBack || last.step !== after.step) {
        recent.push(after);
        if (recent.length > most) recent.splice(0, recent.length - most);
      }
      // Not blended from where it was before it was put back, nor across a gap the session skipped.
      const from = before && before.respawn.respawns === after.respawn.respawns && after.step - before.step === 1 ? before : null;
      const t = Math.min(1, Math.max(0, blend));
      shown = from && t < 1 ? blendState(from, after, t) : after;
      moment = from && t < 1 ? from.step + t : after.step;
      view = !view || putBack ? chaseStart(shown, groundAt, chase, room) : chaseNext(view, shown, seconds, groundAt, chase, room);
    },
    shown: () => shown,
    recent: () => recent,
    moment: () => moment,
    view: () => view,
    trail(kart, at) {
      const step = Math.floor(at);
      const list = trails.get(kart.slot) ?? [];
      if (!list.length || list[list.length - 1]!.step < step) {
        list.push({ step, kart });
        if (list.length > most) list.splice(0, list.length - most);
      }
      trails.set(kart.slot, list);
      return list;
    },
    forget(slots) {
      for (const slot of [...trails.keys()]) if (!slots.includes(slot)) trails.delete(slot);
    },
  };
}
