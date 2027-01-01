import type { PhysicsConfig } from '../config';
import { createHasher, type Hasher } from '../core/hash';
import { gateOpening } from '../gen/road/startGate';
import type { WorldResult } from '../gen/types';
import { createCar, holdTurning, type Car, type CarMemory, type CarReading } from './car/car';
import { DRIFT_ENDS, type Hit } from './car/drift';
import { surfaceFinder } from './car/surface';
import type { Course } from './course';
import { NEUTRAL_INPUT, packInput, unpackInput, type InputRecord } from './input';
import type { KartAid } from './items/types';
import { createFieldPhysics, type BodyMotion, type KartPhysics, type Touch } from './physics/carBody';
import type { Rapier } from './physics/rapier';
import { rotate } from './quat';
import { launching, raceSteps, startRace, stepRace, type RacePhase, type RaceState } from './race';
import { NO_RESPAWN, RESPAWN_REASONS, respawnSteps, watchCar, type RespawnState } from './respawn';
import { checkpointPose, type Pose } from './start';
import { checkpointAt, checkpointCount, placeOnLap, startProgress, stepProgress, type ProgressState } from './track/progress';

/**
 * The race of several karts on one island (M7.1b): one physics world, and for each kart its own car, place on the lap,
 * respawn and race. Kart 0 is always the player's. Like the simulation of one car it moves on only when `step` is
 * called, by exactly one step of its clock, and what happens depends on nothing but the island, the config, the starts
 * and the inputs given, so the same inputs give the same race on every computer.
 *
 * The time trial is the field of one (`createSim`), built and stepped through this same code, so its fingerprints are
 * exactly those it had before M7.
 */
export interface Field {
  /** How many karts race. */
  readonly count: number;
  /**
   * Moves every kart on by one step, each with what its driver asks for during it: one input a kart, kart 0's first.
   *
   * @param aids what an item does to each kart for this step (M9.3), one a kart, null for a kart nothing acts on; without
   *   it, nothing acts on any. It acts on no kart that is held, waiting to be put back or put back on this step, and on
   *   none from the network. The items' rules work it out afresh each step, so the field remembers nothing of it
   */
  step(inputs: readonly InputRecord[], aids?: readonly (KartAid | null)[]): void;
  /** Every kart as it is now, as plain numbers, kart 0's first. */
  states(): CarState[];
  /**
   * A fingerprint of the whole race as it is now. A field of one gives exactly the fingerprint the time trial always
   * gave; each further kart's numbers are added after kart 0's, in order.
   */
  hash(): string;
  /** Everything needed to come back to this moment. */
  snapshot(): FieldSnapshot;
  /** Goes back to a saved moment, from this field or another of the same island, config and number of karts. */
  restore(saved: FieldSnapshot): void;
  /**
   * Says where a kart from the network (M8.4a) is at the end of the next step, as its own computer last sent it (moved on
   * to now): its motion, whether it is passing through the other karts (just put back on its computer, M7.2), and its
   * race there. It is a kinematic body: solid to the karts driven here, never pushed by them. Its place on the lap is
   * worked out here from where it is, as a driven kart's is; its race is the one given. A driven kart told where it is
   * becomes a remote one (racers handed to another computer).
   */
  moveRemote(k: number, motion: BodyMotion, passing: boolean, race: RaceTakeover): void;
  /**
   * Turns a remote kart into one driven here (M8.4a: a new host's racers, or your own kart after the page is reloaded),
   * from its motion and its race; `clock` is the race's steps since "go" (before it, negative), as its race's clock.
   */
  takeOver(k: number, from: { motion: BodyMotion; race: RaceTakeover; clock: number }): void;
  /** Hands the physics engine's memory back. The field cannot be used afterwards. */
  free(): void;
}

/**
 * A kart's race as its own computer sends it (M8.4a): as much as places are worked out from and a kart is taken over
 * with. The same shape as `KartRace` in `src/net/types.ts`, which `src/sim` may not import, so one can be passed in.
 */
