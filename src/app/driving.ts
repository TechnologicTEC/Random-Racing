import { chaseNext, chaseStart, type ChaseRoomAt, type ChaseView } from '../camera/chase';
import type { ChaseConfig, GameConfig } from '../config';
import type { InputRecord } from '../sim/input';
import type { Racing } from '../sim/racers';
import type { CarState, Sim } from '../sim/sim';
import { advance, blendState } from './drive';

/**
 * A simulation of several karts on the page (M7.5b): a race against the racers, kart 0 the player's (`Sim.state`), every
 * kart's state after each step (`states`). It is never tuned (T does nothing in it), so it has no snapshot.
 */
export interface FieldSim extends Sim {
  states(): CarState[];
  /** Each kart's place, kart 0's first, 1 the leader. */
  places(): number[];
}

/** A race against the racers as the page drives it: stepped with the player's input, kart 0's state its own. */
export function fieldSim(racing: Racing): FieldSim {
  const refuse = (): never => {
    throw new Error('A race against the racers is never tuned, so it has no snapshot');
  };
  return {
    step: (input) => racing.step(input),
    state: () => racing.field.states()[0]!,
    states: () => racing.field.states(),
    places: () => racing.places(),
    hash: () => racing.hash(),
    snapshot: refuse,
    restore: refuse,
    free: () => racing.free(),
  };
}

/** Whether a simulation is a field of several karts. */
function isField(sim: Sim): sim is FieldSim {
  return typeof (sim as Partial<FieldSim>).states === 'function';
}

/**
 * Driving on the page: the island's simulation, moved on by the fixed-step
 * loop, and the chase camera behind the car. No drawing and no devices here;
 * the page reads the keys and the controller and draws what this gives it.
 * In a race against the racers (M7.5b) the other karts are kept and blended the same way.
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
   * `speed` runs the clock that many times as fast, the cap on steps a frame with it (the race running on behind the
   * results card, M7.5b). `budget`, in seconds, stops the frame's steps before one more would take them past it, going
   * by the steps' average so far: always one step at least, and the time not stepped dropped (M7.6: the run-on paced by
   * the time its steps take, so a slow frame never asks for more steps and a slower one after).
   */
  frame(
    seconds: number,
    input: InputRecord,
    stepping: boolean,
    groundAt: (x: number, z: number) => number,
    room?: ChaseRoomAt,
    speed?: number,
    budget?: number,
  ): boolean;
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
  /** In a race against the racers (M7.5b): the other karts as they are drawn now, blended as the car is; none otherwise. */
  others(): readonly CarState[];
  /** Each other kart's latest steps, as `recent` is the car's. */
  othersRecent(): readonly (readonly CarState[])[];
  /** Every kart after the latest step, kart 0's first (just the car's without racers). Empty without a simulation. */
  latestAll(): readonly CarState[];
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
 * @param now the clock a frame's `budget` is measured by, in milliseconds
 */
export function createDriving(
  cfg: Pick<GameConfig, 'sim' | 'camera'>,
  keep = 1,
  chaseOf: () => ChaseConfig = () => cfg.camera.chase,
  now: () => number = () => performance.now(),
): Driving {
  const most = Math.max(1, keep);
  let sim: Sim | null = null;
  let field: FieldSim | null = null;
  let recent: CarState[] = [];
  const remember = (state: CarState): void => {
    recent.push(state);
    if (recent.length > most) recent.splice(0, recent.length - most);
  };
  let before: CarState | null = null;
  let after: CarState | null = null;
  let shown: CarState | null = null;
  let view: ChaseView | null = null;
  let moment: number | null = null;
  let carried = 0;
  let snapNext = true;
  let holdNext = false;
  // The other karts in a race against the racers: before and after the latest step, as drawn, and their latest steps.
  let othersBefore: CarState[] = [];
  let othersAfter: CarState[] = [];
  let othersShown: CarState[] = [];
  let othersTrail: CarState[][] = [];

  /** Reads every kart after a step: the car's state, and the others'. */
  const read = (): CarState => {
    if (!field) return sim!.state();
    const all = field.states();
    othersAfter = all.slice(1);
    return all[0]!;
  };
  /** The other karts moved on by a step: one put back starts its trail afresh and is not blended from where it was. */
  const moveOthers = (was: CarState[]): void => {
    othersBefore = othersAfter.map((now, k) => {
      const then = was[k];
      if (!then || then.respawn.respawns !== now.respawn.respawns) {
        othersTrail[k] = [];
        return now;
      }
      return then;
    });
    othersAfter.forEach((now, k) => {
      const trail = (othersTrail[k] ??= []);
      trail.push(now);
      if (trail.length > most) trail.splice(0, trail.length - most);
    });
  };
  const startOthers = (): void => {
    othersBefore = othersShown = [...othersAfter];
    othersTrail = othersAfter.map((state) => [state]);
  };

  return {
    setSim(next) {
      sim = next;
      field = next && isField(next) ? next : null;
      othersAfter = [];
      before = after = next ? read() : null;
      startOthers();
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
      field = isField(next) ? next : null;
      othersAfter = [];
      before = after = read();
      startOthers();
      // The same moment carried on: the kept steps go on, the latest now the new simulation's.
      if (recent.at(-1)?.step === after.step) recent[recent.length - 1] = after;
      else recent = [after];
      moment = after.step;
      carried = 0;
    },
    sim: () => sim,

    frame(seconds, input, stepping, groundAt, room, speed = 1, budget) {
      if (!sim || !after) return false;
      let steps = 0;
      let blend = 0;
      if (stepping && !holdNext) {
        const loop = speed === 1 ? cfg.sim : { ...cfg.sim, maxStepsPerFrame: cfg.sim.maxStepsPerFrame * speed };
        const next = advance(carried, seconds * speed, loop);
        carried = next.carried;
        blend = next.blend;
        const start = budget === undefined ? 0 : now();
        for (; steps < next.steps; steps++) {
          if (budget !== undefined && steps > 0) {
            const spent = now() - start;
            if (spent + spent / steps > budget * 1000) {
              // Out of time: what was not stepped is dropped, and the latest step drawn as it is.
              carried = 0;
              blend = 0;
              break;
            }
          }
          sim.step(input);
          before = after;
          const was = othersAfter;
          after = read();
          if (field) moveOthers(was);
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
      if (field) othersShown = blend > 0 ? othersAfter.map((now, k) => blendState(othersBefore[k] ?? now, now, blend)) : othersAfter;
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
          const was = othersAfter;
          const state = read();
          if (field) moveOthers(was);
          if (recent.length > 0 && state.respawn.respawns !== recent.at(-1)!.respawn.respawns) recent = [];
          remember(state);
        }
      }
      before = after = shown = recent.at(-1) ?? read();
      if (field) othersBefore = othersShown = othersAfter;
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
    others: () => (field ? othersShown : []),
    othersRecent: () => (field ? othersTrail : []),
    latestAll: () => (sim && after ? (field ? [after, ...othersAfter] : [after]) : []),
    moment: () => moment,
    view: () => view,
  };
}
