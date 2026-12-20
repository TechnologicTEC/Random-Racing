import { beforeAll, describe, expect, it } from 'vitest';
import { config } from '../../config';
import { createHasher } from '../../core/hash';
import { generateWorld, type WorldResult } from '../../gen';
import type { CornerSection } from '../../gen/types';
import { createField, type CarState, type Field } from '../field';
import { makeInput } from '../input';
import { loadRapier, type Rapier } from '../physics/rapier';
import { rotate } from '../quat';
import { packRun } from '../record';
import { poseBehind, startPose, type Pose } from '../start';
import { botWallHits } from '../../testing/racingRuns';
import { BOT, botRecord, slideCorners } from './bot';
import { catchUpPace, createRacer, laneLine, laneShares, type Racer, type Skill } from './racer';

/** A computer racer (M7.4a): the bot driving its own lane, passing slower karts. Seed 7, a hilly seed. */
let rapier: Rapier;
let world: WorldResult;
beforeAll(async () => {
  rapier = await loadRapier();
  world = generateWorld(7, config);
}, 60_000);

const perSecond = config.sim.stepsPerSecond;
const winnerOf = (w: WorldResult) => w.track.candidates[w.track.winnerIndex]!;

/** A kart at rest `metres` behind the start line (negative: past it), `across` metres right of the centre line. */
function poseAt(metres: number, across: number, on: WorldResult = world): Pose {
  const { line } = winnerOf(on);
  const along = (((line.length - metres) % line.length) + line.length) % line.length;
  const sample = Math.ceil(along / line.spacing);
  const pose = poseBehind(on, config, sample % line.count, sample * line.spacing - along);
  const side = rotate(pose.rotation, { x: across, y: 0, z: 0 });
  return { position: { x: pose.position.x + side.x, y: pose.position.y + side.y, z: pose.position.z + side.z }, rotation: pose.rotation };
}

/** Drives a field, a racer for each kart, for up to some seconds, calling `each` after every step; `each` returning true stops it. */
function race(field: Field, racers: readonly Racer[], seconds: number, each?: (states: CarState[]) => boolean | void): void {
  let states = field.states();
  for (let i = 0; i < Math.round(seconds * perSecond); i++) {
    field.step(racers.map((racer, k) => makeInput(racer(k, states))));
    states = field.states();
    if (each?.(states) === true) return;
  }
}

/** Metres `b` is ahead of `a` round the lap, the nearer way. */
function aheadOf(a: CarState, b: CarState): number {
  const length = winnerOf(world).line.length;
  let d = (b.progress!.along - a.progress!.along) % length;
  if (d > length / 2) d -= length;
  else if (d <= -length / 2) d += length;
  return d;
}

describe('the bot under the racers (M7.4a)', () => {
  it('is untouched: its numbers, and its ghost on seed 7 byte for byte', () => {
    expect(BOT).toEqual({
      reach: 80,
      aimBase: 6,
      aimPerSpeed: 0.5,
      band: 0.5,
      brakePer: 2,
      slideBrake: 0.9,
      lapLimit: 300,
      slideFrom: 10,
      against: 1 / 500,
      slideAim: 12,
      releaseDegrees: 15,
      pickSide: 0.05,
    });
    const bytes = packRun(botRecord(rapier, world, config)!);
    // Pinned on M7.3's commit (937004d), before the racers were built.
    expect(bytes.length).toBe(74_424);
    expect(createHasher().numbers(bytes).digest()).toBe('ae80e040');
  }, 120_000);
});

