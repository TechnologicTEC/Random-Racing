import './lab.css';
import { config, GENERATOR_VERSION, type GameConfig, type TrackConfig } from '../../config';
import { formatSeedCode, MAX_SEED, parseSeedInput } from '../../core/seedCode';
import { hashTrack, measureProfile, trackRulesFor, widestTrackArea, type Candidate, type FitReport, type TrackResult, type WorldResult } from '../../gen';
import { GAME_NAME } from '../../app/gameName';
import { switchAddress } from '../../app/route';
import { genClient } from '../../worker/client';
import { drawLab, SECTION_COLORS, type TerrainPicture } from './draw';
import { drawElevationChart } from './elevationChart';
import { describeCharacter, describeClouds, describeDecor, describeFit, describeProfile, describeScorePart, describeSky, describeViolation, describeWalls, describeWidth } from './format';
import { terrainPicture } from './terrainImage';
import { fitView, panBy, zoomAt, type View } from './view';

const TEMPLATE = `
  <div class="lab">
    <aside class="lab-side">
      <header>
        <h1 class="lab-title">${GAME_NAME} track lab</h1>
        <p class="lab-sub">Generator v${GENERATOR_VERSION} · <a href="?sheet=20&dev=1" data-ref="sheetLink" data-testid="sheet-link">Contact sheet of 20 seeds</a> · <a href="/" data-ref="worldLink" data-testid="world-link">3D view (L)</a></p>
      </header>

      <section class="lab-section">
        <h2>Seed</h2>
        <form class="lab-seed-form" data-ref="form">
          <input data-ref="input" data-testid="seed-input" inputmode="numeric" autocomplete="off"
            spellcheck="false" aria-label="Seed or share code" />
          <button type="submit" class="primary">Go</button>
        </form>
        <p class="lab-error" data-ref="error" data-testid="seed-error" role="alert"></p>
        <p class="lab-note" data-ref="rules" data-testid="rules-note" hidden></p>
        <div class="lab-row">
          <button type="button" data-ref="prev" data-testid="seed-prev">Previous</button>
          <button type="button" data-ref="next" data-testid="seed-next">Next</button>
          <button type="button" data-ref="random" data-testid="seed-random">Random</button>
        </div>
      </section>

      <section class="lab-section">
        <h2>Track</h2>
        <p class="lab-name" data-ref="name" data-testid="track-name"></p>
        <dl class="lab-facts" data-ref="facts" data-testid="facts"></dl>
        <ul class="lab-verdict" data-ref="verdict" data-testid="verdict"></ul>
      </section>

      <section class="lab-section">
        <h2>Elevation</h2>
        <canvas class="lab-elevation" data-ref="elevation" data-testid="elevation-chart"
          aria-label="Road height along the lap, from the start line"></canvas>
        <p class="lab-note lab-legend">
          <span class="lab-swatch" style="background:#ffffff"></span>road
          <span class="lab-swatch" style="background:#7d8894"></span>ground
          <span class="lab-swatch" style="background:#ff7a70"></span>cutting
          <span class="lab-swatch" style="background:#5ab0ff"></span>embankment
        </p>
        <dl class="lab-facts" data-ref="elevationFacts" data-testid="elevation-facts"></dl>
      </section>

      <section class="lab-section">
        <h2>Road fit</h2>
        <dl class="lab-facts" data-ref="fitFacts" data-testid="fit-facts"></dl>
        <p class="lab-note" data-ref="fitVerdict"></p>
      </section>

      <section class="lab-section">
        <h2>Fun score</h2>
        <div class="lab-total"><span data-ref="totalLabel"></span><strong data-ref="total" data-testid="score-total"></strong></div>
        <div class="lab-bars" data-ref="bars" data-testid="score-bars"></div>
      </section>

      <section class="lab-section">
        <h2>Candidates</h2>
        <div class="lab-chips" data-ref="chips" data-testid="candidates"></div>
        <p class="lab-note" data-ref="tally" data-testid="candidate-tally"></p>
        <label class="lab-check">
          <input type="checkbox" data-ref="ghosts" data-testid="rejected-toggle" />
          Show rejected layouts on the map
        </label>
        <label class="lab-check">
          <input type="checkbox" data-ref="island" data-testid="island-toggle" checked />
          Show the island under the winning track
        </label>
        <label class="lab-check">
          <input type="checkbox" data-ref="decor" data-testid="decor-toggle" checked />
          Mark trees and rocks on the island
        </label>
        <label class="lab-check">
          <input type="checkbox" data-ref="tint" data-testid="tint-toggle" checked />
          Tint cuttings red and embankments blue
        </label>
      </section>

      <p class="lab-hint">Drag to pan, scroll to zoom, double-click to fit. Arrow keys step through seeds, N picks a random one, R shows rejected layouts, I shows or hides the island, T its trees and rocks. L returns to the 3D view.</p>
    </aside>
    <main class="lab-stage">
      <canvas data-ref="canvas" data-testid="track-canvas"></canvas>
    </main>
  </div>
`;

