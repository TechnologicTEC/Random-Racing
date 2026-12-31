import './world.css';
import { createCarSound, type SoundStatus } from '../audio/carSound';
import { countdownFrom, NO_CUES, raceCues, type CueMemory } from '../audio/cues';
import { hearItems, itemCues, itemSoundSetup, type ItemsHeard } from '../audio/itemSounds';
import { musicChoice } from '../audio/music';
import { hearCar, QUIET, soundSetup, type SoundMemory } from '../audio/sound';
import { chaseStart, type ChaseView } from '../camera/chase';
import { switchWatched, watchFrame, type Watching } from '../camera/watch';
import { createFlyPath, type FlyPath } from '../camera/flyAlong';
import { dragOrbit, orbitEye, zoomOrbit, type Orbit } from '../camera/orbit';
import { clearOrbit, titleOrbit } from '../camera/orbitFit';
import { lookAtBridge, lookAtCar, lookAtPoint, lookAtRoad, lookAtSpot, lookAtTrack, lookAtTunnel } from '../camera/spots';
import { config, GENERATOR_VERSION } from '../config';
import { formatSeedCode, MAX_SEED, parseSeedInput, seedInputProblem } from '../core/seedCode';
import type { CloudCover, FitReport, WoodsKind, WorldResult } from '../gen';
import { tunnelRooms, type TunnelRoom } from '../gen/road/tunnels';
import { sampleField } from '../gen/world/heightfield';
import { formatClock, lightName, parseClock, shortCharacter, shortScenery } from '../debug/trackLab/format';
import { daylightAt } from '../render/daylight';
import { parseQuality, qualitySettings, type QualityLevel } from '../render/quality';
import { easeShare, effectShare, fadeSprites, ghostPose, kartPose, packShare, slidingNear, thinSmoke, type KartPose } from '../render/carShape';
import type { EffectTextures } from '../render/carView';
import { speedLines } from '../render/driftEffects';
import { loadEffectTextures } from '../render/effectTextures';
import { loadItemModels } from '../render/itemModels';
import type { ItemsShown } from '../render/itemPlaces';
import type { ItemModelKind } from '../render/itemShapes';
import type { KartItemLook } from '../render/kartItems';
import { itemsAddress, itemsKarts, madeUpItems, type MadeUpItems } from '../render/madeUpItems';
import { madeUpPack, packAddress, packShown, type MadeUpPack } from '../render/madeUpPack';
import type { Shape } from '../render/treeShapes';
import { remoteCar, shownKart, slotColour, type ShownKart } from '../render/remoteKarts';
import { createFrameMeter, type FrameStats } from '../render/frameMeter';
import { createWorldView, type PixelCounts, type ViewStats, type WorldView } from '../render/worldView';
import { createDevices, DRIVING_KEYS } from '../input/devices';
import { RACE_LIGHTS, RESPAWN_FADE, type Rgb } from '../render/palette';
import { makeInput, NEUTRAL_INPUT, unpackInput, type RawInput } from '../sim/input';
import { gullArrives, waveArrives, type ItemRules } from '../sim/items/rules';
import type { BoxSpot, ItemKart, ItemNews, ItemsState } from '../sim/items/types';
import type { Vec3 } from '../sim/quat';
import { createRacing, type Racing } from '../sim/racers';
import type { Rapier } from '../sim/physics/rapier';
import { hashHandling, packRun, recordRun, unpackRun, type RecordingSim, type RunRecord } from '../sim/record';
import { raceSteps, type RacePhase } from '../sim/race';
import { createSim, type CarState, type Sim } from '../sim/sim';
import { startPose } from '../sim/start';
import { checkpointCount } from '../sim/track/progress';
import { botClient } from '../worker/botClient';
import { genClient } from '../worker/client';
import { cancelReadout, driftReadout, mainSurface, placeReadout, respawnFade, type CancelSeen, type Place } from './drive';
import { createDriving, fieldSim, type FieldSim } from './driving';
import { ordinal, placeLine, racerName, runOnOver, standings, yourPlace } from './racersCard';
import { bestWrite, cardChoices, dayOf, favouriteRow, isStarred, ownBest, rowWindow, starWrite, versionNote, writeStar, type CardChoice, type Island } from './favourites';
import { chooseGhost, ghostGap, ghostPlace, ghostRows, saveVerdict, titleTimes, type ChosenGhost } from './ghost';
import { GAME_NAME } from './gameName';
import { createItemButton, padInUse } from './itemButton';
import { itemCard, type TimesTaken } from './itemCard';
import { createItemCardView, ITEM_CARD_MARKUP } from './itemCardView';
import { askedItemSeed, countTaken, createItemsShown, drawItemSeed, kartItemLook, networkItemLook } from './raceItems';
import { countdownLights, raceCard, startNote, type RaceCard } from './raceCard';
import {
  againstRacers,
  backMove,
  cameraFree,
  cardRows,
  changeRoomSetting,
  choiceAfter,
  codeProblem,
  firstChoice,
  inRoom,
  linkScreen,
  raceGoesOn,
  raceMove,
  lobbyPlayers,
  menuFor,
  move,
  playersLine,
  roomSettingLines,
  setupAfter,
  steps,
  waitingFor,
  watchesRace,
  type LobbyRoom,
  type Move,
  type RaceSetup,
  type RoomRow,
  type Screen,
  type SingleRow,
} from './screens';
import { createRoom, createServerLink } from './online';
import { copyLine, followRoom, hostSettings, islandAfter, islandLine, joiningLine, loadedToSend, phaseLine, roomServer, sameRoomSettings, slotCss, type RoomFollow } from './lobby';
import { createClock } from '../net/clock';
import { normaliseCode } from '../net/protocol';
import type { Clock, DrawnKart, KartRecord, Link, LinkStatus, ResultLine, RoomSettings, RoomView } from '../net/types';
import { createSession, type Session } from '../net/session';
import type { PerfRoom } from '../testing/perfRoom';
import { createOnlineDrawing, easeSmoke, endsLine, kartsAway, kartsDrawnAt, leadingPlayer, nameTags, onlinePlace, onlineStandings, raceNames, watchedSlot, type WatchChoice } from './onlineRace';
import { ghostKey, openStore, type Favourite, type Store } from './store';
import { needsRebuild, rebuildSim, tunedCopy } from './tuning';
import { createTuningPanel } from './tuningPanel';
import {
  changeSetting,
  chaseFor,
  controlsFor,
  farthestBack,
  nextPeriod,
  periodHour,
  readSettings,
  setName,
  settingRows,
  soundLevels,
  timeFor,
  timeName,
  writeSettings,
  type SettingRow,
  type Settings,
} from './settings';
import { devMode, fakeRoomAsked, gridSlot, nextCamera, onlineAddress, openingCamera, openingScreen, racingAddress, roomLink, switchAddress, type CameraMode } from './route';

export type { CameraMode };

/** The simulation of the island shown, for browser tests and the console (`window.seedCircuit.drive`). */
export interface DriveHandle {
  /** The car as it is now, or null while the simulation is still being built. */
  state(): CarState | null;
  /** The simulation's fingerprint, or null while it is still being built. */
  hash(): string | null;
  /**
   * Takes that many steps at once with that input (nothing pressed if left out), then draws one frame. The page's
   * own loop takes no step until the frame after. For browser tests and the console: no waiting in real time.
   */
  run(steps: number, raw?: RawInput): CarState;
  /**
   * Takes one step for each input of a list, packed (`packInput`), then draws one frame, as `run` does: a drive worked
   * out elsewhere (in Node, say) replayed exactly.
   */
  replay(inputs: number[]): CarState;
  /** Puts the car back on the start line, as a new simulation. (R puts it back at the last checkpoint, through the simulation.) */
  reset(): void;
  /**
   * The race against the racers (M7.5b), or null in a time trial or free driving: its setup, every kart as it is
   * (kart 0 yours), their places, their names, whether the race has stopped running on behind the results, and its items
   * (M9.9), null in a race without them.
   */
  racing(): { setup: RaceSetup; states: CarState[]; places: number[]; names: string[]; over: boolean; items: RaceItemsState | null } | null;
}

/** The items of the race against the racers on the page (M9.9), for browser tests and the console. */
export interface RaceItemsState {
  /** The seed they are dealt from: another each race and each restart, or the address's `itemseed=`. */
  seed: number;
  /** Where the boxes stand, in the order of `state.boxes`. */
  boxes: BoxSpot[];
  state: ItemsState;
  /** What the view was last given of them (M9.19); null when nothing of them is drawn. */
  shown: ItemsShown | null;
  /** Everything that has happened with them since the race began (`Racing.tell`), the oldest first. */
  news: ItemNews[];
}

/**
 * The page's store of ghosts and favourites (M5.2), for browser tests and the console. Bytes go in and out as plain
 * lists of numbers, which `page.evaluate` can carry.
 */
export interface StoreHandle {
  /** Whether what is written survives a reload (false when the browser refused storage). */
  kept(): Promise<boolean>;
  getGhost(key: string): Promise<number[] | null>;
  putGhost(key: string, bytes: number[]): Promise<void>;
  listFavourites(): Promise<Favourite[]>;
  putFavourite(favourite: Favourite): Promise<void>;
  removeFavourite(seed: number): Promise<void>;
}

/** What the ghost of the island shown is, and where it is drawn (M5.3), for browser tests. */
export interface GhostHandle {
  /** `loading` while it is read from the store, then `none`, `current` (today's handling) or `older` (other handling). */
  status(): GhostStatus;
  /** Where the ghost was last drawn, or null when it is not drawn. */
  shown(): Place | null;
  /** Whose ghost is drawn in a race (M5.3b): the player's, the bot's, or none. */
  driver(): 'player' | 'bot' | null;
  /** Whether the ghost is shown (G and X hide it and show it again). */
  visible(): boolean;
}

export type GhostStatus = 'loading' | 'none' | 'current' | 'older';

/** What the page offers to automated checks. */
export interface ViewHandle {
  stats(): ViewStats;
  pixelCounts(): PixelCounts;
  orbit(): Orbit;
  /** The flying camera: how far round the lap it is, and whether it is moving. */
  camera(): { mode: CameraMode; distance: number; lapLength: number; playing: boolean; speed: number; eye: { x: number; y: number; z: number } };
  /** The fit report of the world being shown, once there is one. */
  report(): FitReport | null;
  /** What the latest frames took, in milliseconds. Only frames drawn one straight after another are counted. */
  frames(): FrameStats;
  /** Forgets the frames counted so far. */
  resetFrames(): void;
  /** Sets the waves', clouds' and grass's clock to this many seconds, for checks that compare moments. */
  setClock(seconds: number): void;
  /** The name of the graphics card doing the drawing. */
  graphics(): string;
  /** What the world being shown has for scenery, whether or not it is drawn. */
  decor(): { woods: WoodsKind; trees: number; rocks: number; sky: CloudCover; clouds: number; puffs: number } | null;
  /** The simulation of the island shown. */
  drive: DriveHandle;
  /** Where ghosts and favourites are kept. */
  store: StoreHandle;
  /** The ghost of the island shown. */
  ghost: GhostHandle;
  /** The car's sound (M6.4b). */
  sound: SoundHandle;
  /** The player's settings (M6.6b). */
  settings: { now(): Settings };
  /** The room the page is in (M8.7c). */
  online: OnlineHandle;
}

/** The room the page is in (M8.7c), for browser tests and the console. */
export interface OnlineHandle {
  /**
   * The game server's address (null: no Multiplayer); the room's code and link; your slot and whether you host it; the
   * link's state; the room as last heard; and the line the Multiplayer card shows, if any.
   */
  state(): {
    server: string | null;
    code: string | null;
    link: string | null;
    slot: number | null;
    host: boolean;
    status: LinkStatus['state'] | null;
    room: RoomView | null;
    problem: string;
    /** Whether the shared clock (kept for the race, M8.7d) has settled. */
    clockSettled: boolean;
  };
  /** Every island a room asked this page to build, by seed, in order. */
  islandsAsked(): number[];
  /** Every `loaded` the page sent its room, as `seed:version`, in order. */
  loadedSent(): string[];
  /** The online race being run on the page (M8.7d), or null. */
  race(): OnlineRaceState | null;
  /**
   * That race's items as this page has them (M9.11), karts in field order: where the boxes stand, what is so after the
   * last step, and what the page last drew of them. Null in a race without them.
   */
  items(): { boxes: BoxSpot[]; state: ItemsState; shown: ItemsShown | null } | null;
  /**
   * Takes no step of the online race and sends nothing for `ms` milliseconds, as a hidden tab draws no frames (developer
   * mode only; the review's hidden host, M8.7d). Its link still hears the room meanwhile, as a hidden tab's does.
   */
  hide(ms: number): void;
}

/** The race's items as the page has them in one frame (`seeItems`). */
interface ItemsSeen {
  /** The items after the last step, and what they go by. */
  state: ItemsState;
  rules: ItemRules;
  /** Every kart as the rules see it, in field order. */
  karts: ItemKart[];
  /** Which kart is yours; null while watching. */
  you: number | null;
  /** The moment drawn, in steps of the items' clock. */
  moment: number;
  /** Where each kart is drawn, in field order; null for one that is not (M9.19). */
  drawnAt: (Vec3 | null)[];
  /** Seconds until a gull reaches yours, or null; and a wave (M9.19). */
  gullIn: number | null;
  waveIn: number | null;
}

/** An online race on the page (M8.7d), for browser tests and the console. Karts in field order (room slot order). */
export interface OnlineRaceState {
  /** The room slot of each kart. */
  slots: number[];
  /** Your kart's place in `slots`; -1 while watching. */
  yours: number;
  /** Whether this page runs the racers now. */
  host: boolean;
  /** Whether each kart is driven on this page (yours, and the racers on the host's). */
  driven: boolean[];
  /** Each kart after the session's last step: where it is, its race's phase, laps done and total (steps, on the shared clock). */
  karts: { slot: number; position: { x: number; y: number; z: number }; phase: string; laps: number; total: number }[];
  /** Each kart's place, 1 the leader. */
  places: number[];
  /** Each kart's name. */
  names: string[];
  /** The server's results once they came. */
  results: ResultLine[] | null;
  /** When the race ends whatever happens, in shared-clock ms; null until the first finish. */
  endsAt: number | null;
  /** The shared clock's time now, in ms. */
  now: number;
  /** The kart a watcher follows, by room slot; null while racing. */
  watched: number | null;
  /** The karts last drawn from the network, by room slot, where, and how faded. */
  drawn: { slot: number; position: { x: number; y: number; z: number }; fade: number }[];
  /** The names last tagged over karts. */
  tags: string[];
}

/** What the car's sound is set to (M6.4b), for browser tests and the console. */
export interface SoundHandle {
  status(): SoundStatus;
}

const TEMPLATE = `
  <div class="world">
    <canvas class="world-canvas" data-ref="canvas" data-testid="world-canvas"></canvas>
    <div class="world-fade" data-ref="fade" data-testid="world-fade" aria-hidden="true"></div>
    <div class="world-card world-title" data-ref="titleCard">
      <h1 data-ref="name" data-testid="world-name">${GAME_NAME}</h1>
      <p data-ref="code" data-testid="world-code"></p>
      <p class="world-character" data-ref="character" data-testid="world-character"></p>
      <p class="world-character" data-ref="scenery" data-testid="world-scenery"></p>
      <p data-ref="time" data-testid="world-time"></p>
      <p class="world-hint" data-ref="hint" data-testid="world-hint"></p>
    </div>
    <div class="world-card world-controls" data-ref="controls" data-testid="world-controls">
      <button type="button" data-ref="play" data-testid="world-play"></button>
      <button type="button" data-ref="toggle" data-testid="world-camera-toggle"></button>
      <button type="button" data-ref="quality" data-testid="world-quality" title="High draws everything; Low is lighter, for slower machines (Q)"></button>
      <div class="world-time-control">
        <output data-ref="clock" data-testid="world-clock" aria-live="off"></output>
        <button type="button" data-ref="period" data-testid="world-time-period" title="The time of day on every island: the seed's own, dawn, morning, midday or sunset"></button>
        <input type="range" data-ref="slider" data-testid="world-time-slider" aria-label="Time of day" step="5" hidden />
        <button type="button" data-ref="seedTime" data-testid="world-seed-time" title="Back to the time this seed chose" hidden>Seed's time</button>
      </div>
      <button type="button" class="primary" data-ref="new" data-testid="world-new">New island</button>
    </div>
    <div class="world-card world-frames" data-ref="frames" data-testid="world-frames" hidden></div>
    <div class="world-card world-dash" data-ref="dash" data-testid="world-readout" hidden>
      <p class="world-speed-line"><span class="world-speed" data-ref="speed" data-testid="world-speed">0</span><span class="world-unit">km/h</span></p>
      <p class="world-surface" data-ref="surface" data-testid="world-surface"></p>
      <p class="world-place" data-ref="place" data-testid="world-place"></p>
      <p class="world-drift" data-ref="drift" data-testid="world-drift"><span class="world-tier" data-ref="tier" hidden></span><span data-ref="boost"></span></p>
      <p class="world-cancel" data-ref="cancel" data-testid="world-cancel" hidden></p>
    </div>
${ITEM_CARD_MARKUP}
    <div class="world-card world-lights" data-ref="lights" data-testid="race-lights" aria-hidden="true" hidden>
      <div class="world-light-row"><span class="world-light" data-ref="light1"></span><span class="world-light" data-ref="light2"></span><span class="world-light" data-ref="light3"></span></div>
      <p class="world-start-note" data-ref="startNote" data-testid="race-start-note" hidden></p>
    </div>
    <div class="world-card world-missed" data-ref="missed" data-testid="race-missed" role="status" hidden></div>
    <div class="world-card world-race" data-ref="race" data-testid="race-card" hidden>
      <p class="world-race-place" data-ref="racePlace" data-testid="race-place" hidden></p>
      <p class="world-race-lap" data-ref="raceLap" data-testid="race-lap"></p>
      <p class="world-race-time" data-ref="raceTime" data-testid="race-time"></p>
      <p class="world-race-this-lap" data-ref="raceThisLap" data-testid="race-this-lap" hidden></p>
      <p class="world-race-ends" data-ref="raceEnds" data-testid="race-ends" hidden></p>
      <div class="world-race-rows" data-ref="raceRows"></div>
      <div class="world-race-ghosts" data-ref="raceGhosts" hidden>
        <p class="world-race-row world-race-ghost" data-testid="race-ghost-row"><span data-ref="raceGhostName" data-testid="race-ghost"></span><span class="world-race-gap" data-ref="raceGhostGap" data-testid="race-ghost-gap"></span></p>
        <p class="world-race-row world-race-ghost world-race-best" data-ref="raceBest" data-testid="race-your-best" hidden></p>
      </div>
    </div>
    <div class="world-card world-race world-watch" data-ref="watch" data-testid="watch-card" hidden>
      <p class="world-race-lap" data-ref="watchHeading" data-testid="watch-heading"></p>
      <p class="world-watch-name" data-ref="watchName" data-testid="watch-name"></p>
      <p class="world-race-ends" data-ref="watchEnds" data-testid="watch-ends" hidden></p>
      <div class="world-race-rows world-watch-places" data-ref="watchPlaces" data-testid="watch-places"></div>
    </div>
    <div class="world-card world-menu" data-ref="menu" data-testid="menu" hidden>
      <h2 data-ref="menuHeading" data-testid="menu-heading"></h2>
      <div class="world-menu-body" data-ref="menuBody"></div>
      <p class="world-menu-quiet world-menu-ghost-note" data-ref="titleTimes" data-testid="menu-times" hidden></p>
      <p class="world-menu-quiet world-menu-ghost-note" data-ref="ghostNote" data-testid="menu-ghost-note" hidden>Your ghost is from an older version</p>
      <div class="world-menu-choices" data-ref="menuChoices"></div>
      <form class="world-menu-seed" data-ref="seedForm" data-testid="seed-form" hidden>
        <input type="text" data-ref="seedInput" data-testid="seed-input" placeholder="Seed or share code" aria-label="Seed or share code" autocomplete="off" spellcheck="false" />
        <button type="submit" data-testid="seed-go">Go</button>
      </form>
      <p class="world-menu-problem" data-ref="seedProblem" data-testid="seed-problem" role="alert" hidden></p>
      <p class="world-menu-problem" data-ref="onlineProblem" data-testid="online-problem" role="alert" hidden></p>
    </div>
    <div class="world-loading" data-ref="loading" role="status">
      <div class="world-card" data-ref="loadingText">Raising a new island…</div>
    </div>
  </div>
`;

