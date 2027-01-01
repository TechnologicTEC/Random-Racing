import { describe, expect, it } from 'vitest';
import { config, GENERATOR_VERSION } from './config';
import { ITEM_KINDS, type ItemKind } from './sim/items/types';
import { hashHandling } from './sim/record';

describe('config', () => {
  it('uses generator version 1, the released one (M6.8)', () => {
    expect(GENERATOR_VERSION).toBe(1);
  });

  it('keeps the lap length range from the brief (1.4 to 2.4 km)', () => {
    expect(config.track.lapLengthMin).toBe(1400);
    expect(config.track.lapLengthMax).toBe(2400);
  });

  it('makes the road 20 m wide (Tane, 6h: room for a drift, as in kart racers), widening by 4 to 10 m on some straights', () => {
    expect(config.track.roadWidth).toBe(20);
    expect(config.road.width.extraMin).toBe(4);
    expect(config.road.width.extraMax).toBe(10);
    expect(config.road.width.extraMin).toBeLessThan(config.road.width.extraMax);
  });

  it('keeps the skeleton parts further apart than the brief section gap, even after the layout is shrunk to fit, at any road width', () => {
    const { layout, sectionGapWidths } = config.track;
    expect(layout.clearanceWidths * layout.scale[0]).toBeGreaterThan(sectionGapWidths);
    // The two straights of a stretched base, and the two legs of a narrow fold, are separate sections.
    expect(2 * layout.base.stretchedHalfWidth.leastWidths * layout.scale[0]).toBeGreaterThanOrEqual(sectionGapWidths);
    expect(layout.fold.hairpinWidths[0] * layout.scale[0]).toBeGreaterThan(sectionGapWidths);
  });

  it('leaves room inside the tightest corner for the apron, the kerb, the verge and 1.5 m more, and keeps the builder above the hard limit', () => {
    const { road, track } = config;
    const { layout } = track;
    expect(layout.minInsideRadius).toBeGreaterThanOrEqual(road.apronWidth + road.kerbWidth + road.verge + 1.5);
    expect(track.minInsideRadius).toBeLessThan(layout.minInsideRadius);
    expect(layout.radius.hairpinInside[0]).toBeGreaterThanOrEqual(layout.minInsideRadius);
    expect(layout.radius.tipInside[0]).toBeGreaterThanOrEqual(layout.minInsideRadius);
  });

  it('keeps widened road clear of other sections: further apart than sections that share a bank', () => {
    expect(config.road.width.clearanceGap).toBeGreaterThan(config.road.coupleGap);
  });

  it('generates a 2700 m tile on a 3 m grid: room for mountains, at about 800,000 heights', () => {
    const { extent, cell } = config.world.tile;
    expect(extent).toBe(2700);
    expect(cell).toBe(3);
    const side = extent / cell + 1;
    expect(side * side).toBeGreaterThan(750_000);
    expect(side * side).toBeLessThan(850_000);
  });

  it('keeps the verge wider than a grid cell, and wide enough for the barrier', () => {
    expect(config.road.verge).toBe(4);
    expect(config.road.verge).toBeGreaterThan(config.world.tile.cell);
    expect(config.road.barrierOffset + config.road.barrierWidth).toBeLessThan(config.road.verge);
    // The coast is carved only beyond the verge and one more grid cell, so ground read between
    // cells under the barrier is never pulled down by a sea cliff.
    expect(config.world.coast.clear).toBeGreaterThanOrEqual(config.road.verge + config.world.tile.cell);
  });

  it('blooms the drift effects only, softly, at half the picture size (Tane, 6h-5: sprites and bloom)', () => {
    const { bloom } = config.render;
    expect(bloom.enabled).toBe(true);
    expect(bloom.strength).toBeGreaterThan(0);
    expect(bloom.strength).toBeLessThanOrEqual(2);
    expect(bloom.radius).toBeGreaterThanOrEqual(0);
    expect(bloom.radius).toBeLessThanOrEqual(1);
    expect(bloom.scale).toBe(0.5);
    // How much brighter than the screen can show the glowing effects are drawn, so the bloom has something to spread.
    expect(config.render.car.sparks.glow).toBeGreaterThan(1);
  });

  it('generates about 30 candidates per seed', () => {
    expect(config.track.candidatesPerRound).toBe(30);
  });

  it('gives elevation 12% of the fun score, with the weights adding up to 1', () => {
    const weights = config.track.score.weights;
    expect(weights.elevation).toBe(0.12);
    const total = weights.straights + weights.cornerMix + weights.drift + weights.flow + weights.elevation;
    expect(total).toBeCloseTo(1, 12);
  });

  it('keeps road gradients at the brief limit of about 8%, except on mountain seeds, which may climb at 15%', () => {
    expect(config.road.maxGradient).toEqual({ flat: 0.08, rolling: 0.08, hilly: 0.08, mountain: 0.15 });
  });

  it('aims each kind of relief at its own lap height range', () => {
    const kinds = config.world.relief.kinds;
    expect(kinds.flat.lapRange).toEqual([0, 8]);
    expect(kinds.rolling.lapRange).toEqual([15, 30]);
    expect(kinds.hilly.lapRange).toEqual([30, 60]);
    expect(kinds.mountain.lapRange).toEqual([55, 160]);
    // Mountain seeds aim higher when they climb onto the mountain than when they go round it.
    expect(config.world.relief.massif.routes.climb.lapRange).toEqual([90, 160]);
    expect(config.world.relief.massif.routes.circle.lapRange).toEqual([55, 100]);
  });

  it('lets the 3D view see and frame the whole 2700 m tile', () => {
    const extent = config.world.tile.extent;
    // From the furthest the orbit camera goes, the far side of the tile is still inside the haze.
    expect(config.camera.orbit.furthest).toBeGreaterThanOrEqual(extent * 1.3);
    expect(config.render.fogFar).toBeGreaterThanOrEqual(config.camera.orbit.furthest + extent);
    // The sea reaches past the haze in every direction.
    expect(config.render.seaSize / 2).toBeGreaterThanOrEqual(config.render.fogFar + extent / 2);
  });

  it('draws ground far from the road at a quarter of the detail, and further off at a sixteenth', () => {
    const { levels, seaBed } = config.render.detail;
    expect(levels.map((level) => level.stride)).toEqual([2, 4]);
    // Nothing a camera on the road looks at closely is drawn coarse.
    expect(levels[0]!.distance).toBeGreaterThan(config.world.scenery.mountains.clearance);
    expect(levels[1]!.distance).toBeGreaterThan(levels[0]!.distance);
    // A chunk is a whole number of coarse steps across, so every level ends on a chunk's edge.
    for (const level of levels) expect(config.render.chunkCells % level.stride).toBe(0);
    // Sea bed drawn coarse is deep enough that the see-through shallows never show it.
    expect(seaBed.below).toBeLessThanOrEqual(-config.render.water.clearDepth * 0.5);
    expect(config.render.chunkCells % seaBed.stride).toBe(0);
  });

  describe('grass', () => {
    const grass = config.render.grass;

    it('has three fields of blades, each twice as wide as the one inside it or more, with fewer blades to the square metre', () => {
      expect(grass.tiers).toHaveLength(3);
      const density = grass.tiers.map((tier) => tier.blades / (4 * tier.half * tier.half));
      for (let k = 1; k < grass.tiers.length; k++) {
        expect(grass.tiers[k]!.half).toBeGreaterThanOrEqual(grass.tiers[k - 1]!.half * 2);
        expect(density[k]!).toBeLessThan(density[k - 1]! / 2);
        // Wider blades make up for there being fewer of them.
        expect(grass.tiers[k]!.width).toBeGreaterThan(grass.tiers[k - 1]!.width);
      }
      // Close by, about ten blades to the square metre or more, counting every field; under one at the far edge.
      expect(density[0]! + density[1]! + density[2]!).toBeGreaterThan(8);
      expect(density[2]!).toBeLessThan(2);
    });

    it('reaches about 120 m ahead of the camera', () => {
      const far = grass.tiers[grass.tiers.length - 1]!;
      const reach = far.half * (1 + grass.ahead);
      expect(reach).toBeGreaterThanOrEqual(100);
      expect(reach).toBeLessThanOrEqual(140);
      // The field stays round the camera however it turns: its middle is never further ahead than its own half-width.
      expect(grass.ahead).toBeGreaterThanOrEqual(0);
      expect(grass.ahead).toBeLessThan(1);
    });

    it('stays inside its budget of 250,000 triangles', () => {
      const triangles = grass.tiers.reduce((sum, tier) => sum + tier.blades * tier.triangles, 0);
      expect(triangles).toBeLessThanOrEqual(250_000);
      expect(triangles).toBeGreaterThan(80_000);
      // The far field's blades are single triangles.
      expect(grass.tiers[grass.tiers.length - 1]!.triangles).toBe(1);
    });

    it('fades every blade out before the edge of its field, where it wraps round', () => {
      expect(grass.edgeFade).toBeGreaterThan(0.1);
      expect(grass.edgeFade).toBeLessThan(0.6);
    });

    it('grows long meadow and short turf, and mows a strip beside the road shorter than either', () => {
      expect(grass.turf[0]).toBeLessThan(grass.turf[1]);
      expect(grass.meadow[0]).toBeLessThan(grass.meadow[1]);
      expect(grass.turf[1]).toBeLessThan(grass.meadow[0]);
      expect(grass.mown.height).toBeLessThanOrEqual(grass.turf[0]);
      // The strip starts at the road edge, so it must be wider than the bare verge to show at all.
      expect(grass.mown.width).toBeGreaterThan(config.road.verge + config.world.cover.roadsideFade);
      expect(grass.mown.ease).toBeGreaterThan(0);
      // Mown grass is well under the barrier's top, so it never hides it.
      expect(grass.mown.height).toBeLessThan(config.road.barrierHeight / 2);
    });

    it('lets a small share of blades flower, in patches a few tens of metres across, and only in long grass', () => {
      expect(grass.flowers.share).toBeGreaterThan(0.01);
      expect(grass.flowers.share).toBeLessThan(0.1);
      expect(grass.flowers.patches).toBeGreaterThan(0.1);
      expect(grass.flowers.patches).toBeLessThan(0.5);
      expect(grass.flowers.scale).toBeGreaterThanOrEqual(25);
      expect(grass.flowers.scale).toBeLessThanOrEqual(80);
      expect(grass.flowers.minLength).toBeGreaterThan(grass.turf[1]);
      expect(grass.flowers.minLength).toBeLessThan(grass.meadow[1]);
    });

    it('is left out when the camera is too high to see a blade, such as the view from above', () => {
      expect(grass.ceiling).toBeGreaterThan(config.camera.spot.distance);
      expect(grass.ceiling).toBeLessThan(config.camera.orbit.start.distance * 0.5);
    });
  });
});

