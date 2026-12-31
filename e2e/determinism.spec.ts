import { expect, test } from '@playwright/test';
import { config } from '../src/config';
import { generateTrack, generateWorld, hashTrack, hashWorld } from '../src/gen';
import { makeInput, unpackInput } from '../src/sim/input';
import { dropFingerprint } from '../src/sim/physics/proof';
import { loadRapier } from '../src/sim/physics/rapier';
import { scriptedFingerprint } from '../src/sim/script';
import { botRecord } from '../src/sim/bot/bot';
import { hashHandling, packRun, recordRun } from '../src/sim/record';
import { raceToFinish, type RacingSetup } from '../src/sim/racers';
import { createSim } from '../src/sim/sim';
import { checkpointCount } from '../src/sim/track/progress';
import { createBot, lapRun, raceRun } from '../src/testing/botDriver';

/**
 * Pillar 5, "same seed, same everything": the track a seed produces must be
 * identical in every browser and in Node. The fingerprint covers every
 * candidate's shape, verdict and score, so any difference at all shows up.
 * The browser generates in its Web Worker, so this also covers the worker.
 */
const SEEDS = [0, 1, 2, 3, 7, 42, 100, 999, 1234, 2024, 4096, 9001, 12345, 31337, 48213, 65535, 77777, 99999, 123456789, 4294967295];

test('this browser generates exactly the same tracks as Node', async ({ page, browserName }) => {
  const expected = SEEDS.map((seed) => hashTrack(generateTrack(seed, config)));

  // In the lab, which needs no 3D drawing, so three browsers at a time stay quick.
  await page.goto('/?lab=1&seed=1&dev=1');
  await expect(page.locator('body')).toHaveAttribute('data-lab-ready', 'true');
  const actual = await page.evaluate((seeds) => Promise.all(seeds.map((seed) => window.seedCircuit.hashFor(seed))), SEEDS);

  expect(actual, `track fingerprints in ${browserName}`).toEqual(expected);
});

test('this browser generates exactly the same islands as Node', async ({ page, browserName }) => {
  const seeds = [1, 42, 48213, 4294967295];
  const expected = seeds.map((seed) => hashWorld(generateWorld(seed, config)));

  await page.goto('/?lab=1&seed=1&dev=1');
  await expect(page.locator('body')).toHaveAttribute('data-lab-ready', 'true');
  const actual = await page.evaluate((list) => Promise.all(list.map((seed) => window.seedCircuit.worldHashFor(seed))), seeds);

  expect(actual, `world fingerprints in ${browserName}`).toEqual(expected);
});

test('the physics in this browser gives exactly the same result as in Node', async ({ page, browserName }) => {
  // A box thrown tumbling down the start straight of a mountain seed and a hilly one, for ten seconds each
  // (sim/physics/proof.ts). It only matches if every contact, bounce and turn came out the same, bit for bit.
  const seeds = [1, 7];
  const rapier = await loadRapier();
  const expected = seeds.map((seed) => dropFingerprint(rapier, generateWorld(seed, config)));

  await page.goto('/?lab=1&seed=1&dev=1');
  await expect(page.locator('body')).toHaveAttribute('data-lab-ready', 'true');
  const actual = await page.evaluate((list) => Promise.all(list.map((seed) => window.seedCircuit.physicsHashFor(seed))), seeds);

  expect(actual, `physics fingerprints in ${browserName}`).toEqual(expected);
});

test('the simulation in this browser gives exactly the same result as in Node', async ({ page, browserName }) => {
  // The car put on the start line of a seed with a sloped start and of a hilly one, and ten seconds of a scripted
  // driver's inputs (sim/script.ts). The fingerprint is mixed twice a second, so it only matches if the physics
  // and our own sums on top of it agreed all the way.
  const seeds = [42, 7];
  const rapier = await loadRapier();
  const expected = seeds.map((seed) => scriptedFingerprint(rapier, generateWorld(seed, config), config));

  await page.goto('/?lab=1&seed=1&dev=1');
  await expect(page.locator('body')).toHaveAttribute('data-lab-ready', 'true');
  const actual = await page.evaluate((list) => Promise.all(list.map((seed) => window.seedCircuit.simHashFor(seed))), seeds);

  expect(actual, `simulation fingerprints in ${browserName}`).toEqual(expected);
});

/**
 * Step 9c: the bot's lap with slides on seeds 1 (mountain) and 7 (hilly), worked out in Node and replayed on the 3D
 * page through `drive.replay`, 600 steps at a time. The page's simulation must reach the same fingerprint as Node's
 * after every 600 steps, so a mismatch says when it went wrong. Every drift, boost, wall bump and checkpoint of the lap
 * goes through the same sums in both.
 */
const REPLAY_CHUNK = 600;

