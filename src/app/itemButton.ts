import type { InputConfig } from '../config';
import { padToInput } from '../input/gamepad';

/**
 * The item button between the page's frames and the race's steps (M9.9), pure. The keys are read once a frame, a frame
 * may take no step, and the rules use an item as the button goes down from one step to the next; so a tap is kept until
 * a step has used it, and a second tap is given only after a step with the button up.
 */
export interface ItemButton {
  /** The key went down (its own repeats left out): said as it happens, so one let go before the next frame counts too. */
  press(): void;
  /** What this frame's steps are given, from whether the button is held now. Asked once a frame, `taken` after it. */
  read(held: boolean): boolean;
  /** Whether the frame took any step with what `read` gave. */
  taken(stepped: boolean): void;
  /**
   * Forgets a tap not yet used, as a card opens or a race begins. A button then held counts for nothing until it is let
   * go or its key goes down anew (M9.11): it was pressed for something else.
   */
  clear(): void;
}

export function createItemButton(): ItemButton {
  let tapped = false;
  let held = false;
  /** What the last step was given, and what this frame's are. */
  let last = false;
  let given = false;
  /** Held since before the last `clear`, so far as is known. */
  let stale = false;
  return {
    press() {
      tapped = true;
      stale = false;
    },
    read(down) {
      stale &&= down;
      const now = down && !stale;
      // A controller says nothing between frames: its press is seen here.
      if (now && !held) tapped = true;
      held = now;
      given = tapped ? !last : held;
      return given;
    },
    taken(stepped) {
      if (!stepped) return;
      if (given) tapped = false;
      last = given;
    },
    clear() {
      tapped = false;
      stale = true;
    },
  };
}

/** As much of a browser's `Gamepad` as `padInUse` reads. */
type PadLike = { connected: boolean; mapping: string; axes: readonly number[]; buttons: readonly { value: number }[] };

/** Whether the controller that drives (the first with the standard layout, as `createDevices` reads) has anything pressed or its stick pushed now: the item card then names its button. */
export function padInUse(pads: readonly (PadLike | null)[], cfg: InputConfig): boolean {
  const pad = pads.find((found) => found?.connected && found.mapping === 'standard');
  if (!pad) return false;
  const buttons = pad.buttons.map((button) => button.value);
  return buttons.some((value) => value > 0.5) || padToInput(pad.axes, buttons, cfg).steer !== 0;
}
