import { beforeAll, describe, expect, it } from 'vitest';
import { config } from '../config';
import { generateWorld, type WorldResult } from '../gen';
import type { Skill } from '../sim/bot/racer';
import { gridPoses } from '../sim/grid';
import { NEUTRAL_INPUT } from '../sim/input';
import { loadRapier, type Rapier } from '../sim/physics/rapier';
import { createFakeRelay, type FakeLink, type FakeRelay, type LinkConditions } from '../testing/fakeRelay';
import { createClock } from './clock';
import { createSession, type Session } from './session';
import type { Clock, KartRecord, RaceView, ResultLine, RoomView } from './types';

/**
 * One computer's side of an online race (M8.6a), tested through the fake relay: `room.ts` run in memory as the server
 * runs it, every game's messages delayed, jittered and sometimes held back for a resend, each game on its own clock.
 * Seed 7, every kart driven by a stand-in racer unless parked.
 */
let rapier: Rapier;
let world: WorldResult;
let lapLength: number;
beforeAll(async () => {
  rapier = await loadRapier();
  world = generateWorld(7, config);
  lapLength = world.track.candidates[world.track.winnerIndex]!.line.length;
}, 60_000);

const FRAME = 1000 / 60;
const STEP_MS = 1000 / config.sim.stepsPerSecond;

/** One person at their own computer. */
interface Player {
  name: string;
  link: FakeLink;
  clock: Clock;
  conditions: LinkConditions;
  standIn: boolean | Skill;
  /** The race as `go` (or a welcome back mid-race) gave it. */
  race: RaceView | null;
  rejoin: KartRecord | undefined;
  /** The slot the room gave, and who it says is host. */
  slot: number;
  hostSlot: number | null;
  session: Session | null;
  /** Whether the page is drawing frames: false while stopped, hidden or thrown away. */
  running: boolean;
  /** Whether a session may be made for it now (a reloaded page waits while it builds the island). */
  ready: boolean;
}

interface Spec {
  name: string;
  conditions: LinkConditions;
  standIn?: boolean | Skill;
}

/** A room of players at their computers, one race set going, and frames of 1/60 s for every page drawing. */
class Harness {
  readonly relay: FakeRelay;
  readonly players: Player[] = [];
  private frames = 0;

  constructor(specs: Spec[], racers: number) {
    this.relay = createFakeRelay(config, { seed: 11 });
    // One after another, so the slots follow the order they join in.
    for (const spec of specs) {
      this.players.push(this.join(spec));
      this.wait(300);
    }
    this.wait(1000);
    this.players.forEach((p, i) => expect(p.slot).toBe(i + 1));
    const host = this.players[0]!;
    host.link.send({ type: 'settings', settings: { seed: 7, version: 1, racers, skill: 'normal', items: true } });
    for (const p of this.players) p.link.send({ type: 'loaded', seed: 7, version: 1, lapLength });
    host.link.send({ type: 'start' });
    while (this.players.some((p) => !p.session)) this.frame();
  }

  now(): number {
    return this.relay.now();
  }

  /** Links a computer to the room; with a token, the same page come back. */
  join(spec: Spec, token?: string): Player {
    const link = this.relay.connect(spec.name, spec.conditions, token);
    const p: Player = {
      name: spec.name,
      link,
      clock: createClock(),
      conditions: spec.conditions,
      standIn: spec.standIn ?? true,
      race: null,
      rejoin: undefined,
      slot: 0,
      hostSlot: null,
      session: null,
      running: true,
      ready: true,
    };
    const seeRoom = (room: RoomView) => (p.hostSlot = room.players.find((x) => x.host)?.slot ?? p.hostSlot);
    link.onMessage((message, at) => {
      if (message.type === 'pong') p.clock.addPong(message.t, message.server, at);
      else if (message.type === 'welcome') {
        p.slot = message.slot;
        seeRoom(message.room);
        if (message.room.phase === 'racing' && message.room.race) p.race = message.room.race;
        p.rejoin = message.rejoin;
      } else if (message.type === 'room') seeRoom(message.room);
      else if (message.type === 'host') p.hostSlot = message.slot;
      else if (message.type === 'go') p.race = message.race;
    });
    return p;
  }

