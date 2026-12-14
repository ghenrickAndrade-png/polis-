import { DAYS, GAME_URL, UI, dayByNumber, type DayContent } from '../content';
import {
  DAY_COUNT, canOpenDay, dayAnswered, dayComplete, daysAnswered, journeyStatus, nextDay, stepSignal,
  type PortalState, type SignalKind,
} from '../state';
import { h, svg } from './dom';
import { icons } from './icons';
import { discButton } from './topbar';

export type CardView = 'none' | 'gauge' | 'journey' | 'day' | 'done' | 'about';
type Tab = 0 | 1 | 2;
const TAB_KIND: Exclude<SignalKind, 'note'>[] = ['answer', 'move', 'tonight'];

/**
 * Depois de uma ação feita com o ponteiro redesenhar o cartão, os botões de ação novos (e os dias da fileira)
 * ignoram cliques do ponteiro por este tempo: o segundo toque de um toque duplo cai bem em cima deles. No celular,
 * um toque duplo lento (sem contar como duplo) chega a quase 1 s entre os dois cliques; um toque de propósito
 * no botão novo vem depois de ler o que apareceu.
 */
export const ACTION_QUIET_MS = 1000;
/** Apagar em dois passos: a confirmação só vale depois deste tempo desde que o botão armou... */
export const CONFIRM_DELAY_MS = 700;
/** ..."Cancelar" ignora cliques por este, que não passa da espera da confirmação... */
export const CANCEL_QUIET_MS = 600;
/** ...e o botão desarma sozinho depois deste. */
const DISARM_MS = 6000;
/** Quanto tempo um aviso fica na região lida pelos leitores de tela. */
const LIVE_MS = 4000;

/**
 * Clique do teclado (Enter ou Espaço num botão) ou de um leitor de tela: chega com `detail` 0. O rótulo de uma
 * ação também repassa o clique ao disco com `detail` 0, mas esse veio do ponteiro (`forwarded`).
 */
export function isKeyboardClick(detail: number, forwarded = false): boolean {
  return detail === 0 && !forwarded;
}

/**
 * Clique que vale num botão de ação: não é o segundo de um duplo clique nem chega logo depois de o cartão mudar.
 * O teclado não tem toque duplo: um clique dele (`keyboard`) não espera.
 */
export function actionClickOk(detail: number, now: number, quietUntil: number, keyboard = false): boolean {
  return detail <= 1 && (keyboard || now >= quietUntil);
}

/** Confirmação de apagar: só um clique simples, e só depois da espera desde que o botão armou. */
export function confirmClickOk(detail: number, now: number, armedAt: number): boolean {
  return detail <= 1 && now - armedAt >= CONFIRM_DELAY_MS;
}

/**
 * Teclas da fileira de abas (padrão ARIA): as setas andam em círculo, Home e End vão às pontas.
 * `enabled` são as abas liberadas, em ordem. Devolve a aba nova, ou null se a tecla não navega.
 */
export function tabFromKey(key: string, current: number, enabled: readonly number[]): number | null {
  if (!enabled.length) return null;
  const at = Math.max(0, enabled.indexOf(current));
  if (key === 'ArrowRight') return enabled[(at + 1) % enabled.length];
  if (key === 'ArrowLeft') return enabled[(at - 1 + enabled.length) % enabled.length];
  if (key === 'Home') return enabled[0];
  if (key === 'End') return enabled[enabled.length - 1];
  return null;
}

export interface CardsDeps {
  getState(): PortalState;
  /** Começa a jornada. */
  start(): void;
  /** Envia um passo do dia. `source` é o campo de onde o texto "voa". Devolve false se nada foi enviado. */
  sendStep(kind: Exclude<SignalKind, 'note'>, day: DayContent, text: string, source: HTMLElement): boolean;
  sendNote(region: number, text: string, source: HTMLElement): boolean;
  /** Recomeça a jornada: apaga respostas, gestos e noites, mas guarda as notas livres. */
  resetJourney(): void;
  /** Apaga tudo: jornada e notas. */
  resetAll(): void;
  /** Para onde o foco volta quando um cartão fecha e quem o abriu sumiu (ou ele abriu sozinho). */
  fallbackFocus(): HTMLElement | null;
  /** Avisado sempre que a vista muda (para girar o cérebro, etc.). */
  onView(view: CardView, day: DayContent | null, noteRegion: number | null): void;
}

/** O disco fica apagado enquanto o campo está vazio. */
function bindEmpty(field: HTMLTextAreaElement | HTMLInputElement, btn: HTMLButtonElement) {
  const sync = () => { btn.disabled = !field.value.trim(); };
  field.addEventListener('input', sync);
  sync();
}

