import { beforeAll, describe, expect, it } from 'vitest';
import { config } from '../config';
import { generateWorld, type WorldResult } from '../gen';
import { loadRapier, type Rapier } from '../sim/physics/rapier';
import { OnlineHarness, watchItems, type OnlinePlayer } from '../testing/fakeRelay';
import type { EventRecord } from './types';

/** A whole online race with items (M9.10) over rough links: the host's computer stops on lap 2, and later another's page is reloaded. Seed 7. */
let rapier: Rapier;
let world: WorldResult;
beforeAll(async () => {
  rapier = await loadRapier();
  world = generateWorld(7, config);
}, 60_000);

describe('an online race with items whose host stops, and one page of which is reloaded (M9.10)', () => {
  it('carries on: the new host runs the racers with their items, the reloaded page races on with its own, and all see the same', () => {
    const catConditions = { delay: 90, jitter: 30, loss: 0.03, offset: 77_000 };
    const h = new OnlineHarness(
      rapier,
      world,
      config,
      [
        { name: 'Ana', conditions: { delay: 50, jitter: 20, offset: 1000 } },
        { name: 'Ben', conditions: { delay: 80, jitter: 30, loss: 0.03, offset: -500 } },
        { name: 'Cat', conditions: catConditions },
      ],
      { racers: 5, items: true },
    );
    const [ana, ben, cat] = h.players as [OnlinePlayer, OnlinePlayer, OnlinePlayer];
    const race = ana.race!;
    const watch = watchItems(h, config);
    const told = (from: string, since: number): EventRecord[] => h.relay.events.filter((e) => e.from === from && e.at >= since).flatMap((e) => [...e.events]);

    h.until(() => h.laps(ana) >= 1, 120_000, watch.look);
    h.wait(2000, watch.look);
    ana.running = false;
    const stoppedAt = h.now();
    h.until(() => ben.session!.host, 5000, watch.look);
    const takenAt = h.now();
    expect(takenAt - stoppedAt).toBeLessThanOrEqual(3000);
    h.wait(15_000, watch.look);
    // The racers go on taking boxes and using what they take, told by the new host.
    const byBen = told('Ben', takenAt).filter((event) => race.racers.includes(event.slot));
    expect(byBen.filter((event) => event.type === 'take').length).toBeGreaterThan(0);
    expect(byBen.filter((event) => event.type === 'use').length).toBeGreaterThan(0);
    // The two still racing have had the same all along, boxes, hands, stamps and things on the road.
    expect(watch.quiet()).toBeGreaterThan(10);
    expect(watch.disagreed()).toEqual([]);
    expect(watch.seen(cat, h.now() - 1000)).toEqual(watch.seen(ben, h.now() - 1000));

    // Cat's page is thrown away and opened again, about 3 s in all.
    const token = h.throwAway(cat);
    h.wait(1500, watch.look);
    const back = h.join({ name: 'Cat', conditions: catConditions }, token);
    h.players[2] = back;
    back.ready = false;
    h.wait(1500, watch.look);
    back.ready = true;
    h.frame();
    const backAt = h.now();
    expect(back.session!.yours).toBe(2);
    expect(back.session!.items()!.karts[2]!.held).toBe(ben.session!.items()!.karts[2]!.held);
    h.until(() => h.resultsEverywhere(), 200_000, watch.look);

    const results = h.relay.results!;
    expect(results).not.toBeNull();
    const line = (slot: number) => results.find((one) => one.slot === slot)!;
    expect(line(1).left).toBe(true);
    for (const slot of [2, 3]) expect(line(slot), `slot ${slot}`).toMatchObject({ left: false, total: expect.any(Number) });
    for (const p of [ben, back]) expect(p.session!.results).toEqual(results);
    // Cat's kart takes and uses items again, and from soon after she is back both see the same.
    const byCat = told('Cat', backAt);
    expect(byCat.some((event) => event.type === 'take')).toBe(true);
    expect(byCat.some((event) => event.type === 'use')).toBe(true);
    const since = backAt + 1000;
    const until = h.relay.resultsAt! - 1000;
    expect(watch.seen(ben, until, since).length).toBeGreaterThan(10);
    expect(watch.seen(back, until, since)).toEqual(watch.seen(ben, until, since));

    // Nothing is used twice, whoever runs the kart: every use has its own box taken before it.
    for (const slot of [...race.players, ...race.racers]) {
      let hands = 0;
      for (const event of h.relay.events.flatMap((e) => e.events.filter((one) => one.slot === slot))) {
        if (event.type === 'take') hands++;
        if (event.type === 'use') hands--;
        expect(hands, `slot ${slot} at ${event.time - race.startAt} ms`).toBeGreaterThanOrEqual(0);
        expect(hands, `slot ${slot} at ${event.time - race.startAt} ms`).toBeLessThanOrEqual(1);
      }
    }
    // Closed by the server: the stopped host's connection, once it had left.
    expect(h.relay.closes.map((c) => [c.name, c.why])).toEqual([['Ana', 'closed']]);
    h.free();
  }, 600_000);
});
