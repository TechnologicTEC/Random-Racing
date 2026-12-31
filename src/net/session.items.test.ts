import { beforeAll, describe, expect, it } from 'vitest';
import { config } from '../config';
import { generateWorld, type WorldResult } from '../gen';
import { makeInput } from '../sim/input';
import { effectOf } from '../sim/items/rules';
import { EFFECT, itemNumber, type ItemKind, type KartItems } from '../sim/items/types';
import { loadRapier, type Rapier } from '../sim/physics/rapier';
import { OnlineHarness, type OnlinePlayer, type OnlinePlayerSpec } from '../testing/fakeRelay';
import type { KartRecord } from './types';

/**
 * Items in an online race (M9.10), a few seconds of it a test, through the fake relay on seed 7. Karts are parked on the
 * grid unless they must be on their way: an item put in a hand (`give`), and its button pressed. Whole races are in
 * `session.items.race.test.ts` and `session.items.host.test.ts`.
 */
let rapier: Rapier;
let world: WorldResult;
beforeAll(async () => {
  rapier = await loadRapier();
  world = generateWorld(7, config);
}, 60_000);

const { stepsPerSecond } = config.sim;
const { items } = config;
const PARKED: OnlinePlayerSpec[] = [
  { name: 'Ana', conditions: { delay: 40, jitter: 10, offset: 900 }, standIn: false },
  { name: 'Ben', conditions: { delay: 60, jitter: 20, offset: -4000.5 }, standIn: false },
  { name: 'Cat', conditions: { delay: 50, jitter: 10, offset: 33_000 }, standIn: false },
  { name: 'Dan', conditions: { delay: 80, jitter: 20, offset: 7 }, standIn: false },
];
const room = (specs: OnlinePlayerSpec[], race: { racers?: number; items?: boolean; seed?: number } = {}): OnlineHarness =>
  new OnlineHarness(rapier, world, config, specs, { racers: 0, items: true, ...race });

/**
 * Puts an item in the hand of a player's own kart, on their own computer alone: from a box at `at`, long enough ago to
 * have landed when not given (M9.14: a box's item rolls first).
 */
const give = (h: OnlineHarness, p: OnlinePlayer, item: ItemKind, at = h.now() - items.roll * 1000): void =>
  p.link.give([{ type: 'take', slot: p.slot, time: at, item: itemNumber(item), id: 60_000, along: 0, off: 0, other: 0 }]);
/** The same for one that has just used another: ready at once, as a Parrot brings it from a kart whose hand is empty. */
const bring = (h: OnlineHarness, p: OnlinePlayer, item: ItemKind, from: OnlinePlayer): void =>
  p.link.give([{ type: 'rob', slot: from.slot, time: h.now(), item: itemNumber(item), id: 60_000, along: 0, off: 0, other: p.slot }]);
/** A player's button pressed for a moment. */
const press = (h: OnlineHarness, p: OnlinePlayer): void => {
  const before = p.input;
  p.input = makeInput({ item: true });
  h.frame();
  h.frame();
  p.input = before;
};
/** Seaweed of nobody's making laid under a kart, on the computers given: it is hit on the next step of the one that drives it. */
const weedUnder = (h: OnlineHarness, on: readonly OnlinePlayer[], driver: OnlinePlayer, slot: number, owner: number, id: number): void => {
  const { along, off } = driver.session!.itemKarts()[driver.session!.kartOf(slot)]!;
  for (const p of on) p.link.give([{ type: 'use', slot: owner, time: h.now() - 2000, item: itemNumber('seaweed'), id, along, off, other: 0 }]);
};
/** A slot's kart as one player's computer has its items. */
const itemsOf = (p: OnlinePlayer, slot: number): KartItems => p.session!.items()!.karts[p.session!.kartOf(slot)]!;
const pastGo = (h: OnlineHarness, ms: number): void => h.until(() => h.now() > h.players[0]!.race!.startAt + ms, 20_000);
/** Who starts right behind whom, in one lane: the front row and the one behind it share their middle lanes. */
const behindEachOther = (h: OnlineHarness): { front: OnlinePlayer; back: OnlinePlayer; others: OnlinePlayer[] } => {
  const at = (place: number): OnlinePlayer => h.players.find((p) => p.race!.grid[p.slot - 1] === place)!;
  return { front: at(0), back: at(3), others: [at(1), at(2)] };
};
/** Every running computer with the same things on the road and the same stamps on every kart, but for when it took what a test put in its hand and could use it. */
const same = (h: OnlineHarness): void => {
  const [first, ...rest] = h.players.filter((p) => p.running).map((p) => {
    const state = p.session!.items()!;
    return { boxes: state.boxes, things: state.things, karts: state.karts.map((kart) => ({ ...kart, tookAt: 0, readyAt: 0, pressed: false })) };
  });
  for (const other of rest) expect(other).toEqual(first);
};

