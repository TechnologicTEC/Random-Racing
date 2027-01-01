import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { config } from '../config';
import { createDevices, type Devices } from './devices';

/** As much of a page as `createDevices` listens to: a window and its document, with nothing in focus and no controller. */
function fakeWindow(): Window {
  const target = new EventTarget() as unknown as { document: object; navigator: object } & Window;
  Object.assign(target, { document: Object.assign(new EventTarget(), { activeElement: null, hidden: false }), navigator: {} });
  return target;
}

describe('a key held as a card closes (M9.19)', () => {
  let target: Window;
  let devices: Devices;
  /** Whether a card is open: then no key drives. */
  let card: boolean;
  const key = (type: 'keydown' | 'keyup', code: string, repeat = false): void => {
    target.dispatchEvent(Object.assign(new Event(type, { cancelable: true }), { code, repeat }));
  };
  beforeEach(() => {
    for (const element of ['HTMLInputElement', 'HTMLTextAreaElement', 'HTMLSelectElement', 'HTMLButtonElement']) vi.stubGlobal(element, class {});
    target = fakeWindow();
    card = false;
    devices = createDevices(target, config.input, () => !card);
  });
  afterEach(() => vi.unstubAllGlobals());

  it('does not use the item by the key’s own repeats, only once it is let go and pressed again', () => {
    card = true;
    key('keydown', 'KeyE');
    card = false;
    for (let k = 0; k < 3; k++) key('keydown', 'KeyE', true);
    expect(devices.read().item).toBe(false);
    key('keyup', 'KeyE');
    key('keydown', 'KeyE');
    expect(devices.read().item).toBe(true);
    // Its repeats while it counts change nothing.
    key('keydown', 'KeyE', true);
    expect(devices.read().item).toBe(true);
    key('keyup', 'KeyE');
    expect(devices.read().item).toBe(false);
  });

  it('drives on with a driving key held, as before there were items', () => {
    key('keydown', 'KeyW');
    card = true;
    devices.release();
    expect(devices.read().throttle).toBe(0);
    card = false;
    key('keydown', 'KeyW', true);
    expect(devices.read().throttle).toBe(1);
  });
});
