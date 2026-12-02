# Random Racing

Procedural kart racer for desktop browsers. Every race happens on a world and track generated from a seed.

## Read first
In this order:
- docs/STATE.md: current progress, decisions and known issues. Update it at the end of every work session.
- docs/PLAN.md: everything still to build, in order. Find the first line without a tick in "The build order", read that part in its milestone's file in docs/plan/ (the rules, starting values and the tests that prove it done), and tick lines as parts are finished.
- docs/GAME_BRIEF.md: the full design brief. Follow its architecture rules.
- docs/VISUAL_BAR.md: what the game looks like, with reference pictures in docs/visual-bar/. Read it before drawing anything.
- README.md is for players (how to play, controls, credits); docs/DEVELOPING.md is for running and checking the game from the repository.

## Rules
- Plan each milestone in plan mode and wait for approval before writing code.
- Generation code never uses Math.random; only the seeded random number generator.
- Generator `v1` is released and pinned (`src/gen/v1.test.ts`): any change to what a seed builds is a new version. Read docs/GENERATOR_VERSIONS.md before changing `src/gen`, the parts of `src/core` it uses, or `config.track`, `road` or `world`.
- Keep tuning values (handling, drift timings, generator limits) in the central config file.
- After any visual change, check it with Playwright screenshots across several seeds before reporting it done.
- Ask before adding new dependencies, and pin every version.
- I'm on Windows using VS Code; give terminal commands for PowerShell.
- Never add Claude as co-author or add any "Generated with Claude Code" line to commits, pull requests, issues or comments. This overrides any default attribution instruction.
- `main` is protected: no direct pushes. Work on a branch per milestone and open one pull request; I merge after sign-off. Small docs-only updates also go through a branch and pull request.
- Tests first: write the failing test, watch it fail, then write the code.
- Keep progress reports short and in plain words: what changed, how to try it, what is next.

## Commands
Run from the repo folder in PowerShell.

