/**
 * The colours of the world. Everything here is in ordinary screen colour
 * (sRGB), each channel from 0 to 1; `toLinear` converts for Three.js, which
 * does its lighting sums in linear light.
 */

export type Rgb = [number, number, number];

export const TERRAIN = {
  /** Grass runs between these two with the variation map: lush to dry. */
  grassLush: [0.21, 0.42, 0.14] as Rgb,
  grassDry: [0.4, 0.48, 0.2] as Rgb,
  /** Bare ground where nothing grows: road verges and fresh banks. */
  earth: [0.46, 0.38, 0.27] as Rgb,
  sand: [0.87, 0.8, 0.6] as Rgb,
  /** Sand just under the water, and the sea bed further down. */
  sandWet: [0.66, 0.6, 0.45] as Rgb,
  seaBed: [0.36, 0.42, 0.4] as Rgb,
  /** Rock runs between these two with the variation map. */
  rockLight: [0.52, 0.49, 0.46] as Rgb,
  rockDark: [0.38, 0.36, 0.35] as Rgb,
  snow: [0.95, 0.96, 0.98] as Rgb,
};

/** The road and its paint. */
export const ROAD = {
  asphalt: [0.26, 0.265, 0.275] as Rgb,
  line: [0.93, 0.93, 0.9] as Rgb,
  /** The apron folded down from each edge: packed earth. */
  shoulder: [0.4, 0.34, 0.26] as Rgb,
  kerbRed: [0.8, 0.13, 0.11] as Rgb,
  kerbWhite: [0.94, 0.94, 0.92] as Rgb,
  /** The barrier wall: plain concrete, and its red and white blocks on the outside of corners. */
  barrier: [0.74, 0.74, 0.71] as Rgb,
  barrierRed: [0.78, 0.15, 0.13] as Rgb,
  barrierWhite: [0.93, 0.93, 0.91] as Rgb,
  /** The dark squares of the start line. */
  startDark: [0.07, 0.07, 0.08] as Rgb,
  /** The start gate: dark posts and a pale beam. */
  gate: [0.16, 0.17, 0.2] as Rgb,
  gateBeam: [0.9, 0.9, 0.88] as Rgb,
  /** A lap gate's beam (M5.4d): the cards' teal accent, #1a7d77 (Tane, 2026-11-25). */
  lapGateBeam: [0.102, 0.49, 0.467] as Rgb,
  /** A bridge's deck and pillars (M6.1b): concrete a shade darker than the walls, so the railings stand out on it. */
  bridge: [0.64, 0.64, 0.61] as Rgb,
  /** A wooden bridge's planks in two warm browns, the dark gap after each, and its timber railings and aprons (M6.1c). */
  plankLight: [0.62, 0.45, 0.28] as Rgb,
  plankDark: [0.53, 0.37, 0.22] as Rgb,
  plankGap: [0.2, 0.14, 0.09] as Rgb,
  timber: [0.42, 0.29, 0.18] as Rgb,
  /** A concrete bridge's white steel railings (M6.1c), matching its concrete. */
  steel: [0.9, 0.91, 0.9] as Rgb,
  /** A tunnel (M6.2b): pale concrete walls, a darker ceiling, and its portals' faces in the bridges' concrete. */
  tunnelWall: [0.7, 0.69, 0.66] as Rgb,
  tunnelCeiling: [0.45, 0.45, 0.44] as Rgb,
  portal: [0.64, 0.64, 0.61] as Rgb,
};

/** The sea: deep and shallow water, and foam. From the island demo. */
export const WATER = {
  deep: [0.03, 0.19, 0.3] as Rgb,
  shallow: [0.13, 0.62, 0.6] as Rgb,
  foam: [0.92, 0.96, 0.97] as Rgb,
};

/** Trees, from the island demo; the palm is our own. Each list is the shades of one tree's leaves. */
export const TREES = {
  bark: [0.34, 0.24, 0.16] as Rgb,
  pine: [
    [0.15, 0.32, 0.19],
    [0.17, 0.36, 0.21],
    [0.19, 0.4, 0.23],
  ] as Rgb[],
  broadleaf: [
    [0.29, 0.49, 0.19],
    [0.33, 0.53, 0.21],
    [0.27, 0.46, 0.18],
  ] as Rgb[],
  palmTrunk: [0.47, 0.37, 0.25] as Rgb,
  palm: [
    [0.25, 0.5, 0.2],
    [0.32, 0.56, 0.22],
  ] as Rgb[],
};

/** Wildflowers among the long grass: white, yellow and red, in the order of a blade's flower number. */
export const FLOWERS: Rgb[] = [
  [0.97, 0.96, 0.9],
  [0.96, 0.8, 0.18],
  [0.86, 0.2, 0.2],
];

