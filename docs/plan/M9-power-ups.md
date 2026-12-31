# Milestone 9: power-ups

Part of the plan. `docs/PLAN.md` has the build order, the routine for one part, what to do when something does not go to plan, and the questions for Tane; this file has the parts of one milestone. The version 2 design is in `docs/GAME_BRIEF.md` ("Version 2").

Issue #17. Planned in plan mode and approved by Tane on 2026-12-31 (plan file: `C:\Users\tanee\.claude\plans\start-milestone-9-power-ups-lovely-puddle-of-df4b098c-6873-478b-8f2e-00fd025ac781.md`).

Version 2 is about racing other people. Racers (M7) and online (M8) are live; a race is now decided by driving alone, so a kart that falls behind mostly stays behind. Milestone 9 adds item boxes and six items of our own, in races against the racers and online at once, with stronger items further back, so overtaking stays easy and a lead is never safe.

Branch `milestone-9-power-ups`, one pull request, version 1.3.0. Built in waves by sub-agents, as Milestone 8 was.

**Done when:** a race against 1 to 7 racers, and an online race with friends, plays with items from the menu and back; everyone online sees the same boxes, traps, hits and results; with Items off a race is today's race step for step (seed 7's race of 8 still `582bdc7e`), and the time trial, ghosts and islands are untouched; 60 frames a second at 1080p on the Arc (95th percentile under 16.7 ms) with items on, single player and online; Tane's sign-off after racing on the preview address.

## Tane's answers (2026-12-31)

1. **Six island items** (table below). 2. **A hit is a spin-out of about 1 s**, drawn, not simulated; speed falls to 40%, the drift charge is lost, then 2 s safe. 3. **One item held.** 4. **Catch-up is clear:** the leader mostly Seaweed and Bubble, the last places mostly Gull and Gale. 5. **An Items row, On by default**, on the Race card and in the lobby (host chooses). None in the time trial or free drive. 6. **Racers use items on you like on any other kart**, timed by skill. 7. **One check-in, at the end**, on the preview address. 8. **Online assets for the power-ups**, not shapes made in code.

| Item | What it does (starting values, all in `config.items`) | Drawn by |
| --- | --- | --- |
| **Gust** | A boost: 1.15 x top speed, pushed at 20 m/s², 2 s (1.5 s in the plan gained too little; M9.3) | front (rarely), middle, back |
| **Seaweed** | Dropped 3 m behind you; the first kart over it is hit; gone after 45 s. Can hit you too, after 1 s | front, middle |
| **Bubble** | Takes one hit for you, or pops after 8 s | front, middle |
| **Coconut** | Rolls ahead along the road at 75 m/s in the lane you fired it from, up to 5 s; hits the first kart it meets | middle |
| **Gull** | Flies along the road at 80 m/s to the kart one place ahead and hits it; up to 8 s. The target is warned 2 s before | middle, back |
| **Gale** | 1.25 x top speed for 4 s, grass does not slow you, nothing hits you. Only when 60 m or more behind the leader | back |

Bands: first place is "front", the last third is "back", the rest "middle". Weights: front Seaweed 50, Bubble 40, Gust 10; middle Gust 35, Coconut 30, Gull 15, Seaweed 10, Bubble 10; back Gull 35, Gale 35, Gust 30.

## Online assets

