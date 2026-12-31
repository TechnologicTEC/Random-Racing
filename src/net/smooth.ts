/**
 * One remote kart's received records, smoothed for drawing and moved on for bumping into (M8.5).
 *
 * Records are kept in the order they were taken (the sender's shared-clock time). The kart is drawn where it was a
 * moment ago: `online.drawBehind` on a quick link, up to `online.drawBehindMax` on a slow one, by how old the records
 * were when they came (`AGE_SHARE`), changing slowly (`BEHIND_RATE`). It is drawn between the two records either side
 * of that moment, joined along the curve their positions and velocities give (a cubic Hermite curve); past the newest
 * record, moved on by its velocity and the turn of pace of its last two records (stopping where it would come to rest),
 * and turned on by its spin, for at most `DRAW_AHEAD_S`, then held. When a new record changes where that puts the kart,
 * the difference is not shown at once but let out over a moment (`SETTLE_MS`, at most `CATCH_UP`), so the kart never
 * jumps. The drawn moment never goes back: a small step back of the shared clock holds the kart.
 *
 * For bumping into (`ahead`), the newest record is moved on to now by its velocity (and turned by its spin), for at most
 * `online.aheadMax`.
 *
 * A record older than the newest held (late, overtaken on the way) or the same again changes nothing: it is dropped.
 *
 * Pure: the time is passed in (shared-clock ms, `Clock.now`), and only +, -, *, / and square roots are used.
 */
import type { OnlineConfig } from '../config';
import type { BodyMotion } from '../sim/physics/carBody';
import type { Quat, Vec3 } from '../sim/quat';
import type { KartRecord, Smoother } from './types';

/** How long a silent kart takes to fade from seen to gone, once it has been silent for `online.fadeAfter` (ms). */
export const FADE_OUT_MS = 500;
/**
 * Records further apart than this (ms) are not joined: the kart waits at the first (moved on for `DRAW_AHEAD_S`) and is
 * shown at the second from its time (a laptop asleep, a dropped connection). Closer gaps (a stall in sending) are joined.
 */
const JOIN_GAP_MS = 1000;
/** Two records further apart than their speeds explain by more than this (m) are not joined: the kart was put back. */
const JOIN_SLACK_M = 2;
/**
 * How far past its newest record a kart is drawn moved on before it is held (s): as long as the longest gap joined, so a
 * stall in sending is drawn through without stopping the kart and then hurrying it on. Much longer than
 * `online.aheadMax` (the bumping pose's).
 */
export const DRAW_AHEAD_S = 1;
/**
 * The turn of pace (m/s², from the last two records' velocities) used to move a kart on past its newest record is held
 * to this: enough for a hard corner or braking, not a wall's knock carried on.
 */
const ACCEL_MAX = 60;
/** How long a correction from a new record takes to be let out: each frame keeps `SETTLE_MS / (SETTLE_MS + frame)` of what is left (ms). */
const SETTLE_MS = 80;
/**
 * A long correction is let out no faster than this (m/s on top of the kart's own movement), so even one after a stall
 * in sending never jumps the kart.
 */
const CATCH_UP = 20;
/** A correction longer than this (m) is shown at once: the records no longer describe the kart drawn (a put-back is never joined, so it shows at once anyway). */
const SNAP_M = 10;
/** The drawn moment never goes back by less than this (ms): a small step back of the shared clock holds the kart instead. */
const REWIND_MAX_MS = 1000;
/** Records kept: well over a second's worth at 20 a second. */
const KEEP = 32;
/** How many of the last records' ages on arrival choose how far behind to draw. */
const AGES_KEPT = 32;
/**
 * The kart is drawn as far behind as this share of those ages (9 in 10 of the records were that old or younger when they
 * came), held between `online.drawBehind` and `online.drawBehindMax`. The rest of the way past the newest record is guessed.
 */
const AGE_SHARE = 0.9;
/** How fast the draw-behind may change: this many ms for each ms of time (the kart drawn up to a tenth slower or faster meanwhile). */
export const BEHIND_RATE = 0.1;
/** The largest turn (radians) moved on in one go when turning a kart on by its spin; longer turns are taken in parts. */
const TURN_PART = 0.1;

