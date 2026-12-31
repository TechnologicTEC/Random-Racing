/**
 * When a room is written to its storage (M8.3; its own file since M9.4, so it is tested without the Workers runtime).
 * Every save is a row written, and the free plan counts them (100,000 a day; see `roomObject.ts`).
 */
import type { Outgoing, RoomEvent } from '../src/net/types';

/** Kart records and pongs are saved at most this often, in milliseconds. */
export const SAVE_EVERY = 1000;

/**
 * Whether the room is saved after a step: at once after an alarm or when anyone was told something new; otherwise when
 * `sinceSaved` ms have passed, but never for item events (M9) alone, of which the room keeps nothing.
 */
export function savesNow(event: RoomEvent, send: readonly Outgoing[], sinceSaved: number): boolean {
  if (event.type === 'alarm' || send.some(tells)) return true;
  return event.type !== 'events' && sinceSaved >= SAVE_EVERY;
}

/** Whether a step's output tells anyone something new: anything but kart records, item events and pongs. */
function tells(out: Outgoing): boolean {
  return out.kind === 'close' || (out.kind === 'send' && out.message.type !== 'pong');
}