  /** One frame: the network moves on 1/60 s, then every page drawing frames its race. */
  frame(): void {
    this.frames++;
    this.relay.runTo(this.frames * FRAME);
    for (const p of this.players) {
      if (!p.running) continue;
      if (!p.session && p.race && p.ready && p.slot > 0) {
        p.session = createSession(rapier, world, config, p.link, {
          slot: p.slot,
          host: p.hostSlot === p.slot,
          race: p.race,
          clock: p.clock,
          ...(p.rejoin ? { rejoin: p.rejoin } : {}),
          ...(p.standIn ? { standIn: p.standIn } : {}),
        });
      }
      p.session?.frame(p.link.localNow(), NEUTRAL_INPUT);
    }
  }

  /** Frames for `ms`, calling `each` after every frame. */
  wait(ms: number, each?: () => void): void {
    const until = this.now() + ms;
    while (this.now() < until) {
      this.frame();
      each?.();
    }
  }

  /** Frames until `done`, at most `limit` ms. */
  until(done: () => boolean, limit: number, each?: () => void): void {
    const end = this.now() + limit;
    while (!done() && this.now() < end) {
      this.frame();
      each?.();
    }
  }

  /** Every page has the server's results. */
  resultsEverywhere(): boolean {
    return this.relay.results !== null && this.players.filter((p) => p.running && p.session).every((p) => p.session!.results !== null);
  }

  /** The laps a player's own kart has finished, as its own session has it. */
  laps(p: Player): number {
    return p.session?.you()?.race?.laps.length ?? 0;
  }

  free(): void {
    for (const p of this.players) p.session?.free();
  }
}

/** The records the server took from one slot, in order. */
const recordsOf = (relay: FakeRelay, slot: number): { at: number; from: string; record: KartRecord }[] =>
  relay.relayed.flatMap((r) => r.records.filter((rec) => rec.slot === slot).map((record) => ({ at: r.at, from: r.from, record })));

/** A race's time from its first finished record: the finish lay within the 3 steps before it was taken. */
function finishCheck(relay: FakeRelay, race: RaceView, slot: number, line: ResultLine): void {
  const first = recordsOf(relay, slot).find((r) => r.record.race.phase === 'finished')!;
  expect(first).toBeDefined();
  expect(first.record.race.total).toBe(line.total);
  const crossed = race.startAt + line.total! * STEP_MS;
  expect(crossed).toBeLessThanOrEqual(first.record.time + 0.5);
  expect(crossed).toBeGreaterThan(first.record.time - config.online.sendEvery * STEP_MS - 0.5);
}

const length = (v: { x: number; y: number; z: number }) => Math.sqrt(v.x * v.x + v.y * v.y + v.z * v.z);

/** How far a kart's record lies beyond where its speed could have taken it from the one before (m); put-backs left out. */
function biggestJump(records: readonly KartRecord[]): number {
  let most = 0;
  for (let i = 1; i < records.length; i++) {
    const a = records[i - 1]!;
    const b = records[i]!;
    if (a.flags.respawning || (b.flags.passing && !a.flags.passing)) continue;
    const moved = length({ x: b.position.x - a.position.x, y: b.position.y - a.position.y, z: b.position.z - a.position.z });
    const could = (Math.max(length(a.velocity), length(b.velocity)) * (b.time - a.time)) / 1000;
    most = Math.max(most, moved - could);
  }
  return most;
}

/** The slots in place order, as a session shows them. */
const orderOf = (session: Session): string => {
  const places = session.places();
  return session.slots
    .map((slot, k) => ({ slot, place: places[k]! }))
    .sort((a, b) => a.place - b.place)
    .map((x) => x.slot)
    .join(',');
};