/** O X dos cartões e da nota. `onClick` sabe se veio do ponteiro (e não do teclado). */
function closeButton(onClick: (pointer: boolean) => void): HTMLButtonElement {
  const b = h('button', { class: 'card-close', type: 'button', 'aria-label': UI.close, title: UI.close, 'data-fk': 'close' }, icons.close());
  b.addEventListener('click', (e) => onClick(!isKeyboardClick(e.detail)));
  return b;
}

/** Anel de progresso: 28 marcas (quatro por dia), acesas no sentido horário a partir do alto. */
function ring(done: number, total: number): SVGSVGElement {
  const ticks = total * 4;
  const g = svg('g', {});
  const lit = Math.round((done / total) * ticks);
  for (let i = 0; i < ticks; i++) {
    const a = (i / ticks) * Math.PI * 2 - Math.PI / 2;
    const r0 = 27, r1 = 35;
    g.append(svg('line', {
      x1: (40 + Math.cos(a) * r0).toFixed(2), y1: (40 + Math.sin(a) * r0).toFixed(2),
      x2: (40 + Math.cos(a) * r1).toFixed(2), y2: (40 + Math.sin(a) * r1).toFixed(2),
      class: i < lit ? 'ring-tick is-lit' : 'ring-tick', style: `--i:${i}`,
    }));
  }
  return svg('svg', { class: 'ring', viewBox: '0 0 80 80', 'aria-hidden': 'true' }, g);
}

/**
 * Os cartões de vidro sobre o cérebro: anel de progresso, convite dos sete dias, o dia (três abas),
 * o fechamento, o "sobre" e a barra fina de nota.
 *
 * Foco do teclado: cada controle tem uma chave estável (`data-fk`). Como o cartão é refeito a cada
 * mudança, `render()` devolve o foco ao controle de mesma chave; quando o cartão fecha, o foco volta
 * para quem o abriu.
 */
export class Cards {
  readonly el: HTMLElement;
  readonly noteEl: HTMLElement;
  /** Região viva e invisível que conta aos leitores de tela o que cada envio fez. Existe desde a partida. */
  readonly liveEl: HTMLElement;
  private view: CardView = 'none';
  private day = 1;
  private tab: Tab = 0;
  private noteRegion: number | null = null;
  private noteLabel = '';
  private noteHint = '';
  /** rascunhos por campo, para não perder texto ao trocar de aba */
  private drafts = new Map<string, string>();
  /** "apagar" armado: aparecem "Cancelar" e a confirmação */
  private resetArmed = false;
  private armedAt = 0;
  private disarmTimer = 0;
  /** largura (px) do botão de apagar quando armou: "Cancelar" ocupa pelo menos esse lugar inteiro */
  private armWidth = 0;
  /** até quando os botões desenhados por uma ação ignoram cliques do ponteiro */
  private quietUntil = 0;
  /** o clique que o disco recebe agora veio repassado pelo rótulo (ponteiro, apesar do `detail` 0) */
  private forwarded = false;
  /** vista desenhada por último (a animação de entrada só toca quando ela muda) */
  private shownKey = 'none';
  /** controle (data-fk) que recebe o foco depois do próximo redesenho */
  private pendingFocus: string | null = null;
  /** quem abriu o cartão ou a nota: o foco volta para ele quando fecham */
  private opener: HTMLElement | null = null;
  private liveTimer = 0;
  /** último número mostrado no anel, para contar passo a passo quando ele muda */
  private gaugeShown = -1;
  private gaugeTimer = 0;