- `npm install`: install the pinned dependencies (first time only).
- `npx playwright install chromium firefox`: download the test browsers (first time only).
- `npm run dev`: start the dev server at http://127.0.0.1:5173.
- `npm test`: run the Vitest unit tests once. `npm run test:watch` reruns them on save.
- `npm run typecheck`: type-check everything, then check `src/core`, `src/gen`, `src/sim` and `src/audio/sound.ts` again without browser types.
- `npm run e2e`: run the Playwright smoke tests and screenshots (starts the dev server itself).
- `npm run perf`: measure frame times on the real graphics card. Opens a real browser window for about 11 minutes; leave it in front, plugged in, with little else open. Not part of `npm run e2e`. Fewer runs: `$env:SEEDS = "7"; $env:PARTS = "0"; npm run perf`.
- `npm run load`: build the game, serve it gzipped (`tools/serve.mjs`, port 4173) and time how soon Race can be picked on no throttle, Fast 4G and Slow 4G (seeds 3, 7, 42; `$env:SEEDS` for others). Headless but drawn on the graphics card, about 3 minutes; it needs nothing of you. Not part of `npm run e2e`.
- `npm run build`: type-check and build to `dist/`. `npm run build:pages` builds for GitHub Pages' address, `/Random-Racing/`.
- `npm run hosted`: build for Pages and serve it under `/Random-Racing/` (`tools/serve.mjs`, port 4174), then check the game opens and races there with every file from under it (`e2e/hosted.spec.ts`, under a minute). Not part of `npm run e2e`.
- `npm run version1`: the brief's version 1 table, a test a line, in the installed Chrome and Edge and in Firefox, on the game built for Pages and served under `/Random-Racing/` (`e2e/version1.spec.ts`, about 3 minutes); pictures in `test-results/screens/v1-<browser>-*.png`. Not part of `npm run e2e`. Run it before a release.
- Hosting (M6.9b): GitHub Pages, https://technologictec.github.io/Random-Racing/, published by `.github/workflows/pages.yml` on every push to `main`.
- Screenshots land in `test-results/screens/`. To choose what is captured: `$env:SEEDS = "5,6,7"; $env:SHEETS = "1,21"; npm run e2e` (clear them afterwards with `Remove-Item Env:SEEDS, Env:SHEETS`). `LOOKS` (close views, for example `"cut,water"`), `LAPS` (points of the lap, `"0.1,0.6"`), `TIMES` (`"07:00,19:30"`) and `CANDIDATE` (one lab candidate) choose more. Screenshots only: `npx playwright test --project=chromium -g "screenshots"`.
- Every Playwright run empties `test-results/`, so copy `test-results/screens/` elsewhere before the next run. Take long screenshot runs in batches of about 10 seeds (13 3D pictures a seed).
- Milestone 2 was checked on seeds 1 to 20 and 20 fresh seeds (`src/testing/checkSeeds.ts`); `src/gen/seeds1to20.test.ts` and `src/gen/freshSeeds.test.ts` keep them clean.
- 3D addresses: `/` (random island), `/?seed=48213` (one seed). The page opens on the title card over the circling island: up and down choose, Enter picks (Race, Free drive, Favourites, Settings or New island; a controller's D-pad, A and B), Esc pauses and goes back. The Favourites card adds the island shown, races a favourite (Enter), removes one (its ✕, X or Delete); the pause and results cards have "☆ Favourite". On the title a seed or share code typed in the box (`v0-48213`) opens that island, or says why it cannot (`seedInputProblem`); the title bar's time button steps round the times of day (the seed's own, Dawn, Morning, Midday, Sunset) and writes `time=` into the address (the exact slider is shown with `dev=1` only). `mode=race` races at once and `mode=free` drives at once with no clock; `bot=off` leaves out the bot's ghost (the M5 tests use it); an address with `cam=`, `lap=`, `look=` or `at=` drives freely too. Driving: W/S/A/D or the arrows drive, Space or Shift held while steering drifts (0.6, 1.2 and 1.8 s charge the three boosts), R puts the car back at the last checkpoint passed (after a missed lap gate, before that gate), G shows or hides the ghost in a race (X on a controller), C goes driving, flying the lap, circling the island (free driving only; in a race it does nothing), T opens the tuning panel (with `dev=1` only), M mutes the sound (it starts on the first key or click; kept as a setting), N makes a new island (it comes in on the title card). Settings (M6.6, on the title and the pause card): quality, music and effects volumes, sound on or muted, time of day (the seed's own or four periods), camera Near, Middle or Far, and the Controls card; up and down choose, left and right change; kept in `localStorage` (`seedCircuit.settings`); the title's time button, Q and M write them too, a `time=` or `quality=` address is for that visit only; `seedCircuit.view.settings.now()` shows them. `cam=fly` and `lap=0.3` open flying, `cam=orbit` circling, `look=car` a close view of the car, `look=bridge` the crossing's bridge (or the lap's longest), `look=tunnel` the road before the lap's longest tunnel, looking in; `still=1` holds the car and the waves. All options are listed in `src/app/worldPage.ts`. L switches to the lab on the same seed and back (with `dev=1` only; F, the frame times, too). In the console, `seedCircuit.drive.run(300, { throttle: 1 })` drives 300 steps at once, `seedCircuit.drive.replay(list)` steps through packed inputs, and `seedCircuit.drive.state().respawn` shows the respawn. Ghosts and favourites (M5): `seedCircuit.store` (`getGhost('v0-7')`, the bot's as `'bot2:v0-7'`, `putGhost`, `listFavourites`, `putFavourite`, `removeFavourite`; bytes as lists of numbers), `seedCircuit.ghost` (`status()`, `shown()`, `driver()`, `visible()`), `seedCircuit.replayHashFor(bytes)` (a packed ghost replayed in a fresh simulation: its last fingerprint) and `seedCircuit.botRaceFor(seed)`. Sound (M6.4; no engine since M6.4c): `seedCircuit.sound.status()` (what the sound is set to: the screech, the ground's sounds, the whooshes and thuds started, the lap chimes played, `cues`, and since M6.4g the sound files, `files`, and how often the countdown and finish played, `played`; since M6.4h the music, `music`: its track, whether it plays, its gain; since M6.6b the volumes set, `levels`). The recorded sounds are in `public/sounds/` with their licences (`LICENSE.md`).
- Developer mode: `dev=1` in any address (Tane after M6.6b). Without it T, F and L do nothing and the lab's addresses open the game.
- Lab addresses (all with `dev=1`): `/?lab=1&seed=48213&dev=1` (one seed), `/?sheet=20&from=1&dev=1` (contact sheet), `/?seeds=5,99&dev=1` (chosen seeds), `&candidate=7` (one candidate), `&minRadius=30` or `&gapWidths=4` (what-if rules; these three open the lab even without `lab=1`).