/** In Node: the sliding lap's packed inputs, and the fingerprint after each chunk of them and at the end. */
async function slidingLap(seed: number): Promise<{ inputs: number[]; hashes: string[]; checkpoints: number }> {
  const rapier = await loadRapier();
  const world = generateWorld(seed, config);
  const run = lapRun(rapier, world, config, createBot(world, config, { slide: true }), 1);
  expect(run.laps, `the bot finished its lap of seed ${seed} in Node`).toHaveLength(1);
  // The same inputs again, unpacked as the page will have them, with the fingerprint after each chunk.
  const sim = createSim(rapier, world, config);
  const hashes: string[] = [];
  for (let i = 0; i < run.inputs.length; i++) {
    sim.step(unpackInput(run.inputs[i]!));
    if ((i + 1) % REPLAY_CHUNK === 0 || i === run.inputs.length - 1) hashes.push(sim.hash());
  }
  sim.free();
  return { inputs: run.inputs, hashes, checkpoints: checkpointCount(world.track.candidates[world.track.winnerIndex]!.line, config.sim.progress) };
}

for (const seed of [1, 7]) {
  test(`the bot's lap with slides on seed ${seed} gives the same fingerprint in this browser as in Node`, async ({ page, browserName }) => {
    test.setTimeout(180_000);
    const node = await slidingLap(seed);
    await page.goto(`/?seed=${seed}&still=1&mode=free`);
    await expect(page.locator('body')).toHaveAttribute('data-world-ready', 'true', { timeout: 45_000 });
    await expect(page.locator('body')).toHaveAttribute('data-drive-step', /\d+/, { timeout: 30_000 });
    let passed = 0;
    for (let k = 0; k < node.hashes.length; k++) {
      const chunk = node.inputs.slice(k * REPLAY_CHUNK, (k + 1) * REPLAY_CHUNK);
      const state = await page.evaluate((list) => window.seedCircuit.drive!.replay(list), chunk);
      passed = state.progress!.passed;
      const hash = await page.evaluate(() => window.seedCircuit.drive!.hash());
      expect(hash, `seed ${seed} in ${browserName} after ${k * REPLAY_CHUNK + chunk.length} steps`).toBe(node.hashes[k]);
    }
    // The lap was finished on the page too: every checkpoint, and the line again.
    expect(passed).toBe(node.checkpoints + 1);
  });
}

/**
 * M4.2c: the bot's 3-lap race on seed 7, worked out in Node and replayed on the 3D page opened with `mode=race`. The page's
 * simulation must reach Node's fingerprint after every 600 steps, and give the same lap, sector and race times to the
 * last bit: the race is timed in steps, never by the clock, so a time is the same on every computer.
 */
async function botRace(seed: number): Promise<{ inputs: number[]; hashes: string[]; laps: number[]; splits: number[]; total: number }> {
  const rapier = await loadRapier();
  const world = generateWorld(seed, config);
  const run = raceRun(rapier, world, config, createBot(world, config));
  expect(run.race.phase, `the bot finished its race of seed ${seed} in Node`).toBe('finished');
  const sim = createSim(rapier, world, config, { race: true });
  const hashes: string[] = [];
  for (let i = 0; i < run.inputs.length; i++) {
    sim.step(unpackInput(run.inputs[i]!));
    if ((i + 1) % REPLAY_CHUNK === 0 || i === run.inputs.length - 1) hashes.push(sim.hash());
  }
  sim.free();
  expect(hashes[hashes.length - 1]).toBe(run.hash);
  return { inputs: run.inputs, hashes, laps: [...run.race.laps], splits: [...run.race.splits], total: run.race.total };
}

test("the bot's 3-lap race on seed 7 gives the same fingerprint and times in this browser as in Node", async ({ page, browserName }) => {
  test.setTimeout(420_000);
  const node = await botRace(7);
  await page.goto('/?seed=7&still=1&mode=race');
  await expect(page.locator('body')).toHaveAttribute('data-world-ready', 'true', { timeout: 45_000 });
  await expect(page.locator('body')).toHaveAttribute('data-drive-step', /\d+/, { timeout: 30_000 });
  const start = await page.evaluate(() => window.seedCircuit.drive!.state());
  expect(start!.race?.phase, 'mode=race starts the page in the countdown').toBe('countdown');
  let race = start!.race;
  for (let k = 0; k < node.hashes.length; k++) {
    const chunk = node.inputs.slice(k * REPLAY_CHUNK, (k + 1) * REPLAY_CHUNK);
    race = (await page.evaluate((list) => window.seedCircuit.drive!.replay(list), chunk)).race;
    const hash = await page.evaluate(() => window.seedCircuit.drive!.hash());
    expect(hash, `seed 7's race in ${browserName} after ${k * REPLAY_CHUNK + chunk.length} steps`).toBe(node.hashes[k]);
  }
  expect(race!.phase).toBe('finished');
  expect(race!.laps).toEqual(node.laps);
  expect(race!.splits).toEqual(node.splits);
  expect(race!.total).toBe(node.total);
});

