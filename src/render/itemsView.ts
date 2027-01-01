import * as THREE from 'three';
import type { ItemsLook } from '../config';
import { THING_KINDS } from '../sim/items/types';
import { flapAngle, placeBoxes, placeBubbles, placeRings, placeThings, type BubbleSpot, type ItemsShown } from './itemPlaces';
import { bubbleShape, ringShape, standInShape, waveShape, type ItemModelKind } from './itemShapes';
import { BUBBLE, toLinear, type Rgb } from './palette';
import type { Shape } from './treeShapes';

export type { ItemsShown } from './itemPlaces';

/** The share of the light at a point of the world shown (`tunnelLightAt`), or null where there is no tunnel. */
export type LightAt = ((x: number, y: number, z: number) => number) | null;

/** The item boxes, everything items leave on the road, and the bubbles round karts, in the 3D picture (M9.5). */
export interface ItemsView {
  object: THREE.Group;
  /** Draws these boxes and things, each dimmed by the light where it stands; none for null. The bubbles are apart (`setBubbles`). */
  set(shown: ItemsShown | null, lightAt: LightAt): void;
  /** Draws a bubble round each of these karts. */
  setBubbles(bubbles: readonly BubbleSpot[], lightAt: LightAt): void;
  /** A kind's own shape, once its file is there (`loadItemModels`), in place of its stand-in. Gives back whether that changes the picture: whether any of the kind is on show. */
  setModel(kind: ItemModelKind, shape: Shape): boolean;
  /** Draws one of every kind too small to see, for a frame that builds their shaders before a race (M7.6); false puts back what was shown. */
  warm(on: boolean): void;
  /** What it draws now: instances, draw calls and triangles. */
  counts(): { shown: number; calls: number; triangles: number };
  dispose(): void;
}

/** One kind: every copy of it in one draw call, on buffers that grow when more are shown than ever before. */
interface Kind {
  mesh: THREE.InstancedMesh;
  /** One number an instance for its shader, or null: a gull's or a parrot's wings' turn, or how whole a bubble or a Conch's ring is. */
  extra: Float32Array | null;
}

function toGeometry(shape: Shape): THREE.BufferGeometry {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(shape.positions, 3));
  geometry.setAttribute('color', new THREE.BufferAttribute(shape.colors, 3));
  geometry.setIndex(new THREE.BufferAttribute(shape.indices, 1));
  return geometry;
}

/** A line of Three.js's own shader text, and what replaces it. Throws if the line is missing, so a Three.js upgrade fails loudly. */
function swap(text: string, line: string, by: string): string {
  if (!text.includes(line)) throw new Error(`Items: Three.js's shader text no longer has "${line}"`);
  return text.replace(line, by);
}

/** Adds to a material's shaders after whatever `prepare` (the land's and clouds' shade) does to them; `name` tells its program apart. */
function extend(material: THREE.Material, name: string, change: (shader: THREE.WebGLProgramParametersWithUniforms) => void): void {
  const before = material.onBeforeCompile.bind(material);
  const key = material.customProgramCacheKey.bind(material);
  material.onBeforeCompile = (shader, renderer) => {
    before(shader, renderer);
    change(shader);
  };
  material.customProgramCacheKey = () => `${key()}-${name}`;
}

/** As many instances as a race usually shows, so the buffers are made once: 5 boxes in each of 6 rows, a race's traps, 8 karts. */
const ROOM = { box: 32, seaweed: 32, coconut: 16, gull: 16, crab: 16, conch: 8, parrot: 8, wave: 8, ring: 8, bubble: 8 };
/** Every kind drawn: the boxes, each thing an item leaves, the ring of a Conch's blast (M9.15) and the bubbles. */
const KINDS = ['box', ...THING_KINDS, 'ring', 'bubble'] as const;

/**
 * Draws the items: one instanced mesh a kind, flat shaded and lit as the karts are, taking the shadows of land, clouds
 * and trees and casting none, with no glow (docs/plan/M9-power-ups.md). Their shapes and places come as plain numbers
 * (`itemShapes.ts`, `itemPlaces.ts`); only the birds' wings are bent, and the bubbles and a Conch's ring made paler where
 * they are seen edge on, in the shader. Three materials for all of them, so M9.15's five kinds built no shader more.
 *
 * @param look how they are drawn (`render.items`)
 * @param prepare called with each material, so it can take the land's and the clouds' shadows like the road
 */
