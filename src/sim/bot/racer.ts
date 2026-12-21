/**
 * A computer racer (M7.4a): the bot of step 9 driving its own lane of the road and passing slower karts.
 *
 * It wraps the bot and never changes it (`createBot`, `BOT`): for each lane it drives, it gives the bot that lane as the
 * line to follow, the centre line moved across with the lane's own curvature (`laneLine`), so the bot aims along the
 * lane, brakes for the lane's own corners (an inside lane is tighter, an outside one wider) and slides through the
 * generator's drift corners as the bot's ghost does. Around that, the racer watches the other karts: a slower kart ahead
 * in its lane sends it to the nearest free lane to pass, or with none free to a free line beside that kart (M7.7b: a
 * player drives anywhere, not in a lane); with none of those it follows, braking rather than hitting it; once its own
 * lane is clear again it goes back to it. Through the tight drift corners the lanes come together on the centre
 * line (`laneShares`) and the racers go through in single file, the one behind giving way. The player's kart it never
 * gives way to while the player races (M7.7b): it goes round it where it can and bumps it where it cannot. Coming out of a slide still
 * heading out from the road, it keeps the slide past where the bot lets go, until its path is back along the road
 * (M7.7c, `outOfSlide`).
 *
 * Its skill (M7.4b, `racers.skill`) sets whether it slides (Easy does not), how near the steering's grip it corners and
 * its pace, a share of the kart's own top speed, spread a little between racers; catch-up moves that pace a few per cent
 * with how far it is behind the player's kart, never past the kart's own top speed (`catchUpPace`). Among several players
 * (M8.4b, online) it gives way to none of them while they race, and catches up by the nearest one still racing.
 *
 * It reads nothing but the karts' states and the island, so a race is the same on every computer.
 */
import type { CenterLine, CornerSection, WorldResult } from '../../gen/types';
import type { CarState } from '../field';
import type { RawInput } from '../input';
import { BOT, createBot, pedalsFor, slideCorners, type Bot, type BotConfig } from './bot';
import { raceMetres } from '../places';
import { BRAKE_SHARE } from './lineDriver';
import { dsin, length2 } from '../../core/dmath';

/** How well a racer drives (M7.4b). */
export type Skill = 'easy' | 'normal' | 'hard';

/** One racer's own make-up. */
export interface RacerSetup {
  /** Its own lane, in metres right of the centre line (negative to the left). */
  lane: number;
  /** How well it drives (M7.4b): `racers.skill`. */
  skill: Skill;
  /** Its spread (M7.4b): its skill's pace is multiplied by this (`racerSpread`), up to the kart's own top speed. */
  pace: number;
}

/**
 * What a racer presses, as kart `me` among the karts as they are now. `players` are the players' karts (M8.4b: several in
 * an online race), kart 0 alone when not given.
 */
export type Racer = (me: number, states: readonly CarState[], players?: readonly number[]) => RawInput;

/** The player's kart in a race against the racers on one computer (M7). */
const KART_0: readonly number[] = [0];

/**
 * Metres kart `me` is behind the nearest player still racing (negative: ahead), along the race (`raceMetres`), for
 * catch-up (M8.4b). With no player still racing, the nearest player. With kart 0 the only player, exactly M7's: how far
 * it is behind kart 0.
 */
export function behindNearestPlayer(me: number, states: readonly CarState[], players: readonly number[], lapLength: number): number {
  const mine = raceMetres(states[me]!, lapLength);
  const racing = players.filter((k) => states[k]!.race?.phase !== 'finished');
  let nearest: number | null = null;
  for (const k of racing.length > 0 ? racing : players) {
    const gap = raceMetres(states[k]!, lapLength) - mine;
    if (nearest === null || Math.abs(gap) < Math.abs(nearest)) nearest = gap;
  }
  return nearest ?? 0;
}

/**
 * The centre line moved `offset` metres to its right (negative to its left), or by each sample's own offset: the same
 * samples, spacing and directions, each sample's curvature as the lane has it. A right-hand corner curves positive with
 * its middle to the right, so a lane to the right of a right-hander is tighter: radius `1/c - offset`, curvature
 * `c / (1 - c * offset)`. Where the offset changes it does so over tens of metres, and its own bend is left out.
 */
export function laneLine(line: CenterLine, offset: number | Float64Array): CenterLine {
  const n = line.count;
  const x = new Float64Array(n);
  const z = new Float64Array(n);
  const curvature = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const o = typeof offset === 'number' ? offset : offset[i]!;
    // Right of the direction of travel is (-tz, tx) on the map.
    x[i] = line.x[i]! - line.tz[i]! * o;
    z[i] = line.z[i]! + line.tx[i]! * o;
    const c = line.curvature[i]!;
    curvature[i] = c / (1 - c * o);
  }
  return { ...line, x, z, curvature };
}

