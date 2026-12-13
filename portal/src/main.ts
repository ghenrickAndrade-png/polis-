import './fonts.css';
import './style.css';

import { BrainView } from './brain/BrainView';
import { REGION_COUNT, type BrainViewApi, type RegionScreen } from './brain/contract';
import { NullBrain } from './brain/NullBrain';
import { BRAND, DAYS, GAME_URL, REGION_LABELS, UI, dayByRegion, type DayContent } from './content';
import { Callout } from './hud/callout';
import { Cards, type CardView } from './hud/cards';
import { Compass } from './hud/compass';
import { h, prefersReducedMotion } from './hud/dom';
import { floatPlus, flyText } from './hud/flight';
import { icons } from './hud/icons';
import { playIntro } from './hud/intro';
import { Labels3D } from './hud/labels3d';
import { ReadoutPanel } from './hud/readout';
import { SignalPanel } from './hud/signal';
import { SynapsesPanel } from './hud/synapses';
import { Topbar } from './hud/topbar';
import * as S from './state';
import { computeStats, fmtDeg, fmtNum, formatAgo, pad3, regionLevels, regionSignalCounts } from './stats';
import { loadState, saveState } from './storage';

const ZOOM_MIN = 0.75;
const ZOOM_MAX = 4.2;
const ZOOM_INSIDE = 3.1;
/** Pose de abertura: vista lateral, com a frente do cérebro à esquerda. */
const START_CAMERA = { turn: 65, tilt: 6, zoom: 1 };
const THEME_COLOR = { dark: '#070608', light: '#f1eff4' };

const root = document.documentElement;
const app = document.getElementById('app') as HTMLElement;
const canvas = document.getElementById('brain') as HTMLCanvasElement;

// Quem hospeda a página pode marcar o tema na raiz (data-theme). Sem escolha salva, vale essa marca; sem marca, o escuro.
const hostTheme = root.dataset.theme === 'light' || root.dataset.theme === 'dark' ? (root.dataset.theme as S.Theme) : null;
let state = loadState(hostTheme ?? 'dark');
/** tema que está na tela agora (na abertura ele alterna sem mudar a escolha salva) */
let shownTheme: S.Theme = state.theme;
root.dataset.theme = shownTheme;

const reduced = prefersReducedMotion();

// ————————————————————————————————————————————————— cérebro
let brain: BrainViewApi;
let brainOk = true;
try {
  brain = new BrainView(canvas, { seed: 7, theme: state.theme });
} catch (err) {
  console.warn('[portal] WebGL indisponível:', err);
  brainOk = false;
  brain = new NullBrain(canvas);
  app.append(h('p', { class: 'no-webgl', role: 'status', text: UI.noWebgl }));
}
canvas.setAttribute('aria-label', UI.canvasAlt);

// ————————————————————————————————————————————————— HUD
const hud = h('div', { class: 'hud' });
const flightLayer = h('div', { class: 'flight-layer', 'aria-hidden': 'true' });
const synapses = new SynapsesPanel(UI.synapses);
const signal = new SignalPanel(UI.signal);
const readout = new ReadoutPanel(UI.readout.title, [
  { key: 'turn', label: UI.readout.turn, bar: true },
  { key: 'tilt', label: UI.readout.tilt, bar: true },
  { key: 'zoom', label: UI.readout.zoom, bar: true },
  { key: 'lights', label: UI.readout.lights, bar: true },
  { key: 'signals', label: UI.readout.signals, bar: false },
  { key: 'top', label: UI.readout.top, bar: false },
]);
const compass = new Compass(UI.compass);
const callout = new Callout();

const cards = new Cards({
  getState: () => state,
  start: () => commit(S.startJourney(state, Date.now())),
  sendStep: (kind, day, text, source) => {
    const next = S.sendStep(state, kind, day.day, day.region, text, Date.now());
    if (next === state) return false;
    const from = source.getBoundingClientRect();
    commit(next);
    launch(kind === 'move' ? day.label : text, from, day.region, kind === 'answer' ? 1 : 0.7);
    return true;
  },
  sendNote: (region, text, source) => {
    const next = S.sendNote(state, region, text, Date.now());
    if (next === state) return false;
    const from = source.getBoundingClientRect();
    commit(next);
    launch(text, from, region, 0.6);
    return true;
  },
  resetAll: () => commit(S.resetAll(state)),
  onView: (view, day, noteRegion) => onView(view, day, noteRegion),
});

