import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { config } from '../config';
import type { DrawnKart, ResultLine } from '../net/types';
import { kartOpacity, slotColour } from '../render/remoteKarts';
import { makeInput } from '../sim/input';
import { loadRapier, type Rapier } from '../sim/physics/rapier';
import { createSimOn, type Sim } from '../sim/sim';
import { flatGround } from '../testing/testGrounds';
import {
  createOnlineDrawing,
  easeSmoke,
  endsLine,
  kartsAway,
  kartsDrawnAt,
  leadingPlayer,
  nameTags,
  onlinePlace,
  onlineStandings,
  raceNames,
  racerSlotName,
  watchedSlot,
} from './onlineRace';
import { RACER_NAMES } from './racersCard';

const SPS = config.sim.stepsPerSecond;
const flat = (): number => 0;

/** A kart from the network at `x` metres along, heard from (fade 1) unless told. */
function drawn(slot: number, x = 0, extra: Partial<DrawnKart> = {}): DrawnKart {
  return {
    slot,
    position: { x, y: 0.4, z: 0 },
    rotation: { x: 0, y: 0, z: 0, w: 1 },
    velocity: { x: 0, y: 0, z: -10 },
    spin: { x: 0, y: 0, z: 0 },
    steer: 0,
    drift: { phase: 'none', dir: 0, tier: 0, boostTier: 0 },
    flags: { passing: false, respawning: false },
    item: 0,
    effect: 0,
    fade: 1,
    ...extra,
  };
}

describe('names in an online race (M8.7d)', () => {
  it('names a racer by its slot, as its colour goes: slot 2 the first racer, slot 8 the seventh', () => {
    expect(racerSlotName(2)).toBe(RACER_NAMES[0]);
    expect(racerSlotName(3)).toBe(RACER_NAMES[1]);
    expect(racerSlotName(8)).toBe(RACER_NAMES[6]);
  });

  it('names each kart of the race by its slot: the players as the room has them, the racers by slot, a player missing as "Player N"', () => {
    const names = raceNames({ players: [1, 3, 5], racers: [2, 4] }, [
      { slot: 1, name: 'Tane' },
      { slot: 3, name: 'Sam' },
    ]);
    expect([...names.entries()]).toEqual([
      [1, 'Tane'],
      [2, RACER_NAMES[0]],
      [3, 'Sam'],
      [4, RACER_NAMES[2]],
      [5, 'Player 5'],
    ]);
  });

  it('does not name a leaver’s kart after the late joiner who has their slot (M9.19)', () => {
    const names = raceNames({ players: [1, 2], racers: [] }, [
      { slot: 1, name: 'Tane', status: 'racing' },
      { slot: 2, name: 'Kiri', status: 'watching' },
    ]);
    expect([...names.values()]).toEqual(['Tane', 'Player 2']);
  });

  it('puts a tag over the players’ karts only, in their slot’s colour and as solid as the kart', () => {
    const karts = [drawn(2), drawn(3, 5, { fade: 0.5 }), drawn(4, 9, { flags: { passing: false, respawning: true } })];
    const names = new Map([
      [2, 'Ari'],
      [3, 'Sam'],
      [4, 'Kiri'],
    ]);
    const tags = nameTags(karts, new Set([3, 4]), names, config.render.online);
    expect(tags[0]).toBeNull();
    expect(tags[1]).toEqual({ name: 'Sam', colour: slotColour(3), position: karts[1]!.position, opacity: 0.5 });
    expect(tags[2]).toEqual({ name: 'Kiri', colour: slotColour(4), position: karts[2]!.position, opacity: kartOpacity(karts[2]!, config.render.online) });
  });
});

describe('the race card online (M8.7d)', () => {
  it('counts down to the race’s end once it is set, in whole seconds rounded up, never below 0:00', () => {
    expect(endsLine(null, 1000)).toBe('');
    expect(endsLine(61_000, 19_000)).toBe('Race ends in 0:42');
    expect(endsLine(61_000, 19_800)).toBe('Race ends in 0:42');
    expect(endsLine(100_000, 25_000)).toBe('Race ends in 1:15');
    expect(endsLine(60_000, 60_000)).toBe('Race ends in 0:00');
    expect(endsLine(60_000, 70_000)).toBe('Race ends in 0:00');
  });

  it('gives your place: none while watching, your grid place until "go", then the race’s', () => {
    const places = [2, 1, 4, 3];
    expect(onlinePlace(places, -1, null, 0)).toBeNull();
    expect(onlinePlace(places, 2, { phase: 'countdown' }, 1)).toBe(2);
    expect(onlinePlace(places, 2, { phase: 'racing' }, 1)).toBe(4);
    expect(onlinePlace(places, 2, { phase: 'finished' }, 1)).toBe(4);
  });
});

