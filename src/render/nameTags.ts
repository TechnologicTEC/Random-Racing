import type { Vec3 } from '../sim/quat';
import { toLinear, type Rgb } from './palette';

/**
 * Name tags over the players' karts in an online race (M8.7b), as plain numbers: how big and how solid a tag is drawn
 * at a distance from the camera, whether the ground hides it, and the colour its name is written in. The tags
 * themselves are HTML over the picture (`nameTagsView.ts`).
 *
 * Claude's starting values, for Tane to judge (restrained, as the effects were: a small dark tag, the name in the
 * kart's colour); the lead moves them into the config.
 */

/** A tag is drawn whole up to this many metres from the camera. */
export const TAG_FULL_WITHIN = 12;
/** The share of its size a tag is drawn at by `online.tagRange`, shrinking evenly from `TAG_FULL_WITHIN` to there. */
export const TAG_SMALLEST = 0.6;
/** Over its last this many metres before `online.tagRange` a tag fades out, so it never pops in or out. */
export const TAG_FADE = 10;
/** How far above the kart's middle the bottom of its tag stands, in metres: a little over the helmet (about 0.3 m up). */
export const TAG_LIFT = 1.1;
/** The point looked at to tell whether the ground hides a kart: this far above its middle, about the top of the helmet. */
export const TAG_SIGHT_HEIGHT = 0.3;
/** The line of sight is checked against the ground every this many metres across the map. */
export const TAG_SIGHT_STEP = 1.5;
/**
 * The last this many metres before the kart are not checked: there the road's own banks and cuttings, and the ground's
 * 3 m grid round the road, would hide a kart that can be seen.
 */
export const TAG_SIGHT_SPARE = 4;
/** The tag's dark backing: the cards' text colour (`#15302b`), drawn see-through over the picture. */
export const TAG_BACKING: Rgb = [21 / 255, 48 / 255, 43 / 255];
/** How see-through the backing is drawn, 0 to 1. */
export const TAG_BACKING_ALPHA = 0.62;
/** The least contrast between a name and its backing (WCAG's 4.5 for ordinary text): a darker kart colour is lightened to it. */
export const TAG_CONTRAST = 4.5;
/** The name's size, in pixels, drawn whole. */
export const TAG_FONT = 13;

/** What a name tag over a kart is given: the name, the kart's colour, and the kart's middle (the tag stands `TAG_LIFT` over it). */
export interface NameTag {
  name: string;
  colour: Rgb;
  position: Vec3;
  /** How solid, 0 to 1: a kart's own fade (`kartOpacity`); 1 if not given. */
  opacity?: number;
}

/** How a tag is drawn at a distance: whether at all, its share of its whole size, and how solid. */
export interface TagLook {
  shown: boolean;
  scale: number;
  opacity: number;
}

/**
 * How a name tag is drawn `distance` metres from the camera: whole up to `TAG_FULL_WITHIN`, shrinking evenly to
 * `TAG_SMALLEST` of its size at `range` (`online.tagRange`), fading out over its last `TAG_FADE` metres, and hidden
 * from `range` on.
 */
export function tagLook(distance: number, range: number): TagLook {
  if (!(distance < range)) return { shown: false, scale: TAG_SMALLEST, opacity: 0 };
  const scale = distance <= TAG_FULL_WITHIN ? 1 : 1 - ((1 - TAG_SMALLEST) * (distance - TAG_FULL_WITHIN)) / (range - TAG_FULL_WITHIN);
  const opacity = distance <= range - TAG_FADE ? 1 : (range - distance) / TAG_FADE;
  return { shown: true, scale, opacity };
}

/**
 * Whether the ground lets the camera at `eye` see the kart whose middle is at `kart`: the straight line to the top of
 * its helmet is checked against the ground's height every `TAG_SIGHT_STEP` metres, but for the last `TAG_SIGHT_SPARE`
 * before the kart. A tree, a wall or a bridge never hides a tag; only the land.
 */
export function tagInSight(eye: Vec3, kart: Vec3, groundAt: (x: number, z: number) => number): boolean {
  const to = { x: kart.x, y: kart.y + TAG_SIGHT_HEIGHT, z: kart.z };
  const across = Math.hypot(to.x - eye.x, to.z - eye.z);
  const checked = across - TAG_SIGHT_SPARE;
  for (let d = TAG_SIGHT_STEP; d <= checked; d += TAG_SIGHT_STEP) {
    const t = d / across;
    const x = eye.x + (to.x - eye.x) * t;
    const z = eye.z + (to.z - eye.z) * t;
    if (groundAt(x, z) > eye.y + (to.y - eye.y) * t) return false;
  }
  return true;
}

/** WCAG's relative luminance of a screen colour (0 to 1 a channel). */
function luminance(rgb: Rgb): number {
  return 0.2126 * toLinear(rgb[0]) + 0.7152 * toLinear(rgb[1]) + 0.0722 * toLinear(rgb[2]);
}

/** WCAG's contrast between two screen colours: 1 for the same, 21 for black on white. */
export function contrast(a: Rgb, b: Rgb): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((p, q) => q - p) as [number, number];
  return (hi + 0.05) / (lo + 0.05);
}

const toBytes = (rgb: Rgb): Rgb => [Math.round(rgb[0] * 255), Math.round(rgb[1] * 255), Math.round(rgb[2] * 255)];
const toWhite = (rgb: Rgb, t: number): Rgb => [rgb[0] + (1 - rgb[0]) * t, rgb[1] + (1 - rgb[1]) * t, rgb[2] + (1 - rgb[2]) * t];
const readsOn = (rgb: Rgb): boolean => contrast(toBytes(rgb).map((c) => c / 255) as Rgb, TAG_BACKING) >= TAG_CONTRAST;

/**
 * The CSS colour a name is written in: the kart's own colour, or, where that is too dark to read on the backing (the
 * blue, the purple, the red), the least mix of it with white that reads (`TAG_CONTRAST`), so it keeps its hue.
 */
export function tagText(colour: Rgb): string {
  let shown = colour;
  if (!readsOn(colour)) {
    let lo = 0;
    let hi = 1;
    for (let k = 0; k < 24; k++) {
      const mid = (lo + hi) / 2;
      if (readsOn(toWhite(colour, mid))) hi = mid;
      else lo = mid;
    }
    shown = toWhite(colour, hi);
  }
  const [r, g, b] = toBytes(shown);
  return `rgb(${r}, ${g}, ${b})`;
}
