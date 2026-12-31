import { beforeAll, describe, expect, it } from 'vitest';
import { config } from '../config';
import { generateWorld, type WorldResult } from '../gen';
import { makeInput } from '../sim/input';
import { itemNumber, type ItemKind, type KartItems } from '../sim/items/types';
import { loadRapier, type Rapier } from '../sim/physics/rapier';
import { OnlineHarness, type OnlinePlayer, type OnlinePlayerSpec } from '../testing/fakeRelay';
import type { EventRecord } from './types';

/**
 * The ten items between computers (M9.17), through the fake relay on seed 7: three players, parked on the grid, and five
 * racers driving off. Of a Parrot, the robber's computer sends the `use` and the robbed kart's answers `rob` or `block`;
 * whatever drops out meanwhile, every computer comes to the same items, with none doubled, none lost and no hand stuck.
 * A Conch and a Wave hit karts of three computers, each once.
 */
let rapier: Rapier;
let world: WorldResult;
beforeAll(async () => {
  rapier = await loadRapier();
  world = generateWorld(7, config);
}, 60_000);

const { stepsPerSecond } = config.sim;
const { items } = config;
const FLIGHT = items.parrot.time * 1000;
const SPECS: OnlinePlayerSpec[] = [
  { name: 'Ana', conditions: { delay: 40, jitter: 10, offset: 900 }, standIn: false },
  { name: 'Ben', conditions: { delay: 100, jitter: 20, offset: -4000.5 }, standIn: false },
  { name: 'Cat', conditions: { delay: 60, jitter: 10, offset: 33_000 }, standIn: false },
];

const running = (h: OnlineHarness): OnlinePlayer[] => h.players.filter((p) => p.running && p.session);
/**
 * Puts an item in a kart's hand on every computer at once, as news would: `ready`, as a Parrot brings it (from the kart
 * itself, so no other is touched), or from a box, still to roll: dated a moment ahead, so no record already sent is newer.
 */
const given = (h: OnlineHarness, slot: number, item: ItemKind, how: 'ready' | 'rolling' = 'ready'): void => {
  const news = { slot, time: h.now() + (how === 'ready' ? 0 : 50), item: itemNumber(item), id: 60_000, along: 0, off: 0 };
  for (const p of running(h)) p.link.give([how === 'ready' ? { type: 'rob', other: slot, ...news } : { type: 'take', other: 0, ...news }]);
};
const press = (h: OnlineHarness, p: OnlinePlayer): void => {
  p.input = makeInput({ item: true });
  h.frame();
  h.frame();
  p.input = makeInput({});
};
const itemsOf = (p: OnlinePlayer, slot: number): KartItems => p.session!.items()!.karts[p.session!.kartOf(slot)]!;
/** All a computer has of the race's items, but for the buttons. */
const allOf = (p: OnlinePlayer) => {
  const { boxes, karts, things } = p.session!.items()!;
  return { boxes, things, karts: karts.map((kart) => ({ ...kart, pressed: false })) };
};
/** A few moments for what is on its way to come in, then the same everywhere: boxes, hands, every stamp and thing. */
const same = (h: OnlineHarness): void => {
  const texts = (): string[] => running(h).map((p) => JSON.stringify(allOf(p)));
  h.until(() => new Set(texts()).size === 1, 1500);
  const [first, ...rest] = running(h);
  for (const p of rest) expect(allOf(p), `${p.name} as ${first!.name}`).toEqual(allOf(first!));
};
/** What each running computer has a kart holding. */
const hands = (h: OnlineHarness, slot: number): (ItemKind | null)[] => running(h).map((p) => itemsOf(p, slot).held);
const everywhere = (h: OnlineHarness, item: ItemKind | null): (ItemKind | null)[] => running(h).map(() => item);
const told = (h: OnlineHarness, type: EventRecord['type'], slot: number): EventRecord[] => h.relay.events.flatMap((e) => e.events.filter((event) => event.type === type && event.slot === slot));
const parrots = (h: OnlineHarness): number[] => running(h).map((p) => p.session!.items()!.things.filter((thing) => thing.kind === 'parrot').length);