/** Pixels drawn per height sample of the island, along each side. */
const ISLAND_DETAIL = 2;

const CORNER_LABELS = {
  hairpin: 'Hairpins',
  sweeper: 'Sweepers',
  chicane: 'Chicane corners',
  corner: 'Other corners',
  kink: 'Kinks',
} as const;

const asPoints = (score: number): string => String(Math.round(score * 100));

/**
 * What-if overrides for the hard rules, for seeing which layouts a stricter
 * rule would reject: ?minRadius=30 (metres) and ?gapWidths=4 (road widths).
 */
function readRuleOverrides(params: URLSearchParams): { values: Partial<TrackConfig>; notes: string[] } {
  const values: Partial<TrackConfig> = {};
  const notes: string[] = [];
  const minRadius = Number(params.get('minRadius'));
  if (params.has('minRadius') && minRadius > 0 && minRadius < 1000) {
    // The rule is kept as the room inside a corner; the address gives the corner's radius.
    values.minInsideRadius = minRadius - config.track.roadWidth / 2;
    notes.push(`minimum corner radius ${minRadius} m`);
  }
  const gapWidths = Number(params.get('gapWidths'));
  if (params.has('gapWidths') && gapWidths > 0 && gapWidths < 50) {
    values.sectionGapWidths = gapWidths;
    notes.push(`sections at least ${gapWidths} road widths apart`);
  }
  return { values, notes };
}

