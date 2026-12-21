import { describe, expect, it } from 'vitest';
import {
  BUNDLE_LIMIT,
  decodeClient,
  decodeServer,
  encodeMessage,
  helloProblem,
  KART_BYTES,
  normaliseCode,
  packEvents,
  packKarts,
  PROTOCOL,
  cleanName,
  unpackBinary,
  ROOM_LETTERS,
} from './protocol';
import type { ClientMessage, KartRecord, ServerMessage } from './types';

/** A kart record with every field away from zero, so a field dropped or swapped shows. */
function record(slot: number, over: Partial<KartRecord> = {}): KartRecord {
  const n = Math.sqrt(0.1 * 0.1 + 0.7 * 0.7 + 0.2 * 0.2 + 0.68 * 0.68);
  return {
    slot,
    time: 1_797_797_358_319.5 + slot,
    position: { x: 123.456789 + slot, y: -4.25, z: -987.654321 },
    rotation: { x: 0.1 / n, y: 0.7 / n, z: -0.2 / n, w: 0.68 / n },
    velocity: { x: 31.234, y: -0.456, z: -52.987 },
    spin: { x: 0.123, y: -1.456, z: 2.789 },
    steer: -97,
    drift: { phase: 'slide', dir: -1, tier: 2, boostTier: 1 },
    flags: { passing: true, respawning: false },
    race: { phase: 'racing', started: true, missed: true, laps: 2, next: 3, along: 1234.5678, total: 0 },
    item: 0,
    effect: 0,
    ...over,
  };
}

/** The angle between two turns, in degrees. */
function angleBetween(a: KartRecord['rotation'], b: KartRecord['rotation']): number {
  const dot = Math.abs(a.x * b.x + a.y * b.y + a.z * b.z + a.w * b.w);
  return (2 * Math.acos(Math.min(1, dot)) * 180) / Math.PI;
}

