import './fonts.css';
import './style.css';

import { BrainView } from './brain/BrainView';
import { REGION_COUNT, type BrainViewApi, type RegionScreen } from './brain/contract';
import { NullBrain } from './brain/NullBrain';
import { BRAND, DAYS, GAME_URL, REGION_LABELS, UI, dayByRegion, type DayContent } from './content';
import { leftSlop, tapSlop } from './gesture';
import { Callout } from './hud/callout';
import { Cards, type CardView } from './hud/cards';
import { Compass } from './hud/compass';
import { h } from './hud/dom';
import { floatPlus, flyText } from './hud/flight';
import { icons } from './hud/icons';
import { playIntro } from './hud/intro';
import { Labels3D } from './hud/labels3d';
import { ReadoutPanel } from './hud/readout';
import { SignalPanel } from './hud/signal';
import { SynapsesPanel } from './hud/synapses';
import { Topbar } from './hud/topbar';
import { fitFraming, isCompact, shownParts, tiltedBox, type Box } from './layout';
import * as S from './state';
import { computeStats, fmtDeg, fmtNum, formatAgo, pad3, regionLevels, regionSignalCounts } from './stats';
import { STORAGE_KEY, Store } from './storage';

const ZOOM_MIN = 0.75;
const ZOOM_MAX = 4.2;
const ZOOM_INSIDE = 3.1;
/** Pose de abertura: vista lateral, com a frente do cérebro à esquerda. */
const START_CAMERA = { turn: 65, tilt: 6, zoom: 1 };
const THEME_COLOR = { dark: '#070608', light: '#f1eff4' };

const root = document.documentElement;
const app = document.getElementById('app') as HTMLElement;
const canvas = document.getElementById('brain') as HTMLCanvasElement;

// ————————————————————————————————————————————————— estado e tema
const markOf = (v: string | undefined): S.Theme | null => (v === 'light' || v === 'dark' ? v : null);
// Tema: vale a escolha que a pessoa fez na chave (salva); sem escolha, a marca que a página hospedeira pôs
// na raiz (data-theme); sem marca, o escuro. Só a chave grava uma escolha.
let hostTheme = markOf(root.dataset.theme);
const themeFor = (s: S.PortalState): S.Theme => s.theme ?? hostTheme ?? 'dark';
const store = new Store();
let state = store.load();
/** tema que está na tela agora (na abertura ele alterna sem mudar a escolha salva) */
let shownTheme: S.Theme = themeFor(state);
root.dataset.theme = shownTheme;
/** a abertura terminou: daí em diante o tema na tela acompanha o estado */
let introDone = false;

// Menos movimento (pedido no sistema, acompanhado ao vivo) ou pausa (o botão do rodapé, só nesta visita):
// o cérebro não gira sozinho e os painéis ficam parados.
const motionQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
let reduced = motionQuery?.matches ?? false;
let paused = false;
const still = () => reduced || paused;

// ————————————————————————————————————————————————— cérebro
let brain: BrainViewApi;
let brainOk = true;
try {
  brain = new BrainView(canvas, { seed: 7, theme: shownTheme });
} catch (err) {
  console.warn('[portal] WebGL indisponível:', err);
  brainOk = false;
  brain = new NullBrain(canvas);
  app.append(h('p', { class: 'no-webgl', role: 'status', text: UI.noWebgl }));
}
// o cérebro recebe as setas e o + e −: para leitores de tela é uma aplicação, com as teclas descritas
canvas.setAttribute('aria-label', UI.canvasAlt);
canvas.setAttribute('aria-roledescription', UI.canvasRole);
canvas.setAttribute('aria-describedby', 'brain-keys');
app.append(h('p', { class: 'sr-only', id: 'brain-keys', text: UI.canvasKeys }));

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
  start: () => { commit((s) => S.startJourney(s, Date.now())); },
  sendStep: (kind, day, text, source) => {
    const from = source.getBoundingClientRect();
    if (!commit((s) => S.sendStep(s, kind, day.day, day.region, text, Date.now()))) return false;
    launch(kind === 'move' ? day.label : text, from, day.region, kind === 'answer' ? 1 : 0.7);
    return true;
  },
  sendNote: (region, text, source) => {
    const from = source.getBoundingClientRect();
    if (!commit((s) => S.sendNote(s, region, text, Date.now()))) return false;
    launch(text, from, region, 0.6);
    return true;
  },
  resetJourney: () => { commit(S.resetJourney); },
  resetAll: () => { commit(S.resetAll); },
  fallbackFocus: () => topbar.journeyBtn,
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
  onTheme: () => {
    const t: S.Theme = shownTheme === 'dark' ? 'light' : 'dark';
    commit((s) => S.setTheme(s, t));
    applyTheme(t);
  },
  onJourney: () => cards.toggleJourney(),
});