describe('items in an online race (M9.10)', () => {
  it('has none, and sends none, in a race the host chose without them, whatever is pressed', () => {
    const h = room(PARKED.slice(0, 2), { items: false });
    pastGo(h, 200);
    give(h, h.players[0]!, 'gust');
    press(h, h.players[0]!);
    h.wait(500);
    for (const p of h.players) {
      expect(p.session!.items()).toBeNull();
      expect(p.session!.itemRules).toBeNull();
    }
    expect(h.relay.events).toEqual([]);
    expect(h.relay.relayed.every((r) => r.records.every((record) => record.item === 0 && record.effect === 0))).toBe(true);
    h.free();
  }, 60_000);

  it("deals alike everywhere, steps by the shared clock, and finds a kart by its room slot", () => {
    const h = room(PARKED.slice(0, 2), { racers: 2 });
    pastGo(h, 500);
    const [ana, ben] = h.players as [OnlinePlayer, OnlinePlayer];
    expect(ana.session!.itemRules!.seed).toBe(ben.session!.itemRules!.seed);
    expect(ana.session!.itemRules!.seed).toBe(ana.race!.startAt);
    for (const p of h.players) {
      const s = p.session!;
      const zero = p.race!.startAt - config.sim.race.countdown * 1000;
      expect(Math.abs(s.items()!.clock - ((s.now(p.link.localNow()) - zero) * stepsPerSecond) / 1000)).toBeLessThan(1.01);
      expect(s.slots.map((slot) => s.kartOf(slot))).toEqual([0, 1, 2, 3]);
      expect(s.kartOf(8)).toBe(-1);
      expect(s.itemKarts()).toHaveLength(4);
    }
    h.free();
  }, 60_000);

  it('shows a hit everywhere: a Coconut rolled at the kart in front hits it on its own computer, and every other hears', () => {
    const h = room(PARKED);
    const { front, back } = behindEachOther(h);
    pastGo(h, 200);
    give(h, back, 'coconut');
    h.wait(300);
    // No news of that box went out: the others have what it holds from its record.
    for (const p of h.players) expect(itemsOf(p, back.slot).held, p.name).toBe('coconut');
    expect(h.players.find((p) => p !== back)!.session!.kartsToDraw(h.players.find((p) => p !== back)!.link.localNow()).find((kart) => kart.slot === back.slot)!.item).toBe(itemNumber('coconut'));
    press(h, back);
    h.wait(700);
    for (const p of h.players) {
      expect(itemsOf(p, back.slot), p.name).toMatchObject({ held: null, used: 'coconut' });
      expect(itemsOf(p, front.slot).hitAt, p.name).toBeGreaterThan(0);
      expect(p.session!.items()!.things, p.name).toEqual([]);
    }
    same(h);
    // Told once by each computer: the use by the one, the hit by the other, each with the slots of both.
    const told = h.relay.events.flatMap((e) => e.events.map((event) => ({ from: e.from, ...event })));
    expect(told).toEqual([
      expect.objectContaining({ from: back.name, type: 'use', slot: back.slot, other: 0 }),
      expect.objectContaining({ from: front.name, type: 'hit', slot: front.slot, other: back.slot }),
    ]);
    // At most one message of events with each message of karts.
    expect(h.relay.events).toHaveLength(2);
    // And its record says so too, for a computer that missed the news.
    const records = h.relay.relayed.flatMap((r) => r.records.filter((record) => record.slot === front.slot));
    expect(records.some((record) => record.effect === EFFECT.spun)).toBe(true);
    h.free();
  }, 60_000);

  it("lets a Gull fly on when its target's page is closed, gone everywhere when its time is up; the next flies to the next kart ahead", () => {
    const h = room([PARKED[0]!, PARKED[1]!, { ...PARKED[2]!, standIn: true }, { ...PARKED[3]!, standIn: 'easy' }]);
    const [ana, ben, cat, dan] = h.players as [OnlinePlayer, OnlinePlayer, OnlinePlayer, OnlinePlayer];
    // Until Cat is second, well ahead of the two parked, with Dan the leader or the other way about.
    pastGo(h, 5500);
    const ahead = ana.session!.places();
    const [near, far] = ahead[ana.session!.kartOf(3)]! > ahead[ana.session!.kartOf(4)]! ? [cat, dan] : [dan, cat];
    const [shooter, other] = ahead[0]! < ahead[1]! ? [ana, ben] : [ben, ana];
    give(h, shooter, 'gull');
    h.frame();
    press(h, shooter);
    const gull = shooter.session!.items()!.things[0]!;
    expect(gull).toMatchObject({ kind: 'gull', target: shooter.session!.kartOf(near.slot) });
    h.wait(200);
    h.throwAway(near);
    h.wait(300);
    // Gone from the race at once for the others, not after five seconds of silence.
    for (const p of [ana, ben, far]) {
      expect(p.session!.itemKarts().map((kart) => kart.gone === true), p.name).toEqual([1, 2, 3, 4].map((slot) => slot === near.slot));
      expect(p.session!.items()!.things, p.name).toContainEqual(gull);
    }
    bring(h, shooter, 'gull', other);
    h.frame();
    press(h, shooter);
    expect(shooter.session!.items()!.things.at(-1)).toMatchObject({ kind: 'gull', target: shooter.session!.kartOf(far.slot) });
    h.wait((items.gull.time + 0.5) * 1000);
    for (const p of [ana, ben, far]) {
      expect(p.session!.items()!.things.filter((thing) => thing.kind === 'gull'), p.name).toEqual([]);
      expect(itemsOf(p, near.slot).hitAt, p.name).toBe(-1);
    }
    expect(itemsOf(other, shooter.slot)).toMatchObject({ held: null, used: 'gull' });
    // Back with its token, it counts again.
    const back = h.join({ ...PARKED[near.slot - 1]!, standIn: true }, near.link.token!);
    h.players[near.slot - 1] = back;
    h.wait(1500);
    for (const p of [ana, ben, far]) expect(p.session!.itemKarts().every((kart) => kart.gone !== true), p.name).toBe(true);
    h.free();
  }, 120_000);

  it("the host's tab hidden with Coconuts in flight: its own still hits the kart it was rolled at, one that rolled through its kart meanwhile does not, and all agree", () => {
    // Each of the front pair is the host in turn: hidden with its Coconut on the way, and hidden as one comes for it.
    for (const hostIn of ['back', 'front'] as const) {
      let h = room(PARKED);
      for (let seed = 12; behindEachOther(h)[hostIn].slot !== 1; seed++) {
        h.free();
        h = room(PARKED, { seed });
      }
      const { front, back, others } = behindEachOther(h);
      const host = h.players[0]!;
      pastGo(h, 200);
      give(h, back, 'coconut');
      h.frame();
      press(h, back);
      const [coconut] = back.session!.items()!.things;
      expect(coconut, hostIn).toMatchObject({ kind: 'coconut' });
      // The use is on its way, the Coconut too: it needs about 0.1 s to the kart in front.
      h.until(() => h.relay.events.length > 0 || host !== back, 200);
      host.running = false;
      h.wait(3000);
      expect(h.relay.room().host, hostIn).not.toBe(1);
      host.running = true;
      h.wait(1000);
      expect(host.session!.host, hostIn).toBe(false);
      const hits = h.relay.events.flatMap((e) => e.events.filter((event) => event.type === 'hit'));
      if (hostIn === 'back') expect(hits).toEqual([expect.objectContaining({ slot: front.slot, other: back.slot })]);
      else expect(hits).toEqual([]);
      h.wait((items.coconut.time - 3) * 1000);
      for (const p of [front, back, ...others]) expect(p.session!.items()!.things, `${hostIn} ${p.name}`).toEqual([]);
      same(h);
      h.free();
    }
  }, 180_000);

  it('a page reloaded has its item back and what acted on it, for its time from then, and is passed over by hits while it passes through the others', () => {
    const h = room(PARKED.slice(0, 2));
    const [ana, ben] = h.players as [OnlinePlayer, OnlinePlayer];
    pastGo(h, 3000);
    give(h, ben, 'bubble');
    h.frame();
    press(h, ben);
    give(h, ben, 'gale', h.now());
    h.wait(200);
    const token = h.throwAway(ben);
    h.wait(1000);
    const back = h.join(PARKED[1]!, token);
    h.players[1] = back;
    back.ready = false;
    h.wait(1500);
    back.ready = true;
    h.frame();
    h.frame();
    const session = back.session!;
    const { clock } = session.items()!;
    const mine = itemsOf(back, 2);
    expect(mine).toMatchObject({ held: 'gale', usedAt: -1 });
    expect(effectOf(mine, clock, session.itemRules!)).toBe(EFFECT.bubble);
    expect(mine.bubbleUntil).toBeGreaterThan(clock + items.bubble.time * stepsPerSecond - 5);
    // Taken when its last record said so, about 2.5 s ago: not at the start of the race.
    expect(mine.tookAt).toBeGreaterThan(clock - 4 * stepsPerSecond);
    // It passes through the others for 1.5 s, and nothing meets it then.
    const away = (): boolean => session.itemKarts()[session.kartOf(2)]!.away;
    expect(away()).toBe(true);
    h.wait(config.racers.passThrough * 1000 - 100);
    expect(away()).toBe(true);
    h.wait(200);
    expect(away()).toBe(false);
    // The others have it as gone meanwhile and back again, its item from its record.
    expect(itemsOf(ana, 2).held).toBe('gale');
    expect(ana.session!.itemKarts()[1]!.gone).not.toBe(true);
    h.free();
  }, 120_000);

  it('news lost while cut off mends itself: what a kart holds is right again once its records come through', () => {
    const h = room(PARKED.slice(0, 3));
    const [ana, ben, cat] = h.players as [OnlinePlayer, OnlinePlayer, OnlinePlayer];
    pastGo(h, 200);
    give(h, cat, 'seaweed');
    give(h, ana, 'bubble');
    h.wait(300);
    expect([itemsOf(ben, 1).held, itemsOf(ben, 3).held]).toEqual(['bubble', 'seaweed']);
    ben.link.cut();
    h.wait(200);
    press(h, cat);
    press(h, ana);
    give(h, ana, 'gull', h.now());
    h.wait(1000);
    expect([itemsOf(ben, 1).held, itemsOf(ben, 3).held]).toEqual(['bubble', 'seaweed']);
    ben.link.reconnect();
    h.wait(600);
    expect([itemsOf(ben, 1).held, itemsOf(ben, 3).held]).toEqual(['gull', null]);
    // What the others did meanwhile he missed, and it rights itself when the Seaweed's time is up: he has none of it, they do.
    expect(ana.session!.items()!.things).toEqual(cat.session!.items()!.things);
    expect([ana, ben].map((p) => p.session!.items()!.things.length)).toEqual([1, 0]);
    h.free();
  }, 60_000);

  it.each([true, false])('tells what happened while it was cut off once it is back, whether the link noticed (%s): its hit clears the road and its Seaweed is there for all', (noticed) => {
    const h = room(PARKED.slice(0, 3));
    const [ana, ben, cat] = h.players as [OnlinePlayer, OnlinePlayer, OnlinePlayer];
    pastGo(h, 2500);
    give(h, cat, 'seaweed');
    give(h, ana, 'gull', h.now());
    h.wait(300);
    cat.link.cut(noticed);
    h.wait(100);
    weedUnder(h, h.players, cat, 3, 1, 77);
    h.frame();
    press(h, cat);
    h.wait(1200);
    press(h, cat);
    h.wait(1000);
    // Hit first, then its own Seaweed dropped once it could: nobody else knows of either.
    expect(itemsOf(cat, 3).hitAt).toBeGreaterThan(0);
    expect(cat.session!.items()!.things.map((thing) => cat.session!.slots[thing.owner])).toEqual([3]);
    for (const p of [ana, ben]) expect(p.session!.items()!.things.map((thing) => p.session!.slots[thing.owner]), p.name).toEqual([1]);
    cat.link.reconnect();
    h.wait(600);
    same(h);
    expect(ana.session!.items()!.things).toEqual([expect.objectContaining({ kind: 'seaweed', owner: 2 })]);
    expect(itemsOf(ana, 3).hitAt).toBeGreaterThan(0);
    // Each told once, in order, and none again later.
    h.wait(1000);
    expect(h.relay.events.flatMap((e) => e.events.map((event) => [e.from, event.type]))).toEqual([['Cat', 'hit'], ['Cat', 'use']]);
    h.free();
  }, 60_000);

  it('counts news told twice once: a line that breaks just after it carried some does not bring a spent thing back', () => {
    const h = room(PARKED.slice(0, 2));
    const [ana, ben] = h.players as [OnlinePlayer, OnlinePlayer];
    pastGo(h, 200);
    give(h, ben, 'seaweed');
    h.wait(200);
    press(h, ben);
    // Taken by the server, its answer not yet back.
    h.until(() => h.relay.events.length > 0, 500);
    ben.link.cut();
    h.wait(200);
    const [weed] = ana.session!.items()!.things;
    expect(weed).toMatchObject({ kind: 'seaweed', owner: 1 });
    // Ana drives over it, as she tells everyone (given here), and Ben has used something else since.
    ana.link.give([{ type: 'block', slot: 1, time: h.now(), item: itemNumber('seaweed'), id: weed!.id, along: 0, off: 0, other: 2 }]);
    ana.link.give([{ type: 'use', slot: 2, time: h.now(), item: itemNumber('gust'), id: 0, along: 0, off: 0, other: 0 }]);
    h.wait(100);
    expect(ana.session!.items()!.things).toEqual([]);
    ben.link.reconnect();
    h.wait(600);
    expect(h.relay.events.filter((e) => e.from === 'Ben').length).toBeGreaterThan(1);
    expect(ana.session!.items()!.things).toEqual([]);
    h.free();
  }, 60_000);

  it('sends a long backlog no faster than the server takes it, and none too old to be taken', () => {
    const h = room(PARKED.slice(0, 2));
    const [ana, ben] = h.players as [OnlinePlayer, OnlinePlayer];
    pastGo(h, 200);
    ben.link.cut();
    give(h, ben, 'bubble');
    h.frame();
    press(h, ben);
    const old = itemsOf(ben, 2).usedAt;
    h.wait(8000);
    const used: number[] = [];
    for (let k = 0; k < 45; k++) {
      bring(h, ben, 'gust', ana);
      h.frame();
      press(h, ben);
      used.push(itemsOf(ben, 2).usedAt);
    }
    expect(new Set(used).size).toBe(45);
    ben.link.reconnect();
    h.wait(3000);
    const zero = ana.race!.startAt - config.sim.race.countdown * 1000;
    const told = h.relay.events.flatMap((e) => e.events.map((event) => Math.round(((event.time - zero) * stepsPerSecond) / 1000)));
    expect(told).toEqual(used);
    expect(told).not.toContain(old);
    expect(h.relay.closes.map((c) => c.why)).toEqual(['closed']);
    expect(itemsOf(ana, 2).usedAt).toBe(used.at(-1));
    h.free();
  }, 60_000);

  it("a host whose tab is hidden with a racer's news unsent forgets it, and keeps what it had told: all have the same", () => {
    const h = room(PARKED.slice(0, 2), { racers: 2 });
    const [ana, ben] = h.players as [OnlinePlayer, OnlinePlayer];
    pastGo(h, 2500);
    const [first, second] = ana.race!.racers as [number, number];
    weedUnder(h, h.players, ana, first, 2, 71);
    h.wait(400);
    for (const p of h.players) expect(itemsOf(p, first).hitAt, p.name).toBeGreaterThan(0);
    // The other one hit on a step that sends nothing, the last before the tab is hidden.
    h.until(() => ana.session!.items()!.clock % config.online.sendEvery === 0, 200);
    weedUnder(h, h.players, ana, second, 2, 72);
    h.frame();
    expect(itemsOf(ana, second).hitAt).toBe(ana.session!.items()!.clock);
    expect(ana.session!.items()!.things).toEqual([]);
    ana.running = false;
    h.wait(2600);
    expect(ben.session!.host).toBe(true);
    ana.running = true;
    h.wait(300);
    expect(ana.session!.host).toBe(false);
    expect(itemsOf(ana, second).hitAt).toBe(-1);
    expect(itemsOf(ana, first).hitAt).toBeGreaterThan(0);
    expect(ana.session!.items()!.things.map((thing) => thing.id)).toEqual([72]);
    same(h);
    h.free();
  }, 60_000);

  it.each([true, false])("a host cut off for some seconds (noticed: %s) forgets what it decided for the racers meanwhile, and tells what happened to its own kart", (noticed) => {
    const h = room(PARKED.slice(0, 2), { racers: 1 });
    const [ana, ben] = h.players as [OnlinePlayer, OnlinePlayer];
    pastGo(h, 2200);
    const [racer] = ana.race!.racers as [number];
    give(h, ana, 'seaweed');
    h.wait(200);
    ana.link.cut(noticed);
    h.wait(100);
    weedUnder(h, h.players, ana, racer, 2, 73);
    press(h, ana);
    h.wait(300);
    expect(itemsOf(ana, racer).hitAt).toBeGreaterThan(0);
    h.wait(2000);
    expect(ben.session!.host).toBe(true);
    ana.link.reconnect();
    h.wait(600);
    expect(ana.session!.host).toBe(false);
    expect(itemsOf(ana, racer).hitAt).toBe(-1);
    expect(ana.session!.items()!.things.map((thing) => ana.session!.slots[thing.owner])).toEqual([2, 1]);
    same(h);
    h.free();
  }, 60_000);

  it('a player away too long, now watching: its kart takes and tells nothing', () => {
    const h = room(PARKED.slice(0, 2));
    const [, ben] = h.players as [OnlinePlayer, OnlinePlayer];
    pastGo(h, 200);
    ben.link.cut();
    ben.running = false;
    h.wait((config.online.fadeAfter + config.online.rejoinWithin + 1) * 1000);
    ben.link.reconnect();
    h.wait(500);
    ben.running = true;
    h.frame();
    expect(ben.session!.left).toBe(true);
    const own = ben.session!.itemKarts()[1]!;
    expect(own.gone).toBe(true);
    give(h, ben, 'gust');
    press(h, ben);
    h.wait(200);
    expect(itemsOf(ben, 2).usedAt).toBe(-1);
    expect(h.relay.events).toEqual([]);
    h.free();
  }, 120_000);

  it('sends a kart with what it holds and what acts on it, to be drawn by', () => {
    const h = room(PARKED.slice(0, 2));
    const [ana, ben] = h.players as [OnlinePlayer, OnlinePlayer];
    pastGo(h, 200);
    give(h, ben, 'bubble');
    h.frame();
    press(h, ben);
    give(h, ben, 'gull', h.now());
    h.wait(500);
    const record: KartRecord = h.relay.relayed.filter((r) => r.from === 'Ben').at(-1)!.records[0]!;
    expect(record).toMatchObject({ item: itemNumber('gull'), effect: EFFECT.bubble });
    expect(ana.session!.kartsToDraw(ana.link.localNow())).toEqual([expect.objectContaining({ slot: 2, item: itemNumber('gull'), effect: EFFECT.bubble })]);
    h.free();
  }, 60_000);

  it('says how far behind the race each kart is drawn, in steps: karts driven here not at all, the others as their connections ask (M9.11)', () => {
    const h = room(PARKED.slice(0, 3), { racers: 1 });
    const [ana, ben] = h.players as [OnlinePlayer, OnlinePlayer, OnlinePlayer];
    pastGo(h, 1000);
    const { drawBehind, drawBehindMax } = config.online;
    const behindOf = (p: OnlinePlayer): number[] => {
      p.session!.kartsToDraw(p.link.localNow());
      return p.session!.behind();
    };
    // Ana hosts: her own kart and the racer (the last slot) are driven on her computer.
    const [host, guest] = [behindOf(ana), behindOf(ben)];
    expect(ana.session!.driven()).toEqual([true, false, false, true]);
    expect([host[0], host[3], guest[1]]).toEqual([0, 0, 0]);
    for (const steps of [host[1]!, host[2]!, guest[0]!, guest[2]!, guest[3]!]) {
      expect(steps).toBeGreaterThanOrEqual(drawBehind * stepsPerSecond);
      expect(steps).toBeLessThanOrEqual(drawBehindMax * stepsPerSecond);
    }
    h.free();
  }, 60_000);
});