/**
 * The race under way with every racer past the three parked, by place: `victim` is the next one ahead of `robber`,
 * `third` the first of the three. `host` picks who of them has the racers, `third` when not given.
 */
function parked(host: 'robber' | 'victim' | 'third' = 'third'): { h: OnlineHarness; robber: OnlinePlayer; victim: OnlinePlayer; third: OnlinePlayer } {
  for (let seed = 11; ; seed++) {
    const h = new OnlineHarness(rapier, world, config, SPECS, { racers: 5, items: true, seed });
    // The grid is drawn by the relay's seed, and none of the three moves: the further back, the later the place.
    const { grid } = h.players[0]!.race!;
    const [third, victim, robber] = [...h.players].sort((a, b) => grid[a.slot - 1]! - grid[b.slot - 1]!) as [OnlinePlayer, OnlinePlayer, OnlinePlayer];
    if ({ robber, victim, third }[host].slot === 1) {
      h.until(() => h.now() > h.players[0]!.race!.startAt + 2500, 20_000);
      return { h, robber, victim, third };
    }
    h.free();
  }
}

/** The robber's Parrot let go at a victim holding `loot`. */
const letGo = (h: OnlineHarness, robber: OnlinePlayer, victimSlot: number, loot: ItemKind): void => {
  given(h, victimSlot, loot);
  given(h, robber.slot, 'parrot');
  h.frame();
  press(h, robber);
  expect(robber.session!.items()!.things.filter((thing) => thing.kind === 'parrot')).toEqual([expect.objectContaining({ owner: robber.session!.kartOf(robber.slot), target: robber.session!.kartOf(victimSlot) })]);
};

