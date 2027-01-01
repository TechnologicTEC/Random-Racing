import { beforeAll, describe, expect, it } from 'vitest';
import { config } from '../config';
import { generateWorld, type WorldResult } from '../gen';
import type { CarState, RaceTakeover } from './field';
import { makeInput, NEUTRAL_INPUT, type InputRecord } from './input';
import { effectOf } from './items/rules';
import { EFFECT, type ItemNews, type ItemsState, type KartItems } from './items/types';
import type { BodyMotion } from './physics/carBody';
import { loadRapier, type Rapier } from './physics/rapier';
import { raceMetres } from './places';
import { raceSteps } from './race';
import { createRacing, raceToFinish, type Racing, type RacingSetup } from './racers';

/** A race with items (M9.6): the items' rules stepped beside the field, the racers using what they take. Seed 7. */
let rapier: Rapier;
let world: WorldResult;
beforeAll(async () => {
  rapier = await loadRapier();
  world = generateWorld(7, config);
}, 60_000);

const perSecond = config.sim.stepsPerSecond;
const { countdown } = raceSteps(config.sim.race, perSecond);
const EIGHT: RacingSetup = { racers: 7, skill: 'normal', yourSlot: 3, standIn: true, items: { seed: 7 } };
const start = (setup: RacingSetup): Racing => createRacing(rapier, world, config, setup);
const motionOf = (state: BodyMotion): BodyMotion => ({ position: { ...state.position }, rotation: { ...state.rotation }, velocity: { ...state.velocity }, spin: { ...state.spin } });
const raceOf = (state: CarState): RaceTakeover => {
  const race = state.race!;
  return { phase: race.phase, started: race.started, missed: race.missed, laps: race.laps.length, next: race.next, along: state.progress!.along, total: race.total };
};
/** Another computer's news of a kart. */
const news = (over: Partial<ItemNews> & Pick<ItemNews, 'type' | 'kart' | 'clock' | 'item'>): ItemNews => ({ id: 0, along: 0, off: 0, other: -1, ...over });
/** Puts an item in a kart's hand, as news of a box taken does; taken long enough ago to have landed (M9.14). */
const give = (racing: Racing, kart: number, item: ItemNews['item']): void => racing.hear([news({ type: 'take', kart, clock: racing.items()!.clock - racing.itemRules!.steps.roll, item })]);
const run = (racing: Racing, steps: number, input: InputRecord = NEUTRAL_INPUT): void => {
  for (let step = 0; step < steps; step++) racing.step(input);
};