export interface RaceTakeover {
  phase: RacePhase;
  /** Whether it has crossed the start line since "go". */
  started: boolean;
  /** Whether it went past its next line without going through it. */
  missed: boolean;
  /** Laps finished. */
  laps: number;
  /** The line to go through next: 0 the start line, then the lap gates in order. */
  next: number;
  /** Metres along the lap from the start line, as its own computer had it. */
  along: number;
  /** The whole race's time in steps (with fractions) once finished; 0 until then. */
  total: number;
}

/**
 * A car at one moment: its body's motion, its wheels and its speed along itself. Its front is its -z side, its right
 * its +x side and its roof its +y side, turned by `rotation`.
 */
export interface CarState extends BodyMotion, CarReading {
  /** How many steps the simulation has taken. */
  step: number;
  /** What the driver asked for during the last step. */
  input: InputRecord;
  /** What the body touched on the last physics step (a wall, the gate, a tree, a rock or another kart), or null. */
  touch: Hit;
  /** The car's place on the lap and the checkpoints it has passed; null on a plain test ground, which has no lap. */
  progress: ProgressState | null;
  /** Bringing the car back: the wait under way, if any, and the last time it was put back. */
  respawn: RespawnState;
  /** The race (M4.2b): its countdown, laps and times; null in a simulation started without one. */
  race: RaceState | null;
}

/** How a field is started. */
export interface FieldOptions {
  /** Where each kart stands at the start, kart 0's first: one kart for each. */
  starts: readonly Pose[];
  /**
   * Run a race (M4.2b) for every kart: a countdown with the karts held, then the laps timed, then each kart left to
   * coast once it has finished. Only on an island, which has a lap.
   */
  race?: boolean;
  /**
   * Which karts are moved from outside (M8.4a: karts from the network), one flag a kart, none if not given. Each stands
   * at its start until `moveRemote` says where it is.
   */
  remote?: readonly boolean[];
  /**
   * After a touch, hold a kart's rise to `car.bump.lift` over what the ground's climb takes, not over the level (M9.6).
   * Held as on the level, a kart touched going up a hill at speed sinks onto the road, its underside catches it, and it
   * is thrown up: rare, but a race with items has many more touches. Without this every step is as it was before M9.
   */
  climbs?: boolean;
}

/** How a field is started on any course: as on an island, and where each kart goes back to before it has passed a checkpoint. */
export interface FieldOnOptions extends FieldOptions {
  /** Each kart's home, one a kart; its own start if not given. */
  homes?: readonly Pose[];
}

/** One kart's part of a saved moment. */
export interface KartSnapshot {
  /** The last step's input, packed (`packInput`). */
  input: number;
  /** What the car remembers: its drift, and how long since it last hit something. */
  car: CarMemory;
  /** What the body touched on the last physics step, and the contact's slope, which the car's next step reads. */
  touch: Touch | null;
  /** The car's place on the lap; null on a plain test ground. */
  progress: ProgressState | null;
  /** Bringing the car back. */
  respawn: RespawnState;
  /** The race; null without one. */
  race: RaceState | null;
  /** Steps of passing through other karts still to come (M7.2); 0 or absent when it meets them. */
  passLeft?: number;
  /** Steps since the body last touched another kart (M7.2); absent in a time trial's snapshot, which has no other kart. */
  sinceKart?: number;
  /** For a kart from the network (M8.4a), what it was last told; absent for a kart driven here. */
  remote?: RemoteKart;
}

/** What a kart from the network was last told (M8.4a). */
export interface RemoteKart {
  motion: BodyMotion;
  passing: boolean;
  race: RaceTakeover;
}

/** A saved moment of a field. */
export interface FieldSnapshot {
  step: number;
  /** The physics engine's whole world, every kart's body in it. */
  physics: Uint8Array;
  /** Each kart's own part, kart 0's first. */
  karts: KartSnapshot[];
}

