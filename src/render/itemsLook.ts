/**
 * How the power-ups are drawn (M9.5): every number to tune by eye, in one place, for the lead to move into `config.ts`
 * as `render.items`. Metres, and simulation steps (60 a second), since everything here moves by the step and never by a
 * clock. A file on its own, with no Three.js, so the kart's pose and the tests read it too; `itemsView.ts` gives it on.
 */
export interface ItemsLook {
  /** A box stands `gap` clear of the road, turning `turn` radians a step; taken, it swells by `swell` and is gone in `pop` steps; back, it grows over `grow` steps. */
  box: { gap: number; turn: number; pop: number; swell: number; grow: number };
  /** Something newly on the road grows from nothing over this many steps. */
  appear: number;
  /** Seaweed lies this far into the road, so no frond floats. */
  seaweed: { sink: number };
  /** A coconut's middle is its `radius` up; it rolls `roll` radians a step: slower than it goes, which would flicker. */
  coconut: { radius: number; roll: number };
  /**
   * A gull flies `height` over the road, rising and falling by `bob`; its wings beat once in `beat` steps, each turned
   * between `low` and `high` radians about its shoulder from how the model holds it, `shoulder` metres from its middle.
   */
  gull: { height: number; bob: number; beat: number; high: number; low: number; shoulder: number };
  /**
   * A bubble round a kart, `radius` across (half), its middle `lift` over the kart's; `clear` opaque where it is looked
   * at straight on and `rim` where it is seen edge on, the rim `sharp`; popping, it swells by `swell` as it fades.
   */
  bubble: { radius: number; lift: number; clear: number; rim: number; sharp: number; swell: number; glow: number };
  /** What an item does to how a kart is drawn (`kartItems.ts`). */
  kart: {
    /** On a hit, `count` stars `size` across (half) in a ring over the kart, from `from` to `to` metres out and `rise` up, fading over `life` steps. */
    stars: { count: number; life: number; size: number; from: number; to: number; height: number; rise: number; alpha: number };
    /** A gust: `count` pale streaks (`length` and `width` half sizes) running back past the kart from `out` metres either side and out by `splay` radians (straight back they are dots from the chase camera), each once in `life` steps, at most `alpha` opaque; the boost's flame of tier `flame`. */
    gust: { count: number; life: number; length: number; width: number; alpha: number; out: number; splay: number; flame: 1 | 2 | 3 };
    /** A gale: the same, whirling round the kart `radius` out, its middle `lift` up, `whirl` radians a step. */
    gale: { count: number; life: number; length: number; width: number; alpha: number; radius: number; lift: number; whirl: number; flame: 1 | 2 | 3 };
  };
}

export const ITEMS_LOOK: ItemsLook = {
  box: { gap: 0.25, turn: 0.02, pop: 10, swell: 0.25, grow: 24 },
  appear: 8,
  seaweed: { sink: 0.02 },
  coconut: { radius: 0.4, roll: 0.22 },
  gull: { height: 1.75, bob: 0.08, beat: 40, high: 0.2, low: -0.9, shoulder: 0.165 },
  bubble: { radius: 1.45, lift: 0.1, clear: 0.06, rim: 0.65, sharp: 2.2, swell: 0.3, glow: 0.35 },
  kart: {
    stars: { count: 6, life: 30, size: 0.2, from: 0.5, to: 1.1, height: 0.75, rise: 0.35, alpha: 0.9 },
    gust: { count: 6, life: 14, length: 0.7, width: 0.06, alpha: 0.55, out: 0.8, splay: 0.4, flame: 1 },
    gale: { count: 9, life: 24, length: 0.55, width: 0.07, alpha: 0.5, radius: 1.25, lift: 0.2, whirl: 0.16, flame: 3 },
  },
};
