import type { InputConfig } from '../config';
import type { RawInput } from '../sim/input';
import { padMenu, padPresses, padToInput } from './gamepad';
import { keysToInput } from './keyboard';
import { mergeInputs } from './merge';

/** The keys that drive the car (`keysToInput`), by `KeyboardEvent.code`. */
export const DRIVING_KEYS: ReadonlySet<string> = new Set([
  'KeyW', 'ArrowUp', 'KeyS', 'ArrowDown', 'KeyA', 'ArrowLeft', 'KeyD', 'ArrowRight', 'Space', 'ShiftLeft', 'ShiftRight', 'KeyR', 'KeyE',
]);

/** The controller's buttons for the page that went down since the last look. */
export interface PadPresses {
  camera: boolean;
  pause: boolean;
  /** X: shows or hides the ghost in a race (M5.3b). */
  ghost: boolean;
  reset: boolean;
  up: boolean;
  down: boolean;
  /** Left and right on a menu card: change a setting (M6.6b). */
  left: boolean;
  right: boolean;
  confirm: boolean;
  back: boolean;
}

const NO_PRESSES: PadPresses = { camera: false, pause: false, ghost: false, reset: false, up: false, down: false, left: false, right: false, confirm: false, back: false };

/** The keyboard and any controller, read together. */
export interface Devices {
  /** What the driver asks for now: the keys held and the first controller with the standard layout, merged. */
  read(): Required<RawInput>;
  /**
   * Buttons for the page that went down since the last call: the controller's Y (camera), Start (pause), X (the ghost)
   * and Back (reset), and on a menu the D-pad or stick up and down, A and B (M4.4).
   */
  presses(): PadPresses;
  /** Counts every key as let go. */
  release(): void;
  /** Stops listening. */
  dispose(): void;
}

/**
 * Listens to the keyboard and polls controllers. A key counts while it is
 * held, but only one pressed while nothing that takes typing or clicks has
 * the focus (a text box, a slider or a button: `wants`). Keys held when the
 * window loses the focus or the page is hidden count as let go.
 *
 * @param wants whether a key press should drive: the page says no outside the driving view
 */
export function createDevices(target: Window, cfg: InputConfig, wants: (event: KeyboardEvent) => boolean): Devices {
  const held = new Set<string>();
  let padWas: PadPresses = NO_PRESSES;

  const down = (event: KeyboardEvent): void => {
    if (!DRIVING_KEYS.has(event.code) || event.ctrlKey || event.metaKey || event.altKey) return;
    const focus = target.document.activeElement;
    if (focus instanceof HTMLInputElement || focus instanceof HTMLTextAreaElement || focus instanceof HTMLSelectElement || focus instanceof HTMLButtonElement) return;
    if (!wants(event)) return;
    // E held since before it counted (a card was open) does not use the item by repeating itself (M9.19). The keys that
    // drive do count again: a driver who holds W through a pause drives on.
    if (event.code === 'KeyE' && event.repeat && !held.has(event.code)) return;
    held.add(event.code);
    // Arrows and Space would otherwise scroll the page or press a button.
    event.preventDefault();
  };
  const up = (event: KeyboardEvent): void => {
    held.delete(event.code);
  };
  const release = (): void => held.clear();
  const hidden = (): void => {
    if (target.document.hidden) release();
  };
  target.addEventListener('keydown', down);
  target.addEventListener('keyup', up);
  target.addEventListener('blur', release);
  target.document.addEventListener('visibilitychange', hidden);

  /** The first controller with the standard layout, as plain numbers. */
  const pad = (): { axes: number[]; buttons: number[] } | null => {
    const pads = typeof target.navigator.getGamepads === 'function' ? target.navigator.getGamepads() : [];
    for (const found of pads) {
      if (found && found.connected && found.mapping === 'standard') {
        return { axes: [...found.axes], buttons: found.buttons.map((button) => button.value) };
      }
    }
    return null;
  };

  return {
    read() {
      const keys = keysToInput(held);
      const reading = pad();
      return reading ? mergeInputs(keys, padToInput(reading.axes, reading.buttons, cfg)) : keys;
    },
    presses() {
      const reading = pad();
      const now: PadPresses = reading
        ? { ...padPresses(reading.buttons), reset: padToInput(reading.axes, reading.buttons, cfg).reset, ...padMenu(reading.axes, reading.buttons) }
        : NO_PRESSES;
      const went = { ...NO_PRESSES };
      for (const name of Object.keys(went) as Array<keyof PadPresses>) went[name] = now[name] && !padWas[name];
      padWas = now;
      return went;
    },
    release,
    dispose() {
      target.removeEventListener('keydown', down);
      target.removeEventListener('keyup', up);
      target.removeEventListener('blur', release);
      target.document.removeEventListener('visibilitychange', hidden);
    },
  };
}