describe('laneLine (M7.4a)', () => {
  it('moves the centre line across, keeping its samples and directions, each corner as tight as the lane has it', () => {
    const { line } = winnerOf(world);
    const right = laneLine(line, 4);
    const left = laneLine(line, -4);
    expect(right.count).toBe(line.count);
    expect(right.spacing).toBe(line.spacing);
    expect(right.length).toBe(line.length);
    let corners = 0;
    for (let i = 0; i < line.count; i++) {
      // 4 m to the right of the direction of travel, (-tz, tx).
      expect(right.x[i]).toBeCloseTo(line.x[i]! - 4 * line.tz[i]!, 9);
      expect(right.z[i]).toBeCloseTo(line.z[i]! + 4 * line.tx[i]!, 9);
      expect(left.x[i]).toBeCloseTo(line.x[i]! + 4 * line.tz[i]!, 9);
      expect(right.tx[i]).toBe(line.tx[i]);
      expect(right.tz[i]).toBe(line.tz[i]);
      const c = line.curvature[i]!;
      if (Math.abs(c) < 1 / 200) continue;
      corners++;
      // A right-hander (curving positive) is 4 m tighter in the right lane and 4 m wider in the left; a left-hander the other way.
      expect(1 / right.curvature[i]!).toBeCloseTo(1 / c - 4, 6);
      expect(1 / left.curvature[i]!).toBeCloseTo(1 / c + 4, 6);
    }
    expect(corners).toBeGreaterThan(50);
  });
});

describe('laneShares (M7.4a)', () => {
  it('brings the lanes to the centre line through every tight drift corner, easing in before it and out after it', () => {
    const { line, sections } = winnerOf(world);
    const corners = slideCorners(sections, config);
    const share = laneShares(line, corners, config);
    const { single, merge } = config.racers.pass;
    const n = line.count;
    const tight = corners.filter((c) => c.minRadius <= single);
    expect(tight.length).toBeGreaterThan(0);
    for (const c of tight) {
      // From the press (`slideFrom` before the corner) to the corner's end, single file.
      for (let k = c.startIndex - Math.round(BOT.slideFrom / line.spacing); k < c.startIndex + c.sampleCount; k++) expect(share[((k % n) + n) % n]).toBe(0);
    }
    // Every share between 0 and 1, changing by no more than one easing step from a sample to the next.
    const step = 1 / (Math.round(merge / line.spacing) + 1);
    for (let i = 0; i < n; i++) {
      expect(share[i]).toBeGreaterThanOrEqual(0);
      expect(share[i]).toBeLessThanOrEqual(1);
      expect(Math.abs(share[i]! - share[(i + 1) % n]!)).toBeLessThanOrEqual(step + 1e-12);
    }
    // A good part of the lap keeps its lanes whole (seed 7 is twisty: 44%), and all of it with no tight drift corner.
    expect(share.filter((part) => part === 1).length).toBeGreaterThan(n / 3);
    expect(laneShares(line, [], config).every((part) => part === 1)).toBe(true);
  });
});