// rótulos das regiões, na ordem dos dias para o Tab; com o foco do teclado, o cérebro vira para a região
const labels3d = new Labels3D(REGION_COUNT, (region) => openNoteFor(region), (region) => onLabelFocus(region), DAYS.map((d) => d.region));

// rodapé: entrar/sair do cérebro; jogo, sobre e pausa
const zoomBtn = h('button', { class: 'dock-btn', type: 'button' });
zoomBtn.addEventListener('click', () => zoomTo(brain.getCamera().zoom > 1.6 ? 1 : ZOOM_INSIDE));
const playLink = h('a', { class: 'dock-link', href: GAME_URL, target: '_blank', rel: 'noopener' }, UI.footer.play, icons.arrowRight());
const aboutBtn = h('button', { class: 'dock-link', type: 'button', text: UI.footer.about });
aboutBtn.addEventListener('click', () => (cards.current === 'about' ? cards.close() : cards.show('about')));
const pauseBtn = h('button', { class: 'dock-link dock-pause', type: 'button', 'aria-pressed': 'false' });
pauseBtn.addEventListener('click', () => setPaused(!paused));
const dock = h('footer', { class: 'dock' }, zoomBtn, h('nav', { class: 'dock-links', 'aria-label': BRAND.name }, playLink, aboutBtn, pauseBtn));

// o disco da jornada, o título (visão geral) e "Sobre" abrem e fecham cartões no palco
cards.el.id = 'card-stage';
for (const b of [topbar.journeyBtn, topbar.homeBtn, aboutBtn]) {
  b.setAttribute('aria-controls', cards.el.id);
  b.setAttribute('aria-expanded', 'false');
}

const brackets = h('div', { class: 'brackets', 'aria-hidden': 'true' }, h('i', { class: 'bk bk-tl' }), h('i', { class: 'bk bk-tr' }), h('i', { class: 'bk bk-bl' }), h('i', { class: 'bk bk-br' }));
const colLeft = h('div', { class: 'col col-left' }, synapses.el, signal.el);
const colRight = h('div', { class: 'col col-right' }, readout.el, compass.el);
const rail = h('div', { class: 'rail' }, colLeft, colRight);

hud.append(brackets, callout.el, labels3d.el, topbar.el, rail, cards.el, cards.noteEl, cards.liveEl, dock);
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

/**
 * Muda o estado. A ação parte do que está salvo agora, não da cópia desta aba: outra aba aberta pode ter
 * mudado algo desde então, e gravar a cópia velha apagaria isso. Devolve false se a ação não mudou nada.
 */
function commit(action: (s: S.PortalState) => S.PortalState): boolean {
  const { base, next } = store.update(state, action);
  adopt(base);
  if (next === base) return false;
  state = next;
  applyLevels();
  applyStats();
  return true;
}

/** Passa a mostrar `fresh` (o que está salvo) se ele difere do que esta aba tem: tema, regiões, números e cartão acompanham. */
function adopt(fresh: S.PortalState) {
  if (S.sameState(fresh, state)) return;
  const themeChanged = themeFor(fresh) !== themeFor(state);
  state = fresh;
  if (themeChanged && introDone) applyTheme(themeFor(state));
  applyLevels();
  applyStats();
  cards.refresh();
}

/** Outra aba gravou, ou esta voltou (do cache do navegador, de segundo plano): relê o que está salvo. */
function syncFromStorage() {
  const fresh = store.read();
  if (fresh) adopt(fresh);
}

/** Mostra um tema. Não grava nada: a escolha só é salva pela chave (onTheme). */
function applyTheme(theme: S.Theme) {
  shownTheme = theme;
  root.dataset.theme = theme;
  document.querySelector('meta[name="theme-color"]')?.setAttribute('content', THEME_COLOR[theme]);
  brain.setTheme(theme);
  topbar.setTheme(theme);
  synapses.setTheme();
  signal.setTheme();
  compass.setTheme();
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
    synapses.burst(strength);
    signal.spike(strength);
    floatPlus('+1', regionPoint(region), flightLayer);
  });
}

// ————————————————————————————————————————————————— câmera e movimento
let autoTimer = 0;
/** um cartão de dia ou uma nota mantém o cérebro virado para a sua região */
let holdAuto = false;
/** região do rótulo com o foco do teclado: o cérebro fica virado para ela */
let labelRegion: number | null = null;
let dragging = false;
const autoHeld = () => holdAuto || labelRegion !== null || dragging;
function resumeAutoSoon(ms = 2600) {
  window.clearTimeout(autoTimer);
  if (still()) return; // com menos movimento ou em pausa, o cérebro gira só com a mão
  autoTimer = window.setTimeout(() => { if (!autoHeld() && !still()) brain.setAutoRotate(true); }, ms);
}
function faceRegion(region: number) {
  brain.setAutoRotate(false);
  brain.setCamera(brain.regionView(region));
}
function zoomTo(z: number) {
  brain.setCamera({ zoom: Math.max(ZOOM_MIN, Math.min(ZOOM_MAX, z)) });
}