/** The keys for driving, said on the corner card in a race and in free driving. */
const DRIVING_HINT = 'W or up drives, S or down brakes and reverses, A and D steer, Space or Shift held while steering drifts, R goes back to the last checkpoint.';
/** Said after them in a race with items (M9.9). */
const ITEM_HINT = ' E uses an item.';
/** Whether the ghost is shown or hidden, remembered between visits (M5.3b). */
const GHOST_SHOWN_KEY = 'seedCircuit.ghostShown';
/** On a menu card: the keys and the controller's buttons for it (and, in developer mode, the lab's key). */
const MENU_HINT = 'Up and down choose, Enter picks, Esc goes back; on a controller the D-pad or stick, A and B.';
/** On the settings card (M6.6b), whose corner card stands aside. */
const SETTINGS_KEYS = 'Up and down choose, left and right change, Enter picks, Esc goes back; on a controller the D-pad or stick, A and B.';
/** On the Single player card (M7.5a), whose corner card stands aside. */
const SINGLE_KEYS = 'Up and down choose, Enter picks, Esc goes back.';
/** On the Race card (M7.7a). */
const RACE_SETUP_KEYS = 'Up and down choose, left and right change the racers, skill and items, Enter picks, Esc goes back.';
/** On the Multiplayer card (M8.7c). */
const MULTIPLAYER_KEYS = 'Up and down choose, Enter picks, Esc goes back. Type your name and a room’s code in their boxes.';
/** On the name card a room's link opens with no name kept (M8.7c). */
const NAME_KEYS = 'Type your name, then Enter joins. Esc goes back.';
/** On the host's lobby (M8.7c). */
const HOST_KEYS = 'Up and down choose, left and right change: on Island they pick a favourite, and Enter makes a new island. C copies the link; Esc to leave.';
/** On everyone else's lobby (M8.7c). */
const GUEST_KEYS = 'C copies the link; Esc to leave.';
/** The corner card in an online race (M8.7d), after the driving keys: Esc opens the room's card, and the race goes on under it. */
const ONLINE_KEYS = ' Esc opens the room’s card (the race goes on), M mutes.';
/** `drive.run` and `drive.replay` in an online race (M8.7d): it is stepped by the shared clock, never at once. */
const ONLINE_NOT_RUN = 'An online race is stepped by the shared clock, not at once: drive it with standin= (with dev=1)';
/** The corner card on the online results (M8.7d): Esc does nothing there, and everyone goes back to the room by themselves. */
const ONLINE_RESULTS_KEYS = 'Up and down choose, Enter picks. Everyone goes back to the room by themselves.';
/** The corner card while watching an online race (M8.7d). */
const WATCH_KEYS = 'You are in the next race. Left and right watch another kart; Esc opens the room’s card, M mutes.';
/** On the Favourites card (M5.5b). */
const FAVOURITES_HINT = 'Up and down choose, Enter races, X or Delete removes, Esc goes back; on a controller the D-pad or stick, A, X and B.';
/** How many favourites the card shows at once; the rest come into view with the choice. */
const FAVOURITE_ROWS = 8;

/** The corner card's keys for each camera; T and L only in developer mode (Tane after M6.6b). */
function hintsFor(dev: boolean): Record<CameraMode, string> {
  const lab = dev ? ' L opens the lab.' : '';
  return {
    chase: `${DRIVING_HINT} Esc pauses, M mutes. C changes the camera, N makes a new island${dev ? ', T tunes the car' : ''}.${lab} A controller works too, once a button on it is pressed.`,
    fly: `Space pauses, up and down arrows change speed, C circles the island, N makes a new one.${lab}`,
    orbit: `Drag to turn, scroll to zoom. C drives, N makes a new island.${lab}`,
  };
}

/** What the camera button says: the view it changes to. */
const NEXT_VIEW: Record<CameraMode, string> = { chase: 'Drive', fly: 'Fly the lap', orbit: 'Circle the island' };

/**
 * The 3D view of a seed's world: builds it in the worker, then drives the car
 * from the start line with the chase camera behind it. C switches to a camera
 * that flies the lap, then to one that circles the island, then back.
 *
 * The default page. `L` opens the track lab on the same seed (see `app/route.ts`).
 *
 * Address options: `seed=42`; `cam=fly` to open flying the lap and `cam=orbit` to open circling (the car stays
 * where it is until the driving view is back); `lap=0.5` to open flying, half way round the lap; `still=1` to open
 * paused, with the car held at its start; `look=cut` (or fill, bank,
 * close, water, hairpin, start, summit, climb, sun, car, bridge: the crossing's bridge or the lap's longest, or tunnel: in front
 * of the lap's longest tunnel, looking in) or `at=x,z` for a close view of one place;
 * `time=17:45` to open at that time of day instead of the seed's own (held to daylight);
 * `decor=off` to leave out the trees, rocks and clouds; `grass=off` to leave out the grass blades;
 * `water=off` to leave out the surface of the sea; `effects=off` to leave out the car's effects (sparks, smoke, dust, the
 * flame and the speed lines; for `npm run perf`); `fps=1` to open with the frame times showing (the F key shows and hides them);
 * `shadows=off` to leave out every shadow; `shadowSky=0.5` for a shadow to take that share of the sky's light (0 to 1); `quality=low` (or high) to open at that quality, which the page otherwise
 * remembers from last time (the Quality button and the Q key switch it);
 * `sync=1` to wait for the graphics card to finish each frame before the next, so frame times are what frames cost (for `npm run perf`);
 * `mode=race` to race at once (M4.2c): the car held through a 3-second countdown, then 3 laps timed; `mode=free` to drive with no clock;
 * `mode=racers` to race the computer racers at once (M7.5a), with `racers=1` to `7`, `skill=easy`, `normal` or `hard`,
 * `grid=1` and on (your place, 1 the front) and `standin=easy`, `normal` or `hard` (your kart driven by a racer of that
 * skill, M7.6, for `npm run perf`), and `items=1` or `items=0` with item boxes or without (M9.7);
 * `itemseed=7` to deal the items of every race against the racers from that seed (M9.9, for tests: 0 to 4294967295),
 * which otherwise is another each race and each restart.
 */
