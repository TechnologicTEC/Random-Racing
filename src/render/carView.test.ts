import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { config } from '../config';
import { BLOOM_LAYER, createCarView, createGhostView } from './carView';
import { GHOST, RACER_COLOURS } from './palette';
import { CASTER_LAYER } from './decorView';
import { kartBody, type KartPose } from './carShape';

/** Every mesh the car view draws. */
function meshes(object: THREE.Object3D): THREE.Mesh[] {
  const found: THREE.Mesh[] = [];
  object.traverse((child) => {
    if (child instanceof THREE.Mesh) found.push(child);
  });
  return found;
}

const lit = (car: { object: THREE.Object3D }) => meshes(car.object).filter((mesh) => mesh.material instanceof THREE.MeshStandardMaterial);
const sprites = (car: { object: THREE.Object3D }) => meshes(car.object).filter((mesh) => mesh.material instanceof THREE.ShaderMaterial);

const STILL: KartPose = {
  position: { x: 0, y: 0, z: 0 },
  rotation: { x: 0, y: 0, z: 0, w: 1 },
  wheels: [0, 1, 2, 3].map(() => ({ at: { x: 0, y: 0, z: 0 }, turn: 0 })),
  sprites: [],
  lean: 0,
  squash: 1,
};

describe('the car view', () => {
  it('draws a body, four wheels, and one mesh of sprites for each kind of effect', () => {
    const car = createCarView(config.render.car);
    expect(lit(car)).toHaveLength(5);
    expect(sprites(car)).toHaveLength(6);
    car.dispose();
  });

  it('draws a racer’s kart in its own body colour (M7.5b)', () => {
    const player = createCarView(config.render.car);
    const racer = createCarView(config.render.car, undefined, RACER_COLOURS[0]);
    const colours = (car: ReturnType<typeof createCarView>) => Array.from((lit(car)[0]!.geometry.getAttribute('color') as THREE.BufferAttribute).array);
    expect(colours(racer)).toEqual(Array.from(kartBody(RACER_COLOURS[0]).colors));
    expect(colours(player)).toEqual(Array.from(kartBody().colors));
    expect(colours(racer)).not.toEqual(colours(player));
    player.dispose();
    racer.dispose();
  });

  it('adds the sparks, burst, glows and flame as light, and hides every effect with no drift', () => {
    const car = createCarView(config.render.car);
    const additive = sprites(car).filter((mesh) => (mesh.material as THREE.Material).blending === THREE.AdditiveBlending);
    const blended = sprites(car).filter((mesh) => (mesh.material as THREE.Material).blending === THREE.NormalBlending);
    // The smoke and the wind (M9.5) alone are see-through, not light.
    expect(additive).toHaveLength(4);
    expect(blended).toHaveLength(2);
    for (const mesh of sprites(car)) expect((mesh.material as THREE.Material).depthWrite).toBe(false);
    car.set(STILL);
    for (const mesh of sprites(car)) expect(mesh.visible).toBe(false);
    car.dispose();
  });

  it('puts the glowing effects, and only those, on the layer the bloom draws, and the kart there too so it hides what is behind it', () => {
    const car = createCarView(config.render.car);
    const bloom = new THREE.Layers();
    bloom.set(BLOOM_LAYER);
    for (const mesh of sprites(car)) {
      const glows = (mesh.material as THREE.Material).blending === THREE.AdditiveBlending;
      expect(mesh.layers.test(bloom)).toBe(glows);
    }
    for (const mesh of lit(car)) expect(mesh.layers.test(bloom)).toBe(true);
    car.dispose();
  });

  it('shows a kind of sprite when the pose has one, and leans the body without the wheels', () => {
    const car = createCarView(config.render.car);
    car.set({
      ...STILL,
      sprites: [{ kind: 'streak', at: { x: 0.6, y: -0.4, z: 0.9 }, axis: { x: 1, y: 0, z: 0 }, width: 0.02, length: 0.1, colour: [3, 2, 1], alpha: 1 }],
      lean: 0.07,
    });
    expect(sprites(car).filter((mesh) => mesh.visible)).toHaveLength(1);
    const [body, ...wheels] = lit(car);
    expect(body!.rotation.z).toBeCloseTo(0.07, 9);
    // The wheels stay upright, on the road.
    for (const wheel of wheels) expect(new THREE.Vector3(0, 1, 0).applyQuaternion(wheel.quaternion).y).toBeCloseTo(1, 9);
    car.dispose();
  });

  it('shows one clear sprite of every kind while warming, then just what its pose shows again (M7.6)', () => {
    const car = createCarView(config.render.car);
    const streak: KartPose = {
      ...STILL,
      sprites: [{ kind: 'streak', at: { x: 0.6, y: -0.4, z: 0.9 }, axis: { x: 1, y: 0, z: 0 }, width: 0.02, length: 0.1, colour: [3, 2, 1], alpha: 1 }],
    };
    car.set(streak);
    car.warm(true);
    expect(car.object.visible).toBe(true);
    expect(sprites(car).filter((mesh) => mesh.visible)).toHaveLength(6);
    expect(car.glowing()).toBe(true);
    // Drawn wherever the camera looks, so the body's shaders are built too (for the bloom's picture as for the screen).
    for (const mesh of meshes(car.object)) expect(mesh.frustumCulled).toBe(false);
    // Each a sprite that shows nothing: no colour added, and none blended in.
    for (const mesh of sprites(car)) {
      const tint = mesh.geometry.getAttribute('tint') as THREE.BufferAttribute;
      expect(mesh.geometry.drawRange.count).toBe(6);
      expect(tint.getW(0)).toBe(0);
    }
    car.warm(false);
    for (const mesh of lit(car)) expect(mesh.frustumCulled).toBe(true);
    expect(sprites(car).filter((mesh) => mesh.visible)).toHaveLength(1);
    expect((sprites(car).find((mesh) => mesh.visible)!.geometry.getAttribute('tint') as THREE.BufferAttribute).getW(0)).toBe(1);
    // Hidden before, hidden after.
    car.set(null);
    car.warm(true);
    expect(car.object.visible).toBe(true);
    car.warm(false);
    expect(car.object.visible).toBe(false);
    expect(car.glowing()).toBe(false);
    car.dispose();
  });

  it('turns the kart, wheels and all, on the spot in a spin-out, and leaves its effects where they were (M9.5)', () => {
    const car = createCarView(config.render.car);
    const smoke: KartPose['sprites'][number] = { kind: 'smoke', at: { x: 0, y: 0, z: 3 }, axis: { x: 0, y: 0, z: 0 }, width: 1, length: 1, colour: [1, 1, 1], alpha: 1 };
    const wheels = STILL.wheels.map((wheel, k) => ({ ...wheel, at: { x: k % 2 === 0 ? -0.6 : 0.6, y: 0, z: k < 2 ? -0.8 : 0.8 } }));
    const place = (mesh: THREE.Object3D) => mesh.getWorldPosition(new THREE.Vector3());
    car.set({ ...STILL, wheels, sprites: [smoke] });
    car.object.updateMatrixWorld(true);
    const before = place(lit(car)[1]!);
    car.set({ ...STILL, wheels, sprites: [smoke], spun: Math.PI / 2 });
    car.object.updateMatrixWorld(true);
    const after = place(lit(car)[1]!);
    // A quarter turn to the left: the front left wheel goes to the left rear.
    expect(after.x).toBeCloseTo(before.z, 6);
    expect(after.z).toBeCloseTo(-before.x, 6);
    const puff = sprites(car).find((mesh) => mesh.visible)!;
    expect(puff.matrixWorld.equals(car.object.matrixWorld)).toBe(true);
    // Back as it was once nothing acts on it.
    car.set({ ...STILL, wheels, sprites: [] });
    car.object.updateMatrixWorld(true);
    expect(place(lit(car)[1]!).distanceTo(before)).toBeLessThan(1e-9);
    car.dispose();
  });

  it('does not glow for the wind alone', () => {
    const car = createCarView(config.render.car);
    car.set({ ...STILL, sprites: [{ kind: 'wind', at: { x: 1, y: 0, z: 0 }, axis: { x: 0, y: 0, z: 1 }, width: 0.1, length: 0.5, colour: [1, 1, 1], alpha: 0.5 }] });
    expect(sprites(car).filter((mesh) => mesh.visible)).toHaveLength(1);
    expect(car.glowing()).toBe(false);
    car.dispose();
  });

  it("casts no shadow (Tane, check-in 1), and is left out of the sun's shadow maps", () => {
    const car = createCarView(config.render.car);
    for (const mesh of meshes(car.object)) {
      expect(mesh.castShadow).toBe(false);
      const casters = new THREE.Layers();
      casters.set(CASTER_LAYER);
      expect(mesh.layers.test(casters)).toBe(false);
    }
    car.dispose();
  });

  it("still takes the shadows of trees, walls and the gate, so it sits in the world's light", () => {
    const car = createCarView(config.render.car);
    for (const mesh of lit(car)) expect(mesh.receiveShadow).toBe(true);
    car.dispose();
  });

  it('is solid until told otherwise, see-through as a kart from the network fades, and solid again after (M8.7b)', () => {
    const car = createCarView(config.render.car, undefined, RACER_COLOURS[2]);
    const material = () => lit(car)[0]!.material as THREE.MeshStandardMaterial;
    expect(material().transparent).toBe(false);
    expect(material().opacity).toBe(1);
    car.setOpacity(0.4);
    expect(material().transparent).toBe(true);
    expect(material().opacity).toBe(0.4);
    // Its own far side does not show through its near side.
    expect(material().depthWrite).toBe(true);
    car.setOpacity(1);
    expect(material().transparent).toBe(false);
    expect(material().opacity).toBe(1);
    car.dispose();
  });
});

