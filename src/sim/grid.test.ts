import { beforeAll, describe, expect, it } from 'vitest';
import { config } from '../config';
import { generateTrack, generateWorld, type WorldResult } from '../gen';
import { solveBanking } from '../gen/road/banking';
import { solveWidth } from '../gen/road/width';
import { createField } from './field';
import { gridPoses, type LapWorld } from './grid';
import { NEUTRAL_INPUT } from './input';
import { loadRapier, type Rapier } from './physics/rapier';
import { rotate, type Vec3 } from './quat';
import { startPose, type Pose } from './start';
import { startProgress } from './track/progress';

/**
 * The grid (M7.3): up to 8 karts behind the start line, three across, rows behind. Checked over seeds 1 to 200 with the
 * lap alone (its track, banking and widths, as `generateWorld` works them out: 0.1 s a seed, where a whole world takes
 * about 1.4 s), and in the physics on seven whole islands.
 */
const SEEDS = Array.from({ length: 200 }, (_, k) => k + 1);
const { halfWidth, halfLength, halfHeight } = config.car.body;
const above = halfHeight + config.car.suspension.rideHeight;
/** How far inside the road's edge every corner of a kart stands, in metres: the kerbs and walls are outside it. */
const INSIDE_EDGE = 0.5;

/** The lap of a seed, as much of its world as the grid reads, built by the generator's own steps. */
function lapWorld(seed: number): LapWorld & { width: Float64Array } {
  const track = generateTrack(seed, config);
  const { line, sections } = track.candidates[track.winnerIndex]!;
  const width = solveWidth(track.seed, line, sections, track.character.width, config);
  return { track, road: { cross: solveBanking(line, config.road) }, width };
}

/** The four corners of a kart's body on the map, at its middle's height. */
function corners(pose: Pose): Vec3[] {
  return [-1, 1].flatMap((side) =>
    [-1, 1].map((end) => {
      const at = rotate(pose.rotation, { x: side * halfWidth, y: 0, z: end * halfLength });
      return { x: pose.position.x + at.x, y: pose.position.y + at.y, z: pose.position.z + at.z };
    }),
  );
}

/** The gap between two karts' bodies side to side or end to end, in the first kart's own directions, in metres. */
function gapBetween(a: Pose, b: Pose): number {
  const d = { x: b.position.x - a.position.x, y: b.position.y - a.position.y, z: b.position.z - a.position.z };
  const right = rotate(a.rotation, { x: 1, y: 0, z: 0 });
  const back = rotate(a.rotation, { x: 0, y: 0, z: 1 });
  const across = Math.abs(d.x * right.x + d.y * right.y + d.z * right.z);
  const along = Math.abs(d.x * back.x + d.y * back.y + d.z * back.z);
  return Math.max(across - 2 * halfWidth, along - 2 * halfLength);
}