/** Each phase and each thing touched as a number for the fingerprint, in a fixed order. */
const PHASES = ['none', 'hop', 'slide'] as const;
const RACE_PHASES: readonly RacePhase[] = ['countdown', 'racing', 'finished'];
// Another kart comes last (M7.1a), so every touch before it keeps its number and old fingerprints hold.
const TOUCHES: readonly Hit[] = [null, 'wall', 'gate', 'tree', 'rock', 'kart'];
const NO_SLOPE = { x: 0, y: 0, z: 0 };
const UP = { x: 0, y: 1, z: 0 };

/** One kart in the field: its body, its car, and what it remembers from one step to the next. */
interface Kart {
  physics: KartPhysics;
  car: Car;
  home: Pose;
  input: InputRecord;
  touch: Touch | null;
  progress: ProgressState | null;
  respawn: RespawnState;
  race: RaceState | null;
  /**
   * Within a step: whether the kart is waiting to be put back, what actually drove it (nothing while it waits, is put
   * back or is held), and where it was on the lap before it moved.
   */
  waiting: boolean;
  driven: InputRecord;
  wasAlong: number;
  /**
   * Steps of passing through the other karts still to come after being put back (M7.2): it counts down to 1 and stays
   * there until no other kart is close enough to touch, then 0, when the kart meets them again.
   */
  passLeft: number;
  /** Physics steps since the body last touched another kart, up to the bump's hold and one more (M7.2). */
  sinceKart: number;
  /** A kart from the network (M8.4a): what it was last told; null for a kart driven here. */
  remote: RemoteKart | null;
}

/**
 * Starts a race of several karts on an island: its ground, road, walls, gate, trees and rocks as things to hit, and a
 * kart at rest at each start.
 *
 * @param rapier the physics engine, already loaded (`loadRapier`)
 */
export function createField(rapier: Rapier, world: WorldResult, cfg: PhysicsConfig, options: FieldOptions): Field {
  return createFieldOn(rapier, { kind: 'island', world }, cfg, options);
}

/**
 * Starts a field on any course. The game uses `createField` and `createSim`; tests use this with plain grounds.
 *
 * A respawn puts a kart at the last checkpoint it passed; before it has passed one it goes home (`homes`, or its own
 * start). On a plain test ground, which has no lap, it always goes home.
 */
