import { beforeAll, describe, expect, it } from 'vitest';
import { config } from '../../config';
import { generateWorld, type WorldResult } from '../../gen';
import { placeOnLap } from '../track/progress';
import { roadPoint } from './road';

let worlds: WorldResult[];
beforeAll(() => {
  // A hilly seed, a mountain one, and one with bridges and tunnels among them.
  worlds = [7, 1, 13].map((seed) => generateWorld(seed, config));
}, 60_000);

describe('a point on the road (M9.1)', () => {
  it('is where the lap says it is: found again at the same distance along and across', () => {
    for (const world of worlds) {
      const { line } = world.track.candidates[world.track.winnerIndex]!;
      for (let along = 3.3; along < line.length; along += 97.7) {
        for (const off of [-8, 0, 4.5]) {
          const { position } = roadPoint(world, along, off);
          const found = placeOnLap(line, position.x, position.z, Math.floor(along / line.spacing), config.sim.progress);
          expect(Math.abs(found.along - along), `seed ${world.seed} at ${along}, ${off}`).toBeLessThan(0.6);
          expect(Math.abs(found.off - off)).toBeLessThan(0.3);
        }
      }
    }
  });

  it('is on the road\'s own surface at a sample, banked, and held to the road\'s edge in height', () => {
    for (const world of worlds) {
      const { line, profile } = world.track.candidates[world.track.winnerIndex]!;
      const { cross, width } = world.road;
      for (let i = 0; i < line.count; i += 41) {
        const half = width[i]! / 2;
        expect(roadPoint(world, i * line.spacing, 0).position.y).toBeCloseTo(profile!.height[i]!, 6);
        expect(roadPoint(world, i * line.spacing, 5).position.y).toBeCloseTo(profile!.height[i]! + cross[i]! * 5, 6);
        expect(roadPoint(world, i * line.spacing, half + 20).position.y).toBeCloseTo(profile!.height[i]! + cross[i]! * half, 6);
      }
    }
  });

  it('faces along the lap, its right to the right, both of length one and square to each other', () => {
    const world = worlds[0]!;
    const { line } = world.track.candidates[world.track.winnerIndex]!;
    for (let along = 0; along < line.length; along += 50) {
      const { forward: f, right: r } = roadPoint(world, along, 2);
      expect(f.x * f.x + f.y * f.y + f.z * f.z).toBeCloseTo(1, 9);
      expect(r.x * r.x + r.y * r.y + r.z * r.z).toBeCloseTo(1, 9);
      expect(f.x * r.x + f.y * r.y + f.z * r.z).toBeCloseTo(0, 9);
      const i = Math.floor(along / line.spacing) % line.count;
      expect(f.x * line.tx[i]! + f.z * line.tz[i]!).toBeGreaterThan(0.95);
      expect(-r.x * line.tz[i]! + r.z * line.tx[i]!).toBeGreaterThan(0.95);
    }
  });

  it('goes round the lap: past its end, and behind its start', () => {
    const world = worlds[0]!;
    const { line } = world.track.candidates[world.track.winnerIndex]!;
    const near = (a: { x: number; z: number }, b: { x: number; z: number }): number => Math.abs(a.x - b.x) + Math.abs(a.z - b.z);
    expect(near(roadPoint(world, line.length + 12, 3).position, roadPoint(world, 12, 3).position)).toBeLessThan(1e-6);
    expect(near(roadPoint(world, -12, 3).position, roadPoint(world, line.length - 12, 3).position)).toBeLessThan(1e-6);
  });
});
