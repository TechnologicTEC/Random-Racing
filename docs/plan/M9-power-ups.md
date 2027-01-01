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

**Tane raced with the six on 2027-01-01 and asked for four more, a roll on the card, and the parts for them: see "The second half" at the end of this file (M9.13 to M9.19, built before M9.12).**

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

**M9.6 (a race with items), merged:** kart numbers are field order, the same on every computer. Count hits from `Racing.tell()`, not from `hitAt`, which finishing clears. `raceSetup` on the page holds `items: boolean` (M9.7), and `RacingSetup.items` is `{ seed }`: `startSim` in `worldPage.ts` leaves items out until M9.9. Seed 7's race of 8 with items (`yourSlot` 3, a stand-in, items seed 7) ended at `21c33005` (`8544d325` since M9.13).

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

## The second half: ten power-ups, the roll, and Tane's picks (approved in plan mode, 2027-01-01)

### Context

You raced with items and found first place gets almost only Bubbles. The dealing works as set: over 20,000 simulated races it matched its shares, and 6 Bubbles in 7 boxes comes up about 1 time in 54. The design is the problem: first place can only draw 3 of the 6 items. You asked for 10 items with their models, icons and sounds, a rolling animation with sound when you hit a box, and gave your picks for the first six.

**Your answers:** the new four are Crab, Conch, Parrot and Big Wave. The roll takes 2 s and cannot be stopped.

**Done when:** first place can draw 6 items and never the same one twice running; every box rolls for 2 s with sound; all ten work in single player and online; without items a race is still today's (`582bdc7e`); 95th percentile under 16.7 ms on the Arc; then the one check-in, as planned.

### The four new items (starting values, all in `config.items`)

| Item | What it does | How to avoid it |
| --- | --- | --- |
| **Crab** | Dropped 3 m behind you. Scuttles from edge to edge of the road at 4 m/s for 30 s. Spins out the first kart it meets (you too, after 1 s) | Time your pass, Bubble, Gale, Conch |
| **Conch** | A blast round your kart, 15 m, for 0.5 s. Spins out every other kart in it and clears Gulls, Coconuts, Parrots, Seaweed and Crabs inside it | Keep your distance, Bubble, Gale |
| **Parrot** | Flies for 1 s to the nearest kart holding an item: behind you if you lead, otherwise ahead. Brings its item back, ready to use | Use your item first, or Conch. A Bubble does not stop it: it is not a hit |
| **Big Wave** | As wide as the road, rolls forward at 75 m/s for 4 s. Spins out every kart it reaches, not only the first | Leave the road, Bubble, Gale. The card warns "Wave behind you!" |

- With nobody to rob, pressing E keeps the Parrot. While it is out you take no box, so your hand is free for what it brings.
- The Conch does not stop a Wave.

### What a box gives (per cent)

| | Gust | Seaweed | Bubble | Coconut | Gull | Gale | Crab | Conch | Parrot | Wave |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| **First** (now) | 10 | 50 | 40 | | | | | | | |
| **First** (new) | 10 | 22 | 20 | | | | 20 | 16 | 12 | |
| **Middle** | 22 | 6 | 6 | 22 | 12 | | 6 | 12 | 14 | |
| **Last third** | 22 | | | | 25 | 27 | | | 10 | 16 |

**Never the same item twice running:** the last item you used is left out and its share spread over the others. This fixes your run of Bubbles directly.

### The roll

- The item is decided as you hit the box. For 2 s the card flicks through all ten pictures, quickly then slowing, and lands on yours with a small bounce. Its name, key and hint appear only then.
- Sound: your picked box sound on the hit, a tick with each picture, and a chime as it lands. Only your own kart's roll is heard.
- E does nothing until it lands. Racers wait for theirs too. An item stolen by a Parrot does not roll.
- The look follows this game's card, not Mario Kart's art or sounds.

### Your picks

Ten of your thirteen are in the game already. Three sounds change: `confirmation_001` (box), `slime_08` (seaweed) and `qubodupImpactWood` (coconut); all three are saved with their licences. The Seaweed, Bubble and Coconut icons, not on your list, stay as they are.

**New assets:** two sub-agents find two or three candidates each, CC0 or CC-BY only:
- **models:** crab, conch, parrot, wave;
- **icons** for the four, from game-icons.net like the rest;
- **sounds:** crab, conch horn, parrot squawk, wave, roll tick, landing chime.

My first choices go in so nothing waits, and you pick from a private page like last time. If no good free wave turns up, I build one in code and tell you.

### How it is built

By Milestone 8's rules, as before: sub-agents in their own worktrees, tests first, one reviewer a wave, one short report a wave.