/** Where the records put the kart at one moment, and the record its steering, drift and flags are taken from. */
interface Pose extends BodyMotion {
  near: KartRecord;
}

/** A smoother that also says how far behind it draws the kart now. */
export interface AdaptiveSmoother extends Smoother {
  /** How far behind the kart is drawn at the last `drawn` (s): between `online.drawBehind` and `online.drawBehindMax`. */
  behind(): number;
}

export function createSmoother(cfg: OnlineConfig): AdaptiveSmoother {
  const behindMin = cfg.drawBehind * 1000;
  const behindMax = cfg.drawBehindMax * 1000;
  const aheadMax = cfg.aheadMax;
  const fadeAfter = cfg.fadeAfter * 1000;
  let records: KartRecord[] = [];
  let heard = 0;
  // How old the last records were when they arrived, how far behind they ask to draw, and how far behind it is drawn.
  let ages: number[] = [];
  let wanted = behindMin;
  let behind: number | null = null;
  let lastNow: number | null = null;
  // What the last frame was drawn from, and the correction still being let out.
  let shown: KartRecord[] = [];
  let lastTarget: number | null = null;
  let offset: Vec3 = { x: 0, y: 0, z: 0 };
  let turnOffset: Quat = IDENTITY;

  return {
    add(record, receivedAt) {
      const newest = records[records.length - 1];
      if (newest && record.time <= newest.time) return;
      records = records.length >= KEEP ? [...records.slice(records.length - KEEP + 1), record] : [...records, record];
      heard = receivedAt;
      ages = ages.length >= AGES_KEPT ? [...ages.slice(ages.length - AGES_KEPT + 1), receivedAt - record.time] : [...ages, receivedAt - record.time];
      wanted = clamp(quantile(ages, AGE_SHARE), behindMin, behindMax);
    },

    behind() {
      return (behind ?? wanted) / 1000;
    },

    drawn(now) {
      if (records.length === 0) return null;
      // Move how far behind it draws towards what the records ask, slowly enough that the kart only slows or hurries a little.
      if (behind === null || lastNow === null) behind = wanted;
      else if (now > lastNow) behind += clamp(wanted - behind, -BEHIND_RATE * (now - lastNow), BEHIND_RATE * (now - lastNow));
      lastNow = now;
      let target = now - behind;
      if (lastTarget !== null && target < lastTarget && target > lastTarget - REWIND_MAX_MS) target = lastTarget;
      const pose = poseAt(records, target, DRAW_AHEAD_S);
      // Let out what is left of the last correction, then take up any new one, so the kart carries on from where it was drawn.
      if (lastTarget !== null) {
        const frame = Math.abs(target - lastTarget);
        const keep = SETTLE_MS / (SETTLE_MS + frame);
        // What is left: a share of it, but never less than it less CATCH_UP's worth of this frame.
        const size = length(offset);
        const left = Math.max(size * keep, size - (CATCH_UP * frame) / 1000);
        offset = size > 0 ? scale(offset, left / size) : offset;
        turnOffset = nlerp(IDENTITY, turnOffset, keep);
      }
      if (shown !== records && shown.length > 0) {
        const was = poseAt(shown, target, DRAW_AHEAD_S);
        const change = sub(pose.position, was.position);
        if (length(change) > SNAP_M) {
          offset = { x: 0, y: 0, z: 0 };
          turnOffset = IDENTITY;
        } else {
          offset = sub(offset, change);
          // The turn that takes the new pose's turn back to the one drawn from before: was * inverse(new).
          turnOffset = normalise(multiply(turnOffset, multiply(was.rotation, conjugate(pose.rotation))));
        }
      }
      if (length(offset) > SNAP_M) offset = { x: 0, y: 0, z: 0 };
      shown = records;
      lastTarget = target;
      const { near } = pose;
      return {
        slot: near.slot,
        position: add(pose.position, offset),
        rotation: normalise(multiply(turnOffset, pose.rotation)),
        velocity: pose.velocity,
        spin: pose.spin,
        steer: near.steer,
        drift: { ...near.drift },
        flags: { ...near.flags },
        item: near.item,
        effect: near.effect,
        fade: fadeOf(now - heard, fadeAfter),
      };
    },

    ahead(now) {
      const newest = records[records.length - 1];
      if (!newest) return null;
      return movedOn(newest, clamp((now - newest.time) / 1000, 0, aheadMax));
    },

    latest() {
      return records[records.length - 1] ?? null;
    },

    silentFor(now) {
      return records.length === 0 ? Infinity : now - heard;
    },
  };
}

