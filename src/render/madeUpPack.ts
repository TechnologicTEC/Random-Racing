import type { GameConfig, PhysicsConfig } from '../config';
import type { DrawnKart, KartDrift } from '../net/types';
import { gridPoses, type LapWorld } from '../sim/grid';
import { rotate, type Vec3 } from '../sim/quat';
import { packShare, slidingNear, type KartPose } from './carShape';
import type { NameTag } from './nameTags';
import { kartOpacity, remoteCar, shownKart, slotColour, type ShownKart } from './remoteKarts';

/**
 * A made-up pack of karts from the network (M8.7b), for the test address `look=pack` (with `dev=1`): the online race's
 * karts and name tags drawn with no network and no server. Seven karts stand on a race's grid moved along the lap so
 * that your kart, driven as usual from its start, is in its back row: the pack ahead of and beside you, as in a race of
 * 8 from the back of the grid. They are frozen at one moment, each going along the lap; some sliding, one on a boost.
 */

/** The made-up players' names, over the karts in `PACK_TAGGED` with `names=1`. */
export const PACK_NAMES = ['Sam', 'Alex', 'Kiri'] as const;
/** The room slots of the made-up players, tagged with `names=1`: the front row's left (sliding), the next row's middle and its right (sliding), so no tag lies over another from behind. */
export const PACK_TAGGED = [3, 5, 7] as const;
/** How far faded the kart `fade=N` names is (`DrawnKart.fade`). */
export const PACK_FADE = 0.5;
/** How fast the made-up karts go, in metres per second, along the lap. */
const PACK_SPEED = 14;
/** The step the pack is drawn at, and how many steps of trail are made up before it (a second at 60 steps a second). */
const PACK_MOMENT = 600;
const TRAIL_STEPS = 60;

/** What each made-up kart is doing, by slot: its steering and its drift. */
const DOING: Record<number, { steer: number; drift: KartDrift }> = {
  3: { steer: 90, drift: { phase: 'slide', dir: 1, tier: 2, boostTier: 0 } },
  4: { steer: 0, drift: { phase: 'none', dir: 0, tier: 0, boostTier: 1 } },
  6: { steer: 25, drift: { phase: 'none', dir: 0, tier: 0, boostTier: 0 } },
  7: { steer: -100, drift: { phase: 'slide', dir: -1, tier: 3, boostTier: 0 } },
};
const STRAIGHT = { steer: 0, drift: { phase: 'none', dir: 0, tier: 0, boostTier: 0 } as KartDrift };

/** What the test address asks for: tags over three karts (`names=1`), a faded kart (`fade=N`) and the camera on a kart (`watch=N`), N a made-up kart's slot, 2 to 8. */
export interface PackAddress {
  names: boolean;
  fade: number | null;
  watch: number | null;
}

/** The made-up pack the address asks for, or null without `look=pack` or out of developer mode. */
export function packAddress(params: URLSearchParams, dev: boolean): PackAddress | null {
  if (!dev || params.get('look') !== 'pack') return null;
  const slot = (name: string): number | null => {
    const text = params.get(name);
    if (text === null || !/^[2-8]$/.test(text.trim())) return null;
    return Number(text);
  };
  return { names: params.get('names') === '1', fade: slot('fade'), watch: slot('watch') };
}

/** The made-up pack at its moment: each kart, its last steps (oldest first), its smoke's share in the pack, and its tag. */
export interface MadeUpPack {
  karts: DrawnKart[];
  trails: { step: number; kart: DrawnKart }[][];
  smoke: number[];
  tags: (NameTag | null)[];
  /** The step it is drawn at. */
  moment: number;
}

/** The world with its lap begun `by` samples further on, so a grid built on it stands that much further along. */
function movedOn(world: LapWorld, by: number): LapWorld {
  const winner = world.track.candidates[world.track.winnerIndex]!;
  const n = winner.line.count;
  const roll = (values: Float64Array): Float64Array => values.map((_, i) => values[(i + by) % n]!);
  const { line, profile } = winner;
  const moved = {
    ...winner,
    line: { ...line, x: roll(line.x), z: roll(line.z), tx: roll(line.tx), tz: roll(line.tz), curvature: roll(line.curvature) },
    profile: { ...profile, height: roll(profile.height) },
  };
  return {
    ...world,
    track: { ...world.track, candidates: world.track.candidates.map((candidate, k) => (k === world.track.winnerIndex ? moved : candidate)) },
    road: { ...world.road, cross: roll(world.road.cross) },
  };
}