| Part | Work | Done when |
| --- | --- | --- |
| **M9.11** | Finish the online page. It stopped safely part way when plan mode came on: 13 uncommitted files in `.claude/worktrees/agent-a34db918d77d5ff37`, its page edit written but not applied | Its row in `docs/plan/M9-power-ups.md`; reviewed, merged, whole unit suite passed |
| **M9.13** (lead) | Your three sounds; the shared shapes below, with a stand-in for each new item wherever the code lists them all, so every later part compiles from the start; config; the deal table and no repeats; docs | 10,000 deals a band within 2% of the table; no repeats; a `rob` event round-trips |
| **Assets A** | Models and icons for the four | Two or three candidates each, with licence, source, SHA-256 and triangle count |
| **Assets B** | The six new sounds, then the private page you pick from | The same for sounds; every sound plays on the page |
| **M9.14** Rules | `rules.ts`: the roll, Crab, Conch, Parrot, Wave | A test a rule, below |
| **M9.15** View | `itemPlaces.ts`, `itemShapes.ts`, `itemModels.ts`, `itemsView.ts`: four more instanced kinds and the Conch's ring; stand-ins | Pictures on seeds 1, 7, 42 and 2024 and at low sun; no shader built mid-race; same address, same picture |
| **M9.16** Card and sounds | `itemCard.ts`, `itemCardView.ts`, `world.css`, `itemSounds.ts` | The picture shown is worked out from the step alone and always ends on the item dealt; one tick a picture; silent when paused |
| **M9.17** Online | `session.ts`, `racers.ts`, `room.ts` | Through the fake relay: every computer agrees after a robbery, a Conch in a crowd, and a victim using its item as the Parrot arrives |
| **M9.18** Racers | `racerUse.ts`: when each skill uses the four; the 20-seed measurements | M9.6's bars still hold (below) |
| **M9.19** Page | `worldPage.ts`, `raceItems.ts`: all of it joined, single player and online | Browser tests in Chromium and Firefox; screenshots looked at |
| **M9.12** (lead, last) | As planned: heavy runs, README, preview, **check-in**, 1.3.0, pull request, sign-off, release | Your sign-off |

#### Who builds what, and when

Each sub-agent is its own session in its own copy of the project. I start them all, so there is nothing for you to press. My session leads: it writes the briefs, checks and merges each part, and runs the heavy tests.

```
Wave 5 (3 agents + lead)  M9.11 online page │ Assets A models, icons │ Assets B sounds │ lead: M9.13 shapes
Wave 6 (4 agents)         M9.14 rules │ M9.15 view │ M9.16 card and sounds │ M9.18 racers' choices
Wave 7 (2 agents + lead)  M9.17 online │ M9.19 page │ lead: the 20-seed measurements
Wave 8 (lead)             M9.12: heavy runs ─► preview ─► check-in
```

- **A wave starts as soon as what it needs is merged**, not when the whole wave before it is over. Wave 6 needs only M9.13, so it can start while M9.11 and the assets are still going. In wave 7, M9.17 needs M9.14; M9.19 needs M9.11, 14, 15 and 16.
- **M9.18 is split:** the racers' choices are tested against made-up races in wave 6. The 20-seed races need the merged rules, so I run them in wave 7.
- **Reviews overlap the building:** a reviewer sub-agent reads each part as it comes in, while the others carry on. Fixes go back to the sub-agent that wrote the part.
- **No file has two owners at once.** `config.ts`, the shared shapes, STATE.md and PLAN.md are mine alone. A part that needs a config value changed asks for it.
- **The laptop is the limit, not the number of agents.** Up to four build at once, each running only its own tests with two workers. Only one at a time uses the browsers, because the tests share ports 5173 and 8787: M9.11 first, then M9.15's pictures, then M9.19. The whole suites and speed runs are mine, with nothing else running, or their timings mean nothing.
- **Handing over:** at about 400k of context I bring every sub-agent to a pushed commit, record what is next, and give you a starter prompt for a new session.

**Shared shapes (M9.13, in `src/sim/items/types.ts` and `src/net/`):**
- `ITEM_KINDS` gains `crab`, `conch`, `parrot`, `wave` at the end, so the old numbers stay. All four are `ThingKind`s: each is worked out from its launch and the clock, as Coconuts are, so one message is enough.
- `KartItems` gains `readyAt` (a box sets it 2 s on, a robbery at once) and `robbedAt`. `hashItems` includes both.
- `ItemNews` gains `rob`: the victim's computer says what was taken and by whom, because only it knows whether the item was still there. The Conch's clearing reuses `block`.
- `PROTOCOL` stays 2: no version with items has been published.