export function createFieldOn(rapier: Rapier, course: Course, cfg: PhysicsConfig, options: FieldOnOptions): Field {
  const { starts } = options;
  if (options.homes && options.homes.length !== starts.length) throw new Error('A field needs one home for each kart');
  if (options.remote && options.remote.length !== starts.length) throw new Error('A field needs one remote flag for each kart');
  const physics = createFieldPhysics(rapier, course, cfg, starts);
  const ground = course.kind === 'island' ? { field: course.world.ground, cover: course.world.cover } : null;
  const surfaceOf = surfaceFinder(physics.colliders, ground);
  // The lap, on an island: its centre line and the road's width along it.
  const lap = course.kind === 'island' ? { line: course.world.track.candidates[course.world.track.winnerIndex]!.line, width: course.world.road.width } : null;
  // Half the width of the island's tile, for the map's edge; null on a plain test ground, which has no sea.
  const tile = course.kind === 'island' ? -course.world.ground.origin : null;
  // A hill river's still water, where a car is put back as in the sea (M6.1d-3).
  const still = course.kind === 'island' && course.world.stillWater && course.world.crossing ? { water: course.world.stillWater, path: course.world.crossing.path } : null;
  const rules = cfg.sim.respawn;
  const waits = respawnSteps(rules, cfg.sim.stepsPerSecond);
  // The race, if one was asked for: it needs the lap, so a plain test ground has none. A lap goes through the start
  // line and then each lap gate, between its posts (M5.4d).
  const raceTimes = raceSteps(cfg.sim.race, cfg.sim.stepsPerSecond);
  const gateSamples = course.kind === 'island' ? [0, ...course.world.road.lapGates.samples] : [];
  const raceTrack =
    lap && course.kind === 'island'
      ? {
          length: lap.line.length,
          lines: gateSamples.map((sample) => sample * lap.line.spacing),
          openings: gateSamples.map((sample) => gateOpening(course.world.road.width, sample, cfg)),
          stride: cfg.sim.progress.stride,
        }
      : null;
  // Karts racing together (M7.2): a bump's hold and passing through after being put back. Neither acts in a field of one.
  const several = starts.length > 1;
  const kartHold = Math.round(cfg.racers.bump.hold * cfg.sim.stepsPerSecond);
  /** One more than the hold: nothing held. */
  const NO_KART = kartHold + 1;
  const passSteps = Math.max(1, Math.round(cfg.racers.passThrough * cfg.sim.stepsPerSecond));
  // Two karts whose middles are further apart than the body's whole diagonal cannot touch.
  const { halfWidth, halfHeight, halfLength } = cfg.car.body;
  const clearance = 2 * Math.sqrt(halfWidth * halfWidth + halfHeight * halfHeight + halfLength * halfLength);
  const karts: Kart[] = starts.map((start, k) => ({
    physics: physics.karts[k]!,
    car: createCar(physics.karts[k]!, cfg, surfaceOf, options.climbs === true),
    home: options.homes?.[k] ?? start,
    input: NEUTRAL_INPUT,
    touch: null,
    progress: lap && startProgress(lap.line, start.position.x, start.position.z, cfg.sim.progress),
    respawn: NO_RESPAWN,
    race: options.race && raceTrack ? startRace(raceTimes) : null,
    waiting: false,
    driven: NEUTRAL_INPUT,
    wasAlong: 0,
    passLeft: 0,
    sinceKart: NO_KART,
    remote: null,
  }));
  let step = 0;
  // Karts from the network (M8.4a) stand still at their starts until told where they are.
  karts.forEach((kart, k) => {
    if (!options.remote?.[k]) return;
    const still = { ...kart.physics.motion(), velocity: { x: 0, y: 0, z: 0 }, spin: { x: 0, y: 0, z: 0 } };
    const race = kart.race && { phase: kart.race.phase, started: false, missed: false, laps: 0, next: 0, along: kart.progress?.along ?? 0, total: 0 };
    makeRemote(kart, still, false, race ?? NO_RACE);
  });

  /**
   * Puts a kart at the last checkpoint it passed, or home before any: still, remembering nothing, its place on the lap
   * there. In a race with a lap gate missed (M5.4d), at the last checkpoint before that gate instead, so it goes back
   * through it.
   */
  function putBack(kart: Kart): void {
    const { progress, race } = kart;
    if (course.kind === 'island' && lap && progress && progress.passed > 0) {
      const n = checkpointCount(lap.line, cfg.sim.progress);
      let last = (progress.next - 1 + n) % n;
      let next = progress.next;
      if (race?.missed && raceTrack) {
        const gate = raceTrack.lines[race.next]!;
        last = Math.floor((gate * n) / lap.line.length) % n;
        // A checkpoint standing exactly at the gate is not before it.
        if (checkpointAt(lap.line, last, cfg.sim.progress) >= gate && gate > 0) last = (last - 1 + n) % n;
        next = (last + 1) % n;
      }
      const metres = checkpointAt(lap.line, last, cfg.sim.progress);
      kart.physics.place(checkpointPose(course.world, cfg, last));
      kart.progress = { ...progress, next, near: Math.ceil(metres / lap.line.spacing) % lap.line.count, along: metres, off: 0 };
    } else {
      kart.physics.place(kart.home);
      if (lap) kart.progress = startProgress(lap.line, kart.home.position.x, kart.home.position.z, cfg.sim.progress);
    }
    kart.car.clear();
    kart.touch = null;
    kart.respawn = { ...NO_RESPAWN, placedAt: step, respawns: kart.respawn.respawns + 1 };
    // Put back, perhaps where another kart stands: it passes through the others for a while (M7.2), so neither is flung.
    if (several) {
      kart.sinceKart = NO_KART;
      kart.passLeft = passSteps;
      kart.physics.passThrough(true);
    }
  }

  /** Whether every other kart's middle is too far from this one's for their bodies to touch. */
  function clearOfOthers(kart: Kart): boolean {
    const at = kart.physics.motion().position;
    return karts.every((other) => {
      if (other === kart) return true;
      const there = other.physics.motion().position;
      const [dx, dy, dz] = [there.x - at.x, there.y - at.y, there.z - at.z];
      return dx * dx + dy * dy + dz * dz > clearance * clearance;
    });
  }

  /** Passing through after being put back counts down, and ends once it is over and the kart is clear of every other. */
  function passOn(kart: Kart): void {
    if (kart.passLeft > 1) kart.passLeft--;
    else if (kart.passLeft === 1 && clearOfOthers(kart)) {
      kart.passLeft = 0;
      kart.physics.passThrough(false);
    }
  }

  /** A kart's reset or placing, and its pushes for the step, from where it is now (before the physics moves on). */
  function before(kart: Kart, next: InputRecord, aid: KartAid | null): void {
    // During a race's countdown the kart is held, and once it is finished it is left to coast: nothing pressed acts, R included.
    const held = kart.race !== null && kart.race.phase !== 'racing';
    // R, on the step it goes down: the kart is put back at once, wait or no wait.
    const reset = !held && next.reset === 1 && kart.input.reset === 0;
    kart.input = next;
    if (kart.passLeft > 0) passOn(kart);
    kart.waiting = kart.respawn.waitLeft > 0;
    if (kart.waiting) kart.respawn = { ...kart.respawn, waitLeft: kart.respawn.waitLeft - 1 };
    const placing = reset || (kart.waiting && kart.respawn.waitLeft === 0);
    // Where the kart was on the lap before its move.
    kart.wasAlong = kart.progress?.along ?? 0;
    if (placing) {
      putBack(kart);
      kart.waiting = false;
    }
    // While waiting, and on the step the kart is put back, nothing the driver presses acts, nor does an item.
    const idle = kart.waiting || placing || held;
    kart.driven = idle ? NEUTRAL_INPUT : next;
    // A boosted start's launch, for its first second from "go" (Tane at the sign-off).
    const launch = kart.race && launching(kart.race, raceTimes) ? cfg.sim.race.launch.accel : null;
    kart.car.step(kart.driven, kart.touch, launch, idle ? null : aid);
  }

  /** What a kart is against after the physics step, and its place, respawn and race moved on. */
  function after(kart: Kart): void {
    // What the body is against now: the car's next step reads it (a hit cancels a drift; a wall turns and pushes the car).
    kart.touch = kart.physics.touching();
    // A hit can spin the body; its turning is held to `bump.spin` at once.
    kart.car.settle(kart.touch);
    // A bump from another kart holds it tighter still, for a while (M7.2): it is nudged, not turned.
    if (several) {
      kart.sinceKart = kart.touch?.thing === 'kart' ? 0 : Math.min(NO_KART, kart.sinceKart + 1);
      if (kart.sinceKart <= kartHold) holdTurning(kart.physics, cfg.racers.bump.spin, cfg.car);
    }
    if (!kart.waiting) {
      const motion = kart.physics.motion();
      const { position, velocity } = motion;
      if (lap && kart.progress) {
        kart.wasAlong = kart.progress.along;
        kart.progress = stepProgress(kart.progress, lap.line, lap.width, position.x, position.z, cfg.sim.progress);
      }
      const seen = {
        position,
        roofUp: rotate(motion.rotation, UP).y,
        speed: Math.sqrt(velocity.x * velocity.x + velocity.y * velocity.y + velocity.z * velocity.z),
        pedal: kart.driven.throttle > 0 || kart.driven.brake > 0,
      };
      kart.respawn = watchCar(kart.respawn, seen, tile, rules, waits, still);
      // A wait has begun: the drift ends with no boost (rule 7).
      if (kart.respawn.waitLeft > 0) kart.car.halt();
    }
    if (kart.race && raceTrack) {
      const counting = kart.race.phase === 'countdown';
      const ask = { throttle: kart.input.throttle, before: kart.wasAlong, after: kart.progress?.along ?? kart.wasAlong, off: kart.progress?.off ?? 0 };
      kart.race = stepRace(kart.race, ask, raceTrack, cfg.sim.race, raceTimes);
      // "Go": a start that earned it gets a tier 1 boost, running from the next step.
      if (counting && kart.race.phase === 'racing' && kart.race.startBoost) kart.car.boost(1);
    }
  }

  /**
   * Makes a kart one from the network (M8.4a), told where it is: a body moved from outside, its car remembering nothing,
   * never waiting to be put back nor passing through on its own count (it passes through as it is told).
   */
  function makeRemote(kart: Kart, motion: BodyMotion, passing: boolean, race: RaceTakeover): void {
    if (!kart.remote) {
      kart.physics.setKinematic(true);
      kart.car.clear();
      kart.touch = null;
      kart.input = NEUTRAL_INPUT;
      kart.respawn = { ...NO_RESPAWN, placedAt: kart.respawn.placedAt, respawns: kart.respawn.respawns };
      kart.passLeft = 0;
      kart.sinceKart = NO_KART;
    }
    kart.remote = { motion: copyMotion(motion), passing, race: { ...race } };
    kart.physics.setNext(motion);
    kart.physics.passThrough(passing);
  }

  /** A remote kart's step before the physics moves on: nothing it presses acts, and it is never held or put back. */
  function beforeRemote(kart: Kart): void {
    kart.input = NEUTRAL_INPUT;
    kart.driven = NEUTRAL_INPUT;
    kart.waiting = false;
    kart.wasAlong = kart.progress?.along ?? 0;
  }

  /** A remote kart after the physics step: what it is against, and its place on the lap worked out from where it is. */
  function afterRemote(kart: Kart): void {
    kart.touch = kart.physics.touching();
    if (lap && kart.progress) {
      const { position } = kart.physics.motion();
      kart.progress = stepProgress(kart.progress, lap.line, lap.width, position.x, position.z, cfg.sim.progress);
    }
  }

  /** The race's steps since "go" by the field's own count (negative before it). */
  const raceClock = (): number => step - raceTimes.countdown;

  /** Mixes in one kart's numbers, in the order the time trial's fingerprint always had them. */
  function hashKart(hasher: Hasher, kart: Kart): void {
    const { position, rotation, velocity, spin } = kart.physics.motion();
    const memory = kart.car.save();
    const d = memory.drift;
    const { touch, progress, respawn, race } = kart;
    const slope = touch?.normal ?? NO_SLOPE;
    hasher
      // Without the item button (M9.1): the car never reads it, so pressing it changes no race that has no items.
      .numbers([packInput({ ...kart.input, item: 0 })])
      .numbers([position.x, position.y, position.z, rotation.x, rotation.y, rotation.z, rotation.w])
      .numbers([velocity.x, velocity.y, velocity.z, spin.x, spin.y, spin.z])
      .numbers([PHASES.indexOf(d.phase), d.dir, d.charge, d.hopLeft, d.slide, d.boostLeft, d.boostTier, d.held ? 1 : 0, TOUCHES.indexOf(touch?.thing ?? null)])
      .numbers([d.ended === null ? -1 : DRIFT_ENDS.indexOf(d.ended), d.ends])
      .numbers([slope.x, slope.y, slope.z, memory.sinceWall, memory.sinceHit])
      .numbers(memory.odd.map((wheel) => (wheel ? 1 : 0)))
      .numbers(progress ? [1, progress.near, progress.along, progress.off, progress.next, progress.passed] : [0])
      .numbers([respawn.waitLeft, respawn.flippedFor, respawn.stuckFor, RESPAWN_REASONS.indexOf(respawn.why), respawn.placedAt, respawn.respawns]);
    // Only a race adds to the fingerprint, so a simulation without one has exactly the fingerprints it had before M4.
    if (race) {
      hasher
        .numbers([RACE_PHASES.indexOf(race.phase), race.countdownLeft, race.pressedOn, race.startBoost ? 1 : 0, race.clock, race.lap, race.started ? 1 : 0, race.missed ? 1 : 0])
        .numbers([race.next, race.lapStart, race.sectorStart, race.total, race.finishedSteps, race.laps.length, race.splits.length])
        .numbers([...race.laps, ...race.splits]);
    }
  }

  return {
    count: karts.length,
    step(inputs, aids) {
      if (inputs.length !== karts.length) throw new Error(`A field of ${karts.length} karts needs ${karts.length} inputs, not ${inputs.length}`);
      if (aids && aids.length !== karts.length) throw new Error(`A field of ${karts.length} karts needs ${karts.length} aids, not ${aids.length}`);
      // Every kart's reset and pushes in kart order, from where it is now; then the physics moves everything on at once.
      // A remote kart's input and aid are ignored (M8.4a).
      karts.forEach((kart, k) => (kart.remote ? beforeRemote(kart) : before(kart, inputs[k]!, aids?.[k] ?? null)));
      physics.step();
      for (const kart of karts) (kart.remote ? afterRemote : after)(kart);
      step++;
    },
    states: () =>
      karts.map((kart) => {
        const reading = kart.car.read();
        if (!kart.remote) {
          return {
            ...kart.physics.motion(),
            ...reading,
            step,
            input: kart.input,
            touch: kart.touch?.thing ?? null,
            progress: kart.progress && { ...kart.progress },
            respawn: { ...kart.respawn },
            race: copyRace(kart.race),
          };
        }
        // A remote kart is where its body is, moving as it was told; its speed along itself read from that.
        const { position, rotation } = kart.physics.motion();
        const { velocity, spin } = copyMotion(kart.remote.motion);
        const forward = rotate(rotation, FORWARD);
        const speed = velocity.x * forward.x + velocity.y * forward.y + velocity.z * forward.z;
        return {
          position,
          rotation,
          velocity,
          spin,
          ...reading,
          speed,
          step,
          input: kart.input,
          touch: kart.touch?.thing ?? null,
          progress: kart.progress && { ...kart.progress },
          respawn: { ...kart.respawn },
          race: copyRace(kart.race),
        };
      }),
    hash() {
      // The step is mixed in once, ahead of kart 0's input, as the time trial's fingerprint always had it.
      const hasher = createHasher().numbers([step]);
      for (const kart of karts) hashKart(hasher, kart);
      // What only karts racing together remember (M7.2), after every kart's own numbers, so a field of one is unchanged.
      if (several) hasher.numbers(karts.flatMap((kart) => [kart.passLeft, kart.sinceKart]));
      // What remote karts were told (M8.4a), last, so a field with none is unchanged.
      karts.forEach((kart, k) => {
        if (!kart.remote) return;
        const { motion, passing, race } = kart.remote;
        const { position: p, rotation: r, velocity: v, spin: s } = motion;
        hasher
          .numbers([k, p.x, p.y, p.z, r.x, r.y, r.z, r.w, v.x, v.y, v.z, s.x, s.y, s.z, passing ? 1 : 0])
          .numbers([RACE_PHASES.indexOf(race.phase), race.started ? 1 : 0, race.missed ? 1 : 0, race.laps, race.next, race.along, race.total]);
      });
      return hasher.digest();
    },
    snapshot: () => ({
      step,
      physics: physics.snapshot(),
      karts: karts.map((kart) => ({
        input: packInput(kart.input),
        car: kart.car.save(),
        touch: kart.touch,
        progress: kart.progress && { ...kart.progress },
        respawn: { ...kart.respawn },
        race: copyRace(kart.race),
        ...(several ? { passLeft: kart.passLeft, sinceKart: kart.sinceKart } : {}),
        ...(kart.remote ? { remote: copyRemote(kart.remote) } : {}),
      })),
    }),
    restore(saved) {
      if (saved.karts.length !== karts.length) throw new Error(`The snapshot holds ${saved.karts.length} karts, not ${karts.length}`);
      physics.restore(saved.physics);
      karts.forEach((kart, k) => {
        const own = saved.karts[k]!;
        kart.car.load(own.car);
        kart.touch = own.touch && { thing: own.touch.thing, normal: { ...own.touch.normal } };
        kart.progress = own.progress && { ...own.progress };
        kart.respawn = { ...own.respawn };
        kart.race = copyRace(own.race);
        kart.input = unpackInput(own.input);
        // Whether it passes through the others is the physics' own, restored with it.
        kart.passLeft = own.passLeft ?? 0;
        kart.sinceKart = own.sinceKart ?? NO_KART;
        // Whether it is moved from outside is the physics' own too (M8.4a); what it was told is the field's.
        kart.remote = own.remote ? copyRemote(own.remote) : null;
      });
      step = saved.step;
    },
    moveRemote(k, motion, passing, race) {
      const kart = karts[k];
      if (!kart) throw new Error(`A field of ${karts.length} karts has no kart ${k}`);
      makeRemote(kart, motion, passing, race);
      if (kart.race) kart.race = raceFrom(race, raceClock(), cfg.sim.race.laps);
    },
    takeOver(k, from) {
      const kart = karts[k];
      if (!kart) throw new Error(`A field of ${karts.length} karts has no kart ${k}`);
      if (!kart.remote) throw new Error(`Kart ${k} is driven here already`);
      const passing = kart.remote.passing;
      kart.remote = null;
      kart.physics.setKinematic(false);
      kart.physics.setMotion(from.motion);
      kart.car.clear();
      kart.touch = null;
      kart.input = NEUTRAL_INPUT;
      kart.sinceKart = NO_KART;
      // Passing through when taken over: on until it is clear of every other kart (M7.2), so none is flung.
      kart.passLeft = several && passing ? 1 : 0;
      if (kart.passLeft === 0) kart.physics.passThrough(false);
      // Its place on the lap where it is, the next checkpoint the first ahead of it, and, once it has crossed the start
      // line, at least one passed, so a respawn puts it at the last checkpoint behind it and not on its grid slot.
      if (lap && kart.progress) {
        const { x, z } = from.motion.position;
        const place = placeOnLap(lap.line, x, z, kart.progress.near, cfg.sim.progress);
        const count = checkpointCount(lap.line, cfg.sim.progress);
        let next = 0;
        while (next < count && checkpointAt(lap.line, next, cfg.sim.progress) < place.along) next++;
        kart.progress = { ...place, next: next % count, passed: Math.max(kart.progress.passed, from.race.started ? 1 : 0) };
      }
      if (kart.race) kart.race = raceFrom(from.race, from.clock, cfg.sim.race.laps);
    },
    free: () => physics.free(),
  };
}