describe('a racer (M7.4a)', () => {
  it.each([7, 2])('drives along its own lane, settled into it on the straights where the lanes are whole: seed %i', (seed) => {
    const on = seed === 7 ? world : generateWorld(seed, config);
    const { line, sections } = winnerOf(on);
    // On each straight, the last point at least 60 m into it with the lanes whole (`laneShares`) for the 60 m before it
    // and 30 m after it: out of a slide the kart is carried wide, as the bot is, where the lanes come together for a corner
    // in single file it leaves its lane, and at a straight's very end it is already turning in for the next corner.
    const n = line.count;
    const share = laneShares(line, slideCorners(sections, config), config);
    const [before, after] = [Math.round(60 / line.spacing), Math.round(30 / line.spacing)];
    const whole = (from: number, to: number): boolean => {
      for (let k = from; k <= to; k++) if (share[((k % n) + n) % n] !== 1) return false;
      return true;
    };
    const ends = new Set<number>();
    for (const s of sections) {
      if (s.type !== 'straight') continue;
      for (let at = s.sampleCount - 1 - after; at >= before; at--) {
        const i = s.startIndex + at;
        if (whole(i - before, i + after)) {
          ends.add(i % n);
          break;
        }
      }
    }
    expect(ends.size).toBeGreaterThanOrEqual(1);
    for (const lane of [-4, 4]) {
      const field = createField(rapier, on, config, { starts: [poseAt(config.sim.start.back, lane, on)] });
      const racer = createRacer(on, config, { lane, skill: 'normal', pace: 1 });
      const seen = new Map<number, number>();
      race(field, [racer], 60, ([state]) => {
        const p = state!.progress!;
        if (ends.has(p.near) && !seen.has(p.near)) seen.set(p.near, p.off);
      });
      expect(seen.size, `lane ${lane}`).toBe(ends.size);
      for (const [sample, off] of seen) expect(Math.abs(off - lane), `lane ${lane} at sample ${sample}: ${off.toFixed(2)} m`).toBeLessThan(0.5);
      field.free();
    }
  }, 30_000);

  it('brakes for its own lane: slower round the inside of a corner it takes on grip than round the outside', () => {
    const { line, sections } = winnerOf(world);
    const sliding = new Set(slideCorners(sections, config).map((c) => c.startIndex));
    // The tightest corner it takes on grip, tight enough to brake for at top speed.
    const corner = sections
      .filter((s): s is CornerSection => s.type === 'corner' && !sliding.has(s.startIndex) && s.minRadius < 120)
      .sort((a, b) => a.minRadius - b.minRadius)[0]!;
    expect(corner).toBeDefined();
    const inside = corner.direction === 'right' ? 5 : -5;
    const slowest = (lane: number): number => {
      const field = createField(rapier, world, config, { starts: [poseAt(config.sim.start.back, lane)] });
      const racer = createRacer(world, config, { lane, skill: 'normal', pace: 1 });
      let least = Infinity;
      let seen = false;
      race(field, [racer], 150, ([state]) => {
        const k = state!.progress!.near;
        const into = (((k - corner.startIndex) % line.count) + line.count) % line.count;
        if (into < corner.sampleCount) [least, seen] = [Math.min(least, state!.speed), true];
        else if (seen) return true;
      });
      field.free();
      return least;
    };
    const [inner, outer] = [slowest(inside), slowest(-inside)];
    expect(inner, `a ${corner.minRadius.toFixed(0)} m corner: inside ${inner.toFixed(1)} m/s, outside ${outer.toFixed(1)}`).toBeLessThan(outer - 0.5);
  }, 60_000);

  it('moves to a free lane to pass a slower kart ahead in its own, and back again once past', () => {
    // Kart 0 crawls at 40% of top speed in the middle lane, 30 m ahead of kart 1, which drives flat out in the same lane.
    const field = createField(rapier, world, config, { starts: [poseAt(-10, 0), poseAt(20, 0)] });
    const slow = createRacer(world, config, { lane: 0, skill: 'normal', pace: 0.4 });
    const fast = createRacer(world, config, { lane: 0, skill: 'normal', pace: 1 });
    let widest = 0;
    let touched = false;
    let passedAt = -1;
    let back = false;
    race(field, [slow, fast], 20, ([a, b]) => {
      if (a!.touch === 'kart' || b!.touch === 'kart') touched = true;
      if (passedAt < 0) widest = Math.max(widest, Math.abs(b!.progress!.off));
      if (passedAt < 0 && aheadOf(a!, b!) > 5) passedAt = b!.step;
      // Back in its own lane once past, before the first slide carries it wide.
      back ||= passedAt > 0 && b!.drift.phase === 'none' && Math.abs(b!.progress!.off) < 0.5;
      return back;
    });
    expect(touched, 'the karts met').toBe(false);
    expect(passedAt, 'kart 1 got past').toBeGreaterThan(0);
    expect(widest, 'kart 1 pulled out a lane').toBeGreaterThan(2.5);
    expect(back, 'kart 1 back in its own lane').toBe(true);
    field.free();
  });

  it('goes round a slower kart off its lane through the room beside it, when every lane is taken (M7.7b)', () => {
    // Tane, after the check-in: racers queued behind his kart rather than passing. Three slow karts across the road, one in
    // each outer lane and one 1.5 m right of the middle (as a player drives, between lanes): every lane is taken, but there
    // is room between the left one and the middle one. A fast kart comes up behind the middle one.
    const field = createField(rapier, world, config, { starts: [poseAt(-10, -4), poseAt(-10, 1.5), poseAt(-10, 4), poseAt(20, 0)] });
    const racers = [-4, 1.5, 4].map((lane) => createRacer(world, config, { lane, skill: 'normal', pace: 0.4 }));
    racers.push(createRacer(world, config, { lane: 0, skill: 'normal', pace: 1 }));
    let touched = false;
    let passedAt = -1;
    race(field, racers, 20, (states) => {
      if (states.some((s) => s.touch === 'kart')) touched = true;
      if (passedAt < 0 && aheadOf(states[1]!, states[3]!) > 5) passedAt = states[3]!.step;
      return passedAt > 0;
    });
    expect(touched, 'a kart met another').toBe(false);
    expect(passedAt, 'the fast kart got past').toBeGreaterThan(0);
    field.free();
  });

  it("never slows for your kart (kart 0) while you race: it drives its own line round it, bumping it if need be (M7.7b)", () => {
    // Tane, racing Hard on seed 7: stopped just before a corner, the racers slowed and crept round the player's kart. They should
    // take the corner as they would, and may bump the player's kart out of the way. Another kart standing in its way it
    // still comes up to slowly and creeps round, as on the grid. Three karts stand still abreast, one in each lane (as the
    // lanes come together for a tight corner, every way past is taken), 30 m ahead of a racer driving flat out in the
    // middle lane: its speed 6 m short of the middle kart.
    const levelAt = (player: boolean): number => {
      // The middle kart is kart 0, the player's, or kart 1 with the racer as kart 0.
      const [standing, mover] = player ? [0, 1] : [1, 0];
      const starts: Pose[] = [];
      starts[standing] = poseAt(-10, 0);
      starts[mover] = poseAt(20, 0);
      starts.push(poseAt(-10, -4), poseAt(-10, 4));
      const racers: Racer[] = starts.map(() => () => ({}));
      racers[mover] = createRacer(world, config, { lane: 0, skill: 'normal', pace: 1 });
      const field = createField(rapier, world, config, { starts });
      let speed = -1;
      race(field, racers, 15, (states) => {
        if (aheadOf(states[mover]!, states[standing]!) < 6) {
          speed = states[mover]!.speed;
          return true;
        }
      });
      field.free();
      return speed;
    };
    const [past, other] = [levelAt(true), levelAt(false)];
    expect(other, 'came up to the standing kart').toBeGreaterThan(0);
    expect(other, `round another kart standing still: ${other.toFixed(1)} m/s`).toBeLessThan(10);
    expect(past, `round your kart standing still: ${past.toFixed(1)} m/s`).toBeGreaterThan(20);
  });

  it('follows a kart it cannot get past, braking rather than hitting it', () => {
    // Three slow karts abreast fill the only three lanes; a fast one comes up behind the middle one.
    const narrow = { ...config, racers: { ...config.racers, lanes: [-4, 0, 4] } };
    const field = createField(rapier, world, narrow, { starts: [poseAt(-10, -4), poseAt(-10, 0), poseAt(-10, 4), poseAt(20, 0)] });
    const racers = [-4, 0, 4].map((lane) => createRacer(world, narrow, { lane, skill: 'normal', pace: 0.4 }));
    racers.push(createRacer(world, narrow, { lane: 0, skill: 'normal', pace: 1 }));
    let touched = false;
    let nearest = Infinity;
    // Six seconds: the pack reaches its own pace and the fast kart catches it, before the first corner.
    race(field, racers, 6, (states) => {
      if (states.some((s) => s.touch === 'kart')) touched = true;
      nearest = Math.min(nearest, aheadOf(states[3]!, states[1]!));
    });
    const states = field.states();
    expect(touched, 'a kart met another').toBe(false);
    // Still behind the pack, and down to its speed.
    for (const k of [0, 1, 2]) expect(aheadOf(states[3]!, states[k]!), `behind kart ${k}`).toBeGreaterThan(0);
    expect(nearest).toBeGreaterThan(3);
    expect(states[3]!.speed).toBeLessThan(states[1]!.speed + 2);
  });
});