describe('an online race of 3 players and 5 racers on seed 7 (M8.6a)', () => {
  it('every kart finishes; every session ends with the server\'s results; the places agree after 0.5 s of quiet; about 10 KB/s received', () => {
    const h = new Harness(
      [
        { name: 'Ana', conditions: { delay: 40, jitter: 15, loss: 0.02, offset: 4000 } },
        { name: 'Ben', conditions: { delay: 90, jitter: 40, loss: 0.05, offset: -7300.5 } },
        { name: 'Cat', conditions: { delay: 150, jitter: 40, loss: 0.05, offset: 123_456.7 } },
      ],
      5,
    );
    const race = h.players[0]!.race!;
    expect(race.players).toEqual([1, 2, 3]);
    expect(race.racers).toEqual([4, 5, 6, 7, 8]);
    expect(h.players[0]!.session!.host).toBe(true);
    expect(h.players[1]!.session!.host).toBe(false);

    // Each session's places, sampled every 0.1 s, and when they last changed.
    const samples: { at: number; orders: string[]; quiet: boolean }[] = [];
    const changedAt = h.players.map(() => -Infinity);
    const last = h.players.map(() => '');
    let frames = 0;
    const bytesAtGo = h.players.map((p) => p.link.received.bytes);
    const goAt = race.startAt;
    let endAt = 0;
    h.until(
      () => h.resultsEverywhere(),
      260_000,
      () => {
        if (++frames % 6 !== 0 || h.now() < goAt) return;
        const orders = h.players.map((p) => orderOf(p.session!));
        orders.forEach((o, i) => {
          if (o !== last[i]) {
            last[i] = o;
            changedAt[i] = h.now();
          }
        });
        samples.push({ at: h.now(), orders, quiet: changedAt.every((t) => t <= h.now() - 500) });
        if (endAt === 0 && h.relay.results) endAt = h.now();
      },
    );
    const results = h.relay.results!;
    expect(results).not.toBeNull();
    expect(results).toHaveLength(8);
    // Every kart finishes, players and racers.
    expect(results.every((line) => line.total !== null && !line.left)).toBe(true);
    for (const p of h.players) expect(p.session!.results).toEqual(results);
    // Nobody sent too much: no connection was closed.
    expect(h.relay.closes).toEqual([]);
    // Times on the shared clock, from the shared start.
    for (const line of results) finishCheck(h.relay, race, line.slot, line);

    // Places: whenever no session's places have changed for 0.5 s, every session shows the same.
    const quiet = samples.filter((s) => s.quiet);
    expect(quiet.length).toBeGreaterThan(samples.length / 2);
    const disagree = quiet.filter((s) => s.orders.some((o) => o !== s.orders[0]));
    expect(disagree).toEqual([]);

    // Bandwidth: what each computer receives a second, from "go" to the results, with 8 karts.
    const seconds = ((endAt || h.now()) - goAt) / 1000;
    const perSecond = h.players.map((p, i) => (p.link.received.bytes - bytesAtGo[i]!) / seconds);
    console.log(`M8.6a bandwidth, bytes received a second (host, Ben, Cat): ${perSecond.map((b) => b.toFixed(0)).join(', ')}`);
    expect(Math.max(...perSecond)).toBeLessThan(12_000);
    expect(Math.max(...perSecond)).toBeGreaterThan(6_000);
    h.free();
  }, 400_000);
});