/** The value a share `q` (0 to 1) of the way up the sorted numbers (at least one). */
function quantile(values: readonly number[], q: number): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.min(sorted.length - 1, Math.floor(q * sorted.length))]!;
}

/** 1 while heard from within `fadeAfter`, then falling to 0 over `FADE_OUT_MS`. */
function fadeOf(silent: number, fadeAfter: number): number {
  if (silent <= fadeAfter) return 1;
  return clamp(1 - (silent - fadeAfter) / FADE_OUT_MS, 0, 1);
}

/**
 * Where the records (in time order, at least one) put the kart at shared-clock time `target`: moved on past the newest
 * for at most `horizon` seconds.
 */
function poseAt(records: readonly KartRecord[], target: number, horizon: number): Pose {
  // The last record taken at or before the moment.
  let i = records.length - 1;
  while (i >= 0 && records[i]!.time > target) i--;
  if (i < 0) return { ...movedOn(records[0]!, 0), near: records[0]! };
  const a = records[i]!;
  const b = records[i + 1];
  if (b && joined(a, b)) return { ...hermite(a, b, (target - a.time) / (b.time - a.time)), near: target - a.time < b.time - target ? a : b };
  // Past the newest record (or before a gap): moved on along the bend and the turn of pace its last two records show.
  let seconds = Math.min((target - a.time) / 1000, horizon);
  const prev = records[i - 1];
  if (!prev || !joined(prev, a)) return { ...movedOn(a, seconds), near: a };
  let accel = scale(sub(a.velocity, prev.velocity), 1000 / (a.time - prev.time));
  const size = length(accel);
  if (size > ACCEL_MAX) accel = scale(accel, ACCEL_MAX / size);
  // Slowing along its way (braking, a wall): the guess stops where that speed reaches nothing, never going back.
  const speed = length(a.velocity);
  const slowing = speed > 0 ? -dot(accel, a.velocity) / speed : 0;
  if (slowing > 0) seconds = Math.min(seconds, speed / slowing);
  const moved = movedOn(a, seconds);
  moved.position = add(moved.position, scale(accel, (seconds * seconds) / 2));
  moved.velocity = add(moved.velocity, scale(accel, seconds));
  return { ...moved, near: a };
}

/**
 * Whether two records follow on from each other: close enough in time, and no further apart than their speeds explain.
 * Otherwise the kart was put back (or the sender missed a stretch), and it is not drawn gliding between them.
 */
function joined(a: KartRecord, b: KartRecord): boolean {
  const seconds = (b.time - a.time) / 1000;
  if (seconds * 1000 > JOIN_GAP_MS) return false;
  const speed = Math.max(length(a.velocity), length(b.velocity));
  return length(sub(b.position, a.position)) <= speed * seconds + JOIN_SLACK_M;
}

/** The pose `s` of the way (0 to 1) from record `a` to record `b`, along the cubic their positions and velocities give. */
function hermite(a: KartRecord, b: KartRecord, s: number): BodyMotion {
  const h = (b.time - a.time) / 1000;
  const s2 = s * s;
  const s3 = s2 * s;
  const h00 = 2 * s3 - 3 * s2 + 1;
  const h10 = (s3 - 2 * s2 + s) * h;
  const h01 = -2 * s3 + 3 * s2;
  const h11 = (s3 - s2) * h;
  const p = (pa: number, va: number, pb: number, vb: number): number => h00 * pa + h10 * va + h01 * pb + h11 * vb;
  return {
    position: {
      x: p(a.position.x, a.velocity.x, b.position.x, b.velocity.x),
      y: p(a.position.y, a.velocity.y, b.position.y, b.velocity.y),
      z: p(a.position.z, a.velocity.z, b.position.z, b.velocity.z),
    },
    rotation: nlerp(a.rotation, b.rotation, s),
    velocity: mix(a.velocity, b.velocity, s),
    spin: mix(a.spin, b.spin, s),
  };
}