describe('skill (M7.4b)', () => {
  it('slides through the drift corners at Normal and Hard, and never at Easy', () => {
    for (const skill of ['easy', 'normal', 'hard'] as Skill[]) {
      const field = createField(rapier, world, config, { starts: [poseAt(config.sim.start.back, 0)] });
      const racer = createRacer(world, config, { lane: 0, skill, pace: 1 });
      let slid = false;
      race(field, [racer], 70, ([state]) => {
        slid ||= state!.drift.phase === 'slide';
      });
      expect(slid, skill).toBe(skill !== 'easy');
      field.free();
    }
  }, 60_000);

  it('comes out of a slide tighter than its circle without running wide into the wall (M7.7c)', () => {
    // Seed 8's 22 m drift corners are tighter than a slide's tightest circle (28 m), so a kart drifts outward all through
    // the slide; where the bot lets go it is heading out from the road at 33 to 35 m/s, too fast to turn back on grip.
    // A Hard racer cornering nearer its limit than the bot (margin 1.0), alone for 3 laps, touched the outside wall at both
    // corners' exits on every lap: 6 touches to the bot's own 1.
    const eight = generateWorld(8, config);
    const quick = { ...config, racers: { ...config.racers, skill: { ...config.racers.skill, hard: { ...config.racers.skill.hard, margin: 1, pace: 1 } } } };
    const field = createField(rapier, eight, quick, { starts: [startPose(eight, quick)], race: true });
    const racer = createRacer(eight, quick, { lane: 0, skill: 'hard', pace: 1 });
    let walls = 0;
    let last: CarState['touch'] = null;
    race(field, [racer], 3 * 60, ([state]) => {
      if (state!.race!.phase === 'racing' && state!.touch !== last && (state!.touch === 'wall' || state!.touch === 'gate')) walls++;
      last = state!.touch;
      return state!.race!.phase === 'finished';
    });
    expect(field.states()[0]!.race!.phase).toBe('finished');
    expect(walls).toBeLessThanOrEqual(botWallHits(rapier, eight, config));
    field.free();
  }, 120_000);
});

