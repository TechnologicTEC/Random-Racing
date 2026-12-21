import { describe, expect, it } from 'vitest';
import { config } from '../config';
import { createRng } from '../core/rng';
import { createClock } from './clock';
import type { Clock } from './types';

const PING_EVERY = config.online.pingEvery * 1000;

/**
 * A game's clock against the server's, on a fake link. Times here are true times in ms; the server's clock reads true
 * time, the game's own reads `local(t)`. Pings go out 5 times 0.2 s apart on connecting and then every `pingEvery`
 * (as the game's link does, M8.6b), and again 5 times quickly whenever `burstWhenUnsettled` and the clock says it is not
 * settled. Each way a message takes `delay` ms plus up to `jitter` ms either way (at least 1 ms).
 */
interface Link {
  delay: number;
  jitter: number;
  seed: number;
  /** The game's own clock at true time t. */
  local?: (t: number) => number;
  /** How long to run, in ms. */
  until?: number;
  burstWhenUnsettled?: boolean;
}

interface ClockRun {
  clock: Clock;
  /** When the clock first said it was settled, in true ms; null if never. */
  settledAt: number | null;
  /** The clock's error (its server time less the true time) every 50 ms, from 0 to `until`. */
  errors: { t: number; error: number; settled: boolean }[];
  pongs: number;
}

function runClock(link: Link): ClockRun {
  const { delay, jitter, seed } = link;
  const local = link.local ?? ((t: number) => t - 123_456.789);
  const until = link.until ?? 60_000;
  const rng = createRng(seed, 'world').fork(`clock-${delay}`);
  const clock = createClock();
  const way = (): number => Math.max(1, delay + rng.range(-jitter, jitter));
  // Pongs on their way: when they arrive (true time), and what they carry.
  const inFlight: { at: number; sent: number; server: number }[] = [];
  const ping = (t: number): void => {
    const out = way();
    inFlight.push({ at: t + out + way(), sent: local(t), server: t + out });
  };
  let nextPing = 0;
  let burst = 5;
  let settledAt: number | null = null;
  const errors: ClockRun['errors'] = [];
  let pongs = 0;
  for (let t = 0; t <= until; t++) {
    if (t === nextPing) {
      ping(t);
      burst--;
      nextPing = t + (burst > 0 ? 200 : PING_EVERY);
    }
    inFlight.sort((a, b) => a.at - b.at);
    while (inFlight.length > 0 && inFlight[0]!.at <= t) {
      const pong = inFlight.shift()!;
      clock.addPong(pong.sent, pong.server, local(pong.at));
      pongs++;
      if (link.burstWhenUnsettled && !clock.settled && burst <= 0) {
        burst = 5;
        nextPing = t + 1;
      }
    }
    if (settledAt === null && clock.settled) settledAt = t;
    if (t % 50 === 0) errors.push({ t, error: clock.now(local(t)) - t, settled: clock.settled });
  }
  return { clock, settledAt, errors, pongs };
}

/** The worst error from true time `from` on. */
function worstFrom(run: ClockRun, from: number, to = Infinity): number {
  return Math.max(...run.errors.filter((e) => e.t >= from && e.t <= to).map((e) => Math.abs(e.error)));
}

const DELAYS = [30, 60, 100, 150, 200];
const SEEDS = Array.from({ length: 20 }, (_, k) => k + 1);