describe('kart records', () => {
  it('pack and unpack to within their rounding', () => {
    const sent = record(3);
    const message = unpackBinary(packKarts([sent]));
    expect(message?.kind).toBe('karts');
    if (message?.kind !== 'karts') return;
    const got = message.records[0]!;
    expect(got.slot).toBe(3);
    expect(got.time).toBe(sent.time);
    // Position exact as a 32-bit float.
    expect(got.position).toEqual({ x: Math.fround(sent.position.x), y: Math.fround(sent.position.y), z: Math.fround(sent.position.z) });
    expect(angleBetween(got.rotation, sent.rotation)).toBeLessThan(0.1);
    const length = Math.hypot(got.rotation.x, got.rotation.y, got.rotation.z, got.rotation.w);
    expect(length).toBeCloseTo(1, 9);
    for (const axis of ['x', 'y', 'z'] as const) {
      expect(Math.abs(got.velocity[axis] - sent.velocity[axis])).toBeLessThanOrEqual(0.01);
      expect(Math.abs(got.spin[axis] - sent.spin[axis])).toBeLessThanOrEqual(0.001);
    }
    expect(got.steer).toBe(sent.steer);
    expect(got.drift).toEqual(sent.drift);
    expect(got.flags).toEqual(sent.flags);
    expect(got.race).toEqual({ ...sent.race, along: Math.fround(sent.race.along) });
    expect(got.item).toBe(0);
    expect(got.effect).toBe(0);
  });

  it('keep every drift, race and flag value apart', () => {
    const phases = ['none', 'hop', 'slide'] as const;
    const racePhases = ['countdown', 'racing', 'finished'] as const;
    for (const phase of phases) {
      for (const dir of [-1, 0, 1] as const) {
        for (const tier of [0, 1, 2, 3] as const) {
          const sent = record(1, { drift: { phase, dir, tier, boostTier: (3 - tier) as 0 | 1 | 2 | 3 } });
          const got = unpackBinary(packKarts([sent]));
          expect(got?.kind === 'karts' && got.records[0]!.drift).toEqual(sent.drift);
        }
      }
    }
    for (const phase of racePhases) {
      for (const started of [false, true]) {
        for (const missed of [false, true]) {
          const sent = record(2, { race: { phase, started, missed, laps: 3, next: 0, along: 10, total: phase === 'finished' ? 9876.25 : 0 } });
          const got = unpackBinary(packKarts([sent]));
          expect(got?.kind === 'karts' && got.records[0]!.race).toEqual(sent.race);
        }
      }
    }
    for (const passing of [false, true]) {
      for (const respawning of [false, true]) {
        const sent = record(4, { flags: { passing, respawning } });
        const got = unpackBinary(packKarts([sent]));
        expect(got?.kind === 'karts' && got.records[0]!.flags).toEqual(sent.flags);
      }
    }
  });

  it('hold speeds and spins past what a kart reaches to their limits rather than wrapping round', () => {
    const sent = record(1, { velocity: { x: 1000, y: -1000, z: 0 }, spin: { x: 100, y: -100, z: 0 } });
    const got = unpackBinary(packKarts([sent]));
    if (got?.kind !== 'karts') throw new Error('not karts');
    expect(got.records[0]!.velocity.x).toBeGreaterThan(300);
    expect(got.records[0]!.velocity.y).toBeLessThan(-300);
    expect(got.records[0]!.spin.x).toBeGreaterThan(30);
    expect(got.records[0]!.spin.y).toBeLessThan(-30);
  });

  it('take at most 64 bytes a kart, and a bundle of 8 at most 520', () => {
    expect(KART_BYTES).toBeLessThanOrEqual(64);
    expect(packKarts([record(1)]).length).toBeLessThanOrEqual(64 + 2);
    const eight = packKarts([1, 2, 3, 4, 5, 6, 7, 8].map((slot) => record(slot)));
    expect(eight.length).toBeLessThanOrEqual(520);
    expect(BUNDLE_LIMIT).toBe(8);
    const got = unpackBinary(eight);
    expect(got?.kind === 'karts' && got.records.map((r) => r.slot)).toEqual([1, 2, 3, 4, 5, 6, 7, 8]);
  });

  it('refuse to pack more karts than a race holds, or none', () => {
    expect(() => packKarts([])).toThrow();
    expect(() => packKarts([1, 2, 3, 4, 5, 6, 7, 8, 1].map((slot) => record(slot)))).toThrow();
  });

  it('keep the fields for power-ups (M9) as zeros for now', () => {
    const got = unpackBinary(packKarts([record(5, { item: 0, effect: 0 })]));
    expect(got?.kind === 'karts' && [got.records[0]!.item, got.records[0]!.effect]).toEqual([0, 0]);
  });
});

describe('binary messages', () => {
  it('skips a message of an unknown kind, and one too short to read, without throwing', () => {
    expect(unpackBinary(new Uint8Array([99, 1, 2, 3]))).toBeNull();
    expect(unpackBinary(new Uint8Array([]))).toBeNull();
    const cut = packKarts([record(1), record(2)]).slice(0, 30);
    expect(unpackBinary(cut)).toBeNull();
  });

  it('round-trips an event (kept for M9) as zeros now', () => {
    const got = unpackBinary(packEvents([{ slot: 2, time: 12345.5, type: 0, value: 0 }]));
    expect(got).toEqual({ kind: 'event', events: [{ slot: 2, time: 12345.5, type: 0, value: 0 }] });
  });
});