/**
 * M5.1b: a ghost replays alike everywhere. The bot's 3-lap race on seed 7, recorded in Node and packed, is handed to
 * this browser as bytes; replayed there in a fresh simulation it must end on the fingerprint Node's race ended on.
 */
test("the bot's packed race record on seed 7 replays to Node's fingerprint in this browser", async ({ page, browserName }) => {
  test.setTimeout(300_000);
  const rapier = await loadRapier();
  const world = generateWorld(7, config);
  const bot = createBot(world, config);
  const sim = recordRun(createSim(rapier, world, config, { race: true }), {
    seed: 7,
    generator: world.generatorVersion,
    driver: 'bot',
    every: config.ghost.every,
    handling: hashHandling(config),
  });
  let state = sim.state();
  while (state.race!.phase !== 'finished' && state.step < 20_000) {
    sim.step(makeInput(bot(state)));
    state = sim.state();
  }
  const record = sim.record();
  sim.free();
  expect(state.race!.phase, "the bot finished seed 7's race in Node").toBe('finished');
  await page.goto('/?lab=1&seed=7&dev=1');
  await expect(page.locator('body')).toHaveAttribute('data-lab-ready', 'true');
  const hash = await page.evaluate((bytes) => window.seedCircuit.replayHashFor(bytes), Array.from(packRun(record)));
  expect(hash, `seed 7's recorded race replayed in ${browserName}`).toBe(record.hash);
});

/**
 * M5.3b: the bot's ghost is worked out in this browser's own bot worker. Its packed record of seed 7 must be Node's,
 * byte for byte: the same race, the same places and the same fingerprint.
 */
test("the bot's worker gives Node's packed race of seed 7, byte for byte", async ({ page, browserName }) => {
  test.setTimeout(300_000);
  const node = botRecord(await loadRapier(), generateWorld(7, config), config);
  expect(node, "the bot finished seed 7's race in Node").not.toBeNull();
  await page.goto('/?lab=1&seed=7&dev=1');
  await expect(page.locator('body')).toHaveAttribute('data-lab-ready', 'true');
  const { bytes, ms } = await page.evaluate(() => window.seedCircuit.botRaceFor(7));
  console.log(`the bot's race of seed 7 in ${browserName}'s bot worker: ${(ms / 1000).toFixed(1)} s`);
  expect(bytes, `${browserName}'s bot worker`).toEqual(Array.from(packRun(node!)));
});

/**
 * M7.4b: a race of 8 against the computer racers on seed 7, a racer standing in for the player, worked out in Node and
 * in this browser (`seedCircuit.racingFor`). The racers decide what to press inside the step from the karts' states, so
 * the whole race must come out the same: the fingerprint at the end, every kart's finishing time and the places.
 */
test('a race of 8 against the racers on seed 7 gives the same fingerprint, times and places in this browser as in Node', async ({ page, browserName }) => {
  test.setTimeout(300_000);
  const setup: RacingSetup = { racers: 7, skill: 'normal', yourSlot: 3, standIn: true };
  const node = raceToFinish(await loadRapier(), generateWorld(7, config), config, setup);
  expect(node.totals.every((total) => total !== null), 'every kart finished in Node').toBe(true);
  await page.goto('/?lab=1&seed=7&dev=1');
  await expect(page.locator('body')).toHaveAttribute('data-lab-ready', 'true');
  const browser = await page.evaluate(([seed, chosen]) => window.seedCircuit.racingFor(seed, chosen), [7, setup] as const);
  expect(browser, `seed 7's race of 8 in ${browserName}`).toEqual(node);
});

/**
 * M9.9: the same race with items, dealt from seed 7: the boxes taken, the items used and the hits are decided inside the
 * step too, and are mixed into the fingerprint, which is the one pinned in `src/sim`.
 */
test('the same race with items on seed 7 gives the same fingerprint, times and places in this browser as in Node', async ({ page, browserName }) => {
  test.setTimeout(300_000);
  const setup: RacingSetup = { racers: 7, skill: 'normal', yourSlot: 3, standIn: true, items: { seed: 7 } };
  const node = raceToFinish(await loadRapier(), generateWorld(7, config), config, setup);
  expect(node.hash).toBe('f902004e');
  await page.goto('/?lab=1&seed=7&dev=1');
  await expect(page.locator('body')).toHaveAttribute('data-lab-ready', 'true');
  const browser = await page.evaluate(([seed, chosen]) => window.seedCircuit.racingFor(seed, chosen), [7, setup] as const);
  expect(browser, `seed 7's race of 8 with items in ${browserName}`).toEqual(node);
});

test('generation runs in a Web Worker, not on the page', async ({ page }) => {
  await page.goto('/?lab=1&seed=1&dev=1');
  await expect(page.locator('body')).toHaveAttribute('data-lab-ready', 'true');
  const workers = page.workers();
  expect(workers).toHaveLength(1);
  expect(workers[0]!.url()).toContain('gen.worker');
});