/** Builds the track lab inside the given element. Opened with ?lab=1, or with L from the 3D view. */
export function mountTrackLab(root: HTMLElement): void {
  root.innerHTML = TEMPLATE;
  document.title = `${GAME_NAME}: track lab`;
  const ref = <T extends HTMLElement>(name: string): T => {
    const el = root.querySelector<T>(`[data-ref="${name}"]`);
    if (!el) throw new Error(`Track lab template is missing "${name}"`);
    return el;
  };
  const canvas = ref<HTMLCanvasElement>('canvas');
  const input = ref<HTMLInputElement>('input');
  const ghostsBox = ref<HTMLInputElement>('ghosts');
  const islandBox = ref<HTMLInputElement>('island');
  const decorBox = ref<HTMLInputElement>('decor');
  const tintBox = ref<HTMLInputElement>('tint');
  const errorEl = ref('error');
  const factsEl = ref('facts');
  const verdictEl = ref('verdict');
  const barsEl = ref('bars');
  const chipsEl = ref('chips');
  const elevationCanvas = ref<HTMLCanvasElement>('elevation');
  const elevationFactsEl = ref('elevationFacts');
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('This browser cannot draw to a 2D canvas');

  const overrides = readRuleOverrides(new URL(window.location.href).searchParams);
  const cfg: TrackConfig = { ...config.track, ...overrides.values };
  const gameConfig: GameConfig = { ...config, track: cfg };
  if (overrides.notes.length > 0) {
    const rulesEl = ref('rules');
    rulesEl.hidden = false;
    rulesEl.textContent = `What-if rules from the URL: ${overrides.notes.join(', ')}. Layouts are still built for the normal rules.`;
  }
  let result: TrackResult | null = null;
  /**
   * Pictures of the island built around the winner, plain and with cut and
   * fill tinted. Each is made the first time it is needed. Other candidates
   * have no island.
   */
  let world: WorldResult | null = null;
  let island: TerrainPicture | null = null;
  let islandTinted: TerrainPicture | null = null;
  const islandPicture = (tinted: boolean): TerrainPicture | null => {
    if (!world) return null;
    // Two pixels per height sample, so the waterline is drawn as a smooth curve.
    if (tinted) return (islandTinted ??= terrainPicture(world.ground, world.natural, ISLAND_DETAIL));
    return (island ??= terrainPicture(world.ground, null, ISLAND_DETAIL));
  };
  /** The seed last asked for. Its track may still be on its way from the worker. */
  let wantedSeed = 0;
  let selectedIndex = 0;
  let view: View = fitView(1, 1, widestTrackArea(cfg), 24);
  let fitted = true;

  function render(): void {
    const dpr = window.devicePixelRatio || 1;
    ctx!.setTransform(dpr, 0, 0, dpr, 0, 0);
    if (!result) {
      drawLab(ctx!, view, null, trackRulesFor(cfg, 'flat'));
      return;
    }
    const ghosts = ghostsBox.checked
      ? result.candidates.filter((c) => c.violations.length > 0 && c.index !== selectedIndex)
      : [];
    const isWinner = selectedIndex === result.winnerIndex;
    const terrain = isWinner && islandBox.checked ? islandPicture(tintBox.checked) : null;
    // Only the winner has had its width worked out; other candidates are drawn at the usual width.
    const width = isWinner && world ? world.road.width : null;
    const walls = isWinner && world ? world.road.walls : null;
    document.body.dataset.labWalls = String(walls ? walls.length : 0);
    // Trees and rocks stand on the island, so they are only marked when it is shown.
    const decor = terrain && world && decorBox.checked ? world.decor : null;
    // The seed's own track area: mountain seeds have a wider one.
    drawLab(ctx!, view, { selected: result.candidates[selectedIndex]!, isWinner, ghosts, terrain, width, decor, walls }, trackRulesFor(cfg, result.character.relief));
  }

  function resize(): void {
    const width = Math.max(1, canvas.clientWidth);
    const height = Math.max(1, canvas.clientHeight);
    const dpr = window.devicePixelRatio || 1;
    canvas.width = Math.round(width * dpr);
    canvas.height = Math.round(height * dpr);
    view = fitted ? fitView(width, height, widestTrackArea(cfg), 24) : { ...view, width, height };
    render();
  }

  /** Generates the seed's track in the worker and shows it. Resolves once it is on screen. */
  async function setSeed(next: number): Promise<void> {
    const seed = Math.min(MAX_SEED, Math.max(0, Math.floor(next)));
    wantedSeed = seed;
    let generated;
    try {
      generated = await genClient().world(seed, gameConfig);
    } catch (error) {
      if (wantedSeed === seed) errorEl.textContent = error instanceof Error ? error.message : String(error);
      return;
    }
    // A newer seed was asked for while this one was generating: drop this answer.
    if (wantedSeed !== seed) return;
    result = generated.result.track;
    world = generated.result;
    island = null;
    islandTinted = null;
    renderFit(generated.result.report);
    const elapsed = generated.ms;
    selectedIndex = result.winnerIndex;

    input.value = String(seed);
    errorEl.textContent = '';
    ref('name').textContent = result.name;

    const url = new URL(window.location.href);
    url.searchParams.set('seed', String(seed));
    window.history.replaceState(null, '', url);
    document.body.dataset.labSeed = String(seed);
    document.body.dataset.labHash = hashTrack(result);
    document.body.dataset.labMs = elapsed.toFixed(1);
    // The lab and the sheets open only in developer mode (Tane after M6.6b).
    ref<HTMLAnchorElement>('sheetLink').href = `?sheet=20&from=${seed}&dev=1`;
    ref<HTMLAnchorElement>('worldLink').href = switchAddress(url.toString(), 'world');

    renderChips();
    renderSelected();
  }

  function select(index: number): void {
    selectedIndex = index;
    for (const chip of chipsEl.querySelectorAll<HTMLButtonElement>('button')) {
      chip.setAttribute('aria-pressed', String(Number(chip.dataset.index) === index));
    }
    renderSelected();
  }

  /** One button per candidate: its score out of 100, or a cross if rejected. */
  function renderChips(): void {
    if (!result) return;
    chipsEl.innerHTML = '';
    for (const candidate of result.candidates) {
      const valid = candidate.violations.length === 0;
      const isWinner = candidate.index === result.winnerIndex;
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'lab-chip';
      chip.dataset.index = String(candidate.index);
      chip.dataset.valid = String(valid);
      chip.dataset.winner = String(isWinner);
      chip.dataset.testid = 'candidate-chip';
      chip.textContent = candidate.score ? asPoints(candidate.score.total) : '✖';
      const summary = valid
        ? `scored ${asPoints(candidate.score!.total)}${isWinner ? ' (winner)' : ''}`
        : `rejected: ${candidate.violations.map(describeViolation).join('; ')}`;
      chip.title = `Candidate ${candidate.index + 1}, ${summary}`;
      chip.setAttribute('aria-label', chip.title);
      chip.setAttribute('aria-pressed', String(candidate.index === selectedIndex));
      chip.addEventListener('click', () => select(candidate.index));
      chipsEl.append(chip);
    }
    const validCount = result.candidates.filter((c) => c.violations.length === 0).length;
    const fallbackNote = result.fallback ? ' No candidate was valid, so a plain oval was used.' : '';
    ref('tally').textContent =
      `${validCount} valid, ${result.candidates.length - validCount} rejected. Outlined: the winner.${fallbackNote}`;
  }

  /** Fills the Track and Fun score panels for the candidate being shown. */
  function renderSelected(): void {
    if (!result) return;
    const candidate: Candidate = result.candidates[selectedIndex]!;
    const isWinner = selectedIndex === result.winnerIndex;

    factsEl.innerHTML = '';
    addFact('Share code', formatSeedCode(result.seed, result.generatorVersion));
    addFact('Style', result.style[0]!.toUpperCase() + result.style.slice(1));
    for (const [label, value] of describeCharacter(result.character)) {
      // For the road's width, say what the winning road actually does.
      addFact(label, label === 'Road width' && world ? describeWidth(world.road.width) : value);
    }
    if (world) addFact('Walls', describeWalls(world.road.walls, world.track.candidates[world.track.winnerIndex]!.line.count));
    if (world) addFact('Time of day', describeSky(world.sky));
    if (world) addFact('Woods', describeDecor(world.decor.woods, world.decor.trees.count, world.decor.rocks.count));
    if (world) addFact('Sky', describeClouds(world.clouds.cover, world.clouds.count));
    addFact('Showing', isWinner ? `Winner (no. ${selectedIndex + 1})` : `Candidate ${selectedIndex + 1}`);
    addFact('Lap length', `${Math.round(candidate.line.length)} m`);
    addFact('Generated in', `${document.body.dataset.labMs} ms`);
    addFact('Build attempts', String(candidate.buildAttempts));
    addFact('Turned', `${candidate.turn}°`);

    const straights = candidate.sections.filter((s) => s.type === 'straight');
    const corners = candidate.sections.filter((s) => s.type === 'corner');
    addFact('Straights over 150 m', String(straights.filter((s) => s.length >= 150).length), SECTION_COLORS.longStraight);
    for (const kind of ['hairpin', 'sweeper', 'chicane', 'corner', 'kink'] as const) {
      addFact(CORNER_LABELS[kind], String(corners.filter((c) => c.kind === kind).length), SECTION_COLORS[kind]);
    }

    renderElevation(candidate);

    verdictEl.innerHTML = '';
    const valid = candidate.violations.length === 0;
    verdictEl.dataset.valid = String(valid);
    const lines = valid ? ['✔ Valid layout'] : candidate.violations.map((v) => `✖ ${describeViolation(v)}`);
    for (const text of lines) {
      const item = document.createElement('li');
      item.textContent = text;
      verdictEl.append(item);
    }

    barsEl.innerHTML = '';
    ref('totalLabel').textContent = candidate.score ? 'Total out of 100' : 'Rejected layouts are not scored';
    ref('total').textContent = candidate.score ? asPoints(candidate.score.total) : '–';
    for (const part of candidate.score?.parts ?? []) {
      const { label, detail } = describeScorePart(part);
      const bar = document.createElement('div');
      bar.className = 'lab-bar';
      bar.dataset.pending = String(part.pending);
      bar.innerHTML = `
        <div class="lab-bar-head"><span></span><span></span></div>
        <div class="lab-bar-track"><div class="lab-bar-fill"></div></div>
        <p class="lab-bar-detail"></p>`;
      const [name, value] = bar.querySelectorAll('span');
      name!.textContent = label;
      value!.textContent = part.pending ? '–' : asPoints(part.score);
      bar.querySelector<HTMLElement>('.lab-bar-fill')!.style.width = `${part.pending ? 0 : part.score * 100}%`;
      bar.querySelector('.lab-bar-detail')!.textContent = detail;
      barsEl.append(bar);
    }

    render();
  }

  /** Lists how the winning road sits in its island. */
  function renderFit(report: FitReport): void {
    const fitEl = ref('fitFacts');
    const { clean, facts } = describeFit(report, gameConfig.road.coupleGap + gameConfig.track.roadWidth);
    fitEl.innerHTML = '';
    fitEl.dataset.clean = String(clean);
    for (const [label, value] of facts) {
      const dt = document.createElement('dt');
      dt.textContent = label;
      const dd = document.createElement('dd');
      dd.textContent = value;
      fitEl.append(dt, dd);
    }
    ref('fitVerdict').textContent = clean
      ? 'For the winning track. The road sits cleanly in the island.'
      : 'For the winning track. The road does not sit cleanly: see the last two lines.';
  }

  /** Draws the road height chart and lists its facts for the candidate being shown. */
  function renderElevation(candidate: Candidate): void {
    const width = Math.max(1, elevationCanvas.clientWidth);
    const height = Math.max(1, elevationCanvas.clientHeight);
    const dpr = window.devicePixelRatio || 1;
    elevationCanvas.width = Math.round(width * dpr);
    elevationCanvas.height = Math.round(height * dpr);
    const chart = elevationCanvas.getContext('2d');
    if (chart) {
      chart.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawElevationChart(chart, width, height, candidate.profile);
    }

    elevationFactsEl.innerHTML = '';
    const stats = measureProfile(candidate.line, candidate.profile, gameConfig.road, cfg.roadWidth);
    for (const [label, value] of describeProfile(stats)) {
      const dt = document.createElement('dt');
      dt.textContent = label;
      const dd = document.createElement('dd');
      dd.textContent = value;
      elevationFactsEl.append(dt, dd);
    }
  }

  function addFact(label: string, value: string, swatch?: string): void {
    const dt = document.createElement('dt');
    dt.textContent = label;
    if (swatch) {
      const dot = document.createElement('span');
      dot.className = 'lab-swatch';
      dot.style.background = swatch;
      dt.prepend(dot);
    }
    const dd = document.createElement('dd');
    dd.textContent = value;
    factsEl.append(dt, dd);
  }

  /** Picking a random seed is app code, not generation, so Math.random is fine here. */
  function randomSeed(): number {
    return 1 + Math.floor(Math.random() * 99999);
  }
  const currentSeed = (): number => wantedSeed;
  const previousSeed = (): number => (currentSeed() === 0 ? MAX_SEED : currentSeed() - 1);
  const nextSeed = (): number => (currentSeed() === MAX_SEED ? 0 : currentSeed() + 1);

  ref<HTMLFormElement>('form').addEventListener('submit', (event) => {
    event.preventDefault();
    const parsed = parseSeedInput(input.value);
    if (!parsed) {
      errorEl.textContent = `Type a whole number from 0 to ${MAX_SEED}, or a code like v${GENERATOR_VERSION}-48213.`;
      return;
    }
    void setSeed(parsed.seed).then(() => {
      if (parsed.version !== null && parsed.version !== GENERATOR_VERSION) {
        errorEl.textContent = `That code is from generator v${parsed.version}. Showing the seed with v${GENERATOR_VERSION}; the track may differ.`;
      }
    });
  });
  ref('prev').addEventListener('click', () => void setSeed(previousSeed()));
  ref('next').addEventListener('click', () => void setSeed(nextSeed()));
  ref('random').addEventListener('click', () => void setSeed(randomSeed()));
  ghostsBox.addEventListener('change', render);
  islandBox.addEventListener('change', render);
  decorBox.addEventListener('change', render);
  tintBox.addEventListener('change', render);

  window.addEventListener('keydown', (event) => {
    // Typing in the seed box must not trigger shortcuts; other controls should not block them.
    if (event.target === input || event.ctrlKey || event.metaKey || event.altKey) return;
    const key = event.key.toLowerCase();
    if (key === 'arrowleft') void setSeed(previousSeed());
    else if (key === 'arrowright') void setSeed(nextSeed());
    else if (key === 'n') void setSeed(randomSeed());
    // The address holds the seed asked for last, so the 3D view opens on it.
    else if (key === 'l') window.location.assign(switchAddress(window.location.href, 'world'));
    else if (key === 'r') {
      ghostsBox.checked = !ghostsBox.checked;
      render();
    } else if (key === 'i') {
      islandBox.checked = !islandBox.checked;
      render();
    } else if (key === 't') {
      decorBox.checked = !decorBox.checked;
      render();
    } else return;
    event.preventDefault();
  });

  // Pan, zoom and fit.
  let dragging: { id: number; x: number; y: number } | null = null;
  canvas.addEventListener('pointerdown', (event) => {
    canvas.setPointerCapture(event.pointerId);
    dragging = { id: event.pointerId, x: event.clientX, y: event.clientY };
  });
  canvas.addEventListener('pointermove', (event) => {
    if (!dragging || dragging.id !== event.pointerId) return;
    view = panBy(view, event.clientX - dragging.x, event.clientY - dragging.y);
    dragging = { id: event.pointerId, x: event.clientX, y: event.clientY };
    fitted = false;
    render();
  });
  const endDrag = (event: PointerEvent): void => {
    if (dragging?.id === event.pointerId) dragging = null;
  };
  canvas.addEventListener('pointerup', endDrag);
  canvas.addEventListener('pointercancel', endDrag);
  canvas.addEventListener(
    'wheel',
    (event) => {
      event.preventDefault();
      const rect = canvas.getBoundingClientRect();
      view = zoomAt(view, event.clientX - rect.left, event.clientY - rect.top, Math.exp(-event.deltaY * 0.0015));
      fitted = false;
      render();
    },
    { passive: false },
  );
  canvas.addEventListener('dblclick', () => {
    fitted = true;
    resize();
  });

  new ResizeObserver(resize).observe(canvas);

  const fromUrl = parseSeedInput(new URL(window.location.href).searchParams.get('seed') ?? '');
  resize();
  void setSeed(fromUrl ? fromUrl.seed : randomSeed()).then(() => {
    // ?candidate=7 opens that candidate instead of the winner, for linking to a rejected layout.
    const wanted = Number(new URL(window.location.href).searchParams.get('candidate'));
    if (result && Number.isInteger(wanted) && wanted >= 1 && wanted <= result.candidates.length) {
      select(wanted - 1);
    }
    document.body.dataset.labReady = 'true';
  });
}