- **What:** 3D models (item box, coconut, gull, seaweed), an icon for each item, and sounds (box taken, seaweed, coconut hit, gull, bubble pop). Gust and Gale use more sprites from Kenney's Particle Pack, already the source of the drift's effects. A bubble is a see-through ball: a found model if one is good, otherwise a plain sphere, and I will say which.
- **Licences:** CC0 or CC-BY only; no share-alike, no "royalty free" marketplace files. Every file is copied unchanged, listed with author, licence, source and SHA-256 in `public/items/LICENSE.md` or `public/sounds/LICENSE.md`, and CC-BY authors are named in the README, as the music is.
- **Found so far** (Poly Pizza, CC-BY 3.0 on their pages): [Flying seagull](https://poly.pizza/m/6Tpj_vcWP3f), [Coconut](https://poly.pizza/m/fY5jzVAVuCl), [Seaweed 3](https://poly.pizza/m/f_gXhnf06Oc). Crates by [Quaternius](https://poly.pizza/m/YAghI6GBls), licence still to confirm. Their look, triangle counts and file types are not checked yet. Kenney's own site refused automated reading.
- **Tane picks** from one private page showing two or three candidates of each model and icon beside a kart, with the sounds to play. It goes up during wave 1 and holds nothing up: the drawing code takes any file, and my first choice stands in until then.
- **How they are drawn:** Three.js's own `GLTFLoader` (part of `three`, so **no new package**). Each model's colours are baked into its corners and it is flat shaded, so it suits the island's look and costs one draw call a kind. At most 1,500 triangles a model and 500 KB in all. They load after the engine, so the time until Race can be picked does not move; a race started before they arrive shows plain stand-in shapes.
- `docs/VISUAL_BAR.md` and the brief say "built in code, no image files": both get this exception, in Tane's name.

## Claude's calls, for Tane to judge

- **E uses an item** (left shoulder button on a controller). Both are free today.
- **A held-item card in the bottom left**, the only corner free in every kind of race: icon, name, "E". "Gull behind you!" shows there too.
- **Box rows:** five boxes across the road about every 450 m (3 to 6 rows a lap), on straights, never within 120 m past the start, 15 m of a lap gate, or in a tunnel. A taken box is back after 6 s. Placed by the race from the lap, so **islands do not change** and there is no new generator version.
- **No glow on items.** Bloom costs about 2.2 ms a frame and an online race has about 0.6 ms to spare; the visual bar also keeps glow for the drift. Items cast no shadow, as the kart.
- **Seaweed only drops behind, the Coconut only goes ahead.** No aiming.
- A kart that is waiting to be put back, passing through others, or finished cannot be hit. A held item is kept through a respawn and lost at the finish.
- The items drawn differ each race and each restart, but come from a seed given to the race, so a race still replays exactly.
- Only your own kart's item sounds play, and hits near you, quieter with distance.
- Racers do not steer round Seaweed or towards boxes in this milestone.
- A page reloaded mid-race does not see Seaweed dropped before the reload, and cannot be hit by it.

## How it works

- **One set of rules, `src/sim/items/`, pure**, stepped beside the field by `createRacing`. It reads each kart's place on the lap (`progress.along`, `off`), so no new physics bodies.
- **Coconut and Gull positions are worked out from their launch and the time alone**, so every computer has them in the same place with one message.
- **Online, each computer judges only the karts it drives** (issue #17: a hit is decided by the kart that is hit). It takes boxes and items at once with no wait, and tells the others in small event messages. The server only passes them on. The alternative, the server deciding everything, would make every box and boost wait for the network and need the island on the server.
- What a kart holds and what acts on it travel in `KartRecord.item` and `effect`, kept free for this in M8, so a new host takes the racers over with their items.
- **What an item does to a kart is an "aid"** passed into the field's step, as the race start's launch is, so the car remembers nothing new and a race without items is untouched.

### Shared shapes (built 2026-12-31, M9.1)

`src/sim/items/types.ts`, `src/net/types.ts`, `src/net/protocol.ts`, `src/sim/input.ts` and `config.items` are the reference; this is the short of it.

- **Items:** `ItemKind`, `ITEM_KINDS` (fixed order), `itemNumber` / `itemOf` (0 is none), `EFFECT` (the bits of `KartRecord.effect`). `ItemsState { clock; boxes; karts: KartItems[]; things: Thing[] }`, plain data in **whole steps of the item clock** (0 at the countdown's start; online the shared clock's step). Stamps are -1 for never; "until" is up to, not including.
- **A step:** `ItemAsk` (the clock, every kart as `ItemKart`, which karts are `judged` here, the news `heard`) in; `ItemStep` (the new state, a `KartAid` or null a kart, the news to `told`) out.
- **News:** `ItemNews { type: 'take' | 'use' | 'hit' | 'pop' | 'block'; kart; clock; item; id; along; off; other }`. `pop`: a bubble took the hit and popped. `block`: the thing is gone, but nothing could hit the kart then; its bubble is kept. Over the network it is an `EventRecord`: the same with room slots and shared-clock ms, 22 bytes. `PROTOCOL` is 2.
- **The button:** `InputRecord.item`, bit 26, E or the left bumper. The field leaves it out of its fingerprint; the rules see the press go down through `KartItems.pressed`.
- `RoomSettings.items`, `RaceView.items`, `DrawnKart.item` and `.effect`, `config.online.maxRate` 60.

**Names each part gives the others** (build to these):

- **M9.2** (`src/sim/items/`): `rows.ts`: `placeBoxes(world, cfg): BoxSpot[]`. `deal.ts`: `bandOf(place, count, cfg): 'front' | 'middle' | 'back'`, `dealItem(seed, kart, box, clock, band, behindLeader, cfg): ItemKind` (a hash of its arguments, no state kept). `rules.ts`: `createItemRules(world, cfg, seed): ItemRules` (`ItemRules.boxes: BoxSpot[]`), `startItems(rules, count): ItemsState`, `stepItems(state, ask, rules): ItemStep`, `thingPlace(thing, clock, karts, rules): { along; off }` (where a thing is now, for drawing and judging; a gull eases across to its target), `gullArrives(state, kart, karts, rules): number | null` (seconds until a gull reaches it, for the warning and the racers), `effectOf(items, clock, rules): number` (the `EFFECT` bits), `hashItems(hasher, state)`.
- **M9.3**: `Field.step(inputs, aids?: readonly (KartAid | null)[])`; `Car.step(input, touch, launch, aid)`; `DRIFT_ENDS` gains `'item'`, last.
- **M9.4**: `Link.sendEvents(events: readonly EventRecord[])`, `Link.onEvents(handler: (events, receivedAt) => void)`; `RoomEvent` gains `{ type: 'events'; conn; events; bytes }`; `Outgoing` gains `{ kind: 'events'; to; events }`. M9.4 adds these to `src/net/types.ts` itself, the one shared file it may edit.
- **M9.5** (`src/render/`): `ItemsShown { boxes: { position; up: boolean; since: number }[]; things: { key: string; kind: ThingKind; position; heading: number; age: number }[]; moment: number }` and `WorldView.setItems(shown: ItemsShown | null)`; a kart's own share through its pose: `KartItemLook { spin: number /* 0 to 1 through the spin-out, or 0 */; bubble: number /* 0 to 1, how whole */; gust: boolean; gale: boolean; hitFor: number /* steps since a hit, or -1 */ }`, given to `kartPose` and `shownKart` as an optional last argument; `roadPoint(world, along, off): { position; forward; right }` and `roadUp` are in `src/sim/items/road.ts` (built in M9.1).
- **M9.6**: `RacingSetup.items?: { seed: number }`; `Racing.items(): ItemsState | null`, `Racing.itemRules: ItemRules | null`, `Racing.hear(news)`, `Racing.tell(): ItemNews[]`, `Racing.step(yours, clock?)`.

## The parts

| Part | Build | Done when |
| --- | --- | --- |
| **M9.0** (lead) | `docs/plan/M9-power-ups.md` from this plan; the build order in PLAN.md; STATE.md's new section; **Milestone 8's section moved unchanged to `docs/archive/STATE-milestone-8.md`** with the same heading note as Milestone 7's, its decisions and known issues staying; the brief (answers, controls, assets); issue #17's "done when". Asset candidates gathered and checked; the pick page | Docs pushed; at least one usable file for each model |
| **M9.1** (lead) | The shared shapes above; `config.items`; the `item` input on keyboard, controller and merge; protocol 2 | An event round-trips; every old packed input reads the same; `item` pressed changes no fingerprint without items; every existing pin passes |
| **M9.2** | **The rules, pure** (`src/sim/items/`): `rows.ts` places boxes, `deal.ts` picks an item by place, `rules.ts` steps everything | A test a rule. Rows on seeds 1 to 200 keep every limit, 3 to 6 a lap. 10,000 deals a band within 2% of the weights. Coconut hits the first kart in its lane, never its owner; Gull only its target, and flies off if that kart finishes; Bubble and Gale stop a hit; 2 s safe after one; two karts taking one box both keep it; a clock jump judges nothing it skipped |
| **M9.3** | **What an item does to a kart** (`field.ts`, `car.ts`, `drift.ts`): the aids | No aids: every pin unchanged. On flat ground a hit falls to 40% within 1 s, stays upright, within 1 m of its line, and costs 1.2 to 2 s in all; Gust gains 0.3 to 0.6 s, Gale 1 to 1.8 s. On seeds 7 and 1 a kart hit in each kind of corner stays on the island |
| **M9.4** | **Room, server and link:** `room.ts` (the setting; events passed on, a player's own or the host's racers' only), `roomObject.ts`, `online.ts`, `smooth.ts`, `fakeRelay.ts`; `maxRate` 40 to 60 | Events reach everyone but the sender, stamped with the slot; someone else's slot is dropped; the host alone changes Items; a version 1 game is told to reload; the busiest second of a host with 7 racers stays under the limit; `npm run server:test` passes |
| **M9.5** | **The view** (`src/render/itemsView.ts`, `itemModels.ts`, kart pose): boxes, seaweed, coconuts, gulls and bubbles, one instanced draw a kind; the drawn spin, a few stars on a hit; tunnel light; `look=items` test address | Pictures on seeds 1, 7, 42 and 2024 and at low sun, looked at against the visual bar: box row near and at 100 m, each item, a hit, a pack. The same address twice gives the same picture. A missing file shows the stand-in |
| **M9.6** | **A race with items** (`racers.ts`, `racer.ts`, `items/racerUse.ts`): rules, field and racers joined. Easy waits 3 to 6 s and often misses the moment, Normal 1.5 to 3 s, Hard fires when a kart is lined up and keeps a Bubble for a Gull | Items off: `582bdc7e`. Items on: every kart finishes on seeds 1 to 20; wall touches at most the bot's + 12; at most 4 hits a kart a race on average; a slow driver finishes nearer the front than without items, with more overtakes; a Hard stand-in among Normal racers on average at most one place lower than without (the last two Tane's, 2026-12-31, in place of "first to last closer" and "wins 11 of 20"). One new pinned fingerprint for seed 7 with items |
| **M9.7** | **Screens, pure** (`screens.ts`, `settings.ts`, `route.ts`, `lobby.ts`, new `itemCard.ts`): the Items row in all three places, `items=0/1`, the card's lines | Every move tested; an old settings record reads as On; the opening choice is still Start; changing Items in the lobby is sent |
| **M9.8** | **Sounds** (`src/audio/`): the picked files, gain by distance, worked out from the step stamps | Each cue once an event, none behind the results; files match their SHA-256 |
| **M9.9** | **Single player on the page** (`worldPage.ts`): boxes and items drawn, the card, E (a tap is kept until a step uses it), sounds, the row | Browser tests: a box taken, an item used and a hit; seed 7's race with items the same in Node, Chromium and Firefox; no shader built mid-race; changing quality mid-race keeps the items |
| **M9.10** | **Online without the page** (`session.ts`, `perfRoom.ts`): events both ways on the shared clock, items in the records, a new host carrying on | Through the fake relay on seed 7, 3 players and 5 racers: every computer ends with the same hits and boxes; a hit shows everywhere within 0.3 s at 100 ms delay; host stopped on lap 2 and a page reloaded both carry on; bandwidth recorded |
| **M9.11** | **Online on the page** (`worldPage.ts`); items in `npm run perf`'s two race cases | Chromium and Firefox race with items to the same results; the watcher sees them; Items off from the lobby works |
| **M9.12** (lead) | Speed measured; README, DEVELOPING, CLAUDE.md; the preview; **check-in with Tane and friends**; tuning; 1.3.0; pull request; **sign-off**; merge; live site checked; release | Tane's sign-off |

## Who builds what, and when

```
Wave 0 (lead)       M9.0 docs, assets ─► M9.1 shapes
Wave 1 (4 at once)  M9.2 rules │ M9.3 effects on a kart │ M9.4 room, server, link │ M9.5 view
Wave 2 (3 at once)  M9.6 race with items (9.2, 9.3) │ M9.7 screens │ M9.8 sounds
Wave 3 (2 at once)  M9.9 single player page (9.5 to 9.8) │ M9.10 online session (9.4, 9.6)
Wave 4 (1 + lead)   M9.11 online page and perf cases │ lead: the heavy runs
                    Check-in on the preview ─► M9.12 (lead)
```

- **Files are owned by one part a wave.** `worldPage.ts` belongs to M9.5 in wave 1 (its test address only), M9.9 in wave 3, M9.11 in wave 4, never two at once. `field.ts`, `car.ts` and `drift.ts` are M9.3's; `racers.ts` and `racer.ts` M9.6's; `src/render/` M9.5's.
- **Lead only:** STATE.md, PLAN.md, the milestone file, CLAUDE.md, `config.ts`, `src/net/types.ts` (but for M9.4 in wave 1), `protocol.ts`, `src/sim/items/types.ts`, `src/sim/input.ts` and `src/input/` after wave 0. A sub-agent that needs one changed says so in its report.
- **Milestone 8's rules carry over unchanged** (`docs/plan/M8-online.md`, "Rules for parallel work" and "How the lead uses sub-agents"): each part in its own worktree and branch (`m9/9.2-rules`), `npm ci` there and no `node_modules` junction, tests first and seen failing, only its own tests with `--maxWorkers=2`, one commit, no Claude attribution, a report under 400 words. One reviewer sub-agent reads each wave; the lead merges with `--no-ff` and gives Tane one short report a wave.
- **Heavy runs are the lead's, one at a time:** the whole unit suite and type check after each wave, `npm run e2e` after waves 3 and 4.

## Notes for the parts still to build (written 2026-12-31, as waves 1 and 2 were merged)

What the merged parts said the later ones must do. Copy the ones that apply into each part's prompt.

**M9.6 (a race with items), merged:** kart numbers are field order, the same on every computer. Count hits from `Racing.tell()`, not from `hitAt`, which finishing clears. `raceSetup` on the page holds `items: boolean` (M9.7), and `RacingSetup.items` is `{ seed }`: `startSim` in `worldPage.ts` leaves items out until M9.9. Seed 7's race of 8 with items (`yourSlot` 3, a stand-in, items seed 7) ends at `21c33005`.

**M9.9 (single player on the page):**
- The items' seed: drawn by the page for each new race and each restart, never by the simulation. The time trial and free drive pass none.
- Each frame after `cueFrame`: `const now = hearItems(before, { state: racing.items(), you, away, gullIn }, setup); for (const c of itemCues(before, now, setup)) sound.playFile(c.sound, undefined, c.gain); before = now;` with `setup = itemSoundSetup(tuned)`, `you` null while watching, `away` each kart's metres from the camera in field order (Infinity if not drawn), `gullIn` from `gullArrives`. `before = null` and nothing played when there are no items, when paused, on a card, behind the results and for a new race. Over 30 steps between frames plays nothing, so tests replay in short pieces.
- Drawing: `view.setItems(shown)` each frame from `thingPlace` and `onRoad` (`position` is the road's point; the view adds the height; `since` and `age` in steps); a kart's own look through `kartPose(..., item)` and `shownKart(..., item)` (`KartItemLook`). After `setQuality` the view is new: send the items again.
- The card: `itemCard(...)` (`src/app/itemCard.ts`), in the bottom left; `times` is how often each item has been taken, this time included, which the page counts. The icons are white on a black square, which is each file's first path: hide it or use the file as a mask. The key shown is "E", or "LB" while a controller is used.
- E: keys are read once a frame and a frame may take no step, so a tap is kept until a step has used it.
- Check that the settings card (11 rows now) and a full lobby fit the screen. Specs M9.7 changed by reading only, still to be run: `screens`, `racers`, `online`, `settings` and `hosted`.

**M9.10 (online without the page):**
- `ItemsState.clock` is the shared clock's step; events carry shared-clock ms and room slots (0 for none), `ItemNews` karts and steps (-1 for none).
- Send events only when there is news, at most one message with each kart message (they count towards the free plan's day).
- Set `ItemKart.gone` for a player who has left or gone silent (the wave 1 review: otherwise a leaver holds a place and the real last kart is never "back", and gulls fly at karts nobody judges).
- For karts not judged here, set `held` from `KartRecord.item` when a record is newer than `tookAt` and `usedAt`, so news lost in a dropped connection or a host change mends itself. Fill `item` and `effect` (`itemNumber`, `effectOf`) in `recordOf`, `drawnOf` and `perfRoom`.
- The items' seed online comes from the race itself (such as `startAt`), so every computer and a new host deal alike.
- `FakeLink.received` has `eventBytes` for the bandwidth.

**M9.11 (online on the page), from M9.9 and M9.10:**
- `session.items()`, `itemRules` and `itemKarts()` go to `createItemsShown`, `gullArrives` and `hearItems` as in single player; null (or empty) with Items off, so check `items()` first. Draw at clock `items().clock - 1 + blend(localNow)`.
- `kartOf(slot)` gives the kart, `slots[kart]` the slot. Your card: `items().karts[yours]`. Others' bubble, Gust and Gale from `kartsToDraw` (`item`, `effect`), their spin from `hitAt`. A watcher has no kart: `you` null, no card.
- E goes in `frame`'s input, through `createItemButton`: keep a tap until a step has used it.
- Perf: `createPerfRoom({ ..., items: true })`. Only 5 events reached the page in 25 s, so it barely tests the drawing of things.
- Vite ignores `.claude/**`: in a worktree restart the dev server after each edit.
- From wave 3's review: `itemsNow`, `drawItems`, `itemSoundFrame` and `countTaken` assume you are kart 0; online use `session.yours`, null while watching. `onlineDrawing.moment()` counts field steps, the items' clock is the shared step (they differ after a reload or a hidden tab): add `items().clock - you().step`. The session uses up `racing.tell()`: count items taken from changes in `tookAt`. `Session.frame` does not say whether it stepped, which `itemButton.taken` needs: compare `items().clock` before and after. E sets a tap online today that nothing reads: clear it in `beginOnline` and under the room's card. `openPerfRoom` does not pass `items` on. `onlineFrame` has a local `racing` that hides the outer one. Work `itemKarts()` out once a frame.
- `e2e/items.spec.ts`: the left bumper test holds the button while the race runs live; a hit at step 918 would lose the press, so a slow run could time out. Tap it instead, or start it where nothing hits.

**M9.12:** `.github/workflows/server.yml` already watches `src/sim/items/types.ts`. A deploy during someone's evening is safe: rooms stored by 1.2.0 are brought up to date, and an old page is told to reload.

**Tane's picks:** the page is https://claude.ai/artifact/PvWBhJiVC5TEBxVryveytm (private to Tane). Every candidate, with licence, source and SHA-256, is kept in `C:\Users\tanee\.claude\projects\c--Users-tanee-Documents-Random-Racing\m9-assets\manifest.json`. Swapping a model: its file in `public/items/`, one line in `ITEM_MODELS` (`src/render/itemShapes.ts`), its row in `public/items/LICENSE.md`. An icon: `ITEM_ICONS` and LICENSE.md. A sound: its row in `ITEM_SOUNDS` (with its silent start and peak) and in `public/sounds/LICENSE.md`. Then the README's credits.

## Reuse

`placeLapGates` (`src/gen/road/lapGates.ts`) as the pattern for rows; the ribbon's height sum (`ribbon.ts:104`), never `world.ground`, which is sunk under the road; `placesOf` and `raceMetres`; `createHasher` for deals; the `launch` argument of `Car.step` as the pattern for aids; `decorView.ts` and `shade.patch` for instancing; `effectShare` for distance; `loadEffectTextures` for loading order; `packEvents`; `checkRacers`, `runRacing`, `standInRace`, `createFakeRelay`, `recordRace` for tests; `raceCard.ts` as the pattern for `itemCard.ts`.

## Traps

- `changeRoomSetting` treats any row but Skill as Racers; `sendRoomSettings` compares four named fields; `firstChoice` returns a fixed 2. All three break quietly with a new row.
- `Math.sin`, `pow`, `random` and clocks are banned in `src/sim` and `src/net` (`core/dmath.ts` instead); drawing animates from the step, or `still=1` pictures differ.
- `warm()` must build the items' shaders before the race. Moving instances need `frustumCulled = false`.
- `setQuality` rebuilds the view: send the items again after it. Online list positions shift when a kart fades: key by slot.
- `DRIFT_ENDS` is hashed by position: a new reason goes last.
- `fakeRelay`, `online.ts` and the server all drop events today; `perfRoom` sends `item: 0`, so it would measure nothing.
- Racers keep using items in the run-on behind the results: harmless, but silent.

## Review focus

Each has its test in the part named: a Gull whose target drops out (9.10); hit while in the air, in the hop or mid-Gust (9.3); the host's tab hidden with a Coconut in flight (9.10); a box taken on the step a kart finishes (9.2); E held through "go" (9.6); a race of two, where the bands are first and last only (9.2); two hits on one step (9.2); Seaweed dropped off the road (9.2).

## Verification

1. `npx vitest run --maxWorkers=6`, `npm run typecheck`, `npm run server:test`, `npm run e2e`, `npm run hosted`, `npm run version1`, one at a time.
2. Pinned and unchanged: seed 7's race of 8 `582bdc7e`, the bot's race, saved ghosts, `src/gen/v1.test.ts`.
3. `npm run perf` on the Arc, single player and online with items on: 95th under 16.7 ms. If missed, in order: items drawn to a shorter distance, fewer triangles, then bring Tane the numbers.
4. `npm run load`: Race can be picked no later than today (8.8 s on Slow 4G).
5. By hand: `npm run dev`, then `http://127.0.0.1:5173/?seed=7&mode=racers`; `npm run preview -- delta247isago` for the check-in.

**At the check-in, ask Tane:** is a hit fair and long enough? Is Gale too strong? Do the last places catch up too much or too little? Are there enough boxes? Is the Gull's warning early enough? Do the racers hit you too often? Are the models, card and sounds right?
