# The plan: what to build, in order

Written 2026-11-16 by the model that built Milestones 1 and 2 and Milestone 3 up to step 4c, for the model that builds the rest. Tane approved it the same day. `docs/STATE.md` says where the project is; this file says what to do next and how to know it is done; `docs/GAME_BRIEF.md` is the design; `docs/VISUAL_BAR.md` is the look.

**How to use it:** find the first line without a tick in "The build order". Read that part's row in its milestone's file in `docs/plan/` (linked from each milestone below). Follow "The routine for one part". Tick the line. Nothing here is built out of order: each part stands on the ones before it.

**How firm it is:** the order, the rules and the "done when" tests are the plan. The numbers are starting values in `src/config.ts`, to be tuned by feel at the check-ins; tests read the config, so they follow it. Where something in the plan turns out wrong, say so to Tane, fix the plan in the same commit as the code, and carry on.

## The build order

**Before anything else**

- [x] **0. One clean run of `npm run e2e`.** (Run by hand by Tane, all passed; 2026-11-16) 4c was committed without one (`docs/archive/STATE-milestone-3-step-4.md`, "4c"). Laptop awake, nothing else open, no dev server left running; ask Tane whether it has already been run by hand. Note the result in STATE.md's session log.

**Milestone 3: driving** (branch `milestone-3-driving`, issue #3; the parts: [`docs/plan/M3-driving.md`](plan/M3-driving.md))

- [x] Steps 0 to 3, and 4a, 4b, 4c
- [x] **4d** Steering and cornering
- [x] **4e** Stability and the whole car
- [x] **5a** Input: keyboard and controller
- [x] **5b** The fixed-step loop
- [x] **5c** The car drawn
- [x] **5d** Chase camera
- [x] **5e** The page opens driving
- [x] **Check-in 1 with Tane** (questions below). Add the car's reference pictures to `docs/VISUAL_BAR.md` once Tane likes the look (2026-11-17: answers in STATE.md's decisions; the car casts no shadow)
- [x] **6a** The drift rules, pure
- [x] **6b** Drift and boost in the car
- [x] **6c** Hits cancel a drift
- [x] **6d** Sparks, flame and hop
- [x] **6e** Camera swing and wider view
- [x] **6f** Tuning panel
- [x] **6g** Drift turning from Tane's first drive: circles of 22, 45 and 160 m at any speed, the nose at 15 degrees; a keyboard driver holds a slide through 95% of the corners of seeds 1 to 20
- **6h** Drift rework from Tane's second drive (STATE.md, "Tane's second drive"; planned and approved 2026-11-17, the parts in `docs/plan/M3-driving.md`, "Step 6h"):
  - [x] **6h-1** Measure, then fix the numbers: the corner driver's holder style and drive out of the corner; the grid of road widths, circles and boosts
  - [x] **6h-2** The track at 20 m
  - [x] **6h-3** The road and the island at 20 m; the reference pictures taken again
  - [x] **6h-4** Drift and boost: the gentler circles (28, 57 and 203 m), a boost of 1.15 times at 12 m/s², steering that keeps its top-speed circle above top speed
  - [x] **6h-5** Sparks, boost and the drift's look: sprites and bloom
- [x] **7a** Off the road
- [x] **7b** Walls
- [x] **7c** Trees and rocks
- [x] **7d** Kerbs
- [x] **8a** Place on the lap and checkpoints
- [x] **8b** Respawn
- [x] **8c** Respawn on the page
- [x] **9a** A bot that laps
- [x] **9b** The bot drifts: the corner proof
- [x] **9c** The same lap in every browser
- [x] **Check-in 2 with Tane** (questions below; 2026-11-22: answers in STATE.md, "Check-in 2")
- **10a** Tuning from check-in 2 (planned and approved 2026-11-22, the parts in `docs/plan/M3-driving.md`, "Step 10"):
  - [x] **10a-1** Why a drift ended, on the readout
  - [x] **10a-2** Tests that follow the config (top speed still 30: nothing changes)
  - [x] **10a-3** Measure at 53 m/s, then Tane picks the steering, drift grip, start and end speeds, and what to do about crests
  - [x] **10a-4** The new speed in the config
  - [x] **10a-5** Tane's drive after 10a-4: the cause of the throws found and the options measured (hits, kerbs, tiers); Tane picks
  - [x] **10a-6a** The body's box raised, the damper capped, a hit held (Tane's picks but the cap)
  - [x] **10a-6b** Wall seams: measure, Tane picks; then the cap of 3 (a 10 cm round-edged body box)
  - [x] **10a-7** Boost tiers, with Tane's pick (0.6, 1.2 and 1.8 s)
- [x] **10b** Speed, with the car (driving 9 to 11 ms a frame at 1080p; a step 0.9 ms on seed 8)
- [x] **10c** README, CLAUDE.md, STATE.md, the pull request; **Tane's playtest sign-off**; merge and delete the branch (signed off 2026-11-23, PR #10)