describe('a Parrot between computers (M9.17)', () => {
  it.each(['gull', 'parrot'] as const)("brings a %s from another player's kart: gone there and here in the robber's hand, ready at once, the same on every computer", (loot) => {
    const { h, robber, victim } = parked();
    letGo(h, robber, victim.slot, loot);
    h.until(() => itemsOf(robber, robber.slot).held !== null, FLIGHT + 1000);
    // Decided where the robbed kart is driven, and here one way there and back later than its own flight at most.
    const [rob] = told(h, 'rob', victim.slot);
    expect(rob).toMatchObject({ item: itemNumber(loot), other: robber.slot });
    expect(h.now() - rob!.time).toBeLessThanOrEqual(300);
    // The robber's records said "empty" until just now: no computer that has shown it with the item takes it away for that.
    const shown = new Set<string>();
    for (let k = 0; k < 60; k++) {
      for (const p of running(h)) {
        const [theirs, mine] = [itemsOf(p, victim.slot).held, itemsOf(p, robber.slot).held];
        if (shown.has(p.name)) expect([theirs, mine], `${p.name} ${k}`).toEqual([null, loot]);
        if (mine !== null) shown.add(p.name);
      }
      h.frame();
    }
    expect(shown.size).toBe(3);
    same(h);
    const { tookAt, readyAt } = itemsOf(robber, robber.slot);
    expect([readyAt, itemsOf(victim, victim.slot).robbedAt]).toEqual([tookAt, tookAt]);
    expect(told(h, 'rob', victim.slot)).toHaveLength(1);
    // Used without a roll, once somebody holds something a Parrot could take.
    given(h, victim.slot, 'bubble', 'rolling');
    h.wait(items.roll * 1000 + 100);
    press(h, robber);
    h.wait(300);
    expect(told(h, 'use', robber.slot).map((event) => event.item)).toEqual([itemNumber('parrot'), itemNumber(loot)]);
    same(h);
    h.free();
  }, 60_000);

  it('finds nothing where the item was used as it arrived: used once, brought to nobody', () => {
    const { h, robber, victim } = parked();
    letGo(h, robber, victim.slot, 'bubble');
    const { bornAt } = robber.session!.items()!.things.find((thing) => thing.kind === 'parrot')!;
    // Pressed so that it goes down on the very step the Parrot is there, or the one before.
    h.until(() => victim.session!.items()!.clock >= bornAt + items.parrot.time * stepsPerSecond - 2, 2000);
    press(h, victim);
    h.wait(300);
    expect(told(h, 'use', victim.slot)).toHaveLength(1);
    expect(told(h, 'rob', victim.slot)).toEqual([]);
    expect(told(h, 'block', victim.slot)).toHaveLength(1);
    expect([hands(h, victim.slot), hands(h, robber.slot)]).toEqual([everywhere(h, null), everywhere(h, null)]);
    expect(parrots(h)).toEqual([0, 0, 0]);
    same(h);
    h.free();
  }, 60_000);

  it("robs the host's racers, and is let go by them, the same everywhere", () => {
    const { h, robber, third: host } = parked();
    // The last of the five, next ahead of the three with nothing in their hands.
    const byPlace = [...host.race!.racers].sort((a, b) => host.session!.places()[host.session!.kartOf(b)]! - host.session!.places()[host.session!.kartOf(a)]!);
    const last = byPlace[0]!;
    // Just landed: a Normal racer waits 1.5 s at least, and the Parrot flies for one.
    letGo(h, robber, last, 'gull');
    h.wait(FLIGHT + 400);
    expect(told(h, 'rob', last)).toEqual([expect.objectContaining({ item: itemNumber('gull'), other: robber.slot })]);
    expect([hands(h, last), hands(h, robber.slot)]).toEqual([everywhere(h, null), everywhere(h, 'gull')]);
    same(h);
    // The leader robs behind it: the player's Gull is all there is to take, or what a racer has taken since.
    const leader = byPlace.at(-1)!;
    if (itemsOf(host, leader).held === null) given(h, leader, 'parrot');
    h.until(() => told(h, 'use', leader).some((event) => event.item === itemNumber('parrot')), 8000);
    const use = told(h, 'use', leader).find((event) => event.item === itemNumber('parrot'))!;
    h.wait(FLIGHT + 400);
    const answer = h.relay.events.flatMap((e) => e.events).find((event) => (event.type === 'rob' || event.type === 'block') && event.other === leader && event.id === use.id)!;
    expect(answer).toMatchObject({ type: 'rob', slot: use.other });
    for (const p of running(h)) expect(itemsOf(p, use.other).robbedAt, p.name).toBeGreaterThan(0);
    same(h);
    h.free();
  }, 60_000);

  it('leaves the item where it is when the robber has dropped out; one that drops out after takes it along', () => {
    const { h, robber, victim } = parked();
    letGo(h, robber, victim.slot, 'gull');
    h.wait(300);
    h.throwAway(robber);
    h.wait(FLIGHT);
    expect(told(h, 'block', victim.slot)).toHaveLength(1);
    expect(hands(h, victim.slot)).toEqual(everywhere(h, 'gull'));
    expect(parrots(h)).toEqual([0, 0]);
    same(h);
    h.free();
  }, 60_000);

  it("gives a robbed item to a robber whose page was reloaded as it was told, once it is back; the robbed kart keeps none", () => {
    const { h, robber, victim } = parked();
    letGo(h, robber, victim.slot, 'gull');
    // Told, and not yet there.
    h.until(() => told(h, 'rob', victim.slot).length > 0, 2000);
    expect(itemsOf(robber, robber.slot).held).toBeNull();
    const token = h.throwAway(robber);
    h.wait(1000);
    const back = h.join({ ...SPECS[robber.slot - 1]!, standIn: false }, token);
    h.players[robber.slot - 1] = back;
    back.ready = false;
    h.wait(1500);
    back.ready = true;
    h.wait(1000);
    expect([hands(h, victim.slot), hands(h, robber.slot)]).toEqual([everywhere(h, null), everywhere(h, 'gull')]);
    const stamps = running(h).map((p) => [itemsOf(p, robber.slot).tookAt, itemsOf(p, robber.slot).readyAt]);
    expect(stamps).toEqual(stamps.map(() => stamps[0]));
    // Told no more once it holds it, and usable.
    const times = told(h, 'rob', victim.slot).length;
    h.wait(1500);
    expect(told(h, 'rob', victim.slot)).toHaveLength(times);
    press(h, back);
    h.wait(300);
    expect(told(h, 'use', robber.slot).map((event) => event.item)).toEqual([itemNumber('parrot'), itemNumber('gull')]);
    expect(hands(h, robber.slot)).toEqual(everywhere(h, null));
    h.free();
  }, 60_000);

  it("lets a robbed kart whose page is closed keep its item, reloaded or not, and the robber's hand is free again when the Parrot's time is up", () => {
    const { h, robber, victim } = parked();
    letGo(h, robber, victim.slot, 'gull');
    h.wait(300);
    const token = h.throwAway(victim);
    h.wait(1000);
    const back = h.join({ ...SPECS[victim.slot - 1]!, standIn: false }, token);
    h.players[victim.slot - 1] = back;
    back.ready = false;
    h.wait(1500);
    back.ready = true;
    h.wait(1000);
    expect(parrots(h)).toEqual([0, 0, 0]);
    expect(told(h, 'rob', victim.slot)).toEqual([]);
    expect([hands(h, victim.slot), hands(h, robber.slot)]).toEqual([everywhere(h, 'gull'), everywhere(h, null)]);
    // The next one takes it as ever.
    given(h, robber.slot, 'parrot', 'rolling');
    h.wait(items.roll * 1000 + 100);
    press(h, robber);
    h.wait(FLIGHT + 500);
    expect([hands(h, victim.slot), hands(h, robber.slot)]).toEqual([everywhere(h, null), everywhere(h, 'gull')]);
    h.free();
  }, 60_000);

  it("is answered by the new host when the old one stops with a Parrot on its way to a racer", () => {
    const { h, robber, third: host } = parked('third');
    const racer = [...host.race!.racers].sort((a, b) => host.session!.places()[host.session!.kartOf(b)]! - host.session!.places()[host.session!.kartOf(a)]!)[0]!;
    // Stopped first, so the next host takes over while the Parrot flies or waits for word.
    given(h, racer, 'gull', 'rolling');
    h.wait(600);
    host.running = false;
    h.wait(items.roll * 1000 - 400);
    given(h, robber.slot, 'parrot');
    h.frame();
    press(h, robber);
    h.wait(FLIGHT + 1000);
    const next = running(h).find((p) => p.session!.host)!;
    expect(next).toBeDefined();
    const answer = h.relay.events.find((e) => e.events.some((event) => event.type === 'rob' && event.slot === racer));
    expect(answer?.from).toBe(next.name);
    expect([hands(h, racer), hands(h, robber.slot)]).toEqual([everywhere(h, null), everywhere(h, 'gull')]);
    same(h);
    // The old host back: the same there too.
    host.running = true;
    h.wait(1500);
    expect(host.session!.host).toBe(false);
    expect([hands(h, racer), hands(h, robber.slot)]).toEqual([everywhere(h, null), everywhere(h, 'gull')]);
    h.free();
  }, 60_000);

  it("brings a racer its item though its host stops with the Parrot out: the next host's racer has it", () => {
    const { h, robber: player, third: host } = parked('third');
    given(h, player.slot, 'gull');
    const racer = [...host.race!.racers].sort((a, b) => host.session!.places()[host.session!.kartOf(a)]! - host.session!.places()[host.session!.kartOf(b)]!)[0]!;
    given(h, racer, 'parrot');
    h.until(() => told(h, 'use', racer).length > 0, 8000);
    expect(told(h, 'use', racer)[0]).toMatchObject({ item: itemNumber('parrot') });
    const target = told(h, 'use', racer)[0]!.other;
    expect(target).toBe(player.slot);
    host.running = false;
    h.until(() => running(h).some((p) => p.session!.host), 4000);
    h.wait(300);
    expect(told(h, 'rob', player.slot)).toHaveLength(1);
    expect(hands(h, player.slot)).toEqual(everywhere(h, null));
    // It has it, or has used it by now: once.
    const next = running(h).find((p) => p.session!.host)!;
    h.until(() => told(h, 'use', racer).length > 1, 20_000);
    expect(told(h, 'use', racer).map((event) => event.item)).toEqual([itemNumber('parrot'), itemNumber('gull')]);
    expect(itemsOf(next, racer).usedAt).toBeGreaterThan(itemsOf(next, player.slot).robbedAt);
    same(h);
    h.free();
  }, 60_000);

  it.each([1500, 4000])('brings a robber cut off for %i ms what was taken for it meanwhile', (ms) => {
    const { h, robber, victim } = parked();
    letGo(h, robber, victim.slot, 'gull');
    h.wait(FLIGHT - 200);
    robber.link.cut();
    h.wait(ms);
    expect(itemsOf(robber, robber.slot).held).toBeNull();
    expect(told(h, 'rob', victim.slot).length).toBeGreaterThan(0);
    robber.link.reconnect();
    h.wait(1500);
    expect([hands(h, victim.slot), hands(h, robber.slot)]).toEqual([everywhere(h, null), everywhere(h, 'gull')]);
    const stamps = running(h).map((p) => [itemsOf(p, robber.slot).tookAt, itemsOf(p, robber.slot).readyAt, itemsOf(p, robber.slot).usedAt]);
    expect(stamps).toEqual(stamps.map(() => stamps[0]));
    // And no more is said of it.
    const times = told(h, 'rob', victim.slot).length;
    h.wait(1500);
    expect(told(h, 'rob', victim.slot)).toHaveLength(times);
    h.free();
  }, 60_000);

  it('does not tell a robbery again to a robber that has used what it was brought', () => {
    const { h, robber, victim } = parked();
    letGo(h, robber, victim.slot, 'gull');
    h.until(() => itemsOf(robber, robber.slot).held === 'gull', 2000);
    press(h, robber);
    h.wait(3000);
    expect(told(h, 'rob', victim.slot)).toHaveLength(1);
    expect(hands(h, robber.slot)).toEqual(everywhere(h, null));
    h.free();
  }, 60_000);

  it.each([true, false])('tells of a robbery once a cut line is back (noticed: %s): the robber has it then, and until then nobody has it twice', (noticed) => {
    const { h, robber, victim } = parked();
    letGo(h, robber, victim.slot, 'gull');
    h.wait(400);
    victim.link.cut(noticed);
    h.wait(3000);
    // Robbed where it is driven; the others know nothing of it, the Parrot's time is up and the robber's hand free.
    expect(itemsOf(victim, victim.slot)).toMatchObject({ held: null, robbedAt: expect.any(Number) });
    expect(itemsOf(robber, robber.slot).held).toBeNull();
    expect(itemsOf(robber, victim.slot).held).toBe('gull');
    victim.link.reconnect();
    h.wait(1000);
    expect([hands(h, victim.slot), hands(h, robber.slot)]).toEqual([everywhere(h, null), everywhere(h, 'gull')]);
    same(h);
    h.free();
  }, 60_000);

  it('goes back on a robbery nobody could be told of in time: the robbed kart has its item again, everywhere', () => {
    const { h, robber, victim } = parked();
    letGo(h, robber, victim.slot, 'gull');
    h.wait(400);
    victim.link.cut();
    h.wait(12_000);
    expect(itemsOf(victim, victim.slot).held).toBeNull();
    victim.link.reconnect();
    h.wait(1000);
    expect([hands(h, victim.slot), hands(h, robber.slot)]).toEqual([everywhere(h, 'gull'), everywhere(h, null)]);
    expect(told(h, 'rob', victim.slot)).toEqual([]);
    h.free();
  }, 60_000);

  it('is right again for one who was cut off through all of it: both hands by the records of their karts', () => {
    const { h, robber, victim, third } = parked('victim');
    letGo(h, robber, victim.slot, 'gull');
    h.wait(300);
    third.link.cut();
    h.wait(2500);
    expect([itemsOf(third, victim.slot).held, itemsOf(third, robber.slot).held]).toEqual(['gull', null]);
    third.link.reconnect();
    h.wait(700);
    expect([hands(h, victim.slot), hands(h, robber.slot)]).toEqual([everywhere(h, null), everywhere(h, 'gull')]);
    // Known from its record alone, so it counts as landed.
    const known = itemsOf(third, robber.slot);
    expect(known.readyAt).toBe(known.tookAt);
    // The robber uses it: all agree again.
    press(h, robber);
    h.wait(500);
    expect(hands(h, robber.slot)).toEqual(everywhere(h, null));
    h.free();
  }, 60_000);
});

