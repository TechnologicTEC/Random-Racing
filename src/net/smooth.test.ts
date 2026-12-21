import { beforeAll, describe, expect, it } from 'vitest';
import { config } from '../config';
import { createRng } from '../core/rng';
import { generateWorld } from '../gen';
import { createBot } from '../sim/bot/bot';
import type { CarState } from '../sim/field';
import { makeInput } from '../sim/input';
import { loadRapier } from '../sim/physics/rapier';
import type { Quat, Vec3 } from '../sim/quat';
import { createSim } from '../sim/sim';
import { packKarts, unpackBinary } from './protocol';
import { BEHIND_RATE, createSmoother, DRAW_AHEAD_S, FADE_OUT_MS } from './smooth';
import type { DrawnKart, KartRecord, Smoother } from './types';

const cfg = config.online;
const BEHIND = cfg.drawBehind * 1000;
const STEP_MS = 1000 / config.sim.stepsPerSecond;

// ---------------------------------------------------------------- Helpers

const vec = (x: number, y: number, z: number): Vec3 => ({ x, y, z });
const IDENTITY: Quat = { x: 0, y: 0, z: 0, w: 1 };
const sub = (a: Vec3, b: Vec3): Vec3 => vec(a.x - b.x, a.y - b.y, a.z - b.z);
const dot = (a: Vec3, b: Vec3): number => a.x * b.x + a.y * b.y + a.z * b.z;
const len = (a: Vec3): number => Math.sqrt(dot(a, a));
const scaled = (a: Vec3, k: number): Vec3 => vec(a.x * k, a.y * k, a.z * k);
const dist = (a: Vec3, b: Vec3): number => len(sub(a, b));
const lerp = (a: Vec3, b: Vec3, t: number): Vec3 => vec(a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t, a.z + (b.z - a.z) * t);
/** A turn about the vertical by `angle` radians (test files may use Math.sin). */
const yaw = (angle: number): Quat => ({ x: 0, y: Math.sin(angle / 2), z: 0, w: Math.cos(angle / 2) });
/** The angle between two turns, in radians. */
const turnAngle = (a: Quat, b: Quat): number => 2 * Math.acos(Math.min(1, Math.abs(a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w)));

function record(time: number, position: Vec3, velocity: Vec3 = vec(0, 0, 0), extra: Partial<KartRecord> = {}): KartRecord {
  return {
    slot: 2,
    time,
    position,
    rotation: IDENTITY,
    velocity,
    spin: vec(0, 0, 0),
    steer: 0,
    drift: { phase: 'none', dir: 0, tier: 0, boostTier: 0 },
    flags: { passing: false, respawning: false },
    race: { phase: 'racing', started: true, missed: false, laps: 0, next: 1, along: 0, total: 0 },
    item: 0,
    effect: 0,
    ...extra,
  };
}

/**
 * Records along x at `speed` m/s, one every 50 ms from 0 to `until` (but not those `skip` says), each arriving `age` ms
 * after it was taken: the function given back adds to the smoother those arrived by `now`.
 */
function stream(smoother: Smoother, speed: number, age: number, until: number, skip: (t: number) => boolean = () => false): (now: number) => void {
  let next = 0;
  return (now) => {
    for (; next <= until && next + age <= now; next += 50) {
      if (!skip(next)) smoother.add(record(next, vec((speed * next) / 1000, 0, 0), vec(speed, 0, 0)), next + age);
    }
  };
}

/** A kart's state as its own computer would send it, at shared-clock `time`. */
function recordOf(state: CarState, time: number): KartRecord {
  const race = state.race!;
  return {
    slot: 3,
    time,
    position: { ...state.position },
    rotation: { ...state.rotation },
    velocity: { ...state.velocity },
    spin: { ...state.spin },
    steer: state.input.steer,
    drift: { phase: state.drift.phase, dir: state.drift.dir, tier: state.drift.tier, boostTier: state.drift.boostTier },
    flags: { passing: false, respawning: false },
    race: { phase: race.phase, started: race.started, missed: race.missed, laps: race.laps.length, next: race.next, along: 0, total: race.total },
    item: 0,
    effect: 0,
  };
}

// ---------------------------------------------------------------- Plain cases

