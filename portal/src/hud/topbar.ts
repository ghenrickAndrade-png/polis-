import { h } from './dom';
import { icons } from './icons';

export interface TopbarOpts {
  title: string;
  subtitle: string;
  labels: { home: string; theme: string; journey: string };
  onHome(): void;
  onTheme(): void;
  onJourney(): void;
}

/** Botão redondo de metal escovado, como um disco. */
export function discButton(label: string, icon: SVGElement, extraClass = ''): HTMLButtonElement {
  return h('button', { class: `disc ${extraClass}`.trim(), type: 'button', 'aria-label': label, title: label }, h('span', { class: 'disc-face' }, icon));
}

/**
 * Barra superior: o disco da marca abre a jornada, o título abre a visão geral (o anel) e a
 * chave à direita troca o tema. A barra inteira balança em 3D conforme o cérebro gira.
 */
export class Topbar {
  readonly el: HTMLElement;
  private themeBtn: HTMLButtonElement;
  readonly journeyBtn: HTMLButtonElement;
  readonly homeBtn: HTMLButtonElement;
  // mola amortecida do balanço: ângulos (graus), velocidades e para onde a mola puxa
  private rx = 0; private ry = 0; private rz = 0;
  private vx = 0; private vy = 0; private vz = 0;
  private ax = 0; private ay = 0; private az = 0;

  constructor(o: TopbarOpts) {
    this.journeyBtn = discButton(o.labels.journey, icons.mark(), 'disc-journey');
    this.journeyBtn.addEventListener('click', o.onJourney);
    this.homeBtn = h('button', { class: 'topbar-titles', type: 'button', title: o.labels.home, 'aria-label': `${o.title}. ${o.labels.home}` },
      h('span', { class: 'topbar-title', text: o.title }), h('span', { class: 'topbar-sub', text: o.subtitle }));
    this.homeBtn.addEventListener('click', o.onHome);
    this.themeBtn = h('button', { class: 'theme-toggle', type: 'button', 'aria-label': o.labels.theme, title: o.labels.theme },
      h('span', { class: 'tt-icon tt-sun' }, icons.sun()), h('span', { class: 'tt-icon tt-moon' }, icons.moon()), h('span', { class: 'tt-knob' }));
    this.themeBtn.addEventListener('click', o.onTheme);
    this.el = h('header', { class: 'topbar' }, this.journeyBtn, h('h1', { class: 'topbar-h' }, this.homeBtn), this.themeBtn);
  }

  setTheme(theme: 'dark' | 'light') {
    this.themeBtn.setAttribute('aria-pressed', String(theme === 'light'));
  }

  /** Balanço de agora (graus de rotateX, rotateY e rotateZ, como o CSS desenha): o vidro que os rótulos evitam acompanha. */
  get tiltX(): number { return this.rx; }
  get tiltY(): number { return this.ry; }
  get tiltZ(): number { return this.rz; }
  /**
   * Para onde a mola puxa (graus), alisado em 0,1 s como a própria mola pesa cada quadro pelo tempo dele: até onde a
   * barra vai balançar logo mais. Um quadro curto com um salto do giro não vira um balanço que não vem.
   */
  get aimX(): number { return this.ax; }
  get aimY(): number { return this.ay; }
  get aimZ(): number { return this.az; }

  /**
   * Balanço: a barra se comporta como uma placa rígida presa por uma mola. `turnVel` e `tiltVel`
   * são as velocidades do cérebro em graus por segundo; quanto mais rápido o giro, mais ela vira.
   */
  sway(turnVel: number, tiltVel: number, dt: number) {
    const clamp = (v: number, m: number) => Math.max(-m, Math.min(m, v));
    const ty = clamp(-turnVel * 0.2, 58);
    const tz = clamp(-turnVel * 0.045, 14);
    const tx = clamp(tiltVel * 0.22, 16);
    const k = 46, c = 7.5; // rigidez e amortecimento (subamortecida: balança um pouco antes de parar)
    const step = Math.min(dt, 0.05);
    const a = Math.min(1, step / 0.1);
    this.ax += (tx - this.ax) * a;
    this.ay += (ty - this.ay) * a;
    this.az += (tz - this.az) * a;
    this.vy += (k * (ty - this.ry) - c * this.vy) * step; this.ry += this.vy * step;
    this.vz += (k * (tz - this.rz) - c * this.vz) * step; this.rz += this.vz * step;
    this.vx += (k * (tx - this.rx) - c * this.vx) * step; this.rx += this.vx * step;
    const s = this.el.style;
    s.setProperty('--tx', this.rx.toFixed(2));
    s.setProperty('--ty', this.ry.toFixed(2));
    s.setProperty('--tz', this.rz.toFixed(2));
  }
}