export function mountWorldPage(root: HTMLElement): ViewHandle {
  root.innerHTML = TEMPLATE;
  const ref = <T extends HTMLElement>(name: string): T => {
    const el = root.querySelector<T>(`[data-ref="${name}"]`);
    if (!el) throw new Error(`World page template is missing "${name}"`);
    return el;
  };
  const canvas = ref<HTMLCanvasElement>('canvas');
  const loading = ref('loading');
  const params = new URL(window.location.href).searchParams;
  /** Developer mode (Tane after M6.6b): `dev=1` in the address. */
  const dev = devMode(params);
  document.body.dataset.dev = String(dev);
  const hints = hintsFor(dev);
  const menuHint = dev ? `${MENU_HINT} L opens the lab.` : MENU_HINT;
  const look = params.get('look') ?? '';
  // M8.7b's test address, with `dev=1` only: `look=pack` (`names=1`, `fade=N`, `watch=N`), made-up karts from the network.
  const pack = packAddress(params, dev);
  // M9.5's, the same way: `look=items` (`view=far` or `view=tunnel`, `you=bubble`, `hit`, `gust` or `gale`), a made-up race's item boxes, items and friends.
  const itemsScene = itemsAddress(params, dev);
  const at = params.get('at') ?? '';
  const startLap = Number(params.get('lap') ?? '0');
  const askedTime = parseClock(params.get('time') ?? '');
  // What the page opens on (M4.4): the title card, a race at once (`mode=race`), or free driving (`mode=free`).
  const opening = openingScreen(params);
  /** The screen the page is on (`screens.ts`); the title comes in once the island is. `mode=racers` races against the racers (M7.5a). */
  let screen: Screen = opening === 'title' ? { name: 'loading' } : opening === 'racers' ? { name: 'race', racers: true } : { name: opening };
  document.body.dataset.screen = screen.name;
  const [earliest, latest] = config.world.sky.hours;
  /** Holds a time of day to the hours seeds pick from. */
  const daylightHour = (hour: number): number => Math.min(latest, Math.max(earliest, hour));
  const fly = config.camera.fly;

  // The player's settings (M6.6b), kept by the browser, or for this visit only if it refuses storage.
  const storage = ((): Storage | null => {
    try {
      return window.localStorage;
    } catch {
      return null;
    }
  })();
  let settings: Settings = readSettings(storage);
  /**
   * Online (M8.7c): the game server (the address's `server=` in developer mode, the build's `VITE_ROOM_SERVER`, or the
   * laptop's in development; none, and no Multiplayer, in a build given none), and a room's link (`room=`), which opens
   * on the name card first when no name is kept, otherwise straight into the room.
   */
  const onlineAsked = onlineAddress(params);
  const server = roomServer(onlineAsked.server, import.meta.env.VITE_ROOM_SERVER, import.meta.env.DEV);
  const menuOptions = { online: server !== null };
  /** The name for this visit (`name=`, developer mode only) until one is typed; otherwise the one kept. */
  let visitName = onlineAsked.name;
  const playerName = (): string => visitName ?? settings.name;
  /** The line the Multiplayer card shows: why a room could not be made, joined or kept. */
  let onlineProblemText = '';
  if (server && opening === 'title') {
    if (onlineAsked.room) screen = linkScreen(onlineAsked.room, playerName());
    else if (onlineAsked.roomProblem) {
      screen = { name: 'multiplayer' };
      onlineProblemText = 'That link’s room code can’t be right: a room’s code is 4 letters, like KWPT.';
    }
    document.body.dataset.screen = screen.name;
  }
  /** The room the page is in: its link, the room as followed over it, its code, and the shared clock (kept for the race, M8.7d). */
  let roomWire: Link | null = null;
  let room: RoomFollow | null = null;
  let roomCode: string | null = null;
  let roomClock: Clock | null = null;
  /** The room played in the page for `npm run perf` (M8.9, `fakeroom=1` with `dev=1`): its link in place of the server's. */
  let perfRoom: PerfRoom | null = null;
  /** This page made the room: it sends its settings once welcomed. */
  let hosting = false;
  /** Counts each room asked for and left, so an answer for one given up is dropped. */
  let roomAttempt = 0;
  /** Whether the room's link was copied. */
  let copied: 'copied' | 'failed' | null = null;
  /** The last `loaded` sent since the link was last welcomed (`loadedToSend`). */
  let loadedKey: string | null = null;
  /** What a typed room code holds, kept while the Multiplayer card is written again. */
  let codeDraft = '';
  /** The room was made by this page (Host a room), not joined. */
  let madeHere = false;
  /** A room joined was lost: the Multiplayer card opens on its code, to try again. */
  let joinAgain = false;
  const islandsAsked: number[] = [];
  const loadedSent: string[] = [];
  /**
   * The online race (M8.7d): the session run in the page's loop on the shared clock (`src/net/session.ts`), made once the
   * race's island and the physics engine are in, freed on leaving the race's screens; your kart's last record from a
   * welcome back mid-race (a reload), for the session to take it over from; the karts' names at "go"; the kart a watcher
   * follows and its camera; and until when a hidden tab is played (`online.hide`, developer mode).
   */
  let session: Session | null = null;
  let rejoinRecord: KartRecord | null = null;
  let raceResults: ResultLine[] | null = null;
  let raceNamesNow = new Map<number, string>();
  let watchChoice: WatchChoice | null = null;
  let watchCamera: Watching | null = null;
  let hiddenUntil = 0;
  /** What the online race last drew from the network (for `online.race`), and each kart's smoke share in the pack. */
  let drawnNow: DrawnKart[] = [];
  let tagsNow: string[] = [];
  let onlineSmoke = new Map<number, number>();
  /** Your kart drawn between the session's steps, the chase camera behind it, and the trails of the karts from the network. */
  const onlineDrawing = createOnlineDrawing(2 * config.sim.stepsPerSecond);
  // The quality level: the address's for this visit, or the one set.
  let quality: QualityLevel = params.has('quality') ? parseQuality(params.get('quality')) : settings.quality;
  const shownParts = {
    decor: params.get('decor') !== 'off',
    grass: params.get('grass') !== 'off',
    water: params.get('water') !== 'off',
    shadows: params.get('shadows') !== 'off',
    // `bloom=0` (or `off`) turns off the glow round the drift's effects (6h-5).
    bloom: params.get('bloom') !== '0' && params.get('bloom') !== 'off',
    // `effects=off` draws none of the car's effects (sparks, smoke, dust, flame, speed lines), to measure their cost (M6.5e).
    effects: params.get('effects') !== 'off',
  };
  /** The drift effects' pictures, once loaded: kept, so a view rebuilt for another quality level has them too. */
  let effectTextures: EffectTextures | null = null;
  /** The item boxes' and items' own shapes, once loaded (M9.5): kept the same way. */
  const itemModels = new Map<ItemModelKind, Shape>();
  /** Builds the 3D view for a quality level, with the parts the address asked for. */
  // `shadowSky=0.5` tries another share of the sky's light for shadows to take, for judging by eye.
  const askedSky = Number(params.get('shadowSky'));
  const render = params.has('shadowSky') && Number.isFinite(askedSky)
    ? { ...config.render, shadows: { ...config.render.shadows, skyShare: Math.min(1, Math.max(0, askedSky)) } }
    : config.render;
  const makeView = (level: QualityLevel): WorldView => {
    const settings = qualitySettings(render, level);
    const made = createWorldView(canvas, settings.render, settings.pixels);
    made.setDecorShown(shownParts.decor);
    made.setGrassShown(shownParts.grass);
    made.setWaterShown(shownParts.water);
    made.setShadowsShown(shownParts.shadows);
    made.setBloom(shownParts.bloom);
    if (effectTextures) made.setEffectTextures(effectTextures);
    for (const [kind, shape] of itemModels) made.setItemModel(kind, shape);
    document.body.dataset.worldQuality = level;
    return made;
  };
  let view = makeView(quality);
  document.body.dataset.effects = 'loading';
  document.body.dataset.bloom = String(shownParts.bloom);
  /**
   * The effects' pictures, fetched once the car is drivable (M6.7c, `afterEngine`): the title's circling view draws
   * no effects, and on a slow connection anything fetched before the engine holds back the moment Race can be picked.
   */
  let effectsAsked = false;
  const loadEffects = (): void => {
    if (effectsAsked) return;
    effectsAsked = true;
    loadEffectTextures(import.meta.env.BASE_URL)
      .then((textures) => {
        effectTextures = textures;
        view.setEffectTextures(textures);
        document.body.dataset.effects = 'ready';
      })
      .catch(() => {
        // The effects are still drawn, as soft dots.
        document.body.dataset.effects = 'failed';
      });
  };
  /**
   * The item boxes' and items' model files (M9.5), fetched beside the effects' pictures and for the same reason: nothing
   * the title waits for grows. Until each is in, and for good if it never comes, its plain stand-in is drawn.
   */
  document.body.dataset.itemModels = 'loading';
  let itemsAsked = false;
  const loadItems = (): void => {
    if (itemsAsked) return;
    itemsAsked = true;
    void loadItemModels(import.meta.env.BASE_URL, (kind, shape) => {
      itemModels.set(kind, shape);
      // A still page is drawn again only for a model on show: a frame drawn in software takes a second or more in the tests.
      if (view.setItemModel(kind, shape)) dirty = true;
    }).then((missing) => {
      document.body.dataset.itemModels = missing.length === 0 ? 'ready' : `missing ${missing.sort().join(' ')}`;
    });
  };
  // Ghosts and favourites (M5.2): kept by the browser, or in memory if it refuses; `data-storage` says which.
  document.body.dataset.storage = 'opening';
  /** The store once it is open, for what the results say about a save. */
  let storeNow: Store | null = null;
  const storeReady: Promise<Store> = openStore(window, () => {
    document.body.dataset.storage = 'memory';
  }).then((store) => {
    document.body.dataset.storage = store.kept ? 'kept' : 'memory';
    storeNow = store;
    return store;
  });
  const meter = createFrameMeter(config.render.frames.keep, config.render.frames.target);
  const readout = ref('frames');
  readout.hidden = params.get('fps') !== '1';
  const sync = params.get('sync') === '1';
  document.body.dataset.worldSync = String(sync);
  let orbit: Orbit = { targetX: 0, targetY: 8, targetZ: 0, ...config.camera.orbit.start };
  // Behind the title card the camera circles the island.
  let mode: CameraMode = opening === 'title' ? 'orbit' : openingCamera(params);
  let flight: FlyPath | null = null;
  let distance = 0;
  let speed = fly.speed;
  // A still picture holds everything: the waves, the flight and the car, so pictures repeat exactly.
  const holdStill = params.get('still') === '1';
  // Anyone who has asked their system for less motion starts with the waves and the flight paused, but can still drive.
  const still = holdStill || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  let playing = !still;
  // The waves keep moving unless the picture is held still: then they stand at a set moment, so screenshots repeat exactly.
  let waveClock = config.render.water.stillTime;
  view.setCloudTime(waveClock);
  view.setGrassTime(waveClock);
  let report: FitReport | null = null;
  let shown: WorldResult | null = null;
  let dirty = true;
  /** The time of day shown, and the bearing of the sun's path of the world shown. */
  let hour = 12;
  let bearing = 0;
  /** The time the seed of the world shown chose. */
  let seedHour = 12;
  /** While a new world is being built nothing is drawn, so a slow machine's drawing does not slow the build. */
  let building = false;
  /**
   * The physics engine, fetched while the first world is built, and the simulation of the island shown. The
   * simulation is built once both are in, and freed when another island is asked for: a physics world is not
   * freed by itself.
   */
  const engine: Promise<Rapier> = import('../sim/physics/rapier').then(({ loadRapier }) => loadRapier());
  let rapier: Rapier | null = null;
  let sim: Sim | null = null;
  /** The race against the racers being driven (M7.5b), or null: the same simulation as `sim`, with every kart. */
  let field: FieldSim | null = null;
  /**
   * That race itself, for its items (M9.9): null without racers, `racing.items()` null in a race without items. With it,
   * the seed its items are dealt from, and all that has happened with them (`Racing.tell`).
   */
  let racing: Racing | null = null;
  let itemSeed = 0;
  let itemNews: ItemNews[] = [];
  /** The items as the page has them this frame (`seeItems`), of this race or an online one (M9.11); null in a drive without items. */
  let itemsSeen: ItemsSeen | null = null;
  /** What turns them into what the view draws, made once a race. */
  let itemsShown: ReturnType<typeof createItemsShown> | null = null;
  /** What the view was last given of them; null for none. */
  let itemsDrawn: ItemsShown | null = null;
  /** How often you have taken each item on this visit: the card says what one does the first few times. */
  let timesTaken: TimesTaken = {};
  /** The items as last heard (`hearItems`), null while nothing of them is. */
  let itemsHeard: ItemsHeard | null = null;
  const wantedItemSeed = askedItemSeed(params);
  /** The lap's length of the island shown, for the places. */
  let lapLength = 0;
  /**
   * The race against the racers' setup (M7.5a, M7.5b): the address's for the race `mode=racers` opens, then each from the
   * Single player card's Race, kept on Restart. Your place is drawn by the page (the simulation never draws a number),
   * at random, or as `grid=` asks (for tests), held to the last slot.
   */
  const asked = racingAddress(params);
  const drawSlot = (karts: number): number => (asked.grid !== null ? gridSlot(asked.grid, karts) : Math.floor(Math.random() * karts));
  let raceSetup: RaceSetup | null =
    opening === 'racers'
      ? {
          racers: asked.racers ?? settings.racers,
          skill: asked.skill ?? settings.skill,
          yourSlot: drawSlot((asked.racers ?? settings.racers) + 1),
          items: asked.items ?? settings.items,
          ...(asked.standIn ? { standIn: asked.standIn } : {}),
        }
      : null;
  /** What the readout last saw of the slides' ends (step 10a). */
  let cancelSeen: CancelSeen | null = null;
  /**
   * The ghosts of the island shown (M5.3, M5.3b): the player's and the bot's, read from the store when it comes in, the
   * bot's worked out in its worker if it is not kept; the one a race is run against (`chooseGhost`); where it was last
   * drawn; and whether it is shown (G and X). `bot=off` leaves the bot's out (for tests).
   */
  /** The race being recorded, whether it was tuned, and what the results say about saving it (M5.4a). */
  let recording: RecordingSim | null = null;
  let tunedRace = false;
  let savedLine = '';
  let ownGhost: RunRecord | null = null;
  let botGhost: RunRecord | null = null;
  let ghost: ChosenGhost | null = null;
  let ghostStatus: GhostStatus = 'loading';
  let ghostShown: Place | null = null;
  /**
   * The favourites (M5.5b), as the store last gave them; writes go one after another, so two quick presses of the star
   * never read the same list; the first row the Favourites card shows.
   */
  let favouriteList: Favourite[] = [];
  let favouriteWrites: Promise<void> = Promise.resolve();
  let rowsFrom = 0;
  const botWanted = params.get('bot') !== 'off';
  /** The island whose ghosts have been read from the store, and the one the bot's race has been asked for. */
  let ghostsReadFor: WorldResult | null = null;
  let botAskedFor: WorldResult | null = null;
  let botPending = false;
  let botRaces = 0;
  document.body.dataset.botRaces = '0';
  document.body.dataset.botGhost = botWanted ? 'idle' : 'off';
  let ghostVisible = ((): boolean => {
    try {
      return window.localStorage.getItem(GHOST_SHOWN_KEY) !== 'hidden';
    } catch {
      return true;
    }
  })();
  document.body.dataset.ghostVisible = String(ghostVisible);
  /** The kart at rest on the start line, whose wheels the ghost is drawn with. */
  let restingKart: KartPose | null = null;
  /**
   * The page's own copy of the config, which the tuning panel (T) changes: the simulation, the chase camera and the
   * car's drawing use it. The shared config, and every fingerprint made from it, never change.
   */
  const tuned = tunedCopy(config);
  /** The simulation moved on by the fixed-step loop, and the chase camera. */
  // The last steps' states kept for the effects left behind the car (M6.5a): two seconds, room for any puff's life the
  // tuning panel gives.
  const driving = createDriving(tuned, 2 * tuned.sim.stepsPerSecond, () => chaseFor(tuned.camera.chase, settings));
  /**
   * The car's sound (M6.4b). A browser allows no sound before a key or a click, so it is built on the first of either
   * (and woken again on any later one, should the browser have put it to sleep). It is heard while the car is driven
   * in the chase view, and silent paused, on the cards and from the other cameras.
   */
  const sound = createCarSound(config.sound, { base: import.meta.env.BASE_URL });
  /** The settings' volumes and mute given to the sound (M6.6b). */
  const applySound = (): void => {
    const levels = soundLevels(config.sound, settings);
    sound.setLevels({ effects: levels.effects, music: levels.music });
    sound.setMuted(settings.muted);
  };
  applySound();
  let soundMemory: SoundMemory = QUIET;
  let cueMemory: CueMemory = NO_CUES;
  /** Whether a countdown is waiting for its file to be ready, to play it from where it has got to (M6.4g). */
  let countdownWaiting = false;
  const showSound = (): void => {
    document.body.dataset.sound = !sound.status().started ? 'waiting' : sound.muted() ? 'muted' : 'on';
  };
  const startSound = (): void => {
    sound.start();
    showSound();
  };
  window.addEventListener('keydown', startSound, { capture: true });
  window.addEventListener('pointerdown', startSound, { capture: true });
  showSound();
  /** The keyboard and any controller. Keys drive only in the driving view. */
  const devices = createDevices(window, config.input, () => mode === 'chase' && steps(screen));
  /** The item button (M9.9): a tap kept until a step has used it, heard as the key goes down, as one may be up again by the next frame. */
  const itemButton = createItemButton();
  /** Whether a controller was used last, not the keys: the item card names its button. */
  let padLast = false;
  /** What the driver asks for this frame, in a race with items: a tap on the item button is kept until a step has used it (M9.9; `itemButton.taken` after the steps). */
  const readWithItems = (): ReturnType<typeof devices.read> => {
    const read = devices.read();
    read.item = itemButton.read(read.item);
    if (typeof navigator.getGamepads === 'function' && padInUse(navigator.getGamepads(), config.input)) padLast = true;
    return read;
  };
  window.addEventListener('keydown', (event) => {
    if (!DRIVING_KEYS.has(event.code) || event.ctrlKey || event.metaKey || event.altKey) return;
    padLast = false;
    const focus = document.activeElement;
    if (focus instanceof HTMLInputElement || focus instanceof HTMLButtonElement) return;
    if (event.code === 'KeyE' && !event.repeat && mode === 'chase' && steps(screen)) itemButton.press();
  });
  const itemCardView = createItemCardView(ref('item'), import.meta.env.BASE_URL);
  /** Whether the car is drawn in the views other than driving: in the close view of it, or once it has been driven. */
  let lookingAtCar = false;
  let driven = false;
  /** The chase camera before the simulation is built: behind the start pose. */
  let waitingView: ChaseView | null = null;
  /** The height of the ground of the world shown, for the cameras. */
  const groundAt = (x: number, z: number): number => (shown ? sampleField(shown.ground, x, z, 0) : 0);
  /** The tunnels' room at a point of the world shown, for the chase camera and the light inside (M6.2c); none with no tunnel. */
  let roomAt: ((x: number, z: number) => TunnelRoom | null) | undefined;
  /** The car as it is drawn: between the last two steps while driving, as the simulation has it otherwise. */
  const carState = (): CarState | null => (sim ? (driving.shown() ?? sim.state()) : null);
  /** The race's cards as last written, so each is written again only when it changes. */
  let raceRowsShown = '';
  /** The countdown's lights at the top middle and the race card in the top right corner, while a race is driven (M4.3). */
  const drawRace = (state: CarState | null): void => {
    const race = state?.race ?? null;
    const sps = tuned.sim.stepsPerSecond;
    const lights = countdownLights(race, raceSteps(tuned.sim.race, sps), sps, tuned.render.race);
    const box = ref('lights');
    box.hidden = !lights.shown;
    box.dataset.lit = String(lights.lit);
    box.dataset.green = String(lights.green);
    const opacity = lights.opacity.toFixed(3);
    if (box.style.opacity !== opacity) box.style.opacity = opacity;
    for (const k of [1, 2, 3]) {
      const colour = cssColour(k > lights.lit ? RACE_LIGHTS.off : lights.green ? RACE_LIGHTS.green : RACE_LIGHTS.red);
      const light = ref(`light${k}`);
      if (light.style.backgroundColor !== colour) light.style.backgroundColor = colour;
    }
    // Under the green lights, how the start went (Tane at the sign-off); it fades with them.
    const said = race && lights.green ? startNote(race) : '';
    const note = ref('startNote');
    if (note.textContent !== said) note.textContent = said;
    note.hidden = said === '';
    note.classList.toggle('world-race-accent', race?.startBoost === true);
    // A lap gate gone past outside its posts (M5.4d): which one, until it is gone through.
    const missed = race !== null && race.phase === 'racing' && race.missed ? missedText(race.next) : '';
    const missedCard = ref('missed');
    missedCard.hidden = missed === '';
    if (missedCard.textContent !== missed) missedCard.textContent = missed;
    const card = ref('race');
    card.hidden = race === null;
    if (!race) return;
    // Whose ghost the race is run against, or that it is hidden (M5.3b).
    // and the split against it at the last sector done (M5.4b), by its total, with the player's best under it while the
    // bot is still the ghost (the check-in after M5.4).
    // A race against the racers has no ghost and sets no island best (M7.5a): neither row; nor has an online one (M8.7d).
    const racing = againstRacers(screen) || inRoom(screen);
    const [row, best] = racing ? [undefined, undefined] : ghostRows(ghost, ownGhost, ghostVisible, ghost && ghostGap(race, ghost.record), hashHandling(config), sps);
    ref('raceGhosts').hidden = row === undefined;
    if (row) {
      const name = ref('raceGhostName');
      if (name.textContent !== row.label) name.textContent = row.label;
      const gap = ref('raceGhostGap');
      if (gap.textContent !== (row.gap ?? '')) gap.textContent = row.gap ?? '';
      gap.classList.toggle('world-race-accent', row.ahead);
    }
    const bestLine = ref('raceBest');
    bestLine.hidden = best === undefined;
    if (best && bestLine.textContent !== best.label) bestLine.textContent = best.label;
    // Your place among the karts in a race against the racers (M7.5b): "3rd / 8".
    const all = field ? driving.latestAll() : [];
    // Online (M8.7d), among every kart of the race, from the session's places; and the clock to the race's end once it is set.
    const online = onlineRun();
    const placeText = online ? onlinePlaceText(online, race) : all.length > 1 && raceSetup ? placeLine(yourPlace(all, lapLength, raceSetup.yourSlot), all.length) : '';
    const placeCard = ref('racePlace');
    placeCard.hidden = placeText === '';
    if (placeCard.textContent !== placeText) placeCard.textContent = placeText;
    const ends = online ? endsLine(onlineEndsAt(online), online.now(performance.now())) : '';
    const endsCard = ref('raceEnds');
    endsCard.hidden = ends === '';
    if (endsCard.textContent !== ends) endsCard.textContent = ends;
    // Online the big time is the race's since "go", the same for everyone, with this lap's under it (Tane, M8 preview).
    const view = raceCard(race, tuned.sim.race, sps, { raceTime: online !== null });
    if (ref('raceLap').textContent !== view.lap) ref('raceLap').textContent = view.lap;
    if (ref('raceTime').textContent !== view.time) ref('raceTime').textContent = view.time;
    const thisLap = ref('raceThisLap');
    thisLap.hidden = view.thisLap === null;
    if (view.thisLap !== null && thisLap.textContent !== view.thisLap) thisLap.textContent = view.thisLap;
    const rows = raceRows(view);
    if (rows !== raceRowsShown) {
      ref('raceRows').innerHTML = rows;
      raceRowsShown = rows;
    }
  };
  /**
   * The racers (M7.5b), drawn when the car is, in their colours with the drift's effects, faded with the distance from the
   * camera (`render.racers`: whole to 20 m, none from 100 m, where none are worked out).
   */
  const drawRacers = (others: readonly CarState[], smoke: readonly number[], looks: readonly (KartItemLook | undefined)[]): void => {
    const trails = driving.othersRecent();
    const moment = driving.moment();
    const { effectsFull, effectsWithin } = tuned.render.racers;
    view.setRacers(
      others.map((state, k) => {
        const away = Math.hypot(state.position.x - shownEye.x, state.position.y - shownEye.y, state.position.z - shownEye.z);
        const share = shownParts.effects ? effectShare(away, effectsFull, effectsWithin) : 0;
        const pose = kartPose(state, tuned, share > 0 ? (trails[k] ?? []) : [], moment ?? state.step, looks[k + 1]);
        return fadeSprites(thinSmoke(pose, smoke[k + 1] ?? 1), share);
      }),
    );
  };
  /** Each kart's share of its tyre smoke in a pack as last drawn (M7.7d), kart 0 yours, with the step it was eased to. */
  const packSmoke: { share: number; step: number }[] = [];
  /** Each kart's share of its tyre smoke now (`packShare`), eased from the last, kart 0 yours. */
  const packShares = (karts: readonly CarState[]): number[] => {
    const { near, ease } = tuned.render.racers.pack;
    const sliding = slidingNear(karts, near);
    return karts.map((kart, k) => {
      const target = packShare(sliding[k]!);
      const last = packSmoke[k];
      const share = last ? easeShare(last.share, target, (kart.step - last.step) / tuned.sim.stepsPerSecond, ease) : target;
      packSmoke[k] = { share, step: kart.step };
      return share;
    });
  };
  /** The made-up pack round your kart (M8.7b, `look=pack` with `dev=1`), drawn as karts from the network with their tags. */
  let packMade: { world: WorldResult; pack: MadeUpPack } | null = null;
  const drawPack = (): void => {
    if (!pack || !shown || !restingKart) return;
    if (packMade?.world !== shown) packMade = { world: shown, pack: madeUpPack(shown, tuned, pack) };
    view.setKarts(packShown(packMade.pack, restingKart, tuned, shownEye));
    view.setNames(packMade.pack.tags, config.online.tagRange);
  };
  /** The made-up race's items (M9.5, `look=items` with `dev=1`), and the friends among them; none in a tunnel on an island without one. */
  let itemsMade: { world: WorldResult; items: MadeUpItems | null } | null = null;
  const drawMadeUpItems = (): void => {
    if (!itemsScene || !shown || !restingKart) return;
    if (itemsMade?.world !== shown) itemsMade = { world: shown, items: madeUpItems(shown, tuned, itemsScene.view) };
    view.setKarts(itemsMade.items ? itemsKarts(itemsMade.items, restingKart, tuned, shownEye) : []);
    view.setItems(itemsMade.items?.shown ?? null);
  };
  /**
   * Looks at the race's items (M9.9), once a frame after its steps: the race against the racers' or the online race's
   * (M9.11). Everything that draws or sounds them reads this (`itemsSeen`), so the karts are asked of the physics here
   * alone, never by a redraw between frames (as when the page is hidden). `local` is the page's clock the frame's karts
   * are drawn at.
   */
  const seeItems = (local = performance.now()): void => {
    const run = onlineRun();
    const race = run ?? racing;
    const state = race?.items();
    const rules = race?.itemRules;
    if (!race || !state || !rules) {
      itemsSeen = null;
      return;
    }
    const you = run ? (run.left || run.yours < 0 ? null : run.yours) : 0;
    const was = itemsSeen;
    // Nothing of them changes but by a step, and every step gives a new state.
    const karts = was?.state === state ? was.karts : race.itemKarts();
    // Online the items' clock is the shared clock's step, not the field's: they part when a page is reloaded or hidden.
    const moment = run ? state.clock - 1 + run.blend(local) : (driving.moment() ?? state.clock);
    const drawnAt = run
      ? kartsDrawnAt(run.slots, run.yours, onlineDrawing.shown()?.position ?? null, drawnNow)
      : [driving.shown() ?? null, ...driving.others()].map((kart) => kart && kart.position);
    itemsSeen = {
      state,
      rules,
      karts,
      you,
      moment,
      drawnAt,
      gullIn: you === null ? null : gullArrives(state, you, karts, rules),
      waveIn: you === null ? null : waveArrives(state, you, karts, rules),
    };
    if (you !== null) timesTaken = countTaken(timesTaken, was?.state.karts[you] ?? null, state.karts[you]!);
    // An online race's session has its own use for the news.
    if (!run && racing) itemNews.push(...racing.tell());
  };
  /**
   * The race's items (M9.9), drawn at the moment the karts are: the boxes and what lies on the road, the card in the bottom
   * left while you drive (none while watching, M9.11), and what they do to each kart's look, given back for the karts'
   * poses, in field order: online a kart from the network's at its own moment.
   */
  const drawItems = (now: ItemsSeen | null): (KartItemLook | undefined)[] => {
    itemsDrawn = now && itemsShown ? itemsShown(now.state, now.moment, now.karts, now.drawnAt) : null;
    if (!itemsScene) view.setItems(itemsDrawn);
    const yours = now && now.you !== null ? now.state.karts[now.you]! : null;
    itemCardView.show(now && yours && mode === 'chase' ? itemCard(yours, now.state.clock, tuned.sim.stepsPerSecond, now.gullIn, timesTaken, padLast ? 'LB' : 'E', tuned, now.waveIn) : null);
    if (!now) return [];
    const run = onlineRun();
    const behind = run?.behind();
    return now.state.karts.map((kart, k) => {
      const effect = run && k !== now.you ? drawnNow.find((one) => one.slot === run.slots[k])?.effect : undefined;
      return effect === undefined
        ? kartItemLook(kart, now.moment, now.rules, tuned.render.items)
        : networkItemLook(kart, effect, now.moment - (behind?.[k] ?? 0), now.rules, tuned.render.items);
    });
  };
  /** The watching camera on the made-up kart `watch=N` names (or the made-up items' own, in a tunnel), or null. */
  let packWatching: Watching | null = null;
  const packWatch = (): ChaseView | null => {
    const kart =
      pack?.watch && packMade
        ? packMade.pack.karts.find((made) => made.slot === pack.watch)
        : itemsMade?.items?.karts.find((made) => made.kart.slot === itemsMade?.items?.watch)?.kart;
    if (!kart) return null;
    packWatching = watchFrame(packWatching, kart.slot, kart, 0, groundAt, chaseFor(tuned.camera.chase, settings), roomAt);
    return packWatching.view;
  };
  /** When the karts from the network were last drawn, for easing their smoke (ms, the page's clock). */
  let onlineDrawnAt: number | null = null;
  /** Each kart's trail steps as the drawing reads them, made once a step. */
  let trailCars = new WeakMap<DrawnKart, ReturnType<typeof remoteCar>>();
  /**
   * The karts from the network in an online race (M8.7d; the last `Session.kartsToDraw`, `drawnNow`), as M8.7b draws them:
   * in their slots' colours with their effects and trails, the smoke of a pack thinned; name tags over the players'
   * karts; with what the race's items do to each (`looks`, in field order, M9.11). Gives them, for the view's `setKarts`
   * after your own, and your kart's share of its smoke.
   */
  const onlineKarts = (run: Session, you: CarState | null, looks: readonly (KartItemLook | undefined)[]): { others: (ShownKart | null)[]; yourSmoke: number } => {
    const local = performance.now();
    const seconds = onlineDrawnAt === null ? 0 : Math.max(0, (local - onlineDrawnAt) / 1000);
    onlineDrawnAt = local;
    const karts = drawnNow;
    const yourKey = run.yours >= 0 ? run.slots[run.yours]! : -1;
    const { near, ease } = tuned.render.racers.pack;
    const smokers = karts.map((kart) => ({ key: kart.slot, position: kart.position, drift: kart.drift }));
    onlineSmoke = easeSmoke(onlineSmoke, you ? [{ key: yourKey, position: you.position, drift: you.drift }, ...smokers] : smokers, seconds, near, ease);
    // The moment drawn, in steps of the shared clock: the karts' effects and trails are timed by it.
    const at = (run.now(local) * tuned.sim.stepsPerSecond) / 1000;
    const resting = restingKart;
    onlineDrawing.forget(karts.map((kart) => kart.slot));
    // Each step of a trail made drawable once (`trailCars`), not every frame.
    const drawable = (step: number, then: DrawnKart): ReturnType<typeof remoteCar> => {
      let car = trailCars.get(then);
      if (!car) trailCars.set(then, (car = remoteCar(then, step, resting!, tuned)));
      return car;
    };
    const others = resting
      ? karts.map((kart) => {
          const trail = shownParts.effects ? onlineDrawing.trail(kart, at).map(({ step, kart: then }) => drawable(step, then)) : [];
          const one = shownKart(kart, Math.floor(at), resting, tuned, shownEye, trail, onlineSmoke.get(kart.slot) ?? 1, at, looks[run.kartOf(kart.slot)]);
          return one && !shownParts.effects ? { ...one, pose: { ...one.pose, sprites: [] } } : one;
        })
      : [];
    const tags = nameTags(karts, new Set(run.race.players), raceNamesNow, tuned.render.online);
    view.setNames(tags, config.online.tagRange);
    tagsNow = tags.flatMap((tag) => (tag ? [tag.name] : []));
    return { others, yourSmoke: onlineSmoke.get(yourKey) ?? 1 };
  };
  /**
   * The card a watcher sees in the top right corner (M8.7d): whose kart the camera is on and its lap, the clock to the
   * race's end once it is set, and every kart in its place, with its colour.
   */
  let watchShown = '';
  const drawWatchCard = (run: Session): void => {
    const card = ref('watch');
    const watching = (run.yours < 0 || run.left) && screen.name !== 'onlineResults';
    card.hidden = !watching;
    if (!watching) return;
    const places = run.places();
    const states = run.states();
    const slot = watchChoice?.slot ?? null;
    const k = slot === null ? -1 : run.slots.indexOf(slot);
    const laps = tuned.sim.race.laps;
    const race = k >= 0 ? states[k]!.race : null;
    const name = slot === null ? '' : (raceNamesNow.get(slot) ?? '');
    const lap = race ? (race.phase === 'finished' ? 'Finished' : `Lap ${Math.min(laps, race.laps.length + 1)} / ${laps}`) : '';
    const ends = endsLine(onlineEndsAt(run), run.now(performance.now()));
    const order = run.slots.map((s, i) => ({ slot: s, place: places[i]! })).sort((a, b) => a.place - b.place);
    const key = [name, lap, ends, ...order.map((o) => `${o.slot}:${o.place}`)].join('|');
    if (key === watchShown) return;
    watchShown = key;
    ref('watchHeading').textContent = 'Watching';
    ref('watchName').textContent = name ? `${name} · ${lap}` : lap;
    ref('watchEnds').textContent = ends;
    ref('watchEnds').hidden = ends === '';
    ref('watchPlaces').replaceChildren(
      ...order.map((o) => {
        const row = document.createElement('p');
        row.className = `world-race-row world-watch-row${o.slot === slot ? ' world-race-accent' : ''}`;
        row.dataset.testid = 'watch-place';
        const dot = document.createElement('span');
        dot.className = 'world-lobby-dot';
        dot.style.backgroundColor = slotCss(o.slot);
        const place = document.createElement('span');
        place.textContent = ordinal(o.place);
        const who = document.createElement('span');
        who.className = 'world-watch-who';
        who.textContent = raceNamesNow.get(o.slot) ?? '';
        row.append(place, dot, who);
        return row;
      }),
    );
  };
  /** Draws the car, or hides it, and writes the readout. */
  const drawCar = (): void => {
    // Online (M8.7d): your kart as the session last stepped it, drawn between its steps; the others from the network.
    const online = onlineRun();
    const state = online ? onlineDrawing.shown() : sim && (mode === 'chase' || lookingAtCar || driven) ? carState() : null;
    const others = state && field && !online ? driving.others() : [];
    const smoke = state && !online ? packShares([state, ...others]) : [];
    // The items of a race against the racers (M9.9) while its karts are drawn, or of an online race, a watcher's too (M9.11).
    const looks = drawItems(online || state ? itemsSeen : null);
    const net = online ? onlineKarts(online, state, looks) : null;
    const yourSmoke = net ? net.yourSmoke : (smoke[0] ?? 1);
    const trail = online ? onlineDrawing.recent() : driving.recent();
    const drawnAt = online ? onlineDrawing.moment() : driving.moment();
    const pose = state ? thinSmoke(kartPose(state, tuned, trail, drawnAt ?? state.step, itemsScene?.you ?? looks[online ? online.yours : 0]), yourSmoke) : null;
    const yourPose = pose && !shownParts.effects ? { ...pose, sprites: [] } : pose;
    if (online && net) {
      // Online your kart is in your room slot's colour, as the others see it (slot 1 the kart's own): drawn first among the
      // karts from the network, the view's own kart (always the kart's own colour) hidden.
      const you = online.yours >= 0 && !online.left ? online.slots[online.yours]! : 1;
      view.setCar(null);
      // No nulls: `WorldView.setKarts` leaves a hole in its list of kart views for a null before a kart it has not made
      // yet, and then reads the hole (M8.7d found it: a watcher's page stopped drawing). A kart faded out is left out.
      const karts = [yourPose ? { pose: yourPose, colour: slotColour(you), opacity: 1 } : null, ...net.others];
      view.setKarts(karts.filter((kart): kart is ShownKart => kart !== null));
    } else {
      view.setCar(yourPose);
    }
    drawRacers(others, smoke, looks);
    drawPack();
    drawMadeUpItems();
    if (online) drawWatchCard(online);
    // How many of the effects' sprites are drawn with the car, for the tests.
    const effectSprites = String(pose && shownParts.effects ? pose.sprites.length : 0);
    if (document.body.dataset.effectSprites !== effectSprites) document.body.dataset.effectSprites = effectSprites;
    // The ghost, in a race in the driving view: at the moment the car is drawn, by step (M5.3).
    const moment = driving.moment();
    // Never in a race against the racers (M7.5a), nor online (M8.7d).
    ghostShown = state?.race && mode === 'chase' && ghost && ghostVisible && moment !== null && !againstRacers(screen) && !inRoom(screen) ? ghostPlace(ghost.record, moment) : null;
    view.setGhost(ghostShown && restingKart ? ghostPose(ghostShown, restingKart) : null, config.ghost.opacity);
    document.body.dataset.ghostShown = String(ghostShown !== null);
    // Speed lines while a boost runs, in the driving view only.
    view.setSpeedLines(state && mode === 'chase' && shownParts.effects ? speedLines(state.drift, state.step, tuned.render.car, tuned.sim.stepsPerSecond) : []);
    document.body.dataset.driveCar = state ? 'shown' : 'hidden';
    if (state) {
      const speed = String(Math.round(Math.abs(state.speed) * 3.6));
      if (ref('speed').textContent !== speed) ref('speed').textContent = speed;
      const surface = mainSurface(state.wheels) ?? 'in the air';
      if (ref('surface').textContent !== surface) ref('surface').textContent = surface;
      // The drift: a dot in the tier's colour, and the boost left.
      const drift = driftReadout(state.drift);
      const tier = ref('tier');
      tier.hidden = drift.colour === null;
      if (drift.colour !== null && tier.style.backgroundColor !== drift.colour) tier.style.backgroundColor = drift.colour;
      if (ref('boost').textContent !== drift.boost) ref('boost').textContent = drift.boost;
      document.body.dataset.driveTier = String(drift.tier);
      // Why the last slide was cancelled, for a moment after (step 10a).
      const cancel = cancelReadout(cancelSeen, state.drift, state.step, Math.round(tuned.render.cancelShown * tuned.sim.stepsPerSecond));
      cancelSeen = cancel.seen;
      const cancelLine = ref('cancel');
      if (cancelLine.textContent !== cancel.text) cancelLine.textContent = cancel.text;
      cancelLine.hidden = cancel.text === '';
      document.body.dataset.driveStep = String(state.step);
      // The place on the lap, and the fade to white and back over a respawn.
      const line = shown ? shown.track.candidates[shown.track.winnerIndex]!.line : null;
      const place = line ? placeReadout(state.progress, line.length, checkpointCount(line, tuned.sim.progress)) : '';
      if (ref('place').textContent !== place) ref('place').textContent = place;
      document.body.dataset.driveRespawns = String(state.respawn.respawns);
    }
    drawRace(state && mode === 'chase' ? state : null);
    const fade = state && mode === 'chase' ? respawnFade(state.respawn, state.step, tuned.render.respawnFade, tuned.sim.stepsPerSecond) : 0;
    const opacity = fade.toFixed(3);
    if (ref('fade').style.opacity !== opacity) ref('fade').style.opacity = opacity;
    document.body.dataset.driveFade = String(Number(opacity));
    dirty = true;
  };
  const dropSim = (): void => {
    sim?.free();
    sim = null;
    field = null;
    racing = null;
    itemsShown = null;
    itemsSeen = null;
    itemNews = [];
    itemsHeard = null;
    itemButton.clear();
    cancelSeen = null;
    driving.setSim(null);
    delete document.body.dataset.driveStep;
    drawCar();
  };
  /** Starts a simulation of the world shown, with the car on its start line. */
  const startSim = (world: WorldResult, engine: Rapier): void => {
    const started = performance.now();
    dropSim();
    lapLength = world.track.candidates[world.track.winnerIndex]!.line.length;
    // A race against the racers (M7.5b): every kart in one field, the racers driven inside its step.
    // Its items are dealt from a seed the page draws for each race and each restart (M9.9), or the address's.
    if (againstRacers(screen) && raceSetup) {
      const { items, ...setup } = raceSetup;
      itemSeed = wantedItemSeed ?? drawItemSeed(Math.random);
      racing = createRacing(engine, world, tuned, items ? { ...setup, items: { seed: itemSeed } } : setup);
      if (racing.itemRules) itemsShown = createItemsShown(world, racing.itemRules, tuned.sim.progress);
    }
    field = racing && fieldSim(racing);
    // A race only on the race's screen: the title, free driving and the rest drive with no clock.
    const made = field ?? createSim(engine, world, tuned, { race: screen.name === 'race' });
    // A race is recorded from its first step (M5.4a): it may become the player's ghost. A race started with tuned
    // handling is never saved, nor one in which the tuning panel changes anything, nor a race against the racers (M7.5a).
    recording =
      screen.name === 'race' && !againstRacers(screen)
        ? recordRun(made, { seed: world.seed, generator: world.generatorVersion, driver: 'player', every: config.ghost.every, handling: hashHandling(tuned) })
        : null;
    sim = recording ?? made;
    tunedRace = hashHandling(tuned) !== hashHandling(config);
    savedLine = '';
    restingKart = kartPose(sim.state(), tuned);
    driving.setSim(sim);
    document.body.dataset.driveMs = (performance.now() - started).toFixed(0);
    document.body.dataset.driveStep = String(sim.state().step);
    seeItems();
    drawCar();
  };
  /** Builds the simulation of a world that has just been shown, unless another island has been asked for meanwhile. */
  const buildSim = async (world: WorldResult): Promise<void> => {
    rapier = await engine;
    if (wantedSeed !== world.seed || shown !== world) return;
    startSim(world, rapier);
    // In the next task, so the car is drivable (and its first picture drawn) before anything else starts.
    setTimeout(() => afterEngine(world), 0);
  };
  /**
   * What waits for the engine (M6.7c): the effects' pictures and the bot's race, whose worker loads the engine too
   * (from the browser's cache once the page has it). Started before, on a slow connection they share its download.
   */
  const afterEngine = (world: WorldResult): void => {
    loadEffects();
    loadItems();
    itemCardView.loadIcons();
    if (shown === world && (screen.name === 'title' || screen.name === 'race') && !againstRacers(screen)) askBot(world);
  };
  /** Whether a car setting has been moved on the tuning panel since the simulation was last built, and how many times it has been. */
  let rebuildWanted = false;
  let rebuilds = 0;
  document.body.dataset.tuningBuilds = '0';
  // The fade over a respawn takes its colour from the palette.
  ref('fade').style.backgroundColor = `rgb(${RESPAWN_FADE.map((c) => Math.round(c * 255)).join(', ')})`;
  // The tuning panel is ours, not the players' (Tane after M6.6b: "especially in the race"): made only in developer mode.
  const panel = dev
    ? createTuningPanel(ref('dash').parentElement!, tuned, (path) => {
        // The camera reads its settings afresh each frame; the car's are built into its simulation.
        if (needsRebuild(path)) rebuildWanted = true;
        // A race in which the panel changed anything is never saved (M5.4a).
        if (sim?.state().race) tunedRace = true;
        dirty = true;
      })
    : null;
  /** Builds the simulation again with the tuned settings, carrying on from where the car is: at most once a frame. */
  const applyTuning = (): void => {
    // Not in a race against the racers (M7.5a): the panel is for the time trial and free driving.
    if (!rebuildWanted || !sim || !shown || !rapier || againstRacers(screen)) return;
    rebuildWanted = false;
    const started = performance.now();
    const [world, engine] = [shown, rapier];
    const race = sim.state().race !== null;
    sim = rebuildSim(sim, (cfg) => createSim(engine, world, cfg, { race }), tuned);
    driving.replaceSim(sim);
    // The rebuilt simulation carries on from a snapshot, so the run is no longer one recording from the start.
    recording = null;
    rebuilds++;
    document.body.dataset.tuningBuilds = String(rebuilds);
    document.body.dataset.tuningMs = (performance.now() - started).toFixed(0);
  };
  /** Puts the car back on the start line as a new simulation of the same island (`drive.reset`, for tests and the console). */
  const resetCar = (): void => {
    if (shown && rapier && sim) startSim(shown, rapier);
  };

  const setTime = (next: number): void => {
    hour = daylightHour(next);
    view.setDaylight(daylightAt(hour, bearing, config.render.daylight));
    const clock = formatClock(hour);
    document.body.dataset.worldTime = clock;
    ref('clock').textContent = clock;
    ref('time').textContent = `${clock} · ${lightName(hour)}`;
    const slider = ref<HTMLInputElement>('slider');
    if (document.activeElement !== slider) slider.value = String(Math.round(hour * 60));
    dirty = true;
  };

  const renderControls = (): void => {
    ref('play').textContent = playing ? 'Pause' : 'Play';
    ref('play').hidden = mode !== 'fly';
    ref('toggle').textContent = NEXT_VIEW[nextCamera(mode)];
    // In a race, on the title and on the cards the camera is chosen for the player (M4.4).
    ref('toggle').hidden = !cameraFree(screen);
    ref('new').hidden = move(screen, 'newTrack') === null;
    ref('hint').textContent =
      screen.name === 'favourites'
        ? FAVOURITES_HINT
        : screen.name === 'onlineResults'
          ? ONLINE_RESULTS_KEYS
          : menuFor(screen).length > 0
          ? menuHint
          : screen.name === 'race'
            ? `${DRIVING_HINT}${screen.racers ? (raceSetup?.items ? ITEM_HINT : '') : ' G shows or hides the ghost.'} Esc pauses, M mutes.`
            : screen.name === 'online'
              ? `${DRIVING_HINT}${room?.race()?.items ? ITEM_HINT : ''}${ONLINE_KEYS}`
              : screen.name === 'watching'
                ? WATCH_KEYS
                : hints[mode];
    ref('quality').textContent = `Quality: ${quality === 'high' ? 'High' : 'Low'}`;
    ref('period').textContent = `Time: ${timeName(settings.time)}`;
    // Watching an online race (M8.7d) there is no kart of yours to read out.
    ref('dash').hidden = mode !== 'chase' || screen.name === 'watching' || (screen.name === 'onlineMenu' && screen.watching === true);
    // The chase camera sees a wider view than the others.
    view.setFieldOfView(mode === 'chase' ? config.camera.chase.fieldOfView : config.render.fieldOfView);
    document.body.dataset.worldCamera = mode;
  };

  const setMode = (next: CameraMode): void => {
    if (mode === 'chase') driven = true;
    mode = next;
    // Back in the driving view, the camera starts straight behind the car; out of it, no key is held.
    if (mode === 'chase') driving.snap();
    else devices.release();
    dirty = true;
    renderControls();
    drawCar();
  };
  const setPlaying = (next: boolean): void => {
    playing = next;
    renderControls();
  };

  const resize = (): void => {
    view.resize(Math.max(1, canvas.clientWidth), Math.max(1, canvas.clientHeight), window.devicePixelRatio || 1);
    dirty = true;
  };
  new ResizeObserver(resize).observe(canvas);
  resize();

  /** Draws the same island again at another quality level, keeping the camera, the time of day and the clocks. */
  const setQuality = (next: QualityLevel): void => {
    quality = next;
    view.dispose();
    view = makeView(next);
    resize();
    view.setWaveTime(waveClock);
    view.setCloudTime(waveClock);
    view.setGrassTime(waveClock);
    if (shown) view.load(shown, roomAt);
    drawCar();
    setTime(hour);
    renderControls();
    dirty = true;
  };

  /** Where the camera was last put, for checks. */
  let shownEye = { x: 0, y: 0, z: 0 };
  const aimCamera = (): void => {
    const chase = mode === 'chase' ? (packWatch() ?? onlineCamera() ?? driving.view() ?? waitingView) : null;
    if (chase) {
      shownEye = chase.eye;
      view.setCamera(chase.eye, chase.look);
      // Wider while a boost runs (the view only changes its projection when the angle does).
      view.setFieldOfView(chase.fieldOfView);
      document.body.dataset.driveFieldOfView = chase.fieldOfView.toFixed(1);
    } else if (mode === 'fly' && flight) {
      const pose = flight.poseAt(distance);
      shownEye = pose.eye;
      view.setCamera(pose.eye, pose.look);
    } else {
      // Never under the ground or the sea, however it is dragged, zoomed or turned (Tane, the check-in after M4.4).
      shownEye = orbitEye(clearOrbit(orbit, groundAt, config.camera.orbit.clearance));
      view.setCamera(shownEye, { x: orbit.targetX, y: orbit.targetY, z: orbit.targetZ });
    }
  };

  /** Writes the latest frame times, and what the last frame drew, on the readout. */
  const renderReadout = (): void => {
    const { count, median } = meter.stats();
    const { triangles, calls } = view.stats();
    const speed = count > 0 ? `${median.toFixed(1)} ms · ${Math.round(1000 / median)} fps` : 'held still';
    readout.textContent = `${speed} · ${Math.round(triangles / 1000)}k triangles · ${calls} calls`;
  };

  /**
   * The race's cues for this frame (M6.4e), from the race the car is in (none driving freely or behind the title): the
   * countdown's file from where the countdown has got to, as soon as the file is ready (M6.4g), a chime each lap, and
   * the finish's file.
   */
  const cueFrame = (): void => {
    const online = onlineRun();
    // Online (M8.7d), your own kart's race: none while watching.
    const race = online ? (online.you()?.race ?? null) : sim && !building ? (driving.latest()?.race ?? null) : null;
    const setup = { times: raceSteps(tuned.sim.race, tuned.sim.stepsPerSecond), stepsPerSecond: tuned.sim.stepsPerSecond };
    const { cues, memory } = raceCues(cueMemory, race);
    cueMemory = memory;
    for (const name of cues) {
      if (name === 'countdown') countdownWaiting = true;
      else if (name === 'finish') sound.playFile('finish');
      else sound.cue(name);
    }
    if (countdownWaiting) {
      const from = race ? countdownFrom(race, setup) : null;
      if (from === null) countdownWaiting = false;
      else if (sound.playFile('countdown', from)) countdownWaiting = false;
    }
  };
  /**
   * The items' sounds for this frame (M9.9, `itemSounds.ts`): what has happened with them since the frame before, near
   * you or yours, or near the kart watched in an online race (M9.11); nothing while paused, on a card or behind the
   * results, and the frame after is then a first.
   */
  const itemSoundFrame = (): void => {
    const now = (steps(screen) || screen.name === 'watching') && mode === 'chase' && !building ? itemsSeen : null;
    if (!now) {
      itemsHeard = null;
      return;
    }
    const setup = itemSoundSetup(tuned);
    const heard = hearItems(itemsHeard, { state: now.state, you: now.you, away: kartsAway(now.drawnAt, shownEye), gullIn: now.gullIn, waveIn: now.waveIn }, setup);
    for (const cue of itemCues(itemsHeard, heard, setup)) sound.playFile(cue.sound, undefined, cue.gain);
    itemsHeard = heard;
  };
  /**
   * The music for this frame (`musicChoice`; M6.4h, M6.4i): the island's own track behind the title and while driving,
   * lowered under the countdown and paused, gone from the finish line; MintoDog's Best loop on the results card.
   */
  const musicFrame = (): void => {
    const online = onlineRun();
    const race = online ? (online.you()?.race ?? null) : sim && !building ? (driving.latest()?.race ?? null) : null;
    const scene = { seed: shown ? shown.seed : null, results: screen.name === 'results' || screen.name === 'onlineResults', paused: pausedNow(), race, stepsPerSecond: tuned.sim.stepsPerSecond };
    const { track, level } = musicChoice(scene, config.sound);
    sound.setMusic(track, level);
  };
  /** The car's sound for this frame: what is heard from the car being driven, or silence (M6.4b). */
  const hearFrame = (): void => {
    // Online (M8.7d) only your own kart is heard (its thud on a bump among its sounds), on the room's card too, as the race goes on.
    const online = onlineRun();
    const state = online
      ? (screen.name === 'online' || screen.name === 'onlineMenu') && mode === 'chase' && !building
        ? online.you()
        : null
      : steps(screen) && !raceGoesOn(screen) && mode === 'chase' && !building && shown
        ? driving.latest()
        : null;
    if (!state || !shown) {
      sound.play(null);
      return;
    }
    const { heard, memory } = hearCar(soundMemory, state, soundSetup(tuned));
    soundMemory = memory;
    sound.play(heard);
  };

  /**
   * One frame of an online race (M8.7d): the session stepped to the shared clock's now (`Session.frame`), your kart driven
   * by the keys and the controller in the race, nothing pressed under the room's card (the race goes on) or while
   * watching; never while the tab is hidden (`online.hide` plays one), when it then skips ahead. Then your kart drawn
   * between the session's steps with the chase camera behind it, or a watcher's camera on the kart it follows; the karts
   * from the network; the cards; and your finish, which brings the results after "Finished" has shown.
   */
  const onlineFrame = (seconds: number): void => {
    const run = onlineRun();
    if (!run || building) return;
    const local = performance.now();
    // Your item button (M9.11), as in a race against the racers: the session steps when it is time to, not every frame.
    const driven = screen.name === 'online';
    const button = driven && run.itemRules !== null;
    const input = driven ? makeInput(button ? readWithItems() : devices.read()) : NEUTRAL_INPUT;
    const clock = run.items()?.clock;
    if (local >= hiddenUntil) run.frame(local, input);
    if (button) itemButton.taken(run.items()?.clock !== clock);
    const inRace = run.yours >= 0 && !run.left;
    const after = inRace ? run.states()[run.yours]! : null;
    const before = inRace ? run.previous()[run.yours]! : null;
    onlineDrawing.frame(before, after, run.blend(local), seconds, groundAt, chaseFor(tuned.camera.chase, settings), roomAt);
    drawnNow = run.kartsToDraw(local);
    if (!inRace) {
      watchChoice = watchedSlot(
        watchChoice,
        drawnNow.map((kart) => kart.slot),
        leadingPlayer(run.slots, run.places(), run.race.players),
      );
      const kart = drawnNow.find((one) => one.slot === watchChoice?.slot);
      watchCamera = kart ? watchFrame(watchCamera, kart.slot, kart, seconds, groundAt, chaseFor(tuned.camera.chase, settings), roomAt) : null;
    }
    seeItems(local);
    drawCar();
    if (screen.name === 'onlineResults') renderOnlineStandings();
    // "Finished" shown for its two seconds, then the results (M4.4), while the race goes on for the others.
    const race = inRace ? run.you()?.race : null;
    if (race?.phase === 'finished' && race.finishedSteps >= raceSteps(tuned.sim.race, tuned.sim.stepsPerSecond).finishedFor) act('finished');
  };

  // Draw only when something has changed. The moving waves change every frame; a still picture costs nothing while it is left alone.
  let last = performance.now();
  /** Whether the frame before this one was drawn: only then is the time since it the time a frame takes. */
  let drewLast = false;
  let readoutAge = Infinity;
  const frame = (now: number): void => {
    const gap = now - last;
    // A long gap (a hidden tab, say) must not fling the camera down the road.
    const seconds = Math.min(0.05, gap / 1000);
    last = now;
    // The controller's buttons for the page: Y changes the camera in free driving, Start pauses and resumes, and on a
    // menu card the D-pad or stick, A and B choose, pick and go back.
    applyTuning();
    const pressed = devices.presses();
    if (pressed.camera && cameraFree(screen)) setMode(nextCamera(mode));
    if (pressed.pause) act(screen.name === 'paused' || screen.name === 'onlineMenu' ? 'resume' : 'pause');
    if (pressed.ghost && screen.name === 'race' && !screen.racers) toggleGhost();
    // On the Favourites card X removes the favourite chosen (M5.5b).
    if (pressed.ghost && screen.name === 'favourites') removeFavouriteAt(choice);
    const count = choiceCount();
    if (count > 0 && (pressed.up || pressed.down)) moveChoice(pressed.up ? -1 : 1);
    if (count > 0 && pressed.confirm) pickChoice();
    if ((screen.name === 'settings' || screen.name === 'raceSetup' || screen.name === 'lobby') && (pressed.left || pressed.right)) stepSetting(pressed.left ? -1 : 1);
    // Watching an online race (M8.7d), left and right watch another kart.
    if (screen.name === 'watching' && (pressed.left || pressed.right)) switchWatch(pressed.left ? -1 : 1);
    if (pressed.back) {
      const back = backMove(screen);
      if (back) act(back);
    }
    // The controller's Back reaches the simulation in the input record, as R does: it puts the car back itself.
    // Driving: the fixed-step loop takes its own measure of the frame (at most five steps), unless the picture is held still.
    // Paused, on the title and on the results, no step is taken and nothing pressed is recorded.
    // An online race (M8.7d) is stepped by its session on the shared clock instead (`onlineFrame`).
    if (steps(screen) && !raceGoesOn(screen) && mode === 'chase' && sim && !building) {
      const withItems = racing?.itemRules != null;
      const read = withItems ? readWithItems() : devices.read();
      const before = driving.latest()?.step;
      const changed = driving.frame(gap / 1000, makeInput(read), !holdStill, groundAt, roomAt);
      if (withItems) {
        itemButton.taken(driving.latest()?.step !== before);
        seeItems();
      }
      if (changed) drawCar();
    }
    onlineFrame(seconds);
    // After you finish a race against the racers, it runs on behind the results card, sped up, until every kart has
    // finished or a minute of race time has gone since you did (M7.5b); the list fills in as they cross the line.
    if (screen.name === 'results' && field && !building && !runOnOver(driving.latestAll(), tuned.sim.stepsPerSecond, config.racers.results.after)) {
      if (driving.frame(gap / 1000, NEUTRAL_INPUT, !holdStill, groundAt, roomAt, config.racers.results.speed, config.racers.results.budget)) {
        seeItems();
        drawCar();
      }
    }
    if (screen.name === 'results' && field) renderStandings();
    checkFinished();
    cueFrame();
    itemSoundFrame();
    hearFrame();
    musicFrame();
    // Behind the title and results cards the camera circles the island by itself.
    if (!still && mode === 'orbit' && behindCards() && !dragging) {
      orbit = { ...orbit, angle: orbit.angle + config.camera.orbit.turn * seconds };
      dirty = true;
    }
    if (mode === 'fly' && playing && flight) {
      distance = (distance + speed * seconds) % flight.length;
      dirty = true;
    }
    if (!still) {
      // The clouds drift on the same clock as the waves, down the same wind, and the grass sways in it.
      waveClock += seconds;
      view.setWaveTime(waveClock);
      view.setCloudTime(waveClock);
      view.setGrassTime(waveClock);
      dirty = true;
    }
    if (dirty && !building) {
      aimCamera();
      view.render();
      if (sync) view.finish();
      dirty = false;
      if (drewLast) meter.add(gap);
      drewLast = true;
    } else {
      drewLast = false;
    }
    readoutAge += gap / 1000;
    if (!readout.hidden && readoutAge >= config.render.frames.readoutEvery) {
      renderReadout();
      readoutAge = 0;
    }
    requestAnimationFrame(frame);
  };
  requestAnimationFrame(frame);

  let dragging: { id: number; x: number; y: number } | null = null;
  canvas.addEventListener('pointerdown', (event) => {
    canvas.setPointerCapture(event.pointerId);
    dragging = { id: event.pointerId, x: event.clientX, y: event.clientY };
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!dragging || dragging.id !== event.pointerId || mode !== 'orbit') return;
    orbit = dragOrbit(orbit, event.clientX - dragging.x, event.clientY - dragging.y);
    dragging = { id: event.pointerId, x: event.clientX, y: event.clientY };
    dirty = true;
  });
  const endDrag = (event: PointerEvent): void => {
    if (dragging?.id === event.pointerId) dragging = null;
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener(
    'wheel',
    (event) => {
      if (mode !== 'orbit') return;
      event.preventDefault();
      orbit = zoomOrbit(orbit, event.deltaY, config.camera.orbit.nearest, config.camera.orbit.furthest);
      dirty = true;
    },
    { passive: false },
  );

  /** Points the circling camera at the middle of the track, far enough back to see the whole island. */
  const frameIsland = (world: WorldResult): void => {
    const { line, profile } = world.track.candidates[world.track.winnerIndex]!;
    let minX = Infinity, maxX = -Infinity, minZ = Infinity, maxZ = -Infinity, height = 0;
    for (let i = 0; i < line.count; i++) {
      minX = Math.min(minX, line.x[i]!);
      maxX = Math.max(maxX, line.x[i]!);
      minZ = Math.min(minZ, line.z[i]!);
      maxZ = Math.max(maxZ, line.z[i]!);
      height += profile.height[i]! / line.count;
    }
    const span = Math.max(maxX - minX, maxZ - minZ);
    orbit = {
      ...orbit,
      ...config.camera.orbit.start,
      targetX: (minX + maxX) / 2,
      targetY: height,
      targetZ: (minZ + maxZ) / 2,
      distance: Math.min(config.camera.orbit.furthest, span * config.camera.orbit.fit),
    };
  };

  /** The circling camera behind the title and results cards: close in round the track (`titleOrbit`, Tane after the check-in). */
  const frameTrack = (world: WorldResult): void => {
    const { line, profile } = world.track.candidates[world.track.winnerIndex]!;
    orbit = titleOrbit(line, profile.height, groundAt, config.camera.orbit);
  };

  /** A view from just behind a point on the road, looking level towards where the sun is now. */
  const lookAtSun = (x: number, z: number, height: number): Orbit => {
    const { sun } = daylightAt(hour, bearing, config.render.daylight);
    // The camera stands on the side away from the sun: its angle is measured from the target to the eye.
    const towardsSun = Math.atan2(sun.x, -sun.z);
    return { targetX: x, targetY: height + 8, targetZ: z, angle: -towardsSun, tilt: 0.08, distance: 60 };
  };

  /** Picks the ghost a race is run against from those read and worked out (`chooseGhost`), and says which on the page. */
  /** On the title, a line when the player's ghost of this island was driven with other handling (M5.4b). */
  const renderGhostNote = (): void => {
    const title = screen.name === 'title';
    ref('ghostNote').hidden = !(title && ownGhost !== null && ownGhost.handling !== hashHandling(config));
    // The bot's time until it is beaten and the player's best until it is bettered (the check-in after M5.4).
    const times = title ? titleTimes(ownGhost, botWanted ? botGhost : null, hashHandling(config), config.sim.stepsPerSecond) : null;
    ref('titleTimes').hidden = times === null;
    if (times !== null && ref('titleTimes').textContent !== times) ref('titleTimes').textContent = times;
  };
  const pickGhost = (): void => {
    ghost = chooseGhost(ownGhost, botWanted ? botGhost : null, hashHandling(config));
    ghostStatus = ghost ? (ghost.older ? 'older' : 'current') : 'none';
    document.body.dataset.ghost = ghostStatus;
    document.body.dataset.ghostDriver = ghost?.driver ?? '';
    renderGhostNote();
  };
  /** A ghost's bytes read as a record of this island, or null for none, or for bytes that are not one. */
  const recordOf = (bytes: Uint8Array | null, world: WorldResult): RunRecord | null => {
    if (!bytes) return null;
    try {
      const record = unpackRun(bytes);
      return record.seed === world.seed && record.generator === world.generatorVersion ? record : null;
    } catch {
      return null;
    }
  };
  /**
   * Reads the ghosts of an island that has just come in from the store, unless another island has been asked for
   * meanwhile; then asks for the bot's race if the page is on the title or racing and it was not kept.
   */
  const loadGhost = async (world: WorldResult): Promise<void> => {
    const store = await storeReady;
    const [own, bot] = await Promise.all([
      store.getGhost(ghostKey(world.seed, world.generatorVersion, 'player')),
      botWanted ? store.getGhost(ghostKey(world.seed, world.generatorVersion, 'bot')) : Promise.resolve(null),
    ]);
    if (shown !== world) return;
    ownGhost = recordOf(own, world);
    const keptBot = recordOf(bot, world);
    // A bot race of other handling is no use: it is worked out again.
    botGhost = keptBot && keptBot.handling === hashHandling(config) ? keptBot : null;
    if (botWanted) document.body.dataset.botGhost = botGhost ? 'ready' : 'idle';
    ghostsReadFor = world;
    pickGhost();
    if ((screen.name === 'title' || screen.name === 'race') && !againstRacers(screen)) askBot(world);
    // Drawn again only if there is a ghost to draw: a picture held still must not change for nothing (`frame times`).
    if (ghost) drawCar();
  };
  /**
   * The bot race of the island shown, worked out in the bot worker (M5.3b) unless it is kept, left out or already
   * asked for, and kept once it comes. Asked for on the title and in a race only, so free driving and the views for
   * pictures never spend the computer's time on it.
   */
  const askBot = (world: WorldResult): void => {
    // Not before the engine is in (M6.7c): `afterEngine` asks again then.
    if (!botWanted || !rapier || botGhost || ghostsReadFor !== world || botAskedFor === world) return;
    botAskedFor = world;
    botPending = true;
    botRaces++;
    document.body.dataset.botRaces = String(botRaces);
    document.body.dataset.botGhost = 'working';
    botClient()
      .race(world.seed, config)
      .then(async ({ bytes }) => {
        if (botAskedFor !== world) return;
        botPending = false;
        botGhost = recordOf(bytes, world);
        if (bytes && botGhost) await (await storeReady).putGhost(ghostKey(world.seed, world.generatorVersion, 'bot'), bytes);
        if (botAskedFor !== world) return;
        document.body.dataset.botGhost = botGhost ? 'ready' : 'none';
        pickGhost();
        drawCar();
      })
      .catch(() => {
        // Stopped for another island, or the worker failed: no bot ghost this time.
        if (botAskedFor !== world) return;
        botPending = false;
        document.body.dataset.botGhost = 'failed';
      });
  };
  /**
   * At the finish (M5.4a): saves the race as the player's ghost if it is their best and the car was not tuned
   * (`saveVerdict`), and words the results' line about it. The ghost a next race is run against is chosen again.
   */
  const saveRace = (): void => {
    const world = shown;
    const race = sim?.state().race;
    savedLine = '';
    if (!world || !race || race.phase !== 'finished') return;
    let record: RunRecord | null = null;
    try {
      record = recording?.record() ?? null;
    } catch {
      record = null;
    }
    const today = hashHandling(config);
    const verdict = saveVerdict(race.total, { tuned: tunedRace || !record, kept: storeNow?.kept ?? false, own: ownGhost, bot: botWanted ? botGhost : null, today }, config.sim.stepsPerSecond);
    savedLine = verdict.line;
    document.body.dataset.saved = String(verdict.save);
    if (!verdict.save || !record) return;
    ownGhost = record;
    pickGhost();
    const bytes = packRun(record);
    void storeReady.then((store) => store.putGhost(ghostKey(world.seed, world.generatorVersion, 'player'), bytes));
    // A favourite of this island takes the new best as its time (M5.5).
    const total = record.total;
    writeFavourites(async (store) => {
      const raised = bestWrite(await store.listFavourites(), world.seed, world.generatorVersion, total);
      if (raised) await store.putFavourite(raised);
    });
  };
  /** The island shown, as a favourite names it. */
  const islandOf = (world: WorldResult): Island => ({ seed: world.seed, generator: world.generatorVersion, name: world.track.name });
  /** Whether the island shown is a favourite: the star on the pause and results cards is filled. */
  const starredNow = (): boolean => shown !== null && isStarred(favouriteList, islandOf(shown));
  /** The Favourites card's choices: adding the island shown while it is no favourite (M5.5c), the favourites, Back. */
  const favouriteChoices = (): CardChoice[] => cardChoices(favouriteList, shown ? islandOf(shown) : null);
  /**
   * Makes a change to the favourites after any before it, then reads them back and writes the card again if it shows
   * them (the star's label or the list), keeping the choice where it was.
   */
  const writeFavourites = (change: (store: Store) => Promise<void>): void => {
    favouriteWrites = favouriteWrites
      .then(async () => {
        const store = await storeReady;
        await change(store);
        favouriteList = await store.listFavourites();
        document.body.dataset.favourites = String(favouriteList.length);
        if (screen.name === 'paused' || screen.name === 'results' || screen.name === 'favourites') renderScreen(true);
      })
      .catch(() => {
        // A store never throws (`guardedStore`); a change that does is dropped.
      });
  };
  writeFavourites(async () => {});
  /** The star pressed (M5.5): the island shown saved as a favourite with the player's best, or taken off. */
  const starIsland = (): void => {
    const world = shown;
    if (!world) return;
    const best = ownBest(ownGhost, hashHandling(config));
    writeFavourites(async (store) => writeStar(store, starWrite(await store.listFavourites(), islandOf(world), best, dayOf(new Date()))));
  };
  /** The row a favourite was taken out of, for the choice to stay on when the card is written again. */
  let rowAfterRemove: number | null = null;
  /** A favourite taken off the list: its ✕ clicked (M5.5c), or X or Delete with it chosen. */
  const removeFavourite = (favourite: Favourite): void => {
    const at = favouriteChoices().find((c) => c.kind === 'row' && c.favourite.seed === favourite.seed);
    if (at?.kind === 'row') rowAfterRemove = at.row;
    writeFavourites((store) => store.removeFavourite(favourite.seed));
  };
  /** X or Delete on the Favourites card: the favourite chosen taken off (nothing for the add or Back). */
  const removeFavouriteAt = (index: number): void => {
    const chosen = favouriteChoices()[index];
    if (chosen?.kind === 'row') removeFavourite(chosen.favourite);
  };
  /** A favourite picked: raced at once if it is the island shown, otherwise its island is built first, then raced. */
  const raceFavourite = (favourite: Favourite): void => {
    if (shown && shown.seed === favourite.seed && shown.generatorVersion === favourite.generator) act('start');
    else act('raceSeed', favourite.seed);
  };
  /** Shows or hides the ghost (G, or X on a controller), and remembers it. */
  const toggleGhost = (): void => {
    ghostVisible = !ghostVisible;
    document.body.dataset.ghostVisible = String(ghostVisible);
    try {
      window.localStorage.setItem(GHOST_SHOWN_KEY, ghostVisible ? 'shown' : 'hidden');
    } catch {
      // Without storage the choice lasts until the page is closed.
    }
    drawCar();
  };

  /** The seed last asked for. Its world may still be on its way from the worker. */
  let wantedSeed = -1;
  /** How many islands have been asked of the worker: a restart builds none (M4.5). */
  let worldBuilds = 0;
  /**
   * Builds and shows an island. `background` (M8.7c): built behind a card that stays up (the Multiplayer card, a room's
   * lobby), with no "Raising a new island…" over it; once in, the camera circles close round its track as on the title.
   */
  const show = async (seed: number, opening: boolean, background = false): Promise<void> => {
    wantedSeed = seed;
    building = true;
    worldBuilds++;
    document.body.dataset.worldBuilds = String(worldBuilds);
    dropSim();
    ownGhost = botGhost = ghost = null;
    ghostsReadFor = null;
    ghostStatus = 'loading';
    document.body.dataset.ghost = ghostStatus;
    // The bot race of the island before is no longer wanted.
    if (botPending) botClient().cancel();
    botPending = false;
    botAskedFor = null;
    if (botWanted) document.body.dataset.botGhost = 'idle';
    loading.hidden = background;
    ref('loadingText').textContent = 'Raising a new island…';
    document.body.dataset.worldReady = 'false';
    const url = new URL(window.location.href);
    url.searchParams.set('seed', String(seed));
    // A new island comes in at its own time of day, so the address no longer names one.
    if (!opening) url.searchParams.delete('time');
    window.history.replaceState(null, '', url);
    try {
      const { result, ms } = await genClient().world(seed, config);
      // A newer island was asked for while this one was being raised: drop this one.
      if (wantedSeed !== seed) return;
      building = false;
      {
        const { line, profile } = result.track.candidates[result.track.winnerIndex]!;
        const { cross, width, tunnels } = result.road;
        // In front of a portal as far as the chase camera stands behind the car.
        roomAt = tunnels.spans.length > 0 ? tunnelRooms(line, profile.height, cross, width, tunnels.spans, tunnels, config, farthestBack(config.camera.chase) + 2) : undefined;
      }
      view.load(result, roomAt);
      report = result.report;
      shown = result;
      void loadGhost(result);
      // Only the page's first island honours the address's time; then the time set (M6.6b), or the island's own.
      bearing = result.sky.bearing;
      seedHour = result.sky.hour;
      const fromAddress = opening ? askedTime : null;
      setTime(timeFor(fromAddress, settings, seedHour));
      // The address names the time set, so a link shares it.
      if (fromAddress === null) addressTime(settings.time === null ? null : hour);

      const winner = result.track.candidates[result.track.winnerIndex]!;
      driven = false;
      // The chase camera, until the simulation is built: behind the car's start pose.
      waitingView = chaseStart({ ...startPose(result, config), velocity: { x: 0, y: 0, z: 0 } }, groundAt, chaseFor(config.camera.chase, settings), roomAt);
      flight = createFlyPath(winner.line, winner.profile.height, groundAt, fly);
      frameIsland(result);

      // Only the page's first island honours the address's choice of place; a new island starts from its start line.
      const point = opening ? lookAtPoint(at, groundAt) : null;
      const spot =
        point ??
        (opening
          ? (lookAtSpot(look, result.report, groundAt) ??
            lookAtTrack(look, winner.line, winner.sections, groundAt) ??
            lookAtBridge(look, winner.line, result.road.bridges.spans, result.crossing?.sample ?? null, groundAt) ??
            lookAtTunnel(look, winner.line, winner.profile.height, result.road.tunnels.spans) ??
            lookAtRoad(look, winner.line, winner.profile.height, result.mountains, groundAt) ??
            (look === 'sun' ? lookAtSun(winner.line.x[0]!, winner.line.z[0]!, winner.profile.height[0]!) : null) ??
            (look === 'car' ? lookAtCar(startPose(result, config)) : null))
          : null);
      lookingAtCar = opening && look === 'car';
      if (spot) {
        orbit = spot;
        mode = 'orbit';
      }
      distance = opening && Number.isFinite(startLap) ? (((startLap % 1) + 1) % 1) * flight.length : 0;
      document.body.dataset.worldLook = point ? 'point' : spot ? look : 'island';

      aimCamera();
      view.render();
      dirty = false;
      renderControls();
      ref('name').textContent = result.track.name;
      ref('code').textContent = `Seed ${result.seed} · ${formatSeedCode(result.seed, result.generatorVersion)}`;
      ref('character').textContent = shortCharacter(result.track.character);
      ref('scenery').textContent = shortScenery(result.decor.woods, result.clouds.cover);
      document.title = `${result.track.name} · ${GAME_NAME}`;
      document.body.dataset.worldSeed = String(result.seed);
      // The generator that built it (M6.8), for the browser tests.
      document.body.dataset.worldVersion = String(result.generatorVersion);
      document.body.dataset.worldMs = ms.toFixed(0);
      loading.hidden = true;
      // A new island comes in on the title card (M4.4); behind a card that stayed up, the camera circles close round its track.
      if (screen.name === 'loading') act('loaded');
      else if (background) frameTrack(result);
      document.body.dataset.worldReady = 'true';
      await buildSim(result);
      // In a room (M8.7c): the room is told once its island is built, and the lobby names it.
      if (shown === result && wantedSeed === seed) islandIn();
    } catch (error) {
      if (wantedSeed === seed) building = false;
      if (wantedSeed === seed) ref('loadingText').textContent = error instanceof Error ? error.message : String(error);
    }
  };

  // Picking a random seed is app code, not generation, so Math.random is fine here.
  const randomSeed = (): number => 1 + Math.floor(Math.random() * 99999);

  const slider = ref<HTMLInputElement>('slider');
  slider.min = String(earliest * 60);
  slider.max = String(latest * 60);
  /** Writes the time of day chosen into the address as `time=`, or takes it out (null: the seed's own), so the address shares it (M4.5). */
  const addressTime = (chosen: number | null): void => {
    const url = new URL(window.location.href);
    if (chosen === null) url.searchParams.delete('time');
    else url.searchParams.set('time', formatClock(chosen));
    window.history.replaceState(null, '', url);
  };
  // The time of day in periods (Tane, M6.6c), the player's setting kept for every island: the button steps round them.
  ref('period').addEventListener('click', () => changeSettings({ ...settings, time: nextPeriod(settings.time) }));
  // The exact time, for us in developer mode: this visit and the address only, not kept.
  slider.hidden = !dev;
  ref('seedTime').hidden = !dev;
  slider.addEventListener('input', () => {
    setTime(Number(slider.value) / 60);
    addressTime(hour);
  });
  ref('seedTime').addEventListener('click', () => {
    slider.blur();
    setTime(seedHour);
    addressTime(null);
  });
  // A seed or share code typed on the title card (M4.5): opened if it reads as a seed of this generator, or why not said under it.
  const seedInput = ref<HTMLInputElement>('seedInput');
  const seedProblem = ref('seedProblem');
  ref('seedForm').addEventListener('submit', (event) => {
    event.preventDefault();
    const problem = seedInputProblem(seedInput.value, GENERATOR_VERSION);
    seedProblem.textContent = problem ?? '';
    seedProblem.hidden = problem === null;
    const parsed = parseSeedInput(seedInput.value);
    if (problem !== null || !parsed) return;
    seedInput.value = '';
    seedInput.blur();
    // In the host's lobby (M8.7c) the seed typed is the room's island.
    if (screen.name === 'lobby') {
      setRoomIsland(parsed.seed);
      setChoice(choice);
    } else act('enterSeed', parsed.seed);
  });
  // Esc in the box goes back to the choices, as the other keys there are the box's own.
  seedInput.addEventListener('keydown', (event) => {
    if (event.key !== 'Escape') return;
    event.preventDefault();
    setChoice(choice);
  });
  ref('play').addEventListener('click', () => setPlaying(!playing));
  ref('toggle').addEventListener('click', () => setMode(nextCamera(mode)));
  // A button gives up the focus once clicked, so the keys go back to the car (which ignores them while a button has it).
  root.addEventListener('click', (event) => {
    if (event.target instanceof HTMLButtonElement) event.target.blur();
  });
  ref('new').addEventListener('click', () => act('newTrack'));
  ref('quality').addEventListener('click', () => changeSettings({ ...settings, quality: quality === 'high' ? 'low' : 'high' }));
  window.addEventListener('keydown', (event) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    // The time slider takes its own arrow keys.
    if (event.target instanceof HTMLInputElement) return;
    const key = event.key.toLowerCase();
    // A key held in the lobby (M8.7c) steps once: each step is a message to the room, which cuts off a game sending
    // over 40 a second.
    if (event.repeat && screen.name === 'lobby' && (key === 'enter' || key === 'arrowleft' || key === 'arrowright' || key === 'c')) {
      event.preventDefault();
      return;
    }
    // The menu cards and the pause (M4.4): Esc goes back, up and down choose, Enter picks; on the Favourites card X or
    // Delete removes the favourite chosen (M5.5b).
    const count = choiceCount();
    if (key === 'escape') {
      const back = backMove(screen);
      if (back) act(back);
      event.preventDefault();
      return;
    }
    if (screen.name === 'favourites' && (key === 'x' || key === 'delete')) {
      removeFavouriteAt(choice);
      event.preventDefault();
      return;
    }
    if ((screen.name === 'settings' || screen.name === 'raceSetup' || screen.name === 'lobby') && (key === 'arrowleft' || key === 'arrowright')) {
      stepSetting(key === 'arrowleft' ? -1 : 1);
      event.preventDefault();
      return;
    }
    // Watching an online race (M8.7d): left and right watch another kart.
    if (screen.name === 'watching' && (key === 'arrowleft' || key === 'arrowright')) {
      switchWatch(key === 'arrowleft' ? -1 : 1);
      event.preventDefault();
      return;
    }
    // C copies the room's link in its lobby (M8.7c).
    if (key === 'c' && screen.name === 'lobby') {
      copyLink();
      event.preventDefault();
      return;
    }
    if (count > 0 && (key === 'arrowup' || key === 'arrowdown')) {
      moveChoice(key === 'arrowup' ? -1 : 1);
      event.preventDefault();
      return;
    }
    if (count > 0 && key === 'enter') {
      // A choice with the focus is pressed by Enter itself; otherwise Enter picks the choice shown as chosen.
      if (!choiceButtons().includes(document.activeElement as HTMLButtonElement)) {
        pickChoice();
        event.preventDefault();
      }
      return;
    }
    if (key === 'g' && screen.name === 'race' && !screen.racers) toggleGhost();
    else if (key === ' ' && mode === 'fly') setPlaying(!playing);
    else if (key === 'c') {
      if (cameraFree(screen)) setMode(nextCamera(mode));
    } else if (key === 'n') act('newTrack');
    else if (key === 't' && panel && !againstRacers(screen) && !inRoom(screen)) panel.toggle();
    else if (key === 'm') changeSettings({ ...settings, muted: !settings.muted });
    else if (key === 'q') changeSettings({ ...settings, quality: quality === 'high' ? 'low' : 'high' });
    // The address already holds the seed being shown, so the lab opens on it.
    else if (key === 'l' && dev) window.location.assign(switchAddress(window.location.href, 'lab'));
    else if (key === 'f' && dev) {
      readout.hidden = !readout.hidden;
      if (!readout.hidden) renderReadout();
    } else if (key === 'arrowup' && mode === 'fly') speed = Math.min(fly.speedRange[1], speed * 1.25);
    else if (key === 'arrowdown' && mode === 'fly') speed = Math.max(fly.speedRange[0], speed / 1.25);
    else return;
    event.preventDefault();
    // A button that still has focus would otherwise act on the same key press.
    if (document.activeElement instanceof HTMLButtonElement) document.activeElement.blur();
  });

  /**
   * The choice on the menu card shown as chosen, which Enter and the controller's A pick. On the Favourites card it
   * counts every favourite, then Back, though only 8 rows are drawn at once.
   */
  let choice = 0;
  /**
   * The choices on the card in the middle, in order: its buttons, and the boxes typed in (M8.7c: your name, a room's
   * code). A favourite's ✕, a setting's ◀ ▶ and a box's own button are clicked, never chosen.
   */
  const choiceButtons = (): HTMLElement[] => [
    ...ref('menuChoices').querySelectorAll<HTMLElement>('button:not(.world-favourite-remove):not(.world-setting-step):not(.world-typed-go), input[data-choice]'),
  ];
  /** The room as the lobby shows it (M8.7c): the room as last heard and your slot, once welcomed. */
  const lobbyRoom = (): LobbyRoom | null => {
    const view = room?.view() ?? null;
    const slot = room?.slot() ?? null;
    return view && slot !== null ? { view, slot } : null;
  };
  /** How many choices the card in the middle has: none while it is hidden. */
  const choiceCount = (): number => {
    if (screen.name === 'favourites') return favouriteChoices().length;
    if (screen.name === 'settings') return settingRows(settings).length;
    const rows = cardRows(screen, settings, lobbyRoom());
    if (rows) return rows.length;
    if (screen.name === 'controls') return 1;
    return menuFor(screen, starredNow(), menuOptions).length;
  };
  /** Picks the choice shown as chosen. */
  /** The choice on a card moved up (-1) or down (1). */
  const moveChoice = (by: -1 | 1): void => {
    setChoice(choiceAfter(choice, choiceCount(), by));
  };
  const pickChoice = (): void => {
    if (screen.name === 'settings') {
      const row = settingRows(settings)[choice];
      if (row) pickSettingRow(row.row);
      return;
    }
    if (screen.name === 'controls') {
      act('back');
      return;
    }
    const rows = cardRows(screen, settings, lobbyRoom());
    if (rows) {
      const row = rows[choice];
      if (row) pickRow(row, choice);
      return;
    }
    if (screen.name !== 'favourites') {
      const picked = menuFor(screen, starredNow(), menuOptions)[choice];
      if (picked) act(picked.move);
      return;
    }
    pickFavouriteChoice(favouriteChoices()[choice]);
  };
  /**
   * A row of a card that lists its own picked: a setting stepped on, a move made; online (M8.7c) a box typed in taken
   * up (a code already typed joins its room), the host's Island row a new island and the Racers and Skill rows a step on,
   * Host a room, Join, Start race.
   */
  const pickRow = (row: SingleRow, index: number): void => {
    if (row.typed === 'code' && codeDraft.trim() !== '') joinByCode(codeDraft);
    else if (row.typed) typedBox(index)?.focus();
    else if (row.room === 'island') setRoomIsland(randomSeed());
    else if (row.room) stepRoomSetting(row.room, 1);
    else if (row.setting) changeSettings(changeSetting(settings, row.setting, 1));
    else if (row.move === 'host') hostRoom();
    else if (row.move === 'join' && screen.name === 'yourName') joinRoom(screen.code);
    else if (row.move === 'startOnline') startOnlineRace();
    else if (row.move) act(row.move);
  };
  /** The box typed in on the row at `index` of the card shown, if it has one. */
  const typedBox = (index: number): HTMLInputElement | null => {
    const chosen = choiceButtons()[index];
    return chosen instanceof HTMLInputElement ? chosen : null;
  };
  /** A choice of the Favourites card picked: the island shown added, a favourite raced, or back to the title. */
  const pickFavouriteChoice = (picked: CardChoice | undefined): void => {
    if (picked?.kind === 'add') starIsland();
    else if (picked?.kind === 'row') raceFavourite(picked.favourite);
    else if (picked?.kind === 'back') act('quit');
  };
  /** The choice at `index` shown as chosen, and given the focus unless `focus` is false (M8.7c: a box typed in keeps it). */
  const setChoice = (index: number, focus = true): void => {
    choice = index;
    if (screen.name === 'favourites') {
      renderFavouriteChoices();
      return;
    }
    const buttons = choiceButtons();
    markChosen(buttons, buttons[index]);
    if (focus) buttons[index]?.focus();
  };
  /** One choice shown as chosen; a box typed in shows it on its whole row (M8.7c). */
  const markChosen = (choices: readonly HTMLElement[], chosen: HTMLElement | undefined): void => {
    for (const element of choices) {
      element.classList.toggle('chosen', element === chosen);
      element.closest('.world-typed')?.classList.toggle('chosen', element === chosen);
    }
  };
  /** A line of text on the menu card. */
  const line = (text: string, className = '', testId = ''): HTMLElement => {
    const p = document.createElement('p');
    p.textContent = text;
    if (className) p.className = className;
    if (testId) p.dataset.testid = testId;
    return p;
  };
  /** A button on the card in the middle that picks the choice at `index` (`choice`) when clicked. */
  const choiceButton = (index: number, pick: () => void, testId = 'menu-choice'): HTMLButtonElement => {
    const button = document.createElement('button');
    button.type = 'button';
    button.dataset.testid = testId;
    button.addEventListener('click', pick);
    button.addEventListener('focus', () => {
      choice = index;
      markChosen(choiceButtons(), button);
    });
    return button;
  };
  /**
   * The Favourites card's choices (M5.5b, M5.5c): adding the island shown while it is no favourite; up to 8 favourites,
   * the newest first, the window of rows moving with the choice, each with a ✕ to click that removes it; how many there
   * are when they do not all fit; the note on islands of generator v0; then Back, and the card's keys.
   */
  const renderFavouriteChoices = (): void => {
    const all = favouriteChoices();
    const rowCount = all.filter((c) => c.kind === 'row').length;
    const chosen = all[choice];
    const { from, to } = rowWindow(rowCount, chosen?.kind === 'row' ? chosen.row : rowCount, FAVOURITE_ROWS, rowsFrom);
    rowsFrom = from;
    /** The button of each choice drawn, by its place among the choices. */
    const drawn = new Map<number, HTMLButtonElement>();
    const parts: HTMLElement[] = [];
    const rows = document.createElement('div');
    rows.className = 'world-favourites';
    all.forEach((option, index) => {
      if (option.kind === 'add') {
        const add = choiceButton(index, () => pickFavouriteChoice(option), 'favourite-add');
        add.textContent = `☆ Add ${option.island.name}`;
        parts.push(add);
        drawn.set(index, add);
      } else if (option.kind === 'row' && option.row >= from && option.row < to) {
        const favourite = option.favourite;
        const row = favouriteRow(favourite, config.sim.stepsPerSecond);
        const button = choiceButton(index, () => pickFavouriteChoice(option), 'favourite-row');
        button.className = 'world-favourite';
        for (const [text, part] of [[row.name, 'name'], [row.code, 'code'], [row.best, 'best'], [row.date, 'date']] as const) {
          const span = document.createElement('span');
          span.className = `world-favourite-${part}`;
          span.textContent = text;
          button.append(span);
        }
        // Clicked, never chosen with the keys (X and Delete do that): out of the Tab order.
        const remove = document.createElement('button');
        remove.type = 'button';
        remove.className = 'world-favourite-remove';
        remove.dataset.testid = 'favourite-remove';
        remove.textContent = '✕';
        remove.title = 'Remove';
        remove.setAttribute('aria-label', `Remove ${favourite.name}`);
        remove.tabIndex = -1;
        remove.addEventListener('click', () => removeFavourite(favourite));
        const holder = document.createElement('div');
        holder.className = 'world-favourite-row';
        holder.append(button, remove);
        rows.append(holder);
        drawn.set(index, button);
      }
    });
    if (rowCount > 0) parts.push(rows);
    if (rowCount > FAVOURITE_ROWS) parts.push(line(`${from + 1} to ${to} of ${rowCount}`, 'world-menu-quiet world-favourites-more', 'favourites-more'));
    const note = versionNote(favouriteList);
    if (note) parts.push(line(note, 'world-menu-quiet world-favourites-note', 'favourites-note'));
    const backIndex = all.length - 1;
    const back = choiceButton(backIndex, () => act('quit'));
    back.textContent = 'Back';
    parts.push(back);
    drawn.set(backIndex, back);
    // The corner card, with the page's hints, stands aside for this card, so its keys are said here.
    const keys = rowCount > 0 ? 'Enter races · ✕, X or Delete removes · Esc goes back' : all[0]?.kind === 'add' ? 'Enter adds · Esc goes back' : 'Esc goes back';
    parts.push(line(keys, 'world-menu-quiet world-favourites-keys', 'favourites-keys'));
    ref('menuChoices').replaceChildren(...parts);
    const focused = drawn.get(choice) ?? back;
    choiceButtons().forEach((button) => button.classList.toggle('chosen', button === focused));
    focused.focus();
  };
  /**
   * The settings changed (M6.6b): kept, and what changed applied at once (the quality drawn again, the sound's volumes
   * and mute, the time of day, the camera's distance on the next frame); the settings card written again if shown.
   */
  function changeSettings(next: Settings): void {
    const before = settings;
    settings = next;
    writeSettings(storage, settings);
    if (next.quality !== before.quality) setQuality(next.quality);
    if (next.muted !== before.muted || next.music !== before.music || next.effects !== before.effects) {
      applySound();
      showSound();
    }
    // The effects' volume heard as it is changed: the lap's chime once.
    if (next.effects !== before.effects) sound.cue('lap');
    if (next.time !== before.time && shown) {
      setTime(periodHour(next.time) ?? seedHour);
      addressTime(next.time === null ? null : hour);
      renderControls();
    }
    if (screen.name === 'settings' || screen.name === 'raceSetup') renderScreen(true);
  }
  /** Left (-1) or right (1) on the settings card: the setting chosen changed. */
  const stepSetting = (step: 1 | -1): void => {
    const rows = cardRows(screen, settings, lobbyRoom());
    if (rows) {
      const row = rows[choice];
      if (row?.setting) changeSettings(changeSetting(settings, row.setting, step));
      // The host's lobby (M8.7c): the room's island, racers or skill.
      else if (row?.room) stepRoomSetting(row.room, step);
      return;
    }
    const row = settingRows(settings)[choice];
    if (row?.changes) changeSettings(changeSetting(settings, row.row, step));
  };
  /** A row of the settings card picked (Enter, A or a click): a setting stepped on, the controls card, or back. */
  const pickSettingRow = (row: SettingRow): void => {
    if (row === 'controls') act('controls');
    else if (row === 'back') act('back');
    else changeSettings(changeSetting(settings, row, 1));
  };
  /** ◀ or ▶ beside a setting's row, to click: a step of the setting (`change`), with the choice moved onto its row. */
  const settingStep = (index: number, label: string, by: 1 | -1, change: (by: 1 | -1) => void): HTMLButtonElement => {
    const arrow = document.createElement('button');
    arrow.type = 'button';
    arrow.className = 'world-setting-step';
    arrow.dataset.testid = by < 0 ? 'setting-less' : 'setting-more';
    arrow.textContent = by < 0 ? '◀' : '▶';
    // Clicked, never chosen with the keys (left and right do that): out of the Tab order.
    arrow.tabIndex = -1;
    arrow.setAttribute('aria-label', `${by < 0 ? 'Less' : 'More'} ${label}`);
    arrow.addEventListener('click', () => {
      choice = index;
      change(by);
    });
    return arrow;
  };
  /** ◀ or ▶ beside a row of the player's own settings. */
  const ownStep = (index: number, row: SettingRow, label: string, by: 1 | -1): HTMLButtonElement =>
    settingStep(index, label, by, (step) => changeSettings(changeSetting(settings, row, step)));
  /**
   * The rows of the Single player card (M7.5a; since M7.7a its three modes, each larger with what it is under it, and
   * Back) or the Race card (M7.7a: the Racers and Skill settings with their values and ◀ ▶ to click, Start, Back); then
   * the card's keys. Online (M8.7c) the same for the Multiplayer card, the name card and the lobby: a box to type in on
   * its row (your name, a room's code), and the host's Island, Racers and Skill rows as settings with ◀ ▶.
   */
  const renderCardRows = (rows: readonly SingleRow[], keys: string): HTMLElement[] => {
    const list = document.createElement('div');
    list.className = 'world-settings world-single';
    rows.forEach((row, index) => {
      if (row.typed) {
        list.append(typedRow(row, index));
        return;
      }
      const setting = row.setting !== null || row.room !== undefined;
      const button = choiceButton(
        index,
        () => {
          choice = index;
          pickChoice();
        },
        row.room ? 'room-row' : row.setting ? 'single-setting' : 'menu-choice',
      );
      button.className = setting ? 'world-setting' : row.mode ? 'world-single-choice world-single-mode' : 'world-single-choice';
      const label = document.createElement('span');
      label.className = 'world-setting-label';
      label.textContent = row.label;
      button.append(label);
      if (row.note) {
        const note = document.createElement('span');
        note.className = setting ? 'world-setting-value' : 'world-single-note';
        if (setting) note.dataset.testid = row.room ? 'room-row-value' : 'setting-value';
        note.textContent = row.note;
        button.append(note);
      }
      if (!setting) {
        list.append(button);
        return;
      }
      const holder = document.createElement('div');
      holder.className = 'world-setting-row';
      const step = (by: 1 | -1): HTMLButtonElement =>
        row.room ? settingStep(index, row.label, by, (s) => stepRoomSetting(row.room!, s)) : ownStep(index, row.setting!, row.label, by);
      holder.append(step(-1), button, step(1));
      list.append(holder);
    });
    return [list, line(keys, 'world-menu-quiet world-settings-keys', 'single-keys')];
  };
  /**
   * A row with a box to type in (M8.7c): your name, kept as it is typed (Enter, or leaving the box), or a room's code
   * with a Join button to click; Enter in it joins the room. Up and down leave the box for the row above or below; Esc
   * only cancels the typing (the box as it was), and a second Esc goes back as on any card.
   */
  const typedRow = (row: SingleRow, index: number): HTMLElement => {
    const holder = document.createElement('div');
    holder.className = 'world-typed-row';
    const box = document.createElement('label');
    box.className = 'world-typed';
    box.dataset.testid = `${row.typed}-row`;
    const label = document.createElement('span');
    label.className = 'world-setting-label';
    label.textContent = row.label;
    const input = document.createElement('input');
    input.type = 'text';
    input.dataset.choice = '';
    input.dataset.testid = `${row.typed}-input`;
    input.autocomplete = 'off';
    input.spellcheck = false;
    const name = row.typed === 'name';
    input.value = name ? playerName() : codeDraft;
    input.maxLength = name ? config.online.nameMax : 12;
    input.placeholder = name ? 'Type it' : 'Code';
    input.setAttribute('aria-label', name ? 'Your name' : 'The room’s code');
    if (!name) input.classList.add('world-typed-code');
    /** The box as it was when it was last taken up: Esc puts it back. */
    let before = input.value;
    input.addEventListener('focus', () => {
      before = input.value;
      choice = index;
      markChosen(choiceButtons(), input);
    });
    if (name) input.addEventListener('change', () => keepName(input));
    else input.addEventListener('input', () => (codeDraft = input.value));
    input.addEventListener('keydown', (event) => {
      const key = event.key;
      if (key === 'Escape') {
        event.preventDefault();
        input.value = before;
        if (!name) codeDraft = before;
        input.blur();
        markChosen(choiceButtons(), input);
      } else if (key === 'ArrowUp' || key === 'ArrowDown') {
        event.preventDefault();
        if (name) keepName(input);
        moveChoice(key === 'ArrowUp' ? -1 : 1);
      } else if (key === 'Enter') {
        event.preventDefault();
        if (!name) joinByCode(input.value);
        else {
          keepName(input);
          // On the card a room's link opened, the name is all it waits for.
          if (screen.name === 'yourName') joinRoom(screen.code);
          else setChoice(choiceAfter(index, choiceCount(), 1));
        }
      }
    });
    box.append(label, input);
    holder.append(box);
    if (!name) {
      const go = document.createElement('button');
      go.type = 'button';
      go.className = 'world-typed-go';
      go.dataset.testid = 'code-go';
      go.textContent = 'Join';
      // Clicked, never chosen with the keys (Enter in the box joins): out of the Tab order.
      go.tabIndex = -1;
      go.addEventListener('click', () => joinByCode(input.value));
      holder.append(go);
    }
    return holder;
  };
  /** Your name as typed, kept (cleaned as the server would) for every visit after; this visit's `name=` no longer counts. */
  const keepName = (input: HTMLInputElement): void => {
    visitName = null;
    const next = setName(settings, input.value);
    if (next.name !== settings.name) changeSettings(next);
    input.value = next.name;
  };
  /** The settings card's rows (M6.6b): each setting with its value and ◀ ▶ to click, then Controls and Back, then its keys. */
  const renderSettingRows = (): HTMLElement[] => {
    const parts: HTMLElement[] = [];
    const list = document.createElement('div');
    list.className = 'world-settings';
    settingRows(settings).forEach((row, index) => {
      const button = choiceButton(
        index,
        () => {
          choice = index;
          pickSettingRow(row.row);
        },
        'settings-row',
      );
      button.className = 'world-setting';
      const label = document.createElement('span');
      label.className = 'world-setting-label';
      label.textContent = row.label;
      button.append(label);
      if (!row.changes) {
        list.append(button);
        return;
      }
      const value = document.createElement('span');
      value.className = 'world-setting-value';
      value.dataset.testid = 'setting-value';
      value.textContent = row.value;
      button.append(value);
      const holder = document.createElement('div');
      holder.className = 'world-setting-row';
      holder.append(ownStep(index, row.row, row.label, -1), button, ownStep(index, row.row, row.label, 1));
      list.append(holder);
    });
    parts.push(list);
    parts.push(line(storage ? 'Kept in this browser' : 'Kept until the page is closed', 'world-menu-quiet world-settings-kept', 'settings-kept'));
    parts.push(line(SETTINGS_KEYS, 'world-menu-quiet world-settings-keys', 'settings-keys'));
    return parts;
  };
  /** The controls card (M6.6b): every control by key and by button, then Back. */
  const renderControlsCard = (): void => {
    const table = document.createElement('div');
    table.className = 'world-controls-list';
    const cell = (text: string, className: string): HTMLSpanElement => {
      const span = document.createElement('span');
      span.className = className;
      span.textContent = text;
      return span;
    };
    const head = document.createElement('p');
    head.className = 'world-controls-row world-controls-head';
    head.append(cell('', 'world-controls-action'), cell('Keyboard', 'world-controls-keys'), cell('Controller', 'world-controls-pad'));
    table.append(head);
    for (const control of controlsFor(dev)) {
      const row = document.createElement('p');
      row.className = 'world-controls-row';
      row.dataset.testid = 'controls-row';
      row.append(cell(control.action, 'world-controls-action'), cell(control.keys, 'world-controls-keys'), cell(control.pad || '–', 'world-controls-pad'));
      table.append(row);
    }
    ref('menuBody').replaceChildren(table);
    const back = choiceButton(0, () => act('back'));
    back.textContent = 'Back';
    ref('menuChoices').replaceChildren(back, line('Esc goes back', 'world-menu-quiet world-settings-keys', 'controls-keys'));
    setChoice(0);
  };
  /**
   * Writes the card in the middle for the screen the page is on, or hides it while the car is driven (Tane, M4.0).
   *
   * @param keepChoice keep the choice where it is (the star pressed, a favourite removed) rather than on the first
   */
  const renderScreen = (keepChoice = false): void => {
    document.body.dataset.screen = screen.name;
    const menu = menuFor(screen, starredNow(), menuOptions);
    const favourites = screen.name === 'favourites';
    const online = onlineCard(screen);
    const ownCard = screen.name === 'settings' || screen.name === 'controls' || screen.name === 'single' || screen.name === 'raceSetup' || online;
    ref('menu').hidden = menu.length === 0 && !favourites && !ownCard;
    ref('menu').classList.toggle('world-menu-wide', favourites || screen.name === 'controls');
    // On the title, the Favourites card and the settings the card in the middle says it all, so the corner card stands aside.
    ref('titleCard').hidden = screen.name === 'title' || favourites || ownCard;
    // A seed or share code is typed on the title, and in the host's lobby for the room's island (M8.7c); what was wrong
    // with the last one goes with it. A box being typed in is left as it is while the lobby is written again.
    const seedBox = screen.name === 'title' || (screen.name === 'lobby' && room?.host() === true);
    const typing = document.activeElement === seedInput;
    ref('seedForm').hidden = !seedBox;
    if (!typing) seedProblem.hidden = true;
    // Why a room could not be made, joined or kept, on the Multiplayer card (M8.7c).
    const problemShown = onlineProblemText !== '' && (screen.name === 'multiplayer' || screen.name === 'yourName');
    ref('onlineProblem').hidden = !problemShown;
    ref('onlineProblem').textContent = problemShown ? onlineProblemText : '';
    renderGhostNote();
    if (online) {
      renderOnlineCard(keepChoice, typing);
      return;
    }
    if (favourites) {
      ref('menuHeading').textContent = 'Favourites';
      ref('menuBody').replaceChildren(
        ...(favouriteList.length === 0 ? [line('No favourites yet. Add this island, or star one on the pause or results card.', 'world-menu-quiet', 'favourites-empty')] : []),
      );
      if (!keepChoice) rowsFrom = 0;
      const all = favouriteChoices();
      let index = keepChoice ? Math.min(choice, Math.max(0, all.length - 2)) : 0;
      // A favourite taken out: the choice stays on the list, on the row that took its place or the last, even when the
      // island shown's add comes back above it.
      if (keepChoice && rowAfterRemove !== null) {
        const rows = all.filter((c) => c.kind === 'row');
        const target = rows[Math.min(rowAfterRemove, rows.length - 1)];
        index = target ? all.indexOf(target) : 0;
      }
      rowAfterRemove = null;
      setChoice(index);
      return;
    }
    if (screen.name === 'settings') {
      ref('menuHeading').textContent = 'Settings';
      ref('menuBody').replaceChildren();
      ref('menuChoices').replaceChildren(...renderSettingRows());
      setChoice(keepChoice ? Math.min(choice, settingRows(settings).length - 1) : 0);
      return;
    }
    if (screen.name === 'controls') {
      ref('menuHeading').textContent = 'Controls';
      renderControlsCard();
      return;
    }
    const rows = cardRows(screen, settings);
    if (rows) {
      ref('menuHeading').textContent = screen.name === 'raceSetup' ? 'Race' : 'Single player';
      ref('menuBody').replaceChildren(line(shown?.track.name ?? GAME_NAME, 'world-menu-quiet', 'menu-name'));
      ref('menuChoices').replaceChildren(...renderCardRows(rows, screen.name === 'raceSetup' ? RACE_SETUP_KEYS : SINGLE_KEYS));
      setChoice(keepChoice ? Math.min(choice, rows.length - 1) : firstChoice(screen));
      return;
    }
    if (menu.length === 0) return;
    const name = shown?.track.name ?? GAME_NAME;
    const code = ref('code').textContent ?? '';
    const body: HTMLElement[] = [];
    if (screen.name === 'title') {
      ref('menuHeading').textContent = name;
      body.push(line(code, '', 'menu-code'), line(ref('character').textContent ?? '', 'world-menu-quiet'));
    } else if (screen.name === 'paused') {
      ref('menuHeading').textContent = 'Paused';
      body.push(line(name, 'world-menu-quiet'));
    } else if (screen.name === 'leaveRoom') {
      // Esc in the lobby asks first (M8.7a), Stay chosen.
      ref('menuHeading').textContent = 'Leave room?';
      body.push(line(roomCode ? `Room ${roomCode}` : '', 'world-menu-quiet', 'menu-name'));
    } else if (screen.name === 'onlineMenu') {
      // Esc in an online race (M8.7a): the race goes on underneath. M8.7d draws the race itself.
      ref('menuHeading').textContent = roomCode ? `Room ${roomCode}` : 'Online';
      body.push(line(name, 'world-menu-quiet', 'menu-name'));
    } else if (screen.name === 'onlineResults') {
      // The online results (M8.7d): every kart in its place, filling in as they cross the line, then the server's.
      ref('menuHeading').textContent = 'Results';
      body.push(line(roomCode ? `${name} · Room ${roomCode}` : name, 'world-menu-quiet', 'menu-name'));
      const list = document.createElement('div');
      list.className = 'world-results world-results-online';
      list.dataset.ref = 'onlineStandings';
      list.dataset.testid = 'results-standings';
      body.push(list);
      const note = line('', 'world-menu-quiet world-menu-saved', 'results-note');
      note.dataset.ref = 'resultsNote';
      body.push(note);
      onlineStandingsShown = '';
    } else {
      // The results say which island this was, with the code to share it by (M4.5).
      ref('menuHeading').textContent = 'Finished';
      body.push(line(name, 'world-menu-quiet', 'menu-name'), line(code, 'world-menu-quiet', 'menu-code'));
      const race = sim?.state().race;
      if (race && field) {
        // A race against the racers (M7.5b): everyone in finishing order, filling in as they cross the line.
        const list = document.createElement('div');
        list.className = 'world-results';
        list.dataset.ref = 'standings';
        list.dataset.testid = 'results-standings';
        standingsShown = '';
        body.push(list);
      } else if (race) {
        const card = raceCard(race, tuned.sim.race, tuned.sim.stepsPerSecond);
        body.push(line(card.time, 'world-menu-total', 'menu-total'));
        card.laps.forEach((lap, i) => {
          const row = line('', `world-menu-lap${lap.best ? ' world-race-accent' : ''}`, 'menu-lap');
          const label = document.createElement('span');
          label.textContent = `Lap ${i + 1}`;
          const time = document.createElement('span');
          time.textContent = lap.time;
          row.append(label, time);
          body.push(row);
        });
      }
      // Whether the race was saved as the player's best, and why not (M5.4a).
      if (savedLine) body.push(line(savedLine, 'world-menu-quiet world-menu-saved', 'menu-saved'));
    }
    ref('menuBody').replaceChildren(...body);
    if (screen.name === 'results' && field) renderStandings();
    if (screen.name === 'onlineResults') renderOnlineStandings();
    ref('menuChoices').replaceChildren(
      ...menu.map((option, i) => {
        const button = choiceButton(i, () => act(option.move));
        button.textContent = option.label;
        return button;
      }),
    );
    setChoice(keepChoice ? Math.min(choice, menu.length - 1) : 0);
  };

  // ---------------------------------------------------------------- Online (M8.7c): the Multiplayer card and the lobby

  /** How many rows the online card had when last written: a card that grew (the room's first news) starts on its first choice. */
  let onlineRowsShown = -1;
  /**
   * The online cards that list their own rows (M8.7c): the Multiplayer card (your name, Host a room, Join a room by its
   * code), the name card a room's link opens, and the lobby (`lobbyBody`).
   */
  const renderOnlineCard = (keepChoice: boolean, typing: boolean): void => {
    const island = shown?.track.name ?? GAME_NAME;
    const lobby = lobbyRoom();
    const rows = cardRows(screen, settings, lobby) ?? [];
    let keys = MULTIPLAYER_KEYS;
    if (screen.name === 'multiplayer') {
      ref('menuHeading').textContent = 'Multiplayer';
      ref('menuBody').replaceChildren(line(island, 'world-menu-quiet', 'menu-name'));
    } else if (screen.name === 'yourName') {
      ref('menuHeading').textContent = `Room ${screen.code}`;
      ref('menuBody').replaceChildren(line('Your name, as the others in the room will see it', 'world-menu-quiet'));
      keys = NAME_KEYS;
    } else {
      ref('menuHeading').textContent = roomCode ? `Room ${roomCode}` : 'Room';
      ref('menuBody').replaceChildren(...lobbyBody(lobby));
      keys = lobby && room?.host() ? HOST_KEYS : GUEST_KEYS;
    }
    // The host's Island row says the island by its name once it is known.
    const named = rows.map((row) => (row.room === 'island' && lobby ? { ...row, note: islandLine(lobby.view.settings, islandName(lobby.view.settings.seed)) } : row));
    ref('menuChoices').replaceChildren(...renderCardRows(named, keys));
    const same = keepChoice && rows.length === onlineRowsShown;
    onlineRowsShown = rows.length;
    const retry = screen.name === 'multiplayer' && joinAgain ? rows.findIndex((row) => row.typed === 'code') : -1;
    joinAgain = false;
    const first = retry >= 0 ? retry : firstChoice(screen, { ...settings, name: playerName() }, lobby);
    setChoice(same ? Math.min(choice, rows.length - 1) : first, !typing);
  };
  /**
   * The lobby's lines over its rows (M8.7c): while the link opens, what it is doing; then the room's link with whether
   * it was copied, what the room is doing when not in its lobby, the players (each with their slot's colour, the host and
   * you marked, and how far they are), and to everyone but the host the room's island, racers and skill and who they wait for.
   */
  const lobbyBody = (lobby: LobbyRoom | null): HTMLElement[] => {
    const joining = joiningLine(roomCode, room?.status() ?? { state: 'connecting' }, room?.welcomed() ?? false);
    if (!lobby) return [line(joining, 'world-menu-quiet', 'room-joining')];
    const { view, slot } = lobby;
    const parts: HTMLElement[] = [
      line(roomLink(window.location.href, view.code), 'world-lobby-link', 'room-link'),
      line(copyLine(copied), copied === 'copied' ? 'world-race-accent world-lobby-copy' : 'world-menu-quiet world-lobby-copy', 'room-copy'),
    ];
    const note = joining || phaseLine(view);
    if (note) parts.push(line(note, 'world-menu-quiet', 'room-phase'));
    const list = document.createElement('div');
    list.className = 'world-lobby';
    list.append(line(playersLine(view), 'world-lobby-count', 'room-players'));
    for (const player of lobbyPlayers(view, slot)) {
      const row = document.createElement('p');
      row.className = `world-lobby-player${player.you ? ' world-lobby-you' : ''}`;
      row.dataset.testid = 'lobby-player';
      row.dataset.slot = String(player.slot);
      const dot = document.createElement('span');
      dot.className = 'world-lobby-dot';
      dot.dataset.testid = 'lobby-dot';
      dot.style.backgroundColor = slotCss(player.slot);
      const cell = (text: string, part: string): HTMLSpanElement => {
        const span = document.createElement('span');
        span.className = `world-lobby-${part}`;
        span.dataset.testid = `lobby-${part}`;
        span.textContent = text;
        return span;
      };
      row.append(dot, cell(player.you ? `${player.name} (you)` : player.name, 'name'), cell(player.host ? 'host' : '', 'role'), cell(player.status, 'status'));
      list.append(row);
    }
    parts.push(list);
    if (!room?.host()) {
      const lines = document.createElement('div');
      lines.className = 'world-lobby-settings';
      for (const setting of roomSettingLines(view)) {
        const row = document.createElement('p');
        row.className = 'world-lobby-setting';
        row.dataset.testid = 'room-setting';
        const label = document.createElement('span');
        label.textContent = setting.label;
        const value = document.createElement('span');
        value.dataset.testid = 'room-setting-value';
        value.textContent = setting.label === 'Island' ? islandLine(view.settings, islandName(view.settings.seed)) : setting.value;
        row.append(label, value);
        lines.append(row);
      }
      parts.push(lines);
      const waiting = waitingFor(view, slot);
      if (waiting) parts.push(line(waiting, 'world-lobby-waiting', 'room-waiting'));
    }
    return parts;
  };
  /** An island's name, when this page knows it: the island shown, or a favourite of this generator. */
  const islandName = (seed: number): string | null => {
    if (shown && shown.seed === seed && shown.generatorVersion === GENERATOR_VERSION) return shown.track.name;
    return favouriteList.find((f) => f.seed === seed && f.generator === GENERATOR_VERSION)?.name ?? null;
  };
  /** The Multiplayer card's line, written without writing the card again (a box may be being typed in). */
  const showOnlineProblem = (): void => {
    ref('onlineProblem').textContent = onlineProblemText;
    ref('onlineProblem').hidden = onlineProblemText === '';
  };
  /** Host a room: into the lobby at once ("Making a room…"), the room made by the server, then joined over its link. */
  const hostRoom = (): void => {
    const address = server;
    if (!address) return;
    act('host');
    if (screen.name !== 'lobby') return;
    hosting = true;
    madeHere = true;
    const attempt = ++roomAttempt;
    void createRoom(address).then((made) => {
      if (attempt !== roomAttempt || screen.name !== 'lobby') return;
      if ('problem' in made) {
        onlineProblemText = made.problem;
        act('lost');
        return;
      }
      connectRoom(made.code);
    });
  };
  /** Join a room by a code typed (any case, spaces read as the server reads them), or say why it cannot be one. */
  const joinByCode = (text: string): void => {
    const problem = codeProblem(text);
    const code = normaliseCode(text);
    if (problem !== null || code === null) {
      onlineProblemText = problem ?? '';
      showOnlineProblem();
      return;
    }
    codeDraft = '';
    joinRoom(code);
  };
  /** Into a room's lobby, joined over its link. */
  const joinRoom = (code: string): void => {
    if (!server) return;
    act('join');
    madeHere = false;
    if (screen.name === 'lobby') connectRoom(code);
  };
  /**
   * The link to room `code` (M8.6b), followed (`followRoom`): the address names the room (`room=`), so a reload comes
   * back into it with the token the link keeps, in the same slot. Pongs go to a new shared clock, kept for the race (M8.7d).
   */
  const connectRoom = (code: string): void => {
    if (!server) return;
    const attempt = ++roomAttempt;
    roomCode = code;
    copied = null;
    loadedKey = null;
    const url = new URL(window.location.href);
    url.searchParams.set('room', code);
    window.history.replaceState(null, '', url);
    document.body.dataset.room = code;
    const clock = createClock();
    roomClock = clock;
    const wire = perfRoom ? perfRoom.connect(playerName()) : createServerLink(server, code, playerName(), config.online, { fastPings: () => !clock.settled });
    roomWire = wire;
    // The link says how it stands at once, before `room` is set: `roomChanged` waits for it.
    room = null;
    // The race's news the session needs from before it is made (M8.7d): heard ahead of `followRoom`, which moves the screens
    // on the same messages. Welcomed back into a race under way (a reload), your kart's last record, to take it over from;
    // and the race's results, which a race's session made late never heard.
    wire.onMessage((message) => {
      if (attempt !== roomAttempt) return;
      if (message.type === 'welcome') {
        rejoinRecord = message.room.phase === 'racing' ? (message.rejoin ?? null) : null;
        if (message.room.phase === 'racing') raceResults = null;
      } else if (message.type === 'go') {
        rejoinRecord = null;
        raceResults = null;
      } else if (message.type === 'results') {
        raceResults = message.order;
      }
    });
    const followed = followRoom(wire, clock, {
      changed: () => {
        if (attempt === roomAttempt) roomChanged();
      },
      move: (m) => {
        if (attempt === roomAttempt) act(m);
      },
      welcomed: (first) => {
        if (attempt === roomAttempt) roomWelcomed(first);
      },
    });
    if (attempt !== roomAttempt) return;
    room = followed;
    roomChanged();
  };
  /** The room changed: the island it names built (the newest only), the room told once it is, the lobby written again. */
  const roomChanged = (): void => {
    if (!room) return;
    const view = room.view();
    // A room just made holds placeholder settings until its host's own come (`roomWelcomed`).
    if (view && !hosting) wantIsland(view.settings.seed);
    sendLoaded();
    document.body.dataset.roomSlot = String(room.slot() ?? '');
    document.body.dataset.roomStatus = room.status().state;
    if (screen.name === 'lobby') renderScreen(true);
  };
  /**
   * Welcomed into the room: the server forgets what was loaded on every connection, so it is told again. The room this
   * page made is given its settings (the island shown, the player's racers and skill) and its link is copied.
   */
  const roomWelcomed = (first: boolean): void => {
    if (!room) return;
    loadedKey = null;
    const view = room.view();
    if (first && hosting && view && room.host()) {
      room.setSettings(hostSettings(wantedSeed >= 0 ? wantedSeed : randomSeed(), GENERATOR_VERSION, settings, view));
      copyLink();
    }
    hosting = false;
    const now = room.view();
    if (now) wantIsland(now.settings.seed);
    sendLoaded();
    if (screen.name === 'lobby') renderScreen(true);
  };
  /**
   * The room's island built here, behind the card, if it is not the one shown or being built. A newer one asked for
   * while one is being built takes its place (`show` drops the older when it comes): only the newest is loaded.
   */
  const wantIsland = (seed: number): void => {
    if (seed === wantedSeed) return;
    islandsAsked.push(seed);
    void show(seed, false, true);
  };
  /** Tells the room the island is built (`loadedToSend`): only its own island, once it and its simulation are in. */
  const sendLoaded = (): void => {
    const view = room?.view();
    if (!view || !roomWire || room?.status().state !== 'open') return;
    const built =
      shown && sim && !building && shown.seed === wantedSeed
        ? { seed: shown.seed, version: shown.generatorVersion, lapLength: shown.track.candidates[shown.track.winnerIndex]!.line.length }
        : null;
    const out = loadedToSend(view.settings, built, loadedKey);
    if (!out) return;
    roomWire.send(out.message);
    loadedKey = out.key;
    loadedSent.push(out.key);
  };
  /** An island and its simulation just built (`show`): the room told, the lobby naming it. */
  function islandIn(): void {
    if (!room) return;
    sendLoaded();
    // A race waiting for its island (a reload, or a watcher who joined mid-race): its session now.
    startSession();
    if (screen.name === 'lobby') renderScreen(true);
  }
  /** Copies the room's link (C, and once when the room is made): "Link copied ✓", or a line saying to copy it by hand. */
  const copyLink = (): void => {
    if (!roomCode) return;
    const link = roomLink(window.location.href, roomCode);
    const written = navigator.clipboard ? navigator.clipboard.writeText(link) : Promise.reject(new Error('No clipboard'));
    written
      .then(
        () => (copied = 'copied'),
        () => (copied = 'failed'),
      )
      .finally(() => {
        if (screen.name === 'lobby') renderScreen(true);
      });
  };
  /** Left (-1) or right (1) on a row of the host's lobby: a favourite as the island, or the racers or skill a step. */
  const stepRoomSetting = (row: RoomRow, step: 1 | -1): void => {
    const lobby = lobbyRoom();
    if (!lobby || !room?.host() || lobby.view.phase !== 'lobby') return;
    const now = lobby.view.settings;
    if (row === 'island') {
      const seed = islandAfter(favouriteList, now.seed, step, GENERATOR_VERSION);
      if (seed !== null) setRoomIsland(seed);
      return;
    }
    sendRoomSettings(changeRoomSetting(now, row, step, lobbyPlayers(lobby.view, lobby.slot).length));
  };
  /** The host's island for the room: a new one (Enter on Island), a favourite, or a seed typed. */
  function setRoomIsland(seed: number): void {
    const lobby = lobbyRoom();
    if (!lobby || !room?.host() || lobby.view.phase !== 'lobby') return;
    sendRoomSettings({ ...lobby.view.settings, seed, version: GENERATOR_VERSION });
  }
  /** The host's settings sent to the room, unless they are the room's already (a step past the end, the same seed typed). */
  const sendRoomSettings = (next: RoomSettings): void => {
    const now = room?.view()?.settings;
    if (!room || !now) return;
    if (sameRoomSettings(now, next)) return;
    room.setSettings(next);
  };
  /** The host's Start race: the server starts the race once everyone has the island (or after 15 s) and says "go". */
  const startOnlineRace = (): void => {
    if (!room?.host() || !roomWire) return;
    roomWire.send({ type: 'start' });
    act('startOnline');
  };
  /**
   * Out of the room (M8.7c): Leave room (or Leave on the online card) says so to the server; a link lost is closed
   * already. The page is never left this way on a reload, so a reload comes back into the room.
   */
  const endRoom = (m: Move): void => {
    endOnline();
    roomAttempt++;
    if (m !== 'lost') roomWire?.close();
    roomWire = null;
    room = null;
    roomCode = null;
    roomClock = null;
    hosting = false;
    copied = null;
    loadedKey = null;
    onlineRowsShown = -1;
    const url = new URL(window.location.href);
    url.searchParams.delete('room');
    window.history.replaceState(null, '', url);
    delete document.body.dataset.room;
    delete document.body.dataset.roomSlot;
    delete document.body.dataset.roomStatus;
  };
  // ---------------------------------------------------------------- Online (M8.7d): the race

  /** The online race the page runs now: its session while the race's screens are shown, else null. */
  function onlineRun(): Session | null {
    return session && raceGoesOn(screen) ? session : null;
  }
  /** When the race ends whatever happens: the session's, or the room's for a session made after it was set (a reload). */
  function onlineEndsAt(run: Session): number | null {
    return run.endsAt ?? room?.view()?.endsAt ?? null;
  }
  /** Your place on the race card: "3rd / 4", among every kart of the race. */
  function onlinePlaceText(run: Session, race: { phase: RacePhase }): string {
    const place = onlinePlace(run.places(), run.left ? -1 : run.yours, race, run.yours >= 0 ? (run.race.grid[run.slots[run.yours]! - 1] ?? 0) : 0);
    return place === null ? '' : placeLine(place, run.slots.length);
  }
  /** The chase camera online: behind your kart, or a watcher's behind the kart it follows; null before either is placed. */
  function onlineCamera(): ChaseView | null {
    const run = onlineRun();
    if (!run) return null;
    return run.yours < 0 || run.left ? (watchCamera?.view ?? null) : onlineDrawing.view();
  }
  /** Left (-1) or right (1) while watching: the next kart drawn, chosen, so the camera stays on it whoever leads. */
  function switchWatch(step: 1 | -1): void {
    const next = switchWatched(
      drawnNow.map((kart) => kart.slot),
      watchChoice?.slot ?? -1,
      step,
    );
    if (next !== null) watchChoice = { slot: next, chosen: true };
  }
  /** "go" or "watch": the camera behind your kart (or the leader), and the race's session as soon as its island is in. */
  function beginOnline(): void {
    watchChoice = null;
    watchCamera = null;
    watchShown = '';
    onlineSmoke = new Map();
    onlineDrawnAt = null;
    drawnNow = [];
    tagsNow = [];
    itemsSeen = null;
    itemsHeard = null;
    itemButton.clear();
    startSession();
  }
  /**
   * The race's session, made once everything it needs is in: the race and your slot from the room, the race's island
   * built here (the lobby built it; a reloaded page or a late joiner builds it first) and the physics engine. Your kart
   * taken over from its last record when welcomed back mid-race; in developer mode `standin=` hands it to a racer (tests).
   */
  function startSession(): void {
    if (session || !raceGoesOn(screen) || !room || !roomWire || !roomClock || !rapier || !shown || building) return;
    const race = room.race();
    const slot = room.slot();
    if (!race || slot === null || shown.seed !== race.seed || shown.generatorVersion !== race.version) return;
    raceNamesNow = raceNames(race, room.view()?.players ?? []);
    const rejoin = rejoinRecord;
    rejoinRecord = null;
    session = createSession(rapier, shown, config, roomWire, {
      // A late joiner given a racer's slot, or a leaver's (the room had no other free), watches: the session gives a kart
      // only to a player of the race whom the room does not have watching (M9.19), so the kart in that slot is not theirs.
      slot,
      watching: watchesRace(slot, room.view()?.players ?? []),
      host: room.host(),
      race,
      clock: roomClock,
      ...(rejoin ? { rejoin } : {}),
      ...(dev && asked.standIn ? { standIn: asked.standIn } : {}),
    });
    itemsShown = session.itemRules && createItemsShown(shown, session.itemRules, config.sim.progress);
    document.body.dataset.onlineRace = session.yours >= 0 ? 'racing' : 'watching';
  }
  /** Off the race's screens: the session freed, the karts from the network and their tags gone. */
  function endOnline(): void {
    if (session) session.free();
    session = null;
    itemsShown = null;
    itemsSeen = null;
    itemsHeard = null;
    rejoinRecord = null;
    watchChoice = null;
    watchCamera = null;
    hiddenUntil = 0;
    drawnNow = [];
    tagsNow = [];
    onlineSmoke = new Map();
    onlineDrawnAt = null;
    onlineDrawing.frame(null, null, 0, 0, groundAt, chaseFor(tuned.camera.chase, settings), roomAt);
    onlineDrawing.forget([]);
    trailCars = new WeakMap();
    view.setKarts([]);
    view.setNames([], config.online.tagRange);
    ref('watch').hidden = true;
    ref('raceEnds').hidden = true;
    delete document.body.dataset.onlineRace;
  }
  /** The online results as last written, so they are written again only when they change. */
  let onlineStandingsShown = '';
  /**
   * The online results (M8.7d): a row a kart (place, its colour, name, time), yours in the accent; filling in as karts
   * cross the line behind the card, then the server's (`ResultLine`s, "Left" for a player who left), and a line saying
   * whether the others are still racing.
   */
  function renderOnlineStandings(): void {
    const list = ref('menuBody').querySelector<HTMLElement>('[data-ref="onlineStandings"]');
    if (!list) return;
    const run = session;
    const results = run?.results ?? raceResults;
    // Your row: your kart's, none while watching (a watcher's slot may be a racer's: the session gives it no kart).
    const slot = room?.slot() ?? -1;
    const race = room?.race();
    const raced = race != null && raceMove(race, slot, room?.view()?.players ?? []) === 'go';
    const yourSlot = run ? (run.yours >= 0 ? run.slots[run.yours]! : -1) : raced ? slot : -1;
    const sps = config.sim.stepsPerSecond;
    const rows = run
      ? onlineStandings(
          run.slots,
          run.places(),
          run.states().map((state) => state.race && { phase: state.race.phase, total: state.race.total }),
          results,
          raceNamesNow,
          yourSlot,
          sps,
        )
      : onlineStandings([], [], [], results ?? [], raceNamesNow, yourSlot, sps);
    const note = results ? 'Everyone is back in the room in a moment.' : 'The others are still racing.';
    const key = [note, ...rows.map((row) => `${row.slot}:${row.place}:${row.time}`)].join('|');
    if (key === onlineStandingsShown) return;
    onlineStandingsShown = key;
    document.body.dataset.resultsOver = String(results !== null);
    list.replaceChildren(
      ...rows.map((row) => {
        const p = document.createElement('p');
        p.className = `world-results-row${row.you ? ' world-race-accent' : ''}${row.finished ? '' : ' world-results-racing'}`;
        p.dataset.testid = 'results-row';
        p.dataset.slot = String(row.slot);
        const cell = (text: string, part: string): HTMLSpanElement => {
          const span = document.createElement('span');
          span.className = `world-results-${part}`;
          span.textContent = text;
          return span;
        };
        const dot = cell('', 'dot');
        dot.classList.add('world-lobby-dot');
        dot.style.backgroundColor = slotCss(row.slot);
        p.append(cell(ordinal(row.place), 'place'), dot, cell(row.you ? `${row.name} (you)` : row.name, 'name'), cell(row.time, 'time'));
        return p;
      }),
    );
    const said = ref('menuBody').querySelector<HTMLElement>('[data-ref="resultsNote"]');
    if (said && said.textContent !== note) said.textContent = note;
  }

  /** The results' standings as last written, so they are written again only when they change. */
  let standingsShown = '';
  /**
   * The results of a race against the racers (M7.5b): a row a kart, place, name and time, yours marked, written again as
   * the karts cross the line behind the card; those not finished once the race stops running on placed with no time.
   */
  function renderStandings(): void {
    const list = ref('menuBody').querySelector<HTMLElement>('[data-ref="standings"]');
    if (!list) return;
    const all = driving.latestAll();
    const over = runOnOver(all, tuned.sim.stepsPerSecond, config.racers.results.after);
    const rows = standings(all, lapLength, tuned.sim.stepsPerSecond, over);
    const key = rows.map((row) => `${row.kart}:${row.time}`).join('|');
    if (key === standingsShown) return;
    standingsShown = key;
    document.body.dataset.resultsOver = String(over);
    list.replaceChildren(
      ...rows.map((row) => {
        const p = document.createElement('p');
        p.className = `world-results-row${row.you ? ' world-race-accent' : ''}${row.finished ? '' : ' world-results-racing'}`;
        p.dataset.testid = 'results-row';
        for (const [text, part] of [[ordinal(row.place), 'place'], [row.name, 'name'], [row.time, 'time']] as const) {
          const span = document.createElement('span');
          span.className = `world-results-${part}`;
          span.textContent = text;
          p.append(span);
        }
        return p;
      }),
    );
  }
  /** Makes a move between the screens (`screens.ts`), if the screen allows it, and shows where it leads. */
  function act(m: Move, seed?: number): void {
    const next = move(screen, m);
    if (!next) return;
    const before = screen;
    // Online (M8.7c): the Multiplayer card says why a room was lost, until the player tries again or goes back.
    if (m === 'lost') onlineProblemText = room?.problem() ?? onlineProblemText;
    // A room joined and lost: its code back in the box, chosen, so Enter tries again.
    if (m === 'lost' && roomCode && !madeHere) {
      codeDraft = roomCode;
      joinAgain = true;
    }
    if (m === 'host' || m === 'join' || m === 'multiplayer' || (m === 'back' && (before.name === 'multiplayer' || before.name === 'yourName'))) onlineProblemText = '';
    screen = next;
    // Off an online race's screens (M8.7d): its session freed (the lobby, the Multiplayer card).
    if (raceGoesOn(before) && !raceGoesOn(screen)) endOnline();
    if (inRoom(before) && !inRoom(screen)) endRoom(m);
    // A race against the racers keeps its own racers, skill and place; Race on the Single player card draws a new one (M7.5a).
    raceSetup = setupAfter(m, before, raceSetup, settings, drawSlot);
    if (m === 'back' && before.name === 'controls') {
      // Back on the settings with the choice on Controls.
      renderScreen();
      setChoice(settingRows(settings).findIndex((r) => r.row === 'controls'));
      renderControls();
      return;
    }
    if (m === 'start' || m === 'racers' || m === 'freeDrive' || m === 'restart' || (m === 'loaded' && screen.name === 'race')) {
      // A new simulation of the same island, a race on the race's screen, and the camera behind the car. A favourite's
      // island just in (M5.5) gets its simulation from `buildSim`, straight after.
      if (m !== 'loaded' && shown && rapier) startSim(shown, rapier);
      if (screen.name === 'race' && !screen.racers && shown) askBot(shown);
      // The tuning panel is for the time trial and free driving (M7.5a).
      if (againstRacers(screen) && panel) panel.element.hidden = true;
      setMode('chase');
      driving.snap();
    } else if (m === 'star') {
      starIsland();
      renderScreen(true);
      renderControls();
      return;
    } else if (m === 'favourites' || (m === 'quit' && (before.name === 'favourites' || screen.name === 'loading'))) {
      // To and from the Favourites card the camera circles on as it was; Esc while a favourite's island is built lets
      // it come in on the title.
    } else if (m === 'raceSeed') {
      // A favourite of another island: built, then raced (`loaded` above).
      if (seed !== undefined) void show(seed, false);
    } else if (m === 'go' || m === 'watch') {
      // The online race (M8.7d): the camera behind your kart, or behind the leading player while watching.
      beginOnline();
      setMode('chase');
    } else if (inRoom(before) && (m === 'finished' || m === 'raceEnded' || m === 'backToLobby' || m === 'lost' || m === 'leave')) {
      // Online (M8.7d), the results (the race running on behind them), the lobby or the Multiplayer card: the camera
      // circles close round the track behind the card. No best and no ghost are saved from an online race.
      if (mode !== 'orbit') {
        if (shown) frameTrack(shown);
        setMode('orbit');
      }
    } else if (m === 'pause') {
      devices.release();
      itemButton.clear();
    } else if (m === 'quit' || m === 'finished' || m === 'loaded') {
      // A race against the racers saves no ghost and sets no island best (M7.5a).
      if (m === 'finished' && !againstRacers(screen)) saveRace();
      // Off the road: the camera circles close in round the track behind the card. Back on the title the car is put back on the line.
      if (shown) frameTrack(shown);
      if (m === 'quit' && shown && rapier) startSim(shown, rapier);
      setMode('orbit');
      if (m !== 'finished') driven = false;
    } else if (m === 'newTrack' || m === 'enterSeed') {
      // A new island: the one typed, or any.
      void show(seed ?? randomSeed(), false);
    }
    renderScreen();
    renderControls();
    drawCar();
  }
  /** Whether the driving is paused: on the pause card, or on the settings opened from it (M6.6b). */
  function pausedNow(): boolean {
    return screen.name === 'paused' || ((screen.name === 'settings' || screen.name === 'controls') && screen.from.name === 'paused');
  }
  /** Whether the camera circles the island behind a card: the title, the results, the favourites and the settings opened from the title. */
  function behindCards(): boolean {
    if (screen.name === 'settings' || screen.name === 'controls') return screen.from.name === 'title';
    if (onlineCard(screen) || inRoom(screen)) return true;
    return screen.name === 'title' || screen.name === 'single' || screen.name === 'raceSetup' || screen.name === 'results' || screen.name === 'favourites';
  }
  /** The online cards that list their own rows (M8.7c): the Multiplayer card, the name card and the lobby. */
  function onlineCard(s: Screen): boolean {
    return s.name === 'multiplayer' || s.name === 'yourName' || s.name === 'lobby';
  }
  /** "Finished" has shown for its two seconds: on to the results (M4.4). */
  const checkFinished = (): void => {
    if (screen.name !== 'race' || !sim) return;
    const race = sim.state().race;
    if (race?.phase === 'finished' && race.finishedSteps >= raceSteps(tuned.sim.race, tuned.sim.stepsPerSecond).finishedFor) act('finished');
  };
  // A race or a drive left in a hidden tab is paused, so nothing happens while nobody is looking. Not an online race
  // (M8.7d): it goes on for everyone else, and on coming back the session skips ahead to the shared clock.
  document.addEventListener('visibilitychange', () => {
    if (document.hidden && steps(screen) && !raceGoesOn(screen)) act('pause');
  });

  renderControls();
  renderScreen();
  const fromUrl = parseSeedInput(params.get('seed') ?? '');
  const firstSeed = Math.min(MAX_SEED, Math.max(0, fromUrl ? fromUrl.seed : randomSeed()));
  // A room's link (M8.7c) opens on its card at once, the island built behind it.
  void show(firstSeed, true, onlineCard(screen));
  if (screen.name === 'lobby' && onlineAsked.room) {
    if (fakeRoomAsked(params)) void openPerfRoom(onlineAsked.room, firstSeed);
    else connectRoom(onlineAsked.room);
  }
  /**
   * M8.9's online race for `npm run perf` (`fakeroom=1`, developer mode only): the room played in the page with seven
   * friends' karts from a race recorded here (`src/testing/perfRoom.ts`, loaded only when asked for), pumped between
   * frames as a WebSocket's messages come; the race recorded once the island is in. Everything else as online.
   */
  async function openPerfRoom(code: string, seed: number): Promise<void> {
    const { createPerfRoom } = await import('../testing/perfRoom');
    const made = createPerfRoom(config, { seed, version: GENERATOR_VERSION, code, localNow: performance.now(), items: asked.items ?? settings.items });
    perfRoom = made;
    window.setInterval(() => {
      if (rapier && shown && !building) made.prepare(rapier, shown);
      made.pump(performance.now());
    }, 4);
    connectRoom(code);
  }

  return {
    stats: () => view.stats(),
    pixelCounts: () => view.pixelCounts(),
    orbit: () => orbit,
    camera: () => ({ mode, distance, lapLength: flight?.length ?? 0, playing, speed, eye: { ...shownEye } }),
    report: () => report,
    frames: () => meter.stats(),
    resetFrames: () => meter.reset(),
    setClock: (seconds) => {
      waveClock = seconds;
      view.setWaveTime(seconds);
      view.setCloudTime(seconds);
      view.setGrassTime(seconds);
      dirty = true;
    },
    graphics: () => view.graphics(),
    decor: () =>
      shown && {
        woods: shown.decor.woods,
        trees: shown.decor.trees.count,
        rocks: shown.decor.rocks.count,
        sky: shown.clouds.cover,
        clouds: shown.clouds.count,
        puffs: shown.clouds.puffCount,
      },
    drive: {
      // Online (M8.7d), your kart in the race (null while watching).
      state: () => (onlineRun() ? onlineRun()!.you() : (sim?.state() ?? null)),
      hash: () => sim?.hash() ?? null,
      run(count, raw = {}) {
        if (onlineRun()) throw new Error(ONLINE_NOT_RUN);
        if (!sim) throw new Error('The simulation is not built yet');
        applyTuning();
        const state = driving.run(count, makeInput(raw));
        // Drawn at once, with no step of the page's own and the camera straight behind the car.
        driving.frame(0, makeInput({}), false, groundAt, roomAt);
        seeItems();
        drawCar();
        checkFinished();
        aimCamera();
        view.render();
        dirty = false;
        return state;
      },
      replay(inputs) {
        if (onlineRun()) throw new Error(ONLINE_NOT_RUN);
        if (!sim) throw new Error('The simulation is not built yet');
        applyTuning();
        let state = sim.state();
        for (const packed of inputs) state = driving.run(1, unpackInput(packed));
        driving.frame(0, makeInput({}), false, groundAt, roomAt);
        seeItems();
        drawCar();
        checkFinished();
        aimCamera();
        view.render();
        dirty = false;
        return state;
      },
      reset: resetCar,
      racing: () =>
        field && raceSetup
          ? {
              setup: { ...raceSetup },
              states: field.states(),
              places: field.places(),
              names: field.states().map((_, k) => racerName(k)),
              over: runOnOver(field.states(), tuned.sim.stepsPerSecond, config.racers.results.after),
              items: racing?.itemRules ? { seed: itemSeed, boxes: racing.itemRules.boxes, state: racing.items()!, shown: itemsDrawn, news: [...itemNews] } : null,
            }
          : null,
    },
    store: {
      kept: async () => (await storeReady).kept,
      getGhost: async (key) => {
        const bytes = await (await storeReady).getGhost(key);
        return bytes ? Array.from(bytes) : null;
      },
      putGhost: async (key, bytes) => (await storeReady).putGhost(key, Uint8Array.from(bytes)),
      listFavourites: async () => (await storeReady).listFavourites(),
      putFavourite: async (favourite) => (await storeReady).putFavourite(favourite),
      removeFavourite: async (seed) => (await storeReady).removeFavourite(seed),
    },
    ghost: {
      status: () => ghostStatus,
      shown: () => ghostShown && { position: { ...ghostShown.position }, rotation: { ...ghostShown.rotation } },
      driver: () => ghost?.driver ?? null,
      visible: () => ghostVisible,
    },
    sound: {
      status: () => sound.status(),
    },
    settings: {
      now: () => ({ ...settings }),
    },
    online: {
      state: () => ({
        server,
        code: roomCode,
        link: roomCode ? roomLink(window.location.href, roomCode) : null,
        slot: room?.slot() ?? null,
        host: room?.host() ?? false,
        status: room ? room.status().state : null,
        room: room?.view() ?? null,
        problem: onlineProblemText,
        clockSettled: roomClock?.settled ?? false,
      }),
      islandsAsked: () => [...islandsAsked],
      loadedSent: () => [...loadedSent],
      race: () => {
        const run = onlineRun();
        if (!run) return null;
        const vec = (v: { x: number; y: number; z: number }) => ({ x: v.x, y: v.y, z: v.z });
        return {
          slots: [...run.slots],
          yours: run.left ? -1 : run.yours,
          host: run.host,
          driven: [...run.driven()],
          karts: run.states().map((state, k) => ({
            slot: run.slots[k]!,
            position: vec(state.position),
            phase: state.race?.phase ?? '',
            laps: state.race?.laps.length ?? 0,
            total: state.race?.total ?? 0,
          })),
          places: run.places(),
          names: run.slots.map((slot) => raceNamesNow.get(slot) ?? ''),
          results: run.results ?? raceResults,
          endsAt: onlineEndsAt(run),
          now: run.now(performance.now()),
          watched: run.yours < 0 || run.left ? (watchChoice?.slot ?? null) : null,
          drawn: drawnNow.map((kart) => ({ slot: kart.slot, position: vec(kart.position), fade: kart.fade })),
          tags: [...tagsNow],
        };
      },
      items: () => {
        const run = onlineRun();
        const state = run?.items();
        return run?.itemRules && state ? { boxes: run.itemRules.boxes, state, shown: itemsDrawn } : null;
      },
      hide: (ms) => {
        if (dev) hiddenUntil = performance.now() + ms;
      },
    },
  };
}

