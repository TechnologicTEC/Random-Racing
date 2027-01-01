import type { WorldResult } from '../../gen/types';
import type { Vec3 } from '../quat';
import { cross, dot, scale, sub, unit } from '../vec';

/** As much of a world as a point on its road reads: the lap (its centre line and height profile), and the road's banking and width. */
export type RoadWorld = Pick<WorldResult, 'track'> & { road: Pick<WorldResult['road'], 'cross' | 'width'> };

/** A point on the road's surface, and how the road lies there. */
export interface RoadPoint {
  position: Vec3;
  /** Along the lap, up or down with the road's slope; one long. */
  forward: Vec3;
  /** Across the road to the right, tipped with its banking; one long, square to `forward`. */
  right: Vec3;
}

/**
 * The point `along` metres round the lap and `off` metres right of the centre line, on the road as it is driven and drawn
 * (`road/ribbon.ts`): for the item boxes and everything an item leaves on the road (M9.1). Read between the two samples
 * either side. Past the road's edge its height stays the edge's. Any distance is taken round the lap.
 *
 * Not from the ground's height field, which is sunk under the road and lies far below a bridge.
 */
export function roadPoint(world: RoadWorld, along: number, off: number): RoadPoint {
  const { line, profile } = world.track.candidates[world.track.winnerIndex]!;
  const { cross: bank, width } = world.road;
  const n = line.count;
  const at = (((along % line.length) + line.length) % line.length) / line.spacing;
  const whole = Math.min(Math.floor(at), n - 1);
  const part = at - whole;
  const i = whole;
  const j = (whole + 1) % n;
  const mix = (list: Float64Array): number => list[i]! + (list[j]! - list[i]!) * part;
  const tx = mix(line.tx);
  const tz = mix(line.tz);
  const lean = mix(bank);
  const half = mix(width) / 2;
  const height = profile!.height;
  const slope = (height[j]! - height[i]!) / line.spacing;
  const flat = Math.sqrt(tx * tx + tz * tz);
  const forward = unit({ x: tx / flat, y: slope, z: tz / flat });
  // Right of the direction of travel is (-tz, tx) on the map; the banking lifts it.
  const across = { x: -tz / flat, y: lean, z: tx / flat };
  return {
    position: { x: mix(line.x) - (tz / flat) * off, y: mix(height) + lean * Math.max(-half, Math.min(half, off)), z: mix(line.z) + (tx / flat) * off },
    forward,
    right: unit(sub(across, scale(forward, dot(across, forward)))),
  };
}

/** The road's own up at a point of it: square to its slope and its banking. */
export function roadUp(point: RoadPoint): Vec3 {
  return cross(point.right, point.forward);
}
