import type { GameConfig, OnlineViewConfig } from '../config';
import type { DrawnKart } from '../net/types';
import type { Surface } from '../sim/car/surface';
import { rotate, type Vec3 } from '../sim/quat';
import { effectShare, fadeSprites, kartPose, thinSmoke, type KartPose, type PosedCar } from './carShape';
import type { KartItemLook } from './kartItems';
import { KART, RACER_COLOURS, type Rgb } from './palette';
import type { TrailCar } from './trailEffects';

/**
 * Karts from the network (M8.7b), drawn as M7's racers are (`setRacers`): the same body, effects and thinner smoke in a
 * pack, from a smoothed pose (`DrawnKart`, M8.5) in place of the simulation's state. A record has no wheels, no hop and
 * no time left on a boost, so the kart is drawn on the wheels of the kart at rest, leaning and counter-steering wholly
 * in a slide, and on a boost with its flame but not the burst of letting go. Plain numbers: no Three.js.
 */

/** The boost left that a kart on a boost is drawn with: above 0, so the flame shows, and past the burst of letting go, which a record cannot time. */
const BOOST_SEEN = 1e-3;

/** A kart's body colour by its room slot: slot 1 the kart's own yellow-orange, slots 2 to 8 the racers' colours in order. */
export function slotColour(slot: number): Rgb {
  if (slot <= 1) return KART.body;
  return RACER_COLOURS[(slot - 2) % RACER_COLOURS.length]!;
}

/**
 * How solid a kart from the network is drawn, 0 to 1: its fade (1 while heard from), less while it waits to be put back
 * (`view.respawnShown`, `render.online`).
 */
export function kartOpacity(kart: Pick<DrawnKart, 'fade' | 'flags'>, view: Pick<OnlineViewConfig, 'respawnShown'>): number {
  const fade = Math.min(1, Math.max(0, kart.fade));
  return kart.flags.respawning ? fade * view.respawnShown : fade;
}

/** A kart from the network as the drawing reads it at one step: for `kartPose`, and one step of its trail (`TrailCar`). */
export type RemoteCar = TrailCar & PosedCar;

/**
 * A kart from the network as the drawing reads a kart's state at step `step`: its wheels where the resting kart's are
 * (`resting`, the page's `kartPose` of a kart at rest), each on `surface` (the road unless told), so `kartPose` stands
 * it on the road as it stands a racer; its drift as far as the record tells it.
 */
export function remoteCar(kart: DrawnKart, step: number, resting: KartPose, cfg: Pick<GameConfig, 'car' | 'render'>, surface: Surface = 'road'): RemoteCar {
  const lift = cfg.render.car.wheelRadius - cfg.car.wheels.radius;
  const { position, rotation } = kart;
  const wheels = resting.wheels.map((wheel) => {
    const out = rotate(rotation, { x: wheel.at.x, y: wheel.at.y - lift, z: wheel.at.z });
    return { touching: true, squash: 0, surface, at: { x: position.x + out.x, y: position.y + out.y, z: position.z + out.z } };
  });
  const { phase, dir, tier, boostTier } = kart.drift;
  return {
    step,
    position,
    rotation,
    velocity: kart.velocity,
    wheels,
    input: { steer: kart.steer },
    drift: {
      phase,
      dir,
      tier,
      angle: phase === 'slide' && dir !== 0 ? cfg.car.drift.angle : 0,
      hop: 0,
      boostLeft: boostTier > 0 ? BOOST_SEEN : 0,
      boostTier,
      ended: null,
      ends: 0,
    },
  };
}

/** A kart for the view's `setKarts`: where and how it is drawn, its body colour, and how solid. */
export interface ShownKart {
  pose: KartPose;
  colour: Rgb;
  opacity: number;
}

/**
 * A kart from the network ready to draw at step `step`, or null once it has faded out: in its slot's colour, its
 * effects faded with the distance from the camera at `eye` as a racer's are (`render.racers`), its smoke thinned by
 * `smoke` in a pack (`packShare`, M7.7d), and everything as see-through as it is (`kartOpacity`).
 *
 * @param trail its last steps, oldest first (`remoteCar` of each), for the smoke and dust it leaves; none leaves none
 * @param moment the moment drawn, in steps; `step` if not given
 * @param item what an item does to it (M9.5): its turn and its bubble show from any distance, its sprites as its other effects
 */
export function shownKart(
  kart: DrawnKart,
  step: number,
  resting: KartPose,
  cfg: Pick<GameConfig, 'car' | 'render' | 'sim'>,
  eye: Vec3,
  trail: readonly TrailCar[] = [],
  smoke = 1,
  moment = step,
  item?: KartItemLook,
): ShownKart | null {
  const opacity = kartOpacity(kart, cfg.render.online);
  if (opacity <= 0) return null;
  const { effectsFull, effectsWithin } = cfg.render.racers;
  const away = Math.hypot(kart.position.x - eye.x, kart.position.y - eye.y, kart.position.z - eye.z);
  const share = effectShare(away, effectsFull, effectsWithin);
  const pose = kartPose(remoteCar(kart, step, resting, cfg), cfg, share > 0 ? trail : [], moment, item);
  return { pose: fadeSprites(thinSmoke(pose, smoke), share * opacity), colour: slotColour(kart.slot), opacity };
}