/** The card for a missed line (M5.4d): a lap gate by its number, or the start line. */
function missedText(next: number): string {
  const what = next === 0 ? 'the line' : `gate ${next}`;
  return `Missed ${what}: drive back through it, or press R`;
}

/** A palette colour (0 to 1) as a CSS colour. */
function cssColour(colour: Rgb): string {
  return `rgb(${colour.map((c) => Math.round(c * 255)).join(', ')})`;
}

/** The race card's rows under its time: last and best and the sectors while racing, every lap once finished. */
function raceRows(view: RaceCard): string {
  const row = (testId: string, name: string, time: string, extra = '', accent = false): string =>
    `<p class="world-race-row${accent ? ' world-race-accent' : ''}" data-testid="${testId}-row"><span>${name}</span><span data-testid="${testId}">${time}</span>${extra}</p>`;
  if (view.finished) return view.laps.map((lap, i) => row('race-lap-time', `Lap ${i + 1}`, lap.time, '', lap.best)).join('');
  const sectors = view.sectors.map((sector, k) => {
    const gap = sector?.gap ? `<span class="world-race-gap${sector.quicker ? ' world-race-accent' : ''}">${sector.gap}</span>` : '<span class="world-race-gap"></span>';
    return `<p class="world-race-row world-race-sector" data-testid="race-sector"><span>S${k + 1}</span><span>${sector?.time ?? '–'}</span>${gap}</p>`;
  });
  return row('race-last', 'Last', view.last ?? '–') + row('race-best', 'Best', view.best ?? '–') + sectors.join('');
}
