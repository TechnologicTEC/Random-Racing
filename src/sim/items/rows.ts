import type { GameConfig } from '../../config';
import { clamp } from '../../core/scalar';
import type { WorldResult } from '../../gen/types';
import type { BoxSpot } from './types';

/** As much of a finished world as the rows read: the lap, its gates and its tunnels. */
export type RowsWorld = Pick<WorldResult, 'track'> & {
  road: { lapGates: Pick<WorldResult['road']['lapGates'], 'samples'>; tunnels: Pick<WorldResult['road']['tunnels'], 'spans'> };
};

/** Two rows never stand nearer than this share of an even spacing: otherwise the lap is taken to have no room for so many. */
const NEAREST = 0.5;
/** Each time the tightest bend a row may stand on is relaxed, its radius is this much of the last one. */
const RELAX = 0.9;
/** Below this radius, in metres, there is nothing left to relax: no road is tighter. */
const ANY_RADIUS = 10;

/**
 * Where the item boxes of a race stand (M9.2, `config.items.rows`): rows across the road, one about every `every`
 * metres and `least` to `most` a lap, each box at one of the `boxes` offsets, in order round the lap.
 *
 * Placed by the race from the finished world, never by the generator, so an island is the same with and without them.
 * The rows stand on samples of the lap, as evenly apart as the limits allow (`spread`): none within `clearStart` of the
 * start line, none within `clearGate` of a lap gate or a tunnel's mouth, none in a tunnel, and none where the road
 * curves tighter than `minRadius`.
 *
 * A lap with no room for as many rows as its length asks for has fewer, down to `least`. Should even `least` not fit,
 * only the bends are relaxed: the radius comes down by a tenth at a time until they do, so the rows stand on bends no
 * tighter than they must. The other limits always hold, so a lap nearly all tunnel would have fewer than `least`.
 */
export function placeBoxes(world: RowsWorld, cfg: Pick<GameConfig, 'items'>): BoxSpot[] {
  const rules = cfg.items.rows;
  const { line } = world.track.candidates[world.track.winnerIndex]!;
  const clear = clearSamples(world, rules);
  const wanted = clamp(Math.round(line.length / rules.every), rules.least, rules.most);
  /** The samples of `wanted` rows, or of as many fewer as fit down to `least`, on bends of `radius` or gentler; null if they do not. */
  const rowsAt = (radius: number, least: number): number[] | null => {
    const open = clear.map((free, i) => free && Math.abs(line.curvature[i]!) * radius <= 1);
    for (let count = wanted; count >= least; count--) {
      const rows = spread(open, count);
      if (rows) return rows;
    }
    return null;
  };
  let rows: number[] | null = null;
  for (let radius = rules.minRadius; rows === null && radius > ANY_RADIUS; radius *= RELAX) rows = rowsAt(radius, rules.least);
  rows ??= rowsAt(0, 1) ?? [];
  return rows.flatMap((sample, row) => rules.boxes.map((off) => ({ row, along: sample * line.spacing, off })));
}

/** For each sample of the lap, whether it is clear of the start line, the lap gates and the tunnels. */
function clearSamples(world: RowsWorld, rules: GameConfig['items']['rows']): boolean[] {
  const { count, spacing } = world.track.candidates[world.track.winnerIndex]!.line;
  const clear = new Array<boolean>(count).fill(true);
  /** Shuts the samples from `first` to `last`, and those nearer than `metres` to either. */
  const shut = (first: number, last: number, metres: number): void => {
    const around = Math.ceil(metres / spacing) - 1;
    for (let i = first - around; i <= last + around; i++) clear[((i % count) + count) % count] = false;
  };
  shut(0, 0, rules.clearStart);
  for (const gate of world.road.lapGates.samples) shut(gate, gate, rules.clearGate);
  for (const span of world.road.tunnels.spans) shut(span.startIndex, span.startIndex + span.sampleCount - 1, rules.clearGate);
  return clear;
}

/**
 * `count` open samples spread round the lap, in order; null when two would stand nearer than `NEAREST` of an even spacing.
 *
 * An even set of places is turned round the lap a sample at a time. At each turn every place moves to the open sample
 * nearest it, and the turn whose rows end up most evenly apart is kept: the least sum of the gaps squared, the first on a
 * tie.
 */
function spread(open: readonly boolean[], count: number): number[] | null {
  const n = open.length;
  const nearest = nearestOpen(open);
  if (!nearest) return null;
  const even = n / count;
  let best: number[] | null = null;
  let bestCost = Infinity;
  for (let turn = 0; turn < even; turn++) {
    const rows = Array.from({ length: count }, (_, k) => nearest[Math.floor(turn + k * even) % n]!).sort((a, b) => a - b);
    let cost = 0;
    let least = Infinity;
    for (let k = 0; k < count; k++) {
      const gap = k + 1 < count ? rows[k + 1]! - rows[k]! : rows[0]! + n - rows[k]!;
      cost += gap * gap;
      least = Math.min(least, gap);
    }
    if (least >= even * NEAREST && cost < bestCost) [best, bestCost] = [rows, cost];
  }
  return best;
}

/** For each sample the open one nearest it round the lap, the earlier on a tie; null when none is open. */
function nearestOpen(open: readonly boolean[]): Int32Array | null {
  const n = open.length;
  if (!open.includes(true)) return null;
  const before = new Int32Array(n);
  const after = new Int32Array(n);
  // Twice round, so the second time each sample knows of the open ones across the start line.
  let last = -Infinity;
  for (let i = -n; i < n; i++) {
    if (open[(i + n) % n]) last = i;
    if (i >= 0) before[i] = i - last;
  }
  let next = Infinity;
  for (let i = 2 * n - 1; i >= 0; i--) {
    if (open[i % n]) next = i;
    if (i < n) after[i] = next - i;
  }
  return Int32Array.from({ length: n }, (_, i) => (before[i]! <= after[i]! ? (i - before[i]! + n) % n : (i + after[i]!) % n));
}