/** Menos movimento ou pausa: para o giro sozinho, congela os painéis e as animações sem fim. Fora disso, volta tudo. */
function applyMotion() {
  document.body.classList.toggle('is-paused', paused);
  synapses.setReduced(still());
  signal.setReduced(still());
  if (still()) { window.clearTimeout(autoTimer); brain.setAutoRotate(false); }
  else if (!autoHeld()) resumeAutoSoon(900);
}

/** Pausa só desta visita (não é salva). O texto diz o que o botão faz; aria-pressed, se a pausa está ligada. */
function setPaused(on: boolean) {
  paused = on;
  pauseBtn.setAttribute('aria-pressed', String(on));
  labelPause();
  applyMotion();
}
/** Nas telas estreitas o texto do botão de pausa encurta, para caber no rodapé. */
function labelPause() {
  const f = UI.footer;
  const text = paused ? (compact ? f.resumeShort : f.resume) : (compact ? f.pauseShort : f.pause);
  if (pauseBtn.textContent !== text) pauseBtn.textContent = text;
}

function onView(view: CardView, day: DayContent | null, noteRegion: number | null) {
  document.body.dataset.view = view;
  document.body.classList.toggle('has-note', noteRegion !== null && view === 'none');
  topbar.journeyBtn.setAttribute('aria-expanded', String(view === 'journey' || view === 'day' || view === 'done'));
  topbar.homeBtn.setAttribute('aria-expanded', String(view === 'gauge'));
  aboutBtn.setAttribute('aria-expanded', String(view === 'about'));
  const region = day ? day.region : noteRegion;
  holdAuto = region !== null;
  if (region !== null) faceRegion(region);
  else if (labelRegion !== null) faceRegion(labelRegion);
  else resumeAutoSoon(900);
  layout();
}

/** Um rótulo de região ganhou (ou perdeu) o foco do teclado: o cérebro vira para ela; depois, volta ao que mostrava. */
function onLabelFocus(region: number | null) {
  labelRegion = region;
  if (region !== null) { window.clearTimeout(autoTimer); faceRegion(region); return; }
  const back = cards.currentNoteRegion ?? cards.currentDay?.region ?? null;
  if (back !== null) faceRegion(back);
  else resumeAutoSoon();
}

function openNoteFor(region: number) {
  const d = dayByRegion(region);
  cards.openNote(region, REGION_LABELS[region], d?.noteHint ?? '');
}

// ————————————————————————————————————————————————— gestos no cérebro
let hoverRegion: number | null = null;
let hoverQueued: { x: number; y: number } | null = null;
let hoverLast = 0;
const pointers = new Map<number, { x: number; y: number }>();
/** onde e quando o toque começou, e quanto ele pode andar e ainda ser toque */
let downAt: { x: number; y: number; t: number; slop: number } | null = null;
let pinchDist = 0;

function local(e: PointerEvent | WheelEvent) {
  const r = canvas.getBoundingClientRect();
  return { x: e.clientX - r.left, y: e.clientY - r.top };
}

canvas.addEventListener('pointerdown', (e) => {
  if (e.button !== 0 && e.pointerType === 'mouse') return;
  canvas.setPointerCapture(e.pointerId);
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (pointers.size === 1) downAt = { x: e.clientX, y: e.clientY, t: performance.now(), slop: tapSlop(e.pointerType) };
  if (pointers.size === 2) {
    const [a, b] = [...pointers.values()];
    pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
    downAt = null;
  }
});
canvas.addEventListener('pointermove', (e) => {
  const prev = pointers.get(e.pointerId);
  if (!prev) {
    if (e.pointerType === 'mouse') hoverQueued = local(e);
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
  if (!dragging && downAt && leftSlop(downAt, e.clientX, e.clientY)) {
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
  if (pointers.size === 1 && !dragging) {
    // a pinça acabou e um dedo ficou: ele ainda pode girar, mas soltá-lo não vale como toque
    const [p] = [...pointers.values()];
    downAt = { x: p.x, y: p.y, t: -Infinity, slop: tapSlop('touch') };
  }
  if (pointers.size > 0) return;
  const wasDrag = dragging;
  dragging = false;
  document.body.classList.remove('is-dragging');
  if (wasDrag) { if (!autoHeld()) resumeAutoSoon(); }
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
// um ponto ainda na fila (o último movimento antes de sair) não pode reacender a região depois que o ponteiro saiu
canvas.addEventListener('pointerleave', () => { hoverRegion = null; hoverQueued = null; canvas.style.cursor = ''; });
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
  if (used) { e.preventDefault(); brain.setAutoRotate(false); if (!autoHeld()) resumeAutoSoon(4000); }
});

// paralaxe do HUD
let ptx = 0, pty = 0, sx = 0, sy = 0;
window.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse') return;
  ptx = (e.clientX / window.innerWidth) * 2 - 1;
  pty = (e.clientY / window.innerHeight) * 2 - 1;
}, { passive: true });

