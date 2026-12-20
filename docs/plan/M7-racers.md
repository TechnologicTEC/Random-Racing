# Milestone 7: computer racers

Part of the plan. `docs/PLAN.md` has the build order, the routine for one part, what to do when something does not go to plan, and the questions for Tane; this file has the parts of one milestone. Tick the build order in `docs/PLAN.md` as parts are finished. The version 2 design is in `docs/GAME_BRIEF.md` ("Version 2").

Issue #15. Branch `milestone-7-racers`; one pull request. Planned in plan mode and approved by Tane on 2026-12-18 (plan file: `C:\Users\tanee\.claude\plans\random-racing-version-1-memoized-dewdrop-of-4234b14b-f5fe-4cba-885c-7467414d3225.md`); M7.7's parts planned and approved on 2026-12-19 (plan file: `C:\Users\tanee\.claude\plans\smooth-snacking-raven-of-421e337f-921a-46ee-89bd-c806580b9951.md`).

**Done when:** a 3-lap race against 1 to 7 computer racers plays from the title and back on any seed, every kart finishes, the places are right, the time trial is unchanged step for step, and the game holds 60 frames a second at 1080p on the Arc laptop. Tane's playtest sign-off.

**Tane's answers (2026-12-18):** 8 karts a race; three skills (Easy, Normal, Hard) on the Single player card with gentle catch-up that never touches the player's kart; racers in lanes along the road (today's bot), not a computed racing line; the player picks 1 to 7 racers; the player's grid place is random each race and kept on Restart.

## What the player sees

```
  RANDOM RACING            Coral Bay · v1-48213
  > Single player
    Favourites
    Settings
    New island             (Multiplayer joins this list in M8)

  SINGLE PLAYER                                (M7.7a: three modes, then Race's own card)
  > Race          You against the racers, 3 laps
    Time trial    3 laps against your ghost (today's race)
    Free drive    The island, no clock
    Back

  RACE
    Racers        ‹ 7 ›
    Skill         ‹ Normal ›
  > Start
    Back
```

- **A race**: up to 8 karts behind the start line, three to a row; your place random, kept on Restart. The race card adds your place ("3rd / 8"). The results list everyone in finishing order with their times; after you finish, the others race on behind the results card, sped up, so the list fills in within seconds (anyone not finished a minute of race time after you is placed by distance, with no time).
- **The racers**: your kart in seven other colours, each with a short name (on the results card). They drift through the island's drift corners as the bot's ghost does, keep their lanes and pull out to pass.
- **Bumps**: karts push each other apart gently: no spins, no flips, and a bump never cancels a drift.
- **Unchanged**: the time trial step for step (saved ghosts and best times still work), free drive, favourites (raced as a time trial). A race against racers sets no island best and saves no ghost; G does nothing in it, and T (the tuning panel) stays for the time trial and free drive.

## The parts

| Part | Build | Done when |
| --- | --- | --- |
| **M7.0** | This file; the brief's "Version 2"; the version 2 build order in `docs/PLAN.md`; STATE.md (Milestones 4 to 6's record moved to `docs/archive/`); issues #15 to #22 (one a milestone, M7 to M14) | Docs committed and pushed; no code |
| **M7.1a** | **Several kart bodies in one physics world** (`src/sim/physics/carBody.ts`): `createFieldPhysics`; one world step for all karts; each kart's own casts, pushes, place and touches; the karts' own collision group; `createCarPhysics` is a field of one | Every existing test passes unchanged, the pinned fingerprints included. On a plain test ground: a kart driven into a still one pushes it forwards; a wheel cast from above a kart passes through it to the ground; a kart's touch on another is `'kart'` |
| **M7.1b** | **The race of several karts** (`src/sim/field.ts`): each kart's car, progress, respawn and race; `hash`, `snapshot` and `restore` cover all of them; `createSim` is the field of one; a `'kart'` touch is held like a hit but is not a wall and never ends a drift | The bot's race on seed 7 gives its pinned fingerprint in Node, Chromium and Firefox (`e2e/determinism.spec.ts`, no new pins); a saved ghost replays to its fingerprint; 8 karts on the same inputs give the same fingerprint twice, and again after a snapshot and restore. **Measured**: a step with 1, 4 and 8 karts on seeds 7 and 1, in Node and in Chromium. **If 8 karts take over 4 ms a step on the Arc laptop, stop** and bring Tane the numbers and the options |
| **M7.2** | **Gentle bumps** (`config.racers.bump`): kart against kart with little friction between them and the spin held; a kart put back passes through other karts for `racers.passThrough` (1.5 s), and then on until it is clear of them (M7.2: ended inside another kart, one was left on top of the other) | Plain-ground tests: a rear-end at 20 m/s difference and two karts side by side converging at top speed leave both upright, within 10 degrees of their headings and turning under `bump.spin`; a kart in a tier 2 slide nudged by another keeps its slide and its charge; a kart put back onto a checkpoint where another kart stands passes through it for 1.5 s, then collides again |
| **M7.3** | **The grid and places**, pure (`src/sim/grid.ts`, `src/sim/places.ts`) | Seeds 1 to 200, 2 to 8 karts: every grid pose on the road, behind the line, inside the level 30 m, at least 2 m from every other, touching no wall or kerb. Places: finished karts first by finishing time; then by laps, gates and distance; a kart that missed a gate counts from that gate; a kart driving backwards drops places |
| **M7.4a** | **Racers in lanes, passing** (`src/sim/bot/racer.ts`, `src/sim/racers.ts`; not `racing.ts`, since `racing.test.ts` already tests the bot's own race) | `createBot` and `BOT` untouched, and the bot's ghost record on seed 7 byte for byte as before. Seeds 1 to 20, 8 karts (one racer standing in for you, at Normal): every kart finishes 3 laps; places change during the race; wall touches per kart no more than the bot alone makes on that seed plus an allowance, and kart contacts under a bar a race, **both set from the first measurement and written in STATE.md before the code is tuned to them** |
| **M7.4b** | **Skill, spread and catch-up** | Seeds 1 to 20: Hard's median finishing time quicker than Normal's, Normal's than Easy's. Catch-up: a racer 300 m behind you drives at a higher pace than the same racer level with you, one 300 m ahead at a lower one, and your kart's pushes are the same with catch-up on or off. A race of 8 on seed 7 gives one fingerprint in Node, Chromium and Firefox (`seedCircuit.racingFor`) |
| **M7.5a** | **The screens**, pure (`src/app/screens.ts`, `settings.ts`, `route.ts`): Single player on the title, its card, the Racers and Skill rows kept in the settings record, the address options | Unit tests of every new move and setting; an old settings record reads as 7 racers and Normal; the time trial's moves unchanged |
| **M7.5b** | **The race on the page**: the racing in the page's loop; racers drawn in their colours with their effects; the race card's place; the results filling in; Restart keeps the grid | Browser tests: a race from the Single player card with the chosen number of karts; a whole race at `mode=racers&racers=7&skill=hard&grid=4` (recorded inputs through `drive.run`) finishes with 8 places; Restart keeps your place and the racers; racers and skill kept after a reload; every time-trial browser test unchanged. Pictures of the grid, a pack in a corner and the results on seeds 1, 7, 42, 100 and 2024, looked at against `docs/VISUAL_BAR.md` |
| **M7.6** | **Speed**: a race case in `npm run perf` (8 karts, the chase camera in the pack); Low measured | 60 frames a second at 1080p on the Arc (95th percentile under 16.7 ms); the numbers in STATE.md |
| **Check-in** | Tane races seeds 7, 1, 42, 2024 and 5 at each skill | Answers on pace by skill, catch-up, bumps, lanes and passing, the grid, colours and names |
| **M7.7a** | **The Single player card's three modes** (Tane at the check-in): the card lists Race, Time trial and Free drive, each larger with what it is under it, then Back; Race opens the **Race card** (Racers, Skill, Start, Back; opens on Start). `src/app/screens.ts` (`raceSetup` screen and move, `raceSetupCard`, `cardRows`, `firstChoice`), the page and its CSS | Unit tests of the moves and both cards; the browser tests through the cards (`e2e/menus.ts` `openRaceCard`); pictures of both cards on seeds 7, 42 and 2024 |
| **M7.7b** | **Racers go round you instead of queueing** (Tane, after the check-in): a racer held behind a kart takes a passing line beside it on the side with more road; single file only inside the tight drift corners | Measured first (an Easy stand-in at the front among Hard racers, seeds 1 to 20, on a lane and 2 m off it); the bar written in STATE.md before tuning; M7.4a's walls and contacts bars still met |
| **M7.7c** | **Racers choose per corner whether to slide; Hard faster than the ghost** (Tane): a drift corner the racer can take at full speed on grip is taken on grip (`gripFrom` per skill, through `createBot`'s `corners`); Hard's pace and margin raised | Measured first; on seeds 1 to 20 Hard's quickest racer beats the bot's ghost on every seed, by a median of at least 3 s (written in STATE.md before tuning); Hard < Normal < Easy on every seed; Easy unchanged; the bot's ghost byte for byte. **Built otherwise (2026-12-20):** the measurement found every drift corner quicker slid, so no per-corner choice; Tane chose racers that keep a slide past the bot's release until their path is back along the road (`racers.exit`), with Hard's pace and margin raised |
| **M7.7d** | **Smoke thinner in a pack** (Tane): each kart's smoke at `1 / sqrt(n)` of its strength, n the karts sliding near it, eased over half a second (`packShare`, `render.racers.pack`) | Unit tests; pictures of turn one on seeds 7, 1 and 8 before and after |
| **M7.7e** | README for players; version 1.1.0; the pull request; **sign-off**; merge; the live site checked; the release | Tane's sign-off |

## Names and shapes the parts share

Each part's implementer reads these so neighbouring parts agree. Settings named here go in a **new `config.racers` block** (`RacersConfig`), never in `config.car` or `config.sim` (see the traps).

- **M7.1a** `createFieldPhysics(rapier, course, cfg, starts: readonly Pose[]): FieldPhysics`, with `FieldPhysics { colliders; karts: readonly KartPhysics[]; step(): void; snapshot(): Uint8Array; restore(saved): void; free(): void }`. `KartPhysics` is today's per-car part of `CarPhysics` (`motion`, `castWheel`, `push`, `twist`, `place`, `touching`) plus `passThrough(on: boolean)`. `Touch['thing']` gains `'kart'`. `createCarPhysics` keeps its signature and is a field of one.
- **M7.1b** `createField(rapier, world, cfg, options: FieldOptions): Field`; `FieldOptions { starts: readonly Pose[]; race?: boolean }`; `Field { count: number; step(inputs: readonly InputRecord[]): void; states(): CarState[]; hash(): string; snapshot(): FieldSnapshot; restore(saved: FieldSnapshot): void; free(): void }`. Kart 0 is always yours. `Hit` (`sim/car/drift.ts`) and `TOUCHES` (`sim/sim.ts`) gain `'kart'` **at the end**. `hash()` of a field of one is exactly today's `Sim.hash()`; for more karts it adds each further kart's numbers in order.
- **M7.3** `gridPoses(world, cfg, count: number): Pose[]` (slot 0 the front row's middle, then across and back); `placesOf(karts: readonly PlaceInput[], lapLength: number): number[]` (1 is first), `PlaceInput` read from a `CarState` (`race`, `progress`).
- **M7.4** `Skill = 'easy' | 'normal' | 'hard'`; `createRacing(rapier, world, cfg, setup: RacingSetup): Racing` (in `src/sim/racers.ts`); `RacingSetup { racers: number /* 0 to 7 */; skill: Skill; yourSlot: number /* 0-based grid slot */; standIn?: boolean /* your kart driven by a racer, for tests */ }`; `Racing { field: Field; step(yours: InputRecord): void; places(): number[]; hash(): string; free(): void }`. A racer is `(me: number, states: readonly CarState[]) => RawInput`, made by `createRacer(world, cfg, setup: RacerSetup)`, `RacerSetup { lane: number /* metres from the centre line */; skill: Skill; pace: number /* its spread */ }`.
- **M7.5a** `Settings` gains `racers: number` and `skill: Skill`. `Screen` gains `{ name: 'single' }`, and a race against racers is `{ name: 'race'; racers: true }` (restart, pause and results keep it); `Move` gains `'single'` and `'racers'`. Address: `mode=racers`, `racers=1..7`, `skill=easy|normal|hard`, `grid=1..8` (your place, 1 the front); `mode=race` stays the time trial.
- **M7.5b** `kartBody(body: Rgb = KART.body)`; `RACER_COLOURS` (seven, in `palette.ts`); the world view's `setRacers(poses: readonly (KartPose | null)[])`; racers' names in `src/app/`.

## Decisions, what to reuse, and traps

- **One physics world for all karts.** Karts in separate worlds could not really bump, and each world would carry the whole island. A one-kart race is built in exactly today's order (the course's colliders, the empty first step, then the body), so the time trial does not change.
- **Lanes, not a racing line** (Tane). A racer aims along its lane, an offset from the centre line, and brakes for its lane's own corner radius; it moves to a free lane to pass a slower kart ahead and brakes rather than hit one it cannot get past. The computed racing line stays in the brief's "Later ideas".
- **Skill**: Easy does not slide; Normal and Hard slide through the generator's drift corners; skill sets how near the limits a racer drives (`margin`, `pace`), with a small spread between racers. **Catch-up** moves a racer's pace by a few per cent with its distance to you along the race, never past what the kart does on its own, never on your kart. Starting values are Claude's, in `config.racers`, tuned at the check-in.
- **The grid**: three across (−6, 0, +6 m), rows 8 m apart from 4 m behind the line (`sim.start.back`), so 8 karts reach 21 m, inside the level 30 m of every v1 island (6 m in the plan; M7.4a: from 3.8 m behind a stalled kart no racer can steer round it). The page draws your place (the simulation never draws a random number); `grid=` picks it for tests.
- **Racers run inside the simulation's step** and read only the karts' states and the island, so a race is decided by your inputs, the seed, the racer count, the skill and your place, and is the same on every computer (and can be replayed from those, for M14).
- **Ready for M8**: kart 0 is yours, the rest racers; M8 adds karts placed from the network. Nothing of that is built now.
- **Reuse:** `createBot`, `pointAlong`, `targetSpeed`, `cornerLimit`, `stickToward`, `pedalsFor` (`sim/bot/bot.ts`, `lineDriver.ts`); `poseBehind` (`sim/start.ts`); `stepProgress`, `stepRace` (per kart, unchanged); `createCarView`, `kartBody`; `changeSetting`, `settingRows` (`app/settings.ts`); the Node-against-browser pattern of `e2e/determinism.spec.ts`.
- **Traps:**
  - Anything added to `config.car` or `config.sim` changes `hashHandling` (`sim/record.ts`) and marks every saved ghost "older version": new settings go in `config.racers`.
  - Building a one-kart race in a different order changes the world; the pinned fingerprints catch it, and they are never re-pinned.
  - Changing `BOT` or `createBot` changes the bot's ghost on every seed: racers wrap it.
  - A kart put back inside another flings both: the pass-through.
  - Wheel casts landing on another kart's roof: the karts' own collision group.
  - Racers reading the page, the clock or `Math.random` (`src/architecture.test.ts` checks `src/sim`).

## Review focus

Cases no part's main test covers, most likely first; each has its test in the part named.

- **Your place beyond the grid** (`grid=8` with 2 racers): held to the last slot (M7.5a, `route.ts` test).
- **Restart after changing the racer count or skill on the pause card's settings**: Restart keeps the race's own count, skill and place; the new ones apply to the next race from the Single player card (M7.5a, `screens.ts` and settings tests).
- **You respawn (R) beside the pack, or onto a checkpoint a racer is crossing**: no fling (M7.2's pass-through test, with R as well as the water).
- **You park or drive the wrong way**: places fall back, racers pass you without stopping, and catch-up does not stall the race (M7.4b, a parked stand-in on seed 7 still sees every racer finish).
- **The tab hidden mid-race**: the loop's step cap (`sim.maxStepsPerFrame`) holds with 8 karts, as for one (M7.5b, a browser test that skips a long frame).
