import type { PhysicsConfig } from '../../config';
import type { Course } from '../course';
import type { Quat, Vec3 } from '../quat';
import type { Pose } from '../start';
import { addCourseColliders, KART_GROUPS, NO_COLLIDER, PASSING_GROUPS, WHEEL_GROUPS, type WorldColliders } from './colliders';
import type { Rapier } from './rapier';

type PhysicsWorld = InstanceType<Rapier['World']>;
type RigidBody = InstanceType<Rapier['RigidBody']>;

/** How the car's body is moving, as plain numbers read from the physics engine. */
export interface BodyMotion {
  position: Vec3;
  rotation: Quat;
  /** Metres per second. */
  velocity: Vec3;
  /** How fast it is turning about each axis, in radians per second. */
  spin: Vec3;
}

/** What a wheel's cast met. */
export interface WheelHit {
  /** How far the wheel travelled before it touched, in metres. */
  distance: number;
  /** The slope of what it touched there: one long, pointing out of the surface towards the wheel. */
  normal: Vec3;
  /** The handle of the collider it touched (see `WorldColliders`). */
  collider: number;
}

/**
 * Something solid the body is against: what it is, and the contact's slope, one long, pointing out of it towards the
 * car. `kart` is another kart's body (M7.1a).
 */
export interface Touch {
  thing: 'wall' | 'gate' | 'tree' | 'rock' | 'kart';
  normal: Vec3;
}

/**
 * When the body is against several things at once, the one named is the first in this order. Another kart comes last
 * (M7.1a): against a wall and a kart at once, the wall is named.
 */
const THINGS: ReadonlyArray<Touch['thing']> = ['wall', 'gate', 'tree', 'rock', 'kart'];

/**
 * One kart's body in a field's physics world (M7.1a). The rest of the simulation moves it through these few functions
 * and never sees the physics engine itself.
 */
export interface KartPhysics {
  motion(): BodyMotion;
  /**
   * Casts a wheel: a small ball (`car.wheels.radius`) moved from a point in a
   * direction until it touches something that can be driven on. The ground, the
   * road and the kerbs stop it; walls, the gate, trees, rocks and every kart do not.
   *
   * @param from where the middle of the ball starts
   * @param direction the way it moves; one long
   * @param reach the furthest it moves, in metres
   * @returns what it met, or null if it met nothing within reach
   */
  castWheel(from: Vec3, direction: Vec3, reach: number): WheelHit | null;
  /**
   * Pushes the body: an impulse in newton seconds, which changes its speed at
   * once by the impulse over its mass. Through its middle unless a point is
   * given; a push off the middle turns it as well.
   */
  push(impulse: Vec3, at?: Vec3): void;
  /** Twists the body about its middle: a turning impulse, which changes how fast it turns at once and does not move it. */
  twist(impulse: Vec3): void;
  /** Stands the body at a pose, still: its place and turn set, its speed and spin 0 (a respawn, step 8b). */
  place(pose: Pose): void;
  /**
   * The solid thing the body is against after the last step: a wall, the gate, a tree, a rock or another kart, or
   * null. The ground, the road and the kerbs never count. Read it straight after `step`: a restore leaves it to the
   * simulation.
   */
  touching(): Touch | null;
  /** While on, the body passes through every other kart (M7.1a; a kart just put back, M7.2); it still meets everything else. */
  passThrough(on: boolean): void;
  /**
   * While on, the body is moved from outside (M8.4a: a kart from the network): solid to the karts driven here, which
   * bounce off it, but never pushed by them, and it meets nothing else (no wall, nor another body moved from outside).
   * Its weight and pushes do nothing; it goes where `setNext` says. Off, it is driven again, from where it is.
   */
  setKinematic(on: boolean): void;
  /** Where a body moved from outside is at the end of the next step: its place and turn (its speed follows from them). */
  setNext(motion: BodyMotion): void;
  /** Sets the body's place, turn, speed and spin at once (a kart taken over, M8.4a). */
  setMotion(motion: BodyMotion): void;
}

/**
 * The physics world of one race (M7.1a): the course's colliders and a body for every kart. The world moves on by one
 * step for all of them at once.
 */
export interface FieldPhysics {
  /** The handles of everything a kart can hit, by what it is. */
  readonly colliders: WorldColliders;
  /** The karts, in the order of their starts. */
  readonly karts: readonly KartPhysics[];
  /** Moves everything on by one step of the simulation's clock: gravity's pull on every kart for the step, then the engine's step. */
  step(): void;
  /** Everything needed to come back to this moment: the engine's whole world, as bytes. */
  snapshot(): Uint8Array;
  /** Goes back to a moment saved by `snapshot`, from this field or another built from the same course with as many karts. */
  restore(saved: Uint8Array): void;
  /** Hands the engine's memory back. */
  free(): void;
}

