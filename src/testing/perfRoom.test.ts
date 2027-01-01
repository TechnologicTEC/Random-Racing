import { beforeAll, describe, expect, it } from 'vitest';
import { config } from '../config';
import { generateWorld, type WorldResult } from '../gen';
import { createClock } from '../net/clock';
import { createSession, type Session } from '../net/session';
import type { EventRecord, KartRecord, RaceView } from '../net/types';
import { EFFECT } from '../sim/items/types';
import { NEUTRAL_INPUT } from '../sim/input';
import { loadRapier, type Rapier } from '../sim/physics/rapier';
import { raceSteps } from '../sim/race';
import { createPerfRoom, PERF_NAMES, recordRace, type RecordedKart } from './perfRoom';

/**
 * M8.9's online race for `npm run perf`: a room played in the page, seven friends' karts arriving from a recorded race
 * of 8 through the fake relay (`fakeRelay.ts`), 60 ms ± 20 ms after they were sent. Seed 7, as the page would run it:
 * the page's link from `connect`, the room pumped to the page's clock, and a session made on "go".
 */
let rapier: Rapier;
let world: WorldResult;
const SPS = config.sim.stepsPerSecond;
const COUNTDOWN = raceSteps(config.sim.race, SPS).countdown;
const SEND = config.online.sendEvery;
beforeAll(async () => {
  rapier = await loadRapier();
  world = generateWorld(7, config);
}, 60_000);

describe('recordRace', () => {
  let karts: RecordedKart[];
  beforeAll(() => {
    karts = recordRace(rapier, world, config, 8);
  }, 60_000);

  it('records the race of 8 of M7.6: your kart at the back of the grid, the racers in front in order', () => {
    expect(karts.map((kart) => kart.grid)).toEqual([7, 0, 1, 2, 3, 4, 5, 6]);
  });

  it('keeps every kart as it is sent online: a record every `sendEvery` steps from the countdown, timed from its start', () => {
    const count = Math.floor((COUNTDOWN + 8 * SPS) / SEND);
    for (const kart of karts) {
      expect(kart.records).toHaveLength(count);
      kart.records.forEach((record, i) => expect(record.time).toBeCloseTo(((i + 1) * SEND * 1000) / SPS, 6));
    }
  });

  it('has the karts held through the countdown, then racing away from the grid', () => {
    for (const kart of karts) {
      const first = kart.records[0]!;
      const last = kart.records.at(-1)!;
      expect(first.race.phase).toBe('countdown');
      expect(last.race.phase).toBe('racing');
      expect(Math.hypot(last.position.x - first.position.x, last.position.z - first.position.z)).toBeGreaterThan(50);
      expect(last.race.along).toBeGreaterThan(0);
    }
  });
});