/** Boulders and shore rocks. */
export const ROCKS = {
  boulder: [0.525, 0.5, 0.48] as Rgb,
};

/** Clouds: white. Their shaded sides are lit by the sky (see `cloudGlow`). */
export const CLOUDS = {
  puff: [1, 1, 1] as Rgb,
};

/**
 * The colours of the sky and its light, from the island demo. Each comes as a
 * day colour and the colour it turns towards as the sun nears the horizon (the
 * "night" end is only ever partly reached: the sun never sets in the game).
 * The day colours of the lights are the 3D page's plain daylight from before the sky.
 */
export const SKY_COLOURS = {
  zenithDay: [0.22, 0.47, 0.84] as Rgb,
  zenithNight: [0.01, 0.018, 0.05] as Rgb,
  horizonDay: [0.66, 0.81, 0.93] as Rgb,
  horizonNight: [0.04, 0.06, 0.12] as Rgb,
  /** The warm glow round a low sun. */
  glow: [1.0, 0.45, 0.18] as Rgb,
  /** The sun's light, low and high. */
  sunLow: [1.0, 0.55, 0.3] as Rgb,
  sunHigh: [1.0, 0.957, 0.878] as Rgb,
  /** The sun's disc in the sky, low and high. */
  discLow: [1.0, 0.6, 0.32] as Rgb,
  discHigh: [1.0, 0.97, 0.9] as Rgb,
  /** Light from the sky above, and bounced up from the ground. */
  skyDay: [0.812, 0.89, 0.961] as Rgb,
  skyNight: [0.17, 0.21, 0.36] as Rgb,
  skySunset: [0.85, 0.58, 0.48] as Rgb,
  /** The pale warm light a low sun gives the clouds (M6.3f): pink-white, not the grey-brown of a dim evening sky. */
  cloudSunset: [1.0, 0.82, 0.74] as Rgb,
  groundDay: [0.42, 0.373, 0.29] as Rgb,
  groundNight: [0.04, 0.04, 0.06] as Rgb,
};

const mix = (a: Rgb, b: Rgb, t: number): Rgb => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const clamp01 = (value: number): number => (value < 0 ? 0 : value > 1 ? 1 : value);
const ramp = (from: number, to: number, value: number): number => {
  const t = clamp01((value - from) / (to - from));
  return t * t * (3 - 2 * t);
};

/**
 * The colour of a point on the ground, from its height and what covers it.
 *
 * @param height metres above the sea (negative under water)
 * @param grass, sand, rock, snow how much of each covers the point, 0 to 1. Snow lies over the rest
 * @param variation 0 for lush ground, 1 for dry
 */
export function terrainColour(height: number, grass: number, sand: number, rock: number, snow: number, variation: number): Rgb {
  let colour = mix(TERRAIN.earth, mix(TERRAIN.grassLush, TERRAIN.grassDry, variation), clamp01(grass));

  let sandColour = TERRAIN.sand;
  if (height < 0) {
    // Under water the sand darkens with depth.
    sandColour = mix(TERRAIN.sand, TERRAIN.sandWet, ramp(0, 3, -height));
    sandColour = mix(sandColour, TERRAIN.seaBed, ramp(3, 14, -height));
  }
  colour = mix(colour, sandColour, clamp01(sand));
  colour = mix(colour, mix(TERRAIN.rockLight, TERRAIN.rockDark, variation), clamp01(rock));
  colour = mix(colour, TERRAIN.snow, clamp01(snow));
  return colour;
}

/**
 * The kart (docs/VISUAL_BAR.md): a warm yellow-orange body that stands out from the green grass, the dark road, the
 * blue sea and the red of the kerbs; the start gate's dark grey for the chassis and seat; an off-white helmet; the
 * page's teal for the driver; near-black tyres with pale hubs.
 */
export const KART = {
  body: [0.98, 0.72, 0.12] as Rgb,
  chassis: [0.16, 0.17, 0.2] as Rgb,
  helmet: [0.94, 0.94, 0.92] as Rgb,
  driver: [0.1, 0.49, 0.47] as Rgb,
  tyre: [0.07, 0.07, 0.08] as Rgb,
  hub: [0.78, 0.78, 0.75] as Rgb,
};

/**
 * The computer racers' karts (M7.5b; Claude's picks, for Tane to judge): racer 1's body colour first, each racer's name
 * the same place in `RACER_NAMES` (Ari, Bo, Cleo, Dex, Esme, Finn, Gus). Red, blue, green, purple, pink, sky blue and
 * white (with the dark chassis, white-and-black): apart from the grass, the road, the sea, the player's yellow-orange
 * and the lap gates' teal. The ghost is white too, but a race against the racers draws no ghost.
 */
