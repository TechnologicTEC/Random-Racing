import { chaseNext, chaseStart, type ChaseRoomAt, type ChaseView } from '../camera/chase';
import type { ChaseConfig, GameConfig } from '../config';
import type { InputRecord } from '../sim/input';
import type { CarState, Sim } from '../sim/sim';
import { advance, blendState } from './drive';

/**
 * Driving on the page: the island's simulation, moved on by the fixed-step
 * loop, and the chase camera behind the car. No drawing and no devices here;
 * the page reads the keys and the controller and draws what this gives it.
 */
export interface Driving {
  /** Drives a new simulation, or none. The camera starts straight behind the car. */
  setSim(sim: Sim | null): void;
  /**
   * Drives a simulation that takes over from the last one at the same moment (the tuning panel's rebuild: a
   * snapshot of the old restored into the new). The camera carries on easing from where it was.
   */
  replaceSim(sim: Sim): void;
  sim(): Sim | null;
  /**
   * One frame of the page, `seconds` after the last. While `stepping`, the simulation takes the steps the loop
   * gives (`advance`) with `input`; otherwise it takes none and no time is carried over. Then the car to draw and
   * the camera are worked out (kept in a tunnel's room by `room`, M6.2c). Returns whether anything to draw changed.
   */
  frame(seconds: number, input: InputRecord, stepping: boolean, groundAt: (x: number, z: number) => number, room?: ChaseRoomAt): boolean;
  /**
   * Takes `steps` steps at once with `input`, for browser tests and the console. The page's next frame takes no
   * step of its own and shows exactly where the steps ended, with the camera straight behind the car.
   */
  run(steps: number, input: InputRecord): CarState;
  /** Puts the camera straight behind the car at the next frame instead of easing it there. */
  snap(): void;
  /** The car as it is drawn now: between the last two steps' states. Null before the first frame. */
  shown(): CarState | null;
  /** The simulation's state after its latest step, as it is (the sound reads it, M6.4b). Null without a simulation. */
  latest(): CarState | null;
  /**
   * The states after the latest steps, oldest first, one a step and ending with `latest`, as many as were asked for:
   * what the effects left behind the car are drawn from (M6.5a). Started afresh with a new simulation and where the
   * car is put back. Empty without a simulation.
   */
  recent(): readonly CarState[];
  /**
   * The moment drawn, in steps: the step count of the state shown, or part way between the last two when the car is
   * drawn between them. A ghost is read at this moment (M5.3), so it moves with the car by step, never by the clock.
   * Null without a simulation.
   */
  moment(): number | null;
  /** The chase camera now. Null before the first frame. */
  view(): ChaseView | null;
}

/**
 * @param keep how many of the latest steps' states to keep (`recent`), at least 1
 * @param chaseOf the chase camera's config, read each frame (the player's distance on the tuned config, M6.6b)
 */
export function createDriving(cfg: Pick<GameConfig, 'sim' | 'camera'>, keep = 1, chaseOf: () => ChaseConfig = () => cfg.camera.chase): Driving {
  let sim: Sim | null = null;
  let recent: CarState[] = [];
  const remember = (state: CarState): void => {
    recent.push(state);
    if (recent.length > Math.max(1, keep)) recent.splice(0, recent.length - Math.max(1, keep));
  };
  let before: CarState | null = null;
  let after: CarState | null = null;
  let shown: CarState | null = null;
  let view: ChaseView | null = null;
  let moment: number | null = null;
  let carried = 0;
  let snapNext = true;
  let holdNext = false;

  return {
    setSim(next) {
      sim = next;
      before = after = next ? next.state() : null;
      recent = after ? [after] : [];
      moment = after ? after.step : null;
      shown = null;
      view = null;
      carried = 0;
      snapNext = true;
      holdNext = false;
    },
    replaceSim(next) {
      sim = next;
      before = after = next.state();
      // The same moment carried on: the kept steps go on, the latest now the new simulation's.
      if (recent.at(-1)?.step === after.step) recent[recent.length - 1] = after;
      else recent = [after];
      moment = after.step;
      carried = 0;
    },
    sim: () => sim,

    frame(seconds, input, stepping, groundAt, room) {
      if (!sim || !after) return false;
      let steps = 0;
      let blend = 0;
      if (stepping && !holdNext) {
        const next = advance(carried, seconds, cfg.sim);
        carried = next.carried;
        blend = next.blend;
        for (; steps < next.steps; steps++) {
          sim.step(input);
          before = after;
          after = sim.state();
          // Put back at a checkpoint: no blend from where the car was, and the camera straight behind it there.
          if (before.respawn.respawns !== after.respawn.respawns) {
            before = after;
            snapNext = true;
            recent = [];
          }
          remember(after);
        }
      } else {
        carried = 0;
      }
      const wasHeld = holdNext;
      holdNext = false;
      const drawn = blend > 0 && before ? blendState(before, after, blend) : after;
      moment = blend > 0 && before ? before.step + (after.step - before.step) * blend : after.step;
      const changed = steps > 0 || shown === null || snapNext || wasHeld || drawn !== shown;
      shown = drawn;
      const chase = chaseOf();
      view = snapNext || !view ? chaseStart(drawn, groundAt, chase, room) : chaseNext(view, drawn, seconds, groundAt, chase, room);
      snapNext = false;
      return changed;
    },

    run(steps, input) {
      if (!sim) throw new Error('There is no simulation to run yet');
      // Each step's state kept only for the last `keep` steps, which are all the effects read.
      for (let k = 0; k < steps; k++) {
        sim.step(input);
        if (steps - k <= keep) {
          const state = sim.state();
          if (recent.length > 0 && state.respawn.respawns !== recent.at(-1)!.respawn.respawns) recent = [];
          remember(state);
        }
      }
      before = after = shown = recent.at(-1) ?? sim.state();
      moment = after.step;
      carried = 0;
      snapNext = true;
      holdNext = true;
      return after;
    },

    snap() {
      snapNext = true;
    },
    shown: () => shown,
    latest: () => after,
    recent: () => (sim ? recent : []),
    moment: () => moment,
    view: () => view,
  };
}