describe('the ghost view (M5.3; white since the check-in after M5.4)', () => {
  it('draws the kart in see-through white, not its own colours, with no shadow and out of the bloom', () => {
    const ghost = createGhostView(config.render.car);
    const parts = meshes(ghost.object);
    expect(parts).toHaveLength(5);
    for (const part of parts) {
      const material = part.material as THREE.MeshStandardMaterial;
      expect(material).toBeInstanceOf(THREE.MeshStandardMaterial);
      expect(material.vertexColors).toBe(false);
      expect(material.color.toArray()).toEqual(new THREE.Color(...GHOST).toArray());
      expect(material.transparent).toBe(true);
      expect(material.depthWrite).toBe(true);
      expect(part.castShadow).toBe(false);
      expect(part.receiveShadow).toBe(false);
      expect(part.layers.isEnabled(BLOOM_LAYER)).toBe(false);
    }
    expect(GHOST).toEqual([1, 1, 1]);
  });

  it('is drawn at the opacity given, and hidden for no pose', () => {
    const ghost = createGhostView(config.render.car);
    ghost.set(STILL, config.ghost.opacity);
    expect(ghost.object.visible).toBe(true);
    expect((meshes(ghost.object)[0]!.material as THREE.MeshStandardMaterial).opacity).toBe(config.ghost.opacity);
    ghost.set(null, config.ghost.opacity);
    expect(ghost.object.visible).toBe(false);
  });
});