describe('createSmoother', () => {
  it('has nothing to draw, bump into or report before a record arrives', () => {
    const smoother = createSmoother(cfg);
    expect(smoother.drawn(1000)).toBeNull();
    expect(smoother.ahead(1000)).toBeNull();
    expect(smoother.latest()).toBeNull();
    expect(smoother.silentFor(1000)).toBe(Infinity);
  });

  it('draws a lone record where it was, drawBehind after it was taken', () => {
    const smoother = createSmoother(cfg);
    const only = record(5000, vec(10, 2, -4), vec(0, 0, 0), { steer: 40 });
    smoother.add(only, 5060);
    const drawn = smoother.drawn(5000 + BEHIND)!;
    expect(drawn.position).toEqual(vec(10, 2, -4));
    expect(drawn.slot).toBe(2);
    expect(drawn.steer).toBe(40);
    expect(drawn.fade).toBe(1);
    expect(smoother.latest()).toEqual(only);
    expect(smoother.silentFor(5100)).toBe(40);
  });

  it('joins two records along the curve their velocities give (Hermite): a steady turn of pace is followed exactly', () => {
    // p(t) = p0 + v0 t + a t^2 / 2 is a cubic, so the Hermite join is exact.
    const a = vec(3, 0, -8);
    const v0 = vec(20, 0, 5);
    const at = (s: number): Vec3 => vec(v0.x * s + (a.x * s * s) / 2, v0.y * s, v0.z * s + (a.z * s * s) / 2);
    const vel = (s: number): Vec3 => vec(v0.x + a.x * s, v0.y, v0.z + a.z * s);
    const smoother = createSmoother(cfg);
    smoother.add(record(1000, at(0), vel(0)), 1050);
    smoother.add(record(1050, at(0.05), vel(0.05)), 1100);
    for (const s of [0, 0.01, 0.025, 0.04, 0.05]) {
      const drawn = smoother.drawn(1000 + s * 1000 + BEHIND)!;
      expect(dist(drawn.position, at(s))).toBeLessThan(1e-9);
      // The velocity is blended between the two records' (exact here, as the pace turns steadily).
      expect(dist(drawn.velocity, vel(s))).toBeLessThan(1e-9);
    }
  });

  it('turns the short way round between two records, and keeps the turn one long', () => {
    const smoother = createSmoother(cfg);
    const before = yaw(3.1);
    const after = yaw(-3.1); // 0.083 radians further on, through half a turn
    const flipped = { x: -after.x, y: -after.y, z: -after.z, w: -after.w };
    smoother.add(record(0, vec(0, 0, 0), vec(0, 0, 0), { rotation: before }), 10);
    smoother.add(record(50, vec(0, 0, 0), vec(0, 0, 0), { rotation: flipped }), 60);
    const mid = smoother.drawn(25 + BEHIND)!.rotation;
    expect(turnAngle(mid, yaw(Math.PI))).toBeLessThan(1e-3);
    expect(Math.abs(mid.x ** 2 + mid.y ** 2 + mid.z ** 2 + mid.w ** 2 - 1)).toBeLessThan(1e-12);
  });

  it('takes steering, drift and flags from the record nearer the moment drawn', () => {
    const smoother = createSmoother(cfg);
    smoother.add(record(0, vec(0, 0, 0), vec(0, 0, 0), { steer: -50 }), 10);
    smoother.add(record(50, vec(1, 0, 0), vec(0, 0, 0), { steer: 70, drift: { phase: 'slide', dir: 1, tier: 2, boostTier: 0 }, flags: { passing: true, respawning: false } }), 60);
    expect(smoother.drawn(20 + BEHIND)!.steer).toBe(-50);
    const later = smoother.drawn(30 + BEHIND)!;
    expect(later.steer).toBe(70);
    expect(later.drift.phase).toBe('slide');
    expect(later.flags.passing).toBe(true);
  });

  it('moves on past the newest record by its velocity for at most DRAW_AHEAD_S, then holds', () => {
    const smoother = createSmoother(cfg);
    smoother.add(record(1000, vec(0, 0, 0), vec(10, 0, 0)), 1100);
    expect(smoother.drawn(1100 + BEHIND)!.position.x).toBeCloseTo(1, 9);
    expect(smoother.drawn(1000 + DRAW_AHEAD_S * 1000 + BEHIND)!.position.x).toBeCloseTo(10 * DRAW_AHEAD_S, 9);
    expect(smoother.drawn(3000 + BEHIND)!.position.x).toBeCloseTo(10 * DRAW_AHEAD_S, 9);
  });

  it('moves on past the newest record along the turn of pace its last two records show (a corner, braking)', () => {
    // Turning left at 20 m/s on a 40 m circle: 10 m/s² towards the middle.
    const smoother = createSmoother(cfg);
    smoother.add(record(1000, vec(0, 0, 0), vec(20, 0, 0)), 1100);
    smoother.add(record(1050, vec(1, 0, -0.0125), vec(20, 0, -0.5)), 1150);
    const drawn = smoother.drawn(1150 + BEHIND)!; // 0.1 s past the newest
    expect(drawn.position.x).toBeCloseTo(3, 9);
    expect(drawn.position.z).toBeCloseTo(-0.0125 - 0.05 - 0.05, 9);
    expect(drawn.velocity.z).toBeCloseTo(-1.5, 9);
  });

  it('turns the kart on by its spin while it is moved on, so its nose follows a corner', () => {
    const smoother = createSmoother(cfg);
    smoother.add(record(0, vec(0, 0, 0), vec(10, 0, 0), { spin: vec(0, 1, 0) }), 50);
    const drawn = smoother.drawn(200 + BEHIND)!;
    expect(turnAngle(drawn.rotation, yaw(0.2))).toBeLessThan(0.01);
  });

  it('puts the kart for bumping into where its newest record says it is now, at most aheadMax on', () => {
    const smoother = createSmoother(cfg);
    smoother.add(record(1000, vec(5, 1, 0), vec(0, 0, -20), { spin: vec(0, 2, 0) }), 1100);
    const now = smoother.ahead(1150)!;
    expect(now.position.z).toBeCloseTo(-3, 9);
    expect(now.position.x).toBe(5);
    expect(now.velocity).toEqual(vec(0, 0, -20));
    expect(turnAngle(now.rotation, yaw(0.3))).toBeLessThan(0.01);
    expect(smoother.ahead(9000)!.position.z).toBeCloseTo(-20 * cfg.aheadMax, 9);
    // Never put back before the record was taken.
    expect(smoother.ahead(900)!.position.z).toBe(0);
  });

  it('changes nothing for a late or repeated message', () => {
    const late = createSmoother(cfg);
    const plain = createSmoother(cfg);
    const first = record(1000, vec(0, 0, 0), vec(10, 0, 0));
    const second = record(1050, vec(0.5, 0, 0), vec(10, 0, 0));
    const third = record(1100, vec(1, 0, 0), vec(10, 0, 0));
    for (const smoother of [late, plain]) {
      smoother.add(first, 1080);
      smoother.add(third, 1180);
    }
    late.add(second, 1190); // overtaken on the way
    late.add(third, 1200); // the same again
    late.add(first, 1210);
    for (const now of [1150, 1200, 1250, 1300, 1400, 7000]) {
      expect(late.drawn(now)).toEqual(plain.drawn(now));
      expect(late.ahead(now)).toEqual(plain.ahead(now));
      expect(late.silentFor(now)).toBe(plain.silentFor(now));
    }
    expect(late.latest()).toEqual(plain.latest());
  });

  it('fades a kart out once it has been silent for fadeAfter, and back in when it is heard again', () => {
    const smoother = createSmoother(cfg);
    smoother.add(record(1000, vec(0, 0, 0)), 1100);
    const quiet = 1100 + cfg.fadeAfter * 1000;
    expect(smoother.drawn(quiet)!.fade).toBe(1);
    const half = smoother.drawn(quiet + FADE_OUT_MS / 2)!.fade;
    expect(half).toBeGreaterThan(0.3);
    expect(half).toBeLessThan(0.7);
    expect(smoother.drawn(quiet + FADE_OUT_MS)!.fade).toBe(0);
    expect(smoother.drawn(quiet + 60_000)!.fade).toBe(0);
    smoother.add(record(70_000, vec(0, 0, 0)), 70_050);
    expect(smoother.drawn(70_100)!.fade).toBe(1);
  });

  it('shows a kart put back where it was put, without gliding there', () => {
    const smoother = createSmoother(cfg);
    for (let t = 0; t <= 1000; t += 50) smoother.add(record(t, vec(0.02 * t, 0, 0), vec(20, 0, 0)), t + 60);
    smoother.add(record(1050, vec(-30, 0, 0)), 1110);
    smoother.add(record(1100, vec(-30, 0, 0)), 1160);
    const xs: number[] = [];
    for (let now = 900; now < 1400; now += STEP_MS) xs.push(smoother.drawn(now)!.position.x);
    expect(xs.some((x) => x > -29 && x < 15)).toBe(false);
    expect(xs[xs.length - 1]).toBe(-30);
  });

  it('stops the guess past the newest record where a kart braking hard comes to rest, never drawing it going back', () => {
    const smoother = createSmoother(cfg);
    // 20 m/s down to 2 m/s in 50 ms: the guess slows at the most ACCEL_MAX allows and stops.
    smoother.add(record(1000, vec(0, 0, 0), vec(20, 0, 0)), 1010);
    smoother.add(record(1050, vec(0.55, 0, 0), vec(2, 0, 0)), 1060);
    const xs: number[] = [];
    for (let now = 1060; now < 2500; now += STEP_MS) xs.push(smoother.drawn(now)!.position.x);
    for (let k = 1; k < xs.length; k++) expect(xs[k]!).toBeGreaterThanOrEqual(xs[k - 1]! - 1e-9);
    // It comes to rest a little past the newest record: 2 m/s at the hardest braking allowed.
    expect(xs[xs.length - 1]!).toBeGreaterThan(0.55);
    expect(xs[xs.length - 1]!).toBeLessThan(0.55 + 0.1);
  });

  it('never draws a kart that hit a wall (its speed dropping and turning) going back along its new way', () => {
    const smoother = createSmoother(cfg);
    smoother.add(record(1000, vec(0, 0, 0), vec(20, 0, 0)), 1010);
    smoother.add(record(1050, vec(0.6, 0, 0.1), vec(2, 0, 5)), 1060);
    const way = vec(2 / Math.sqrt(29), 0, 5 / Math.sqrt(29));
    let last = smoother.drawn(1060)!.position;
    for (let now = 1060 + STEP_MS; now < 2500; now += STEP_MS) {
      const at = smoother.drawn(now)!.position;
      expect(dot(sub(at, last), way)).toBeGreaterThanOrEqual(-1e-9);
      last = at;
    }
  });

  it('eases into the next record after a 0.6 s gap in sending, with no jump over 0.5 m beyond the true movement', () => {
    const smoother = createSmoother(cfg);
    // Records every 50 ms along x at 30 m/s, 50 ms on the way, none from 1 s to 1.6 s.
    const feed = stream(smoother, 30, 50, 3000, (t) => t > 1000 && t < 1600);
    let worstJump = 0;
    let last: { x: number; truth: number } | null = null;
    for (let now = 0; now < 3000; now += STEP_MS) {
      feed(now);
      const drawn = smoother.drawn(now);
      // From the first record's time on (before it, the kart waits where it first shows).
      if (!drawn || now - smoother.behind() * 1000 < 0) continue;
      const truth = 0.03 * (now - smoother.behind() * 1000);
      if (last) worstJump = Math.max(worstJump, Math.abs(drawn.position.x - last.x - (truth - last.truth)));
      last = { x: drawn.position.x, truth };
    }
    expect(worstJump).toBeLessThan(0.5);
  });

  it('eases into the next record after a 0.6 s gap in sending in a bend, with no jump over 0.5 m beyond the true movement', () => {
    // Round a 40 m circle at 30 m/s; records every 50 ms, 50 ms on the way, none from 1 s to 1.6 s.
    const radius = 40;
    const rate = 30 / radius;
    const at = (t: number): Vec3 => vec(radius * Math.sin((rate * t) / 1000), 0, radius * (1 - Math.cos((rate * t) / 1000)));
    const smoother = createSmoother(cfg);
    let next = 0;
    let worstJump = 0;
    let last: { drawn: Vec3; truth: Vec3 } | null = null;
    for (let now = 0; now < 3000; now += STEP_MS) {
      for (; next + 50 <= now; next += 50) {
        const angle = (rate * next) / 1000;
        if (next <= 1000 || next >= 1600) smoother.add(record(next, at(next), vec(30 * Math.cos(angle), 0, 30 * Math.sin(angle))), next + 50);
      }
      const drawn = smoother.drawn(now);
      const target = now - smoother.behind() * 1000;
      if (!drawn || target < 0) continue;
      const truth = at(target);
      if (last) worstJump = Math.max(worstJump, dist(sub(drawn.position, last.drawn), sub(truth, last.truth)));
      last = { drawn: drawn.position, truth };
    }
    expect(worstJump).toBeLessThan(0.5);
  });

  it('draws the kart 0.1 s behind on a quick link, further behind on a slow one up to drawBehindMax, changing slowly', () => {
    const behindAt = (age: number): number[] => {
      const smoother = createSmoother(cfg);
      const feed = stream(smoother, 30, age, 4000);
      const behinds: number[] = [];
      let lastX = -Infinity;
      for (let now = 0; now < 4000; now += STEP_MS) {
        feed(now);
        const drawn = smoother.drawn(now);
        if (!drawn) continue;
        expect(drawn.position.x).toBeGreaterThanOrEqual(lastX);
        lastX = drawn.position.x;
        behinds.push(smoother.behind());
      }
      for (let k = 1; k < behinds.length; k++) expect(Math.abs(behinds[k]! - behinds[k - 1]!)).toBeLessThanOrEqual(BEHIND_RATE * STEP_MS / 1000 + 1e-12);
      return behinds;
    };
    expect(behindAt(30).at(-1)).toBe(cfg.drawBehind);
    const slow = behindAt(160).at(-1)!;
    expect(slow).toBeGreaterThan(cfg.drawBehind + 0.02);
    expect(slow).toBeLessThan(cfg.drawBehindMax);
    expect(behindAt(400).at(-1)).toBe(cfg.drawBehindMax);
  });

  it('never draws the kart going back in time when the clock is put back a little', () => {
    const smoother = createSmoother(cfg);
    smoother.add(record(1000, vec(0, 0, 0), vec(10, 0, 0)), 1050);
    smoother.add(record(1050, vec(0.5, 0, 0), vec(10, 0, 0)), 1100);
    const x1 = smoother.drawn(1145)!.position.x;
    const x2 = smoother.drawn(1140)!.position.x; // the shared clock stepped back 5 ms
    expect(x2).toBeGreaterThanOrEqual(x1);
  });

  it('after a minute of silence (the other laptop asleep), never draws a path across the gap and never goes backwards', () => {
    const smoother = createSmoother(cfg);
    const drawn: DrawnKart[] = [];
    let t = 0;
    const frame = (now: number): void => {
      drawn.push(smoother.drawn(now)!);
    };
    // Driving along x at 30 m/s, then a minute of nothing, then driving on from 1.8 km further along.
    for (; t <= 2000; t += 50) smoother.add(record(t, vec(0.03 * t, 0, 0), vec(30, 0, 0)), t + 80);
    for (let now = 200; now < 62_000; now += STEP_MS) {
      if (now > 61_000 && Math.floor(now / 50) !== Math.floor((now - STEP_MS) / 50)) {
        const sent = Math.floor(now / 50) * 50 - 80;
        smoother.add(record(sent, vec(0.03 * sent, 0, 0), vec(30, 0, 0)), now);
      }
      frame(now);
    }
    for (let k = 1; k < drawn.length; k++) expect(drawn[k]!.position.x).toBeGreaterThanOrEqual(drawn[k - 1]!.position.x - 1e-9);
    // While silent it waits where it was last seen moving to, faded, rather than gliding across the gap.
    const held = drawn[Math.floor(30_000 / STEP_MS)]!;
    expect(held.position.x).toBeCloseTo(0.03 * 2000 + 30 * DRAW_AHEAD_S, 6);
    expect(held.fade).toBe(0);
    // Back: drawn where it now is, seen again.
    const last = drawn[drawn.length - 1]!;
    expect(Math.abs(last.position.x - 0.03 * (62_000 - BEHIND))).toBeLessThan(1);
    expect(last.fade).toBe(1);
  });
});

