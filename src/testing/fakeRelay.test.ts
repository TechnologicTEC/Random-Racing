import { describe, expect, it } from 'vitest';
import { config } from '../config';
import { createClock } from '../net/clock';
import type { KartRecord, ServerMessage } from '../net/types';
import { createFakeRelay } from './fakeRelay';

/** The fake relay (M8.6a): `room.ts` run in memory as the server runs it, with each link's delay, jitter, loss and cut-offs. */

const record = (slot: number, time: number): KartRecord => ({
  slot,
  time,
  position: { x: 1.1, y: 2.2, z: 3.3 },
  rotation: { x: 0, y: 0, z: 0, w: 1 },
  velocity: { x: 10.004, y: 0, z: -5 },
  spin: { x: 0, y: 0.5, z: 0 },
  steer: 12,
  drift: { phase: 'none', dir: 0, tier: 0, boostTier: 0 },
  flags: { passing: false, respawning: false },
  race: { phase: 'countdown', started: false, missed: false, laps: 0, next: 0, along: 12.5, total: 0 },
  item: 0,
  effect: 0,
});

/** Two players in a room, racing: the host starts a race of 2 with no racers. */
function racingRoom(delays: [number, number]) {
  const relay = createFakeRelay(config, { seed: 3 });
  const a = relay.connect('Ana', { delay: delays[0], offset: 5000 });
  const b = relay.connect('Ben', { delay: delays[1], offset: -2000 });
  relay.runTo(500);
  a.send({ type: 'settings', settings: { seed: 7, version: 1, racers: 0, skill: 'normal', items: true } });
  for (const link of [a, b]) link.send({ type: 'loaded', seed: 7, version: 1, lapLength: 1000 });
  a.send({ type: 'start' });
  relay.runTo(1000);
  return { relay, a, b };
}

describe('the fake relay (M8.6a)', () => {
  it('lets a game in after its delay, welcomes it, and answers its pings with the server time, so a clock settles on the offset', () => {
    const relay = createFakeRelay(config, { seed: 1 });
    const link = relay.connect('Ana', { delay: 60, jitter: 20, offset: 12_345 });
    const clock = createClock();
    const seen: { message: ServerMessage; at: number }[] = [];
    link.onMessage((message, at) => {
      seen.push({ message, at });
      if (message.type === 'pong') clock.addPong(message.t, message.server, at);
    });
    expect(link.state).toBe('connecting');
    relay.runTo(100);
    expect(seen).toEqual([]);
    relay.runTo(200);
    expect(seen[0]?.message.type).toBe('welcome');
    // Received on the game's own clock: the server's time plus the offset, at least two delays less the jitter after it set out.
    expect(seen[0]!.at).toBeGreaterThanOrEqual(12_345 + 80);
    expect(link.state).toBe('open');
    expect(link.slot).toBe(1);
    relay.runTo(3000);
    expect(clock.settled).toBe(true);
    expect(Math.abs(clock.now(link.localNow()) - relay.now())).toBeLessThan(25);
  });

  it('passes kart records on packed, to the others only, and counts what each game receives', () => {
    const { relay, a, b } = racingRoom([30, 50]);
    expect(relay.room().phase).toBe('racing');
    const got: KartRecord[] = [];
    b.onKarts((records) => got.push(...records));
    const bytesBefore = b.received.bytes;
    a.sendKarts([record(1, relay.now())]);
    relay.runTo(relay.now() + 79);
    expect(got).toEqual([]);
    relay.runTo(relay.now() + 2);
    expect(got).toHaveLength(1);
    // Rounded as the protocol packs it: velocity to the centimetre a second, position as 32-bit floats.
    expect(got[0]!.velocity.x).toBe(10);
    expect(got[0]!.position.x).toBe(Math.fround(1.1));
    expect(b.received.bytes - bytesBefore).toBe(2 + 57);
    expect(relay.relayed.at(-1)).toMatchObject({ from: 'Ana' });
  });

  it('keeps messages in order on a link whatever the jitter and loss (a WebSocket is ordered and reliable)', () => {
    const relay = createFakeRelay(config, { seed: 2 });
    const link = relay.connect('Ana', { delay: 80, jitter: 40, loss: 0.2 });
    const pongs: number[] = [];
    link.onMessage((message) => message.type === 'pong' && pongs.push(message.t));
    relay.runTo(20_000);
    expect(pongs.length).toBeGreaterThan(10);
    expect([...pongs].sort((x, y) => x - y)).toEqual(pongs);
  });

  it('cut off, a game hears nothing and is heard by no one; back within 30 s with its token, it is in its own slot again', () => {
    const { relay, a, b } = racingRoom([30, 30]);
    let heard = 0;
    b.onKarts(() => heard++);
    b.cut();
    expect(b.state).toBe('connecting');
    for (let t = 0; t < 6000; t += 50) {
      a.sendKarts([record(1, relay.now())]);
      relay.runTo(relay.now() + 50);
    }
    expect(heard).toBe(0);
    expect(relay.room().members.find((m) => m.slot === 2)!.presence).toBe('gone');
    b.reconnect();
    relay.runTo(relay.now() + 200);
    expect(b.state).toBe('open');
    expect(b.slot).toBe(2);
    expect(relay.room().members.find((m) => m.slot === 2)!.presence).toBe('here');
    a.sendKarts([record(1, relay.now())]);
    relay.runTo(relay.now() + 100);
    expect(heard).toBe(1);
  });

  it('a page thrown away closes its socket with no leave: its slot is kept for a new link with its token', () => {
    const { relay, b } = racingRoom([30, 30]);
    const token = b.token!;
    b.drop();
    relay.runTo(relay.now() + 100);
    expect(relay.room().members.find((m) => m.slot === 2)!.presence).toBe('gone');
    const again = relay.connect('Ben', { delay: 30 }, token);
    relay.runTo(relay.now() + 100);
    expect(again.slot).toBe(2);
    expect(again.state).toBe('open');
  });
});
