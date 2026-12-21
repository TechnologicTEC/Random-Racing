import { describe, expect, it } from 'vitest';
import { config } from '../config';
import { generateWorld } from '../gen';
import { rotate } from '../sim/quat';
import { startPose } from '../sim/start';
import { PACK_FADE, PACK_NAMES, madeUpPack, packAddress } from './madeUpPack';
import { slotColour } from './remoteKarts';

const params = (text: string) => new URLSearchParams(text);

describe('the made-up pack’s address (M8.7b, look=pack with dev=1)', () => {
  it('is off without look=pack or without developer mode', () => {
    expect(packAddress(params('look=pack'), false)).toBeNull();
    expect(packAddress(params('look=car'), true)).toBeNull();
    expect(packAddress(params(''), true)).toBeNull();
  });

  it('is a pack with no tags, none faded and your kart watched by default', () => {
    expect(packAddress(params('look=pack'), true)).toEqual({ names: false, fade: null, watch: null });
  });

  it('reads names=1, fade=N and watch=N, a made-up kart’s slot each', () => {
    expect(packAddress(params('look=pack&names=1&fade=5&watch=3'), true)).toEqual({ names: true, fade: 5, watch: 3 });
  });

  it('leaves out a slot that is not a made-up kart’s', () => {
    for (const text of ['fade=1', 'fade=9', 'fade=x', 'watch=0', 'watch=2.5', 'watch=']) {
      const address = packAddress(params(`look=pack&${text}`), true)!;
      expect(address.fade).toBeNull();
      expect(address.watch).toBeNull();
    }
    expect(packAddress(params('look=pack&names=0'), true)!.names).toBe(false);
  });
});

describe('the made-up pack (M8.7b)', () => {
  const world = generateWorld(7, config);
  const you = startPose(world, config);
  const forward = rotate(you.rotation, { x: 0, y: 0, z: -1 });
  const pack = madeUpPack(world, config, { names: true, fade: 5, watch: 3 });

  it('is 7 karts in slots 2 to 8, your kart in slot 1 making 8', () => {
    expect(pack.karts.map((kart) => kart.slot)).toEqual([2, 3, 4, 5, 6, 7, 8]);
  });

  it('stands on the grid ahead of and beside your kart, which is in its back row', () => {
    for (const kart of pack.karts) {
      const ahead = (kart.position.x - you.position.x) * forward.x + (kart.position.y - you.position.y) * forward.y + (kart.position.z - you.position.z) * forward.z;
      expect(ahead).toBeGreaterThan(-1);
      expect(ahead).toBeLessThan(config.racers.grid.rowGap * 2 + 1);
    }
    for (const [k, a] of [{ position: you.position }, ...pack.karts].entries()) {
      for (const b of pack.karts.slice(k)) {
        if (a === b) continue;
        expect(Math.hypot(a.position.x - b.position.x, a.position.z - b.position.z)).toBeGreaterThan(4);
      }
    }
  });

  it('is fully heard from but for the kart the address fades', () => {
    for (const kart of pack.karts) expect(kart.fade).toBe(kart.slot === 5 ? PACK_FADE : 1);
    expect(madeUpPack(world, config, { names: false, fade: null, watch: null }).karts.every((kart) => kart.fade === 1)).toBe(true);
  });

  it('slides, boosts and drives straight, so every effect shows, and moves along the lap', () => {
    expect(pack.karts.some((kart) => kart.drift.phase === 'slide' && kart.drift.tier > 0)).toBe(true);
    expect(pack.karts.some((kart) => kart.drift.boostTier > 0)).toBe(true);
    expect(pack.karts.some((kart) => kart.drift.phase === 'none' && kart.drift.boostTier === 0)).toBe(true);
    for (const kart of pack.karts) {
      const along = kart.velocity.x * forward.x + kart.velocity.y * forward.y + kart.velocity.z * forward.z;
      expect(along).toBeGreaterThan(5);
    }
  });

  it('has a trail of last steps for each kart, oldest first, ending just before the moment drawn', () => {
    expect(pack.trails).toHaveLength(7);
    for (const trail of pack.trails) {
      expect(trail.length).toBeGreaterThan(30);
      expect(trail.at(-1)!.step).toBe(pack.moment - 1);
      expect(trail[0]!.step).toBeLessThan(trail[1]!.step);
    }
  });

  it('thins the smoke of karts sliding near each other (M7.7d)', () => {
    expect(pack.smoke).toHaveLength(7);
    for (const share of pack.smoke) expect(share).toBeLessThanOrEqual(1);
  });

  it('tags 3 of them with names in their colours, and none without names=1', () => {
    const tagged = pack.tags.filter((tag) => tag !== null);
    expect(tagged).toHaveLength(3);
    expect(tagged.map((tag) => tag.name)).toEqual([...PACK_NAMES]);
    pack.tags.forEach((tag, k) => {
      if (!tag) return;
      expect(tag.colour).toEqual(slotColour(pack.karts[k]!.slot));
      expect(tag.position).toEqual(pack.karts[k]!.position);
    });
    expect(madeUpPack(world, config, { names: false, fade: null, watch: null }).tags.every((tag) => tag === null)).toBe(true);
  });

  it('fades the tag of a faded kart with it', () => {
    const k = pack.karts.findIndex((kart) => kart.slot === 5);
    const tag = pack.tags[k];
    if (tag) expect(tag.opacity).toBe(PACK_FADE);
  });
});
