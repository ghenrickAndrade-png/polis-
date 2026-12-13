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

export interface CardsDeps {
  getState(): PortalState;
  /** Começa a jornada. */
  start(): void;
  /** Envia um passo do dia. `source` é o campo de onde o texto "voa". Devolve false se nada foi enviado. */
  sendStep(kind: Exclude<SignalKind, 'note'>, day: DayContent, text: string, source: HTMLElement): boolean;
  sendNote(region: number, text: string, source: HTMLElement): boolean;
  resetAll(): void;
  /** Avisado sempre que a vista muda (para girar o cérebro, etc.). */
  onView(view: CardView, day: DayContent | null, noteRegion: number | null): void;
}

/** Linha de ação: rótulo, tracinho com ponto e o botão-disco. */
function actionRow(label: string, icon: SVGElement, onClick: () => void, extra = ''): { row: HTMLElement; btn: HTMLButtonElement; text: HTMLElement } {
  const text = h('span', { class: 'action-label', text: label });
  const btn = discButton(label, icon, 'disc-action');
  btn.addEventListener('click', onClick);
  const row = h('div', { class: `action ${extra}`.trim() }, text, h('i', { class: 'action-lead', 'aria-hidden': 'true' }), btn);
  text.addEventListener('click', () => btn.click());
  return { row, btn, text };
}

/** O disco fica apagado enquanto o campo está vazio. */
function bindEmpty(field: HTMLTextAreaElement | HTMLInputElement, btn: HTMLButtonElement) {
  const sync = () => { btn.disabled = !field.value.trim(); };
  field.addEventListener('input', sync);
  sync();
}