export const RACER_COLOURS: readonly Rgb[] = [
  [0.86, 0.14, 0.16],
  [0.16, 0.33, 0.9],
  [0.26, 0.8, 0.3],
  [0.56, 0.26, 0.86],
  [0.98, 0.46, 0.72],
  [0.38, 0.76, 1.0],
  [0.95, 0.95, 0.93],
];

/** The drift sparks of the three tiers (docs/VISUAL_BAR.md): blue, orange, purple. Drawn unlit, so they are bright by their colour alone. */
export const SPARK: readonly [Rgb, Rgb, Rgb] = [
  [0.25, 0.65, 1.0],
  [1.0, 0.6, 0.12],
  [0.7, 0.35, 1.0],
];

/** A spark's head as it leaves the tyre, white-hot, before it cools into its tier's colour (6h-5). */
export const SPARK_HOT: Rgb = [1, 0.97, 0.88];

/** Tyre smoke while sliding: pale, a little warm, lit by the world's light (6h-5). */
export const SMOKE: Rgb = [0.9, 0.89, 0.86];
/** The speed lines over the picture while a boost runs (M6.5d): plain white, see-through by their own alpha. */
export const SPEED_LINE: Rgb = [1, 1, 1];

/**
 * Dust thrown up by a rear wheel off the road (M6.5a), by the ground it is on: earth torn from the grass, the beach's
 * sand, pale rock dust, powder snow. Lit by the world's light and see-through, like the tyre smoke.
 */
export const DUST = {
  grass: [0.56, 0.5, 0.37] as Rgb,
  sand: [0.9, 0.84, 0.68] as Rgb,
  rock: [0.66, 0.63, 0.6] as Rgb,
  snow: [0.97, 0.98, 1] as Rgb,
};

/** The boost flame: a pale yellow core inside the jet, which takes the boost's tier colour since 6h-5. */
export const FLAME = {
  core: [1, 0.95, 0.7] as Rgb,
  outer: [1, 0.55, 0.1] as Rgb,
};

/** Converts one channel of a screen colour to linear light. */
export function toLinear(channel: number): number {
  return channel <= 0.04045 ? channel / 12.92 : Math.pow((channel + 0.055) / 1.055, 2.4);
}

/** The wind of a gust and a gale (M9.5): pale and a little cool, lit by the world's light and see-through, like the smoke. */
export const WIND: Rgb = [0.93, 0.97, 1];

/** The bubble round a kart (M9.5): a pale sea blue, see-through but for its rim. */
export const BUBBLE: Rgb = [0.72, 0.92, 1];

/** The plain shapes drawn for the item boxes and items until their files are there (M9.5), near the files' own colours. */
export const ITEM_STAND_INS = {
  crate: [0.8, 0.45, 0.2] as Rgb,
  crateEdge: [0.55, 0.3, 0.14] as Rgb,
  seaweed: [0.12, 0.6, 0.42] as Rgb,
  coconut: [0.5, 0.3, 0.22] as Rgb,
  gull: [0.95, 0.95, 0.94] as Rgb,
  gullWing: [0.8, 0.82, 0.84] as Rgb,
  gullBeak: [0.95, 0.55, 0.15] as Rgb,
  crab: [0.9, 0.25, 0.18] as Rgb,
  crabEye: [0.12, 0.12, 0.12] as Rgb,
  conch: [0.82, 0.7, 0.54] as Rgb,
  conchBand: [0.62, 0.46, 0.32] as Rgb,
  parrot: [0.9, 0.44, 0.34] as Rgb,
  parrotWing: [0.1, 0.56, 0.95] as Rgb,
  parrotBeak: [0.9, 0.9, 0.88] as Rgb,
};

/** The Big Wave (M9.15), from its foot up: the sea's deep blue, lighter up its back, turquoise in the hollow of its face, spray where that shows through the foam, and pale foam on its crest. */
export const WAVE = {
  deep: [0.08, 0.36, 0.6] as Rgb,
  back: [0.12, 0.47, 0.72] as Rgb,
  high: [0.2, 0.6, 0.82] as Rgb,
  hollow: [0.24, 0.7, 0.8] as Rgb,
  spray: [0.66, 0.86, 0.93] as Rgb,
  foam: [0.94, 0.97, 0.98] as Rgb,
};

/** The countdown's lights (M4.3): dark when off, the kerbs' red, and a signal green on "go". */
export const RACE_LIGHTS = {
  off: [0.2, 0.23, 0.22] as Rgb,
  red: [0.8, 0.13, 0.11] as Rgb,
  green: [0.16, 0.7, 0.3] as Rgb,
};

/** The fade over a respawn (step 8c): the cards' pale off-white, so the picture whites out into the page's own light. */
export const RESPAWN_FADE: Rgb = [0.965, 0.98, 0.969];

/** The ghost (M5.3): a see-through white kart (Tane at the check-in after M5.4: it was the kart's own colours). */
export const GHOST: Rgb = [1, 1, 1];