describe('a host stopped, and a player cut off for 20 s (M8.6a)', () => {
  it('within 3 s the next player runs the racers, which all finish without a jump over 1 m; the cut-off player comes back in their slot and finishes', () => {
    // The race ends once every player is in or has left (the room's rule), so Cat drives at Easy and comes in last: the
    // racers have finished by then.
    const h = new Harness(
      [
        { name: 'Ana', conditions: { delay: 50, jitter: 20, offset: 1000 } },
        { name: 'Ben', conditions: { delay: 80, jitter: 30, loss: 0.03, offset: -500 } },
        { name: 'Cat', conditions: { delay: 120, jitter: 30, offset: 77_000 }, standIn: 'easy' },
      ],
      5,
    );
    const [ana, ben, cat] = h.players as [Player, Player, Player];
    const race = ana.race!;
    // Cat's connection is cut 20 s after "go" for 20 s.
    h.until(() => h.now() > race.startAt + 20_000, 30_000);
    cat.link.cut();
    h.wait(20_000);
    cat.link.reconnect();
    h.until(() => cat.link.state === 'open', 2000);
    expect(cat.link.slot).toBe(3);
    // The host's page stops on lap 2 (a laptop asleep): no more frames, the connection left open.
    h.until(() => h.laps(ana) >= 1, 120_000);
    expect(h.laps(ana)).toBe(1);
    ana.running = false;
    const stoppedAt = h.now();
    h.until(() => recordsOf(h.relay, 4).some((r) => r.from === 'Ben'), 5000);
    const takenAt = recordsOf(h.relay, 4).find((r) => r.from === 'Ben')!.at;
    console.log(`M8.6a host stopped: Ben ran the racers ${((takenAt - stoppedAt) / 1000).toFixed(2)} s later`);
    expect(takenAt - stoppedAt).toBeLessThanOrEqual(3000);
    expect(ben.session!.host).toBe(true);
    for (const slot of race.racers) expect(recordsOf(h.relay, slot).some((r) => r.from === 'Ben')).toBe(true);

    h.until(() => h.resultsEverywhere(), 200_000);
    const results = h.relay.results!;
    expect(results).not.toBeNull();
    const line = (slot: number) => results.find((l) => l.slot === slot)!;
    expect(line(1).left).toBe(true);
    expect(line(2).total).not.toBeNull();
    expect(line(3)).toMatchObject({ left: false });
    expect(line(3).total).not.toBeNull();
    finishCheck(h.relay, race, 3, line(3));
    let biggest = 0;
    for (const slot of race.racers) {
      expect(line(slot).total).not.toBeNull();
      biggest = Math.max(biggest, biggestJump(recordsOf(h.relay, slot).map((r) => r.record)));
    }
    // At the handover: the new host's first record of each racer against where the racer stood meanwhile (the old host's
    // last record moved on for `online.aheadMax`, as every computer had it), less the 3 steps it drove before that record.
    let handover = 0;
    for (const slot of race.racers) {
      const all = recordsOf(h.relay, slot);
      const last = all.filter((r) => r.from === 'Ana').at(-1)!.record;
      const first = all.find((r) => r.from === 'Ben')!.record;
      const ahead = Math.min((first.time - last.time) / 1000, config.online.aheadMax);
      const stood = { x: last.position.x + last.velocity.x * ahead, y: last.position.y + last.velocity.y * ahead, z: last.position.z + last.velocity.z * ahead };
      const off = length({ x: first.position.x - stood.x, y: first.position.y - stood.y, z: first.position.z - stood.z });
      handover = Math.max(handover, off - (length(first.velocity) * config.online.sendEvery) / config.sim.stepsPerSecond);
    }
    console.log(`M8.6a host stopped: the biggest racer jump ${biggest.toFixed(3)} m; at the handover ${handover.toFixed(3)} m`);
    expect(biggest).toBeLessThanOrEqual(1);
    expect(handover).toBeLessThanOrEqual(1);
    for (const p of [ben, cat]) expect(p.session!.results).toEqual(results);
    // Closed by the server: Cat's old connection when she came back, and the stopped host's once it had left.
    expect(h.relay.closes.map((c) => [c.name, c.why])).toEqual([
      ['Cat', 'closed'],
      ['Ana', 'closed'],
    ]);
    h.free();
  }, 400_000);
});