/**
 * The physics world of a race of one car: a field of one kart, as it was before M7.1a, with the kart's own functions
 * and the world's together.
 */
export interface CarPhysics extends KartPhysics, FieldPhysics {}

/**
 * Builds the physics world for a course and stands a kart's body at each start.
 * Each body is one solid box, always awake, with continuous collision
 * detection so that at full speed it cannot pass through a thin wall between
 * two steps.
 *
 * Gravity is given to each kart as one push at the start of each step, not left
 * to the engine. The engine spreads gravity through a step in several small
 * moves, so a car held up by pushes given once a step would read as falling at
 * every step's end while standing still. With gravity as one push like the
 * others, the body's speed at a step's end is simply its speed, and it moves
 * by that speed times the step.
 *
 * The world is built in the order it always was (the course's colliders, one empty step, then the bodies in the
 * order of their starts), so a field of one kart is exactly the world of a race before M7.1a.
 */
export function createFieldPhysics(rapier: Rapier, course: Course, cfg: PhysicsConfig, starts: readonly Pose[]): FieldPhysics {
  if (starts.length === 0) throw new Error('A field needs at least one kart');
  let physics: PhysicsWorld = new rapier.World({ x: 0, y: 0, z: 0 });
  const weight = { x: 0, y: (-cfg.sim.gravity * cfg.car.mass) / cfg.sim.stepsPerSecond, z: 0 };
  physics.timestep = 1 / cfg.sim.stepsPerSecond;
  const colliders = addCourseColliders(rapier, physics, course, cfg);
  // One step with nothing in the world that can move. The engine only learns where colliders are when it steps, and the
  // wheels must be able to feel the ground before the car's first step.
  physics.step();

  const { halfWidth, halfHeight, halfLength, grip, bounce, raise, round } = cfg.car.body;
  // The box that meets things starts `raise` above the drawn floor (Tane, 10a-6), so it clears the road's edge and a
  // kerb's skirt seen from an island's sunken grass. Its weight and balance stay those of the whole box: the middle of
  // the mass at the body's middle (half the raise below the box's own middle), and the whole box's turning inertia. Its edges are
  // rounded by `round` (Tane, 10a-6b), the outer size the same, so it slides past the seams between a wall's boxes.
  const mass = cfg.car.mass;
  const [w, h, l] = [2 * halfWidth, 2 * halfHeight, 2 * halfLength];
  const inertia = { x: (mass / 12) * (h * h + l * l), y: (mass / 12) * (w * w + l * l), z: (mass / 12) * (w * w + h * h) };
  let bodies: RigidBody[] = starts.map((start) => {
    const body = physics.createRigidBody(
      rapier.RigidBodyDesc.dynamic()
        .setTranslation(start.position.x, start.position.y, start.position.z)
        .setRotation(start.rotation)
        .setCcdEnabled(true)
        .setCanSleep(false),
    );
    physics.createCollider(
      rapier.ColliderDesc.roundCuboid(halfWidth - round, halfHeight - raise / 2 - round, halfLength - round, round)
        .setTranslation(0, raise / 2, 0)
        .setMassProperties(mass, { x: 0, y: 0 - raise / 2, z: 0 }, inertia, { x: 0, y: 0, z: 0, w: 1 })
        .setFriction(grip)
        .setRestitution(bounce)
        .setCollisionGroups(KART_GROUPS),
      body,
    );
    return body;
  });
  // A handle is a plain number that names a body or a collider in this world and in any world restored from a snapshot of it.
  const bodyHandles = bodies.map((body) => body.handle);
  const ownColliders = bodies.map((body) => body.collider(0).handle);
  /** What each solid thing's handle is. */
  const things = new Map<number, Touch['thing']>();
  for (const handle of colliders.walls) things.set(handle, 'wall');
  for (const handle of colliders.gate) things.set(handle, 'gate');
  // A bridge's deck or pillar is hit as a wall (M6.1b).
  for (const handle of colliders.bridges) things.set(handle, 'wall');
  // So is a tunnel's wall, ceiling or portal (M6.2b); its lid is driven on as the ground.
  for (const handle of colliders.tunnels) things.set(handle, 'wall');
  for (const handle of colliders.trees) things.set(handle, 'tree');
  for (const handle of colliders.rocks) if (handle !== NO_COLLIDER) things.set(handle, 'rock');
  for (const handle of ownColliders) things.set(handle, 'kart');
  const wheel = new rapier.Ball(cfg.car.wheels.radius);
  const NO_TURN = { x: 0, y: 0, z: 0, w: 1 };

  const kart = (k: number): KartPhysics => ({
    motion() {
      const body = bodies[k]!;
      const at = body.translation();
      const turn = body.rotation();
      const moving = body.linvel();
      const turning = body.angvel();
      return {
        position: { x: at.x, y: at.y, z: at.z },
        rotation: { x: turn.x, y: turn.y, z: turn.z, w: turn.w },
        velocity: { x: moving.x, y: moving.y, z: moving.z },
        spin: { x: turning.x, y: turning.y, z: turning.z },
      };
    },
    castWheel(from, direction, reach) {
      const hit = physics.castShape(from, NO_TURN, direction, wheel, 0, reach, true, undefined, WHEEL_GROUPS, undefined, bodies[k]!);
      if (!hit) return null;
      // Out of the surface, towards the wheel, whichever way the triangle it met was wound.
      const n = hit.normal1;
      const facing = n.x * direction.x + n.y * direction.y + n.z * direction.z > 0 ? -1 : 1;
      return { distance: hit.time_of_impact, normal: { x: n.x * facing, y: n.y * facing, z: n.z * facing }, collider: hit.collider.handle };
    },
    push(impulse, at) {
      if (at) bodies[k]!.applyImpulseAtPoint(impulse, at, true);
      else bodies[k]!.applyImpulse(impulse, true);
    },
    twist: (impulse) => bodies[k]!.applyTorqueImpulse(impulse, true),
    place(pose) {
      const body = bodies[k]!;
      body.setTranslation(pose.position, true);
      body.setRotation(pose.rotation, true);
      body.setLinvel({ x: 0, y: 0, z: 0 }, true);
      body.setAngvel({ x: 0, y: 0, z: 0 }, true);
    },
    touching() {
      const own = physics.getCollider(ownColliders[k]!);
      let found: Touch | null = null;
      physics.contactPairsWith(own, (other) => {
        const thing = things.get(other.handle);
        if (thing === undefined || (found && THINGS.indexOf(found.thing) <= THINGS.indexOf(thing))) return;
        physics.contactPair(own, other, (manifold, flipped) => {
          if (manifold.numContacts() === 0 || (found && found.thing === thing)) return;
          // The manifold's normal points from its first collider to its second: out of the car when the car is first.
          const n = manifold.normal();
          const towardsCar = flipped ? 1 : -1;
          found = { thing, normal: { x: n.x * towardsCar, y: n.y * towardsCar, z: n.z * towardsCar } };
        });
      });
      return found;
    },
    passThrough(on) {
      physics.getCollider(ownColliders[k]!).setCollisionGroups(on ? PASSING_GROUPS : KART_GROUPS);
    },
    // Rapier makes no contacts between a body moved from outside and another, or a fixed collider, by default: kept so.
    setKinematic(on) {
      bodies[k]!.setBodyType(on ? rapier.RigidBodyType.KinematicPositionBased : rapier.RigidBodyType.Dynamic, true);
    },
    setNext(motion) {
      bodies[k]!.setNextKinematicTranslation(motion.position);
      bodies[k]!.setNextKinematicRotation(motion.rotation);
    },
    setMotion(motion) {
      const body = bodies[k]!;
      body.setTranslation(motion.position, true);
      body.setRotation(motion.rotation, true);
      body.setLinvel(motion.velocity, true);
      body.setAngvel(motion.spin, true);
    },
  });
  const karts = starts.map((_, k) => kart(k));

  return {
    colliders,
    karts,
    step() {
      // A body moved from outside (M8.4a) has no weight here: its own computer gave it its weight.
      for (const body of bodies) if (body.isDynamic()) body.applyImpulse(weight, true);
      physics.step();
    },
    snapshot: () => physics.takeSnapshot(),
    restore(saved) {
      const restored = rapier.World.restoreSnapshot(saved);
      const found = bodyHandles.map((handle) => restored.getRigidBody(handle));
      if (found.some((body) => !body)) {
        restored.free();
        throw new Error('The snapshot does not hold these karts');
      }
      physics.free();
      physics = restored;
      physics.timestep = 1 / cfg.sim.stepsPerSecond;
      bodies = found as RigidBody[];
    },
    free: () => physics.free(),
  };
}

/** Builds the physics world for a course with one car's body in it: a field of one kart. */
export function createCarPhysics(rapier: Rapier, course: Course, cfg: PhysicsConfig, start: Pose): CarPhysics {
  const field = createFieldPhysics(rapier, course, cfg, [start]);
  return { ...field.karts[0]!, ...field };
}