// ————————————————————————————————————————————————— layout
let compact = false;
/** canto do canvas do cérebro na janela: medido no layout, não a cada quadro */
let canvasX = 0;
let canvasY = 0;
/** unidade do HUD (--u) em px */
let unitPx = 1;
// a mesma condição do CSS que troca o trilho de painéis pela faixa de números
const shortQuery = typeof matchMedia === 'function' ? matchMedia('(max-height: 520px)') : null;

/** Painéis que o CSS esconde agora (as mesmas condições de style.css) não desenham nem escrevem a cada quadro. */
let leftShown = true;
let readoutShown = true;
/** valores da Leitura escritos por último, arredondados como aparecem (NaN = escrever de novo) */
const roShown = { turn: NaN, tilt: NaN, zoom: NaN, lights: NaN };
/** paralaxe escrita por último em --px/--py, em milésimos (NaN = escrever de novo) */
let pxKey = NaN;
let pyKey = NaN;
/** paralaxe que está no CSS agora (-1..1): o vidro que os rótulos evitam anda com ela */
let pxNow = 0;
let pyNow = 0;
/**
 * Acompanha o que o CSS esconde (`shownParts`, com as mesmas condições): os painéis escondidos não desenham
 * nem escrevem a cada quadro. Se o foco estava num controle que some, ele passa para o cartão (ou a nota),
 * em vez de cair no <body>.
 */
function syncHidden() {
  const b = document.body;
  const shown = shownParts(compact, b.dataset.view ?? '', b.classList.contains('has-note'));
  leftShown = shown.left;
  synapses.setVisible(leftShown);
  signal.setVisible(leftShown);
  if (shown.readout && !readoutShown) roShown.turn = roShown.tilt = roShown.zoom = roShown.lights = NaN;
  readoutShown = shown.readout;
  const gone = shown.gone === 'rail-dock' ? [rail, dock] : shown.gone === 'zoom' ? [zoomBtn] : [];
  const a = document.activeElement;
  if (a instanceof HTMLElement && gone.some((g) => g.contains(a))) {
    (cards.el.querySelector<HTMLElement>('.card') ?? cards.noteEl.querySelector<HTMLElement>('.note-input'))?.focus({ preventScroll: true });
  }
}

function layout() {
  const w = window.innerWidth;
  const hgt = window.innerHeight;
  const wasCompact = compact;
  compact = isCompact(w, hgt);
  // nas telas estreitas a paralaxe não vale (as colunas viram trilho): ao voltar ao palco, ela é reescrita
  if (compact !== wasCompact) pxKey = pyKey = NaN;
  // celular deitado: os cartões e a nota encostam à direita e o cérebro fica no espaço livre à esquerda
  const side = compact && w > hgt;
  document.body.classList.toggle('is-compact', compact);
  document.body.classList.toggle('is-landscape', side);
  labelPause();
  const u = compact ? Math.min(w / 400, hgt / 760) : Math.min(w / 1080, hgt / 608);
  const unit = Math.max(0.82, u);
  unitPx = unit;
  root.style.setProperty('--u', `${unit.toFixed(4)}px`);
  callout.setUnit(unit);
  brain.resize();
  const cr = canvas.getBoundingClientRect();
  canvasX = cr.left;
  canvasY = cr.top;
  syncHidden();
  fitBrain(w, hgt, side);
  measureChrome();
}

/** Enquadramento do cérebro: no palco, o de sempre; nas telas estreitas, no espaço que a barra, os painéis e o cartão deixam. */
function fitBrain(w: number, hgt: number, side: boolean) {
  if (!compact) {
    brain.setFraming({ scale: 1, offsetX: 0, offsetY: -0.012 });
    return;
  }
  const cardOpen = cards.current !== 'none' || cards.currentNoteRegion !== null;
  if (!cardOpen && (shortQuery?.matches ?? hgt <= 520)) {
    // tela baixa: a faixa de números fica embaixo e o cérebro inteiro cabe entre a barra e ela
    const top = topbar.el.getBoundingClientRect().bottom;
    brain.setFraming(fitFraming(w, hgt, { left: 0, top, right: w, bottom: rail.getBoundingClientRect().top }));
    return;
  }
  const fit = Math.min(1, (w * 0.9) / (hgt * 0.7));
  if (!side) {
    // em pé, o cérebro sobe e encolhe para caber acima dos painéis e da folha do cartão
    brain.setFraming({ scale: fit * (cardOpen ? 0.86 : 1), offsetX: 0, offsetY: cardOpen ? -0.27 : -0.17 });
    return;
  }
  if (!cardOpen) {
    brain.setFraming({ scale: Math.min(1, fit * 1.5), offsetX: 0, offsetY: -0.04 });
    return;
  }
  // o cérebro inteiro cabe entre a barra, a borda esquerda e o cartão (ou a nota) à direita
  const panel = (cards.current !== 'none' ? cards.el : cards.noteEl).getBoundingClientRect();
  const top = topbar.el.getBoundingClientRect().bottom;
  brain.setFraming(fitFraming(w, hgt, { left: 0, top, right: panel.left, bottom: hgt }));
}
window.addEventListener('resize', layout);
window.visualViewport?.addEventListener('resize', layout);

