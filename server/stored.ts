/**
 * A room read back from storage, brought up to date (M9.4). The server is published while rooms are open, and a room may
 * have been stored by the version before: without what has been added since, its messages could not be read by the game.
 * In its own file, as `saves.ts` is, so it is tested without the Workers runtime.
 */
import type { RoomState } from '../src/net/room';

/** A room as an older version may have stored it. Version 1.2.0 knew nothing of items. */
interface OlderRoom {
  settings: { items?: boolean };
  race: { items?: boolean } | null;
  members: { eventCount?: number }[];
}

/**
 * The room with everything version 1.2.0 did not store filled in: items on in its settings, as in a new room; off in
 * the race under way or last run, which was started without them; and no events passed on yet. One stored by this
 * version comes back the same. The room given is not changed.
 */
export function broughtUpToDate(stored: RoomState): RoomState {
  const older: OlderRoom = stored;
  return {
    ...stored,
    settings: { ...stored.settings, items: older.settings.items ?? true },
    race: stored.race && { ...stored.race, items: older.race?.items ?? false },
    members: stored.members.map((m, k) => ({ ...m, eventCount: older.members[k]!.eventCount ?? 0 })),
  };
}
