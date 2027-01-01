import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BLOOM_LAYER } from './carView';
import { CASTER_LAYER } from './decorView';
import type { ItemsShown } from './itemPlaces';
import { standInShape } from './itemShapes';
import { config } from '../config';
import { THING_KINDS, type ThingKind } from '../sim/items/types';
import { createItemsView } from './itemsView';

const UP = { x: 0, y: 1, z: 0 };
const box = (x: number, up = true): ItemsShown['boxes'][number] => ({ position: { x, y: 0, z: 0 }, normal: UP, up, since: 1000 });
const thing = (kind: ThingKind, key: string, x = 0): ItemsShown['things'][number] => ({ key, kind, position: { x, y: 0, z: 0 }, normal: UP, heading: 0, age: 1000 });
const bubble = { position: { x: 0, y: 0.5, z: 0 }, rotation: { x: 0, y: 0, z: 0, w: 1 }, whole: 1 };

const meshes = (view: { object: THREE.Object3D }): THREE.InstancedMesh[] => view.object.children.filter((child): child is THREE.InstancedMesh => child instanceof THREE.InstancedMesh);
const drawn = (view: { object: THREE.Object3D }): THREE.InstancedMesh[] => meshes(view).filter((mesh) => mesh.visible);

describe('the items’ view (M9.5)', () => {
  it('is one instanced draw a kind, and nothing at all with nothing to show', () => {
    const view = createItemsView(config.render.items);
    expect(meshes(view)).toHaveLength(10);
    expect(drawn(view)).toHaveLength(0);
    view.set({ boxes: [box(0), box(4), box(8, false)], things: [thing('gull', '1:1'), thing('gull', '2:1')], moment: 10 }, null);
    expect(drawn(view).map((mesh) => mesh.count).sort()).toEqual([2, 2]);
    view.setBubbles([bubble], null);
    expect(drawn(view)).toHaveLength(3);
    view.set(null, null);
    expect(drawn(view)).toHaveLength(1);
    view.setBubbles([], null);
    expect(drawn(view)).toHaveLength(0);
    view.dispose();
  });

  it('draws every kind of thing, one draw each, and a Conch’s blast with a ring besides (M9.15)', () => {
    const view = createItemsView(config.render.items);
    for (const kind of THING_KINDS) {
      view.set({ boxes: [], things: [{ ...thing(kind, '1:1'), age: 15 }, { ...thing(kind, '2:1', 5), age: 15 }], moment: 10 }, null);
      expect(drawn(view).map((mesh) => mesh.count), kind).toEqual(kind === 'conch' ? [2, 2] : [2]);
    }
    // The ring is see-through as the bubbles are, and shares their shader; the solid ones share the boxes'.
    const materials = new Set(meshes(view).map((mesh) => mesh.material));
    expect(materials.size).toBe(3);
    view.dispose();
  });

  it('casts no shadow, takes the world’s, has no glow, and is drawn wherever its instances are', () => {
    const view = createItemsView(config.render.items);
    const casters = new THREE.Layers();
    casters.set(CASTER_LAYER);
    for (const mesh of meshes(view)) {
      expect(mesh.castShadow).toBe(false);
      expect(mesh.layers.test(casters)).toBe(false);
      expect(mesh.layers.isEnabled(BLOOM_LAYER)).toBe(false);
      expect(mesh.frustumCulled).toBe(false);
      expect((mesh.material as THREE.MeshStandardMaterial).flatShading).toBe(true);
    }
    view.dispose();
  });

  it('gives every material to the one who shades them', () => {
    const seen = new Set<THREE.Material>();
    const view = createItemsView(config.render.items, (material) => seen.add(material));
    for (const mesh of meshes(view)) expect(seen.has(mesh.material as THREE.Material)).toBe(true);
    view.dispose();
  });

  it('dims each by the light where it stands', () => {
    const view = createItemsView(config.render.items);
    view.set({ boxes: [box(0), box(50)], things: [], moment: 0 }, (x) => (x > 20 ? 0.45 : 1));
    const [boxes] = drawn(view);
    const share = (k: number) => boxes!.instanceColor!.getX(k);
    expect(share(0)).toBe(1);
    expect(share(1)).toBeCloseTo(0.45, 6);
    view.dispose();
  });

  it('grows for more instances than it was made for', () => {
    const view = createItemsView(config.render.items);
    const boxes = Array.from({ length: 200 }, (_, k) => box(k));
    view.set({ boxes, things: [], moment: 0 }, null);
    const [mesh] = drawn(view);
    expect(mesh!.count).toBe(200);
    expect(mesh!.instanceMatrix.count).toBeGreaterThanOrEqual(200);
    expect(mesh!.instanceMatrix.array[199 * 16 + 12]).toBe(199);
    expect(meshes(view)).toHaveLength(10);
    view.dispose();
  });

  it('shows the stand-in until a model comes, then the model, with the same instances', () => {
    const view = createItemsView(config.render.items);
    view.set({ boxes: [box(0), box(4)], things: [], moment: 0 }, null);
    const before = drawn(view)[0]!.geometry.getAttribute('position').count;
    expect(before).toBe(standInShape('box').positions.length / 3);
    const model = { positions: new Float32Array(9), colors: new Float32Array(9), indices: new Uint32Array([0, 1, 2]), top: 0, reach: 0 };
    view.setModel('box', model);
    const after = drawn(view)[0]!;
    expect(after.geometry.getAttribute('position').count).toBe(3);
    expect(after.count).toBe(2);
    view.dispose();
  });

  it('says whether a model that comes changes the picture: only when its kind is on show', () => {
    const view = createItemsView(config.render.items);
    const model = { positions: new Float32Array(9), colors: new Float32Array(9), indices: new Uint32Array([0, 1, 2]), top: 0, reach: 0 };
    expect(view.setModel('box', model)).toBe(false);
    view.set({ boxes: [box(0)], things: [], moment: 0 }, null);
    expect(view.setModel('gull', model)).toBe(false);
    expect(view.setModel('box', model)).toBe(true);
    view.dispose();
  });

  it('draws one of every kind, too small to see, while warming, then just what it showed', () => {
    const view = createItemsView(config.render.items);
    view.set({ boxes: [box(0), box(4)], things: [], moment: 0 }, null);
    const matrix = Array.from(drawn(view)[0]!.instanceMatrix.array.slice(0, 32));
    view.warm(true);
    expect(drawn(view)).toHaveLength(10);
    for (const mesh of drawn(view)) {
      expect(mesh.count).toBe(1);
      expect(mesh.instanceMatrix.array[0]).toBe(0);
    }
    view.warm(false);
    expect(drawn(view)).toHaveLength(1);
    expect(drawn(view)[0]!.count).toBe(2);
    expect(Array.from(drawn(view)[0]!.instanceMatrix.array.slice(0, 32))).toEqual(matrix);
    view.dispose();
  });

  it('counts what it draws', () => {
    const view = createItemsView(config.render.items);
    view.set({ boxes: [box(0), box(4)], things: [thing('seaweed', '1:3')], moment: 0 }, null);
    const triangles = (kind: 'box' | 'seaweed') => standInShape(kind).indices.length / 3;
    expect(view.counts()).toEqual({ shown: 3, calls: 2, triangles: 2 * triangles('box') + triangles('seaweed') });
    view.dispose();
  });
});
