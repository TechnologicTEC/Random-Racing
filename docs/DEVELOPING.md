# Developing Random Racing

How to run the game from this repository, check it, and use the developer views. What the game is: [../README.md](../README.md). The design: [GAME_BRIEF.md](GAME_BRIEF.md). Where the work stands: [STATE.md](STATE.md) and [PLAN.md](PLAN.md). The generator's versions: [GENERATOR_VERSIONS.md](GENERATOR_VERSIONS.md).

## Running it

You need [Node.js](https://nodejs.org/) 22.12 or newer. In PowerShell, from the repository's folder:

```powershell
npm install
npm run dev
```

Then open http://127.0.0.1:5173.

## Addresses

| Address | What it shows |
| --- | --- |
| `/` | A random island, on the title card |
| `/?seed=48213` | One seed, on the title card. `mode=race` races the time trial at once, `mode=racers` races the computer racers at once (`racers=1` to `7`, `skill=easy`, `normal` or `hard`, `grid=1` to `8` for your place on the grid, `standin=easy`, `normal` or `hard` to hand your kart to a racer, `items=1` or `0` for with or without items, `itemseed=7` to deal them the same way every race), `mode=free` drives at once; `cam=fly`, `cam=orbit`, `look=car` and the other views drive freely. `bot=off` leaves out the bot's ghost. `look=items` with `dev=1` shows every item at the start line (`view=blast`, `blown`, `wave`, `far` or `tunnel`). Also `time=17:45`, `quality=low`, `still=1` and more: see `src/app/worldPage.ts` |
| `/?seed=48213&dev=1` | Developer mode: T opens the tuning panel (the car's handling, live), F shows frame times, L switches to the track lab on the same seed and back, and the time of day has an exact slider |
| `/?lab=1&seed=48213&dev=1` | One seed in the track lab, a 2D view of how the track was chosen. Leave the seed off for a random one |
| `/?seed=48213&candidate=7&dev=1` | The lab, showing one of the 30 candidates instead of the winner |
| `/?seed=48213&minRadius=30&dev=1` | The lab, what-if: which layouts a stricter rule would reject (also `gapWidths=4`) |
| `/?sheet=20&from=1&dev=1` | A contact sheet of 20 seeds in a row, with a one-line summary |
| `/?seeds=5,99,31337&dev=1` | A contact sheet of chosen seeds |

Without `dev=1` the lab's addresses open the game, and T, F and L do nothing. In the lab: drag to pan, scroll to zoom, double-click to fit; the arrow keys step through seeds, N picks a random one, R overlays rejected layouts. In the console, `seedCircuit` holds the page's hooks (`seedCircuit.drive`, `.store`, `.ghost`, `.sound`, `.view`); `CLAUDE.md` lists them.

## Checks

```powershell
npx playwright install chromium firefox   # first time only
npm test             # unit tests
npm run typecheck    # type checks
npm run build        # type checks, then a build in dist/
npm run e2e          # browser tests and screenshots (saved in test-results/screens), about 47 minutes
npm run perf         # frame times on the real graphics card (about 11 minutes, opens a browser window)
npm run load         # how soon the built game can be raced on slow connections (about 3 minutes)
npm run hosted       # the game built for GitHub Pages, opened and raced under /Random-Racing/, with a local game server
npm run version1     # the version 1 table, a test a line, in the installed Chrome and Edge and in Firefox
npm run server:test  # the game server's own tests (no browser, about a minute)
```

Screenshots can be chosen with environment variables, for example `$env:SEEDS = "5,6,7"; $env:SHEETS = "1,21"; npm run e2e`. `LOOKS`, `LAPS` and `TIMES` choose the close views, the points of the lap and the times of day of the 3D pictures (see `e2e/world.spec.ts`).

## The game server

Multiplayer goes through a small game server in `server/`: a Cloudflare Worker (`server/index.ts`) with one Durable Object a room (`server/roomObject.ts`), running the room's rules in `src/net/room.ts`. `POST /rooms` makes a room and answers its code; `GET /rooms/CODE` is the room's WebSocket. It lets in only the game's own addresses (`ALLOWED_ORIGINS` in `server/wrangler.jsonc`: the live site, and the laptop's 127.0.0.1 ports).

```powershell
npm run server       # the server on this laptop, http://127.0.0.1:8787 (wrangler dev; no Cloudflare login needed)
npm run server:test  # its tests, against its own copy on port 8788
```

The game finds its server by the address it was built with, `VITE_ROOM_SERVER` (`import.meta.env.VITE_ROOM_SERVER`); with `dev=1`, `server=` in the page's address points it elsewhere. Each port has its own rooms: 8787 `npm run server`, 8788 `npm run server:test`, 8789 the local preview, 8790 `npm run hosted`'s.

After changing `server/wrangler.jsonc`, make the server's types again: `npx wrangler types server/worker-configuration.d.ts --config server/wrangler.jsonc --strict-vars false`.

## The preview

Before a milestone with online play is merged, it is raced on a preview: the branch's game and a game server of its own, in one Worker called `random-racing-preview` on the account's workers.dev subdomain (`env.preview` in `server/wrangler.jsonc`). The Worker serves the game's files from `dist/` (Workers static assets) and sends `/rooms` to its own rooms. The live site and the live server are not touched.

```powershell
npx wrangler login                        # once on the laptop, with the Cloudflare account
npm run preview -- <subdomain>            # builds and publishes https://random-racing-preview.<subdomain>.workers.dev
npm run preview -- <subdomain> --dry-run  # everything but the upload (no login needed)
npm run preview -- --local                # the same Worker on this laptop, http://127.0.0.1:8789 (Ctrl+C stops it)
```

`npm run preview` (`tools/preview.mjs`) builds the game for the site's root with the preview's address as its server (`npm run build` with `VITE_ROOM_SERVER` set), then runs `wrangler deploy --env preview` with that address added to the preview's `ALLOWED_ORIGINS`. The whole address works in place of the subdomain, and so does `$env:PREVIEW_SERVER`. The subdomain is on the Cloudflare dashboard (Workers & Pages, Account details). If Cloudflare puts the Worker at another address than the one given, the script says so: run it again with that address. Run it again to publish a newer build. Since it fills `dist/` for the site's root, run `npm run build:pages` again before anything that needs the Pages build.

## Publishing

Two GitHub workflows publish `main`; neither publishes a branch.

- **The game:** `.github/workflows/pages.yml` publishes it to GitHub Pages, https://technologictec.github.io/Random-Racing/, on every push: `npm ci`, then `npm run build:pages`, which builds for that address. The game server's address comes from the repository variable `ROOM_SERVER` (Settings, Secrets and variables, Actions, Variables; for example `https://random-racing-server.<subdomain>.workers.dev`, with no slash at the end), passed to the build as `VITE_ROOM_SERVER`. Without it the game is built with no server (the run shows a warning) and Multiplayer can't reach one. Changing the variable publishes nothing by itself: run the workflow again by hand.
- **The game server:** `.github/workflows/server.yml` deploys it as `random-racing-server` (`npx wrangler deploy --config server/wrangler.jsonc`, after the server's type check) on a push to `main` that changes what it is built from (`server/`, `src/net/`, `src/config.ts`, `src/sim/places.ts`, `src/gen/version.ts` or the workflow). It needs the repository secrets `CLOUDFLARE_API_TOKEN` (a token from Cloudflare's "Edit Cloudflare Workers" template) and `CLOUDFLARE_ACCOUNT_ID`; while either is missing it deploys nothing and says why. Its Durable Object's storage (the rooms) is kept across deploys.

Both can also be run by hand from the repository's Actions tab. The game server runs on Cloudflare's free plan: 100,000 requests a day, starting again at 00:00 UTC (1 pm in New Zealand summer); when they run out, rooms fail to open until then and the game says so.

## How a world is generated

1. The seed picks a character, one trait at a time: the layout style (folded, stretched or round), the relief (flat, rolling, hilly or mountain), the coast (inland, touching the sea, or coastal), the shape of its mountains (a ridged range, rolling hill country or a lone peak) and how many there are (0 to 4), and whether the road is 20 m wide all round or widens by 4 to 10 m in places. A mountain lap either climbs onto its mountain or circles it.
2. The ground's relief comes from the seed alone. On hilly and mountain seeds it holds the main mountain.
3. Thirty candidate layouts are built. Each is a skeleton of 10 to 18 corners: a base shape, folded in and out to make hairpins and parallel straights, with chicanes and long curves added. Every corner is rounded with an arc; the rest stays straight. On mountain and hilly seeds each layout is also tried turned to face the mountain.
4. Each layout gets road heights that follow the ground, with gradients up to 8% (15% on mountain seeds) and no sharp crests. Where the road would stand more than 6 m above the ground it becomes a bridge (wooden when short and low, concrete otherwise); where it would cut more than 8 m into a hill, a tunnel.
5. Layouts that break a rule are rejected: crossing itself, a corner under 19 m radius, sections too close together, a lap outside 1.4 to 2.4 km (up to 3 km on mountain seeds), leaving the buildable area, or a bridge or tunnel over 250 m.
6. The rest are scored for fun (long straights, a mix of corner types, corners that suit drifting, flow, and use of the hills) and the best one wins.
7. The island is built round the winner: land beyond the track, a coast with beaches, cliffs, bays and headlands where the road is by the sea, the other mountains and foothills, then the ground cut and filled to the road. About half the islands get a crossing: an inlet of the sea, a river, a ravine or a lake in a gorge high in the hills, carved under a bridge. Kerbs, a start gate, lap gates and low walls follow the road's edge.
8. Last come sand, grass, rock and snow, trees, rocks, clouds and the time of day. A fit report measures how cleanly the road sits in the ground.

The same seed always gives exactly the same world, in every browser. Each released version of the generator is kept, so a share code (`v1-48213`) always builds the same island.