const topbar = new Topbar({
  title: BRAND.title,
  subtitle: BRAND.subtitle,
  labels: UI.topbar,
  onHome: () => {
    if (cards.current === 'gauge') cards.close();
    else cards.show('gauge');
    zoomTo(1);
  },
  onTheme: () => applyTheme(shownTheme === 'dark' ? 'light' : 'dark', true),
  onJourney: () => cards.toggleJourney(),
});

const labels3d = new Labels3D(REGION_COUNT, (region) => openNoteFor(region));

// rodapé: jogo, sobre, apagar, entrar/sair do cérebro
const zoomBtn = h('button', { class: 'dock-btn', type: 'button' });
zoomBtn.addEventListener('click', () => zoomTo(brain.getCamera().zoom > 1.6 ? 1 : ZOOM_INSIDE));
const playLink = h('a', { class: 'dock-link', href: GAME_URL, target: '_blank', rel: 'noopener' }, UI.footer.play, icons.arrowRight());
const aboutBtn = h('button', { class: 'dock-link', type: 'button', text: UI.footer.about });
aboutBtn.addEventListener('click', () => (cards.current === 'about' ? cards.close() : cards.show('about')));
const dock = h('footer', { class: 'dock' }, zoomBtn, h('nav', { class: 'dock-links', 'aria-label': BRAND.name }, playLink, aboutBtn));

const brackets = h('div', { class: 'brackets', 'aria-hidden': 'true' }, h('i', { class: 'bk bk-tl' }), h('i', { class: 'bk bk-tr' }), h('i', { class: 'bk bk-bl' }), h('i', { class: 'bk bk-br' }));
const rail = h('div', { class: 'rail' },
  h('div', { class: 'col col-left' }, synapses.el, signal.el),
  h('div', { class: 'col col-right' }, readout.el, compass.el));

hud.append(brackets, callout.el, labels3d.el, topbar.el, rail, cards.el, cards.noteEl, dock);
app.append(hud, flightLayer);

// ————————————————————————————————————————————————— estado → tela
function applyLevels() {
  const lv = regionLevels(state);
  for (let i = 0; i < REGION_COUNT; i++) brain.setRegionLevel(i, lv[i]);
  const lit = lv.filter((x) => x > 0).length;
  synapses.setActivity(0.12 + (lit / REGION_COUNT) * 0.6);
  signal.setEnergy(lit / REGION_COUNT);
}

let stats = computeStats(state, Date.now());
function applyStats() {
  const now = Date.now();
  stats = computeStats(state, now);
  synapses.setStats(String(stats.firedToday), String(stats.firedWeek), `${stats.regionsLit}/${REGION_COUNT}`);
  signal.setStats(String(stats.daysDone), fmtNum(stats.perDay), formatAgo(stats.lastPulseAt, now, UI.lastPulseNone));
  readout.set('signals', String(stats.signals));
  readout.set('top', stats.topRegion === null ? UI.readout.none : REGION_LABELS[stats.topRegion]);
  const counts = regionSignalCounts(state);
  labels3d.setData(REGION_LABELS.map((name, i) => ({
    name,
    count: pad3(counts[i]),
    notes: state.signals.filter((x) => x.region === i && x.text && x.kind !== 'move').slice(-2).map((x) => (x.text.length > 34 ? `${x.text.slice(0, 33)}…` : x.text)),
  })));
}

function commit(next: S.PortalState) {
  if (next === state) return;
  state = next;
  saveState(state);
  applyLevels();
  applyStats();
}

function applyTheme(theme: S.Theme, persist: boolean) {
  shownTheme = theme;
  root.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme]);
  brain.setTheme(theme);
  topbar.setTheme(theme);
  synapses.setTheme();
  signal.setTheme();
  compass.setTheme();
  if (persist) { state = S.setTheme(state, theme); saveState(state); }
}

// ————————————————————————————————————————————————— voo do texto + pulso
function regionPoint(region: number): { x: number; y: number } {
  const r = canvas.getBoundingClientRect();
  const p = brain.regionScreenPosition(region);
  return { x: r.left + p.x, y: r.top + p.y };
}

