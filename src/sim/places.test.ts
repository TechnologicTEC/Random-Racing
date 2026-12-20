import { describe, expect, it } from 'vitest';
import { placesOf, raceMetres, type PlaceInput } from './places';
import { startRace, type RaceState } from './race';
import type { ProgressState } from './track/progress';

/**
 * The places (M7.3), from each kart's race and place on the lap. A made-up lap of 2,000 m with the start line at 0 and
 * lap gates at 400, 800, 1,200 and 1,600 m: the race's `next` is the line to go through next (0 the start line).
 */
const L = 2000;
const fresh = startRace({ countdown: 180, startBoostWindow: 30, finishedFor: 120, launch: 60 });

/** A kart racing, `along` metres round the lap, in its `lap` (from 1), heading for line `next`, through the start line since "go". */
function kart(along: number, lap: number, next: number, extra: Partial<RaceState> = {}): PlaceInput {
  const race: RaceState = {
    ...fresh,
    phase: 'racing',
    countdownLeft: 0,
    started: true,
    lap,
    next,
    laps: Array.from({ length: lap - 1 }, () => 3600),
    ...extra,
  };
  const progress: ProgressState = { near: Math.floor(along / 2), along, off: 0, next: 0, passed: 0 };
  return { race, progress };
}

/** A kart on the grid before "go": `behind` metres behind the line. */
function onGrid(behind: number): PlaceInput {
  return { race: fresh, progress: { near: 0, along: L - behind, off: 0, next: 0, passed: 0 } };
}

/** A kart that has finished, with this race time in steps. */
function finished(total: number, along = 30): PlaceInput {
  return kart(along, 3, 1, { phase: 'finished', total, laps: [3600, 3600, total - 7200] });
}

describe('placesOf (M7.3)', () => {
  it('gives each kart a place from 1, every place once', () => {
    const places = placesOf([kart(100, 1, 1), kart(500, 1, 2), kart(300, 1, 1)], L);
    expect(places).toEqual([3, 1, 2]);
    expect(placesOf([kart(10, 1, 1)], L)).toEqual([1]);
    expect(placesOf([], L)).toEqual([]);
  });

  it('puts the front of the grid first before "go"', () => {
    expect(placesOf([onGrid(16), onGrid(4), onGrid(10), onGrid(4.5)], L)).toEqual([4, 1, 3, 2]);
  });

  it('puts finished karts first, by their finishing time, ahead of any kart still racing', () => {
    // The one still racing is on its last lap and further round than either finished kart is now.
    const places = placesOf([kart(1900, 3, 0), finished(10_900, 5), finished(10_800, 200)], L);
    expect(places).toEqual([3, 2, 1]);
  });

  it('puts more laps ahead of fewer, then more gates ahead of fewer, then further round ahead', () => {
    // Lap 2 just over the line, lap 1 nearly at the line, lap 1 in sector 3.
    expect(placesOf([kart(1990, 1, 0), kart(5, 2, 1), kart(1100, 1, 3)], L)).toEqual([2, 1, 3]);
    // Same lap: through gate 2 (next 3) ahead of not yet through it (next 2), then by distance.
    expect(placesOf([kart(790, 1, 2), kart(805, 1, 3), kart(700, 1, 2)], L)).toEqual([2, 1, 3]);
  });

  it('counts a kart that missed a gate from that gate', () => {
    // Kart 0 went past gate 2 at 800 m outside its posts and is 100 m further on: it counts as at the gate, behind kart 1,
    // which went through the gate and is only 10 m past it, and ahead of kart 2, 10 m short of the gate.
    const missed = kart(900, 1, 2, { missed: true });
    expect(placesOf([missed, kart(810, 1, 3), kart(790, 1, 2)], L)).toEqual([2, 1, 3]);
    // A kart that missed the start line at the end of a lap counts from the line, not from where it is past it.
    const pastLine = kart(40, 1, 0, { missed: true });
    expect(placesOf([pastLine, kart(20, 2, 1), kart(1950, 1, 0)], L)).toEqual([2, 1, 3]);
  });

  it('drops a kart that drives backwards behind the karts it passes', () => {
    const others = [kart(600, 1, 2), kart(560, 1, 2)];
    let along = 650;
    const seen: number[] = [];
    // Kart 0 backs away from 650 m to 500 m.
    for (; along >= 500; along -= 25) seen.push(placesOf([kart(along, 1, 2), ...others], L)[0]!);
    expect(seen[0]).toBe(1);
    expect(seen[seen.length - 1]).toBe(3);
    for (let k = 1; k < seen.length; k++) expect(seen[k]).toBeGreaterThanOrEqual(seen[k - 1]!);
    // Backing over the start line it has just gone through, it counts as behind the line, behind a kart 15 m past it.
    expect(placesOf([kart(L - 8, 1, 1), kart(15, 1, 1)], L)).toEqual([2, 1]);
  });

  it('breaks a tie by kart order, so the places never flicker', () => {
    expect(placesOf([kart(300, 1, 1), kart(300, 1, 1), kart(300, 1, 1)], L)).toEqual([1, 2, 3]);
    expect(placesOf([finished(9000), finished(9000)], L)).toEqual([1, 2]);
  });
});

describe('raceMetres (M7.4b)', () => {
  it('counts the metres from the start line since "go", a lap length a lap, negative behind the line', () => {
    expect(raceMetres(onGrid(4), L)).toBeCloseTo(-4, 9);
    expect(raceMetres(kart(300, 1, 1), L)).toBe(300);
    expect(raceMetres(kart(1200, 1, 3), L)).toBe(1200);
    // Nearly round, heading for the line; just over it on lap 2; backed over it on lap 1.
    expect(raceMetres(kart(1990, 1, 0), L)).toBe(1990);
    expect(raceMetres(kart(20, 2, 1), L)).toBe(2020);
    expect(raceMetres(kart(L - 8, 1, 1), L)).toBe(-8);
    // Past the line on the last sector without going through it: on round, not back at the start of the lap.
    expect(raceMetres(kart(40, 1, 0, { missed: true }), L)).toBe(2040);
    expect(raceMetres({ race: null, progress: { near: 0, along: 150, off: 0, next: 0, passed: 0 } }, L)).toBe(150);
  });

  it('puts karts still racing in the order of their places', () => {
    const karts = [kart(5, 2, 1), kart(1990, 1, 0), kart(1100, 1, 3), onGrid(10), kart(790, 1, 2), kart(L - 8, 1, 1)];
    const places = placesOf(karts, L);
    const byMetres = karts.map((k, i) => ({ i, m: raceMetres(k, L) })).sort((a, b) => b.m - a.m);
    expect(byMetres.map(({ i }) => places[i])).toEqual([1, 2, 3, 4, 5, 6]);
  });
});