// ---------------------------------------------------------------- A seed 7 lap through a fake link

interface Truth {
  /** Shared-clock time of each step. */
  times: number[];
  states: CarState[];
}

let truth: Truth;
beforeAll(async () => {
  const rapier = await loadRapier();
  const world = generateWorld(7, config);
  const sim = createSim(rapier, world, config, { race: true });
  const bot = createBot(world, config, { slide: true });
  const states: CarState[] = [];
  let state = sim.state();
  // The last second of the countdown, then the first lap, then a second more.
  let after = -1;
  while (after !== 0) {
    sim.step(makeInput(bot(state)));
    state = sim.state();
    if (state.race!.countdownLeft <= config.sim.stepsPerSecond) states.push(state);
    if (after < 0 && state.race!.laps.length >= 1) after = config.sim.stepsPerSecond;
    if (after > 0) after--;
  }
  sim.free();
  truth = { times: states.map((_, k) => 10_000 + k * STEP_MS), states };
}, 60_000);

/** The true pose at shared-clock time `t`, between steps in a straight line. */
function trueAt(t: number): { position: Vec3; rotation: Quat; velocity: Vec3; yawRate: number } {
  const at = (t - truth.times[0]!) / STEP_MS;
  const k = Math.max(0, Math.min(truth.states.length - 2, Math.floor(at)));
  const s = Math.max(0, Math.min(1, at - k));
  const a = truth.states[k]!;
  const b = truth.states[k + 1]!;
  return {
    position: lerp(a.position, b.position, s),
    rotation: s < 0.5 ? a.rotation : b.rotation,
    velocity: lerp(a.velocity, b.velocity, s),
    yawRate: a.spin.y + (b.spin.y - a.spin.y) * s,
  };
}