describe('a perf race with items (M9.10)', () => {
  /** Long enough for the pack to go through two rows of boxes and use what it takes. */
  const AFTER_GO = 25;
  const FRAME = 1000 / 60;

  it('records what each kart holds, what acts on it and what happens to it, and sends the friends\' items with their karts', () => {
    const plain = recordRace(rapier, world, config, 1);
    expect(plain.every((kart) => kart.news.length === 0 && kart.records.every((record) => record.item === 0 && record.effect === 0))).toBe(true);

    const room = createPerfRoom(config, { seed: 7, version: world.generatorVersion, code: 'PERF', localNow: 5000, afterGo: AFTER_GO + 1, items: true });
    const link = room.connect('Perf');
    const clock = createClock();
    const heard: EventRecord[] = [];
    const records: KartRecord[] = [];
    let race: RaceView | null = null;
    link.onMessage((message, at) => {
      if (message.type === 'pong') clock.addPong(message.t, message.server, at);
      else if (message.type === 'go') race = message.race;
    });
    link.onEvents((events) => heard.push(...events));
    link.onKarts((list) => records.push(...list));
    let local = 5000;
    let session: Session | null = null;
    room.prepare(rapier, world);
    link.send({ type: 'loaded', seed: 7, version: world.generatorVersion, lapLength: world.track.candidates[world.track.winnerIndex]!.line.length });
    const goAt = (): number => race!.startAt + 5000 - 1000;
    /** What there is on the page to draw, frame by frame after "go" (M9.11). */
    const seen = new Set<string>();
    let frames = 0;
    let withThings = 0;
    while (!race || local < goAt() + AFTER_GO * 1000) {
      local += FRAME;
      room.pump(local);
      if (race && !session) session = createSession(rapier, world, config, link, { slot: 8, host: false, race, clock, standIn: 'hard' });
      session?.frame(local, NEUTRAL_INPUT);
      if (!session || local < goAt()) continue;
      frames++;
      const { things } = session.items()!;
      if (things.length) withThings++;
      for (const thing of things) seen.add(thing.kind);
      for (const { effect } of session.kartsToDraw(local)) for (const [name, bit] of Object.entries(EFFECT)) if (effect & bit) seen.add(name);
    }
    expect(room.race!.items).toBe(true);
    // Enough to time the drawing of: every kind of thing and effect, and something on the road most of the time (M9.11).
    expect([...seen].sort()).toEqual(['bubble', 'coconut', 'conch', 'crab', 'gale', 'gull', 'gust', 'parrot', 'seaweed', 'spun', 'wave']);
    console.log(`perf race with items: something on the road in ${((100 * withThings) / frames).toFixed(0)}% of frames`);
    expect(withThings / frames).toBeGreaterThan(0.5);
    expect(new Set(heard.map((event) => event.type))).toContain('take');
    expect(new Set(heard.map((event) => event.type))).toContain('use');
    expect(heard.every((event) => event.slot <= 7)).toBe(true);
    expect(link.received.eventBytes).toBeGreaterThan(0);
    expect(records.some((record) => record.item > 0)).toBe(true);
    expect(records.some((record) => (record.effect & (EFFECT.gust | EFFECT.gale | EFFECT.bubble | EFFECT.spun)) !== 0)).toBe(true);
    // The page has each friend's last box and item as told, by its slot and step.
    const state = session!.items()!;
    const stepOf = (event: EventRecord): number => Math.round(((event.time - race!.startAt) * SPS) / 1000) + COUNTDOWN;
    for (let slot = 1; slot <= 7; slot++) {
      const last = (is: (event: EventRecord) => boolean): number => {
        const own = heard.filter(is);
        return own.length ? stepOf(own.at(-1)!) : -1;
      };
      // From a box, or brought by its Parrot (M9.17).
      const took = last((event) => (event.type === 'take' && event.slot === slot) || (event.type === 'rob' && event.other === slot));
      expect(state.karts[slot - 1], `slot ${slot}`).toMatchObject({ tookAt: took, usedAt: last((event) => event.type === 'use' && event.slot === slot) });
    }
    // Each thing a friend let go is its own slot's.
    for (const thing of state.things) expect(heard.some((event) => event.type === 'use' && event.id === thing.id && event.slot === thing.owner + 1) || thing.owner === 7).toBe(true);
    session!.free();
  }, 240_000);
});