export function createItemsView(look: ItemsLook, prepare?: (material: THREE.Material) => void): ItemsView {
  const object = new THREE.Group();

  // All that is solid and stiff shares the trees' kind of material; kelp's fronds are thin, so both sides are drawn.
  const plain = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
  prepare?.(plain);

  const flapping = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 0.9, metalness: 0, side: THREE.DoubleSide });
  prepare?.(flapping);
  extend(flapping, 'flap', (shader) => {
    shader.vertexShader = swap(shader.vertexShader, '#include <common>', '#include <common>\nattribute float extra;');
    // The same sum as `bendWing`.
    shader.vertexShader = swap(
      shader.vertexShader,
      '#include <begin_vertex>',
      `#include <begin_vertex>
      float wingOut = abs( position.x ) - ${look.gull.shoulder.toFixed(4)};
      if ( wingOut > 0.0 ) {
        float wingCos = cos( extra );
        float wingSin = sin( extra );
        transformed.x = sign( position.x ) * ( ${look.gull.shoulder.toFixed(4)} + wingOut * wingCos - position.y * wingSin );
        transformed.y = wingOut * wingSin + position.y * wingCos;
      }`,
    );
  });

  const linear = (rgb: Rgb): THREE.Color => new THREE.Color(toLinear(rgb[0]), toLinear(rgb[1]), toLinear(rgb[2]));
  // A little of its light its own, as the ghost's, so its far side from the sun is not a grey patch; never bright enough to glow.
  const glassy = new THREE.MeshStandardMaterial({
    color: linear(BUBBLE),
    emissive: linear(BUBBLE),
    emissiveIntensity: look.bubble.glow,
    vertexColors: true,
    flatShading: true,
    roughness: 0.6,
    metalness: 0,
    transparent: true,
    depthWrite: false,
  });
  prepare?.(glassy);
  extend(glassy, 'bubble', (shader) => {
    shader.vertexShader = swap(shader.vertexShader, '#include <common>', '#include <common>\nattribute float extra;\nvarying float vWhole;');
    shader.vertexShader = swap(shader.vertexShader, '#include <begin_vertex>', '#include <begin_vertex>\nvWhole = extra;');
    shader.fragmentShader = swap(shader.fragmentShader, '#include <common>', '#include <common>\nvarying float vWhole;');
    // Its own light is dimmed in a tunnel with the rest (the instance's grey).
    shader.fragmentShader = swap(shader.fragmentShader, '#include <emissivemap_fragment>', '#include <emissivemap_fragment>\ntotalEmissiveRadiance *= vColor.rgb;');
    // Clear where a facet faces the camera, pale where it is seen edge on.
    shader.fragmentShader = swap(
      shader.fragmentShader,
      '#include <opaque_fragment>',
      `float bubbleEdge = 1.0 - abs( dot( normal, normalize( vViewPosition ) ) );
      diffuseColor.a = vWhole * mix( ${look.bubble.clear.toFixed(3)}, ${look.bubble.rim.toFixed(3)}, pow( bubbleEdge, ${look.bubble.sharp.toFixed(3)} ) );
      #include <opaque_fragment>`,
    );
  });

  const materials = { box: plain, seaweed: plain, coconut: plain, gull: flapping, crab: plain, conch: plain, parrot: flapping, wave: plain, ring: glassy, bubble: glassy };
  const kinds = {} as Record<(typeof KINDS)[number], Kind>;

  /** Makes a kind's mesh for `room` instances, in place of the one before it if there is one. */
  const make = (kind: (typeof KINDS)[number], geometry: THREE.BufferGeometry, room: number): void => {
    const old = kinds[kind];
    const mesh = new THREE.InstancedMesh(geometry, materials[kind], room);
    // The light's share where each stands, as grey (`share`).
    mesh.instanceColor = new THREE.InstancedBufferAttribute(new Float32Array(room * 3).fill(1), 3);
    for (const attribute of [mesh.instanceMatrix, mesh.instanceColor]) attribute.setUsage(THREE.DynamicDrawUsage);
    let extra: Float32Array | null = null;
    if (materials[kind] !== plain) {
      extra = new Float32Array(room);
      geometry.setAttribute('extra', new THREE.InstancedBufferAttribute(extra, 1).setUsage(THREE.DynamicDrawUsage));
    }
    mesh.count = 0;
    mesh.visible = false;
    // The instances are all round the lap and move: never left out for where the mesh itself is.
    mesh.frustumCulled = false;
    mesh.matrixAutoUpdate = false;
    // As the kart: no shadow of its own, but the trees', walls' and gate's fall on it.
    mesh.castShadow = false;
    mesh.receiveShadow = materials[kind] !== glassy;
    // Bubbles over the karts' smoke and flames inside them; a ring lies under both.
    mesh.renderOrder = kind === 'bubble' ? 3 : 0;
    if (old) {
      object.remove(old.mesh);
      if (old.mesh.geometry !== geometry) old.mesh.geometry.dispose();
      old.mesh.dispose();
    }
    object.add(mesh);
    kinds[kind] = { mesh, extra };
  };
  const shapeOf = (kind: (typeof KINDS)[number]): Shape => (kind === 'bubble' ? bubbleShape() : kind === 'ring' ? ringShape() : kind === 'wave' ? waveShape() : standInShape(kind));
  for (const kind of KINDS) make(kind, toGeometry(shapeOf(kind)), ROOM[kind]);

  /** A kind with room for `count` instances. */
  const roomFor = (kind: (typeof KINDS)[number], count: number): Kind => {
    const room = kinds[kind].mesh.instanceMatrix.count;
    if (count > room) {
      // The one number an instance is on the geometry, so a new one is made with it.
      const geometry = kinds[kind].mesh.geometry.clone();
      make(kind, geometry, Math.max(count, room * 2));
    }
    return kinds[kind];
  };
  /** Shows the first `count` instances just written, each with the light's share where it stands. */
  const show = ({ mesh, extra }: Kind, count: number, lightAt: LightAt): void => {
    mesh.count = count;
    mesh.visible = count > 0;
    if (count === 0) return;
    const at = mesh.instanceMatrix.array;
    for (let k = 0; k < count; k++) {
      const share = lightAt ? lightAt(at[k * 16 + 12]!, at[k * 16 + 13]!, at[k * 16 + 14]!) : 1;
      mesh.instanceColor!.setXYZ(k, share, share, share);
    }
    mesh.instanceMatrix.needsUpdate = true;
    mesh.instanceColor!.needsUpdate = true;
    if (extra) (mesh.geometry.getAttribute('extra') as THREE.InstancedBufferAttribute).needsUpdate = true;
  };

  let last: { shown: ItemsShown | null; lightAt: LightAt } = { shown: null, lightAt: null };
  let lastBubbles: { bubbles: readonly BubbleSpot[]; lightAt: LightAt } = { bubbles: [], lightAt: null };

  const set = (shown: ItemsShown | null, lightAt: LightAt): void => {
    last = { shown, lightAt };
    const boxes = shown?.boxes ?? [];
    const box = roomFor('box', boxes.length);
    show(box, placeBoxes(boxes, shown?.moment ?? 0, look, box.mesh.instanceMatrix.array as Float32Array), lightAt);
    const things = shown?.things ?? [];
    for (const of of THING_KINDS) {
      const own = things.filter((thing) => thing.kind === of);
      const kind = roomFor(of, own.length);
      if (of === 'gull' || of === 'parrot') own.forEach((thing, k) => (kind.extra![k] = flapAngle(shown!.moment, thing.key, look, of)));
      show(kind, placeThings(own, of, look, kind.mesh.instanceMatrix.array as Float32Array), lightAt);
      if (of !== 'conch') continue;
      const ring = roomFor('ring', own.length);
      show(ring, placeRings(own, look, ring.mesh.instanceMatrix.array as Float32Array, ring.extra!), lightAt);
    }
  };
  const setBubbles = (bubbles: readonly BubbleSpot[], lightAt: LightAt): void => {
    lastBubbles = { bubbles, lightAt };
    const kind = roomFor('bubble', bubbles.length);
    show(kind, placeBubbles(bubbles, look, kind.mesh.instanceMatrix.array as Float32Array, kind.extra!), lightAt);
  };

  return {
    object,
    set,
    setBubbles,
    setModel(kind, shape) {
      make(kind, toGeometry(shape), kinds[kind].mesh.instanceMatrix.count);
      set(last.shown, last.lightAt);
      return kinds[kind].mesh.visible;
    },
    warm(on) {
      if (!on) {
        set(last.shown, last.lightAt);
        setBubbles(lastBubbles.bubbles, lastBubbles.lightAt);
        return;
      }
      for (const kind of KINDS) {
        const { mesh } = kinds[kind];
        // Of no size at all: drawn, but on no pixel.
        (mesh.instanceMatrix.array as Float32Array).fill(0, 0, 15);
        mesh.instanceMatrix.array[15] = 1;
        mesh.instanceMatrix.needsUpdate = true;
        mesh.count = 1;
        mesh.visible = true;
      }
    },
    counts() {
      const seen = KINDS.map((kind) => kinds[kind].mesh).filter((mesh) => mesh.visible);
      return {
        shown: seen.reduce((sum, mesh) => sum + mesh.count, 0),
        calls: seen.length,
        triangles: seen.reduce((sum, mesh) => sum + (mesh.count * mesh.geometry.index!.count) / 3, 0),
      };
    },
    dispose() {
      for (const kind of KINDS) {
        kinds[kind].mesh.geometry.dispose();
        kinds[kind].mesh.dispose();
      }
      for (const material of [plain, flapping, glassy]) material.dispose();
    },
  };
}