**Milestone 4: time trial** (new branch `milestone-4-time-trial` from `main`, issue #4; plan it in plan mode first; the steps: [`docs/plan/M4-time-trial.md`](plan/M4-time-trial.md))

- [x] **M4.0** Plan approved; steps recorded in STATE.md (2026-11-23; Tane's answers and the parts in STATE.md, "Milestone 4")
- [x] **M4.1** Flatten the start area (2026-11-23; 30 m each side of the line, Tane's choice)
- **M4.2** The race rules in the simulation:
  - [x] **M4.2a** The race rules, pure (`src/sim/race.ts`) (2026-11-23)
  - [x] **M4.2b** The race in the simulation (opt-in; held, start boost, finished) (2026-11-23)
  - [x] **M4.2c** The bot races 3 laps; one fingerprint in Node, Chromium and Firefox (2026-11-23)
- [x] **M4.3** The race on screen (2026-11-23)
- **M4.4** Screens and menus:
  - [x] **M4.4a** The `mode=` address (`mode=free`, `mode=race`) on every test address that drives (2026-11-23)
  - [x] **M4.4b** The screens as a pure state machine (`src/app/screens.ts`) (2026-11-23)
  - [x] **M4.4c** The title, pause and results cards on the page; menu keys and controller; C does nothing in a race (2026-11-23)
- [x] **Check-in with Tane** after M4.4: a few races from the title (seeds 7, 1, 42, 2024, 5) (2026-11-23: good; the title camera circles close in round the track, low, from the side (2026-11-24), and the circling camera never goes under the island)
- [x] **M4.5** New track, typed seed, restart (2026-11-24)
- [x] **M4.6** A whole race in the browser tests; check-in; tuning; pull request; **sign-off**; merge (signed off 2026-11-24, PR #11)

**Milestone 5: ghosts and favourites** (branch `milestone-5-ghosts`, issue #5; plan first; the steps: [`docs/plan/M5-ghosts.md`](plan/M5-ghosts.md))

- [x] **M5.0** Plan approved (2026-11-24; Tane's answers and the parts in STATE.md, "Milestone 5")
- **M5.1** The run record and its replay:
  - [x] **M5.1a** The run record, pure: `RunRecord`, `hashHandling`, `packRun` / `unpackRun` (2026-11-24)
  - [x] **M5.1b** Recording a run and replaying it; one fingerprint in Node, Chromium and Firefox (2026-11-24)
- [x] **M5.2** Storage (2026-11-24)
- **M5.3** The ghost drawn:
  - [x] **M5.3** The ghost drawn from its record, by step (2026-11-24)
  - [x] **M5.3b-1** The bot moved into the game; its race worked out in its own worker (2026-11-24)
  - [x] **M5.3b-2** The bot's ghost on the page (Tane, M5.0): kept, chosen, G and X show or hide the ghost (2026-11-24)
- **M5.4** Personal bests:
  - [x] **M5.4a** Personal bests saved; the results' line (2026-11-24)
  - [x] **M5.4b** The split against the ghost; the older-version ghost (2026-11-24)
- [x] **Check-in with Tane** after M5.4: race the ghost on seeds 7, 1, 42, 2024 (2026-11-24: a white ghost, the bot drifting, the times shown; answers in STATE.md)
  - [x] **M5.4c** The check-in's changes (2026-11-24)
- **M5.4d** Lap gates in place of the hidden checkpoints (Tane, 2026-11-25; planned and approved in plan mode):
  - [x] **M5.4d-1** The gates in the world: placed, drawn, solid (2026-11-25)
  - [x] **M5.4d-2** The race counted by the gates (2026-11-25)
- **M5.5** Favourites:
  - [x] **M5.5a** The favourites screen and the star, pure (2026-11-25)
  - [x] **M5.5b** Favourites on the page (2026-11-25)
  - [x] **M5.5c** Tane's changes: add the island shown from the Favourites card; a ✕ button to remove one (2026-11-25)
- [x] **M5.6** The reload test; pull request; **sign-off**; merge (signed off 2026-11-25, PR #12)

**Milestone 6: polish** (branch `milestone-6-polish`, issue #6; plan first; the steps: [`docs/plan/M6-polish.md`](plan/M6-polish.md))

- [x] **M6.0** Plan approved, with the order and the cut list agreed with Tane (2026-11-25; Tane's answers and the parts in STATE.md, "Milestone 6")
- **M6.1** Bridges:
  - [x] **M6.1a** Bridge spans, pure; the earthworks rule skips fill on a span; measured over seeds 1 to 200 (2026-11-25)
  - [x] **M6.1b** The bridge in the world: ground left natural, deck sides, railings, pillars (2026-11-25)
  - [x] M6.1c and M6.1d planned in plan mode and approved by Tane (2026-11-26; the answers in `docs/plan/M6-polish.md`)
  - [x] **M6.1c-1** The look by size: wooden or concrete; planks or a pale deck on top, railings to match; pictures of all three looks for Tane's yes (2026-11-26; planks 1 m, Tane)
  - [x] **M6.1c-2** Under the deck by kind: timber trestles or concrete pillars; the visual bar's bridge row (2026-11-26)
  - [x] **M6.1c-3** Tane's changes: a concrete bridge keeps the track's own colours and its first white railing; no blend (2026-11-26)
  - [x] **M6.1d-1** Choosing a crossing, pure: sites, kinds, paths; measured over seeds 1 to 200 (2026-11-26)
  - [x] **M6.1d-2** The crossing carved into the world: inlet, river and ravine, the bridge found on the carved ground (2026-11-26)
  - [x] **M6.1d-3** The river high in the hills: its own water surface; the respawn in it (2026-11-26)
  - [x] **M6.1e** Driven over at top speed; `look=bridge`; pictures (was M6.1c) (2026-11-26)
- **M6.2** Tunnels:
  - [x] **M6.2a** Tunnel spans, pure; the earthworks rule skips cut in a span; measured over seeds 1 to 200 (2026-11-27)
  - [x] **M6.2b-1** The tunnel's shape in the world, not drawn: walls, ceiling, lid and portals; walls both sides; no lap gate, grass, tree or rock under a lid (2026-11-27)
  - [x] **M6.2b-2** The tunnel drawn and hit: the lid in the ground's colours, walls, ceiling and portals; their colliders; pictures for Tane's yes (2026-11-27)
  - [x] **M6.2b-3** Grass and trees on a tunnel's lid (Tane, 2026-11-27): the grass, the trees and the land's shadows read the lid's heights (2026-11-27)
  - [x] **M6.2c** The chase camera under the lid; dimmer light inside; `look=tunnel`; pictures (2026-11-28)
- [x] **Check-in 1 with Tane** after M6.2: drive over bridges and through tunnels (2026-11-28: it looks good, no changes)
- **M6.3** The look issues Tane picked (2026-11-28: numbers 1, 2, 3, 4, 6, 7 and 11 of the list offered; generator ones first):
  - [x] **M6.3a** The massif's foot uneven, not a round cone (generator): **dropped** (Tane, 2026-11-28: tried, it barely showed)
  - [x] **M6.3b** Wider blends beside deep cuttings on steep ground (generator) (2026-11-28; 45 m, Tane)
  - [x] **M6.3c** Mountain rock with soft, uneven edges; a less lumpy peak (generator) (2026-11-28; the peak left as it is, Tane)
  - [x] **M6.3d** The saw-tooth tops of sea cliffs and cut banks (drawing; a generator fallback if Tane asks) (2026-11-28; over 70% steep, Tane)
  - [x] **M6.3e** The sun's glare on the sea from above (drawing) (2026-11-28; 30% from high up, Tane)
  - [x] **M6.3f** The time of day: clouds at a low sun, dawn and dusk light, the evening sky, the light's names (drawing) (2026-11-28; evening from 19:00, Tane)
  - [x] **M6.3g** Smaller flower dabs near the chase camera (drawing) (2026-11-29)
- **M6.4** Sound:
  - [x] **M6.4a** Sound, pure (`src/audio/`) (2026-11-29)
  - [x] **M6.4b** Sound on the page; M mutes (2026-11-29)
- **M6.5** Effects (**the one step that may be cut**, Tane at M6.0; all four wanted, Tane 2026-11-29; split by Claude, each part's pictures for Tane's yes before its commit):
  - [x] **M6.5a** Dust off the road, left in the world; tyre smoke only on the road (2026-11-29)
  - [x] **M6.5b** Smoke and sparks reworked: the smoke left in the world, fuller; the sparks bigger, arcing and falling (2026-11-30)
  - [x] **M6.5c** The boost flame seen from the chase camera (2026-11-30)
  - [x] **M6.5d** Speed lines that can be seen (2026-11-30)
  - [x] **M6.5e** The cost (`npm run perf`) and the visual bar's drive pictures taken again (2026-11-30)
- [x] **Check-in 2 with Tane** after M6.5 (after M6.4 if M6.5 is cut): listen and look (2026-11-30; answers in STATE.md, "Check-in 2 with Tane")
  - [x] **M6.5f** Tane's tuning: the flame straight back, the smoke and sparks a touch smaller (2026-11-30)
- **M6.4 reworked** (Tane at check-in 2; planned and approved 2026-11-30):
  - [x] **M6.4c** No engine; the ground under the wheels (pure and on the page) (2026-11-30)
  - [x] **M6.4d** The race and menu cues, pure (2026-11-30)
  - [x] **M6.4e** The cues on the page; Tane listens (2026-11-30; Tane to listen)
  - [x] **M6.4f** Trimmed to Tane's picks (2026-11-30; sound from files, Tane)
  - [x] **M6.4g** The sound files in: the countdown, the gravel, the finish (2026-11-30)
  - [x] **M6.4h** The music: six tracks, one an island; the results loop; Tane listens (2026-12-01; Tane listened)
  - [x] **M6.4i** The sound's balance (Tane, 2026-12-01): the music quieter; lowered under the countdown; stopped at the finish line (2026-12-01; Tane listened: good)
- **M6.6** Settings:
  - [x] **M6.6a** Settings, pure, kept in `localStorage` (2026-12-01)
  - [x] **M6.6b** The settings card on the page (2026-12-01; Tane: fine)
  - [x] **M6.6c** The time of day in four periods (Tane after M6.6b; 2026-12-01)
  - [x] **M6.6d** Developer mode, `dev=1`: T, F, L, the lab and the sheets only for us (Tane after M6.6b; 2026-12-01; Tane: good)
- **M6.7** Speed and size (measured and planned 2026-12-01; frame times and world times met, the load on Slow 4G missed; Tane's answers in STATE.md):
  - [x] **M6.7a** `npm run load`: the built game's load time on Slow 4G and Fast 4G (2026-12-01)
  - [x] **M6.7b** Rapier's WebAssembly in its own file, shared by the page and the bot worker (our own Vite plugin) (2026-12-01; Slow 4G 20 s to 11.9 s)
  - [x] **M6.7c** The loading order: the bot's race and the effect pictures after the engine (2026-12-01; Slow 4G 10.6 s)
  - [x] **M6.7c-2** The engine preloaded as the page opens (Tane, 2026-12-01; Slow 4G 8.8 s)
  - [x] **M6.7d** The numbers recorded against the targets (2026-12-01; all three met)
- **M6.8** Generator `v1` (planned 2026-12-01; Tane: keep every released version; v0 favourites keep the note):
  - [x] **M6.8a** `v1` and the pin test (2026-12-01)
  - [x] **M6.8b** The generator picked by version; `docs/GENERATOR_VERSIONS.md` (2026-12-01)
- **M6.9** Version 1 (planned 2026-12-02; Tane: GitHub Pages, the name Random Racing, Claude's scripted check and Tane's checklist, no licence):
  - [x] **M6.9a** The name: Random Racing (2026-12-02)
  - [x] **M6.9b** Hosting: the build for `/Random-Racing/`, served under it and tested; the Pages workflow (2026-12-02)
  - [x] **M6.9c** The version 1 table by script in Chrome, Edge and Firefox (`npm run version1`) (2026-12-02; two fixes)
  - [x] **M6.9d** README for players; `docs/DEVELOPING.md`; version 1.0.0 (2026-12-02)
  - [x] **M6.9e** The pull request with Tane's checklist; **sign-off**; merge; the live site checked; `v1.0.0` released (signed off 2026-12-02, PR #13; released 2026-12-02)

### Version 2

Planned with Tane on 2026-12-18 (`docs/GAME_BRIEF.md`, "Version 2"). One milestone at a time, each planned in plan mode before its code; each goes live when merged (the site publishes `main`), numbered 1.1.0, 1.2.0 and so on, and 2.0.0 when the list is complete.

**Milestone 7: computer racers** (branch `milestone-7-racers`, issue #15; the parts: [`docs/plan/M7-racers.md`](plan/M7-racers.md))

- [x] **M7.0** Plan approved; the brief's "Version 2", this build order, the milestone's file, STATE.md; issues #15 to #22 (2026-12-18)
- **M7.1** Several karts in one race:
  - [x] **M7.1a** Several kart bodies in one physics world; the time trial unchanged (2026-12-18)
  - [x] **M7.1b** The race of several karts (`src/sim/field.ts`); the step's cost measured (2026-12-18; 8 karts under 0.9 ms a step)
- [x] **M7.2** Gentle bumps; passing through after a respawn (2026-12-18; 1.5 rad/s for 0.25 s, 1.5 s and until clear)
- [x] **M7.3** The grid and places, pure (2026-12-18; seeds 1 to 200, the least room to the edge 3.3 m)
- **M7.4** The racers:
  - [x] **M7.4a** Lanes and passing (2026-12-18; seeds 1 to 20: walls within the bot +4, contacts up to 35 a race)
  - [x] **M7.4b** Skill, spread and catch-up; one fingerprint in Node, Chromium and Firefox (2026-12-18; medians Hard < Normal < Easy on seeds 1 to 20; seed 7's race of 8 `85ea1419` everywhere)
- **M7.5** On the page:
  - [x] **M7.5a** The screens, pure: Single player, its card, the Racers and Skill rows, the address options (2026-12-19; the page shows the cards, a race against the racers is one kart until M7.5b)
  - [x] **M7.5b** The race on the page: racers drawn, the place, the results (2026-12-19; seed 7's race of 8 at Hard replayed on the page as Node's)
- [x] **M7.6** Speed: a race of 8 in `npm run perf` (2026-12-19; at 1080p on the Arc the 95th 9.6 to 15.0 ms at High and Low, turn one and the run-on included, after the drift shaders were built before the race and the run-on paced by time)
- [x] **Check-in with Tane**: races on seeds 7, 1, 42, 2024 and 5 at each skill (2026-12-19, raced before M7.6; answers in STATE.md: the three modes made obvious on the card, racers choosing per corner whether to drift and Hard quicker, less smoke in turn one; the rest good)
- **M7.7** Tuning from the check-in (planned with Tane in plan mode, 2026-12-19; the parts in `docs/plan/M7-racers.md`):
  - [x] **M7.7a** The Single player card's three modes; Race opens its own Race card (2026-12-19)
  - [x] **M7.7b** Racers go round your kart instead of queueing behind it (Tane signed it off on a race by hand, 2026-12-20; the bar from the first measurement, written in STATE.md before tuning; first step, the passing line out to 5 m, committed 2026-12-20; measured again after M7.7c on 2026-12-20, the bar still not met; Tane raced Hard by hand; second step 2026-12-20: racers never give way to your kart, and every racer now passes; Tane to judge it by hand)
  - [x] **M7.7c** Racers choose per corner whether to slide; Hard faster than the bot's ghost (2026-12-20: no drift corner is quicker on grip, so no per-corner choice; Tane chose racers that come out of a slide without running wide; Hard 4.6 s ahead of the ghost by the median of seeds 1 to 20)
  - [x] **M7.7d** Smoke thinner in a pack (2026-12-20; Tane signed off the pictures)
  - [x] **M7.7e** README; version 1.1.0; pull request; **sign-off**; merge; the live site checked; release (signed off 2026-12-20, PR #23 merged, the live site checked, `v1.1.0` released)

**Milestone 8: online with friends** (branch `milestone-8-online`, issue #16; the parts: [`docs/plan/M8-online.md`](plan/M8-online.md))

Built in waves, the parts of a wave at once by sub-agents (the milestone's file, "Who builds what, and when"). Tick a part when the lead has merged it.

- **Wave 0** (lead):
  - [x] **M8.0** Plan approved; this build order, the milestone's file, STATE.md; issue #16; names checked against M7; wrangler 4.176.0; the `wrangler dev` spike (2026-12-21)
  - [x] **M8.1** The messages and the shared shapes, pure (2026-12-21; a kart is 57 bytes, 8 in one message 458)
- **Wave 1** (four sub-agents at once):
  - [x] **M8.2** The room's rules, pure (2026-12-21; 45 tests; a room full only at 8 players, late joiners watch)
  - [x] **M8.4a** Karts from the network in the field; the single player game unchanged (2026-12-21; Tane's bump bar between computers: an off-centre clip within 17 degrees)
  - [x] **M8.4b** Racers among several players: never giving way to any, catch-up by the nearest (2026-12-21; seed 7's race of 8 pinned at `582bdc7e`)
  - [x] **M8.4c** Friends' karts pushable on your computer, measured first (2026-12-21: worse, not built; Tane kept the never-pushed kart)
  - [x] **M8.5** Smoothing and the shared clock, pure (2026-12-21; drawn 0.1 s behind on a quick link up to 0.2 s on a slow one; every bar met from 30 to 200 ms)
  - [x] **M8.7a** The screens, pure: Multiplayer, the lobby, watching, the address options (2026-12-21; Multiplayer hidden until M8.7c)
- **Wave 2** (four sub-agents at once):
  - [x] **M8.3** The server (a Durable Object a room), tested through `wrangler dev` (2026-12-21; 8 connections, a race's messages at 10 times real speed, none dropped)
  - [x] **M8.6a** The online race without the page, through a fake relay (2026-12-21; 8.3 KB/s a guest; a new host 2.2 s after the old stopped)
  - [x] **M8.6b** The link to the server (2026-12-21; checked against the local server)
  - [x] **M8.7b** The view: karts from the network and name tags (2026-12-21; tags HTML over the canvas)
- **Wave 3** (two sub-agents at once):
  - [x] **M8.7c** The lobby on the page (2026-12-21; Chromium and Firefox)
  - [x] **M8.8** Publishing: the server's workflow, `npm run preview`, README and DEVELOPING
- **Wave 4** (the lead, and one sub-agent):
  - [x] **M8.7d** The race on the page: the session, the karts and tags, the 60 s, the results
  - [x] **M8.9** Speed: an online race in `npm run perf`
- [x] **Check-in with Tane** and friends on the preview address (2026-12-22: all good, no tuning asked for)
- [x] **M8.10** Tuning; version 1.2.0; pull request; **sign-off**; merge; release (2026-12-22: no tuning asked for; PR #25 signed off and merged, the live site raced on, `v1.2.0` released)

**Milestone 9: power-ups** (branch `milestone-9-power-ups`, issue #17; the parts: [`docs/plan/M9-power-ups.md`](plan/M9-power-ups.md))

Built in waves, as Milestone 8 (the milestone's file, "Who builds what, and when"). Tick a part when the lead has merged it.

- **Wave 0** (lead):
  - [x] **M9.0** Plan approved; this build order, the milestone's file, STATE.md, the brief; issue #17; the assets gathered (2026-12-31; Tane's pick page follows in wave 1)
  - [x] **M9.1** The shared shapes, `config.items`, the item button, protocol 2 (2026-12-31)
- **Wave 1** (four sub-agents at once):
  - [x] **M9.2** The rules, pure: box rows, what a box gives, every item (2026-12-31)
  - [x] **M9.3** What an item does to a kart: the spin-out and the pushes (2026-12-31; a Gust 2 s long, a hit costs 1.6 s)
  - [x] **M9.4** Room, server and link: events and the Items setting (2026-12-31)
  - [x] **M9.5** The view: boxes and items from online models, the spin, the bubble (2026-12-31)
- **Wave 2** (three sub-agents at once):
  - [x] **M9.6** A race with items; racers use them (2026-12-31; two bars changed with Tane: STATE.md, "M9.6")
  - [x] **M9.7** The screens, pure: the Items row, the item card (2026-12-31)
  - [x] **M9.8** Sounds (2026-12-31; Tane to listen)
- **Wave 3** (two sub-agents at once):
  - [x] **M9.9** Single player on the page (2026-12-31)
  - [x] **M9.10** Online without the page, through the fake relay (2026-12-31)
- **Wave 4** (one sub-agent, and the lead's heavy runs):
  - [x] **M9.11** (2027-01-01) Online on the page; items in `npm run perf`
- [x] **Check-in with Tane** and friends on the preview address (2027-01-01, with all ten items: no changes asked for)
- **The second half** (Tane, 2027-01-01: four more items so the leader has a choice, a roll on the card; `docs/plan/M9-power-ups.md`, "The second half"):
  - [x] **M9.13** The shared shapes for ten items; Tane's three sounds (2027-01-01)
  - [x] **M9.14** (2027-01-01) Rules: the roll, Crab, Conch, Parrot, Wave; the new table
  - [x] **M9.15** (2027-01-01) View: the four drawn
  - [x] **M9.16** (2027-01-01) The rolling card, and the sounds
  - [x] **M9.17** (2027-01-01) Online: robbery, Conch and Wave through the fake relay
  - [x] **M9.18** (2027-01-01) Racers use the four; the 20-seed bars again, all met
  - [x] **M9.19** (2027-01-01) The page: all of it joined
- [x] **M9.12** (last) Speed; README; tuning; version 1.3.0; pull request; **sign-off**; merge; release (2027-01-01: no changes asked for; PR #27 signed off and merged, the live site raced on, `v1.3.0` released)

**Milestones 10 to 14** (plan each in plan mode first, on its own branch):

- [ ] **Milestone 10: kart choice and paint** (issue #18)
- [ ] **Milestone 11: a cup of four islands** (issue #19)
- [ ] **Milestone 12: night on every island** (issue #20)
- [ ] **Milestone 13: new places, generator v2** (issue #21)
- [ ] **Milestone 14: replays** (issue #22)

## The routine for one part

The same every time. A part is one ticked line above.

1. **Read** the part's row in its milestone's file (`docs/plan/`), the code it names, and STATE.md's "Working agreements". At the start of a step (5, 6, 7 and so on) and of a milestone, write the plan in plan mode and wait for Tane's approval (CLAUDE.md). The plan can be short: this file is what it starts from.
2. **Write the tests** the row lists, in a test file beside the code (`steer.test.ts` for the pure sums, `steering.test.ts` for the car on a test ground, as `drive.test.ts` and `driving.test.ts` are).
3. **Run them and see them fail** for the right reason (the function is missing, or the car does not yet do it), not for a typo.
4. **Write the code**, the least that passes. Every number goes in `src/config.ts` with a comment saying what it is; every new config block gets its type (`SteerConfig` and so on, beside `EngineConfig`).
5. **Run everything**, from PowerShell: `npx vitest run --maxWorkers=6`, then `npm run typecheck`, then `npm run e2e` (about 25 minutes; laptop awake). Never chain a test run and a commit in one command.
6. **If anything drawn changed**, take the pictures and look at them beside `docs/VISUAL_BAR.md` ("How to check a visual change").
7. **Measure** what the row asks for with a throwaway `src/explore.tmp.test.ts` (run with `--silent=false` to see its output; delete it before committing) and put the numbers in STATE.md.
8. **Commit, push, record.** One commit for the part. Update STATE.md ("Where we are", the step's own section, the session log) and tick the line in "The build order" above, in the same commit. Then a short report to Tane in plain words: what changed, how to try it, what is next.

**Commit messages** follow the ones in `git log`: `M3 step 4d: ` then one plain sentence of what the car or the page now does, the files and functions, the config values, the tests, the measured numbers, the test counts, and `STATE.md: 4d done, 4e next`. **Never any Claude attribution**, on commits, pull requests or issues.

**Stop only at the end of a part.** Do not start the next part's edits while a long test run for the last one is still going.

## When something does not go to plan

| What happens | What to do |
| --- | --- |
| A "done when" number cannot be met | Tune the config first (the row's "if it goes wrong" says which lever). If it still cannot be met, stop and tell Tane what the best number was and what changing the test would give up. Never loosen a number quietly |
| A rule here is wrong or cannot work | Say so, propose the smallest change that keeps the rule's purpose, fix this file with the code |
| The browser suite fails on pages that "did not load in time" | It is the laptop, not the code, until shown otherwise: check Windows' event log for standby (Kernel-Power 506 and 507), run the failed tests again alone (`npx playwright test --project=chromium -g "part of the test name"`), and ask Tane to run the suite by hand. Say plainly in the commit what did and did not pass |
| A fingerprint differs between Node, Chromium and Firefox | Stop. Something in `src/sim` or `src/gen` is using inexact maths or the frame clock. Find it before building anything else: everything later rests on it |
| A test that passed yesterday fails today with no change near it | Use `git stash` to run it on the last commit. If it fails there too it is the machine or a flaky test: fix the test's wait, not its meaning |
| A new package would help | Ask Tane first, and pin its exact version (CLAUDE.md) |
| The work is bigger than the row suggests | Split the part (4d-1, 4d-2), record the split in the milestone's file and the build order, and still end each piece with passing tests and a commit |

**Whose call is it?** Claude's: names, how the code is laid out inside the planned folders, starting values, anything this file leaves open that Tane will not see or feel. Tane's: anything that departs from the brief, how the game feels (speed, steering, drift, camera), how it looks, what is cut, any change to a "done when", new packages, sign-offs. When a call is Claude's, make it, write it in STATE.md's "Decisions" with the reason, and say "Claude's call, for Tane to judge" in the report.

## What to ask Tane at each check-in

The check-ins are lines in the build order. Bring the page running, a short list of seeds to try, and these questions. Write the answers into STATE.md's "Decisions" and turn them into config values.

**Check-in 1, after step 5** (the car drives, steers and reverses; no drift, hard walls, no respawn yet: say so first). Seeds to try: 7 (hilly), 1 and 3 (mountain, 15%), 42 (sloped start), 28496 (gorge), 2024 (rolling, wooded).

1. Is the speed right? Top speed is 30 m/s (108 km/h); it takes about 4 s to reach.
2. Is the steering right? A 60 m circle at top speed, 6 m at walking pace. Too heavy, too twitchy?
3. Does braking into reverse on one pedal feel right?
4. The camera: how far back (6.5 m), how high (2.4 m), how wide (60 degrees), how quickly it follows.
5. The car's look, against `docs/VISUAL_BAR.md`'s proposal. If yes, its pictures become references.
6. The walls (decided for Tane to judge on 2026-11-15 and 16): are they in the right places? Is 40% the right slope to keep one? Should beaches stay open? Only half the seeds with sea beside the road have an opening onto it: enough?
7. The controller: dead zone, triggers.

**Check-in 2, after step 9** (drift, boost, surfaces, respawn, with the tuning panel open and step 9's table to hand). Same seeds, plus the corners the table names.

1. Starting a drift: is 40% of top speed the right threshold? Is the hop right, drawn only?
2. The slide: the angle (15 degrees since 6g), how tight and how wide it can go (circles of 28, 57 and 203 m at any speed since 6h-4).
3. The tiers (1, 2 and 3 s) and the boosts (0.5, 1.0 and 1.6 s at 1.15 times top speed since 6h-4, steering as at top speed): worth the risk? Too weak or too strong?
4. Is drifting the fastest way through each kind of corner when driving by hand, as the table says it is for the bot?
5. Walls: does a glancing hit feel gentle enough? Does a head-on one feel fair?
6. Grass and sand (40% slower): does cutting a corner ever pay?
7. Respawn: is 1 s right? Does it put the car somewhere sensible every time?
8. Anything that made the car flip, stick or fall through.

**At each milestone's sign-off:** the brief's "done when" for that milestone, shown working; what was left out and why; the known issues that milestone added.

**Questions only Tane can answer, with the step that needs the answer:**

| Question | Needed by |
| --- | --- |
| How many laps does a ghost cover: the best single lap, or the whole 3-lap race? (Tane, M5.0: the whole race) | M5.0 |
| May a favourite saved before the generator is `v1` stop rebuilding when the generator changes? (Tane, M5.0: yes, with a note on screen) | M5.0 |
| What is cut from Milestone 6 if it runs long, and in what order are its steps wanted? (Tane, M6.0: the plan's order; only the new effects, M6.5, may be cut) | M6.0 |
| How should a bridge look on top (wooden planks and timber railings, another colour, or by its size)? Which crossings (a river to the sea, an inlet, a dry ravine), on how many seeds? (Tane, 2026-11-26: by size, wooden for short and low, concrete otherwise; no paint on planks; railings to match; a rumble, grip unchanged. All four kinds (inlet, river to the sea, ravine, river in the hills), about half the seeds, one a lap, up to 250 m) | M6.1c, M6.1d |
| When the generator changes after `v1`: keep every released version runnable, or store each favourite's centre line? (The brief allows either) (Tane, 2026-12-01: keep every released version; v0 favourites keep the note) | M6.8 |
| Where is version 1 hosted, and under which name ("Seed Circuit" is a working title)? (Tane, 2026-12-02: GitHub Pages; Random Racing) | M6.9 |
| What is version 2, and in what order? (Tane, 2026-12-18: online with friends, power-ups, easy overtaking without slipstream, kart choice and paint, computer racers, a cup, night on every island, new places and weather, replays; racers first, then online, then power-ups; not a daily island or ghost sharing) | M7.0 |
| How many karts, how good are the racers, where do you start? (Tane, 2026-12-18: 8; Easy, Normal, Hard with gentle catch-up; lanes, not a racing line; 1 to 7 racers chosen; a random grid place kept on restart) | M7.0 |
| Which game server for online play, and who sets it up? (Tane, 2026-12-18: Cloudflare Workers with Durable Objects; Tane sets up the account) | M8.0 |
| Which items, what a hit does, how many are held, how far the back is favoured, whether items can be off? (Tane, 2026-12-31: six island items; a spin-out of about 1 s; one; clearly; an Items row, on by default; drawn from online assets) | M9.0 |
| Does the seed or the player pick the new places (city, desert, snow)? Does a seed ever pick night or weather itself? | M13.0 |

## Where each known issue is dealt with

Every item under "Known issues and risks" in `docs/STATE.md`, by the step that deals with it. "Tane" means it is a question for the check-in or step named; "left" means it stays as it is unless Tane asks. When a step deals with an issue, take it off STATE.md's list in the same commit.

| Issue (STATE.md) | Dealt with in |
| --- | --- |
| The start line can sit on a steep slope (seed 5, 8%, since the 20 m road; seed 42 before) | **M4.1** |
| A gorge can hold the start gate (seed 28496 at 12 m; on the 20 m road the gorges are seeds 39898 and 42, not at the start) | M4.1 checks it; 5d's camera clearance is tested through seed 42's gorge |
| Mountain placement near-misses on test islands of seed 5 (6h-3) | Left (Tane, M6.3, 2026-11-28: checking feet at 64 points would also remove the gorges) |
| Wall ends are ramps; hillsides of up to 40% open beside mountain roads | **7b** (the wall end met head on), **4e** and **8** (climbing back up, sliding down) |
| Few roadsides open onto the sea; beaches open; the 40% wall rule | Tane, **check-in 1** (question 6): answered 2026-11-17, the walls are fine as they are |
| Nobody has watched the grass move; from the road it reads as a fine texture | Tane, **check-in 1** (the chase camera is lower and closer than the flying one) |
| Near and far tree shapes swap a whole square at once | Watched while driving at **check-in 1**; fixed in **M6.7** if it shows |
| Mountain worlds are the slowest to build (3.0 to 3.3 s headless); Firefox 1.6 times slower than Chromium | **M6.7** (the budget test uses seed 7 and passes) |
| The grass's 176,000 triangles; the most wooded islands' 589,000 from above; the water shader's cost; Low gains least from above; the page draws every frame | **M6.7**, and **10b** checks the chase view |
| Sea cliffs and cut banks have a saw-tooth top edge on the 3 m grid | **M6.3d** (done: squares over 70% steep split along the slope's edge) |
| The sun's glare from above is a wide pale patch with wave stripes | **M6.3e** (done: 30% from high up) |
| Clouds dark grey-brown at 07:00 and 19:30; those times quite dark; 18:30 called "evening light" with a blue sky; 10:00 called "midday light" | **M6.3f** (done: peach clouds, lighter low-sun hours, evening from 19:00) |
| The round cone under a massif | Left (Tane, M6.3a, 2026-11-28: a lobed foot barely showed; the round look is the coast's cliffs) |
| Mountain rock in hard-edged bands; the peak a bit lumpy | **M6.3c** (done: the edges wander; the peak left, Tane) |
| The coast cuts high ground into curved rock bands | Left (Tane, M6.3, 2026-11-28: the biggest and riskiest of the list) |
| Steep rock cuttings beside mountain roads | **M6.2** (tunnels take the deepest), then **M6.3b** (done: they lie back; the coast's cut into high ground, left, makes the trenches) |
| Flat seeds show large sandy patches; the mown strip is the same width everywhere; nothing cleared round trees in long grass; the wind blows the same way on every island | Left (Tane, M6.3, 2026-11-28) |
| From far above, islands look fairly bare; tree shadows small at midday | Left (Tane, M6.3, 2026-11-28) |
| From the chase camera in long meadow grass, the flower dabs look large and busy | **M6.3g** (done: about half the size within 6 m) |
| The circling camera frames only part of the biggest islands; it can look through clouds | Behind the title and results cards it circles close in round the track (the check-in after M4.4); elsewhere left (a debug view) |
| A close camera checks the ground, not trees | Left (close views are for screenshots) |
| The verge dips a little at its outer edge on steep banks | Left; the barrier footing hides it |
| Islands big and blobby; coastal mountain seeds keep the sea further out and have less sea beside the road; mountains lower than asked; circling summits lower; fewer circling laps go round the summit; not every island gets a peak; a bay reaches 10 m only beside low road; enclosed water possible | Left: generator character Tane has seen and accepted. Revisit only if Tane asks before **M6.8** |
| Almost every track has a hairpin; folds modest; winner scores cluster; lap height a little under target; some Milestone 1 winners changed | Left (scoring), unless step **9**'s table shows a kind of corner the car handles badly |
| The lab: the sidebar taller than 720 pixels; the rejected-layouts overlay usually empty; the contact sheet frame generous; wall lines thin from far out | Left (debug views) |
| Two test files never seen failing for a reason other than a missing module | Left |
| Timing on the laptop is unreliable for spells; the browser suite times out in long runs | The working agreements and "When something does not go to plan" |
| Edge is not tested separately | **M6.9c** (done: `npm run version1` runs in the installed Edge) |