describe('a page reloaded, a player parked and one cut off for 40 s (M8.6a)', () => {
  it('the reloaded page takes its kart back and finishes on the shared clock; the parked kart is placed by distance when the race ends 60 s after the first finish; the 40 s one has left', () => {
    const h = new Harness(
      [
        { name: 'Ana', conditions: { delay: 40, jitter: 10, offset: 300 } },
        { name: 'Ben', conditions: { delay: 70, jitter: 20, offset: -9000 } },
        { name: 'Cat', conditions: { delay: 60, jitter: 20, offset: 5 }, standIn: false },
        { name: 'Dan', conditions: { delay: 100, jitter: 30, offset: 42_000 } },
      ],
      4,
    );
    const [, ben, , dan] = h.players as [Player, Player, Player, Player];
    const race = h.players[0]!.race!;
    // Dan is cut off 15 s after "go", for 40 s.
    h.until(() => h.now() > race.startAt + 15_000, 30_000);
    dan.link.cut();
    const danCut = h.now();
    // Ben's page is thrown away on lap 2 and opened again 10 s later, with the token it kept.
    h.until(() => h.laps(ben) >= 1, 120_000);
    h.wait(1000);
    const token = ben.link.token!;
    ben.link.drop();
    ben.session!.free();
    ben.running = false;
    h.wait(10_000);
    const lastBefore = recordsOf(h.relay, 2).at(-1)!.record;
    const back = h.join(ben, token);
    h.players[1] = back;
    // The island takes a moment to build; the clock settles meanwhile.
    back.ready = false;
    h.wait(1500);
    expect(back.slot).toBe(2);
    expect(back.rejoin).toBeDefined();
    expect(back.rejoin!.race.laps).toBe(1);
    expect(back.rejoin!.position).toEqual(lastBefore.position);
    back.ready = true;
    h.frame();
    const taken = back.session!.you()!;
    expect(length({ x: taken.position.x - lastBefore.position.x, y: 0, z: taken.position.z - lastBefore.position.z })).toBeLessThan(0.5);
    expect(taken.race!.laps).toHaveLength(1);

    h.until(() => h.now() > danCut + 40_000, 60_000);
    dan.link.reconnect();
    h.until(() => dan.link.state === 'open', 2000);
    h.frame();
    expect(dan.session!.left).toBe(true);

    let firstFinish: number | null = null;
    h.until(
      () => h.resultsEverywhere(),
      300_000,
      () => {
        if (firstFinish === null && h.relay.room().endsAt !== null) firstFinish = h.now();
      },
    );
    const results = h.relay.results!;
    expect(results).not.toBeNull();
    const endsAt = h.relay.room().endsAt!;
    expect(firstFinish).not.toBeNull();
    // The race ended at its 60 s clock, not before.
    expect(h.relay.resultsAt!).toBeGreaterThanOrEqual(endsAt);
    expect(h.relay.resultsAt!).toBeLessThan(endsAt + 100);
    const line = (slot: number) => results.find((l) => l.slot === slot)!;
    // The reloaded kart finished, its time from the shared start.
    expect(line(2).total).not.toBeNull();
    finishCheck(h.relay, race, 2, line(2));
    // The parked kart: placed by distance, last, with no time.
    expect(line(3)).toMatchObject({ total: null, left: false });
    expect(results.at(-1)!.slot).toBe(3);
    // Cut off for 40 s: left.
    expect(line(4).left).toBe(true);
    for (const p of [h.players[0]!, back]) expect(p.session!.results).toEqual(results);
    h.free();
  }, 500_000);
});