// ————————————————————————————————————————————————— vidro que os rótulos evitam
/**
 * Um pedaço de vidro: a caixa sem a paralaxe (`fx`, `fy`: px por unidade de --px/--py), onde ele está agora (`now`) e
 * o lugar que ocupa até onde ainda vai (`ahead`). Só a barra balança (`sway`): nos outros, `ahead` é a própria `now`.
 */
interface Chrome { base: Box; fx: number; fy: number; sway: boolean; now: Box; ahead: Box }
const chrome: Chrome[] = [];
/** a perspectiva do balanço da barra (o `perspective()` dela no CSS) */
const BAR_PERSPECTIVE = 900;
/** a barra no balanço para onde a mola puxa (rascunho reaproveitado a cada quadro) */
const barAim: Box = { left: 0, top: 0, right: 0, bottom: 0 };

/**
 * Quanto a subida da entrada (`rise`, que anda no `translate`) ainda desloca `el` agora, em px para baixo: a dele e a
 * dos pais dentro do HUD (os links do rodapé sobem com ele). Fora dela (acabada, ou sem ela) é 0: nenhum elemento com
 * a subida usa o `translate` para outra coisa.
 */
function riseOffset(el: Element): number {
  let y = 0;
  for (let n: Element | null = el; n && n !== hud; n = n.parentElement) {
    const cs = getComputedStyle(n);
    if (!cs.animationName.split(',').some((a) => a.trim() === 'rise')) continue;
    const t = cs.translate;
    if (t && t !== 'none') y += parseFloat(t.split(' ')[1] ?? '0') || 0;
  }
  return y;
}

/**
 * Guarda a caixa de um elemento em px da camada dos rótulos, sem a paralaxe de agora (`fx`, `fy`: px por unidade
 * de --px/--py) e com `pad` de folga em volta. Medida no meio da subida da entrada (a bússola que volta ao palco
 * depois do celular, as colunas ao abrir a página), a caixa vai de onde ele está até onde para: o caminho todo
 * fica vidro até o `animationend`, que mede de novo.
 */
function addChrome(el: Element, fx = 0, fy = 0, pad = 0, padY = pad) {
  const r = el.getBoundingClientRect();
  if (r.width <= 0 || r.height <= 0) return;
  const dx = fx * pxNow + canvasX;
  const dy = fy * pyNow + canvasY;
  const rise = riseOffset(el);
  const now = { left: r.left - dx - pad, top: r.top - dy - padY - Math.max(0, rise), right: r.right - dx + pad, bottom: r.bottom - dy + padY - Math.min(0, rise) };
  chrome.push({ base: { ...now }, fx, fy, sway: false, now, ahead: now });
}

/**
 * A barra superior entra pela caixa do layout, que ignora o transform e o translate (sem o balanço, a paralaxe e a
 * subida da entrada), centrada como o translateX(-50%) a deixa. No meio da subida (ao abrir a página), a caixa desce
 * até onde a barra está, como em `addChrome`. O balanço (`sway`) e a paralaxe entram em `placeChrome`.
 */
function addBar(hudLeft: number, hudTop: number, sway: boolean, fx: number, fy: number) {
  const el = topbar.el;
  if (el.offsetWidth <= 0 || el.offsetHeight <= 0) return;
  // os valores usados do layout, com a fração (os offset* vêm arredondados); a barra é filha direta do HUD
  const cs = getComputedStyle(el);
  const w = parseFloat(cs.width);
  const hh = parseFloat(cs.height);
  const left = hudLeft + parseFloat(cs.left) - w / 2 - canvasX;
  const top = hudTop + parseFloat(cs.top) - canvasY;
  const rise = riseOffset(el);
  const base = { left, top: top + Math.min(0, rise), right: left + w, bottom: top + hh + Math.max(0, rise) };
  chrome.push({ base, fx, fy, sway, now: { ...base }, ahead: { ...base } });
}

/**
 * Põe o vidro onde a paralaxe de agora o deixa e a barra onde o balanço a leva, sem ler o layout (vale a cada quadro).
 * A barra gira em volta do centro com a perspectiva do CSS (`tiltedBox`): `now` é a caixa dela agora e `ahead` junta a
 * do balanço para onde a mola puxa, para os rótulos saírem antes de ela chegar (no começo de um arrasto, na volta).
 */