describe('the lap gates and the sectors (M5.4d)', () => {
  it('times a lap in one sector more than it has lap gates: one ending at each gate and one at the line', () => {
    expect(config.sim.race.sectors).toBe(config.road.lapGates.count + 1);
  });
});

describe('online (M8)', () => {
  it('keeps the online settings in their own block, outside the handling (car and sim)', () => {
    expect(config.online).toBeDefined();
    expect(Object.keys(config.car)).not.toContain('online');
    expect(Object.keys(config.sim)).not.toContain('online');
  });

  it('starts from the plan\'s values', () => {
    expect(config.online).toEqual({
      sendEvery: 3,
      drawBehind: 0.1,
      drawBehindMax: 0.2,
      aheadMax: 0.25,
      fadeAfter: 5,
      rejoinWithin: 30,
      takeOverAfter: 2,
      loadWait: 15,
      startLead: 1,
      endAfter: 60,
      resultsFor: 10,
      idleClose: 600,
      maxPlayers: 8,
      nameMax: 12,
      tagRange: 80,
      maxRate: 60,
      maxBytes: 1024,
      pingEvery: 2,
      reconnect: [0.5, 1, 2, 4],
    });
  });

  it('sends a kart about 20 times a second', () => {
    expect(config.sim.stepsPerSecond / config.online.sendEvery).toBe(20);
  });

  it('draws the karts from the network and their name tags from render.online, with M8.7b\'s values (Claude\'s, for Tane to judge)', () => {
    expect(config.render.online).toEqual({
      respawnShown: 0.45,
      tags: { fullWithin: 12, smallest: 0.6, fade: 10, lift: 1.1, sightHeight: 0.3, sightStep: 1.5, sightSpare: 4, backingAlpha: 0.62, font: 13 },
    });
    // The tag's range is `online.tagRange`, kept once: a tag is whole, then shrinks and fades, all within it.
    const { tags } = config.render.online;
    expect(Object.keys(tags)).not.toContain('range');
    expect(tags.fullWithin + tags.fade).toBeLessThan(config.online.tagRange);
  });
});

