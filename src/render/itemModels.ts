import * as THREE from 'three';
import { bakeShape, ITEM_MODELS, type ItemModelKind, type Picture, type RawMesh } from './itemShapes';
import type { Shape } from './treeShapes';

/**
 * Reads the item boxes' and items' model files (M9.5, Tane: online assets), with Three.js's own `GLTFLoader`, and bakes
 * each into one flat-coloured shape (`bakeShape`). The loader is fetched here, when it is first wanted, so nothing the
 * page waits for as it opens grows; the pictures are read once for their colours and let go.
 */

/** A picture's pixels, read back through a canvas. */
function pixelsOf(texture: THREE.Texture): Picture | null {
  const image = texture.image as (CanvasImageSource & { width: number; height: number }) | null;
  if (!image?.width) return null;
  const canvas = document.createElement('canvas');
  canvas.width = image.width;
  canvas.height = image.height;
  const context = canvas.getContext('2d', { willReadFrequently: true });
  if (!context) return null;
  context.drawImage(image, 0, 0);
  return { width: image.width, height: image.height, data: context.getImageData(0, 0, image.width, image.height).data };
}

/** Every triangle mesh of a model file as plain numbers, its nodes' places and turns applied. */
function meshesOf(scene: THREE.Object3D): RawMesh[] {
  const meshes: RawMesh[] = [];
  scene.updateMatrixWorld(true);
  const pictures = new Map<THREE.Texture, Picture | null>();
  const plain = (attribute: THREE.BufferAttribute | THREE.InterleavedBufferAttribute | undefined, size: number): number[] | null => {
    if (!attribute) return null;
    // Read through its accessors: some files interleave their numbers, or pack them as whole ones.
    const get = [attribute.getX, attribute.getY, attribute.getZ].slice(0, size);
    return Array.from({ length: attribute.count * size }, (_, k) => get[k % size]!.call(attribute, Math.floor(k / size)));
  };
  scene.traverse((child) => {
    if (!(child instanceof THREE.Mesh)) return;
    const material = (Array.isArray(child.material) ? child.material[0] : child.material) as THREE.MeshStandardMaterial;
    const geometry = (child.geometry as THREE.BufferGeometry).clone().applyMatrix4(child.matrixWorld);
    const texture = material.map;
    if (texture && !pictures.has(texture)) pictures.set(texture, pixelsOf(texture));
    if (texture && geometry.getAttribute('uv')) {
      texture.updateMatrix();
      (geometry.getAttribute('uv') as THREE.BufferAttribute).applyMatrix3(texture.matrix);
    }
    meshes.push({
      positions: plain(geometry.getAttribute('position'), 3)!,
      index: geometry.index ? Array.from(geometry.index.array) : null,
      uvs: plain(geometry.getAttribute('uv'), 2),
      colours: plain(geometry.getAttribute('color'), 3),
      colour: [material.color.r, material.color.g, material.color.b],
      picture: texture ? pictures.get(texture)! : null,
    });
    geometry.dispose();
    child.geometry.dispose();
    material.dispose();
  });
  for (const texture of pictures.keys()) {
    if (typeof ImageBitmap !== 'undefined' && texture.image instanceof ImageBitmap) texture.image.close();
    texture.dispose();
  }
  return meshes;
}

/**
 * Loads every item model, each given to `got` as it comes. One that cannot be read is left out: the view goes on
 * drawing its stand-in.
 *
 * @param base where the site is served from (`import.meta.env.BASE_URL`)
 * @returns the kinds that did not come
 */
export async function loadItemModels(base: string, got: (kind: ItemModelKind, shape: Shape) => void): Promise<ItemModelKind[]> {
  const kinds = Object.keys(ITEM_MODELS) as ItemModelKind[];
  let loader: { loadAsync(url: string): Promise<{ scene: THREE.Object3D; parser: { json: { textures?: unknown[] } } }> };
  try {
    const { GLTFLoader } = await import('three/addons/loaders/GLTFLoader.js');
    loader = new GLTFLoader();
  } catch {
    return kinds;
  }
  const missing: ItemModelKind[] = [];
  await Promise.all(
    kinds.map(async (kind) => {
      try {
        const model = ITEM_MODELS[kind];
        const { scene, parser } = await loader.loadAsync(`${base}items/${model.file}`);
        const meshes = meshesOf(scene);
        // Three.js loads a file whose picture does not come, and draws it white: its stand-in is better.
        const pictured = (parser.json.textures?.length ?? 0) === 0 || meshes.some((mesh) => mesh.picture);
        if (meshes.length === 0 || !pictured) throw new Error(`${model.file} has nothing to draw`);
        got(kind, bakeShape(meshes, model));
      } catch {
        missing.push(kind);
      }
    }),
  );
  return missing;
}
