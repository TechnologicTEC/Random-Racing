import { describe, expect, it } from 'vitest';
import { config } from '../config';
import type { PlaceInput } from '../sim/places';
import { startRace, type RaceState } from '../sim/race';
import { formatRaceTime } from './raceCard';
import { ordinal, placeLine, RACER_NAMES, racerName, runOnOver, standings, yourPlace } from './racersCard';

/**
 * What a race against the racers says on the page (M7.5b): your place on the race card, and the results list filling
 * in as the karts cross the line. A made-up lap of 2,000 m, as in `places.test.ts`.
 */
const L = 2000;
const SPS = config.sim.stepsPerSecond;
const fresh = startRace({ countdown: 180, startBoostWindow: 30, finishedFor: 120, launch: 60 });

/** A kart racing, `along` metres round its `lap`, `clock` steps since "go". */
function racing(along: number, lap: number, clock: number): PlaceInput {
  const race: RaceState = { ...fresh, phase: 'racing', countdownLeft: 0, started: true, lap, next: 1, clock, laps: Array.from({ length: lap - 1 }, () => 3600) };
  return { race, progress: { near: Math.floor(along / 2), along, off: 0, next: 0, passed: 0 } };
}

/** A kart that has finished with this race time, in steps. */
function done(total: number): PlaceInput {
  const race: RaceState = { ...fresh, phase: 'finished', countdownLeft: 0, started: true, lap: 3, next: 1, clock: total, total, laps: [3600, 3600, total - 7200] };
  return { race, progress: { near: 10, along: 20, off: 0, next: 0, passed: 0 } };
}

describe('the racers’ names (M7.5b)', () => {
  it('names the seven racers, each its own, and the player as You', () => {
    expect(RACER_NAMES).toHaveLength(7);
    expect(new Set(RACER_NAMES).size).toBe(7);
    expect(racerName(0)).toBe('You');
    RACER_NAMES.forEach((name, k) => expect(racerName(k + 1)).toBe(name));
  });
});

describe('your place on the race card (M7.5b)', () => {
  it('says a place as 1st, 2nd, 3rd, 4th and on', () => {
    expect([1, 2, 3, 4, 5, 8, 11, 12, 13, 21, 22, 23].map(ordinal)).toEqual(['1st', '2nd', '3rd', '4th', '5th', '8th', '11th', '12th', '13th', '21st', '22nd', '23rd']);
  });

  it('gives your grid place until "go", then your place in the race', () => {
    // On the grid, karts side by side settle millimetres apart: the card says the place you start from.
    const grid = [{ race: fresh, progress: { near: 0, along: L - 13, off: 0, next: 0, passed: 0 } }, { race: fresh, progress: { near: 0, along: L - 12.99, off: 0, next: 0, passed: 0 } }];
    expect(yourPlace(grid, L, 0)).toBe(1);
    expect(yourPlace(grid, L, 1)).toBe(2);
    // Racing: the places (`placesOf`).
    expect(yourPlace([racing(100, 1, 300), racing(200, 1, 300)], L, 0)).toBe(2);
    expect(yourPlace([done(11_000), done(10_900)], L, 1)).toBe(2);
  });

  it('says your place among the karts', () => {
    expect(placeLine(3, 8)).toBe('3rd / 8');
    expect(placeLine(1, 2)).toBe('1st / 2');
  });
});

describe('the results of a race against the racers (M7.5b)', () => {
  it('lists every kart in finishing order with its time, the ones still racing after them with none yet', () => {
    // You finished second; racer 2 won; racers 1 and 3 still racing, racer 3 the further round.
    const karts = [done(11_000), racing(500, 3, 11_100), done(10_900), racing(900, 3, 11_100)];
    const rows = standings(karts, L, SPS, false);
    expect(rows.map((row) => row.place)).toEqual([1, 2, 3, 4]);
    expect(rows.map((row) => row.name)).toEqual(['Bo', 'You', 'Cleo', 'Ari']);
    expect(rows.map((row) => row.kart)).toEqual([2, 0, 3, 1]);
    expect(rows.map((row) => row.time)).toEqual([formatRaceTime(10_900, SPS), formatRaceTime(11_000, SPS), '–', '–']);
    expect(rows.map((row) => row.you)).toEqual([false, true, false, false]);
    expect(rows.map((row) => row.finished)).toEqual([true, true, false, false]);
  });

  it('says No time for a kart placed by distance once the race is over', () => {
    const rows = standings([done(11_000), racing(500, 3, 14_600)], L, SPS, true);
    expect(rows.map((row) => row.time)).toEqual([formatRaceTime(11_000, SPS), 'No time']);
  });

  it('runs on after you finish until every kart has finished, or a minute of race time after you', () => {
    const minute = 60 * SPS;
    // You still racing: not over.
    expect(runOnOver([racing(100, 3, 9000), done(8000)], SPS, 60)).toBe(false);
    // You finished, one still racing within the minute: not over; at the minute: over.
    expect(runOnOver([done(11_000), racing(500, 3, 11_000 + minute - 1)], SPS, 60)).toBe(false);
    expect(runOnOver([done(11_000), racing(500, 3, 11_000 + minute)], SPS, 60)).toBe(true);
    // Everyone finished: over.
    expect(runOnOver([done(11_000), done(11_500), done(12_000)], SPS, 60)).toBe(true);
    // A race of one: over as soon as you finish.
    expect(runOnOver([done(11_000)], SPS, 60)).toBe(true);
  });
});
