import * as THREE from 'three';
import type { KartViewConfig } from '../config';
import { speedLineWedge, type SpeedLine } from './driftEffects';
import { SPEED_LINE } from './palette';

/** The speed lines drawn over the finished picture while a boost runs (6h-5). */
export interface SpeedLinesView {
  set(lines: SpeedLine[]): void;
  /** Draws them onto the screen, after the scene and its bloom; nothing with no lines. */
  render(renderer: THREE.WebGLRenderer): void;
  dispose(): void;
}

/**
 * Thin pale wedges on the picture itself (x and y from -1 to 1), fading towards their outer end (M6.5d: they were
 * lines, one pixel wide on any screen), `look.speedLines.width` pixels of a 720-pixel-high picture across.
 */
export function createSpeedLinesView(look: KartViewConfig): SpeedLinesView {
  const overlay = new THREE.Scene();
  const flat = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const geometry = new THREE.BufferGeometry();
  // Pale over the picture, see-through by their alpha: not light added, so they read on the sky as on the road.
  const material = new THREE.MeshBasicMaterial({ vertexColors: true, transparent: true, depthTest: false, depthWrite: false, toneMapped: false, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.frustumCulled = false;
  overlay.add(mesh);
  let list: SpeedLine[] = [];
  let room = 0;
  const size = new THREE.Vector2();
  const [r, g, b] = SPEED_LINE;

  return {
    set(lines) {
      list = lines;
    },
    render(renderer) {
      if (list.length === 0) return;
      renderer.getSize(size);
      const aspect = size.y > 0 ? size.x / size.y : 1;
      if (list.length > room) {
        room = list.length;
        geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(room * 18), 3));
        geometry.setAttribute('color', new THREE.BufferAttribute(new Float32Array(room * 24), 4));
      }
      const position = geometry.getAttribute('position') as THREE.BufferAttribute;
      const colour = geometry.getAttribute('color') as THREE.BufferAttribute;
      list.forEach((line, k) => {
        const corners = speedLineWedge(line, look.speedLines.width, aspect);
        for (let v = 0; v < 6; v++) {
          // Half way between the flat camera's near and far planes (it looks down -z from the origin), never clipped.
          position.setXYZ(6 * k + v, corners[2 * v]!, corners[2 * v + 1]!, -0.5);
          // The inner end (corners 0, 1 and 3) at the line's alpha, the outer end clear.
          const inner = v === 0 || v === 1 || v === 3;
          colour.setXYZW(6 * k + v, r, g, b, inner ? line.alpha : 0);
        }
      });
      position.needsUpdate = true;
      colour.needsUpdate = true;
      geometry.setDrawRange(0, list.length * 6);
      const autoClear = renderer.autoClear;
      renderer.setRenderTarget(null);
      renderer.autoClear = false;
      renderer.render(overlay, flat);
      renderer.autoClear = autoClear;
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