describe('catch-up (M7.4b)', () => {
  it("moves a racer's pace by up to its share with its distance behind the player, never past the kart's own", () => {
    const { share, distance } = config.racers.catchUp;
    expect(catchUpPace(0.9, 0, config)).toBe(0.9);
    expect(catchUpPace(0.9, distance, config)).toBeCloseTo(0.9 * (1 + share), 12);
    expect(catchUpPace(0.9, -distance, config)).toBeCloseTo(0.9 * (1 - share), 12);
    expect(catchUpPace(0.9, distance / 2, config)).toBeCloseTo(0.9 * (1 + share / 2), 12);
    // Held there beyond the distance, and never past the kart's own top speed.
    expect(catchUpPace(0.9, 3 * distance, config)).toBe(catchUpPace(0.9, distance, config));
    expect(catchUpPace(0.9, -3 * distance, config)).toBe(catchUpPace(0.9, -distance, config));
    expect(catchUpPace(0.995, distance, config)).toBe(1);
  });

  it('drives a racer 300 m behind the player at a higher pace than level with it, and one 300 m ahead at a lower one', () => {
    // One Normal racer from the start, the player kept the same distance ahead of it all the while: a made-up kart 0, the
    // racer's own state moved along the lap and 30 m off to its side, so it is never in the racer's way.
    const { line } = winnerOf(world);
    // The most speed it reaches in its first 8 s: up the start straight and through the first slide, before the corners
    // after it, where a slide that goes a little differently can cost more than the pace gains.
    // A spread of 0.97 (M7.7c: Normal is at 0.98 of the kart's top speed, which leaves catch-up only 2% before the kart's
    // own; at 0.95, as Normal was, it has its whole 3%).
    const fastest = (ahead: number): number => {
      const field = createField(rapier, world, config, { starts: [poseAt(config.sim.start.back, 0)] });
      const racer = createRacer(world, config, { lane: 0, skill: 'normal', pace: 0.97 });
      let most = 0;
      let state = field.states()[0]!;
      for (let i = 0; i < 8 * perSecond; i++) {
        const along = (((state.progress!.along + ahead) % line.length) + line.length) % line.length;
        const player = { ...state, progress: { ...state.progress!, along, off: 30 } };
        field.step([makeInput(racer(1, [player, state]))]);
        state = field.states()[0]!;
        most = Math.max(most, state.speed);
      }
      field.free();
      return most;
    };
    const [behind, level, ahead] = [fastest(300), fastest(0), fastest(-300)];
    expect(behind, `${behind.toFixed(2)} m/s against ${level.toFixed(2)} level`).toBeGreaterThan(level + 0.5);
    expect(ahead, `${ahead.toFixed(2)} m/s against ${level.toFixed(2)} level`).toBeLessThan(level - 0.5);
  });
});