  constructor(private deps: CardsDeps) {
    this.el = h('div', { class: 'stage' });
    this.noteEl = h('form', { class: 'notebar', novalidate: true });
    this.liveEl = h('div', { class: 'sr-only', role: 'status', 'aria-live': 'polite', 'aria-atomic': 'true' });
    this.noteEl.addEventListener('submit', (e) => { e.preventDefault(); this.submitNote(); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && this.isOpen()) { e.preventDefault(); this.close(true); }
    });
  }

  get current(): CardView { return this.view; }
  get currentDay(): DayContent | null { return this.view === 'day' ? dayByNumber(this.day) ?? null : null; }
  get currentNoteRegion(): number | null { return this.noteRegion; }

  /**
   * Fecha o cartão ou a nota. Se o foco estava neles, ele volta para quem os abriu.
   * `byUser` (Esc ou o X): o foco também volta quando estava perdido no <body>. `pointer`: fechou pelo ponteiro (o X).
   */
  close(byUser = false, pointer = false) {
    const wasOpen = this.isOpen();
    const a = document.activeElement;
    const lost = !a || a === document.body;
    const giveBack = lost ? byUser : this.holds(a);
    this.noteRegion = null;
    this.show('none');
    if (wasOpen && giveBack) this.returnFocus(pointer);
  }

  /** Abre a jornada no ponto certo: convite, dia atual ou fechamento. */
  openJourney() {
    const s = this.deps.getState();
    const st = journeyStatus(s);
    if (st === 'not-started') this.show('journey');
    else if (st === 'done') this.show('done');
    else this.openDay(Math.min(DAY_COUNT, nextDay(s)));
  }

  toggleJourney() {
    if (this.view === 'journey' || this.view === 'day' || this.view === 'done') this.close();
    else this.openJourney();
  }

  openDay(day: number, tab?: Tab) {
    const s = this.deps.getState();
    if (!canOpenDay(s, day)) return;
    this.day = day;
    this.tab = tab ?? this.firstOpenTab(s, day);
    this.show('day');
  }

  openNote(region: number, label: string, hint: string) {
    this.trackOpener();
    this.noteRegion = region;
    this.noteLabel = label;
    this.noteHint = hint;
    this.show('none');
    const input = this.noteEl.querySelector('input');
    if (input && matchMedia('(hover: hover)').matches) input.focus({ preventScroll: true });
  }

  show(view: CardView) {
    if (view !== 'none') { this.trackOpener(); this.noteRegion = null; }
    this.view = view;
    this.resetArmed = false;
    window.clearTimeout(this.disarmTimer);
    this.render();
    this.deps.onView(view, this.currentDay, this.noteRegion);
  }

  /**
   * Redesenha a vista atual depois de o estado mudar por fora (outra aba). Se ela não vale mais
   * (o dia ficou bloqueado, a jornada recomeçou), abre a jornada no ponto certo.
   */
  refresh() {
    const s = this.deps.getState();
    if ((this.view === 'day' && !canOpenDay(s, this.day)) || (this.view === 'done' && journeyStatus(s) !== 'done')) {
      this.openJourney();
      return;
    }
    // Gesto e À noite só abrem depois da resposta
    if (this.view === 'day' && this.tab > 0 && !stepSignal(s, this.day, 'answer')) this.tab = 0;
    this.render();
  }

  private isOpen(): boolean { return this.view !== 'none' || this.noteRegion !== null; }
  private holds(n: Node): boolean { return this.el.contains(n) || this.noteEl.contains(n); }

  /** Guarda quem está abrindo: o controle com o foco, fora dos cartões. Se o cartão abriu sozinho, ninguém. */
  private trackOpener() {
    const a = document.activeElement;
    if (a instanceof HTMLElement && a !== document.body && !this.holds(a)) this.opener = a;
    else if (!this.isOpen()) this.opener = null;
  }

  /**
   * Devolve o foco a quem abriu; se ele sumiu (ou ninguém abriu), ao disco da jornada. Nunca deixa o foco no <body>.
   * Quem só aparece com o foco do teclado (um rótulo do cérebro, `data-keyboard-only`) não recebe o foco de volta
   * quando o fechamento veio do ponteiro: sem o anel de foco ele não ficaria à vista, e o foco ficaria num rótulo que some.
   */
  private returnFocus(pointer = false) {
    const o = this.opener;
    this.opener = null;
    if (o && !(pointer && o.dataset.keyboardOnly !== undefined) && o.isConnected && o.tabIndex >= 0 && !(o as HTMLButtonElement).disabled && o.getClientRects().length) {
      o.focus({ preventScroll: true });
      if (document.activeElement === o) return;
    }
    this.deps.fallbackFocus()?.focus({ preventScroll: true });
  }

  private firstOpenTab(s: PortalState, day: number): Tab {
    if (!stepSignal(s, day, 'answer')) return 0;
    if (!stepSignal(s, day, 'move')) return 1;
    if (!stepSignal(s, day, 'tonight')) return 2;
    return 0;
  }

  private render() {
    // o cartão é refeito inteiro: guarda a chave do controle com o foco para devolvê-lo depois
    const a = document.activeElement;
    const lost = !a || a === document.body;
    const inside = !lost && this.holds(a);
    const key = this.pendingFocus ?? (inside && a instanceof HTMLElement ? a.dataset.fk ?? null : null);
    const caret = inside && (a instanceof HTMLTextAreaElement || a instanceof HTMLInputElement) ? [a.selectionStart, a.selectionEnd] as const : null;
    const refocus = inside || (lost && this.pendingFocus !== null);
    this.pendingFocus = null;

    const s = this.deps.getState();
    let card: HTMLElement | null = null;
    if (this.view === 'gauge') card = this.renderGauge(s);
    else if (this.view === 'journey') card = this.renderJourney(s);
    else if (this.view === 'day') card = this.renderDay(s);
    else if (this.view === 'done') card = this.renderDone(s);
    else if (this.view === 'about') card = this.renderAbout();
    // a entrada só anima quando a vista (ou o dia) muda, não a cada clique dentro do cartão;
    // na mesma vista, o cartão novo também fica rolado onde o velho estava
    const shown = this.view === 'day' ? `day-${this.day}` : this.view;
    const scrolled = shown === this.shownKey ? this.el.querySelector<HTMLElement>('.card')?.scrollTop ?? 0 : 0;
    if (card) {
      card.tabIndex = -1;
      card.dataset.fk = 'card';
      if (shown !== this.shownKey) card.classList.add('is-entering');
    }
    this.shownKey = shown;
    this.el.replaceChildren(...(card ? [card] : []));
    if (card && scrolled > 0) card.scrollTop = scrolled;
    this.el.dataset.view = this.view;
    this.renderNote();
    if (refocus) this.focusAfterRender(key, caret);
  }

  private find(key: string): HTMLElement | null {
    const sel = `[data-fk="${key}"]`;
    return this.el.querySelector<HTMLElement>(sel) ?? this.noteEl.querySelector<HTMLElement>(sel);
  }

  /** Foca o controle de mesma chave; se ele sumiu: a aba ativa no dia, o próprio cartão nas outras vistas, o campo na nota. */
  private focusAfterRender(key: string | null, caret: readonly [number | null, number | null] | null) {
    let t = key ? this.find(key) : null;
    if (t && (t as HTMLButtonElement).disabled) t = null;
    if (!t && this.view === 'day') t = this.find(`tab-${this.tab}`);
    t ??= this.el.querySelector<HTMLElement>('.card') ?? this.noteEl.querySelector<HTMLElement>('.note-input');
    if (!t) return;
    // preventScroll: o navegador não rola a página nem o HUD; quem rola é só o cartão, logo abaixo
    t.focus({ preventScroll: true });
    if (caret && caret[0] !== null && (t instanceof HTMLTextAreaElement || t instanceof HTMLInputElement)) t.setSelectionRange(caret[0], caret[1] ?? caret[0]);
    this.reveal(t);
  }

  /** Num cartão que rola, rola só o cartão até `t` aparecer inteiro (ou o começo dele, se não cabe). */
  private reveal(t: HTMLElement) {
    const card = t.closest<HTMLElement>('.card');
    if (!card || card === t || card.scrollHeight <= card.clientHeight) return;
    // posição de `t` no conteúdo do cartão (o cartão é posicionado): sem a escala da animação de entrada
    let y = 0;
    let n: Element | null = t;
    while (n instanceof HTMLElement && n !== card) { y += n.offsetTop; n = n.offsetParent; }
    if (n !== card) return;
    const m = 6;
    const view = card.clientHeight;
    if (y - m < card.scrollTop) card.scrollTop = y - m;
    else if (y + t.offsetHeight + m > card.scrollTop + view) card.scrollTop = Math.min(y - m, y + t.offsetHeight + m - view);
  }

  /**
   * Linha de ação: rótulo, tracinho com ponto e o botão-disco. Com `guarded`, o segundo clique de um
   * duplo clique (no disco ou no rótulo) e cliques do ponteiro logo depois de uma ação redesenhar o cartão não valem.
   * O teclado não passa pela espera e não a abre: Enter não tem "segundo toque", e o foco vai para a aba nova.
   */
  private actionRow(label: string, icon: SVGElement, key: string, onClick: () => void, extra = '', guarded = true): { row: HTMLElement; btn: HTMLButtonElement } {
    const text = h('span', { class: 'action-label', text: label });
    const btn = discButton(label, icon, 'disc-action');
    btn.dataset.fk = key;
    const row = h('div', { class: `action ${extra}`.trim() }, text, h('i', { class: 'action-lead', 'aria-hidden': 'true' }), btn);
    btn.addEventListener('click', (e) => {
      const keyboard = isKeyboardClick(e.detail, this.forwarded);
      if (guarded && !actionClickOk(e.detail, performance.now(), this.quietUntil, keyboard)) { e.preventDefault(); return; }
      onClick();
      // a ação trocou o cartão: o que apareceu sob o ponteiro não recebe o resto do duplo clique
      if (guarded && !keyboard && !row.isConnected) this.quietUntil = performance.now() + ACTION_QUIET_MS;
    });
    // o rótulo aciona o disco (que repassa como clique simples): por isso o duplo clique é barrado aqui também,
    // e o disco fica sabendo que o clique veio do ponteiro
    text.addEventListener('click', (e) => {
      if (e.detail > 1) return;
      this.forwarded = true;
      try { btn.click(); } finally { this.forwarded = false; }
    });
    return { row, btn };
  }

  /** Seleciona uma aba e leva o foco do teclado para ela. */
  private goTab(t: Tab) {
    this.tab = t;
    this.pendingFocus = `tab-${t}`;
    this.render();
  }

  /** Conta aos leitores de tela o que aconteceu; o aviso some depois de alguns segundos. */
  private announce(...parts: string[]) {
    const msg = parts.filter(Boolean).join(' ');
    window.clearTimeout(this.liveTimer);
    this.liveEl.textContent = '';
    // a frase entra um instante depois de limpar a região, para que um aviso repetido também seja lido
    this.liveTimer = window.setTimeout(() => {
      this.liveEl.textContent = msg;
      this.liveTimer = window.setTimeout(() => { this.liveEl.textContent = ''; }, LIVE_MS);
    }, 80);
  }

  // ————— anel
  private renderGauge(s: PortalState): HTMLElement {
    const n = daysAnswered(s);
    const st = journeyStatus(s);
    const label = st === 'not-started' ? UI.gauge.start : st === 'done' ? UI.gauge.done : UI.gauge.resume(Math.min(DAY_COUNT, nextDay(s)));
    const act = this.actionRow(label, icons.arrowRight(), 'gauge-go', () => this.openJourney());
    // o número conta um passo de cada vez até o valor novo, e o anel acompanha
    window.clearTimeout(this.gaugeTimer);
    const from = this.gaugeShown < 0 || this.gaugeShown > n ? n : this.gaugeShown;
    const num = h('strong', { text: String(from) });
    const gauge = h('div', { class: 'gauge' }, ring(from, DAY_COUNT), h('div', { class: 'gauge-num' }, num, h('span', { text: UI.gauge.of(DAY_COUNT) })));
    this.gaugeShown = from;
    const stepUp = () => {
      if (this.gaugeShown >= n || !gauge.isConnected) return;
      this.gaugeShown += 1;
      num.textContent = String(this.gaugeShown);
      gauge.querySelector('.ring')?.replaceWith(ring(this.gaugeShown, DAY_COUNT));
      this.gaugeTimer = window.setTimeout(stepUp, 240);
    };
    if (from < n) this.gaugeTimer = window.setTimeout(stepUp, 520);
    return h('section', { class: 'card card-gauge', 'aria-label': `${UI.gauge.title}: ${n} ${UI.gauge.of(DAY_COUNT)}` },
      closeButton((pointer) => this.close(true, pointer)),
      h('p', { class: 'card-eyebrow', text: UI.gauge.title }),
      gauge,
      act.row);
  }

  // ————— convite
  private renderJourney(s: PortalState): HTMLElement {
    const n = daysAnswered(s);
    const act = this.actionRow(UI.journey.cta, icons.arrowRight(), 'journey-go', () => { this.deps.start(); this.openDay(1, 0); });
    return h('section', { class: 'card card-journey', 'aria-labelledby': 'journey-h' },
      closeButton((pointer) => this.close(true, pointer)),
      h('div', { class: 'card-top' }, h('p', { class: 'card-eyebrow', text: UI.journey.eyebrow }), h('p', { class: 'card-status', text: n === 0 ? UI.journey.notStarted : UI.journey.running(n) })),
      h('h2', { class: 'card-heading', id: 'journey-h', text: UI.journey.heading }),
      h('p', { class: 'card-body', text: UI.journey.body }),
      act.row,
      this.stepper(s, 0));
  }

  // ————— dia
  private renderDay(s: PortalState): HTMLElement {
    const d = dayByNumber(this.day) as DayContent;
    const done = TAB_KIND.map((k) => !!stepSignal(s, d.day, k));
    // Gesto e À noite só abrem depois da resposta
    const open: Tab[] = done[0] ? [0, 1, 2] : [0];
    const tabs = h('div', { class: 'tabs', role: 'tablist' });
    UI.day.tabs.forEach((name, i) => {
      const locked = i > 0 && !done[0];
      const b = h('button', {
        class: `tab${i === this.tab ? ' is-active' : ''}${done[i] ? ' is-done' : ''}`, type: 'button', role: 'tab', id: `tab-${i}`, 'data-fk': `tab-${i}`,
        // só a aba ativa entra na ordem do Tab; as setas passam de uma aba para outra
        tabindex: i === this.tab ? 0 : -1,
        'aria-selected': String(i === this.tab), 'aria-controls': 'tabpanel', disabled: locked, title: locked ? UI.day.answerFirst : undefined,
      }, h('i', { class: 'tab-line' }), h('span', { text: name }));
      b.addEventListener('click', () => { this.tab = i as Tab; this.render(); });
      tabs.append(b);
    });
    tabs.addEventListener('keydown', (e) => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const next = tabFromKey(e.key, this.tab, open);
      if (next === null) return;
      e.preventDefault();
      this.goTab(next as Tab);
    });
    const panel = h('div', { class: 'tabpanel', role: 'tabpanel', id: 'tabpanel', 'aria-labelledby': `tab-${this.tab}` });
    if (this.tab === 0) this.fillQuestion(panel, s, d);
    else if (this.tab === 1) this.fillMove(panel, s, d);
    else this.fillTonight(panel, s, d);
    return h('section', { class: 'card card-day', 'aria-labelledby': 'day-h' },
      closeButton((pointer) => this.close(true, pointer)),
      h('div', { class: 'card-top' }, h('p', { class: 'card-eyebrow' }, h('i', { class: 'dot' }), UI.day.of(d.day)), h('p', { class: 'card-status', text: d.label })),
      h('h2', { class: 'card-heading', id: 'day-h', text: d.title }),
      tabs, panel, this.stepper(s, d.day));
  }

  private field(key: string, placeholder: string, saved: string | undefined, label: string, onSubmit: () => void): HTMLTextAreaElement {
    const ta = h('textarea', { class: 'field', id: `f-${key}`, 'data-fk': `f-${key}`, name: key, rows: 3, maxlength: 600, placeholder, 'aria-label': label });
    ta.value = this.drafts.get(key) ?? saved ?? '';
    ta.addEventListener('input', () => this.drafts.set(key, ta.value));
    ta.addEventListener('keydown', (e) => { if (e.key === 'Enter' && (e.metaKey || e.ctrlKey)) { e.preventDefault(); onSubmit(); } });
    return ta;
  }

  private fillQuestion(panel: HTMLElement, s: PortalState, d: DayContent) {
    const saved = stepSignal(s, d.day, 'answer');
    const key = `answer-${d.day}`;
    const submit = () => {
      if (!ta.value.trim()) { ta.focus(); ta.classList.add('is-empty'); return; }
      const before = nextDay(this.deps.getState());
      if (this.deps.sendStep('answer', d, ta.value, ta)) {
        this.drafts.delete(key);
        // responder libera o dia seguinte (ou fecha os sete)
        const after = nextDay(this.deps.getState());
        this.announce(UI.live.answer(d.day, d.label), after > before ? (after > DAY_COUNT ? UI.live.complete : UI.live.unlocked(after)) : '');
        this.goTab(1);
      }
    };
    const ta = this.field(key, d.placeholder, saved?.text, d.question, submit);
    ta.addEventListener('input', () => ta.classList.remove('is-empty'));
    const act = this.actionRow(saved ? UI.day.updateAnswer : UI.day.sendAnswer, icons.arrowUp(), 'send-answer', submit);
    bindEmpty(ta, act.btn);
    panel.append(
      h('p', { class: 'question', text: d.question }),
      h('p', { class: 'context', text: d.context }),
      ta,
      h('div', { class: 'card-foot' }, saved ? h('span', { class: 'sent', text: UI.day.sent }) : null, act.row));
  }

  private fillMove(panel: HTMLElement, s: PortalState, d: DayContent) {
    const saved = stepSignal(s, d.day, 'move');
    const text = h('p', { class: 'question', text: d.move });
    const submit = () => {
      if (this.deps.sendStep('move', d, d.move, text)) { this.announce(UI.live.move(d.day)); this.goTab(2); }
    };
    const act = this.actionRow(saved ? UI.day.moveDoneAgain : UI.day.moveDone, icons.check(), 'send-move', submit, saved ? 'is-done' : '');
    if (saved) act.btn.disabled = true;
    const play = h('a', { class: 'ingame-link', href: GAME_URL, target: '_blank', rel: 'noopener', 'data-fk': 'play' }, UI.day.play, icons.arrowRight());
    panel.append(
      text,
      h('div', { class: 'ingame' }, h('span', { class: 'ingame-cap', text: `${UI.day.inGame} · ${d.area}` }), h('p', { class: 'context', text: d.inGame }), play),
      h('div', { class: 'card-foot' }, saved ? h('span', { class: 'sent', text: UI.day.sent }) : null, act.row));
  }

  private fillTonight(panel: HTMLElement, s: PortalState, d: DayContent) {
    const saved = stepSignal(s, d.day, 'tonight');
    const key = `tonight-${d.day}`;
    const submit = () => {
      if (!ta.value.trim()) { ta.focus(); ta.classList.add('is-empty'); return; }
      if (this.deps.sendStep('tonight', d, ta.value, ta)) {
        this.drafts.delete(key);
        this.announce(UI.live.tonight(d.day));
        this.goTab(2);
      }
    };
    const ta = this.field(key, d.tonightPlaceholder, saved?.text, d.tonight, submit);
    ta.addEventListener('input', () => ta.classList.remove('is-empty'));
    const act = this.actionRow(saved ? UI.day.updateTonight : UI.day.sendTonight, icons.arrowUp(), 'send-tonight', submit);
    bindEmpty(ta, act.btn);
    const foot = h('div', { class: 'card-foot' }, saved ? h('span', { class: 'sent', text: UI.day.sent }) : null, act.row);
    panel.append(h('p', { class: 'question', text: d.tonight }), ta, foot);
    if (dayComplete(s, d.day)) {
      const last = d.day >= DAY_COUNT;
      const next = this.actionRow(last ? UI.day.finish : UI.day.next(d.day + 1), icons.arrowRight(), 'next-day', () => (last ? this.show('done') : this.openDay(d.day + 1, 0)), 'action-next');
      panel.append(next.row);
    }
  }

  /** Fileira 1..7. O dia aberto vira disco; respondidos ganham ponto vermelho; bloqueados ficam apagados. */
  private stepper(s: PortalState, current: number): HTMLElement {
    const nav = h('nav', { class: 'stepper', 'aria-label': UI.day.stepper });
    for (const d of DAYS) {
      const answered = dayAnswered(s, d.day);
      const open = canOpenDay(s, d.day) && (s.startedAt !== null || d.day === 1);
      const state = d.day === current ? UI.day.stateCurrent : answered ? UI.day.stateDone : open ? '' : UI.day.stateLocked;
      const b = h('button', {
        class: `step${d.day === current ? ' is-current' : ''}${answered ? ' is-done' : ''}`, type: 'button', disabled: !open, 'data-fk': `step-${d.day}`,
        'aria-label': UI.day.dayButton(d.day, state), 'aria-current': d.day === current ? 'step' : undefined,
        title: open ? `${d.label} · ${d.area}` : UI.day.locked(d.day),
      }, h('span', { text: String(d.day) }));
      // depois de uma ação o cartão muda de altura e um dia pode parar debaixo do dedo: vale a mesma guarda das ações
      b.addEventListener('click', (e) => {
        if (!actionClickOk(e.detail, performance.now(), this.quietUntil, isKeyboardClick(e.detail))) return;
        if (s.startedAt === null) this.deps.start();
        this.openDay(d.day);
      });
      nav.append(b);
    }
    return nav;
  }

  // ————— apagar em dois passos
  /**
   * O primeiro clique arma. Armado, "Cancelar" ocupa o lugar inteiro do botão (pelo menos a largura dele) e a
   * confirmação fica à direita, ou numa linha só dela quando não cabe: um segundo clique em qualquer ponto do
   * botão, um duplo clique ou um toque duplo caem em "Cancelar". A confirmação só aceita um clique simples,
   * dado depois de um instante. Sem resposta, desarma sozinho.
   */
  private resetControl(label: string, confirmLabel: string, onConfirm: () => void): HTMLElement {
    if (!this.resetArmed) {
      const arm = h('button', { class: 'btn-ghost', type: 'button', text: label, 'data-fk': 'reset' });
      arm.addEventListener('click', (e) => { if (e.detail <= 1) this.arm(); });
      return arm;
    }
    const cancel = h('button', { class: 'btn-ghost', type: 'button', text: UI.cancel, 'data-fk': 'reset-cancel' });
    if (this.armWidth > 0) cancel.style.minWidth = `${this.armWidth}px`;
    cancel.addEventListener('click', (e) => { if (actionClickOk(e.detail, performance.now(), this.quietUntil)) this.disarm(true); });
    const confirm = h('button', { class: 'btn-ghost is-armed', type: 'button', text: confirmLabel, 'data-fk': 'reset-confirm' });
    confirm.addEventListener('click', (e) => {
      if (!confirmClickOk(e.detail, performance.now(), this.armedAt)) return;
      onConfirm();
      // o convite que aparece no lugar fica sob o ponteiro: o resto de um toque duplo não começa a jornada
      if (!isKeyboardClick(e.detail)) this.quietUntil = performance.now() + ACTION_QUIET_MS;
    });
    return h('div', { class: 'reset-pair' }, cancel, confirm);
  }

  private arm() {
    const btn = this.find('reset');
    const was = btn?.getBoundingClientRect() ?? null;
    // a largura de layout (sem a escala da entrada do cartão), arredondada para cima com folga
    this.armWidth = btn ? btn.offsetWidth + 2 : 0;
    this.resetArmed = true;
    this.armedAt = performance.now();
    // "Cancelar" (sob o ponteiro) ignora o resto do toque duplo, mas aceita um toque antes de a confirmação aceitar
    this.quietUntil = this.armedAt + CANCEL_QUIET_MS;
    // o foco vai para "Cancelar": Enter repetido pelo teclado cai nele, não na confirmação
    this.pendingFocus = 'reset-cancel';
    // sem resposta, desarma sozinho; se o foco estava no par, ele volta para o botão de apagar
    window.clearTimeout(this.disarmTimer);
    this.disarmTimer = window.setTimeout(() => this.disarm(!!document.activeElement?.closest('.reset-pair')), DISARM_MS);
    this.render();
    if (was) this.keepAt(this.find('reset-cancel'), was.top);
  }

  /**
   * A linha nova da confirmação pode empurrar "Cancelar" para cima ou para baixo num cartão que rola:
   * rola o cartão para ele voltar à altura em que o botão estava.
   */
  private keepAt(el: HTMLElement | null, top: number) {
    const card = el?.closest<HTMLElement>('.card');
    if (!el || !card || card.scrollHeight <= card.clientHeight) return;
    const dy = el.getBoundingClientRect().top - top;
    if (Math.abs(dy) >= 0.5) card.scrollTop += dy;
  }

  private disarm(keepFocus: boolean) {
    window.clearTimeout(this.disarmTimer);
    if (!this.resetArmed) return;
    this.resetArmed = false;
    this.armWidth = 0;
    if (keepFocus) this.pendingFocus = 'reset';
    this.render();
  }

  // ————— fechamento
  private renderDone(s: PortalState): HTMLElement {
    const again = this.resetControl(UI.done.again, UI.done.confirm, () => {
      this.deps.resetJourney();
      // as notas livres ficam, e os rascunhos de nota também
      for (const k of [...this.drafts.keys()]) if (!k.startsWith('note-')) this.drafts.delete(k);
      this.announce(UI.live.restarted);
      this.show('journey');
    });
    // armado, o rodapé mostra só "Cancelar" e a confirmação (o link volta ao desarmar)
    const play = this.resetArmed ? null : h('a', { class: 'btn-link', href: GAME_URL, target: '_blank', rel: 'noopener', 'data-fk': 'play' }, UI.done.play, icons.arrowRight());
    return h('section', { class: 'card card-done', 'aria-labelledby': 'done-h' },
      closeButton((pointer) => this.close(true, pointer)),
      h('div', { class: 'card-top' }, h('p', { class: 'card-eyebrow', text: UI.journey.eyebrow }), h('p', { class: 'card-status', text: UI.journey.running(daysAnswered(s)) })),
      h('div', { class: 'done-row' },
        h('div', { class: 'gauge gauge-sm' }, ring(daysAnswered(s), DAY_COUNT), h('div', { class: 'gauge-num' }, h('strong', { text: String(daysAnswered(s)) }), h('span', { text: UI.gauge.of(DAY_COUNT) }))),
        h('div', {}, h('h2', { class: 'card-heading', id: 'done-h', text: UI.done.heading }), h('p', { class: 'card-body', text: UI.done.body }))),
      h('div', { class: 'card-foot card-foot-split' }, again, play),
      this.stepper(s, 0));
  }

  private renderAbout(): HTMLElement {
    const reset = this.resetControl(UI.footer.reset, UI.footer.resetConfirm, () => {
      this.deps.resetAll();
      this.drafts.clear();
      this.announce(UI.live.erased);
      this.show('journey');
    });
    const play = this.resetArmed ? null : h('a', { class: 'btn-link', href: GAME_URL, target: '_blank', rel: 'noopener', 'data-fk': 'play' }, UI.footer.play, icons.arrowRight());
    return h('section', { class: 'card card-about', 'aria-labelledby': 'about-h' },
      closeButton((pointer) => this.close(true, pointer)),
      h('p', { class: 'card-eyebrow', text: UI.footer.about }),
      h('h2', { class: 'card-heading', id: 'about-h', text: UI.about.heading }),
      h('p', { class: 'card-body', text: UI.about.body }),
      h('p', { class: 'context', text: UI.about.hint }),
      h('p', { class: 'context', text: UI.footer.privacy }),
      h('div', { class: 'card-foot card-foot-split' }, reset, play));
  }

  // ————— nota
  private renderNote() {
    const on = this.noteRegion !== null && this.view === 'none';
    this.noteEl.classList.toggle('is-on', on);
    if (!on) { this.noteEl.replaceChildren(); return; }
    const key = `note-${this.noteRegion}`;
    // sem aria-label: o nome do campo é o rótulo visível ("Nova nota para: Lente"), que diz a região
    const input = h('input', { class: 'note-input', id: 'note-input', 'data-fk': 'note-input', name: 'note', type: 'text', maxlength: 240, autocomplete: 'off', placeholder: this.noteHint || UI.note.placeholder });
    input.value = this.drafts.get(key) ?? '';
    input.addEventListener('input', () => this.drafts.set(key, input.value));
    // o envio acontece no submit do formulário (o disco é o botão de submit)
    const act = this.actionRow(UI.note.send, icons.arrowUp(), 'note-send', () => {}, '', false);
    act.btn.type = 'submit';
    bindEmpty(input, act.btn);
    this.noteEl.replaceChildren(
      h('div', { class: 'note-main' }, h('label', { class: 'card-eyebrow', for: 'note-input' }, h('i', { class: 'dot' }), UI.note.eyebrow(this.noteLabel)), input),
      act.row,
      closeButton((pointer) => this.close(true, pointer)));
  }

  private submitNote() {
    const input = this.noteEl.querySelector('input');
    if (!input || this.noteRegion === null) return;
    if (!input.value.trim()) { input.focus(); return; }
    if (this.deps.sendNote(this.noteRegion, input.value, input)) {
      this.drafts.delete(`note-${this.noteRegion}`);
      input.value = '';
      input.dispatchEvent(new Event('input'));
      this.announce(UI.live.note(this.noteLabel));
    }
  }
}