describe('a race with items (M9.6)', () => {
  it('has none unless asked: nothing to read, nothing told, and the button does nothing', () => {
    const plain = start({ racers: 1, skill: 'normal', yourSlot: 0, standIn: true });
    const pressed = start({ racers: 1, skill: 'normal', yourSlot: 0, standIn: true });
    expect(plain.items()).toBeNull();
    expect(plain.itemRules).toBeNull();
    pressed.hear([news({ type: 'take', kart: 0, clock: 0, item: 'gust' })]);
    for (let step = 0; step < countdown + 120; step++) {
      plain.step(NEUTRAL_INPUT);
      pressed.step(makeInput({ item: true }), step + 40);
    }
    expect(pressed.hash()).toBe(plain.hash());
    expect(pressed.hash()).toBe(pressed.field.hash());
    expect(pressed.tell()).toEqual([]);
    plain.free();
    pressed.free();
  });

  it('starts with every box standing and every hand empty, its clock the steps taken, its fingerprint the items too', () => {
    const racing = start(EIGHT);
    expect(racing.items()!.karts.every((kart) => kart.held === null)).toBe(true);
    expect(racing.items()!.boxes).toHaveLength(racing.itemRules!.boxes.length);
    const before = racing.items()!;
    const kept = structuredClone(before);
    run(racing, 10);
    expect(racing.items()!.clock).toBe(10);
    // What was read before is never changed afterwards.
    expect(before).toEqual(kept);
    expect(racing.hash()).not.toBe(racing.field.hash());
    racing.free();
  });

  it('gives each kart as the things on the road are placed by: where it is, its place and how far it has come', () => {
    const racing = start(EIGHT);
    run(racing, countdown + 300);
    const states = racing.field.states();
    const length = racing.itemRules!.length;
    expect(racing.itemKarts()).toEqual(
      states.map((state, k) => ({ along: state.progress!.along, off: state.progress!.off, speed: state.speed, place: racing.places()[k], metres: raceMetres(state, length), racing: true, away: false, press: expect.any(Boolean) })),
    );
    racing.free();
  });

  it('uses nothing for a button held through "go" until it is let go and pressed again', () => {
    const racing = start({ racers: 1, skill: 'easy', yourSlot: 0, items: { seed: 7 } });
    const held = makeInput({ throttle: 1, item: true });
    run(racing, countdown + 5, held);
    give(racing, 0, 'gust');
    run(racing, 60, held);
    expect(racing.items()!.karts[0]).toMatchObject({ held: 'gust', usedAt: -1 });
    run(racing, 1, makeInput({ throttle: 1 }));
    expect(racing.items()!.karts[0]!.held).toBe('gust');
    run(racing, 1, held);
    expect(racing.items()!.karts[0]).toMatchObject({ held: null, used: 'gust', usedAt: racing.items()!.clock });
    racing.free();
  });

  it('uses nothing for a button held with empty hands over a box until it is pressed again', () => {
    // A racer's kart driven by its own inputs, with the button held down all the way to its first box and past it.
    const racing = start({ racers: 0, skill: 'normal', yourSlot: 0, standIn: false, items: { seed: 7 } });
    const leader = start({ racers: 0, skill: 'normal', yourSlot: 0, standIn: true });
    const step = (item: boolean): void => {
      leader.step(NEUTRAL_INPUT);
      racing.step({ ...leader.field.states()[0]!.input, item: item ? 1 : 0 });
    };
    const mine = () => racing.items()!.karts[0]!;
    for (let i = 0; i < 60 * perSecond && mine().held === null; i++) step(true);
    expect(mine().held, 'took a box').not.toBeNull();
    // Held on until what it took has landed, and past that.
    for (let i = 0; i < racing.itemRules!.steps.roll + 30; i++) step(true);
    expect(mine().usedAt).toBe(-1);
    step(false);
    step(true);
    expect(mine().usedAt).toBe(racing.items()!.clock);
    racing.free();
    leader.free();
  }, 60_000);

  it('does to the kart what its item does: a Gust takes it past its own top speed, a hit slows it', () => {
    const racing = start({ racers: 0, skill: 'normal', yourSlot: 0, standIn: false, items: { seed: 7 } });
    const plain = start({ racers: 0, skill: 'normal', yourSlot: 0, standIn: false });
    const go = makeInput({ throttle: 1 });
    const both = (item: 0 | 1, steps: number): void => {
      for (let i = 0; i < steps; i++) {
        racing.step({ ...go, item });
        plain.step(go);
      }
    };
    both(0, countdown + 60);
    give(racing, 0, 'gust');
    both(0, 1);
    both(1, 90);
    const speeds = (): [number, number] => [racing.field.states()[0]!.speed, plain.field.states()[0]!.speed];
    expect(speeds()[0], 'with a gust').toBeGreaterThan(speeds()[1] + 3);
    // Seaweed from nobody the kart knows, laid just in front of it.
    const { along, off } = racing.field.states()[0]!.progress!;
    racing.hear([news({ type: 'use', kart: 0, clock: racing.items()!.clock - 100, item: 'seaweed', id: 9, along: along + 3, off })]);
    racing.tell();
    const [before] = speeds();
    both(0, 50);
    expect(racing.tell().map((told) => told.type)).toEqual(['hit']);
    expect(speeds()[0], `after a hit at ${before.toFixed(1)} m/s`).toBeLessThan(Math.min(before - 5, config.items.hit.to * config.car.engine.topSpeed + 0.5));
    // Told once, then forgotten.
    expect(racing.tell()).toEqual([]);
    racing.free();
    plain.free();
  });

  it('hits no kart that waits to be put back, is put back on this step or passes through the others, and does again after', () => {
    const racing = start({ racers: 0, skill: 'normal', yourSlot: 0, standIn: false, items: { seed: 7 } });
    run(racing, countdown + 60, makeInput({ throttle: 1 }));
    expect(racing.itemKarts()[0]!.away).toBe(false);
    // R: put back on that step, then passing through for its 1.5 s.
    const weed = (id: number): void => {
      const { along, off } = racing.field.states()[0]!.progress!;
      racing.hear([news({ type: 'use', kart: 0, clock: racing.items()!.clock - 100, item: 'seaweed', id, along, off })]);
    };
    weed(1);
    racing.step(makeInput({ reset: true }));
    const passing = Math.round(config.racers.passThrough * perSecond);
    weed(2);
    for (let step = 1; step < passing; step++) {
      expect(racing.itemKarts()[0]!.away, `step ${step}`).toBe(true);
      racing.step(NEUTRAL_INPUT);
    }
    expect(racing.tell()).toEqual([]);
    racing.step(NEUTRAL_INPUT);
    racing.step(NEUTRAL_INPUT);
    expect(racing.itemKarts()[0]!.away).toBe(false);
    expect(racing.tell().map((told) => told.type)).toEqual(['hit']);
    racing.free();
  });

  it('gives seed 7 with items the fingerprint it was first given, every kart finishing', () => {
    // The race of `players.test.ts` (582bdc7e without items), its items dealt from seed 7.
    const result = raceToFinish(rapier, world, config, EIGHT);
    expect(result.totals.every((total) => total !== null)).toBe(true);
    expect(result.hash).toBe('c1260a05');
  }, 180_000);

  it('runs the same twice, step for step, and otherwise with another seed for its items', () => {
    const race = (seed: number): { hashes: string[]; items: ItemsState } => {
      const racing = start({ ...EIGHT, items: { seed } });
      const hashes: string[] = [];
      for (let step = 0; step < countdown + 25 * perSecond; step++) {
        racing.step(NEUTRAL_INPUT);
        if (step % 100 === 0) hashes.push(racing.hash());
      }
      const items = racing.items()!;
      racing.free();
      return { hashes, items };
    };
    const [once, again, other] = [race(7), race(7), race(8)];
    expect(again).toEqual(once);
    expect(once.items.karts.some((kart) => kart.tookAt >= 0), 'boxes taken').toBe(true);
    expect(other.hashes[other.hashes.length - 1]).not.toBe(once.hashes[once.hashes.length - 1]);
    expect(other.items.karts.map((kart) => [kart.held, kart.used])).not.toEqual(once.items.karts.map((kart) => [kart.held, kart.used]));
  }, 60_000);

  it("steps by the clock given, never judging another computer's kart but showing what it is told of it", () => {
    // Kart 1 is another computer's, stepped along a recorded race; seaweed lies in its way and boxes too.
    const steps = countdown + 20 * perSecond;
    const setup: RacingSetup = { racers: 2, skill: 'normal', yourSlot: 0, standIn: true };
    const recorded = start(setup);
    const sent: { motion: BodyMotion; race: RaceTakeover }[] = [];
    for (let step = 0; step < steps; step++) {
      recorded.step(NEUTRAL_INPUT);
      const state = recorded.field.states()[1]!;
      sent.push({ motion: motionOf(state), race: raceOf(state) });
    }
    recorded.free();
    const racing = start({ ...setup, players: [0, 1], racers: 1, grid: [0, 1, 2], remote: [false, true, false], items: { seed: 7 } });
    const LATE = 5000;
    /** Whether kart 1 has driven through a box here. */
    let crossed = false;
    for (let step = 0; step < steps; step++) {
      racing.field.moveRemote(1, sent[step]!.motion, false, sent[step]!.race);
      const clock = LATE + step + 1;
      if (step === countdown + 5 * perSecond) {
        const { along } = racing.field.states()[1]!.progress!;
        racing.hear([news({ type: 'take', kart: 1, clock: clock - 2, item: 'coconut' }), news({ type: 'use', kart: 1, clock: clock - 1, item: 'seaweed', id: 77, along: along + 30, off: racing.field.states()[1]!.progress!.off })]);
      }
      racing.step(NEUTRAL_INPUT, clock);
      expect(racing.items()!.clock).toBe(clock);
      const there = racing.itemKarts()[1]!;
      crossed ||= racing.itemRules!.boxes.some((box) => Math.abs(there.along - box.along) <= config.items.rows.reach && Math.abs(there.off - box.off) <= config.items.rows.reach);
      if (step === countdown + 5 * perSecond) expect(racing.items()!.things).toContainEqual(expect.objectContaining({ owner: 1, id: 77, kind: 'seaweed' }));
    }
    // Nothing was decided here for kart 1, which drove over the seaweed and through a box.
    expect(crossed).toBe(true);
    const told = racing.tell();
    expect(told.length).toBeGreaterThan(0);
    expect(told.every((item) => item.kart !== 1)).toBe(true);
    expect(racing.items()!.karts[1]).toMatchObject({ usedAt: LATE + countdown + 5 * perSecond, hitAt: -1 });
    racing.free();
  }, 60_000);

  it('judges a kart no more once it is handed to another computer, and again once taken over', () => {
    const racing = start({ racers: 1, skill: 'normal', yourSlot: 0, standIn: true, items: { seed: 7 } });
    run(racing, countdown + 60);
    const hand = (): void => {
      const state = racing.field.states()[1]!;
      racing.field.moveRemote(1, motionOf(state), false, raceOf(state));
    };
    const weedOn = (id: number): void => {
      const { along, off } = racing.field.states()[1]!.progress!;
      racing.hear([news({ type: 'use', kart: 0, clock: racing.items()!.clock - 5, item: 'seaweed', id, along, off })]);
    };
    hand();
    racing.tell();
    weedOn(1);
    run(racing, 1);
    expect(racing.tell()).toEqual([]);
    const state = racing.field.states()[1]!;
    racing.takeOver(1, { motion: motionOf(state), race: raceOf(state), clock: 60 });
    weedOn(2);
    run(racing, 1);
    expect(racing.tell().map((told) => [told.type, told.kart])).toContainEqual(['hit', 1]);
    racing.free();
  });

  it('takes a kart over with what is known of it here, or with its record where nothing is', () => {
    const racing = start({ racers: 2, skill: 'hard', yourSlot: 0, remote: [false, true, true], items: { seed: 7 } });
    run(racing, countdown + 60);
    const from = (k: number) => {
      const state = racing.field.states()[k]!;
      return { motion: motionOf(state), race: { ...raceOf(state), phase: 'racing' as const }, clock: 61 };
    };
    for (const k of [1, 2]) racing.field.moveRemote(k, from(k).motion, false, from(k).race);
    const now = racing.items()!.clock;
    racing.hear([news({ type: 'take', kart: 1, clock: now - 50, item: 'seaweed' })]);
    run(racing, 1);
    // Its box was heard of since the record was taken, so what it holds is known; nothing it used was, so its bubble is believed.
    racing.takeOver(1, from(1), { held: 'gale', effect: EFFECT.bubble, clock: now - 60 }, now + 1);
    expect(racing.items()!.karts[1]).toMatchObject({ held: 'seaweed', tookAt: now - 50, bubbleUntil: now + 1 + racing.itemRules!.steps.bubble });
    racing.takeOver(2, from(2), { held: 'gull', effect: EFFECT.bubble | EFFECT.gale | EFFECT.spun, clock: now - 3 }, now + 1);
    const { steps } = racing.itemRules!;
    expect(racing.items()!.karts[2]).toMatchObject({ held: 'gull', tookAt: now - 3, bubbleUntil: now + 1 + steps.bubble, galeUntil: now + 1 + steps.gale, gustUntil: -1, hitAt: now + 1 });
    racing.free();
  });

  /** A race of a player and a racer on their way, the racer's kart moved from the network. */
  const withRemote = (skill: RacingSetup['skill'] = 'hard') => {
    const racing = start({ racers: 1, skill, yourSlot: 0, remote: [false, true], items: { seed: 7 } });
    const race = (): RaceTakeover => ({ ...raceOf(racing.field.states()[1]!), phase: 'racing' });
    const move = (passing = false): void => racing.field.moveRemote(1, motionOf(racing.field.states()[1]!), passing, race());
    const from = () => ({ motion: motionOf(racing.field.states()[1]!), race: race(), clock: 61 });
    run(racing, countdown + 60);
    move();
    return { racing, move, from };
  };

  it('takes a kart over late in the race, before any step here, by the shared step: what acts on it runs on and its item is not old', () => {
    // A page reloaded at step 5000: its items' clock still says 0.
    const racing = start({ racers: 1, skill: 'normal', yourSlot: 0, remote: [false, true], items: { seed: 7 } });
    const state = racing.field.states()[1]!;
    const race: RaceTakeover = { ...raceOf(state), phase: 'racing' };
    racing.field.moveRemote(1, motionOf(state), false, race);
    racing.takeOver(1, { motion: motionOf(state), race, clock: 5000 - countdown }, { held: 'bubble', effect: EFFECT.gale | EFFECT.bubble | EFFECT.spun, clock: 4990 }, 5000);
    racing.step(NEUTRAL_INPUT, 5001);
    const { steps } = racing.itemRules!;
    const kart = (): KartItems => racing.items()!.karts[1]!;
    expect(kart()).toMatchObject({ held: 'bubble', tookAt: 4990, galeUntil: 5000 + steps.gale, bubbleUntil: 5000 + steps.bubble, hitAt: 5000, usedAt: -1 });
    expect(effectOf(kart(), 5001, racing.itemRules!)).toBe(EFFECT.gale | EFFECT.bubble | EFFECT.spun);
    // A Normal racer waits at least 1.5 s with an item: it has held this one for a moment, not for 80 s.
    for (let clock = 5002; clock < 4990 + 1.4 * perSecond; clock++) racing.step(NEUTRAL_INPUT, clock);
    expect(kart()).toMatchObject({ held: 'bubble', usedAt: -1 });
    racing.free();
  });

  it('believes a record newer than all it has heard of a kart it takes over: a Gull used and a Bubble popped while nothing got through', () => {
    const { racing, from } = withRemote();
    const now = racing.items()!.clock;
    racing.hear([news({ type: 'take', kart: 1, clock: now - 40, item: 'bubble' }), news({ type: 'use', kart: 1, clock: now - 30, item: 'bubble' }), news({ type: 'take', kart: 1, clock: now - 20, item: 'gull' })]);
    run(racing, 1);
    expect(racing.items()!.karts[1]).toMatchObject({ held: 'gull', bubbleUntil: now - 30 + racing.itemRules!.steps.bubble });
    racing.takeOver(1, from(), { held: null, effect: 0, clock: now - 5 }, now + 1);
    expect(racing.items()!.karts[1]).toMatchObject({ held: null, bubbleUntil: -1 });
    run(racing, 30);
    expect(racing.tell().filter((told) => told.type === 'use')).toEqual([]);
    racing.free();
  });

  it('counts news still waiting for its step when it takes a kart over: the box and the step it was taken are not lost', () => {
    const { racing, from } = withRemote('normal');
    const now = racing.items()!.clock;
    racing.hear([news({ type: 'take', kart: 1, clock: now - 4, item: 'gull', id: 2 })]);
    racing.takeOver(1, from(), { held: 'gull', effect: 0, clock: now - 2 }, now);
    run(racing, 1);
    expect(racing.items()!.karts[1]).toMatchObject({ held: 'gull', tookAt: now - 4 });
    expect(racing.items()!.boxes[2]!.backAt).toBe(now - 4 + racing.itemRules!.steps.back);
    racing.free();
  });

  it("puts right what another computer's kart holds from a record newer than its news, after the news that came with it", () => {
    const { racing, move } = withRemote();
    const kart = (): KartItems => racing.items()!.karts[1]!;
    const step = (held: ItemNews['item'] | null, clock: number): void => {
      move();
      racing.correct(1, { held, effect: 0, clock });
      run(racing, 1);
    };
    const now = racing.items()!.clock;
    // The news of its box came with the record: the news counts, with its own step.
    racing.hear([news({ type: 'take', kart: 1, clock: now - 4, item: 'gust' })]);
    step('gust', now - 3);
    expect(kart()).toMatchObject({ held: 'gust', tookAt: now - 4 });
    // An older record changes nothing.
    step(null, now - 6);
    expect(kart().held).toBe('gust');
    // It used it and took another, and no news of either came.
    step(null, now);
    expect(kart().held).toBeNull();
    step('seaweed', now + 3);
    expect(kart()).toMatchObject({ held: 'seaweed', tookAt: now + 3 });
    // Never a kart driven here.
    give(racing, 0, 'gale');
    racing.correct(0, { held: null, effect: 0, clock: now + 100 });
    run(racing, 1);
    expect(racing.items()!.karts[0]!.held).toBe('gale');
    racing.free();
  });

  it('counts an item known only from a record as landed, and one whose box was heard of as rolling still, taken over or not (M9.17)', () => {
    const { racing, move, from } = withRemote();
    const { roll } = racing.itemRules!.steps;
    const kart = (): KartItems => racing.items()!.karts[1]!;
    const now = racing.items()!.clock;
    racing.correct(1, { held: 'seaweed', effect: 0, clock: now });
    run(racing, 1);
    expect(kart()).toMatchObject({ held: 'seaweed', tookAt: now, readyAt: now });
    move();
    racing.hear([news({ type: 'take', kart: 1, clock: now + 1, item: 'gale', id: 2 })]);
    racing.correct(1, { held: 'gale', effect: 0, clock: now + 2 });
    run(racing, 1);
    expect(kart()).toMatchObject({ held: 'gale', tookAt: now + 1, readyAt: now + 1 + roll });
    racing.takeOver(1, from(), { held: 'gale', effect: 0, clock: now + 2 }, now + 2);
    expect(kart()).toMatchObject({ held: 'gale', readyAt: now + 1 + roll });
    // A Hard racer uses a Gale the moment it may: not before it has landed, so its press is not lost.
    run(racing, roll + 60);
    expect(racing.tell().filter((told) => told.type === 'use' && told.kart === 1).map((told) => told.item)).toEqual(['gale']);
    expect(kart().usedAt).toBeGreaterThanOrEqual(now + 1 + roll);
    racing.free();
  });

  it('does not give a robbed kart its item back for a record older than the robbery, driven elsewhere or taken over; a newer one counts (M9.17)', () => {
    const { racing, move, from } = withRemote();
    const kart = (): KartItems => racing.items()!.karts[1]!;
    const now = racing.items()!.clock;
    racing.hear([news({ type: 'take', kart: 1, clock: now - 20, item: 'gull' }), news({ type: 'rob', kart: 1, clock: now - 4, item: 'gull', other: 0 })]);
    racing.correct(1, { held: 'gull', effect: 0, clock: now - 5 });
    run(racing, 1);
    expect(kart()).toMatchObject({ held: null, robbedAt: now - 4 });
    expect(racing.items()!.karts[0]).toMatchObject({ held: 'gull', tookAt: now - 4, readyAt: now - 4 });
    move();
    racing.correct(1, { held: 'crab', effect: 0, clock: now - 3 });
    run(racing, 1);
    expect(kart()).toMatchObject({ held: 'crab', tookAt: now - 3, readyAt: now - 3 });
    // Robbed again; then taken over by a record from before that, which still tells of its Bubble.
    racing.hear([news({ type: 'rob', kart: 1, clock: now + 1, item: 'crab', other: 0 })]);
    racing.takeOver(1, from(), { held: 'crab', effect: EFFECT.bubble, clock: now }, now + 2);
    expect(kart()).toMatchObject({ held: null, bubbleUntil: now + 2 + racing.itemRules!.steps.bubble });
    racing.free();
  });

  it("keeps what a Parrot brought a kart while its own records may not know of it, then believes them; told again, it is as it was (M9.17)", () => {
    const { racing, move, from } = withRemote();
    const kart = (): KartItems => racing.items()!.karts[1]!;
    const told = (held: ItemNews['item'] | null, clock: number): void => {
      move();
      racing.correct(1, { held, effect: 0, clock });
      run(racing, 1);
    };
    const first = racing.items()!.clock;
    const loot = news({ type: 'rob', kart: 0, clock: first - 10, item: 'gull', other: 1 });
    racing.hear([news({ type: 'take', kart: 1, clock: first - 300, item: 'parrot' }), news({ type: 'use', kart: 1, clock: first - 130, item: 'parrot', id: 5, other: 0 }), loot]);
    // The first records after the robbery were sent before it was heard of there.
    for (let k = 0; k < perSecond; k++) {
      told(null, racing.items()!.clock);
      expect(kart(), `step ${k}`).toMatchObject({ held: 'gull', tookAt: first - 10, readyAt: first - 10 });
    }
    // Over a second after: it was used, or never came.
    run(racing, 5);
    told(null, racing.items()!.clock);
    expect(kart().held).toBeNull();
    // The robbed kart's computer says it again: the same item with the same stamps, and time to hear of it once more.
    racing.hear([{ ...loot }]);
    told(null, racing.items()!.clock);
    expect(kart()).toMatchObject({ held: 'gull', tookAt: first - 10, readyAt: first - 10 });
    // Taken over then, with such a record: kept.
    racing.takeOver(1, from(), { held: null, effect: 0, clock: racing.items()!.clock }, racing.items()!.clock + 1);
    expect(kart()).toMatchObject({ held: 'gull', tookAt: first - 10 });
    racing.free();
  });

  it('believes at once a record of a kart a Parrot brought something that says it holds something else (M9.17)', () => {
    const { racing } = withRemote();
    const now = racing.items()!.clock;
    racing.hear([news({ type: 'rob', kart: 0, clock: now - 10, item: 'gull', other: 1 })]);
    racing.correct(1, { held: 'wave', effect: 0, clock: now - 2 });
    run(racing, 1);
    expect(racing.items()!.karts[1]).toMatchObject({ held: 'wave', tookAt: now - 2, readyAt: now - 2 });
    racing.free();
  });

  it('marks a kart gone from the race, and back: the next one ahead of it is then what a gull flies to', () => {
    const racing = start({ racers: 2, skill: 'normal', yourSlot: 2, standIn: false, items: { seed: 7 } });
    run(racing, countdown + 5);
    const places = racing.places();
    expect(places[0]).toBe(3);
    const [first, second] = [places.indexOf(1), places.indexOf(2)];
    racing.gone(second, true);
    expect(racing.itemKarts().map((kart) => kart.gone === true)).toEqual([0, 1, 2].map((k) => k === second));
    give(racing, 0, 'gull');
    run(racing, 1);
    run(racing, 1, makeInput({ item: true }));
    expect(racing.items()!.things).toContainEqual(expect.objectContaining({ kind: 'gull', owner: 0, target: first }));
    racing.gone(second, false);
    expect(racing.itemKarts().every((kart) => kart.gone !== true)).toBe(true);
    racing.free();
  });

  it('counts a kart taken over while passing through the others as away for as long as one put back, and no longer', () => {
    const { racing, move, from } = withRemote();
    const passing = Math.round(config.racers.passThrough * perSecond);
    move(true);
    run(racing, 1);
    expect(racing.itemKarts()[1]!.away).toBe(true);
    racing.takeOver(1, from());
    const weed = (id: number): void => {
      const { along, off } = racing.field.states()[1]!.progress!;
      racing.hear([news({ type: 'use', kart: 0, clock: racing.items()!.clock - 5, item: 'seaweed', id, along, off })]);
    };
    for (let step = 0; step < passing; step++) {
      expect(racing.itemKarts()[1]!.away, `step ${step}`).toBe(true);
      weed(step);
      run(racing, 1);
    }
    expect(racing.tell().filter((told) => told.kart === 1)).toEqual([]);
    expect(racing.itemKarts()[1]!.away).toBe(false);
    weed(999);
    run(racing, 2);
    expect(racing.tell().map((told) => [told.type, told.kart])).toContainEqual(['hit', 1]);
    racing.free();
  });
});
