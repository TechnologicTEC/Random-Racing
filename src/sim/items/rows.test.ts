import { beforeAll, describe, expect, it } from 'vitest';
import { config } from '../../config';
import { generateTrack, generateWorld } from '../../gen';
import { placeLapGates } from '../../gen/road/lapGates';
import type { TunnelSpan } from '../../gen/types';
import { tunnelGateBlock } from '../../gen/world/tunnelWorld';
import { placeBoxes, type RowsWorld } from './rows';
import type { BoxSpot } from './types';

/**
 * The rows of item boxes (M9.2). Checked over seeds 1 to 200 with as much of each world as a row reads (its track, its
 * lap gates and its tunnels, as `generateWorld` works them out: about 0.1 s a seed, where a whole world takes 1.4 s).
 */
const SEEDS = Array.from({ length: 200 }, (_, k) => k + 1);
const rules = config.items.rows;

function lapWorld(seed: number): RowsWorld {
  const track = generateTrack(seed, config);
  const { line, sections, tunnels } = track.candidates[track.winnerIndex]!;
  const samples = placeLapGates(line, sections, config.road.lapGates, tunnelGateBlock(tunnels, line, config));
  return { track, road: { lapGates: { samples }, tunnels: { spans: tunnels } } };
}

/** A made-up lap: a sample every 2 m, each as curved as `curve` says, with gates at these metres and these tunnels. */
function madeLap(length: number, curve: (along: number) => number, gates: number[] = [], spans: TunnelSpan[] = []): RowsWorld {
  const count = length / 2;
  const line = { count, spacing: 2, length, curvature: Float64Array.from({ length: count }, (_, i) => curve(i * 2)) };
  return { track: { winnerIndex: 0, candidates: [{ line }] }, road: { lapGates: { samples: gates.map((m) => m / 2) }, tunnels: { spans } } } as unknown as RowsWorld;
}

const lineOf = (world: RowsWorld) => world.track.candidates[world.track.winnerIndex]!.line;
const apart = (a: number, b: number, length: number): number => {
  const d = Math.abs(a - b) % length;
  return Math.min(d, length - d);
};
/** Where each row stands, in metres along the lap. */
const rowsOf = (boxes: readonly BoxSpot[]): number[] => [...new Map(boxes.map((box) => [box.row, box.along])).values()];
/** Metres from each row on to the next, round the lap. */
const gapsOf = (rows: readonly number[], length: number): number[] => rows.map((at, k) => (k + 1 < rows.length ? rows[k + 1]! - at : rows[0]! + length - at));

/** The limits that are never relaxed: clear of the start line, the lap gates and the tunnels. */
function expectClear(world: RowsWorld, where: string): void {
  const line = lineOf(world);
  const least = (at: number, places: readonly number[]): number => Math.min(Infinity, ...places.map((place) => apart(at, place, line.length)));
  const gates = world.road.lapGates.samples.map((sample) => sample * line.spacing);
  const tunnelled = world.road.tunnels.spans.flatMap((span) => Array.from({ length: span.sampleCount }, (_, k) => ((span.startIndex + k) % line.count) * line.spacing));
  for (const at of rowsOf(placeBoxes(world, config))) {
    expect(least(at, [0]), `${where}: the row at ${at} from the start line`).toBeGreaterThanOrEqual(rules.clearStart);
    expect(least(at, gates), `${where}: the row at ${at} from a lap gate`).toBeGreaterThanOrEqual(rules.clearGate);
    expect(least(at, tunnelled), `${where}: the row at ${at} from a tunnel`).toBeGreaterThanOrEqual(rules.clearGate);
  }
}