const NO_RACE: RaceTakeover = Object.freeze({ phase: 'countdown', started: false, missed: false, laps: 0, next: 0, along: 0, total: 0 });
/** A car's front, in its own frame. */
const FORWARD = { x: 0, y: 0, z: -1 };

/**
 * A race state from a kart's race as its own computer sent it (M8.4a), `clock` steps since "go" (negative before it).
 * What is not sent is left plain: the laps done count as 0 steps each, and the lap and sector under way as begun now.
 */
function raceFrom(told: RaceTakeover, clock: number, laps: number): RaceState {
  const counting = told.phase === 'countdown';
  const since = counting ? 0 : Math.max(0, clock);
  return {
    phase: told.phase,
    countdownLeft: counting ? Math.max(1, -clock) : 0,
    pressedOn: 0,
    startBoost: false,
    clock: since,
    lap: Math.min(told.laps + 1, laps),
    started: told.started,
    next: told.next,
    missed: told.missed,
    lapStart: since,
    sectorStart: since,
    laps: Array.from({ length: told.laps }, () => 0),
    splits: [],
    total: told.total,
    finishedSteps: 0,
  };
}

function copyMotion(motion: BodyMotion): BodyMotion {
  return { position: { ...motion.position }, rotation: { ...motion.rotation }, velocity: { ...motion.velocity }, spin: { ...motion.spin } };
}

function copyRemote(remote: RemoteKart): RemoteKart {
  return { motion: copyMotion(remote.motion), passing: remote.passing, race: { ...remote.race } };
}

/** A race's state with its own lists, so nothing outside can change the field's. */
function copyRace(race: RaceState | null): RaceState | null {
  return race && { ...race, laps: [...race.laps], splits: [...race.splits] };
}
