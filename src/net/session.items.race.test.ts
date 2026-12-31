import { beforeAll, describe, expect, it } from 'vitest';
import { config } from '../config';
import { generateWorld, type WorldResult } from '../gen';
import { loadRapier, type Rapier } from '../sim/physics/rapier';
import { OnlineHarness, watchItems } from '../testing/fakeRelay';

/** A whole online race with items (M9.10): 3 players and 5 racers on seed 7, each 100 ms from the server, one race for every check. */
let rapier: Rapier;
let world: WorldResult;
beforeAll(async () => {
  rapier = await loadRapier();
  world = generateWorld(7, config);
}, 60_000);

describe('an online race with items of 3 players and 5 racers on seed 7 (M9.10)', () => {
  it('ends with the same hits and boxes on every computer; a hit shows everywhere within 0.3 s; bandwidth', () => {
    const h = new OnlineHarness(
      rapier,
      world,
      config,
      [
        { name: 'Ana', conditions: { delay: 100, offset: 4000 } },
        { name: 'Ben', conditions: { delay: 100, offset: -7300.5 } },
        { name: 'Cat', conditions: { delay: 100, offset: 123_456.7 } },
      ],
      // A race with a robbery and more hits than most (M9.17).
      { racers: 5, items: true, seed: 15 },
    );
    const { startAt } = h.players[0]!.race!;
    const watch = watchItems(h, config);
    const before = h.players.map((p) => p.link.received);
    h.until(() => h.resultsEverywhere(), 260_000, watch.look);
    const results = h.relay.results!;
    expect(results).not.toBeNull();
    // The race is over once every player is in, so a racer still on its way then (M9.14's items spread them) has no time.
    const { players } = h.players[0]!.race!;
    const unfinished = results.filter((line) => line.total === null).map((line) => line.slot);
    expect(results.filter((line) => line.left)).toEqual([]);
    expect(unfinished.filter((slot) => players.includes(slot))).toEqual([]);
    expect(results.slice(results.length - unfinished.length).map((line) => line.slot)).toEqual(unfinished);
    console.log(`M9.17 in when the race was over: ${results.length - unfinished.length} of ${results.length}`);
    for (const p of h.players) expect(p.session!.results).toEqual(results);
    // Nobody sent too much: no connection was closed.
    expect(h.relay.closes).toEqual([]);

    // The race's last moment is left out: once the results are out, the server passes nothing on.
    const until = h.relay.resultsAt! - 500;
    const [ana, ben, cat] = h.players.map((p) => watch.seen(p, until));
    expect(ana!.length).toBeGreaterThan(40);
    expect(ana!.filter((one) => one.startsWith('hit')).length).toBeGreaterThan(5);
    expect(ana!.filter((one) => one.startsWith('robbed')).length).toBeGreaterThan(0);
    expect(ben).toEqual(ana);
    expect(cat).toEqual(ana);
    // Whenever nothing has changed on any computer for 0.5 s, all have the same: boxes, hands, stamps and things on the road.
    expect(watch.quiet()).toBeGreaterThan(20);
    expect(watch.disagreed()).toEqual([]);

    // How soon after it happened a hit shows on the last computer to hear.
    const late = watch.hitDelays(until);
    console.log(`M9.17 a hit shows everywhere after (ms), of ${late.length} hits: median ${late[Math.floor(late.length / 2)]!.toFixed(0)}, longest ${late.at(-1)!.toFixed(0)}`);
    expect(late.at(-1)!).toBeLessThanOrEqual(300);

    const seconds = (h.relay.resultsAt! - startAt) / 1000;
    const rate = (key: 'bytes' | 'kartBytes' | 'eventBytes'): string => h.players.map((p, i) => ((p.link.received[key] - before[i]![key]) / seconds).toFixed(0)).join(', ');
    const messages = h.relay.events.length / seconds;
    console.log(`M9.17 bandwidth, bytes received a second (host, Ben, Cat): ${rate('bytes')}, karts ${rate('kartBytes')}, events ${rate('eventBytes')}; ${messages.toFixed(2)} event messages a second sent by all`);
    for (const [i, p] of h.players.entries()) expect((p.link.received.bytes - before[i]!.bytes) / seconds).toBeLessThan(12_000);
    // Never more messages of events than of karts.
    for (const p of h.players) {
      const from = (list: readonly { from: string }[]): number => list.filter((one) => one.from === p.name).length;
      expect(from(h.relay.events)).toBeLessThan(from(h.relay.relayed) / 5);
    }
    h.free();
  }, 600_000);
});