function closeButton(onClick: () => void): HTMLButtonElement {
  const b = h('button', { class: 'card-close', type: 'button', 'aria-label': UI.close, title: UI.close }, icons.close());
  b.addEventListener('click', onClick);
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
 */
export class Cards {
  readonly el: HTMLElement;
  readonly noteEl: HTMLElement;
  private view: CardView = 'none';
  private day = 1;
  private tab: Tab = 0;
  private noteRegion: number | null = null;
  private noteLabel = '';
  private noteHint = '';
  /** rascunhos por campo, para não perder texto ao trocar de aba */
  private drafts = new Map<string, string>();
  private resetArmed = false;
  /** último número mostrado no anel, para contar passo a passo quando ele muda */
  private gaugeShown = -1;
  private gaugeTimer = 0;

  constructor(private deps: CardsDeps) {
    this.el = h('div', { class: 'stage' });
    this.noteEl = h('form', { class: 'notebar', novalidate: true });
    this.noteEl.addEventListener('submit', (e) => { e.preventDefault(); this.submitNote(); });
    document.addEventListener('keydown', (e) => {
      if (e.key === 'Escape' && (this.view !== 'none' || this.noteRegion !== null)) { e.preventDefault(); this.close(); }
    });
  }

  get current(): CardView { return this.view; }
  get currentDay(): DayContent | null { return this.view === 'day' ? dayByNumber(this.day) ?? null : null; }
  get currentNoteRegion(): number | null { return this.noteRegion; }

  close() { this.noteRegion = null; this.show('none'); }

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
    this.noteRegion = region;
    this.noteLabel = label;
    this.noteHint = hint;
    this.show('none');
    const input = this.noteEl.querySelector('input');
    if (input && matchMedia('(hover: hover)').matches) input.focus({ preventScroll: true });
  }

  show(view: CardView) {
    if (view !== 'none') this.noteRegion = null;
    this.view = view;
    this.resetArmed = false;
    this.render();
    this.deps.onView(view, this.currentDay, this.noteRegion);
  }

  /** Redesenha a vista atual (depois de o estado mudar). */
  refresh() { this.render(); }

  private firstOpenTab(s: PortalState, day: number): Tab {
    if (!stepSignal(s, day, 'answer')) return 0;
    if (!stepSignal(s, day, 'move')) return 1;
    if (!stepSignal(s, day, 'tonight')) return 2;
    return 0;
  }

  private render() {
    const s = this.deps.getState();
    let card: HTMLElement | null = null;
    if (this.view === 'gauge') card = this.renderGauge(s);
    else if (this.view === 'journey') card = this.renderJourney(s);
    else if (this.view === 'day') card = this.renderDay(s);
    else if (this.view === 'done') card = this.renderDone(s);
    else if (this.view === 'about') card = this.renderAbout();
    this.el.replaceChildren(...(card ? [card] : []));
    this.el.dataset.view = this.view;
    this.renderNote();
  }

  // ————— anel
  private renderGauge(s: PortalState): HTMLElement {
    const n = daysAnswered(s);
    const st = journeyStatus(s);
    const label = st === 'not-started' ? UI.gauge.start : st === 'done' ? UI.gauge.done : UI.gauge.resume(Math.min(DAY_COUNT, nextDay(s)));
    const act = actionRow(label, icons.arrowRight(), () => this.openJourney());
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
      closeButton(() => this.close()),
      h('p', { class: 'card-eyebrow', text: UI.gauge.title }),
      gauge,
      act.row);
  }

  // ————— convite
  private renderJourney(s: PortalState): HTMLElement {
    const n = daysAnswered(s);
    const act = actionRow(UI.journey.cta, icons.arrowRight(), () => { this.deps.start(); this.openDay(1, 0); });
    return h('section', { class: 'card card-journey', 'aria-labelledby': 'journey-h' },
      closeButton(() => this.close()),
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
    const tabs = h('div', { class: 'tabs', role: 'tablist' });
    UI.day.tabs.forEach((name, i) => {
      const locked = i > 0 && !done[0];
      const b = h('button', {
        class: `tab${i === this.tab ? ' is-active' : ''}${done[i] ? ' is-done' : ''}`, type: 'button', role: 'tab', id: `tab-${i}`,
        'aria-selected': String(i === this.tab), 'aria-controls': 'tabpanel', disabled: locked, title: locked ? UI.day.answerFirst : undefined,
      }, h('i', { class: 'tab-line' }), h('span', { text: name }));
      b.addEventListener('click', () => { this.tab = i as Tab; this.render(); });
      tabs.append(b);
    });
    const panel = h('div', { class: 'tabpanel', role: 'tabpanel', id: 'tabpanel', 'aria-labelledby': `tab-${this.tab}` });
    if (this.tab === 0) this.fillQuestion(panel, s, d);
    else if (this.tab === 1) this.fillMove(panel, s, d);
    else this.fillTonight(panel, s, d);
    return h('section', { class: 'card card-day', 'aria-labelledby': 'day-h' },
      closeButton(() => this.close()),
      h('div', { class: 'card-top' }, h('p', { class: 'card-eyebrow' }, h('i', { class: 'dot' }), UI.day.of(d.day)), h('p', { class: 'card-status', text: d.label })),
      h('h2', { class: 'card-heading', id: 'day-h', text: d.title }),
      tabs, panel, this.stepper(s, d.day));
  }

  private field(key: string, placeholder: string, saved: string | undefined, label: string, onSubmit: () => void): HTMLTextAreaElement {
    const ta = h('textarea', { class: 'field', id: `f-${key}`, name: key, rows: 3, maxlength: 600, placeholder, 'aria-label': label });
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
      if (this.deps.sendStep('answer', d, ta.value, ta)) { this.drafts.delete(key); this.tab = 1; this.render(); }
    };
    const ta = this.field(key, d.placeholder, saved?.text, d.question, submit);
    ta.addEventListener('input', () => ta.classList.remove('is-empty'));
    const act = actionRow(saved ? UI.day.updateAnswer : UI.day.sendAnswer, icons.arrowUp(), submit);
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
    const submit = () => { if (this.deps.sendStep('move', d, d.move, text)) { this.tab = 2; this.render(); } };
    const act = actionRow(saved ? UI.day.moveDoneAgain : UI.day.moveDone, icons.check(), submit, saved ? 'is-done' : '');
    if (saved) act.btn.disabled = true;
    const play = h('a', { class: 'ingame-link', href: GAME_URL, target: '_blank', rel: 'noopener' }, UI.day.play, icons.arrowRight());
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
      if (this.deps.sendStep('tonight', d, ta.value, ta)) { this.drafts.delete(key); this.render(); }
    };
    const ta = this.field(key, d.tonightPlaceholder, saved?.text, d.tonight, submit);
    ta.addEventListener('input', () => ta.classList.remove('is-empty'));
    const act = actionRow(saved ? UI.day.updateTonight : UI.day.sendTonight, icons.arrowUp(), submit);
    bindEmpty(ta, act.btn);
    const foot = h('div', { class: 'card-foot' }, saved ? h('span', { class: 'sent', text: UI.day.sent }) : null, act.row);
    panel.append(h('p', { class: 'question', text: d.tonight }), ta, foot);
    if (dayComplete(s, d.day)) {
      const last = d.day >= DAY_COUNT;
      const next = actionRow(last ? UI.day.finish : UI.day.next(d.day + 1), icons.arrowRight(), () => (last ? this.show('done') : this.openDay(d.day + 1, 0)), 'action-next');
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
        class: `step${d.day === current ? ' is-current' : ''}${answered ? ' is-done' : ''}`, type: 'button', disabled: !open,
        'aria-label': UI.day.dayButton(d.day, state), 'aria-current': d.day === current ? 'step' : undefined,
        title: open ? `${d.label} · ${d.area}` : UI.day.locked(d.day),
      }, h('span', { text: String(d.day) }));
      b.addEventListener('click', () => { if (s.startedAt === null) this.deps.start(); this.openDay(d.day); });
      nav.append(b);
    }
    return nav;
  }

  // ————— fechamento
  private renderDone(s: PortalState): HTMLElement {
    const play = h('a', { class: 'btn-link', href: GAME_URL, target: '_blank', rel: 'noopener' }, UI.done.play, icons.arrowRight());
    const again = h('button', { class: 'btn-ghost', type: 'button', text: this.resetArmed ? UI.done.confirm : UI.done.again });
    again.addEventListener('click', () => {
      if (!this.resetArmed) { this.resetArmed = true; this.render(); return; }
      this.deps.resetAll();
      this.drafts.clear();
      this.show('journey');
    });
    return h('section', { class: 'card card-done', 'aria-labelledby': 'done-h' },
      closeButton(() => this.close()),
      h('div', { class: 'card-top' }, h('p', { class: 'card-eyebrow', text: UI.journey.eyebrow }), h('p', { class: 'card-status', text: UI.journey.running(daysAnswered(s)) })),
      h('div', { class: 'done-row' },
        h('div', { class: 'gauge gauge-sm' }, ring(daysAnswered(s), DAY_COUNT), h('div', { class: 'gauge-num' }, h('strong', { text: String(daysAnswered(s)) }), h('span', { text: UI.gauge.of(DAY_COUNT) }))),
        h('div', {}, h('h2', { class: 'card-heading', id: 'done-h', text: UI.done.heading }), h('p', { class: 'card-body', text: UI.done.body }))),
      h('div', { class: 'card-foot card-foot-split' }, again, play),
      this.stepper(s, 0));
  }

  private renderAbout(): HTMLElement {
    const reset = h('button', { class: 'btn-ghost', type: 'button', text: this.resetArmed ? UI.footer.resetConfirm : UI.footer.reset });
    if (this.resetArmed) reset.classList.add('is-armed');
    reset.addEventListener('click', () => {
      if (!this.resetArmed) { this.resetArmed = true; this.render(); return; }
      this.deps.resetAll();
      this.drafts.clear();
      this.show('journey');
    });
    const play = h('a', { class: 'btn-link', href: GAME_URL, target: '_blank', rel: 'noopener' }, UI.footer.play, icons.arrowRight());
    return h('section', { class: 'card card-about', 'aria-labelledby': 'about-h' },
      closeButton(() => this.close()),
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
    const input = h('input', { class: 'note-input', id: 'note-input', name: 'note', type: 'text', maxlength: 240, autocomplete: 'off', placeholder: this.noteHint || UI.note.placeholder, 'aria-label': UI.note.field });
    input.value = this.drafts.get(key) ?? '';
    input.addEventListener('input', () => this.drafts.set(key, input.value));
    // o envio acontece no submit do formulário (o disco é o botão de submit)
    const act = actionRow(UI.note.send, icons.arrowUp(), () => {});
    act.btn.type = 'submit';
    bindEmpty(input, act.btn);
    this.noteEl.replaceChildren(
      h('div', { class: 'note-main' }, h('label', { class: 'card-eyebrow', for: 'note-input' }, h('i', { class: 'dot' }), UI.note.eyebrow(this.noteLabel)), input),
      act.row,
      closeButton(() => this.close()));
  }

  private submitNote() {
    const input = this.noteEl.querySelector('input');
    if (!input || this.noteRegion === null) return;
    if (!input.value.trim()) { input.focus(); return; }
    if (this.deps.sendNote(this.noteRegion, input.value, input)) {
      this.drafts.delete(`note-${this.noteRegion}`);
      input.value = '';
      input.dispatchEvent(new Event('input'));
    }
  }
}
