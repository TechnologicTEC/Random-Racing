import { describe, expect, it } from 'vitest';
import { config } from '../config';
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
