# Generator versions

A seed and a generator version together make one island (the brief: "a track is fully defined by its seed plus the generator version"). This file says what a version is, what may never change once one is released, and how to make the next one without losing the old.

**Tane's decision (M6.8, 2026-12-01):** every released generator stays in the game, so favourites, share codes and ghosts of a released version rebuild exactly. The other way the brief allowed, a centre line kept with each favourite, was turned down: it would keep only the road's shape, not the island, the scenery or the ghosts, and old share codes would stop working.

## What a version is

- `GENERATOR_VERSION` (`src/gen/version.ts`) is the version this game builds. It was 0 through development and became **1 at release** (M6.8). `v0` was never released: favourites saved under it are listed with a note that their islands may change, and racing one opens the seed's island of today's version.
- It goes into every track's fingerprint (`hashTrack`), every share code (`v1-48213`), every favourite (`generator`) and every ghost's key (`v1-7`, `bot2:v1-7`), so nothing made under one version is mixed up with another's.
- `RELEASED_VERSIONS` and `generatorFor(version)` (`src/gen/versions.ts`, M6.8b) say which versions this game can build and give each one's `generateWorld` and `generateTrack`. Both workers build with `generatorFor(request.version)`, and refuse a version the game does not have.

## The rule: a released version never changes

`src/gen/v1.test.ts` pins version 1: the world fingerprints of seeds 1 to 20 (tunnels, wooden and concrete bridges, and every kind of crossing among them) and `hashGenConfig`, a fingerprint of every number in `config.track`, `config.road` and `config.world`. **When it fails, the change is a new version. Never take new pins in it.**

What changes an island, and so needs a new version:
- anything in `src/gen`;
- the parts of `src/core` that the generator uses (`rng`, `noise`, `dmath`, `scalar`, `vec2`, `grid`, `hash`);
- any number in `config.track`, `config.road` or `config.world` (the `GenConfig` the page sends with each request).

What does not: drawing (`src/render`), sound, the page, settings, and the car's handling. The handling has its own fingerprint (`hashHandling`), and a ghost driven with other handling is shown as "older version" (M5.4).

## How to make v2

Do this in one part, planned with Tane, before the first change to the generator.

1. **Freeze v1 first.** Before changing anything, copy `src/gen` into `src/gen/v1/` and copy the `src/core` modules it imports beside it, rewriting the imports so the copy uses only its own files. A later change to `src/core` must not move it. Put v1's generator settings in the copy, as a constant taken from today's `config.track`, `road` and `world`. The copy's `generateWorld` and `generateTrack` use those settings and ignore the config sent with a request.
2. **Load it only when asked.** Make `generatorFor` async: version 1 comes from `await import('./v1/index')`, so the bundler gives it a chunk of its own, fetched only when a `v1` island is built. The handlers (`src/worker/handler.ts`, `botHandler.ts`) await it. Check with `npm run load` that the first load is no bigger.
3. **Point `v1.test.ts` at the copy.** Its pins never change. `hashGenConfig` of the copy's settings must still give `0ca1ae00`.
4. **Then v2:** `GENERATOR_VERSION = 2`, `RELEASED_VERSIONS = [1, 2]`, make the change, and pin it in `src/gen/v2.test.ts` the same way.
5. **Let the page open islands by version** (left until now: with one version nothing could test it). The parts:
   - a typed `v1-…` code opens v1's island, so `seedInputProblem` accepts any released version but refuses `v0` and unknown ones;
   - a favourite is raced on its own version (`raceFavourite`);
   - `v=1` in the address;
   - the title shows the island's own share code;
   - the bot's race is asked for with the island's version (the request already carries it);
   - ghosts need nothing: they are already kept by share code.

   Browser tests: a `v1` favourite and a `v1` share code still give v1's pinned world fingerprint in Chromium and Firefox.
6. **The exact-maths rule** (`src/architecture.test.ts`) must cover the copy: no `Math.random`, no clock, no inexact maths under `src/gen/v1/`.
7. Update the favourites' note only if `v0` stops being the one unreleased version.