describe('a Conch and a Wave among karts of three computers (M9.17)', () => {
  /** All eight still on the grid, just off: a player in `slot` of it (from 0, the front), and another one of the three. */
  const onGrid = (slot: number): { h: OnlineHarness; at: OnlinePlayer; shielded: number } => {
    for (let seed = 11; ; seed++) {
      const h = new OnlineHarness(rapier, world, config, SPECS, { racers: 5, items: true, seed });
      const at = h.players.find((p) => p.race!.grid[p.slot - 1] === slot);
      if (at) {
        h.until(() => h.now() > at.race!.startAt + 300, 20_000);
        return { h, at, shielded: h.players.find((p) => p !== at)!.slot };
      }
      h.free();
    }
  };
  /** A Bubble round a kart, on every computer. */
  const bubble = (h: OnlineHarness, slot: number): void => {
    for (const p of h.players) p.link.give([{ type: 'use', slot, time: h.now() - 500, item: itemNumber('bubble'), id: 0, along: 0, off: 0, other: 0 }]);
  };
  const metBy = (h: OnlineHarness, owner: number, item: ItemKind): [string, number][] =>
    h.relay.events.flatMap((e) => e.events.filter((event) => (event.type === 'hit' || event.type === 'pop') && event.other === owner && event.item === itemNumber(item)).map((event): [string, number] => [event.type, event.slot]));

  it('hits everyone in the crowd with one Conch once, whoever drives them, takes a Bubble, and clears what is on the road', () => {
    const { h, at: middle, shielded } = onGrid(3);
    const others = h.players[0]!.session!.slots.filter((slot) => slot !== middle.slot);
    const karts = middle.session!.itemKarts();
    const mine = karts[middle.session!.kartOf(middle.slot)]!;
    for (const kart of karts) expect(Math.hypot(kart.metres - mine.metres, kart.off - mine.off)).toBeLessThan(items.conch.radius);
    bubble(h, shielded);
    given(h, middle.slot, 'conch');
    // Things in the bmiddle but in nobody's way, of three owners; a Coconut and a Gull on their way to the one with the horn.
    const { along, off } = mine;
    const aside = off > 0 ? off - 8 : off + 8;
    const lay = (item: ItemKind, slot: number, id: number, ago: number, from: number, across: number, other = 0): void => {
      for (const p of h.players) p.link.give([{ type: 'use', slot, time: h.now() - ago, item: itemNumber(item), id, along: from, off: across, other }]);
    };
    lay('seaweed', shielded, 901, 1500, along - 5, aside);
    lay('seaweed', others[0]!, 902, 1500, along - 7, aside);
    lay('coconut', others[1]!, 903, 0, along - 30, off);
    lay('gull', others[2]!, 904, 0, along - 35, off, middle.slot);
    h.frame();
    press(h, middle);
    h.wait(1200);
    // Each once: a hit, or for the one in it its Bubble alone.
    expect(metBy(h, middle.slot, 'conch').sort((a, b) => a[1] - b[1])).toEqual(others.map((slot) => [slot === shielded ? 'pop' : 'hit', slot]));
    const cleared = told(h, 'block', middle.slot).map((event) => event.id);
    expect(cleared.sort()).toEqual([901, 902, 903, 904]);
    for (const p of running(h)) {
      expect(p.session!.items()!.things, p.name).toEqual([]);
      expect(itemsOf(p, middle.slot).hitAt, p.name).toBe(-1);
      expect(itemsOf(p, shielded).hitAt, p.name).toBe(-1);
    }
    same(h);
    h.free();
  }, 60_000);

  it('hits every kart a Wave rolls over once, whoever drives it, takes a Bubble, and rolls on', () => {
    const { h, at: last, shielded } = onGrid(7);
    bubble(h, shielded);
    given(h, last.slot, 'wave');
    h.frame();
    const ahead = (): number[] => {
      const karts = last.session!.itemKarts();
      const mine = karts[last.session!.kartOf(last.slot)]!;
      return last.session!.slots.filter((_, k) => k !== last.session!.kartOf(last.slot) && karts[k]!.metres > mine.metres - items.wave.reach);
    };
    const reached = ahead();
    expect(reached).toContain(shielded);
    expect(reached.length).toBeGreaterThan(4);
    press(h, last);
    h.wait(1500);
    expect(metBy(h, last.slot, 'wave').sort((a, b) => a[1] - b[1])).toEqual(reached.map((slot) => [slot === shielded ? 'pop' : 'hit', slot]));
    // Still rolling, on every computer.
    for (const p of running(h)) expect(p.session!.items()!.things, p.name).toContainEqual(expect.objectContaining({ kind: 'wave', owner: p.session!.kartOf(last.slot) }));
    same(h);
    h.wait((items.wave.time - 1) * 1000);
    expect(metBy(h, last.slot, 'wave')).toHaveLength(reached.length);
    for (const p of running(h)) expect(p.session!.items()!.things.filter((thing) => thing.kind === 'wave'), p.name).toEqual([]);
    same(h);
    h.free();
  }, 60_000);
});