/** A made-up kart at `position`, moved on by its speed `seconds` later (negative for earlier). */
const movedBy = (kart: DrawnKart, seconds: number): DrawnKart => ({
  ...kart,
  position: { x: kart.position.x + kart.velocity.x * seconds, y: kart.position.y + kart.velocity.y * seconds, z: kart.position.z + kart.velocity.z * seconds },
});

/**
 * The made-up pack on a world: 7 karts in slots 2 to 8 on a grid of 8 (`gridPoses`) moved along the lap so that its
 * back row's middle place is where your kart starts (`startPose`); you are slot 1. Each goes along the lap at
 * `PACK_SPEED`, doing what `DOING` says; the kart `fade` names is at `PACK_FADE`; with `names` three are players
 * (`PACK_TAGGED`) with tags in their colours.
 */
export function madeUpPack(world: LapWorld, cfg: PhysicsConfig & Pick<GameConfig, 'render'>, address: PackAddress): MadeUpPack {
  const { lanes, rowGap } = cfg.racers.grid;
  const count = 8;
  const backRow = Math.floor((count - 1) / lanes.length);
  const yours = backRow * lanes.length;
  const { line } = world.track.candidates[world.track.winnerIndex]!;
  const places = gridPoses(movedOn(world, Math.round((backRow * rowGap) / line.spacing)), cfg, count);
  const others = places.filter((_, place) => place !== yours);
  const karts = others.map((pose, k): DrawnKart => {
    const slot = k + 2;
    const forward = rotate(pose.rotation, { x: 0, y: 0, z: -1 });
    const doing = DOING[slot] ?? STRAIGHT;
    return {
      slot,
      position: pose.position,
      rotation: pose.rotation,
      velocity: { x: forward.x * PACK_SPEED, y: forward.y * PACK_SPEED, z: forward.z * PACK_SPEED },
      spin: { x: 0, y: 0, z: 0 },
      steer: doing.steer,
      drift: doing.drift,
      flags: { passing: false, respawning: false },
      item: 0,
      effect: 0,
      fade: slot === address.fade ? PACK_FADE : 1,
    };
  });
  const sps = cfg.sim.stepsPerSecond;
  const trails = karts.map((kart) =>
    Array.from({ length: TRAIL_STEPS }, (_, k) => {
      const step = PACK_MOMENT - TRAIL_STEPS + k;
      return { step, kart: movedBy(kart, (step - PACK_MOMENT) / sps) };
    }),
  );
  const you = places[yours]!;
  const sliding = slidingNear([{ position: you.position, drift: { phase: 'none' } }, ...karts], cfg.render.racers.pack.near);
  const smoke = karts.map((_, k) => packShare(sliding[k + 1]!));
  const tags = karts.map((kart): NameTag | null => {
    const tagged = (PACK_TAGGED as readonly number[]).indexOf(kart.slot);
    if (!address.names || tagged < 0) return null;
    return { name: PACK_NAMES[tagged]!, colour: slotColour(kart.slot), position: kart.position, opacity: kartOpacity(kart, cfg.render.online) };
  });
  return { karts, trails, smoke, tags, moment: PACK_MOMENT };
}

/** The made-up pack for the view's `setKarts`, seen from `eye`: as `shownKart` draws any kart from the network. */
export function packShown(pack: MadeUpPack, resting: KartPose, cfg: Pick<GameConfig, 'car' | 'render' | 'sim'>, eye: Vec3): (ShownKart | null)[] {
  return pack.karts.map((kart, k) => {
    const trail = pack.trails[k]!.map(({ step, kart: then }) => remoteCar(then, step, resting, cfg));
    return shownKart(kart, pack.moment, resting, cfg, eye, trail, pack.smoke[k], pack.moment);
  });
}