describe('watching an online race (M8.7d)', () => {
  it('finds the leading player, never a racer', () => {
    // Slots 1 to 4 in field order; the racers (2, 4) lead, the player in slot 3 is the best placed of the players.
    expect(leadingPlayer([1, 2, 3, 4], [4, 1, 3, 2], [1, 3])).toBe(3);
    expect(leadingPlayer([1, 2], [1, 2], [])).toBeNull();
  });

  it('follows the leading player until left or right chooses a kart, and that kart while it is still drawn', () => {
    const drawable = [1, 2, 3];
    expect(watchedSlot(null, drawable, 3)).toEqual({ slot: 3, chosen: false });
    // The lead changes hands: the camera goes with it.
    expect(watchedSlot({ slot: 3, chosen: false }, drawable, 1)).toEqual({ slot: 1, chosen: false });
    // Chosen with left or right: kept, whoever leads.
    expect(watchedSlot({ slot: 2, chosen: true }, drawable, 1)).toEqual({ slot: 2, chosen: true });
    // The kart chosen gone: back to the leader.
    expect(watchedSlot({ slot: 2, chosen: true }, [1, 3], 1)).toEqual({ slot: 1, chosen: false });
    // No leader known (no player still racing): the first kart drawn; nothing drawn, nothing watched.
    expect(watchedSlot(null, drawable, null)).toEqual({ slot: 1, chosen: false });
    expect(watchedSlot(null, [], null)).toBeNull();
  });
});

describe('the results online (M8.7d)', () => {
  const names = new Map([
    [1, 'Tane'],
    [2, RACER_NAMES[0] as string],
    [3, 'Sam'],
    [4, RACER_NAMES[2] as string],
  ]);
  const racing = { phase: 'racing' as const, total: 0 };

  it('fills in as karts finish, from the places worked out here, until the server’s results come', () => {
    const rows = onlineStandings([1, 2, 3, 4], [3, 1, 2, 4], [racing, { phase: 'finished', total: 6000 }, { phase: 'finished', total: 6060 }, racing], null, names, 3, SPS);
    expect(rows.map((r) => [r.place, r.slot, r.name, r.time, r.you, r.finished, r.left])).toEqual([
      [1, 2, RACER_NAMES[0], '1:40.000', false, true, false],
      [2, 3, 'Sam', '1:41.000', true, true, false],
      [3, 1, 'Tane', '–', false, false, false],
      [4, 4, RACER_NAMES[2], '–', false, false, false],
    ]);
  });

  it('shows the server’s results once they come: its order, its names (the racers’ by slot), no time for one placed by distance, and a leaver', () => {
    const results: ResultLine[] = [
      { slot: 3, name: 'Sam', total: 6060, left: false },
      { slot: 2, name: '', total: 6100, left: false },
      { slot: 4, name: '', total: null, left: false },
      { slot: 1, name: 'Tane', total: null, left: true },
    ];
    const rows = onlineStandings([1, 2, 3, 4], [1, 2, 3, 4], [racing, racing, racing, racing], results, names, 1, SPS);
    expect(rows.map((r) => [r.place, r.slot, r.name, r.time, r.you, r.finished, r.left])).toEqual([
      [1, 3, 'Sam', '1:41.000', false, true, false],
      [2, 2, RACER_NAMES[0], '1:41.667', false, true, false],
      [3, 4, RACER_NAMES[2], 'No time', false, false, false],
      [4, 1, 'Tane', 'Left', true, false, true],
    ]);
  });
});

describe('the smoke of a pack online (M8.7d)', () => {
  it('thins each kart’s smoke by the karts sliding near it, eased over `pack.ease`', () => {
    const slide = { phase: 'slide' };
    const karts = [
      { key: 1, position: { x: 0, y: 0, z: 0 }, drift: slide },
      { key: 2, position: { x: 3, y: 0, z: 0 }, drift: slide },
      { key: 3, position: { x: 300, y: 0, z: 0 }, drift: slide },
    ];
    const { near, ease } = config.render.racers.pack;
    // At first, straight to the share: two sliding together share their smoke, one alone keeps all of it.
    const first = easeSmoke(new Map(), karts, 0.1, near, ease);
    expect(first.get(1)).toBeCloseTo(1 / Math.SQRT2, 9);
    expect(first.get(2)).toBeCloseTo(1 / Math.SQRT2, 9);
    expect(first.get(3)).toBe(1);
    // Apart again: eased back up, a tenth of a second's worth at a time.
    const apart = karts.map((k) => (k.key === 2 ? { ...k, position: { x: 200, y: 0, z: 0 } } : k));
    const next = easeSmoke(first, apart, 0.1, near, ease);
    expect(next.get(1)).toBeCloseTo(1 / Math.SQRT2 + 0.1 / ease, 9);
    expect(next.get(3)).toBe(1);
  });
});

