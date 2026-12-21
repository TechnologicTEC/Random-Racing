# Milestone 8: online with friends

Part of the plan. `docs/PLAN.md` has the build order, the routine for one part, what to do when something does not go to plan, and the questions for Tane; this file has the parts of one milestone. The version 2 design is in `docs/GAME_BRIEF.md` ("Version 2").

Issue #16. Branch `milestone-8-online`; one pull request. Planned in plan mode and approved by Tane on 2026-12-18 (plan file: `C:\Users\tanee\.claude\plans\pasted-content-id-f6d9-random-iterative-cherny-of-2aaf15be-63ad-4fcd-a195-8cb1051d239b.md`).

**Done when:** two to eight people, each at their own computer, race one island together from a link, with racers filling the empty places. Everyone sees the same places and results. A player who drops out and comes back within 30 s carries on, and a host who leaves mid-race hands the racers to another player. The single player game is unchanged step for step. The game holds 60 frames a second at 1080p on the Arc laptop with 7 karts from the network. Tane's sign-off after racing friends on the preview address.

**Checked against what M7 merged (2026-12-21):** the names this file uses (`createRacing`, `RacingSetup`, `Skill`, `Screen`, `Settings.racers` and `skill`, `setRacers`, `RACER_COLOURS`, `RACER_NAMES`, `gridPoses`, `placesOf`) are all there. Two changes followed: M8.4b (racers treat kart 0 alone as the player) and remote karts keeping a worked-out place on the lap (M8.4a).

**Tane's answers (2026-12-18)**, besides those in the brief's "Version 2" (8 karts, the host picks the island and the racers, each computer sends its own kart about 20 times a second, the host runs the racers, automatic colours until M10):