describe('room messages', () => {
  const view = {
    code: 'KWPT',
    phase: 'lobby' as const,
    players: [{ slot: 1, name: 'Tane', host: true, status: 'ready' as const }],
    settings: { seed: 48213, version: 1, racers: 5, skill: 'normal' as const },
    race: null,
    endsAt: null,
  };
  const race = { seed: 48213, version: 1, skill: 'hard' as const, startAt: 1_797_797_400_000, grid: [3, 0, 1, 2], players: [1, 2], racers: [3, 4] };

  const clients: ClientMessage[] = [
    { type: 'hello', protocol: PROTOCOL, name: 'Tane' },
    { type: 'hello', protocol: PROTOCOL, name: 'Sam', token: 'abc123' },
    { type: 'settings', settings: { seed: 7, version: 1, racers: 0, skill: 'easy' } },
    { type: 'start' },
    { type: 'loaded', seed: 7, version: 1, lapLength: 1987.25 },
    { type: 'ping', t: 1234.5 },
    { type: 'leave' },
  ];
  const servers: ServerMessage[] = [
    { type: 'welcome', slot: 2, token: 'abc123', room: view },
    { type: 'welcome', slot: 2, token: 'abc123', room: { ...view, phase: 'racing', race }, rejoin: record(2) },
    { type: 'room', room: view },
    { type: 'go', race },
    { type: 'results', order: [{ slot: 2, name: 'Sam', total: 9876.25, left: false }, { slot: 1, name: 'Tane', total: null, left: true }] },
    { type: 'host', slot: 2 },
    { type: 'pong', t: 1234.5, server: 1_797_797_358_319 },
    { type: 'refused', why: 'full' },
  ];

  it.each(clients)('round-trips the client message %j', (message) => {
    expect(decodeClient(encodeMessage(message))).toEqual(message);
  });

  it.each(servers.map((m) => [m.type, m] as const))('round-trips the server message %s', (_type, message) => {
    expect(decodeServer(encodeMessage(message))).toEqual(message);
  });

  it('reads anything that is not a known message as nothing', () => {
    for (const text of ['', 'not json', '42', 'null', '[]', '{}', '{"type":"bogus"}', '{"type":"hello"}', '{"type":"ping","t":"x"}']) {
      expect(decodeClient(text)).toBeNull();
      expect(decodeServer(text)).toBeNull();
    }
  });

  it('reads a results line without its name as nothing', () => {
    expect(decodeServer('{"type":"results","order":[{"slot":1,"total":null,"left":false}]}')).toBeNull();
    expect(decodeServer('{"type":"results","order":[{"slot":1,"name":7,"total":null,"left":false}]}')).toBeNull();
  });

  it('refuses a game with another message version by name', () => {
    expect(helloProblem({ type: 'hello', protocol: PROTOCOL, name: 'Tane' })).toBeNull();
    expect(helloProblem({ type: 'hello', protocol: PROTOCOL + 1, name: 'Tane' })).toBe('protocol');
    expect(helloProblem({ type: 'hello', protocol: PROTOCOL - 1, name: 'Tane' })).toBe('protocol');
  });
});

describe('room codes and names', () => {
  it('uses 24 letters, without I and O', () => {
    expect(ROOM_LETTERS).toHaveLength(24);
    expect(ROOM_LETTERS).not.toContain('I');
    expect(ROOM_LETTERS).not.toContain('O');
  });

  it('reads a typed code in any case and with spaces, and refuses anything else', () => {
    expect(normaliseCode('KWPT')).toBe('KWPT');
    expect(normaliseCode(' kw pt ')).toBe('KWPT');
    expect(normaliseCode('kWpT')).toBe('KWPT');
    expect(normaliseCode('KWP')).toBeNull();
    expect(normaliseCode('KWPTX')).toBeNull();
    expect(normaliseCode('KWOT')).toBeNull();
    expect(normaliseCode('KW1T')).toBeNull();
  });

  it('keeps letters, digits, spaces and -_\' in a name, trimmed and cut to its limit', () => {
    expect(cleanName('  Tane  ', 12)).toBe('Tane');
    expect(cleanName('Sam <b>!</b>', 12)).toBe('Sam b b');
    expect(cleanName("O'Neil-Smith_Jr the third", 12)).toBe("O'Neil-Smith");
    expect(cleanName('Zoë Ōtaki', 12)).toBe('Zoë Ōtaki');
    expect(cleanName('   ', 12)).toBe('');
    expect(cleanName('a    b', 12)).toBe('a b');
  });
});