describe('config.items (M9.1)', () => {
  it('sits outside the handling fingerprint, so no saved ghost is marked older', () => {
    expect(Object.keys(config.car)).not.toContain('items');
    expect(Object.keys(config.sim)).not.toContain('items');
    const changed = { ...config, items: { ...config.items, back: config.items.back + 1 } };
    expect(hashHandling(changed)).toBe(hashHandling(config));
  });

  it('gives each band the items Tane chose: the front six, mostly what guards a lead, the back what wins places (M9.14)', () => {
    const { front, middle, back } = config.items.deal;
    const total = (band: Record<string, number>): number => Object.values(band).reduce((a, b) => a + b, 0);
    for (const band of [front, middle, back]) {
      expect(Object.keys(band).sort()).toEqual([...ITEM_KINDS].sort());
      expect(total(band)).toBe(100);
    }
    // The table in docs/plan/M9-power-ups.md, "What a box gives", in the order of ITEM_KINDS.
    const row = (band: Readonly<Record<ItemKind, number>>): number[] => ITEM_KINDS.map((kind) => band[kind]);
    expect(row(front)).toEqual([10, 22, 20, 0, 0, 0, 20, 16, 12, 0]);
    expect(row(middle)).toEqual([22, 6, 6, 22, 12, 0, 6, 12, 14, 0]);
    expect(row(back)).toEqual([22, 0, 0, 0, 25, 27, 0, 0, 10, 16]);
  });

  it('puts five boxes across the road, inside its edges', () => {
    const { boxes, reach } = config.items.rows;
    expect(boxes).toHaveLength(5);
    for (const off of boxes) expect(Math.abs(off) + reach).toBeLessThanOrEqual(config.track.roadWidth / 2);
  });

  it('flies the Coconut and the Gull faster than any kart, a Gale included', () => {
    const fastest = config.car.engine.topSpeed * config.items.gale.top;
    expect(config.items.coconut.speed).toBeGreaterThan(fastest);
    expect(config.items.gull.speed).toBeGreaterThan(fastest);
  });
});