function placeChrome() {
  for (const c of chrome) {
    const dx = c.fx * pxNow;
    const dy = c.fy * pyNow;
    const b = c.base;
    const now = c.now;
    if (!c.sway) {
      now.left = b.left + dx;
      now.right = b.right + dx;
      now.top = b.top + dy;
      now.bottom = b.bottom + dy;
      continue;
    }
    const cx = (b.left + b.right) / 2 + dx;
    const cy = (b.top + b.bottom) / 2 + dy;
    const w = b.right - b.left;
    const hh = b.bottom - b.top;
    tiltedBox(cx, cy, w, hh, topbar.tiltX, topbar.tiltY, topbar.tiltZ, BAR_PERSPECTIVE, now);
    tiltedBox(cx, cy, w, hh, topbar.aimX, topbar.aimY, topbar.aimZ, BAR_PERSPECTIVE, barAim);
    // 1 px de folga: os ângulos vão para o CSS arredondados
    now.left -= 1; now.top -= 1; now.right += 1; now.bottom += 1;
    const a = c.ahead;
    a.left = Math.min(now.left, barAim.left - 1);
    a.top = Math.min(now.top, barAim.top - 1);
    a.right = Math.max(now.right, barAim.right + 1);
    a.bottom = Math.max(now.bottom, barAim.bottom + 1);
  }
}

/**
 * Vidro do HUD à vista, que os rótulos de dentro do cérebro evitam (para nenhum texto ficar meio por baixo dele): no
 * palco a barra, os painéis, a bússola, o botão de zoom e os links do rodapé; nas telas estreitas a barra, o trilho de
 * painéis e o rodapé; e o cartão ou a nota, quando abertos. O que está à vista sai de `shownParts` (as mesmas condições
 * do CSS); o que sai esmaecendo continua vidro até sumir de vez (o `visibility: hidden` do fim do esmaecer; o
 * `transitionend` dele mede de novo). Medido no layout, quando um deles muda de tamanho (ResizeObserver) e quando
 * acaba de subir ao entrar (`animationend`), nunca a cada quadro. A paralaxe move a barra e as colunas alguns px com
 * o ponteiro, e a barra ainda balança com o giro: a caixa fica guardada sem os dois e anda junto (`placeChrome`). Sem
 * movimento (a preferência do sistema), o CSS não aplica nem a paralaxe nem o balanço, e o vidro também não.
 */
function measureChrome() {
  const b = document.body;
  const view = b.dataset.view ?? '';
  const note = b.classList.contains('has-note');
  const shown = shownParts(compact, view, note);
  const u = unitPx;
  const moving = !compact && !reduced;
  const leaving = (e: Element) => getComputedStyle(e).visibility !== 'hidden';
  chrome.length = 0;
  const hr = hud.getBoundingClientRect();
  // os mesmos fatores do CSS: a barra anda 8u × 4u com a paralaxe, as colunas 6u × 3u
  addBar(hr.left, hr.top, moving, moving ? u * -8 : 0, moving ? u * -4 : 0);
  if (compact) {
    for (const e of [rail, dock]) if (shown.gone !== 'rail-dock' || leaving(e)) addChrome(e);
  } else {
    const f = moving ? u : 0;
    const cols: Element[] = [compass.el];
    if (shown.left || leaving(synapses.el)) cols.push(synapses.el, signal.el);
    if (shown.readout || leaving(readout.el)) cols.push(readout.el);
    for (const e of cols) addChrome(e, f * -6, f * -3);
    if (shown.gone !== 'zoom' || leaving(zoomBtn)) addChrome(zoomBtn);
    for (const e of [playLink, aboutBtn, pauseBtn]) addChrome(e);
  }
  // o cartão e a nota entram subindo 10u: a folga cobre o caminho
  const card = view !== 'none' ? cards.el.querySelector('.card') : null;
  if (card) addChrome(card, 0, 0, 0, u * 10);
  if (note) addChrome(cards.noteEl, 0, 0, 0, u * 10);
  placeChrome();
  const bounds = { left: -canvasX, top: -canvasY, right: window.innerWidth - canvasX, bottom: window.innerHeight - canvasY };
  labels3d.setObstacles(chrome.map((c) => c.ahead), bounds, chrome.map((c) => c.now));
}
// o vidro que sai esmaecendo (as colunas com a nota, a Leitura e o botão de zoom com um cartão, o trilho no celular)
// some de vez no fim: mede de novo
hud.addEventListener('transitionend', (e) => { if (e.propertyName === 'visibility') measureChrome(); });
// o vidro que entra subindo (`rise` na barra, nas colunas, na bússola e no rodapé; `card-in` no cartão e na nota) pode
// ter sido medido no meio do caminho: quando ele para, mede de novo, já parado (nada mais mediria sem a janela mudar)
hud.addEventListener('animationend', (e) => { if (e.animationName === 'rise' || e.animationName === 'card-in') measureChrome(); });
// o vidro muda de tamanho sem mudar a janela (fontes carregadas, o texto da pausa, a nota que abre): mede de novo.
// O cartão é refeito a cada desenho: o observador passa para o novo
const chromeWatch = typeof ResizeObserver === 'function' ? new ResizeObserver(() => measureChrome()) : null;
let watchedCard: Element | null = null;
if (chromeWatch) {
  for (const e of [topbar.el, synapses.el, signal.el, readout.el, compass.el, zoomBtn, playLink, aboutBtn, pauseBtn, rail, dock, cards.noteEl]) chromeWatch.observe(e);
  new MutationObserver(() => {
    const c = cards.el.querySelector('.card');
    if (c === watchedCard) return;
    if (watchedCard) chromeWatch.unobserve(watchedCard);
    watchedCard = c;
    if (c) chromeWatch.observe(c);
  }).observe(cards.el, { childList: true });
}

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

