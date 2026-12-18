import { placesOf, type PlaceInput } from '../sim/places';
import { formatRaceTime } from './raceCard';

/**
 * What a race against the computer racers says on the page (M7.5b), pure: the racers' names, your place on the race
 * card, and the results list, which fills in as the karts cross the line while the race runs on behind it.
 */

/** The seven racers' short names (Claude's, for Tane to judge), racer 1's first: each racer's colour is `RACER_COLOURS`' of the same place. */
export const RACER_NAMES = ['Ari', 'Bo', 'Cleo', 'Dex', 'Esme', 'Finn', 'Gus'] as const;

/** What a kart is called on the results: You for kart 0, a racer by its name. */
export function racerName(kart: number): string {
  return kart === 0 ? 'You' : (RACER_NAMES[(kart - 1) % RACER_NAMES.length] ?? `Racer ${kart}`);
}

/** A place as said: 1st, 2nd, 3rd, 4th, ... 11th, 12th, 13th, 21st. */
export function ordinal(place: number): string {
  const tens = place % 100;
  if (tens >= 11 && tens <= 13) return `${place}th`;
  const end = place % 10;
  return `${place}${end === 1 ? 'st' : end === 2 ? 'nd' : end === 3 ? 'rd' : 'th'}`;
}

/**
 * Your place in a race against the racers, kart 0's: your grid place (`yourSlot` from 0) until "go", since karts side by
 * side on the grid settle millimetres apart on their springs and would swap places there; then the race's (`placesOf`).
 */
export function yourPlace(karts: readonly PlaceInput[], lapLength: number, yourSlot: number): number {
  if (karts[0]?.race?.phase === 'countdown') return yourSlot + 1;
  return placesOf(karts, lapLength)[0]!;
}

/** Your place on the race card: "3rd / 8". */
export function placeLine(place: number, karts: number): string {
  return `${ordinal(place)} / ${karts}`;
}

/** One row of the results. */
export interface StandingRow {
  place: number;
  /** The kart's number: 0 yours, then the racers in their grid order. */
  kart: number;
  name: string;
  /** Its race time once finished; "–" while it still races; "No time" once placed by distance. */
  time: string;
  you: boolean;
  finished: boolean;
}

/**
 * The results' rows in place order (`placesOf`): finished karts by their times, then the rest by how far round they
 * are. `over` once the race has stopped running on (`runOnOver`): a kart not finished then is placed with no time.
 */
export function standings(karts: readonly PlaceInput[], lapLength: number, stepsPerSecond: number, over: boolean): StandingRow[] {
  const places = placesOf(karts, lapLength);
  return karts
    .map((kart, k) => {
      const finished = kart.race?.phase === 'finished';
      const time = finished ? formatRaceTime(kart.race!.total, stepsPerSecond) : over ? 'No time' : '–';
      return { place: places[k]!, kart: k, name: racerName(k), time, you: k === 0, finished };
    })
    .sort((a, b) => a.place - b.place);
}

/**
 * Whether the race has run on long enough after you finished (M7.5b): every kart has finished, or `after` seconds of race
 * time have gone since your finish, when the rest are placed by distance. Never before you finish.
 */
export function runOnOver(karts: readonly PlaceInput[], stepsPerSecond: number, after: number): boolean {
  const yours = karts[0]?.race;
  if (!yours || yours.phase !== 'finished') return false;
  const limit = yours.total + after * stepsPerSecond;
  return karts.every((kart) => !kart.race || kart.race.phase === 'finished' || kart.race.clock >= limit);
}