describe('where each kart is drawn (M9.19)', () => {
  it('is by kart in field order, yours as you are drawn, the others as the network draws them, none for one faded out or not drawn', () => {
    const you = { x: 1, y: 2, z: 3 };
    expect(kartsDrawnAt([1, 3, 4, 6, 8], 1, you, [drawn(6, 40), drawn(1, 25), drawn(8, 5, { fade: 0 })])).toEqual([{ x: 25, y: 0.4, z: 0 }, you, null, { x: 40, y: 0.4, z: 0 }, null]);
    expect(kartsDrawnAt([1, 2], -1, null, [drawn(1, 3), drawn(2, 4)]).map((at) => at?.x)).toEqual([3, 4]);
  });
});

describe('how far each kart is from the camera (M9.11)', () => {
  const eye = { x: 0, y: 0.4, z: 0 };

  it('is by kart in field order, yours where it is drawn and the others where they are, one faded out or not drawn too far to hear', () => {
    const away = kartsAway(kartsDrawnAt([1, 3, 4, 6, 8], 1, { x: 0, y: 0.4, z: -12 }, [drawn(6, 40), drawn(1, 25), drawn(8, 5, { fade: 0 })]), eye);
    expect(away).toEqual([25, 12, Infinity, 40, Infinity]);
  });

  it('has no kart of yours while watching', () => {
    expect(kartsAway(kartsDrawnAt([1, 2], -1, null, [drawn(1, 3), drawn(2, 4)]), eye)).toEqual([3, 4]);
  });
});

describe('drawing your kart online (M8.7d)', () => {
  let rapier: Rapier;
  const made: Sim[] = [];
  beforeAll(async () => {
    rapier = await loadRapier();
  });
  afterEach(() => {
    for (const sim of made.splice(0)) sim.free();
  });
  const newSim = (): Sim => {
    const ground = flatGround();
    const sim = createSimOn(rapier, ground.course, config, ground.start);
    made.push(sim);
    return sim;
  };

  it('draws your kart between the session’s last two steps by its blend, keeps one state a step for the effects, and starts afresh where the kart is put back', () => {
    const sim = newSim();
    const drawing = createOnlineDrawing(30);
    expect(drawing.shown()).toBeNull();
    expect(drawing.moment()).toBeNull();
    const chase = config.camera.chase;
    let before = sim.state();
    sim.step(makeInput({ throttle: 1 }));
    let after = sim.state();
    drawing.frame(before, after, 0.5, 1 / 60, flat, chase);
    expect(drawing.moment()).toBeCloseTo(0.5, 9);
    expect(drawing.shown()!.position.z).toBeCloseTo((before.position.z + after.position.z) / 2, 9);
    expect(drawing.recent().map((s) => s.step)).toEqual([1]);
    expect(drawing.view()).not.toBeNull();
    // Several steps in one frame: only the newest is seen, and kept once however many frames show it.
    for (let k = 0; k < 4; k++) {
      before = after;
      sim.step(makeInput({ throttle: 1 }));
      after = sim.state();
    }
    drawing.frame(before, after, 1, 1 / 60, flat, chase);
    drawing.frame(before, after, 1, 1 / 60, flat, chase);
    expect(drawing.recent().map((s) => s.step)).toEqual([1, 5]);
    expect(drawing.shown()).toBe(after);
    expect(drawing.moment()).toBe(5);
    // Put back: the trail starts again, and the kart is not drawn from where it was.
    const back = { ...after, step: 6, respawn: { ...after.respawn, respawns: after.respawn.respawns + 1 }, position: { x: 50, y: 0.4, z: 50 } };
    drawing.frame(after, back, 0.5, 1 / 60, flat, chase);
    expect(drawing.recent().map((s) => s.step)).toEqual([6]);
    expect(drawing.shown()!.position).toEqual(back.position);
    // Watching: no kart of yours, no chase camera of its own.
    drawing.frame(null, null, 0, 1 / 60, flat, chase);
    expect(drawing.shown()).toBeNull();
    expect(drawing.view()).toBeNull();
    expect(drawing.recent()).toEqual([]);
  });

  it('keeps another kart’s trail one record a step, at most as many as asked, and forgets a kart no longer drawn', () => {
    const drawing = createOnlineDrawing(3);
    for (const moment of [10.2, 10.7, 11.1, 12.5, 13.9, 14.0]) drawing.trail(drawn(3, moment), moment);
    const trail = drawing.trail(drawn(3, 14.5), 14.5);
    expect(trail.map((t) => t.step)).toEqual([12, 13, 14]);
    expect(trail.at(-1)!.kart.position.x).toBe(14.0);
    drawing.forget([2]);
    expect(drawing.trail(drawn(3, 20), 20).map((t) => t.step)).toEqual([20]);
  });
});
