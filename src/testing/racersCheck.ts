import { beforeAll, describe, expect, it } from 'vitest';
import { config } from '../config';
import { generateWorld } from '../gen';
import { loadRapier } from '../sim/physics/rapier';
import type { Skill } from '../sim/racers';
import { botAlone, runRacing, type RacingRun } from './racingRuns';

/**
 * The bars a race of 8 at Normal is held to on seeds 1 to 20 (M7.4a), set from the first measurement and written in
 * STATE.md before the racers were tuned to them: each kart's wall touches no more than the bot's alone on that seed and
 * `WALLS_OVER_BOT` more, and at most `CONTACTS` kart contacts a race (each counted once for each kart in it).
 */
export const WALLS_OVER_BOT = 4;
export const CONTACTS = 40;

/**
 * Hard against the bot's ghost (M7.7c; Tane: Hard faster than the ghost; Claude's figure, written in STATE.md before
 * tuning): Hard's quickest kart ahead of the ghost on every seed by at least `HARD_AHEAD_EACH` seconds, and by a median
 * of at least `HARD_AHEAD_MEDIAN` over each file's seeds (so over seeds 1 to 20 too).
 */
export const HARD_AHEAD_EACH = 1;
export const HARD_AHEAD_MEDIAN = 3;

/** The median of some numbers. */
function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = sorted.length / 2;
  return sorted.length % 2 === 1 ? sorted[Math.floor(middle)]! : (sorted[middle - 1]! + sorted[middle]!) / 2;
}

/** The median finishing time of a race, in steps; a kart that did not finish counts as last. */
export function medianTime(run: RacingRun): number {
  return median(run.totals.map((total) => total ?? Infinity));
}

/**
 * M7.4a's check on some of seeds 1 to 20: a race of 8 on each, a racer standing in for the player at Normal (your slot
 * the seed mod 8), against the bot's own race of the seed; and races of 8 at Easy and at Hard for the skills (M7.4b).
 * Seeds 1 to 20 are split over five files so they run side by side (a race of 8 takes 11 to 22 s in Node, the bot's 2 to 12 s).
 */
export function checkRacers(seeds: readonly number[]): void {
  describe(`races of 8 on seeds ${seeds[0]} to ${seeds[seeds.length - 1]} (M7.4a, M7.4b)`, () => {
    const runs = new Map<number, { run: RacingRun; bot: number; ghost: number; easy: RacingRun; hard: RacingRun }>();
    beforeAll(async () => {
      const rapier = await loadRapier();
      for (const seed of seeds) {
        const world = generateWorld(seed, config);
        const race = (skill: Skill): RacingRun => runRacing(rapier, world, config, { racers: 7, skill, yourSlot: seed % 8, standIn: true });
        const bot = botAlone(rapier, world, config);
        runs.set(seed, { bot: bot.wallHits, ghost: bot.total!, run: race('normal'), easy: race('easy'), hard: race('hard') });
      }
    }, 1_200_000);

    it('sees every kart finish its 3 laps, at Normal, and at Easy and Hard too (M7.4b)', () => {
      for (const [seed, { run, easy, hard }] of runs) {
        for (const [skill, race] of [['normal', run], ['easy', easy], ['hard', hard]] as const) {
          expect(race.totals.every((total) => total !== null), `seed ${seed} at ${skill}`).toBe(true);
        }
      }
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

    it('finishes a race of Hard racers quicker than one of Normal, and Normal quicker than Easy, by the median kart (M7.4b)', () => {
      for (const [seed, { run, easy, hard }] of runs) {
        const [e, n, h] = [medianTime(easy), medianTime(run), medianTime(hard)];
        expect(h, `seed ${seed}: hard against normal`).toBeLessThan(n);
        expect(n, `seed ${seed}: normal against easy`).toBeLessThan(e);
      }
    });

    it(`has Hard's quickest kart ahead of the bot's ghost on every seed, by a median of at least ${HARD_AHEAD_MEDIAN} s (M7.7c)`, () => {
      const perSecond = config.sim.stepsPerSecond;
      const aheads = [...runs].map(([seed, { hard, ghost }]) => {
        const ahead = (ghost - Math.min(...hard.totals.map((total) => total ?? Infinity))) / perSecond;
        expect(ahead, `seed ${seed}: seconds ahead of the ghost`).toBeGreaterThanOrEqual(HARD_AHEAD_EACH);
        return ahead;
      });
      expect(median(aheads), `seeds ${seeds.join(', ')}`).toBeGreaterThanOrEqual(HARD_AHEAD_MEDIAN);
    });
  });
}