describe('the rows of item boxes on seeds 1 to 200 (M9.2)', () => {
  let laps: RowsWorld[];
  beforeAll(() => {
    laps = SEEDS.map(lapWorld);
  }, 180_000);

  it("stand 3 to 6 a lap, a box at each of the row's places, in order round the lap", () => {
    for (const [k, world] of laps.entries()) {
      const boxes = placeBoxes(world, config);
      const rows = rowsOf(boxes);
      expect(rows.length, `seed ${SEEDS[k]}`).toBeGreaterThanOrEqual(rules.least);
      expect(rows.length, `seed ${SEEDS[k]}`).toBeLessThanOrEqual(rules.most);
      expect(rows).toEqual([...rows].sort((a, b) => a - b));
      expect(boxes).toEqual(rows.flatMap((along, row) => rules.boxes.map((off) => ({ row, along, off }))));
    }
  });

  it('keep clear of the start line, the lap gates and the tunnels', () => {
    for (const [k, world] of laps.entries()) expectClear(world, `seed ${SEEDS[k]}`);
  });

  it('stand where the road curves no tighter than the limit, which none of these seeds has to relax', () => {
    for (const [k, world] of laps.entries()) {
      const line = lineOf(world);
      for (const at of rowsOf(placeBoxes(world, config))) {
        expect(Math.abs(line.curvature[Math.round(at / line.spacing)]!) * rules.minRadius, `seed ${SEEDS[k]}: the row at ${at}`).toBeLessThanOrEqual(1);
      }
    }
  });

  it('are spread round the lap: no two nearer than half an even share of it', () => {
    for (const [k, world] of laps.entries()) {
      const { length } = lineOf(world);
      const rows = rowsOf(placeBoxes(world, config));
      expect(Math.min(...gapsOf(rows, length)), `seed ${SEEDS[k]}`).toBeGreaterThanOrEqual(length / rows.length / 2);
    }
  });

  it('are the same worked out from the whole world, and change nothing in it', () => {
    for (const seed of [1, 7, 13]) {
      const world = generateWorld(seed, config);
      const read = (): string => JSON.stringify([world.road.lapGates.samples, world.road.tunnels.spans, [...lineOf(world).curvature]]);
      const before = read();
      expect(placeBoxes(world, config)).toEqual(placeBoxes(laps[seed - 1]!, config));
      expect(read()).toBe(before);
    }
  }, 60_000);
});

describe('the rows on made-up laps (M9.2)', () => {
  it('are one about every 450 m, evenly apart, where nothing is in the way', () => {
    for (const [length, count] of [[1400, 3], [1800, 4], [2250, 5], [2700, 6], [4000, 6], [900, 3]] as const) {
      const rows = rowsOf(placeBoxes(madeLap(length, () => 0), config));
      expect(rows, `a lap of ${length} m`).toHaveLength(count);
      for (const gap of gapsOf(rows, length)) expect(Math.abs(gap - length / count)).toBeLessThanOrEqual(2);
    }
  });

  it('stand on a tighter bend only when the lap cannot give 3 rows without, and on none tighter than it must', () => {
    // All of it a bend of 60 m but for one stretch of 200 m, which has room for one row alone.
    const bends = madeLap(1800, (at) => (at >= 800 && at < 1000 ? 0 : 1 / 60), [400, 760, 1080, 1440]);
    expect(rowsOf(placeBoxes(bends, config)).length).toBeGreaterThanOrEqual(rules.least);
    expectClear(bends, 'all bends');
    // Half of it at 80 m and half at 30 m, turn about: every row stands on the gentler half.
    const mixed = madeLap(1800, (at) => (Math.floor(at / 100) % 2 === 0 ? 1 / 80 : -1 / 30));
    const rows = rowsOf(placeBoxes(mixed, config));
    expect(rows.length).toBeGreaterThanOrEqual(rules.least);
    for (const at of rows) expect(Math.abs(lineOf(mixed).curvature[at / 2]!)).toBeLessThanOrEqual(1 / 80);
  });

  it('never give up the other limits, whatever the bends: a tunnel over most of the lap leaves fewer rows', () => {
    const tunnel = madeLap(1800, () => 1 / 25, [300], [{ startIndex: 200, sampleCount: 600 }]);
    expect(rowsOf(placeBoxes(tunnel, config)).length).toBeGreaterThan(0);
    expectClear(tunnel, 'a long tunnel');
    // Nowhere at all to stand.
    expect(placeBoxes(madeLap(1800, () => 0, [], [{ startIndex: 40, sampleCount: 820 }]), config)).toEqual([]);
  });
});
