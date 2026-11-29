import type { KartViewConfig } from '../config';
import type { Surface } from '../sim/car/surface';
import { rotate } from '../sim/quat';
import type { CarState } from '../sim/sim';
import { share, type Sprite } from './driftEffects';
import { DUST, toLinear, type Rgb } from './palette';

/**
 * The effects left behind the car in the world (M6.5): worked out from the car's last steps (`Driving.recent`), one
 * state a step, so a puff stays where it was made while the car drives on, and the same steps always give the same
 * picture. Positions here are in the world; `kartPose` brings them into the car's own directions to draw.
 */

/** What the trail effects read of the car at one step. */
export type TrailCar = Pick<CarState, 'step' | 'position' | 'rotation' | 'velocity' | 'wheels' | 'drift'>;

type Dusty = keyof typeof DUST;
const dusty = (surface: Surface | null): surface is Dusty => surface === 'grass' || surface === 'sand' || surface === 'rock' || surface === 'snow';
const UP = { x: 0, y: 1, z: 0 };
const RIGHT = { x: 1, y: 0, z: 0 };
const NONE = { x: 0, y: 0, z: 0 };
const clamp01 = (value: number): number => Math.min(1, Math.max(0, value));
const COLOURS = Object.fromEntries(Object.entries(DUST).map(([ground, rgb]) => [ground, rgb.map(toLinear) as Rgb])) as Record<Dusty, Rgb>;

/**
 * The dust off the road (M6.5a): from each rear wheel on grass, sand, rock or snow, a puff every `dust.every` steps in
 * that ground's colour, thicker the faster the car went then and in a slide, left behind where it was kicked up and
 * growing, rising, fading in and then out as it ages. Oldest first, left wheel before right.
 *
 * @param trail the car's last steps, oldest first, one a step
 * @param moment the moment drawn, in steps (`Driving.moment`): a puff born after it is not drawn yet
 * @param ball the radius of the ball each wheel casts (`car.wheels.radius`): the ground is that far under its middle
 */
export function dustSprites(trail: readonly TrailCar[], moment: number, look: KartViewConfig, ball: number, stepsPerSecond: number): Sprite[] {
  const out: Sprite[] = [];
  const { every, life, size, rise, spread, alpha, fadeIn, carry, least, full, slide, surfaces } = look.dust;
  const lifeSteps = Math.max(1, Math.round(life * stepsPerSecond));
  for (const car of trail) {
    if (car.step % every !== 0) continue;
    const age = moment - car.step;
    if (age < 0 || age >= lifeSteps) continue;
    const { velocity } = car;
    const speed = Math.hypot(velocity.x, velocity.y, velocity.z);
    const amount = clamp01((speed - least) / (full - least));
    if (amount <= 0) continue;
    const t = age / lifeSteps;
    const seconds = age / stepsPerSecond;
    const up = rotate(car.rotation, UP);
    const right = rotate(car.rotation, RIGHT);
    const thick = car.drift.phase === 'slide' ? slide : 1;
    // Thrown up fast, then slowly spreading.
    const half = size[0] + (size[1] - size[0]) * Math.sqrt(t);
    for (const w of [2, 3] as const) {
      const wheel = car.wheels[w];
      if (!wheel || !wheel.touching || !dusty(wheel.surface)) continue;
      const side = w === 2 ? -1 : 1;
      // Out to the wheel's own side as it ages, by its own share, so the puffs do not lie in one line.
      const out_ = side * spread * t * (0.5 + 0.5 * share(car.step, w, 21));
      const lift = half * 0.6 + rise * t;
      const at = {
        x: wheel.at.x - up.x * ball + velocity.x * carry * seconds + right.x * out_,
        y: wheel.at.y - up.y * ball + velocity.y * carry * seconds + right.y * out_ + lift,
        z: wheel.at.z - up.z * ball + velocity.z * carry * seconds + right.z * out_,
      };
      const fade = fadeIn > 0 ? Math.min(1, t / fadeIn) : 1;
      const opacity = Math.min(1, alpha * surfaces[wheel.surface] * amount * thick) * fade * (1 - t);
      out.push({ kind: 'smoke', at, axis: NONE, width: half, length: half, colour: COLOURS[wheel.surface], alpha: opacity });
    }
  }
  return out;
}
