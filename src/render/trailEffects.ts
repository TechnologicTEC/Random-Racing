import type { KartViewConfig } from '../config';
import type { Surface } from '../sim/car/surface';
import { rotate, type Vec3 } from '../sim/quat';
import type { CarState } from '../sim/sim';
import { share, type Sprite } from './driftEffects';
import { DUST, SMOKE, toLinear, type Rgb } from './palette';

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
const SMOKE_COLOUR = SMOKE.map(toLinear) as Rgb;

/** How a trail's puffs grow and fade (`render.car.dust` or `.smoke`); `PuffPick` says whether a wheel at a step makes one, in what colour and how thick. */
interface PuffLook {
  every: number;
  life: number;
  size: readonly [number, number];
  rise: number;
  spread: number;
  alpha: number;
  fadeIn: number;
  carry: number;
}
type PuffPick = (car: TrailCar, wheel: NonNullable<TrailCar['wheels'][number]>) => { colour: Rgb; strength: number } | null;

/**
 * Puffs left in the world behind the car: from each rear wheel `pick` chooses, one every `every` steps, left where its
 * wheel was then (moving on at `carry` of the car's speed then) and growing, rising, drifting out to the wheel's side,
 * fading in and then out as it ages. Oldest first, left wheel before right.
 *
 * @param choice which of a step's shares spreads them, so two kinds of puff do not lie in the same places
 */
function puffs(trail: readonly TrailCar[], moment: number, ball: number, stepsPerSecond: number, look: PuffLook, choice: number, pick: PuffPick): Sprite[] {
  const out: Sprite[] = [];
  const { every, life, size, rise, spread, alpha, fadeIn, carry } = look;
  const lifeSteps = Math.max(1, Math.round(life * stepsPerSecond));
  for (const car of trail) {
    if (car.step % every !== 0) continue;
    const age = moment - car.step;
    if (age < 0 || age >= lifeSteps) continue;
    const { velocity } = car;
    const t = age / lifeSteps;
    const seconds = age / stepsPerSecond;
    let up: Vec3 | null = null;
    let right: Vec3 | null = null;
    // Thrown up fast, then slowly spreading.
    const half = size[0] + (size[1] - size[0]) * Math.sqrt(t);
    for (const w of [2, 3] as const) {
      const wheel = car.wheels[w];
      if (!wheel || !wheel.touching) continue;
      const made = pick(car, wheel);
      if (!made) continue;
      up ??= rotate(car.rotation, UP);
      right ??= rotate(car.rotation, RIGHT);
      const side = w === 2 ? -1 : 1;
      // Out to the wheel's own side as it ages, by its own share, so the puffs do not lie in one line.
      const out_ = side * spread * t * (0.5 + 0.5 * share(car.step, w, choice));
      const lift = half * 0.6 + rise * t;
      const at = {
        x: wheel.at.x - up.x * ball + velocity.x * carry * seconds + right.x * out_,
        y: wheel.at.y - up.y * ball + velocity.y * carry * seconds + right.y * out_ + lift,
        z: wheel.at.z - up.z * ball + velocity.z * carry * seconds + right.z * out_,
      };
      const fade = fadeIn > 0 ? Math.min(1, t / fadeIn) : 1;
      const opacity = Math.min(1, alpha * made.strength) * fade * (1 - t);
      out.push({ kind: 'smoke', at, axis: NONE, width: half, length: half, colour: made.colour, alpha: opacity });
    }
  }
  return out;
}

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
  const { least, full, slide, surfaces } = look.dust;
  return puffs(trail, moment, ball, stepsPerSecond, look.dust, 21, (car, wheel) => {
    if (!dusty(wheel.surface)) return null;
    const { velocity } = car;
    const amount = clamp01((Math.hypot(velocity.x, velocity.y, velocity.z) - least) / (full - least));
    if (amount <= 0) return null;
    const thick = car.drift.phase === 'slide' ? slide : 1;
    return { colour: COLOURS[wheel.surface], strength: surfaces[wheel.surface] * amount * thick };
  });
}

/**
 * The tyre smoke (M6.5b): from each rear wheel on the road or a kerb, a pale puff every `smoke.every` steps of a slide,
 * left in the world where it was made, so it hangs in the air behind the car after the slide ends. Off the road a
 * wheel throws dust instead (`dustSprites`). Oldest first, left wheel before right.
 *
 * @param trail the car's last steps, oldest first, one a step
 * @param moment the moment drawn, in steps (`Driving.moment`): a puff born after it is not drawn yet
 * @param ball the radius of the ball each wheel casts (`car.wheels.radius`): the ground is that far under its middle
 */
export function smokeSprites(trail: readonly TrailCar[], moment: number, look: KartViewConfig, ball: number, stepsPerSecond: number): Sprite[] {
  return puffs(trail, moment, ball, stepsPerSecond, look.smoke, 23, (car, wheel) =>
    car.drift.phase === 'slide' && (wheel.surface === 'road' || wheel.surface === 'kerb') ? { colour: SMOKE_COLOUR, strength: 1 } : null,
  );
}