1. **Server:** Cloudflare Workers with Durable Objects, one object per room. Free with no card at about 40 full races a day. Tane sets up the account.
2. **Rooms:** a room lasts for an evening of races. After the results everyone goes back to the lobby, and the room closes 10 minutes after the last person leaves. A room is a 4-letter code with a link `?room=KWPT`. It is invite-only: there is no public list.
3. **Lobby:** the host presses Start whenever they like. A player still loading holds the countdown back for up to 15 s, and then the race goes without them.
4. **Joining late:** they watch the race live, with the camera on the leading player (left and right switch karts), and race in the next one.
5. **Dropping out:** a player's kart carries on smoothly, then fades out after 5 s of silence. If they come back within 30 s, their kart reappears where they have driven to; otherwise they are listed as "left". **If the host goes quiet for 2 s (gone, or the tab hidden), the next player becomes host and their computer takes over the racers from where they were.**
6. **Bumps:** karts on other computers are solid but can't be moved: each computer pushes only its own kart, with M7's gentle bump. For collisions the others are placed where they most likely are now; they are drawn a little behind. A kart that has just been put back is sent as "passing through".
7. **Name tags:** over players' karts only, in the kart's colour, shrinking with distance, gone beyond about 80 m or out of sight. You type your name once, up to 12 characters.
8. **Race end:** 60 s after the first player finishes (a clock shows on everyone's race card), or sooner once every player has finished. Anyone not finished is placed by distance, with no time.
9. **Before merge:** a preview address on Tane's Cloudflare account (the branch's game and a test server of its own, published by `npm run preview`). The live site and server change only on merge.
10. **A page reloaded or crashed mid-race** and opened again within 30 s is back in the race. It builds the island, its kart is put back where the server last saw it, with its lap and gates, and it races on; its time kept running meanwhile. This uses the same take-over as the new host's racers.
11. **New package:** `wrangler` 4.176.0, a dev dependency, pinned exactly. No partyserver, and no `@cloudflare/workers-types` (`wrangler types` makes the server's types).

**Claude's calls in the plan, for Tane to judge:**

- **The grid** is drawn at random for every race, mixing players and racers (the server draws it).
- **Colours by room slot:** slot 1 gets the kart's own colour and slots 2 to 8 get M7's seven racer colours. Players take the lowest free slot as they join, and racers fill the rest. So your own kart is not always the default colour online.
- **Esc does not pause an online race.** It opens a card (Resume, Settings, Leave room) while your kart coasts with nothing pressed.
- **Time of day** is each player's own setting.
- **Racers' catch-up** goes by the nearest player along the race, and still never touches a player's kart.
- **Online races** set no island best and save no ghost. Only your own kart's sounds play, plus the bump's thud (as M7).
- **Times are on the shared clock.** If your tab is hidden, your kart stops where it is, but your race time keeps running.
- **The server is the referee** of the room: who is in, the host, the phases, the start time, the race's end and the final results. Each computer is the referee of its own kart, and the host's computer of the racers.
- **Coming back after a drop-out** uses a token the server gives you when you join, kept in the tab's `sessionStorage`.
- **Racers taken over by a new host** start back in their own lanes. A racer's lane memory is not sent.
- **Two karts that are both remote on your computer never touch each other** in your physics world. Each one's own computer decides its bumps.
- **A game with a different message version can't join** a room. It is told to reload the page.
- **Name rules:** letters, digits, spaces and `-_'`, trimmed to 12 characters. A repeated name gets " 2". An empty name becomes "Player 3" (its slot number).
- **Room codes** use 24 letters (A to Z without I and O), typed in any case.
- **Rooms are placed in Oceania** (the `oc` location hint).
- **The server only accepts the game's own addresses:** the live site, the preview, and 127.0.0.1 for development and tests.
- **No new generator version.** M8 changes nothing in `src/gen` or in `config.track`, `road` or `world`. Its settings go in a new `config.online` block, never in `car` or `sim` (`hashHandling`).
- **Version 1.2.0** when merged.

### What the player sees

```
  RANDOM RACING            Coral Bay · v1-48213
    Single player
  > Multiplayer
    Favourites
    Settings
    New island

  MULTIPLAYER
    Your name     ‹ Tane ›        (typed; asked the first time)
  > Host a room
    Join a room   [ KWPT ]        (type the code)
    Back

  ROOM  KWPT        Coral Bay · v1-48213
  Link copied ✓     (C copies it again)
  Players 3/8
   ● Tane     host   ready
   ● Sam             ready
   ● Alex            loading…
  Island   ‹ Coral Bay ›  (host: keep, New island, a seed or code, a favourite)
  Racers   ‹ 5 ›          (0 to 8 minus the players)
  Skill    ‹ Normal ›
  > Start race            (host only; others see "Waiting for Tane")
    Leave room
```

- **Opening a link** (`?room=KWPT`) asks for your name the first time, then puts you in the lobby. A wrong or closed code, a full room (8 players), a different game version or no server each get a plain one-line message.
- **The race:** the same countdown, race card and places as single player, with your friends' karts drawn smoothly a little behind where they are and their names over them. When the first player finishes, a 60 s clock shows on everyone's race card. The results fill in as people finish, the same list for everyone, and then everyone is back in the lobby.
- **Joining during a race:** you watch it live, with the camera on the leading player (left and right switch karts), and you are in the next race.
- **Esc** opens Resume, Settings and Leave room. The race goes on, and your kart coasts with nothing pressed.

### The parts

| Part | Build | Done when |
| --- | --- | --- |
| **M8.0** | This file; the build order's lines; STATE.md; issue #16 brought up to date. This plan's names were checked against what M7 merged (2026-12-21; the result is in the Context above); M8.0 checks again only if `main` has moved since. `wrangler` 4.176.0 added (exact pin). **Spike, thrown away:** `wrangler dev` runs a Durable Object with no Cloudflare login and with metrics off (`WRANGLER_SEND_METRICS=false`), and one Playwright `webServer` can start it next to Vite. Tane's account checklist (below) | Docs committed and pushed; `npm ci` clean with wrangler; the spike's findings in STATE.md. **If `wrangler dev` needs a login or cannot run headless in tests, stop** and bring Tane the options |
| **M8.1** | **The messages and the shared shapes, pure** (`src/net/protocol.ts`, `src/net/types.ts`): a kart's state as a fixed binary record; a bundle of records (the host's kart and its racers in one message); the room's messages as typed JSON; `PROTOCOL` version. **Also the shapes every later part builds against, so the parallel parts agree:** `config.online` with all its values; `src/net/types.ts` with the types of "Names and shapes" (`KartRecord`, the room messages, `RoomView`, `RoomEvent`, `Outgoing`, `RoomStep`, `Link`, `Smoother`, `Clock`, `DrawnKart`), types only (`RoomState` is `room.ts`'s and `Session` is `session.ts`'s, each owned by its part); `src/architecture.test.ts`'s rules for `src/net` | Every record packs and unpacks to within its rounding: position exact (float32), rotation within 0.1 degrees, velocity within 1 cm/s, spin within 1 mrad/s. One record is at most 64 bytes and a bundle of 8 at most 520. A message of an unknown kind is skipped, not an error. The fields kept for M9 (`item`, `effect`) and the `event` kind round-trip as zeros now. Every room message round-trips. A wrong `PROTOCOL` is refused by name |
| **M8.2** | **The room's rules, pure** (`src/net/room.ts`): one function from (room, what happened, the time) to (new room, messages to send, next alarm). Joining, names, slots and colours, the host, host-only settings, phases (lobby, loading, countdown, racing, results), watchers, the start, the race's end, drop-outs and coming back, handing over the host, closing an idle room, limits | One test per rule: a 9th player refused; repeated and empty names; slots reused lowest first; only the host changes the island, racers and skill; racers held to 8 minus the players as people join; Start with everyone loaded, and with one still loading after 15 s (that one watches); a late joiner watches; the race ends 60 s after the first finish, or when every player has finished; final places by finish time, then by distance (`placesOf`); a player silent for 5 s marked gone, back within 30 s with their token in the same slot, after 30 s "left"; the host silent for 2 s while racing hands over to the next player by join order; the old host back is a player; the last player leaving leaves only watchers, so the race ends; empty for 10 minutes and the room closes; over 40 messages a second or over 1 KB a message from one connection closes it. The random grid comes from a random function passed in, so tests give a fixed one |
| **M8.3** | **The server** (`server/`): a Worker with `POST /rooms` (a new code) and `GET /rooms/CODE` (the WebSocket); `RoomObject`, a SQLite-backed Durable Object using the Hibernation API, that applies `room.ts` and passes kart messages on, stamped with the sender's slot, to everyone else in the room; alarms for the timers; the address check; `npm run server` (`wrangler dev`, port 8787); `wrangler types` output and its own `tsconfig`, in `npm run typecheck` | `e2e/server.spec.ts`: Node WebSockets against `wrangler dev`, with no browser. Create a room and three join; a binary message reaches the other two, never its sender, stamped with its sender's slot; the host's socket closed mid-race makes the next player host; an unknown code, a 9th player, a wrong `PROTOCOL` and a foreign address are refused; with the room timers shortened for tests (a test-only setting in `wrangler dev`'s vars), an empty room closes. A 5-minute race's worth of messages from 8 connections passes without one dropped |
| **M8.4a** | **Karts from the network in the field** (`src/sim/field.ts`, `physics/carBody.ts`): `FieldOptions.remote` marks karts moved from outside. They are kinematic bodies: solid, but never pushed. `Field.moveRemote(k, motion, passing, race)` says where one is for the next step, and its race as its own computer sent it. A remote kart skips the car, respawn and race stepping, but **its place on the lap is still worked out here from where it is** (`stepProgress`), so its `CarState` has `progress` and `race` like any other kart, which the racers and `placesOf` read. `Field.takeOver(k, from)` turns a remote kart into a driven one, from its motion and race (for the new host's racers, and for your own kart after a reload) | **Every pinned fingerprint unchanged** (seed 7's bot race, the saved ghosts, `e2e/determinism.spec.ts`, M7.4b's race of 8 on seed 7, `582bdc7e` since M7.7): no remote karts, no change. On plain ground: a local kart driven into a remote one bounces off within M7.2's bars (upright, within 10 degrees, turning under `bump.spin`), and the remote one goes exactly where it was told; a remote kart marked passing through is never met; a remote kart is never put back or held, and its race is exactly what it was given; on seed 7 a remote kart moved along the lap has the same `progress` as a driven kart at the same places; a kart taken over carries on from its motion, lap and next gate without a jump; a snapshot with remote karts restores exactly |
| **M8.4b** | **Racers among several players** (`src/sim/racers.ts`, `src/sim/bot/racer.ts`): M7's racers treat kart 0 alone as the player, both for catch-up and for M7.7b's "never give way to the player's kart". `RacingSetup` gains `players` (which karts are players; `[0]` when not given), `remote` (which of them are moved from the network) and `grid` (each kart's grid slot, as the server drew it; `yourSlot` as now when not given). Every player kart still racing is never given way to; catch-up goes by **the nearest player still racing** along the race | M7's race unchanged: `racingFor`'s race of 8 on seed 7 gives its fingerprint (`582bdc7e`) in Node, and every `racers.test.ts` and `racer.test.ts` test passes unchanged. On seed 7, 3 players (one driven here, two remote, moved along a recorded race) and 5 racers: no racer gives way to any of the three; a racer 300 m behind the nearest player drives at a higher pace than one level with it, whichever player that is; with `grid` given, each kart starts on its slot |
| **M8.5** | **Smoothing and the shared clock, pure** (`src/net/smooth.ts`, `src/net/clock.ts`): each remote kart's received states kept by the sender's time; the drawn pose taken `online.drawBehind` (0.1 s) in the past, joined with the velocities (Hermite); the pose for collisions moved on to now by its velocity, at most `online.aheadMax` (0.25 s); faded after `online.fadeAfter` (5 s) of silence. The server's time is worked out from pings (the offset from the quickest replies) | With a recorded seed 7 lap sent through a fake link with 30 to 200 ms delay, ±40 ms jitter and 5% loss: the drawn kart within 0.3 m of its true path on straights and 1 m in corners, never a jump over 0.5 m between frames, and never moving backwards. A late or repeated message changes nothing. The clock is within 5 ms of the server's time with 40 ms jitter, and settles within 3 s |
| **M8.6a** | **The online race, without the page** (`src/net/session.ts`): one computer's side of a race. It starts the field at the shared start time, steps it on the shared clock, sends its kart every 3 steps (the host its kart and racers in one bundle), puts remote karts in the field, works out places from everyone's latest progress, reports finishes, and takes over the racers when made host. Tested through a fake relay (`src/testing/fakeRelay.ts`) running `room.ts` with delays, all in one Vitest process | On seed 7, 3 sessions (each kart driven by a stand-in racer) and 5 racers: every kart finishes; every session's final results are the server's; the places shown during the race agree between sessions after 0.5 s of quiet. The host's session stopped on lap 2: within 3 s the next one runs the racers, and every racer finishes without a jump over 1 m. A player cut off for 20 s comes back in their slot and finishes; one cut off for 40 s is "left". **A session thrown away on lap 2 and started again 10 s later** (a reload) is given its kart's last record by the server, takes it over and finishes, with its time counted from the shared start. A player parked: the race ends 60 s after the first finish, with the parked kart placed by distance. Bandwidth measured: what each computer receives a second with 8 karts, in STATE.md (expected about 10 KB/s) |
| **M8.6b** | **The link to the server** (`src/app/online.ts`): a `Link` over a browser WebSocket, made from `protocol.ts` alone: create a room (`POST /rooms`), connect, `hello` with the kept token, pings for the clock, reconnecting after a drop, and every refusal turned into the one-line message the player sees | Unit tests against a fake WebSocket: the messages sent in order; a drop reconnects with the same token, with waits of 0.5, 1, 2 and 4 s; each `refused` reason gives its message; no server gives "Can't reach the game server". Then, once M8.3 is merged, one Node test against `npm run server` (create, join, a kart message both ways) |
| **M8.7a** | **The screens, pure** (`src/app/screens.ts`, `settings.ts`, `route.ts`): Multiplayer on the title, after Single player (where M7.5a left it out); its card; the lobby; watching; the online Esc card; the online results. `Settings.name`. Address: `room=CODE`; with `dev=1` also `server=` and `name=` for tests | Unit tests of every new move; an old settings record reads with no name (asked for on first use); the single player moves unchanged; a code typed in lower case is found; `room=` opens the name card first only when no name is kept |
| **M8.7b** | **The view: karts from the network and name tags** (the world view, `src/render/`): other karts drawn from smoothed poses in their colours with their drift effects, faded when silent; name tags over players' karts in the kart's colour, shrinking with distance, hidden beyond `online.tagRange` (80 m) and when out of sight; the watching camera on any kart. Shown with made-up karts through a test address (`look=pack&names=1`, with `dev=1`), so no network is needed | Unit tests: a tag's size by distance, hidden past 80 m and behind the ground. Pictures of a pack of 8 with 3 tags on seeds 1, 7 and 42 (near, middle and far camera), looked at against `docs/VISUAL_BAR.md`; a faded kart; the watching camera on kart 3 |
| **M8.7c** | **The lobby on the page** (`worldPage.ts`, using M8.6b's link): host, join by code, join by link; the lobby kept up to date; the link copied; the island loaded in the background as the host changes it; every error message | Browser tests, two pages against `npm run server`: host and join by code, and by the link, each seeing the other's name and colour; the host's racers and skill shown on the guest's card; a 9th join refused; leaving shows the other as gone; a reload within 30 s takes back the same slot (in the lobby; mid-race in M8.7d) |
| **M8.7d** | **The race on the page** (`worldPage.ts`): M8.6a's session in the page's loop, stepped by the shared clock; M8.7b's karts and tags; the places, the 60 s clock, the results, watching, back to the lobby | Browser tests, two pages (Chromium and Firefox in one test) on seed 7 with 2 racers, both driven by recorded inputs through `drive.run`: each sees the other's kart move; both results list 4 karts in the same order. A third page joining mid-race watches and then sits in the lobby. The host's page closed on lap 2: the guest's racers carry on and finish. The guest's page reloaded on lap 2: it is back in the race where it was and finishes. Pictures of the lobby, a pack with name tags, the 60 s clock and the results on seeds 1, 7 and 42, looked at against `docs/VISUAL_BAR.md` |
| **M8.8** | **Publishing:** `.github/workflows/server.yml` (deploys the server with `npx wrangler deploy` on a push to `main` that touches `server/`, `src/net/` or `src/config.ts`; secrets `CLOUDFLARE_API_TOKEN`, `CLOUDFLARE_ACCOUNT_ID`); the Pages build given the server's address (`VITE_ROOM_SERVER`); `npm run preview` (the branch's game and a preview server on Tane's workers.dev); `npm run hosted` with the local server; README for players (Multiplayer, and the privacy line); `docs/DEVELOPING.md` | The preview deployed; two browsers on the laptop race each other on the preview address; `npm run hosted` passes with a race of two. The live server is not deployed before the merge |
| **M8.9** | **Speed:** an online case in `npm run perf` (7 karts arriving through the fake relay from a recorded race, the chase camera in the pack); Low measured | 60 frames a second at 1080p on the Arc (95th percentile under 16.7 ms); the numbers in STATE.md |
| **Check-in** | Tane and friends race on the preview address, from their own homes | Answers on: how far behind the others look (0.1 s), the bumps, the name tags, the lobby, the 60 s, a host leaving, the colours |
| **M8.10** | Tuning from the check-in; version 1.2.0; the pull request; **sign-off**; merge (the server and the site deploy); the live site checked with two computers; the release | Tane's sign-off |

### Who builds what, and when: parts in parallel

M8 is built in **waves**. Each wave's parts touch different files and need only what earlier waves merged, so they are built **at the same time by separate sub-agents**, each in its own git worktree on its own branch. One **lead session** builds wave 0 and starts each wave's sub-agents (the Agent tool, in the background, `isolation: "worktree"`). It merges their branches into `milestone-8-online`, runs the heavy tests and reports to Tane. Tane can instead open some parts as separate Claude Code sessions: each part's brief below stands alone.

```
Wave 0 (lead)       M8.0 docs, wrangler, spike ─► M8.1 messages + shared shapes
                                   │
Wave 1 (4 at once)  M8.2 room rules │ M8.4a then M8.4b: remote karts, then racers among players │ M8.5 smoothing + clock │ M8.7a screens
                                   │
Wave 2 (4 at once)  M8.3 server     │ M8.6a session + fake relay │ M8.6b link to server │ M8.7b view + name tags
                     (needs 8.2)      (needs 8.2, 8.4a/b, 8.5)        (8.1 only; its server   (8.5's types)
                                                                     test after 8.3)
                                   │
Wave 3 (2 at once)  M8.7c lobby on the page │ M8.8 publishing (workflows, preview, README, DEVELOPING)
                     (needs 8.3, 8.6b, 8.7a)  (needs 8.3)
                                   │
Wave 4 (lead + 1)   M8.7d race on the page (lead) │ M8.9's perf case written (sub-agent; the lead runs it after)
                                   │
                    Check-in on the preview ─► M8.10 (lead)
```

**Each part's files** (a sub-agent edits only its own; anything else it needs, it asks the lead for in its report):

| Part | Owns |
| --- | --- |
| M8.2 | `src/net/room.ts` and its test |
| M8.3 | `server/`, `e2e/server.spec.ts`, `playwright.server.config.ts`, the `server` script in `package.json` |
| M8.4a, M8.4b (one sub-agent, a then b, a commit each) | `src/sim/field.ts`, `src/sim/physics/carBody.ts`, `src/sim/racers.ts`, `src/sim/bot/racer.ts` and their tests |
| M8.5 | `src/net/smooth.ts`, `src/net/clock.ts` and their tests |
| M8.6a | `src/net/session.ts`, `src/testing/fakeRelay.ts` and their tests |
| M8.6b | `src/app/online.ts` and its test |
| M8.7a | `src/app/screens.ts`, `settings.ts`, `route.ts` and their tests |
| M8.7b | the world view and kart drawing in `src/render/`, and the `look=pack` test address |
| M8.7c, M8.7d | `src/app/worldPage.ts`, `e2e/online.spec.ts`, `playwright.config.ts` (one after the other, never at once) |
| M8.8 | `.github/workflows/`, the `preview` and `hosted` scripts, README.md, `docs/DEVELOPING.md` |
| Lead only | `docs/STATE.md`, `docs/PLAN.md`, this file, `src/config.ts`, `src/net/types.ts`, `src/net/protocol.ts` after wave 0, CLAUDE.md |

**Rules for parallel work:**
- **The shapes come first.** Wave 0 commits `protocol.ts`, `types.ts` and `config.online` before any sub-agent starts. A sub-agent that finds a shape wrong does not change it: it says so in its report, and the lead changes it before the next wave.
- **Tests: one heavy run at a time on the laptop.** A sub-agent runs only its own test files (`npx vitest run src/net/room.test.ts --maxWorkers=2`) and M8.3 its server spec (`wrangler dev` alone, port 8787, no browser). **Only the lead** runs the whole unit suite, `npm run e2e`, `npm run hosted` and `npm run perf`, one at a time. A sub-agent that writes browser tests (M8.7b's pictures) asks the lead to run them, and looks at the pictures it gets back.
- **Tests first in every part**, seen failing for the right reason, as in "The routine for one part".
- **Each worktree runs `npm ci` itself.** There is no `node_modules` junction: removing a worktree with `--force` follows the junction and empties the main `node_modules`.
- **Each part ends clean:** its tests pass, one commit, its branch (`m8/8.2-room` and so on) pushed, and a report to the lead in plain words: what was built, the test counts, the numbers measured, the shapes it wishes were different, and STATE.md's paragraph for the part. **Only the lead edits STATE.md and PLAN.md**, so the waves never fight over them.
- **The lead merges a wave** in part order into `milestone-8-online` (with `--no-ff`, keeping each part's commit), then runs the whole unit suite and the type check (and `npm run e2e` after waves 2, 3 and 4). It records the parts in STATE.md, ticks them in PLAN.md and gives Tane one short report a wave.
- **If a part goes wrong** (a "done when" can't be met, or a shape is wrong), its sub-agent stops and reports. The lead brings it to Tane, as "When something does not go to plan" says; the other parts of the wave carry on.
- No Claude attribution in any commit or report, from any sub-agent.

### How the lead uses sub-agents

**Starting a wave.** The lead first makes sure `milestone-8-online` has everything the wave needs, merged and passing, and pushes it. Then it starts every part of the wave **in one message**, one Agent call a part, so they all run at once:
- `subagent_type: "general-purpose"` (it can edit, run commands and commit);
- `isolation: "worktree"` (its own copy of the repository, so the parts never touch each other's files);
- `run_in_background: true` (the lead is told when each one finishes; it never polls or reads their transcripts);
- a `description` of a few words, such as "M8.2 room rules";
- no `model` and no `effort`: they run on the lead's own model, unless Tane asks for another (which model is Tane's call, STATE.md's working agreements).

**What each sub-agent is told.** A sub-agent starts with none of the lead's conversation, so its prompt stands alone. It has these parts, in this order:
1. **The job:** "Build part M8.x of Random Racing, Milestone 8", and the branch to make: `m8/<part>-<name>` from `milestone-8-online`.
2. **What to read first:** CLAUDE.md; `docs/plan/M8-online.md` (the part's row, "Names and shapes", "Decisions, what to reuse, and traps", and this section's rules); STATE.md's "Working agreements"; and the files the part changes or uses.
3. **The part's row, copied in whole**, with its "done when", and the names and shapes it must match.
4. **The files it owns** (the table above), and "edit nothing else; ask in your report".
5. **The rules:** tests first, seen failing for the right reason; run `npm ci` first in the worktree; run only your own test files with `--maxWorkers=2`; never `npm run e2e`, `npm run perf`, `npm run hosted`, `npm run dev` or the whole unit suite; PowerShell commands; no new packages; no Claude attribution; do not edit STATE.md or PLAN.md; one commit, then push the branch.
6. **When to stop and report** without finishing: a "done when" can't be met, a shared shape is wrong, or it needs a file it doesn't own.
7. **The report it ends with**, in plain words and under about 400 words: done or stopped and why; the branch and commit; the tests added and their counts, passing; the numbers measured; its calls (the "Claude's call, for Tane to judge" kind); what it would change in the shared shapes; and the paragraph for STATE.md.

A sub-agent's report goes to the lead, not to Tane. The lead passes on what matters.

**While a wave runs**, the lead does only work that touches no wave's files: it reads the reports as they come in, prepares the next wave's prompts, and runs the heavy tests a sub-agent asked for (M8.7b's pictures), when no other heavy run is going. To answer a sub-agent's question, or to send it pictures to look at, the lead continues that same sub-agent with SendMessage rather than starting a new one, so nothing it learned is lost.

**When a part's report comes in:**
- **Done:** the lead reads the part's diff against its row (each "done when" covered by a test, nothing outside its files, no Claude attribution). It then starts **one reviewer sub-agent for the whole wave** (`general-purpose`, read-only, in the background), asked to look for real bugs and for differences from `docs/plan/M8-online.md`, most serious first. Real findings go back to the part's own sub-agent through SendMessage to fix on its branch.
- **Stopped:** the lead decides whether the fix is its own call or Tane's ("Whose call is it?"). It brings Tane's in one short message. The rest of the wave carries on meanwhile.

**Ending a wave** (the lead): merge the branches in part order with `--no-ff`; run the whole unit suite (`npx vitest run --maxWorkers=6`) and `npm run typecheck`, then `npm run e2e` after waves 2, 3 and 4, one at a time; fix what the merge broke, in the lead's own commit; record each part in STATE.md and tick PLAN.md; push; delete the part branches and their worktrees (`git worktree remove`, never with `--force` over a `node_modules` junction); then give Tane one short report: what the wave built, how to try it, what is next.

**What stays with the lead and is never handed out:** wave 0 (everything else rests on its shapes); M8.7d (it joins every earlier part in the page); the heavy test runs; STATE.md, PLAN.md and the shared files; every question to Tane; the check-in, the pull request and the merge.

**How many at once:** four at most (waves 1 and 2), the laptop's limit for sub-agents building and running small test files side by side. If the laptop runs hot (STATE.md: tests time out at half speed), the lead starts the wave's parts two at a time instead.

**Tane's account checklist** (before M8.8; Claude walks through it in PowerShell):
1. Sign up at dash.cloudflare.com (free plan).
2. Pick the workers.dev subdomain.
3. Create an API token from the "Edit Cloudflare Workers" template.
4. Add the GitHub repository secrets `CLOUDFLARE_API_TOKEN` and `CLOUDFLARE_ACCOUNT_ID`.
5. Run `npx wrangler login` once on the laptop, for `npm run preview`.

### Names and shapes the parts share

Settings go in a **new `config.online` block** (`OnlineConfig`), never in `config.car` or `config.sim`: `sendEvery: 3` (steps), `drawBehind: 0.1`, `aheadMax: 0.25`, `fadeAfter: 5`, `rejoinWithin: 30`, `takeOverAfter: 2`, `loadWait: 15`, `endAfter: 60`, `idleClose: 600` (s), `maxPlayers: 8`, `nameMax: 12`, `tagRange: 80` (m), `maxRate: 40`, `maxBytes: 1024`, and (added in M8.1) `startLead: 1` ("go" this long after everyone has loaded, on top of the countdown), `pingEvery: 2`, `reconnect: [0.5, 1, 2, 4]`, `resultsFor: 10` (the results show this long, then everyone is back in the lobby). The server reads the same values (it imports the config).

- **M8.1** (built 2026-12-21; `src/net/types.ts` and `src/net/protocol.ts` are the reference) `PROTOCOL = 1`. `KartRecord { slot; time /* shared-clock ms */; position; rotation; velocity; spin; steer; drift: { phase; dir; tier; boostTier }; flags: { passing; respawning }; race: { phase; started; missed; laps; next; along; total }; item: 0; effect: 0 }`, packed as 57 bytes (`KART_BYTES`). `packKarts(records)` (1 to 8), `packEvents(events)` (kept for M9), `unpackBinary(bytes): BinaryMessage | null` (`{ kind: 'karts'; records }` or `{ kind: 'event'; events }`; null for an unknown kind or a wrong length). Room messages as JSON: `encodeMessage`, `decodeClient(text): ClientMessage | null`, `decodeServer(text): ServerMessage | null`. `ClientMessage`: `hello { protocol, name, token? }`, `settings { settings: RoomSettings }` (host), `start` (host), `loaded { seed, version, lapLength }` (the lap's length, so the server can place karts by distance), `ping { t }`, `leave`. `ServerMessage`: `welcome { slot, token, room: RoomView, rejoin?: KartRecord }`, `room { room }`, `go { race: RaceView }`, `results { order: ResultLine[] }`, `host { slot }`, `pong { t, server }`, `refused { why: RefuseReason }`. Finishes are read by the server from the kart records (no `finished` message). `helloProblem(hello)` gives `'protocol'` for another version. `ROOM_LETTERS`, `CODE_LENGTH`, `normaliseCode(text)`, `cleanName(text, max)` so the game and the server agree on codes and names.
- **M8.2** `RoomState` (owned by `room.ts`, plain data that survives `JSON.stringify` and `JSON.parse`, holding each slot's last kart record), `createRoom(code, now): RoomState`, `roomView(room): RoomView`, `stepRoom(room, event: RoomEvent, now: number, random: () => number, cfg: RoomRules): RoomStep<RoomState>`, with `RoomRules = Pick<GameConfig, 'online'> & { sim: { race: Pick<RaceConfig, 'countdown'> } }` ("go" is `startLead` plus the countdown after everyone has loaded). Times in shared-clock ms; config values in seconds. `RoomEvent` (types.ts) is a `join`, a `message`, a `karts` arrival, an `unreadable` message, a `close` or an `alarm`; `Outgoing` is a `send`, a `relay` (records passed on: a player's own stamped with its slot, the host's racers as sent; a non-host's records for other slots dropped) or a `close`.
- **M8.3** `server/index.ts` (the Worker), `server/roomObject.ts` (`RoomObject`), `server/wrangler.jsonc` (with a `preview` setup), `server/tsconfig.json`. The Durable Object keeps `RoomState` in its storage so it survives hibernation, with each slot's last kart record (for a reloaded page and for a new host's racers). Each socket's slot and token are in its attachment. `welcome` to a player coming back mid-race carries the race (`startAt`, the grid, the seed) and their kart's last record.
- **M8.4b** `RacingSetup` gains `players?: readonly number[]`, `remote?: readonly boolean[]` and `grid?: readonly number[]`; the racer learns which karts are players from the racing (`Racer = (me, states, players) => RawInput`, or a field of `RacerSetup`; the builder's choice, as long as M7's race is unchanged).
- **M8.4a** `FieldOptions.remote?: readonly boolean[]`; `RemoteMotion = BodyMotion`; `Field.moveRemote(k: number, motion: RemoteMotion, passing: boolean, race: RaceTakeover): void`; `Field.takeOver(k: number, from: { motion: BodyMotion; race: RaceTakeover; clock: number }): void` (`RaceTakeover` the shape of `KartRace`; `Racing.takeOver` for a racer, M8.4b); `KartPhysics.setKinematic(on: boolean)` and `KartPhysics.setNext(motion)`. `Field.step(inputs)` still takes one input a kart; a remote kart's input is ignored.
- **M8.5** `createSmoother(cfg): Smoother { add(record, receivedAt); drawn(now): KartPose | null; ahead(now): BodyMotion | null; silentFor(now): number }`; `createClock(): Clock { addPong(sent, server, received); now(local): number; settled: boolean }`.
- **M8.6a** `createSession(rapier, world, cfg, link: Link, me: { slot; host: boolean }): Session { frame(localNow, input); kartsToDraw(now); places(); results; free() }` (the `Session` shape is `session.ts`'s own; M8.7d is its one user); `Link` (types.ts: `send(message)`, `sendKarts(records)`, `onMessage`, `onKarts`, `onStatus`, `close`), with the WebSocket (M8.6b, `createServerLink(address, cfg): Link`) on the page and the fake relay in tests behind the same shape. The host's racers come from M7's `createRacing` with the players' slots remote.
- **M8.7** `Screen` gains `{ name: 'multiplayer' }`, `{ name: 'lobby' }`, `{ name: 'online' }` (racing), `{ name: 'watching' }`, `{ name: 'onlineMenu' }`, `{ name: 'onlineResults' }`. `Move` gains `'multiplayer'`, `'host'`, `'join'`, `'start'`, `'leave'`. `Settings` gains `name: string`. Name tags: the world view's `setNames(tags: readonly ({ name; colour; position } | null)[])`.

### Decisions, what to reuse, and traps

- **Each computer is the referee of its own kart; the server is the referee of the room.** No computer re-runs another's kart, so lag never makes your own driving feel late. The cost is that an online race is not replayable from inputs. For M14, the session can record every kart state it receives.
- **Remote karts are kinematic** in your physics world: solid to you, never pushed by you. Their collision pose is moved on to now; their drawn pose is 0.1 s behind and smoothed.
- **The host's racers** are M7's racers in the host's field, with the other players' karts remote. They are sent with the host's kart in one bundle. Taking over: the new host turns the racers' slots from remote to driven, starting from their last received states.
- **The race clock is shared.** The server sets `startAt` (once everyone is loaded, or after 15 s, plus the countdown). Each computer starts its field so that "go" lands at `startAt` on the shared clock, and steps it by the shared clock, not by frame gaps.
- **Places during the race** are worked out on each computer from everyone's latest progress (`placesOf`). **Final results** come from the server, which reads each kart record's race fields.
- **M9 fits:** each kart record has `item` and `effect` bytes (zero for now), and there is an `event` message kind (ordered and reliable over the WebSocket) for an item used, a box taken or a hit. Who owns the item boxes is M9's decision.
- **The server is a plain module plus a thin Cloudflare shell.** `room.ts` and `protocol.ts` are pure and tested in Node, so moving to another host later means rewriting only `server/`.
- **Reuse:** `createField`, `gridPoses`, `placesOf`, `createRacing` and the racers (M7); `packInput`; `blendState` and `ghostPlace` (the drawing blend); `kartBody`, `RACER_COLOURS`, `setRacers` (M7.5b); `RACER_NAMES`, `standings`, `placeLine`, `ordinal`, `yourPlace` (`src/app/racersCard.ts`) for the online places and results; the Race card's way of drawing rows (`cardRows`, `renderCardRows`, `firstChoice`, M7.7a) for the lobby's Racers and Skill rows; `standInRace` (`src/testing/racingRuns.ts`) and `drive.racing()` for driving whole races in browser tests; M7.6's "race of 8" perf case and `standin=` for M8.9; M7.7d's thinner smoke in a pack works for remote karts too; `changeSetting`, `settingRows`; `seedInputProblem` (a typed seed in the lobby); the Node-against-browser pattern of `e2e/determinism.spec.ts`; `tools/serve.mjs` and the hosted test.
- **Traps:**
  - Anything added to `config.car` or `config.sim` changes `hashHandling` and marks every saved ghost "older version": online settings go in `config.online`.
  - A field with no remote karts must be built and stepped exactly as before. The pinned fingerprints catch it, and they are never re-pinned.
  - `src/sim` must not learn about the network, the clock or WebSockets (`src/architecture.test.ts`). `src/net` takes the time and randomness as arguments, so the same rules apply to it.
  - A Durable Object's `Date.now()` only moves on between events: take the time once per message or alarm.
  - The `oc` location hint only applies when a room is first created.
  - Browsers stop drawing hidden tabs. The host's racers stop with them, which is what the 2 s handover is for. Never step the race by frame time.
  - `PlaceInput` needs the race's phase, lap, next line, missed, distance and total: the kart record must carry all of them, or places differ between computers.
  - A kart put back passes through others for 1.5 s on its own computer. The `passing` flag must reach the others, or they hit an invisible-to-it kart.
  - The free plan's daily limit (100,000 requests, reset 00:00 UTC, 13:00 in NZ summer): when it runs out, rooms fail to open. The game must say so plainly, not hang.
  - Racers read `progress` and `race` of every kart (M7.4a's passing, M7.7b's player rule, catch-up): a remote kart without them breaks the host's racers.
  - Since M7 the whole unit suite takes about 18 minutes and the browser suite about 57 (M7.7e): the lead plans its heavy runs around them.
  - Two pages drawing islands in software are heavy: browser tests use two pages (three for the watcher test), run one after another, with `quality=low`.

### Review focus

Cases no part's main test covers, most likely first. Each has its test in the part named.

- **The host's tab hidden for 3 s and back:** the racers stay with the new host; the old host's computer stops driving them (M8.6a, M8.7d).
- **The host changes the island while a guest is still loading the last one:** the guest loads the newest island only (M8.2, M8.7c).
- **A join during "loading" or the countdown:** that player watches (M8.2).
- **Two players with the same name, and a name of only spaces** (M8.2).
- **Every player leaves mid-race, with watchers left:** the race ends and the results go out (M8.2).
- **Messages out of order, or the laptop asleep for a minute:** no kart jumps backwards; the clock settles again (M8.5).
- **A code typed in lower case or with spaces** (M8.7a).
- **A page reloaded during the countdown** (no kart record yet): it is put back on its grid place (M8.6a).
- **`sendEvery` changed at tuning:** the free plan's races a day move with it; STATE.md's number updated (M8.10).
- **Esc's card open when "go" comes:** the kart is held with nothing pressed, and the race clock runs (M8.7d).