/** onde a linha-guia aponta (px da janela); reaproveitado a cada quadro */
const calloutAt = { x: 0, y: 0 };
const cachedPos = (i: number) => cache[i];
/** só a barra, as colunas e os cantos usam --px/--py: escrever neles (e não no HUD todo) restringe o recálculo */
const parallaxTargets = [brackets, topbar.el, colLeft, colRight];

/** Leitura: formata e escreve só o que mudou, arredondado como aparece. */
function writeReadout(turn: number, tilt: number, zoom: number) {
  const t = Math.round(turn * 10);
  if (t !== roShown.turn) { roShown.turn = t; readout.set('turn', fmtDeg(t / 10), turn / 360); }
  const i = Math.round(tilt * 10);
  if (i !== roShown.tilt) { roShown.tilt = i; readout.set('tilt', fmtDeg(i / 10, true), (tilt + 60) / 120); }
  const z = Math.round(zoom * 100);
  if (z !== roShown.zoom) { roShown.zoom = z; readout.set('zoom', `${fmtNum(z / 100, 2)}×`, (zoom - 0.5) / (ZOOM_MAX - 0.5)); }
  const lights = 6 + synapses.firingCount + stats.regionsLit * 5;
  if (lights !== roShown.lights) { roShown.lights = lights; readout.set('lights', pad3(lights), lights / 60); }
}

function frame(ms: number) {
  const dt = Math.min(0.1, Math.max(0, (ms - last) / 1000));
  last = ms;
  clock += dt;

  // primeiro o que só se lê (câmera, regiões na tela, região escolhida); as escritas no DOM vêm depois,
  // para nenhuma leitura forçar um layout no meio do quadro
  const cam = brain.getCamera();
  const inside = cam.zoom > 1.6;
  for (let i = 0; i < REGION_COUNT; i++) cache[i] = brain.regionScreenPosition(i);
  let cursor: string | null = null;
  if (hoverQueued && ms - hoverLast > 70) {
    hoverLast = ms;
    hoverRegion = dragging ? null : brain.pickRegion(hoverQueued.x, hoverQueued.y);
    cursor = hoverRegion !== null ? 'pointer' : '';
    hoverQueued = null;
  }
  // a vez é do rótulo com o foco, da nota, do dia aberto e do ponteiro; sem nenhum, da região mais à frente.
  // Enquanto outro escolhe, a escolha da frente recomeça do zero (senão, ao fechar, volta uma região velha).
  const day = cards.currentDay;
  const chosen = labelRegion ?? cards.currentNoteRegion ?? (day ? day.region : null) ?? hoverRegion;
  if (chosen !== null) { frontRegion = null; frontCandidate = null; }
  const focus = chosen ?? pickFront(clock);
  // o Sinal também vem antes das escritas: escrever o eixo no canvas (fillText) consulta o estilo da página,
  // e com o estilo ainda limpo a consulta não força um recálculo no meio do quadro
  signal.frame(dt);
  // a linha-guia só aponta para uma região à vista. Vem antes das escritas: depois de um layout ela mede
  // o próprio rótulo, e medir agora não força nada
  const fp = focus === null ? null : cache[focus];
  const shown = fp !== null && fp.visible;
  if (shown) { calloutAt.x = canvasX + fp.x; calloutAt.y = canvasY + fp.y; }
  callout.frame(!shown || !brainOk || inside ? null : REGION_LABELS[focus as number], shown ? calloutAt : null, dt);

  if (readoutShown) writeReadout(cam.turn, cam.tilt, cam.zoom);
  // a barra superior balança com a velocidade do giro (parado, ela se assenta e fica quieta)
  if (!compact && dt > 0) {
    const dTurn = ((cam.turn - prevTurn + 540) % 360) - 180;
    if (still()) topbar.sway(0, 0, dt);
    else topbar.sway(dTurn / dt, (cam.tilt - prevTilt) / dt, dt);
  }
  prevTurn = cam.turn;
  prevTilt = cam.tilt;
  // nas telas estreitas a régua de rumo não aparece
  if (!compact) compass.frame(cam.turn);
  synapses.frame(dt);

  if ((inside ? '1' : '0') !== zoomBtn.dataset.inside) {
    zoomBtn.dataset.inside = inside ? '1' : '0';
    zoomBtn.replaceChildren(inside ? icons.zoomOut() : icons.zoomIn(), inside ? UI.footer.zoomOut : UI.footer.zoomIn);
    document.body.classList.toggle('is-inside', inside);
  }
  if (cursor !== null) canvas.style.cursor = cursor;
  brain.setActiveRegion(focus);
  signal.setRegionName(focus === null ? UI.signal.idle : REGION_LABELS[focus]);

  // paralaxe: segue o ponteiro; sem ponteiro, deriva devagar (parado, não deriva). Escrita só quando muda,
  // e só no palco (nas telas estreitas nada a usa)
  const idleX = still() ? 0 : Math.sin(clock * 0.21) * 0.35;
  const idleY = still() ? 0 : Math.sin(clock * 0.17 + 1.3) * 0.3;
  const k = 1 - Math.exp(-dt * 3.2);
  sx += ((ptx || idleX) - sx) * k;
  sy += ((pty || idleY) - sy) * k;
  const kx = Math.round(sx * 1000);
  const ky = Math.round(sy * 1000);
  if (!compact && (kx !== pxKey || ky !== pyKey)) {
    pxKey = kx;
    pyKey = ky;
    const vx = String(kx / 1000);
    const vy = String(ky / 1000);
    for (const t of parallaxTargets) { t.style.setProperty('--px', vx); t.style.setProperty('--py', vy); }
    pxNow = kx / 1000;
    pyNow = ky / 1000;
  }
  // o vidro que os rótulos evitam anda com a paralaxe e o balanço deste quadro (contas, sem ler o layout)
  if (!compact) placeChrome();
  // a região em destaque tem a vez nos rótulos logo depois do foco do teclado
  labels3d.frame(cam.zoom, cachedPos, dt, focus);

  statsTimer += dt;
  if (statsTimer > 20) { statsTimer = 0; applyStats(); }
  requestAnimationFrame(frame);
}

