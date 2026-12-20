/**
 * The shared clock (M8.5): the server's time, worked out from pings.
 *
 * Each pong says the server's time when it answered, between the game's own times the ping was sent and the pong came
 * back. However long each way took, the server's clock less the game's (the offset) lies between `server - received`
 * and `server - sent`. The recent pongs' ranges are laid over each other; the narrowest common range is set by the
 * quickest way out and the quickest way back among them, and the offset is taken as its middle. A slow reply only
 * widens its own range, so it changes nothing.
 *
 * A pong whose range misses the offset by more than `JUMP_MS` means one of the clocks jumped (the laptop asleep, so the
 * game's clock stopped while the server's ran on): the older pongs are forgotten, and the clock settles again from new.
 *
 * Pure: the times are passed in, and only +, -, * and / are used.
 */
import type { Clock } from './types';

/**
 * Pongs kept: about a minute of pings every `online.pingEvery`. More pongs narrow the range (within 10 ms from half a
 * minute on with ±40 ms jitter each way); fewer follow two clocks drifting apart more closely (100 parts in a million
 * is 6 ms a minute).
 */
const KEEP = 32;
/** Pongs needed since the start (or since a jump) before the clock is trusted. */
const SETTLE_AFTER = 5;
/** A pong whose range misses the worked-out offset by more than this (ms) shows that a clock jumped. */
const JUMP_MS = 50;

interface Pong {
  /** The offset (server less game) is at least this and at most `high`. */
  low: number;
  high: number;
}

export function createClock(): Clock {
  let pongs: Pong[] = [];
  let offset = 0;

  const workOut = (): void => {
    let low = -Infinity;
    let high = Infinity;
    for (const pong of pongs) {
      low = Math.max(low, pong.low);
      high = Math.min(high, pong.high);
    }
    // Ranges that no longer all meet (the clocks drift apart a little over a minute) still give their middle.
    offset = (low + high) / 2;
  };

  return {
    addPong(sent, server, received) {
      if (!(received >= sent) || !Number.isFinite(sent + server + received)) return;
      const pong = { low: server - received, high: server - sent };
      const jumped = pongs.length > 0 && (pong.low > offset + JUMP_MS || pong.high < offset - JUMP_MS);
      pongs = jumped ? [pong] : [...pongs.slice(Math.max(0, pongs.length - KEEP + 1)), pong];
      workOut();
    },

    now(local) {
      return pongs.length === 0 ? local : local + offset;
    },

    get settled() {
      return pongs.length >= SETTLE_AFTER;
    },
  };
}