describe('M8.7d fixes', () => {
  it("a late joiner given a racer's slot watches: it drives no kart and sends nothing, and the racer in its slot runs on as the host sends it", () => {
    // One player and 7 racers: every other slot is a racer's, so the room gives a late joiner one of them.
    const h = new Harness([{ name: 'Ana', conditions: { delay: 40, jitter: 10, offset: 800 } }], 7);
    const [ana] = h.players as [Player];
    const race = ana.race!;
    h.until(() => h.now() > race.startAt + 3000, 10_000);
    const wat = h.join({ name: 'Wat', conditions: { delay: 60, jitter: 10, offset: -2000 }, standIn: false });
    h.players.push(wat);
    h.until(() => wat.session !== null, 3000);
    expect(race.racers).toContain(wat.slot);
    const session = wat.session!;
    const k = session.slots.indexOf(wat.slot);
    expect(k).toBeGreaterThanOrEqual(0);
    const joinedAt = h.now();
    h.wait(4000);
    // Watching: no kart of its own, none driven here, nothing sent.
    expect(session.yours).toBe(-1);
    expect(session.you()).toBeNull();
    expect(session.driven().every((d) => !d)).toBe(true);
    expect(h.relay.relayed.filter((r) => r.from === 'Wat')).toEqual([]);
    expect(wat.link.received.kartBytes).toBeGreaterThan(0);
    // The racer in its slot is drawn where the host has it, not held on this computer.
    const drawn = session.kartsToDraw(wat.link.localNow()).find((kart) => kart.slot === wat.slot)!;
    expect(drawn).toBeDefined();
    const there = ana.session!.states()[ana.session!.slots.indexOf(wat.slot)]!.position;
    expect(length({ x: drawn.position.x - there.x, y: drawn.position.y - there.y, z: drawn.position.z - there.z })).toBeLessThan(8);
    const record = recordsOf(h.relay, wat.slot).at(-1)!;
    expect(record.from).toBe('Ana');
    expect(record.at).toBeGreaterThan(joinedAt + 3000);
    h.free();
  }, 120_000);

  it('after skips (a hidden tab) in the countdown and on lap 1, the lap and sector times count the skipped time, as the race total does', () => {
    // Ben, parked, is there for the server to pass Ana's records on to.
    const h = new Harness(
      [
        { name: 'Ana', conditions: { delay: 40, jitter: 10, offset: 600 } },
        { name: 'Ben', conditions: { delay: 50, jitter: 10, offset: -300 }, standIn: false },
      ],
      0,
    );
    const [ana] = h.players as [Player, Player];
    const race = ana.race!;
    const hide = (ms: number) => {
      ana.running = false;
      h.wait(ms);
      ana.running = true;
      h.frame();
    };
    // Hidden for 1 s in the countdown, and for 3 s on lap 1.
    h.until(() => h.now() > race.startAt - config.sim.race.countdown * 1000 + 500, 10_000);
    hide(1000);
    h.until(() => h.now() > race.startAt + 8000, 20_000);
    hide(3000);
    h.until(() => h.laps(ana) >= 1, 120_000);
    // The first record of lap 2 on its way to the server.
    h.wait(200);
    const session = ana.session!;
    const lap = session.you()!.race!;
    expect(lap.laps).toHaveLength(1);
    // Lap 1 on the shared clock, from "go": it ended within the 3 steps before the first record of lap 2.
    const first = recordsOf(h.relay, 1).find((r) => r.record.race.laps === 1)!.record;
    const crossed = race.startAt + lap.laps[0]! * STEP_MS;
    expect(crossed).toBeLessThanOrEqual(first.time + 0.5);
    expect(crossed).toBeGreaterThan(first.time - config.online.sendEvery * STEP_MS - 0.5);
    // Lap 2 began where lap 1 ended; its sectors add up to it, the last ending where lap 2 began.
    expect(lap.lapStart).toBeCloseTo(lap.laps[0]!, 6);
    expect(lap.splits.reduce((a, b) => a + b, 0)).toBeCloseTo(lap.laps[0]!, 6);
    expect(lap.sectorStart).toBeCloseTo(lap.laps[0]!, 6);
    // Hidden again for 2 s on lap 2: the lap's start stays put, and its time so far counts the 2 s.
    h.wait(1000);
    const timing = session.you()!.race!;
    const shown = timing.clock - timing.lapStart;
    const sectorShown = timing.clock - timing.sectorStart;
    hide(2000);
    const later = session.you()!.race!;
    expect(later.laps).toHaveLength(1);
    expect(later.lapStart).toBeCloseTo(lap.laps[0]!, 6);
    // The race card's lap timer (clock less lapStart) and the sector's ran on through the 2 s hidden.
    const hiddenSteps = 2000 / STEP_MS;
    expect(Math.abs(later.clock - later.lapStart - shown - hiddenSteps)).toBeLessThan(6);
    if (later.splits.length === timing.splits.length) expect(Math.abs(later.clock - later.sectorStart - sectorShown - hiddenSteps)).toBeLessThan(6);
    // Laps and sectors already finished stay as they were.
    expect(later.laps[0]).toBe(lap.laps[0]);
    expect(later.splits.slice(0, lap.splits.length)).toEqual(lap.splits);
    expect(Math.abs(later.clock - (session.now(ana.link.localNow()) - race.startAt) / STEP_MS)).toBeLessThan(2);
    h.free();
  }, 300_000);
});

