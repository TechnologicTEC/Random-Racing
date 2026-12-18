import type { CarState } from './field';

/** What a kart's place is worked out from: its race and its place on the lap, as a `CarState` has them. */
export type PlaceInput = Pick<CarState, 'race' | 'progress'>;

/** A kart's standing, from the front: what the places are sorted by. */
interface Standing {
  kart: number;
  finished: boolean;
  /** The race's time once finished, in steps. */
  total: number;
  laps: number;
  /** The lines gone through on this lap: 0 before "go"'s first crossing of the start line, then 1 and one more a lap gate; every gate (the last sector) counts as the most. */
  lines: number;
  /** Metres round this lap; Infinity for a kart that missed the line it is heading for, which counts from that line. */
  metres: number;
}

/**
 * The places of the karts in a race (M7.3), one for each kart in the order given: 1 is first.
 *
 * Finished karts come first, by their finishing time. The rest come after them by laps done, then by the lines gone
 * through on this lap (the start line and each lap gate, in order: the race's own count, M5.4d), then by how far round
 * the lap they are. A kart that has gone past the line it must go through next without going through it (`race.missed`,
 * outside the posts or jumping past it) counts from that line: ahead of every kart still short of it, level with any
 * other that missed it. A kart driving backwards goes back round the lap, so it falls behind the karts it backs past;
 * once it has gone through the start line, backing over it again counts as behind the line. A tie goes to the kart
 * listed first (kart 0 is the player's), so the places never flicker.
 *
 * Pure, and read only from the karts' states, so it is the same on every computer.
 *
 * @param lapLength the lap's length, in metres: a kart close behind the start line is that far round, less a little
 */
export function placesOf(karts: readonly PlaceInput[], lapLength: number): number[] {
  const standings = karts.map((input, kart) => standingOf(input, kart, lapLength));
  standings.sort(ahead);
  const places = new Array<number>(karts.length);
  standings.forEach((standing, k) => (places[standing.kart] = k + 1));
  return places;
}

/** Negative when `a` is ahead of `b`. */
function ahead(a: Standing, b: Standing): number {
  if (a.finished !== b.finished) return a.finished ? -1 : 1;
  if (a.finished) return a.total - b.total || a.kart - b.kart;
  return b.laps - a.laps || b.lines - a.lines || compareMetres(a.metres, b.metres) || a.kart - b.kart;
}

/** Further round first; two karts that both missed their line (Infinity) are level. */
function compareMetres(a: number, b: number): number {
  if (a === b) return 0;
  return a > b ? -1 : 1;
}

function standingOf({ race, progress }: PlaceInput, kart: number, lapLength: number): Standing {
  const along = progress?.along ?? 0;
  if (race === null) return { kart, finished: false, total: 0, laps: 0, lines: 0, metres: aroundLine(along, lapLength) };
  const finished = race.phase === 'finished';
  // Heading for the start line once every gate of the lap is behind it: the last sector, the furthest of the lap.
  const lines = !race.started ? 0 : race.next === 0 ? Number.MAX_SAFE_INTEGER : race.next;
  const metres = race.missed ? Infinity : lapMetres(race, along, lapLength);
  return { kart, finished, total: race.total, laps: race.laps.length, lines, metres };
}

/**
 * Metres round this lap: round the start line before "go"'s first crossing and just after a lap begins, a kart a little
 * behind the line is that far before it (negative); in the last sector a kart is short of the line, never past it.
 */
function lapMetres(race: NonNullable<PlaceInput['race']>, along: number, lapLength: number): number {
  if (race.started && race.next === 0) return along < lapLength / 2 ? along + lapLength : along;
  return !race.started || race.next === 1 ? aroundLine(along, lapLength) : along;
}

/**
 * How far a kart has come in the race (M7.4b), in metres from the start line at "go": a lap's length for each lap done,
 * and its metres round this lap, read as the places read them (negative behind the start line before its first crossing
 * and just after a lap begins; on round, never back at the lap's start, in the last sector). A kart that missed a line
 * counts where it is. For catch-up: how far a racer is behind the player.
 */
export function raceMetres({ race, progress }: PlaceInput, lapLength: number): number {
  const along = progress?.along ?? 0;
  if (race === null) return aroundLine(along, lapLength);
  return race.laps.length * lapLength + lapMetres(race, along, lapLength);
}

/** Metres from the start line, negative behind it: a place in the lap's second half is taken as behind the line. */
function aroundLine(along: number, lapLength: number): number {
  return along > lapLength / 2 ? along - lapLength : along;
}