**Rules that need care:**
- Conch and Wave hit many karts, so a hit does not remove them, and a kart whose Bubble popped is not hit again by the same one.
- The Conch stays centred on its owner. At 0.5 s it lasts longer than the 233 ms a hit now takes to show online.
- The Crab's crossing is a triangle wave (plain arithmetic), the same in every browser.

**Reused:** `meeting`, `apply`, `thingPlace` and `gullArrives` (`rules.ts`); `dealItem` (`deal.ts`); `createItemsShown` (`raceItems.ts`); `itemCues` (`itemSounds.ts`); `OnlineHarness` (`fakeRelay.ts`); `checkItems` (`racersCheck.ts`).

### Risks

- **More chaos at the back.** The Wave can spin several karts at once. M9.6's bars are measured again over 20 seeds: every kart finishes; wall touches at most the bot's + 12; at most 4 hits a kart a race; a slow driver gains; a Hard driver at most one place lower on average. If one fails I tune the Wave and the Conch first, and bring you the numbers rather than loosen a bar.
- **The pinned race with items (`21c33005`) changes**, on purpose. The one without must not.
- **Download size:** item models are capped at 500 KB and use 409 KB. I look for small files first; if four good ones do not fit, I will ask before raising the cap. They load after the game is playable either way.

### Verification

1. Unit tests for each part, then the whole suite and type check after every merge.
2. Seed 7's race of 8: without items `582bdc7e`; with items a new pin, the same in Node, Chromium and Firefox.
3. Whole `npm run e2e`, then `server:test`, `hosted`, `version1`, `perf` on the Arc and `load`, one at a time.
4. By hand: `npm run dev`, then `http://127.0.0.1:5173/?seed=7&mode=racers&grid=1`. Lead the race, take several boxes, watch each one roll and land, and use all you get.
5. The preview address, for you and friends, at the check-in.

### Names the parts give each other (M9.13, written as the shapes were merged)

Merged in M9.13: `ITEM_KINDS` of ten, `THING_KINDS`, `KartItems.readyAt` and `robbedAt`, the `rob` news and event, `config.items` (`roll`, `crab`, `conch`, `parrot`, `wave`, and the racers' `crab`, `conch`, `wave`), `dealItem(..., last)`, `robTarget(me, karts, items, clock)` (`src/sim/items/rob.ts`), `ItemRules.steps` for the four. Until M9.14 no box gives the four, a box's item can be used at once, and nothing is left out of a deal; so seed 7's race with items is the same race as before, its fingerprint now `8544d325` only because it covers the two new fields.

- **M9.14 gives:** a box sets `readyAt` to `clock + steps.roll`, a robbery to its own clock; a press before `readyAt` is lost, as one while spun out is. `waveArrives(state, kart, karts, rules): number | null`, as `gullArrives`, null too for a kart off the road. `thingPlace` knows all seven kinds: a Crab's `off` is its crossing, a Conch is at its owner, a Parrot part way from its owner to its target, a Wave at `off` 0. It switches on the new table in `config.items.deal`, `dealItem`'s `last` (the kart's `used`), and re-pins seed 7's race.
- **M9.15 gives:** `ItemsShown.things` takes all seven kinds; a thing may carry `half`, half the road's width where it is, which a Wave is stretched to. `ITEM_MODELS` and `WorldView.setItemModel` take the new files.
- **M9.16 gives:** `rollPicture(kart, clock): { kind: ItemKind; count: number } | null` in `itemCard.ts`: the picture shown while the item rolls, and how many have been shown, for the ticks; null when nothing rolls. `ItemCard.rolling: { icon: string; count: number } | null`, with `held` null until it lands. `itemCard(..., waveIn)` last and optional, and `ItemsNow.waveIn`, both seconds or null.
- **M9.17 must also:** set `readyAt` where `racers.ts` corrects a kart's `held` and `tookAt` from a record (`corrected`), or a racer taken over while its item rolls presses early and the press is lost.
- **M9.18 gives (merged):** racers that count their waits from `readyAt`, never press before it, and press a Parrot only when `robTarget` finds someone.
- **`config.ts`:** each part may edit its own block and no other: M9.14 `items.deal`, M9.15 `render.items`, M9.16 `sound.items`, M9.18 `items.racers`. Anything else is asked for.
- **A Parrot takes another Parrot only when nobody that way holds anything else** (`rob.ts`). Never taking one was Claude's first call; the review showed that two karts with a Parrot each were then stuck to the finish, in one two-kart race in four.
