import type { GameConfig, PhysicsConfig } from '../config';
import type { WorldResult } from '../gen/types';
import type { DrawnKart } from '../net/types';
import { roadPoint, roadUp } from '../sim/items/road';
import { quatFromAxes, type Vec3 } from '../sim/quat';
import { add, scale } from '../sim/vec';
import type { KartPose } from './carShape';
import { onRoad, type ItemsShown } from './itemPlaces';
import type { KartItemLook } from './kartItems';
import { shownKart, type ShownKart } from './remoteKarts';

/**
 * A made-up race's items (M9.5), for the test address `look=items` (with `dev=1`), as `madeUpPack.ts` makes up karts: a
 * row of boxes with one gone, seaweed, a coconut and a gull ahead of your kart, and three friends, one in a bubble, one
 * spun out and one in a gale. No race, no rules and no network: everything stands at one moment, so the same address
 * draws the same picture.
 */

/** `near`: your kart before the row. `far`: the row about 100 m from the camera, and no friends. `tunnel`: the near scene in the lap's longest tunnel, seen from behind a kart of its own there. */
export type ItemsScene = 'near' | 'far' | 'tunnel';

/** What the address asks for: the scene, and what acts on your own kart (`you=`), or null for nothing. */
export interface ItemsAddress {
  view: ItemsScene;
  you: KartItemLook | null;
}

const NOTHING: KartItemLook = { spin: 0, bubble: 0, gust: false, gale: false, hitFor: -1 };
/** What `you=` puts on your own kart, by name. */
export const YOURS: Readonly<Record<'bubble' | 'hit' | 'gust' | 'gale', KartItemLook>> = {
  bubble: { ...NOTHING, bubble: 1 },
  hit: { ...NOTHING, spin: 0.2, hitFor: 12 },
  gust: { ...NOTHING, gust: true },
  gale: { ...NOTHING, gale: true },
};

/** The scene the address asks for (`look=items`, with `view=far` or `view=tunnel`, and `you=`), or null without it or out of developer mode. */
export function itemsAddress(params: URLSearchParams, dev: boolean): ItemsAddress | null {
  if (!dev || params.get('look') !== 'items') return null;
  const view = params.get('view');
  const you = Object.entries(YOURS).find(([name]) => name === params.get('you'));
  return { view: view === 'far' || view === 'tunnel' ? view : 'near', you: you ? you[1] : null };
}

/** The made-up items at their moment, and the karts among them. */
export interface MadeUpItems {
  shown: ItemsShown;
  karts: { kart: DrawnKart; item: KartItemLook }[];
  /** How far ahead of your kart the row is, in metres along the lap. */
  rowAhead: number;
  /** The slot of the kart the camera is behind, or null for your own. */
  watch: number | null;
}

/** The step it is drawn at. */
const MOMENT = 600;
/** Long enough for a box to have been there, or gone, for good. */
const LONG = 600;

/** Where everything is, in metres ahead of your kart and right of the road's middle. */
const NEAR = {
  row: 17,
  things: [
    { kind: 'seaweed', ahead: 8, off: 3.4 },
    { kind: 'coconut', ahead: 10, off: -2.2 },
    { kind: 'gull', ahead: 12, off: 1 },
  ],
  karts: [
    { slot: 2, ahead: 6, off: -5.6, item: { ...NOTHING, bubble: 1 } },
    { slot: 3, ahead: 12, off: 6, item: { ...NOTHING, spin: 0.2, hitFor: 8 } },
    { slot: 4, ahead: 12.5, off: -6.4, item: { ...NOTHING, gale: true } },
  ],
} as const;
const FAR = {
  row: 93,
  things: [
    { kind: 'seaweed', ahead: 55, off: 4 },
    { kind: 'coconut', ahead: 70, off: -3 },
    { kind: 'gull', ahead: 80, off: 2 },
  ],
  karts: [],
} as const;

/** The box of the row that is gone: second from the right. */
const GONE = 3;
/** The longest tunnel's scene starts this far inside it, past the daylight at its mouth. */
const INSIDE = 12;

/** The made-up scene on a world, or null for `tunnel` on an island with none. */
export function madeUpItems(world: Pick<WorldResult, 'track' | 'road'>, cfg: PhysicsConfig & Pick<GameConfig, 'items'>, view: ItemsScene): MadeUpItems | null {
  const { line } = world.track.candidates[world.track.winnerIndex]!;
  const { spans } = world.road.tunnels;
  if (view === 'tunnel' && spans.length === 0) return null;
  const longest = spans.reduce((a, b) => (b.sampleCount > a.sampleCount ? b : a), spans[0]!);
  const start = view === 'tunnel' ? longest.startIndex * line.spacing + INSIDE : -cfg.sim.start.back;
  const scene = view === 'far' ? FAR : NEAR;

  const above = cfg.car.body.halfHeight + cfg.car.suspension.rideHeight;
  const kartOn = (slot: number, along: number, off: number): DrawnKart => {
    const point = roadPoint(world, along, off);
    const up = roadUp(point);
    return {
      slot,
      position: add(point.position, scale(up, above)),
      rotation: quatFromAxes(point.right, up, scale(point.forward, -1)),
      velocity: scale(point.forward, 14),
      spin: { x: 0, y: 0, z: 0 },
      steer: 0,
      drift: { phase: 'none', dir: 0, tier: 0, boostTier: 0 },
      flags: { passing: false, respawning: false },
      item: 0,
      effect: 0,
      fade: 1,
    };
  };
  const karts: MadeUpItems['karts'] = scene.karts.map(({ slot, ahead, off, item }) => ({ kart: kartOn(slot, start + ahead, off), item }));
  if (view === 'tunnel') karts.unshift({ kart: kartOn(1, start, 0), item: NOTHING });
  return {
    shown: {
      boxes: cfg.items.rows.boxes.map((off, k) => {
        const { position, normal } = onRoad(world, start + scene.row, off);
        return { position, normal, up: k !== GONE, since: LONG };
      }),
      things: scene.things.map(({ kind, ahead, off }, k) => ({ key: `${k + 2}:${100 + k}`, kind, ...onRoad(world, start + ahead, off), age: 90 + k })),
      moment: MOMENT,
    },
    karts,
    rowAhead: scene.row,
    watch: view === 'tunnel' ? 1 : null,
  };
}

/** The made-up karts for the view's `setKarts`, seen from `eye`: as `shownKart` draws any kart from the network. */
export function itemsKarts(made: MadeUpItems, resting: KartPose, cfg: Pick<GameConfig, 'car' | 'render' | 'sim'>, eye: Vec3): (ShownKart | null)[] {
  return made.karts.map(({ kart, item }) => shownKart(kart, made.shown.moment, resting, cfg, eye, [], 1, made.shown.moment, item));
}