function launch(text: string, from: DOMRect, region: number, strength: number) {
  flyText(text, from, regionPoint(region), flightLayer).then(() => {
    brain.pulse(region, strength);
    synapses.burst(clock, strength);
    signal.spike(strength);
    floatPlus('+1', regionPoint(region), flightLayer);
  });
}

// ————————————————————————————————————————————————— câmera
let autoTimer = 0;
let holdAuto = false;
function resumeAutoSoon(ms = 2600) {
  window.clearTimeout(autoTimer);
  if (reduced) return; // quem pediu menos movimento gira o cérebro só com a mão
  autoTimer = window.setTimeout(() => { if (!holdAuto && !dragging) brain.setAutoRotate(true); }, ms);
}
function faceRegion(region: number) {
  brain.setAutoRotate(false);
  brain.setCamera(brain.regionView(region));
}
function zoomTo(z: number) {
  brain.setCamera({ zoom: Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z)) });
}

function onView(view: CardView, day: DayContent | null, noteRegion: number | null) {
  document.body.dataset.view = view;
  document.body.classList.toggle('has-note', noteRegion !== null && view === 'none');
  topbar.journeyBtn.setAttribute('aria-expanded', String(view === 'journey' || view === 'day' || view === 'done'));
  const region = day ? day.region : noteRegion;
  holdAuto = region !== null;
  if (region !== null) faceRegion(region);
  else resumeAutoSoon(900);
  layout();
}

function openNoteFor(region: number) {
  const d = dayByRegion(region);
  cards.openNote(region, REGION_LABELS[region], d?.noteHint ?? '');
}

// ————————————————————————————————————————————————— gestos no cérebro
let dragging = false;
let hoverRegion: number | null = null;
const pointers = new Map<number, { x: number; y: number }>();
let downAt: { x: number; y: number; t: number } | null = null;
let pinchDist = 0;
let moved = 0;

function local(e: PointerEvent | WheelEvent) {
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 && e.pointerType === 'mouse') return;
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 1) { downAt = { x: e.clientX, y: e.clientY, t: performance.now() }; moved = 0; }
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
    downAt = null;
  }
});
canvas.addEventListener('pointermove', (e) => {
  const prev = pointers.get(e.pointerId);
  if (!prev) {
    if (e.pointerType === 'mouse') queueHover(local(e));
    return;
  }
  const dx = e.clientX - prev.x;
  const dy = e.clientY - prev.y;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    const d = Math.hypot(a.x - b.x, a.y - b.y);
    if (pinchDist > 0) {
      const cam = brain.getCamera();
      brain.setCamera({ zoom: Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, cam.zoom * (d / pinchDist))) }, { immediate: true });
    }
    pinchDist = d;
    return;
  }
  moved += Math.abs(dx) + Math.abs(dy);
  if (!dragging && moved > 6) {
    dragging = true;
    brain.setAutoRotate(false);
    document.body.classList.add('is-dragging');
  }
  if (dragging) {
    const cam = brain.getCamera();
    const k = 0.32 / Math.max(1, cam.zoom * 0.6);
    brain.setCamera({ turn: (((cam.turn - dx * k) % 360) + 360) % 360, tilt: Math.max(-35, Math.min(60, cam.tilt + dy * k * 0.8)) }, { immediate: true });
  }
});
const endPointer = (e: PointerEvent) => {
  if (!pointers.has(e.pointerId)) return;
  pointers.delete(e.pointerId);
  if (pointers.size < 2) pinchDist = 0;
  if (pointers.size > 0) return;
  const wasDrag = dragging;
  dragging = false;
  document.body.classList.remove('is-dragging');
  if (wasDrag) { if (!holdAuto) resumeAutoSoon(); }
  else if (downAt && e.type === 'pointerup' && performance.now() - downAt.t < 600) {
    const p = local(e);
    const region = brain.pickRegion(p.x, p.y);
    if (region !== null) openNoteFor(region);
    else if (cards.currentNoteRegion !== null) cards.close();
  }
  downAt = null;
};
canvas.addEventListener('pointerup', endPointer);
canvas.addEventListener('pointercancel', endPointer);
canvas.addEventListener('pointerleave', () => { hoverRegion = null; canvas.style.cursor = ''; });
canvas.addEventListener('wheel', (e) => {
  e.preventDefault();
  const cam = brain.getCamera();
  const unit = e.deltaMode === 1 ? 32 : 1;
  brain.setCamera({ zoom: Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, cam.zoom * Math.exp(-e.deltaY * unit * 0.0016))) });
}, { passive: false });
canvas.addEventListener('dblclick', () => zoomTo(brain.getCamera().zoom > 1.6 ? 1 : ZOOM_INSIDE));
canvas.addEventListener('keydown', (e) => {
  const cam = brain.getCamera();
  const step = e.shiftKey ? 20 : 8;
  let used = true;
  if (e.key === 'ArrowLeft') brain.setCamera({ turn: (cam.turn + step) % 360 });
  else if (e.key === 'ArrowRight') brain.setCamera({ turn: (cam.turn - step + 360) % 360 });
  else if (e.key === 'ArrowUp') brain.setCamera({ tilt: Math.min(60, cam.tilt + step * 0.6) });
  else if (e.key === 'ArrowDown') brain.setCamera({ tilt: Math.max(-35, cam.tilt - step * 0.6) });
  else if (e.key === '+' || e.key === '=') zoomTo(cam.zoom * 1.2);
  else if (e.key === '-' || e.key === '_') zoomTo(cam.zoom / 1.2);
  else used = false;
  if (used) { e.preventDefault(); brain.setAutoRotate(false); if (!holdAuto) resumeAutoSoon(4000); }
});