interface LinkRun {
  /** Worst distance from the true pose where the kart turns slowly (a straight), and where it turns fast (a corner). */
  straight: number;
  corner: number;
  /** Worst difference between the drawn and the true movement from one frame to the next, in metres and in radians. */
  jump: number;
  turnJump: number;
  /** Most movement against the direction of travel in one frame (0 when it never goes back). */
  back: number;
  /** Messages lost, and messages that came after a newer one. */
  lost: number;
  late: number;
  frames: number;
  /** How far behind the kart was drawn at each frame (s). */
  behind: number[];
}

/** Below this turning rate (rad/s, the true yaw rate at the moment drawn) the kart is on a straight; above it, in a corner. */
const STRAIGHT_YAW_RATE = 0.15;

/**
 * Sends the recorded lap through a fake link: a record every `sendEvery` steps, packed and unpacked as on the network,
 * each held up by `delay` ms plus up to `jitter` either way, one in 20 lost; frames drawn 60 times a second, half a step
 * out of line with the records. Each frame's drawn kart is compared with the true kart as far before it as the smoother
 * draws (`behind()`).
 */
function runLink(delay: number, jitter: number, seed: number): LinkRun {
  const rng = createRng(seed, 'world').fork(`link-${delay}`);
  const smoother = createSmoother(cfg);
  const arrivals: { at: number; bytes: Uint8Array }[] = [];
  let lost = 0;
  truth.states.forEach((state, k) => {
    if (k % cfg.sendEvery !== 0) return;
    if (rng.chance(0.05)) {
      lost++;
      return;
    }
    const at = truth.times[k]! + Math.max(1, delay + rng.range(-jitter, jitter));
    arrivals.push({ at, bytes: packKarts([recordOf(state, truth.times[k]!)]) });
  });
  arrivals.sort((a, b) => a.at - b.at);
  let newest = -Infinity;
  let next = 0;
  const run: LinkRun = { straight: 0, corner: 0, jump: 0, turnJump: 0, back: 0, lost, late: 0, frames: 0, behind: [] };
  let last: { drawn: DrawnKart; truth: ReturnType<typeof trueAt> } | null = null;
  // The way the kart is going: its true velocity's, or, while it is (nearly) still, the last way it was going.
  let way: Vec3 | null = null;
  const end = truth.times[truth.times.length - 1]!;
  for (let now = truth.times[0]! + STEP_MS / 2; now < end; now += STEP_MS) {
    while (next < arrivals.length && arrivals[next]!.at <= now) {
      const message = unpackBinary(arrivals[next]!.bytes);
      if (message?.kind !== 'karts') throw new Error('not a kart message');
      const rec = message.records[0]!;
      if (rec.time < newest) run.late++;
      newest = Math.max(newest, rec.time);
      smoother.add(rec, arrivals[next]!.at);
      next++;
    }
    const drawn = smoother.drawn(now);
    const target = now - smoother.behind() * 1000;
    if (drawn === null || target < truth.times[0]!) continue;
    run.behind.push(smoother.behind());
    const real = trueAt(target);
    const off = dist(drawn.position, real.position);
    if (Math.abs(real.yawRate) < STRAIGHT_YAW_RATE) run.straight = Math.max(run.straight, off);
    else run.corner = Math.max(run.corner, off);
    if (last) {
      const moved = sub(drawn.position, last.drawn.position);
      run.jump = Math.max(run.jump, dist(moved, sub(real.position, last.truth.position)));
      run.turnJump = Math.max(run.turnJump, Math.abs(turnAngle(drawn.rotation, last.drawn.rotation) - turnAngle(real.rotation, last.truth.rotation)));
      const speed = len(real.velocity);
      if (speed > 1) way = scaled(real.velocity, 1 / speed);
      if (way) run.back = Math.max(run.back, -dot(moved, way));
    }
    last = { drawn, truth: real };
    run.frames++;
  }
  return run;
}