/**
 * How much of its lane's offset a racer keeps at each sample of the lap, from 0 (the centre line) to 1 (M7.4a): all of
 * it, but through the drift corners of `pass.single` metres' radius or tighter, where the lanes come together over
 * `pass.merge` metres before the slide is pressed (`BOT.slideFrom` before the corner) and part again over as many after
 * the corner's end. The racers go through those in single file: the slide's tightest circle (`car.drift.radius.tight`)
 * is wider than such a corner's inside lane, and its outside lane starts the slide's run wide nearer the wall.
 */
export function laneShares(line: CenterLine, corners: readonly CornerSection[], cfg: BotConfig): Float64Array {
  const n = line.count;
  const share = new Float64Array(n).fill(1);
  const { single, merge } = cfg.racers.pass;
  const ease = Math.max(1, Math.round(merge / line.spacing));
  const before = Math.round(BOT.slideFrom / line.spacing);
  const wrap = (k: number): number => ((k % n) + n) % n;
  for (const corner of corners) {
    if (corner.minRadius > single) continue;
    const from = corner.startIndex - before;
    const to = corner.startIndex + corner.sampleCount;
    for (let k = from; k < to; k++) share[wrap(k)] = 0;
    for (let k = 1; k <= ease; k++) {
      const part = k / (ease + 1);
      share[wrap(from - k)] = Math.min(share[wrap(from - k)]!, part);
      share[wrap(to - 1 + k)] = Math.min(share[wrap(to - 1 + k)]!, part);
    }
  }
  return share;
}

/** The world as a bot driving a lane sees it: the lane in place of the winner's centre line; the same corners. */
function laneWorld(world: WorldResult, offset: Float64Array): WorldResult {
  const winner = world.track.candidates[world.track.winnerIndex]!;
  return { ...world, track: { ...world.track, candidates: [{ ...winner, line: laneLine(winner.line, offset) }], winnerIndex: 0 } };
}

/**
 * A racer's pace with catch-up (M7.4b): `racers.catchUp.share` more of its own pace when it is `distance` metres or more
 * behind the player, as much less when as far ahead, in proportion between; never past the kart's own top speed (1).
 *
 * @param behind metres the racer is behind the player in the race (negative ahead)
 */
export function catchUpPace(pace: number, behind: number, cfg: Pick<BotConfig, 'racers'>): number {
  const { share, distance } = cfg.racers.catchUp;
  const towards = Math.max(-1, Math.min(1, behind / distance));
  return Math.min(1, pace * (1 + share * towards));
}

/** Another kart as a racer sees it. */
interface Seen {
  /** Metres ahead along the lap (negative behind), the nearer way round. */
  ahead: number;
  /** Metres right of the centre line. */
  off: number;
  /** Its speed along itself. */
  speed: number;
  /** The centre line's sample nearest it. */
  near: number;
  /** A player's kart (kart 0 in M7; any player's, M8.4b) still racing: never followed, waited for or crept round (M7.7b). */
  player: boolean;
}