let hoverQueued: { x: number; y: number } | null = null;
let hoverLast = 0;
function queueHover(p: { x: number; y: number }) { hoverQueued = p; }

// paralaxe do HUD
let ptx = 0, pty = 0, sx = 0, sy = 0;
window.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return;
  ptx = (e.clientX / window.innerWidth) * 2 - 1;
  pty = (e.clientY / window.innerHeight) * 2 - 1;
}, { passive: true });

// ————————————————————————————————————————————————— layout
let compact = false;
function layout() {
  const w = window.innerWidth;
  const hgt = window.innerHeight;
  compact = w < 860 || w / hgt < 1.18;
  document.body.classList.toggle('is-compact', compact);
  const u = compact ? Math.min(w / 400, hgt / 760) : Math.min(w / 1080, hgt / 608);
  const unit = Math.max(0.82, u);
  root.style.setProperty('--u', `${unit.toFixed(4)}px`);
  callout.setUnit(unit);
  brain.resize();
  if (!compact) {
    brain.setFraming({ scale: 1, offsetX: 0, offsetY: -0.012 });
    return;
  }
  // em telas estreitas o cérebro sobe e encolhe para caber acima dos painéis
  const cardOpen = cards.current !== 'none' || cards.currentNoteRegion !== null;
  const fit = Math.min(1, (w * 0.9) / (hgt * 0.7));
  const landscape = w > hgt;
  brain.setFraming(landscape
    ? { scale: Math.min(1, fit * 1.5), offsetX: 0, offsetY: -0.04 }
    : { scale: fit * (cardOpen ? 0.86 : 1), offsetX: 0, offsetY: cardOpen ? -0.27 : -0.17 });
}
window.addEventListener('resize', layout);
window.visualViewport?.addEventListener('resize', layout);

// ————————————————————————————————————————————————— laço
let clock = 0;
let last = performance.now();
let statsTimer = 0;
let frontRegion: number | null = null;
let frontCandidate: number | null = null;
let frontSince = 0;
let prevTurn = START_CAMERA.turn;
let prevTilt = START_CAMERA.tilt;
const cache: RegionScreen[] = [];

function pickFront(now: number): number | null {
  let best: number | null = null;
  let bestDepth = Infinity;
  for (let i = 0; i < REGION_COUNT; i++) {
    const p = cache[i];
    if (p.visible && p.depth < bestDepth) { bestDepth = p.depth; best = i; }
  }
  if (best !== frontCandidate) { frontCandidate = best; frontSince = now; }
  if (frontRegion === null || (best !== frontRegion && now - frontSince > 0.9)) frontRegion = best;
  return frontRegion;
}

