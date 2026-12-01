import { appendFileSync, existsSync, mkdirSync, readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

declare const process: { env: Record<string, string | undefined> };

/**
 * How soon the built game can be raced after the page opens (M6.7a; the brief: "racing within about 10 seconds").
 * Run with `npm run load`, which builds the game and serves it gzipped as a host would. The clock stops when Race
 * can be picked: the title is up and the car drivable (`data-drive-step`), Tane's choice (2026-12-01). Each page
 * opens in a fresh browser context, so nothing is cached from before, on Chrome DevTools' network speeds.
 *
 * Options: `$env:SEEDS = "7"` for other seeds.
 */
const seeds = process.env.SEEDS ? process.env.SEEDS.split(',').map(Number) : [3, 7, 42];

interface Network {
  /** kilobits a second down and up, and the round trip in ms; null for no throttle. */
  speed: { down: number; up: number; rtt: number } | null;
  /** The longest the car may take to be drivable, in seconds; null for none. */
  within: number | null;
}
/** Tane (2026-12-01): within 10 s on Slow 4G. Fast 4G is held to 5 s, so a slip there shows too. */
const networks: Record<string, Network> = {
  'no throttle': { speed: null, within: null },
  'Fast 4G': { speed: { down: 9000, up: 1500, rtt: 165 }, within: 5 },
  'Slow 4G': { speed: { down: 1600, up: 750, rtt: 562.5 }, within: 10 },
};

interface Row {
  seed: number;
  network: string;
  world: number;
  drivable: number;
  bot: number | null;
  megabytes: number;
  requests: number;
  /** Files sent more than once to the one page and its workers. */
  twice: string[];
  card: string;
}
/** Each row is kept in a file as it is measured: a page that misses its time fails its test, and Playwright then starts a fresh worker. */
const kept = 'test-results/load-rows.jsonl';
/** What the server has sent since it was last asked (`tools/serve.mjs`), asked from Node, so neither throttled nor counted. */
const served = async (reset: boolean): Promise<{ bytes: number; requests: number; paths: Record<string, number> }> =>
  (await fetch(`http://127.0.0.1:4173/__served${reset ? '?reset=1' : ''}`)).json();

for (const seed of seeds) {
  for (const [name, network] of Object.entries(networks)) {
    test(`seed ${seed}, ${name}`, async ({ browser }) => {
      const context = await browser.newContext();
      const page = await context.newPage();
      const cdp = await context.newCDPSession(page);
      await cdp.send('Network.enable');
      if (network.speed) {
        const { down, up, rtt } = network.speed;
        await cdp.send('Network.emulateNetworkConditions', { offline: false, latency: rtt, downloadThroughput: (down * 1000) / 8, uploadThroughput: (up * 1000) / 8 });
      }
      await served(true);
      // The moments the page first says the world is shown, the car drivable and the bot's ghost ready.
      await page.addInitScript(() => {
        const marks: Record<string, number> = {};
        (window as unknown as { loadMarks: Record<string, number> }).loadMarks = marks;
        const look = (): void => {
          const data = document.body?.dataset;
          if (!data) return;
          if (data.worldReady === 'true') marks.world ??= performance.now();
          if (data.driveStep !== undefined) marks.drivable ??= performance.now();
          if (data.botGhost === 'ready') marks.bot ??= performance.now();
        };
        new MutationObserver(look).observe(document, { attributes: true, childList: true, subtree: true });
      });
      await page.goto(`/?seed=${seed}`);
      const marks = (): Promise<Record<string, number>> => page.evaluate(() => (window as unknown as { loadMarks: Record<string, number> }).loadMarks);
      await expect.poll(async () => (await marks()).drivable, { timeout: 120_000, intervals: [100] }).toBeGreaterThan(0);
      // The bot's ghost comes after, worked out in its own worker; waited for but not held to a time.
      await expect.poll(async () => (await marks()).bot, { timeout: 120_000, intervals: [250] }).toBeGreaterThan(0).catch(() => {});
      const card = await page.evaluate(() => window.seedCircuit.view!.graphics());
      // Drawn in software, the first pictures would take far longer than on any graphics card.
      expect(card, 'this browser is drawing in software, not on a graphics card').not.toMatch(/swiftshader|llvmpipe|software|basic render/i);
      const at = await marks();
      // What came over the network, the page's and its workers' requests alike.
      const sent = await served(false);
      const twice = Object.entries(sent.paths).filter(([, count]) => count > 1).map(([path, count]) => `${path} x${count}`);
      const row: Row = { seed, network: name, world: at.world! / 1000, drivable: at.drivable! / 1000, bot: at.bot ? at.bot / 1000 : null, megabytes: sent.bytes / 1e6, requests: sent.requests, twice, card };
      mkdirSync('test-results', { recursive: true });
      appendFileSync(kept, `${JSON.stringify(row)}\n`);
      await context.close();
      if (network.within !== null) expect(at.drivable! / 1000, `the car drivable on ${name}, in seconds`).toBeLessThan(network.within);
    });
  }
}

test.afterAll(() => {
  if (!existsSync(kept)) return;
  const rows = readFileSync(kept, 'utf8').trim().split('\n').map((line) => JSON.parse(line) as Row);
  const lines = [
    `Graphics: ${rows[0]?.card ?? ''}`,
    '| Seed | Network | World shown s | Race can be picked s | Bot ghost s | MB fetched | Requests |',
    '| --- | --- | --- | --- | --- | --- | --- |',
    ...rows.map(
      (row) =>
        `| ${row.seed} | ${row.network} | ${row.world.toFixed(1)} | ${row.drivable.toFixed(1)} | ${row.bot === null ? 'not in 2 min' : row.bot.toFixed(1)} | ${row.megabytes.toFixed(2)} | ${row.requests} |`,
    ),
    ...[...new Set(rows.flatMap((row) => row.twice))].map((line) => `Sent more than once to one page: ${line}`),
  ];
  console.log(`\n${lines.join('\n')}\n`);
});