/** The worst of each measure over several runs. */
function worst(runs: LinkRun[]): LinkRun {
  const most = (pick: (run: LinkRun) => number): number => Math.max(...runs.map(pick));
  return {
    straight: most((run) => run.straight),
    corner: most((run) => run.corner),
    jump: most((run) => run.jump),
    turnJump: most((run) => run.turnJump),
    back: most((run) => run.back),
    lost: most((run) => run.lost),
    late: most((run) => run.late),
    frames: most((run) => run.frames),
    behind: runs.flatMap((run) => run.behind),
  };
}

/** The draw-behind a run settles on: its middle value over the lap's second half. */
function settledBehind(run: LinkRun): number {
  const half = [...run.behind.slice(run.behind.length / 2)].sort((a, b) => a - b);
  return half[Math.floor(half.length / 2)]!;
}

const LINK_SEEDS = [1, 2, 3, 4, 5];

describe('a recorded seed 7 lap through a fake link (30 to 200 ms, ±40 ms jitter, 5% lost)', () => {
  it('records a whole lap, on straights and in corners, and the link loses and reorders messages', () => {
    const turning = truth.states.filter((state) => Math.abs(state.spin.y) >= STRAIGHT_YAW_RATE).length;
    expect(truth.states.length).toBeGreaterThan(30 * config.sim.stepsPerSecond);
    expect(turning).toBeGreaterThan(truth.states.length / 5);
    expect(truth.states.length - turning).toBeGreaterThan(truth.states.length / 5);
    const run = runLink(100, 40, 1);
    expect(run.lost).toBeGreaterThan(20);
    expect(run.late).toBeGreaterThan(20);
  });

  for (const delay of [30, 60, 100, 150, 200]) {
    it(`at ${delay} ms, draws the kart within 0.3 m of its true path on straights and 1 m in corners, with no jump over 0.5 m and never backwards`, () => {
      const runs = LINK_SEEDS.map((seed) => runLink(delay, 40, seed));
      const run = worst(runs);
      expect(run.straight).toBeLessThan(0.3);
      expect(run.corner).toBeLessThan(1);
      expect(run.jump).toBeLessThan(0.5);
      expect(run.back).toBe(0);
      expect(run.turnJump).toBeLessThan(0.15);
      for (const behind of run.behind) {
        expect(behind).toBeGreaterThanOrEqual(cfg.drawBehind);
        expect(behind).toBeLessThanOrEqual(cfg.drawBehindMax);
      }
      // On a quick link it stays near the plan's 0.1 s.
      if (delay <= 60) for (const one of runs) expect(settledBehind(one)).toBeLessThan(cfg.drawBehind + 0.015);
    });
  }
});