describe('review cases (M8.6a)', () => {
  it("the host's tab hidden for 3 s and back: the racers stay with the new host and the old host's computer stops driving them; its kart was held and its race time ran on", () => {
    const h = new Harness(
      [
        { name: 'Ana', conditions: { delay: 50, jitter: 10, offset: 2500 } },
        { name: 'Ben', conditions: { delay: 60, jitter: 10, offset: -1200 } },
      ],
      2,
    );
    const [ana, ben] = h.players as [Player, Player];
    const race = ana.race!;
    const racerKarts = race.racers.map((slot) => ana.session!.slots.indexOf(slot));
    h.until(() => h.now() > race.startAt + 8000, 20_000);
    expect(ana.session!.host).toBe(true);
    const before = ana.session!.you()!;
    ana.running = false;
    h.wait(3000);
    ana.running = true;
    const backAt = h.now();
    h.frame();
    const after = ana.session!.you()!;
    // Held: at most the frame's 5 steps further on, and its race's clock run on by the 3 s.
    const moved = length({ x: after.position.x - before.position.x, y: after.position.y - before.position.y, z: after.position.z - before.position.z });
    expect(moved).toBeLessThan((length(before.velocity) * config.sim.maxStepsPerFrame) / config.sim.stepsPerSecond + 0.5);
    expect(Math.abs(after.race!.clock - before.race!.clock - 3000 / STEP_MS)).toBeLessThan(6);
    h.wait(5000);
    expect(h.relay.room().host).toBe(2);
    expect(ana.session!.host).toBe(false);
    expect(ben.session!.host).toBe(true);
    for (const k of racerKarts) {
      expect(ana.session!.driven()[k]).toBe(false);
      expect(ben.session!.driven()[k]).toBe(true);
    }
    // After it is back, the old host sends its own kart alone; the new host the racers.
    const fromAna = h.relay.relayed.filter((r) => r.from === 'Ana' && r.at > backAt + 500);
    expect(fromAna.length).toBeGreaterThan(50);
    expect(fromAna.every((r) => r.records.every((rec) => rec.slot === 1))).toBe(true);
    for (const slot of race.racers) expect(recordsOf(h.relay, slot).filter((r) => r.at > backAt + 500).every((r) => r.from === 'Ben')).toBe(true);
    // On the old host's computer the racers are where the new host sends them.
    for (const k of racerKarts) {
      const there = ben.session!.states()[k]!.position;
      const here = ana.session!.states()[k]!.position;
      expect(length({ x: there.x - here.x, y: there.y - here.y, z: there.z - here.z })).toBeLessThan(8);
    }
    h.free();
  }, 120_000);

  it('a page reloaded during the countdown, before any kart record: put back on its grid place, and away at "go" on the shared clock', () => {
    const h = new Harness(
      [
        { name: 'Ana', conditions: { delay: 50, jitter: 10, offset: 0 } },
        { name: 'Ben', conditions: { delay: 60, jitter: 10, offset: 31_000 } },
      ],
      1,
    );
    const ben = h.players[1]!;
    const race = ben.race!;
    // "Go" is sent a second before the countdown begins: thrown away then, the server has no record of the kart.
    const countdownFrom = race.startAt - config.sim.race.countdown * 1000;
    expect(h.now()).toBeLessThan(countdownFrom - 500);
    const token = ben.link.token!;
    ben.link.drop();
    ben.session!.free();
    ben.running = false;
    h.wait(300);
    const back = h.join({ name: 'Ben', conditions: ben.conditions }, token);
    h.players[1] = back;
    back.ready = false;
    h.until(() => h.now() > countdownFrom + 1000, 5000);
    expect(back.race).not.toBeNull();
    expect(back.rejoin).toBeUndefined();
    back.ready = true;
    h.frame();
    const session = back.session!;
    const kart = session.slots.indexOf(back.slot);
    const grid = gridPoses(world, config, 3)[race.grid[back.slot - 1]!]!;
    const at = session.you()!.position;
    expect(length({ x: at.x - grid.position.x, y: 0, z: at.z - grid.position.z })).toBeLessThan(0.05);
    expect(session.you()!.race!.phase).toBe('countdown');
    expect(kart).toBeGreaterThanOrEqual(0);
    // Away at "go", its race's clock the shared one.
    h.until(() => h.now() > race.startAt + 3000, 10_000);
    const you = session.you()!;
    expect(you.race!.phase).toBe('racing');
    expect(Math.abs(you.race!.clock - (session.now(back.link.localNow()) - race.startAt) / STEP_MS)).toBeLessThan(4);
    expect(length(you.velocity)).toBeGreaterThan(5);
    h.free();
  }, 120_000);
});
