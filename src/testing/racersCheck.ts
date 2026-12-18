import { beforeAll, describe, expect, it } from 'vitest';
import { config } from '../config';
import { generateWorld } from '../gen';
import { loadRapier } from '../sim/physics/rapier';
import { botWallHits, runRacing, type RacingRun } from './racingRuns';

/**
 * The bars a race of 8 at Normal is held to on seeds 1 to 20 (M7.4a), set from the first measurement and written in
 * STATE.md before the racers were tuned to them: each kart's wall touches no more than the bot's alone on that seed and
 * `WALLS_OVER_BOT` more, and at most `CONTACTS` kart contacts a race (each counted once for each kart in it).
 */
export const WALLS_OVER_BOT = 4;
export const CONTACTS = 40;

/**
 * M7.4a's check on some of seeds 1 to 20: a race of 8 on each, a racer standing in for the player at Normal (your slot
 * the seed mod 8), against the bot's own race of the seed. Seeds 1 to 20 are split over four files so they run side by
 * side (a race of 8 takes 11 to 22 s in Node, the bot's 2 to 12 s).
 */
export function checkRacers(seeds: readonly number[]): void {
  describe(`races of 8 at Normal on seeds ${seeds[0]} to ${seeds[seeds.length - 1]} (M7.4a)`, () => {
    const runs = new Map<number, { run: RacingRun; bot: number }>();
    beforeAll(async () => {
      const rapier = await loadRapier();
      for (const seed of seeds) {
        const world = generateWorld(seed, config);
        runs.set(seed, { bot: botWallHits(rapier, world, config), run: runRacing(rapier, world, config, { racers: 7, skill: 'normal', yourSlot: seed % 8, standIn: true }) });
      }
    }, 600_000);

    it('sees every kart finish its 3 laps', () => {
      for (const [seed, { run }] of runs) expect(run.totals.every((total) => total !== null), `seed ${seed}`).toBe(true);
    });

    it('changes places during the race', () => {
      for (const [seed, { run }] of runs) expect(run.overtakes, `seed ${seed}`).toBeGreaterThan(0);
    });

    it(`keeps every kart's wall touches within ${WALLS_OVER_BOT} of the bot's alone on the seed`, () => {
      for (const [seed, { run, bot }] of runs) {
        for (const [kart, hits] of run.wallHits.entries()) expect(hits, `seed ${seed} kart ${kart} (the bot: ${bot})`).toBeLessThanOrEqual(bot + WALLS_OVER_BOT);
      }
    });

    it(`has at most ${CONTACTS} kart contacts a race`, () => {
      for (const [seed, { run }] of runs) expect(run.kartContacts, `seed ${seed}`).toBeLessThanOrEqual(CONTACTS);
    });
  });
}