describe('a new host and what its racers have in their hands (M9.17)', () => {
  it("waits for a racer's item that was rolling when the old host stopped, and uses it once it has landed", () => {
    const { h, third: host } = parked();
    const racer = host.race!.racers[0]!;
    host.running = false;
    h.wait(1000);
    // From a box a moment before the next host takes over: a Gale, used the moment a racer may.
    given(h, racer, 'gale', 'rolling');
    h.until(() => running(h).some((p) => p.session!.host), 4000);
    const next = running(h).find((p) => p.session!.host)!;
    const { readyAt, tookAt } = itemsOf(next, racer);
    expect(readyAt).toBe(tookAt + items.roll * stepsPerSecond);
    expect(next.session!.items()!.clock).toBeLessThan(readyAt);
    h.until(() => told(h, 'use', racer).length > 0, 20_000);
    expect(told(h, 'use', racer).map((event) => event.item)).toEqual([itemNumber('gale')]);
    expect(itemsOf(next, racer).usedAt).toBeGreaterThanOrEqual(readyAt);
    same(h);
    h.free();
  }, 60_000);

  it('goes on with a racer that holds a Parrot: let go once there is somebody to rob, and brought home', () => {
    const { h, robber: player, third: host } = parked();
    const places = host.session!.places();
    const leader = [...host.race!.racers].sort((a, b) => places[host.session!.kartOf(a)]! - places[host.session!.kartOf(b)]!)[0]!;
    // Nobody has anything for it to take.
    given(h, leader, 'parrot');
    h.wait(300);
    host.running = false;
    h.until(() => running(h).some((p) => p.session!.host), 4000);
    expect(hands(h, leader)).toEqual(everywhere(h, 'parrot'));
    given(h, player.slot, 'seaweed');
    h.until(() => told(h, 'use', leader).length > 0, 20_000);
    const [use] = told(h, 'use', leader);
    expect(use!.item).toBe(itemNumber('parrot'));
    h.wait(FLIGHT + 400);
    const robbed = h.relay.events.flatMap((e) => e.events).filter((event) => event.type === 'rob' && event.other === leader);
    expect(robbed).toEqual([expect.objectContaining({ slot: use!.other, id: use!.id })]);
    same(h);
    h.free();
  }, 60_000);
});