describe('createPerfRoom', () => {
  const FRAME = 1000 / 60;
  /** The page's own clock when the room is made (ms). */
  const OPENED = 5000;
  const AFTER_GO = 10;
  let session: Session;
  let room: ReturnType<typeof createPerfRoom>;
  /** Each record reaching the page, with how long after it was sent (ms). */
  const arrivals: { record: KartRecord; late: number }[] = [];
  let pageSlot = 0;
  let drawnAt5: { slot: number; x: number; z: number }[] = [];
  let pumpMs = 0;
  let raceMs = 0;
  /** The page's clock at its last frame. */
  let lastLocal = 0;

  beforeAll(() => {
    room = createPerfRoom(config, { seed: 7, version: world.generatorVersion, code: 'PERF', localNow: OPENED, afterGo: AFTER_GO + 2 });
    const link = room.connect('Perf');
    const clock = createClock();
    const heard: { race: RaceView | null } = { race: null };
    link.onMessage((message, at) => {
      if (message.type === 'pong') clock.addPong(message.t, message.server, at);
      else if (message.type === 'welcome') pageSlot = message.slot;
      else if (message.type === 'go') heard.race = message.race;
    });
    let local = OPENED;
    let loadedSent = false;
    let s: Session | null = null;
    const base = OPENED - room.relay.now();
    link.onKarts((records, at) => {
      for (const record of records) arrivals.push({ record, late: at - base - record.time });
    });
    // The page: the island in after a second, then frames of 1/60 s until 10 s after "go".
    for (let frames = 0; frames < 60 * 60; frames++) {
      local += FRAME;
      lastLocal = local;
      if (frames === 60) room.prepare(rapier, world);
      const started = performance.now();
      room.pump(local);
      const race = heard.race;
      if (race) pumpMs += performance.now() - started;
      if (!loadedSent && frames > 60 && link.state === 'open') {
        link.send({ type: 'loaded', seed: 7, version: world.generatorVersion, lapLength: world.track.candidates[world.track.winnerIndex]!.line.length });
        loadedSent = true;
      }
      if (race && !s) s = createSession(rapier, world, config, link, { slot: pageSlot, host: false, race, clock, standIn: 'hard' });
      if (s) {
        s.frame(local, NEUTRAL_INPUT);
        const goAt = race!.startAt + base;
        if (local >= goAt) raceMs += FRAME;
        if (drawnAt5.length === 0 && local >= goAt + 5000) drawnAt5 = s.kartsToDraw(local).map((kart) => ({ slot: kart.slot, x: kart.position.x, z: kart.position.z }));
        if (local >= goAt + AFTER_GO * 1000) break;
      }
    }
    session = s!;
  }, 240_000);

  it('puts the page in the last slot of a room of 8, behind the seven friends, at the back of the grid', () => {
    expect(pageSlot).toBe(8);
    expect(session.race.players).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    expect(session.race.racers).toEqual([]);
    expect(session.race.grid[7]).toBe(7);
    expect(session.yours).toBe(7);
    expect(session.host).toBe(false);
  });

  it('names the seven friends', () => {
    const players = room.relay.room().members.map((m) => m.name);
    expect(players).toEqual([...PERF_NAMES, 'Perf']);
  });

  it('runs the race on: 10 s after go the seven friends are drawn, moving, and every kart has a place', () => {
    expect(raceMs).toBeGreaterThan(AFTER_GO * 1000 - 100);
    const drawn = session.kartsToDraw(lastLocal);
    expect(drawn.map((kart) => kart.slot)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(drawn.every((kart) => kart.fade === 1)).toBe(true);
    for (const kart of drawn) {
      const then = drawnAt5.find((one) => one.slot === kart.slot)!;
      expect(Math.hypot(kart.position.x - then.x, kart.position.z - then.z), `slot ${kart.slot} moved`).toBeGreaterThan(30);
    }
    expect([...session.places()].sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
    // Your kart, driven by its stand-in, races too.
    expect(session.you()!.race!.phase).toBe('racing');
    expect(session.you()!.speed).toBeGreaterThan(5);
  });

  it('sends each friend a record every 3 steps, reaching the page 60 ms ± 20 ms after it was sent', () => {
    const fromFriends = arrivals.filter((a) => a.record.slot <= 7);
    for (let slot = 1; slot <= 7; slot++) {
      const times = fromFriends.filter((a) => a.record.slot === slot).map((a) => a.record.time);
      expect(times.length).toBeGreaterThan(((AFTER_GO + 1) * SPS) / SEND - 5);
      for (let i = 1; i < times.length; i++) expect(times[i]! - times[i - 1]!).toBeCloseTo((SEND * 1000) / SPS, 0);
    }
    const lates = fromFriends.map((a) => a.late);
    expect(Math.min(...lates)).toBeGreaterThanOrEqual(40 - 1);
    expect(Math.max(...lates)).toBeLessThanOrEqual(80 + 1);
  });

  it('costs the page little: the room and the friends pumped in a couple of milliseconds a frame at most on average', () => {
    const frames = raceMs / FRAME;
    console.log(`perfRoom: pump ${(pumpMs / frames).toFixed(3)} ms a frame over ${frames.toFixed(0)} frames`);
    // Wall-clock time in a unit test: 0.26 to 0.38 ms on a quiet laptop, 0.9 ms with the whole suite and other programs
    // running (2026-12-22). The bar only catches a runaway cost; the real cost is counted in `npm run perf`'s frame times.
    expect(pumpMs / frames).toBeLessThan(2);
  });
});