describe('createClock', () => {
  it('gives the game its own time before any pong, and is not settled', () => {
    const clock = createClock();
    expect(clock.now(1234.5)).toBe(1234.5);
    expect(clock.settled).toBe(false);
  });

  it('works out the server time exactly when the two ways take as long', () => {
    const clock = createClock();
    // The server is 5000 ms ahead of the game's clock; 40 ms each way.
    clock.addPong(1000, 6040, 1080);
    expect(clock.now(2000)).toBe(7000);
  });

  it('trusts the quickest replies: a slow one changes nothing it does not narrow', () => {
    const clock = createClock();
    clock.addPong(1000, 6040, 1080);
    clock.addPong(2000, 7300, 2400); // 300 ms out, 100 back: within what the first already says
    expect(clock.now(3000)).toBe(8000);
  });

  it('ignores a pong that came back before it was sent', () => {
    const clock = createClock();
    clock.addPong(1000, 6040, 1080);
    clock.addPong(2000, 9999, 1990);
    expect(clock.now(3000)).toBe(8000);
  });

  it('settles once 5 pongs have come in', () => {
    const clock = createClock();
    for (let k = 0; k < 4; k++) clock.addPong(1000 + 200 * k, 6040 + 200 * k, 1080 + 200 * k);
    expect(clock.settled).toBe(false);
    clock.addPong(1800, 6840, 1880);
    expect(clock.settled).toBe(true);
  });

  it('with no jitter, is exactly right from the first pong at every delay', () => {
    for (const delay of DELAYS) {
      const run = runClock({ delay, jitter: 0, seed: 1, until: 10_000 });
      expect(worstFrom(run, 2 * delay + 1)).toBeLessThan(1e-6);
    }
  });

  it('with 30 to 200 ms each way and ±40 ms jitter, settles within 3 s', () => {
    for (const delay of DELAYS) for (const seed of SEEDS) {
      const run = runClock({ delay, jitter: 40, seed, until: 4000 });
      expect(run.settledAt).not.toBeNull();
      expect(run.settledAt!).toBeLessThan(3000);
    }
  });

  it('with ±40 ms jitter each way, is mostly within 5 ms from 3 s on, and within 10 ms once it has half a minute of pongs', () => {
    // A pong's two ways are unknown apart: from 5 or 6 pongs, no rule can be sure of 5 ms when each way varies by
    // 80 ms. Measured over 20 runs at each delay, 3 s to 2 minutes: half the time within 2 ms, 9 in 10 within 5 ms.
    const errors: number[] = [];
    for (const delay of DELAYS) for (const seed of SEEDS) {
      const run = runClock({ delay, jitter: 40, seed, until: 120_000 });
      for (const e of run.errors) if (e.t >= 3000) errors.push(Math.abs(e.error));
      expect(worstFrom(run, 3000)).toBeLessThan(25);
      expect(worstFrom(run, 30_000)).toBeLessThan(10);
    }
    errors.sort((a, b) => a - b);
    expect(errors[Math.floor(errors.length / 2)]!).toBeLessThan(2);
    expect(errors[Math.floor(errors.length * 0.9)]!).toBeLessThan(5);
  });

  it('gives the same time whatever order the pongs come in', () => {
    const pongs: [number, number, number][] = [
      [1000, 6070, 1100],
      [1200, 6230, 1290],
      [1400, 6460, 1520],
      [1600, 6655, 1700],
    ];
    const ordered = createClock();
    const reversed = createClock();
    for (const pong of pongs) ordered.addPong(...pong);
    for (const pong of [...pongs].reverse()) reversed.addPong(...pong);
    expect(reversed.now(5000)).toBe(ordered.now(5000));
  });

  it('keeps within 15 ms when the game clock runs 100 parts in a million fast', () => {
    for (const delay of DELAYS) for (const seed of SEEDS.slice(0, 5)) {
      const run = runClock({ delay, jitter: 40, seed, until: 300_000, local: (t) => t * 1.0001 - 50_000 });
      expect(worstFrom(run, 30_000)).toBeLessThan(15);
    }
  });

  for (const lost of [60_000, -60_000]) {
    it(`notices the game clock jumping ${lost > 0 ? 'back' : 'on'} a minute (the laptop asleep) and settles again`, () => {
      const jumpAt = 30_000;
      const local = (t: number): number => (t < jumpAt ? t - 7000 : t - 7000 - lost);
      for (const delay of DELAYS) for (const seed of SEEDS.slice(0, 5)) {
        // The game's link pings quickly again while the clock is not settled.
        const quick = runClock({ delay, jitter: 40, seed, until: 45_000, local, burstWhenUnsettled: true });
        const after = quick.errors.filter((e) => e.t > jumpAt);
        const unsettled = after.find((e) => !e.settled);
        expect(unsettled).toBeDefined();
        const again = after.find((e) => e.t > unsettled!.t && e.settled)!;
        expect(again.t - unsettled!.t).toBeLessThan(3000);
        expect(worstFrom(quick, again.t)).toBeLessThan(25);
        // Pinging only every 2 s, it is still right within a pong's round trip as soon as one comes back.
        const slow = runClock({ delay, jitter: 40, seed, until: 45_000, local });
        expect(worstFrom(slow, jumpAt + PING_EVERY + 2 * (delay + 40) + 1)).toBeLessThan(delay + 40);
        expect(worstFrom(slow, 44_000)).toBeLessThan(25);
      }
    });
  }
});
