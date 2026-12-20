import type { PhysicsConfig } from '../config';
import { rotate } from './quat';
import { poseBehind, type LapWorld, type Pose } from './start';

export type { LapWorld } from './start';

/**
 * Where each kart of a race stands before "go" (M7.3): slot 0 the front row's middle, exactly where the time trial's one
 * car stands (`startPose`), then across the row in `racers.grid.lanes` order, then the next row, `racers.grid.rowGap`
 * metres further back. Each kart faces along the lap, tipped with the road, at its ride height: the pose behind the start
 * line at its row's distance, moved across along the kart's own right, which leans with the road's banking.
 *
 * Pure: the same island, config and count give the same poses everywhere. Which slot is the player's is the page's
 * choice (M7.5), never the simulation's.
 */
export function gridPoses(world: LapWorld, cfg: PhysicsConfig, count: number): Pose[] {
  const { lanes, rowGap } = cfg.racers.grid;
  const { line } = world.track.candidates[world.track.winnerIndex]!;
  /** A row's pose on the centre line: the first exactly the time trial's; each further one at its own sample, so it leans with the road's banking there (seed 186's start is banked 2.7%, and the bank changes behind it). */
  const rowPose = (row: number): Pose => {
    if (row === 0) return poseBehind(world, cfg, 0, cfg.sim.start.back);
    const along = line.length - cfg.sim.start.back - rowGap * row;
    // The sample at or just past that point, and the pose that little way behind it (as `checkpointPose` does).
    const sample = Math.ceil(along / line.spacing);
    return poseBehind(world, cfg, sample % line.count, sample * line.spacing - along);
  };
  return Array.from({ length: count }, (_, slot) => {
    const row = Math.floor(slot / lanes.length);
    const pose = rowPose(row);
    const lane = lanes[slot % lanes.length]!;
    if (lane === 0) return pose;
    const side = rotate(pose.rotation, { x: lane, y: 0, z: 0 });
    return { position: { x: pose.position.x + side.x, y: pose.position.y + side.y, z: pose.position.z + side.z }, rotation: pose.rotation };
  });
}