function frame(ms: number) {
  const dt = Math.min(0.1, Math.max(0, (ms - last) / 1000));
  last = ms;
  clock += dt;

  const cam = brain.getCamera();
  readout.set('turn', fmtDeg(cam.turn), cam.turn / 360);
  readout.set('tilt', fmtDeg(cam.tilt, true), (cam.tilt + 60) / 120);
  readout.set('zoom', `${fmtNum(cam.zoom, 2)}×`, (cam.zoom - 0.5) / (ZOOM_MAX - 0.5));
  const lights = 6 + synapses.firingCount + stats.regionsLit * 5;
  readout.set('lights', pad3(lights), lights / 60);
  // a barra superior balança com a velocidade do giro
  if (!reduced && !compact && dt > 0) {
    const dTurn = ((cam.turn - prevTurn + 540) % 360) - 180;
    topbar.sway(dTurn / dt, (cam.tilt - prevTilt) / dt, dt);
  }
  prevTurn = cam.turn;
  prevTilt = cam.tilt;
  compass.frame(cam.turn);
  synapses.frame(clock, dt);
  signal.frame(dt);

  const inside = cam.zoom > 1.6;
  if ((inside ? '1' : '0') !== zoomBtn.dataset.inside) {
    zoomBtn.dataset.inside = inside ? '1' : '0';
    zoomBtn.replaceChildren(inside ? icons.zoomOut() : icons.zoomIn(), inside ? UI.footer.zoomOut : UI.footer.zoomIn);
    document.body.classList.toggle('is-inside', inside);
  }

  for (let i = 0; i < REGION_COUNT; i++) cache[i] = brain.regionScreenPosition(i);
  if (hoverQueued && ms - hoverLast > 70) {
    hoverLast = ms;
    hoverRegion = dragging ? null : brain.pickRegion(hoverQueued.x, hoverQueued.y);
    canvas.style.cursor = hoverRegion !== null ? 'pointer' : '';
    hoverQueued = null;
  }
  const day = cards.currentDay;
  const focus = cards.currentNoteRegion ?? (day ? day.region : null) ?? hoverRegion ?? pickFront(clock);
  brain.setActiveRegion(focus);
  signal.setRegionName(focus === null ? UI.signal.idle : REGION_LABELS[focus]);
  const rect = canvas.getBoundingClientRect();
  const fp = focus === null ? null : cache[focus];
  callout.frame(
    focus === null || !brainOk || inside ? null : REGION_LABELS[focus],
    fp ? { x: rect.left + fp.x, y: rect.top + fp.y } : null,
    dt,
  );
  labels3d.frame(cam.zoom, (i) => cache[i], dt);

  // paralaxe: segue o ponteiro; sem ponteiro, deriva devagar
  const idleX = reduced ? 0 : Math.sin(clock * 0.21) * 0.35;
  const idleY = reduced ? 0 : Math.sin(clock * 0.17 + 1.3) * 0.3;
  const k = 1 - Math.exp(-dt * 3.2);
  sx += ((ptx || idleX) - sx) * k;
  sy += ((pty || idleY) - sy) * k;
  hud.style.setProperty('--px', sx.toFixed(4));
  hud.style.setProperty('--py', sy.toFixed(4));

  statsTimer += dt;
  if (statsTimer > 20) { statsTimer = 0; applyStats(); }
  requestAnimationFrame(frame);
}

// ————————————————————————————————————————————————— partida
document.title = BRAND.pageTitle;
applyTheme(state.theme, false);
// se a página hospedeira trocar o tema depois, o cérebro e os painéis acompanham
new MutationObserver(() => {
  const t = root.dataset.theme;
  if (t === 'light' || t === 'dark') { if (t !== shownTheme) applyTheme(t, false); }
  else root.dataset.theme = shownTheme;
}).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
applyLevels();
applyStats();
layout();
brain.setCamera(START_CAMERA, { immediate: true });
if (reduced) brain.setAutoRotate(false);
brain.start();
requestAnimationFrame((ms) => { last = ms; frame(ms); });

playIntro(app, {
  words: BRAND.introWords,
  full: !state.introSeen,
  userTheme: state.theme,
  setTheme: (t) => applyTheme(t, false),
  onDone: () => {
    synapses.reveal(clock);
    if (!state.introSeen) { state = S.markIntroSeen(state); saveState(state); }
    // primeira tela já em estado de uso: convite para quem não começou, anel para quem já está na jornada
    window.setTimeout(() => {
      if (cards.current !== 'none' || cards.currentNoteRegion !== null) return;
      cards.show(S.journeyStatus(state) === 'not-started' ? 'journey' : 'gauge');
    }, 700);
  },
});

// para testes e screenshots
(window as unknown as Record<string, unknown>).__portal = {
  brain, cards, get state() { return state; }, commit, DAYS,
};