/** A racer for a world (see the file's comment). */
export function createRacer(world: WorldResult, cfg: BotConfig, setup: RacerSetup): Racer {
  const { line, sections } = world.track.candidates[world.track.winnerIndex]!;
  const lapLength = line.length;
  const { lanes, pass } = cfg.racers;
  const settle = Math.round(pass.settle * cfg.sim.stepsPerSecond);
  const share = laneShares(line, slideCorners(sections, cfg), cfg);
  // Its skill (M7.4b): whether it slides, how near the steering's grip it corners, and its pace with its own spread.
  const level = cfg.racers.skill[setup.skill];
  const ownPace = Math.min(1, level.pace * setup.pace);
  /** Where lane `x` is at sample `i`, in metres right of the centre line. */
  const laneAt = (x: number, i: number): number => x * share[i]!;
  // A bot for each lane it drives, made the first time it is wanted.
  const bots = new Map<number, Bot>();
  const botFor = (lane: number): Bot => {
    let bot = bots.get(lane);
    if (!bot) {
      bot = createBot(laneWorld(world, share.map((part) => lane * part)), cfg, { slide: level.slide, margin: level.margin });
      bots.set(lane, bot);
    }
    return bot;
  };
  // The corners it slides through, and at each sample those whose stretch from their start to `exit.after` past their end
  // covers it (M7.7c): where one corner's stretch runs into the next, both.
  const exitAt: CornerSection[][] = Array.from({ length: line.count }, () => []);
  if (level.slide) {
    const after = Math.round(cfg.racers.exit.after / line.spacing);
    for (const c of slideCorners(sections, cfg)) {
      for (let k = c.startIndex; k < c.startIndex + c.sampleCount + after; k++) exitAt[((k % line.count) + line.count) % line.count]!.push(c);
    }
  }
  const sideOf = (c: CornerSection): -1 | 1 => (c.direction === 'right' ? 1 : -1);
  const holdUntil = dsin((cfg.racers.exit.hold * Math.PI) / 180);
  const home = setup.lane;
  // What it remembers: the lane it is driving, the step it moved to it, and whether a kart in its path held it back on the last step.
  let lane = home;
  let movedOn = -Infinity;
  let held = false;

  /**
   * Out of a slide (M7.7c): where the bot lets go of a slide at a corner's exit and the kart, sliding that corner's way,
   * still heads out from the road by more than `exit.hold` degrees, it keeps the slide, turned into the corner at full
   * lock, braking no harder than the bot does in a slide, until its path is back along the road or it is `exit.after`
   * metres past the corner. A slide turns on its own circle at any speed; on grip at that speed the kart turns much
   * wider, into the wall.
   */
  const outOfSlide = (state: CarState, wanted: RawInput): RawInput => {
    const near = state.progress!.near;
    // Only a slide going the way of a corner it is in or just out of.
    const corner = exitAt[near]!.find((c) => sideOf(c) === state.drift.dir);
    const moving = length2(state.velocity.x, state.velocity.z);
    if (state.drift.phase !== 'slide' || wanted.drift === true || corner === undefined || moving === 0) return wanted;
    const dir = sideOf(corner);
    // Its speed across the road, right of the line's direction being (-tz, tx); out of a right-hander is to the left.
    const across = -state.velocity.x * line.tz[near]! + state.velocity.z * line.tx[near]!;
    if ((-dir * across) / moving <= holdUntil) return wanted;
    const cap = cfg.car.drift.brakeCancel * BOT.slideBrake;
    return { ...wanted, drift: true, steer: dir, brake: Math.min(wanted.brake ?? 0, cap) };
  };

  return (me, states, players = KART_0) => {
    const state = states[me]!;
    const progress = state.progress!;
    const speed = state.speed;
    const seen: Seen[] = [];
    for (const [k, other] of states.entries()) {
      if (k === me || !other.progress) continue;
      let ahead = (other.progress.along - progress.along) % lapLength;
      if (ahead > lapLength / 2) ahead -= lapLength;
      else if (ahead <= -lapLength / 2) ahead += lapLength;
      seen.push({ ahead, off: other.progress.off, speed: other.speed, near: other.progress.near, player: players.includes(k) && other.race?.phase !== 'finished' });
    }
    /** How far ahead it looks at a kart: further the faster it closes on it. */
    const reach = (other: Seen): number => pass.ahead + Math.max(0, speed - other.speed) * pass.time;
    /** Whether a kart is ahead within reach, within `clear` of the line `x` metres right of the centre line. */
    const before = (other: Seen, x: number): boolean => other.ahead > 0 && other.ahead <= reach(other) && Math.abs(other.off - x) < pass.clear;
    /** Whether a kart is ahead within reach in lane `x`, where that lane is at the kart's own point of the lap. */
    const beforeIn = (other: Seen, x: number): boolean => before(other, laneAt(x, other.near));
    /** The nearest kart ahead in a lane, within reach. */
    const nearestIn = (x: number): Seen | null => seen.filter((other) => beforeIn(other, x)).reduce<Seen | null>((a, b) => (a === null || b.ahead < a.ahead ? b : a), null);
    /** A lane free to move into: no kart in it from just behind to as far ahead as it looks. */
    const free = (x: number): boolean =>
      seen.every((other) => Math.abs(other.off - laneAt(x, other.near)) >= pass.clear || other.ahead < -pass.behind || other.ahead > reach(other));

    // A lane is changed only off a slide, and not again until it has settled in the last.
    if (state.drift.phase === 'none' && state.step - movedOn >= settle) {
      const blocker = nearestIn(lane);
      // A kart it closes on, or one that holds it back (it follows it, or it stands still behind it at the start).
      if (blocker && (speed - blocker.speed > pass.closing || held)) {
        // Out to the nearest free lane, the one nearer the middle first; with none, to a free line beside the kart in the
        // way (M7.7b), the side nearer first. A line beside it is a lane at the kart's point of the lap, so where the lanes
        // are coming together it is the line's own offset there over the lanes' share, held within the road's edge.
        // (To the half metre, so a racer makes few bots.)
        const part = Math.max(share[blocker.near]!, 0.25);
        const besides = [-1, 1].map((side) => Math.round(((blocker.off + side * pass.beside) / part) * 2) / 2).filter((x) => Math.abs(x) <= pass.edge);
        const nearest = (list: readonly number[]): number[] =>
          list.filter((x) => x !== lane).sort((a, b) => Math.abs(a - lane) - Math.abs(b - lane) || Math.abs(a) - Math.abs(b));
        const choice = nearest(lanes).find(free) ?? nearest(besides).find(free);
        if (choice !== undefined) [lane, movedOn] = [choice, state.step];
      } else if (!blocker && lane !== home && free(home)) {
        [lane, movedOn] = [home, state.step];
      }
    }

    // The bot drives the lane, at its pace: the kart's own top speed shared down. Catch-up moves the pace with how far it is
    // behind the nearest player still racing (kart 0 in M7; M8.4b); a stand-in for a player is that player's kart itself,
    // and none moves it.
    const pace = players.includes(me) ? ownPace : catchUpPace(ownPace, behindNearestPlayer(me, states, players, lapLength), cfg);
    const wanted = outOfSlide(state, botFor(lane)({ ...state, top: state.top * pace }));
    // A kart in its path that it cannot get past: it follows, braking rather than hitting it. In its path is where it is
    // and in the lane it is heading for. A kart it is steering out round, still in front of it and within the gap (one
    // standing still on the grid, say), it creeps past, a little faster than that kart, steering for its lane's side at
    // full lock until it is clear, rather than waiting behind it. Where the lanes come together for a corner in single file,
    // any kart moving ahead of it there is in its path, whatever lane it was in: the one behind gives way. A kart standing
    // still in its path (on the grid, or finished and coasted to a stop past the line, where the lanes may be squeezed
    // together) it comes up to no slower than creeping and creeps round within the gap, the same way. The player's kart,
    // still racing, it does none of this for (M7.7b, Tane): it drives on as it would, going round it in a free lane or
    // line if it can and bumping it out of the way if not.
    let follow = Infinity;
    let creepFrom: number | null = null;
    const braking = 2 * BRAKE_SHARE * cfg.car.brake.strength;
    for (const other of seen) {
      if (other.player) continue;
      const moving = other.speed > pass.creep;
      const merging = moving && share[other.near]! < 1 && other.ahead > 0 && other.ahead <= reach(other);
      if (!merging && !before(other, progress.off)) continue;
      const along = Math.max(0, other.speed);
      // Its speed, and what braking at the bot's share of the brake takes off before the gap (as `cornerLimit` brakes for a
      // corner); closer than the gap, less than its speed by as much, so it drops back.
      const beyond = other.ahead - pass.gap;
      const behind = along + Math.sign(beyond) * Math.sqrt(braking * Math.abs(beyond));
      if (!moving) follow = Math.min(follow, Math.max(along + pass.creep, behind));
      else if (merging || beforeIn(other, lane)) follow = Math.min(follow, behind);
      else if (other.ahead < pass.gap) follow = Math.min(follow, along + pass.creep);
      if (other.ahead < pass.gap && (!moving || !beforeIn(other, lane))) creepFrom = other.off;
    }
    held = follow <= speed + pass.closing;
    // Creeping round: for its lane if that is off to one side, else away from the kart (to the right if right behind it).
    const toward = laneAt(lane, progress.near) - progress.off;
    const side = Math.abs(toward) > 0.5 ? Math.sign(toward) : creepFrom !== null && progress.off < creepFrom ? -1 : 1;
    const steered = creepFrom !== null ? { ...wanted, steer: side } : wanted;
    if (follow >= speed) return steered;
    const pedals = pedalsFor(speed, follow, cfg);
    if ('brake' in pedals) {
      // Pressing for a slide, or in one, it brakes no harder than the bot does, short of what cancels the slide: a slide
      // cancelled in a drift corner leaves it on grip far too fast for the corner, into the wall (M7.4a's first races).
      const sliding = state.drift.phase !== 'none' || steered.drift === true;
      const brake = sliding ? Math.min(pedals.brake, cfg.car.drift.brakeCancel * BOT.slideBrake) : pedals.brake;
      return { ...steered, throttle: 0, brake };
    }
    return { ...steered, throttle: Math.min(steered.throttle ?? 0, pedals.throttle) };
  };
}