describe('gridPoses on seeds 1 to 200, 2 to 8 karts (M7.3)', () => {
  let laps: Array<LapWorld & { width: Float64Array; seed: number }>;
  beforeAll(() => {
    laps = SEEDS.map((seed) => ({ ...lapWorld(seed), seed }));
  }, 180_000);

  it('gives one pose a kart, the first slots of the full grid, slot 0 the front row middle at the time trial start', () => {
    for (const lap of laps) {
      const eight = gridPoses(lap, config, 8);
      expect(eight).toHaveLength(8);
      for (let count = 2; count <= 8; count++) expect(gridPoses(lap, config, count), `seed ${lap.seed}, ${count} karts`).toEqual(eight.slice(0, count));
    }
    // Slot 0 is where the time trial's one car stands.
    for (const lap of laps) expect(gridPoses(lap, config, 2)[0], `seed ${lap.seed}`).toEqual(startPose(lap, config));
  });

  it('puts every kart on the road, behind the line, inside the level 30 m, clear of the kerbs and walls, at the road height', () => {
    let worst = Infinity;
    for (const lap of laps) {
      const { line, profile } = lap.track.candidates[lap.track.winnerIndex]!;
      const L = line.length;
      for (const [slot, pose] of gridPoses(lap, config, 8).entries()) {
        const where = `seed ${lap.seed} slot ${slot}`;
        for (const corner of corners(pose)) {
          const place = startProgress(line, corner.x, corner.z, config.sim.progress);
          // Behind the line: along is just under the lap's length; how far behind it, in metres.
          const behind = L - place.along;
          expect(behind, `${where}: behind the line`).toBeGreaterThan(0);
          expect(behind, `${where}: inside the level start area`).toBeLessThanOrEqual(config.road.start.before);
          const room = lap.width[place.near]! / 2 - Math.abs(place.off);
          worst = Math.min(worst, room);
          expect(room, `${where}: on the road, ${INSIDE_EDGE} m inside its edge`).toBeGreaterThanOrEqual(INSIDE_EDGE);
        }
        // Standing on the road's surface at its ride height: the road's height there, tilted with its banking.
        const middle = startProgress(line, pose.position.x, pose.position.z, config.sim.progress);
        const place = middle.along / line.spacing;
        const i = Math.floor(place) % line.count;
        const j = (i + 1) % line.count;
        const road = profile.height[i]! + (profile.height[j]! - profile.height[i]!) * (place - Math.floor(place)) + lap.road.cross[i]! * middle.off;
        const up = rotate(pose.rotation, { x: 0, y: 1, z: 0 });
        expect(Math.abs(pose.position.y - (road + above * up.y)), `${where}: at ride height over the road`).toBeLessThan(0.05);
      }
    }
    // The least room any corner of any kart had to the road's edge, for the record.
    expect(worst).toBeGreaterThan(INSIDE_EDGE);
  });

  it('keeps every kart at least 2 m from every other', () => {
    for (const lap of laps) {
      const poses = gridPoses(lap, config, 8);
      for (let a = 0; a < poses.length; a++) {
        for (let b = 0; b < poses.length; b++) {
          if (a !== b) expect(gapBetween(poses[a]!, poses[b]!), `seed ${lap.seed} slots ${a} and ${b}`).toBeGreaterThanOrEqual(2);
        }
      }
    }
  });
});

describe('the grid in the physics (M7.3)', () => {
  let rapier: Rapier;
  // The usual five, and the two starts banked over 2% across (116 and 186, STATE.md).
  const seeds = [1, 7, 42, 100, 116, 186, 2024];
  let worlds: WorldResult[];
  beforeAll(async () => {
    rapier = await loadRapier();
    worlds = seeds.map((seed) => generateWorld(seed, config));
  }, 180_000);

  it('works out the lap as the whole world has it, so the check over 200 seeds is the real one', () => {
    for (const world of worlds) {
      const lap = lapWorld(world.seed);
      expect(lap.road.cross).toEqual(world.road.cross);
      expect(lap.width).toEqual(world.road.width);
      expect(gridPoses(lap, config, 8)).toEqual(gridPoses(world, config, 8));
    }
  });

  it('stands 8 karts still on four wheels on the road through the countdown, touching nothing', () => {
    for (const world of worlds) {
      const poses = gridPoses(world, config, 8);
      const field = createField(rapier, world, config, { starts: poses, race: true });
      for (let step = 0; step < 60; step++) field.step(poses.map(() => NEUTRAL_INPUT));
      for (const [slot, state] of field.states().entries()) {
        const where = `seed ${world.seed} slot ${slot}`;
        expect(state.touch, `${where}: touching`).toBeNull();
        for (const wheel of state.wheels) {
          expect(wheel.touching, `${where}: a wheel off the ground`).toBe(true);
          expect(wheel.surface, `${where}: a wheel's surface`).toBe('road');
        }
        const start = poses[slot]!.position;
        expect(Math.hypot(state.position.x - start.x, state.position.y - start.y, state.position.z - start.z), `${where}: moved`).toBeLessThan(0.05);
      }
      field.free();
    }
  });
});