/** A record moved on by its velocity and turned on by its spin for `seconds`. */
function movedOn(record: KartRecord, seconds: number): BodyMotion {
  return {
    position: add(record.position, scale(record.velocity, seconds)),
    rotation: seconds === 0 ? { ...record.rotation } : turnOn(record.rotation, record.spin, seconds),
    velocity: { ...record.velocity },
    spin: { ...record.spin },
  };
}

/**
 * A turn turned on by a spin (radians a second about each axis, in the world's frame) for `seconds`: small steps of
 * q + (w q / 2) dt, each made one long again. Close to the true turn for the short times a kart is moved on.
 */
function turnOn(q: Quat, spin: Vec3, seconds: number): Quat {
  const angle = length(spin) * seconds;
  const parts = Math.max(1, Math.ceil(angle / TURN_PART));
  const dt = seconds / parts / 2;
  let { x, y, z, w } = q;
  for (let k = 0; k < parts; k++) {
    // (spin, 0) times (x, y, z, w): w * spin + spin x (x, y, z), and -spin . (x, y, z).
    const nx = x + dt * (w * spin.x + spin.y * z - spin.z * y);
    const ny = y + dt * (w * spin.y + spin.z * x - spin.x * z);
    const nz = z + dt * (w * spin.z + spin.x * y - spin.y * x);
    const nw = w - dt * (spin.x * x + spin.y * y + spin.z * z);
    const n = Math.sqrt(nx * nx + ny * ny + nz * nz + nw * nw);
    x = nx / n;
    y = ny / n;
    z = nz / n;
    w = nw / n;
  }
  return { x, y, z, w };
}

const IDENTITY: Quat = Object.freeze({ x: 0, y: 0, z: 0, w: 1 });

/** The turn `b` and then `a` (a times b). */
function multiply(a: Quat, b: Quat): Quat {
  return {
    x: a.w * b.x + a.x * b.w + a.y * b.z - a.z * b.y,
    y: a.w * b.y - a.x * b.z + a.y * b.w + a.z * b.x,
    z: a.w * b.z + a.x * b.y - a.y * b.x + a.z * b.w,
    w: a.w * b.w - a.x * b.x - a.y * b.y - a.z * b.z,
  };
}

/** The turn undone (for a turn one long). */
function conjugate(q: Quat): Quat {
  return { x: -q.x, y: -q.y, z: -q.z, w: q.w };
}

function normalise(q: Quat): Quat {
  const n = Math.sqrt(q.x * q.x + q.y * q.y + q.z * q.z + q.w * q.w);
  return { x: q.x / n, y: q.y / n, z: q.z / n, w: q.w / n };
}

/** A turn part way between two (0 gives `a`), the short way round, made one long again. */
function nlerp(a: Quat, b: Quat, s: number): Quat {
  const flip = a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w < 0 ? -1 : 1;
  const t = s * flip;
  const r = 1 - s;
  const x = a.x * r + b.x * t;
  const y = a.y * r + b.y * t;
  const z = a.z * r + b.z * t;
  const w = a.w * r + b.w * t;
  const n = Math.sqrt(x * x + y * y + z * z + w * w);
  return { x: x / n, y: y / n, z: z / n, w: w / n };
}

function mix(a: Vec3, b: Vec3, s: number): Vec3 {
  const r = 1 - s;
  return { x: a.x * r + b.x * s, y: a.y * r + b.y * s, z: a.z * r + b.z * s };
}

function dot(a: Vec3, b: Vec3): number {
  return a.x * b.x + a.y * b.y + a.z * b.z;
}

function add(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x + b.x, y: a.y + b.y, z: a.z + b.z };
}

function sub(a: Vec3, b: Vec3): Vec3 {
  return { x: a.x - b.x, y: a.y - b.y, z: a.z - b.z };
}

function scale(a: Vec3, k: number): Vec3 {
  return { x: a.x * k, y: a.y * k, z: a.z * k };
}

function length(a: Vec3): number {
  return Math.sqrt(a.x * a.x + a.y * a.y + a.z * a.z);
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}