// ————————————————————————————————————————————————— partida
document.title = BRAND.pageTitle;
applyTheme(shownTheme);
// se a página hospedeira trocar o tema depois, o cérebro e os painéis acompanham (sem virar escolha salva)
new MutationObserver(() => {
  const t = markOf(root.dataset.theme);
  if (t === null) root.dataset.theme = shownTheme;
  else if (t !== shownTheme) { hostTheme = t; applyTheme(t); }
}).observe(root, { attributes: true, attributeFilter: ['data-theme'] });
// menos movimento pode ser ligado ou desligado no sistema com a página aberta
if (motionQuery) {
  // sem movimento, a barra e as colunas param de andar com a paralaxe e o balanço: o vidro dos rótulos é medido de novo
  const onMotion = () => { reduced = motionQuery.matches; applyMotion(); measureChrome(); };
  if (typeof motionQuery.addEventListener === 'function') motionQuery.addEventListener('change', onMotion);
  else motionQuery.addListener(onMotion);
}
// outra aba gravou; ou esta volta do cache do navegador ou de segundo plano: relê o que está salvo
window.addEventListener('storage', (e) => { if (e.key === STORAGE_KEY || e.key === null) syncFromStorage(); });
window.addEventListener('pageshow', (e) => { if (e.persisted) syncFromStorage(); });
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible') syncFromStorage(); });
applyLevels();
applyStats();
layout();
brain.setCamera(START_CAMERA, { immediate: true });
setPaused(false);
brain.start();
requestAnimationFrame((ms) => { last = ms; frame(ms); });

playIntro(app, {
  words: BRAND.introWords,
  full: !state.introSeen,
  setTheme: (t) => applyTheme(t),
  // o tema do fim é o de agora (a pessoa ou outra aba podem ter escolhido um durante a abertura)
  endTheme: () => themeFor(state),
  onDone: () => {
    introDone = true;
    synapses.reveal();
    commit(S.markIntroSeen);
    // primeira tela já em estado de uso: convite para quem não começou, anel para quem já está na jornada
    window.setTimeout(() => {
      if (cards.current !== 'none' || cards.currentNoteRegion !== null) return;
      cards.show(S.journeyStatus(state) === 'not-started' ? 'journey' : 'gauge');
    }, 700);
  },
});

// para testes e screenshots
(window as unknown as Record<string, unknown>).__portal = {
  brain, cards, get state() { return state; },
  /** aceita uma ação (estado → estado) ou um estado inteiro, aplicados sobre o que está salvo */
  commit: (x: S.PortalState | ((s: S.PortalState) => S.PortalState)) => commit(typeof x === 'function' ? x : () => x),
  DAYS,
};
