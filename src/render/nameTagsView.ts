import * as THREE from 'three';
import type { NameTagConfig } from '../config';
import { TAG_BACKING, tagInSight, tagLook, tagText, type NameTag } from './nameTags';

/**
 * The name tags over the picture (M8.7b): HTML laid over the canvas, under the cards, so a name is crisp at any size,
 * in the page's own font, never softened by the bloom or hazed by the fog, and costs no shader or texture. Each frame
 * every tag is put where its kart is seen (`tags.lift` over its middle), sized and faded by its distance (`tagLook`),
 * and hidden off the picture, beyond the range or behind the ground (`tagInSight`).
 */
export interface NameTagsView {
  /** The tags to show, one a kart or null; any left out are hidden. */
  set(tags: readonly (NameTag | null)[], range: number): void;
  /** Puts each tag where the camera sees its kart, over a picture `width` by `height` page pixels. */
  place(camera: THREE.PerspectiveCamera, groundAt: ((x: number, z: number) => number) | null, width: number, height: number): void;
  dispose(): void;
}

/** One tag's element, and what was last written to it, so a still picture writes nothing. */
interface TagElement {
  element: HTMLDivElement;
  name: string;
  colour: string;
  transform: string;
  opacity: string;
  shown: boolean;
}

/**
 * @param canvas the picture; the tags' layer goes just after it, under the respawn's fade and the cards
 * @param cfg how the tags are drawn (`render.online.tags`)
 */
export function createNameTagsView(canvas: HTMLCanvasElement, cfg: NameTagConfig): NameTagsView {
  const backing = `rgba(${TAG_BACKING.map((c) => Math.round(c * 255)).join(', ')}, ${cfg.backingAlpha})`;
  let layer: HTMLDivElement | null = null;
  /** Each kart's tag element, made the first time it has a tag. */
  const shown: (TagElement | undefined)[] = [];
  let tags: readonly (NameTag | null)[] = [];
  let range = 0;
  const point = new THREE.Vector3();
  /** Each kart colour's text colour, worked out once. */
  const texts = new Map<string, string>();

  const makeLayer = (): HTMLDivElement => {
    const made = document.createElement('div');
    made.dataset.testid = 'name-tags';
    made.setAttribute('aria-hidden', 'true');
    Object.assign(made.style, { position: 'absolute', inset: '0', overflow: 'hidden', pointerEvents: 'none' });
    canvas.after(made);
    return made;
  };
  const makeTag = (into: HTMLDivElement): TagElement => {
    const element = document.createElement('div');
    element.dataset.testid = 'name-tag';
    Object.assign(element.style, {
      position: 'absolute',
      left: '0',
      top: '0',
      padding: '1px 7px',
      borderRadius: '7px',
      background: backing,
      font: `600 ${cfg.font}px/1.35 system-ui, "Segoe UI", sans-serif`,
      letterSpacing: '0.01em',
      whiteSpace: 'nowrap',
      transformOrigin: '50% 100%',
      willChange: 'transform, opacity',
      display: 'none',
    });
    into.append(element);
    return { element, name: '', colour: '', transform: '', opacity: '', shown: false };
  };
  const hide = (tag: TagElement): void => {
    if (!tag.shown) return;
    tag.shown = false;
    tag.element.style.display = 'none';
  };

  return {
    set(next, within) {
      tags = next;
      range = within;
      if (!layer && next.some((tag) => tag !== null)) layer = makeLayer();
    },
    place(camera, groundAt, width, height) {
      if (!layer) return;
      camera.updateMatrixWorld();
      const eye = camera.position;
      tags.forEach((tag, k) => {
        if (!tag) {
          const was = shown[k];
          if (was) hide(was);
          return;
        }
        const el = (shown[k] ??= makeTag(layer!));
        const look = tagLook(Math.hypot(tag.position.x - eye.x, tag.position.y - eye.y, tag.position.z - eye.z), range, cfg);
        const opacity = look.opacity * Math.min(1, Math.max(0, tag.opacity ?? 1));
        if (!look.shown || opacity <= 0) return hide(el);
        point.set(tag.position.x, tag.position.y + cfg.lift, tag.position.z).project(camera);
        // Behind the camera, or off the picture.
        if (point.z > 1 || point.z < -1 || Math.abs(point.x) > 1.2 || Math.abs(point.y) > 1.2) return hide(el);
        if (groundAt && !tagInSight(eye, tag.position, groundAt, cfg)) return hide(el);
        const x = ((point.x + 1) / 2) * width;
        const y = ((1 - point.y) / 2) * height;
        const transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) translate(-50%, -100%) scale(${look.scale.toFixed(3)})`;
        const alpha = opacity.toFixed(3);
        const key = tag.colour.join(',');
        const colour = texts.get(key) ?? texts.set(key, tagText(tag.colour)).get(key)!;
        const { style } = el.element;
        if (el.name !== tag.name) el.element.textContent = el.name = tag.name;
        if (el.colour !== colour) style.color = el.colour = colour;
        if (el.transform !== transform) style.transform = el.transform = transform;
        if (el.opacity !== alpha) style.opacity = el.opacity = alpha;
        if (!el.shown) {
          el.shown = true;
          style.display = '';
        }
      });
      for (const el of shown.slice(tags.length)) if (el) hide(el);
    },
    dispose() {
      layer?.remove();
      layer = null;
      shown.length = 0;
    },
  };
}
