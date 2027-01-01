import { beforeAll, describe, expect, it } from 'vitest';
import { config } from '../config';
import { createItemRules, startItems, stepItems, type ItemRules } from '../sim/items/rules';
import type { ItemNews } from '../sim/items/types';
import { generateWorld } from '../gen';
import { createItemButton, padInUse } from './itemButton';

/** A frame: what the steps are given, then whether any was taken. */
const frame = (button: ReturnType<typeof createItemButton>, held: boolean, stepped: boolean): boolean => {
  const given = button.read(held);
  button.taken(stepped);
  return given;
};

describe('the item button between frames and steps (M9.9)', () => {
  it('gives nothing until it is pressed, and the button as it is held after', () => {
    const button = createItemButton();
    expect(frame(button, false, true)).toBe(false);
    button.press();
    expect(frame(button, true, true)).toBe(true);
    expect(frame(button, true, true)).toBe(true);
    expect(frame(button, false, true)).toBe(false);
  });

  it('keeps a tap that came and went between two frames until a step has used it, then no longer', () => {
    const button = createItemButton();
    button.press();
    // Let go before the frame, and three frames that take no step.
    for (let k = 0; k < 3; k++) expect(frame(button, false, false)).toBe(true);
    expect(frame(button, false, true)).toBe(true);
    expect(frame(button, false, true)).toBe(false);
  });

  it('keeps a press seen only in a frame that took no step (a controller, which says nothing between frames)', () => {
    const button = createItemButton();
    expect(frame(button, true, false)).toBe(true);
    expect(frame(button, false, false)).toBe(true);
    expect(frame(button, false, true)).toBe(true);
    expect(frame(button, false, true)).toBe(false);
  });

  it('lets go for a step before a second tap, so the rules see it go down again', () => {
    const button = createItemButton();
    button.press();
    expect(frame(button, true, true)).toBe(true);
    // Let go and pressed again before the next frame: held both times it is looked at.
    button.press();
    expect(frame(button, true, false)).toBe(false);
    expect(frame(button, true, true)).toBe(false);
    expect(frame(button, true, true)).toBe(true);
    expect(frame(button, false, true)).toBe(false);
  });

  it('forgets a tap when told to (paused, a new race)', () => {
    const button = createItemButton();
    button.press();
    button.clear();
    expect(frame(button, false, true)).toBe(false);
  });
});

describe('the item button held as a card closes or a race begins (M9.11)', () => {
  it('counts for nothing until it has been let go, as it was pressed under the card', () => {
    const button = createItemButton();
    button.clear();
    for (let k = 0; k < 3; k++) expect(frame(button, true, true)).toBe(false);
    expect(frame(button, false, true)).toBe(false);
    expect(frame(button, true, true)).toBe(true);
  });

  it('counts at once when its key is pressed anew', () => {
    const button = createItemButton();
    button.clear();
    button.press();
    expect(frame(button, true, true)).toBe(true);
  });
});

/**
 * A press while what a box gave still rolls is lost, by the rules; and on the page so is all of it: the item is used by
 * the first press after it has landed, and by nothing before. Played here through the button and the rules together, a
 * step a frame, with a box's item landing at step `LANDS`.
 */
describe('the item button while an item rolls (M9.19)', () => {
  let rules: ItemRules;
  beforeAll(() => {
    rules = createItemRules(generateWorld(7, config), config, 7);
  }, 60_000);
  const TOOK = 10;

  /** The step the item was used on, or null; `down` and `held` say what the driver does in the frame before each step, after the box. */
  const usedAt = (steps: number, taps: (sinceLanded: number) => boolean, held: (sinceLanded: number) => boolean, stepped: (sinceLanded: number) => boolean = () => true): number | null => {
    const button = createItemButton();
    const kart = { along: 500, off: 0, speed: 40, place: 1, metres: 500, racing: true, away: false, press: false };
    const take: ItemNews = { type: 'take', kart: 0, clock: TOOK, item: 'gust', id: 9999, along: 0, off: 0, other: -1 };
    let state = stepItems(startItems(rules, 1), { clock: TOOK, karts: [kart], judged: [true], heard: [take] }, rules).state;
    const lands = TOOK + rules.steps.roll;
    for (let clock = TOOK + 1; clock <= lands + steps; clock++) {
      const at = clock - lands;
      if (taps(at)) button.press();
      const press = button.read(held(at));
      if (stepped(at)) state = stepItems(state, { clock, karts: [{ ...kart, press }], judged: [true], heard: [] }, rules).state;
      button.taken(stepped(at));
    }
    return state.karts[0]!.usedAt < 0 ? null : state.karts[0]!.usedAt - lands;
  };
  const never = (): boolean => false;

  it('loses a tap made while it rolls: nothing is used by itself later', () => {
    expect(usedAt(300, (at) => at === -60, never)).toBeNull();
    expect(usedAt(300, (at) => at === -2, never)).toBeNull();
    // Tapped again and again, all of it before it lands.
    expect(usedAt(300, (at) => at < -1 && at % 7 === 0, never)).toBeNull();
    // By a controller, whose press is seen only as it is held.
    expect(usedAt(300, never, (at) => at > -40 && at < -30)).toBeNull();
  });

  it('uses the item with the first press once it has landed, whatever was pressed before', () => {
    expect(usedAt(300, (at) => at === 1, never)).toBe(1);
    expect(usedAt(300, (at) => at === -60 || at === 30, never)).toBe(30);
    // One tapping five times a second all through gets it used by the first tap after.
    expect(usedAt(300, (at) => (at + 500) % 12 === 3, never)).toBe(7);
  });

  it('does not take a button held since the roll for a press, but works as soon as it is let go and pressed', () => {
    expect(usedAt(300, (at) => at === -30, (at) => at >= -30)).toBeNull();
    expect(usedAt(300, (at) => at === -30 || at === 21, (at) => (at >= -30 && at < 20) || at >= 21)).toBe(21);
    expect(usedAt(300, never, (at) => (at >= -30 && at < 20) || at >= 21)).toBe(21);
  });

  it('does not keep a tap over frames that take no step until the item has landed', () => {
    // The page held up from the tap to well after: at most the step it would have been given to is late, and it is lost there.
    expect(usedAt(300, (at) => at === -60, never, (at) => at < -60 || at >= -20)).toBeNull();
  });
});

describe('whether a controller is being used (M9.9)', () => {
  const still = { axes: [0.02, -0.05, 0, 0], buttons: Array.from({ length: 17 }, () => 0) };
  const pressed = (button: number, value = 1) => ({ ...still, buttons: still.buttons.map((_, k) => (k === button ? value : 0)) });
  const pad = (reading: { axes: number[]; buttons: number[] }, over: object = {}) => ({ connected: true, mapping: 'standard', axes: reading.axes, buttons: reading.buttons.map((value) => ({ value })), ...over });

  it('is with a button down, a trigger pressed or a stick past its dead zone', () => {
    expect(padInUse([pad(pressed(4))], config.input)).toBe(true);
    expect(padInUse([pad(pressed(7, 0.6))], config.input)).toBe(true);
    expect(padInUse([null, pad({ ...still, axes: [-0.7, 0, 0, 0] })], config.input)).toBe(true);
  });

  it('is not at rest, without one, or with one of another layout', () => {
    expect(padInUse([pad(still)], config.input)).toBe(false);
    expect(padInUse([], config.input)).toBe(false);
    expect(padInUse([null], config.input)).toBe(false);
    expect(padInUse([pad(pressed(4), { mapping: '' })], config.input)).toBe(false);
    expect(padInUse([pad(pressed(4), { connected: false })], config.input)).toBe(false);
  });
});
