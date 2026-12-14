import { h, svg } from './dom';

/**
 * Linha-guia: o nome da região fixo no canto superior esquerdo, um ponto vermelho logo abaixo,
 * um trecho reto curto e então uma linha fina até o ponto da região no cérebro. Os painéis ficam
 * por cima e desfocam a linha que passa atrás deles.
 */
export class Callout {
  readonly el: HTMLElement;
  private line: SVGPolylineElement;
  private dot: SVGCircleElement;
  private end: SVGCircleElement;
  private label: HTMLElement;
  private name: HTMLElement;
  private shown = false;
  private x = 0;
  private y = 0;
  private current = '';
  private unit = 1;
  private anchor: { x: number; y: number } | null = null;

  constructor() {
    this.line = svg('polyline', { class: 'callout-line' });
    this.dot = svg('circle', { class: 'callout-dot', r: 2 });
    this.end = svg('circle', { class: 'callout-end', r: 1.5 });
    this.name = h('span', { class: 'callout-name' });
    this.label = h('div', { class: 'callout-label' }, this.name);
    this.el = h('div', { class: 'callout', 'aria-hidden': 'true' },
      svg('svg', { class: 'callout-svg', 'aria-hidden': 'true' }, this.line, this.dot, this.end), this.label);
  }

  /** Tamanho da unidade do palco em px; chamar quando o layout muda. */
  setUnit(u: number) { this.unit = u; this.anchor = null; }

  /** Atualiza a cada quadro. `target` em px da janela; null esconde. */
  frame(name: string | null, target: { x: number; y: number } | null, dt: number) {
    const show = !!name && !!target;
    if (show !== this.shown) { this.shown = show; this.el.classList.toggle('is-on', show); }
    if (!show || !target || !name) return;
    if (name !== this.current) {
      this.current = name;
      this.name.textContent = name;
      this.el.classList.remove('is-swap');
      void this.el.offsetWidth; // reinicia a animação de troca
      this.el.classList.add('is-swap');
    }
    // segue o alvo com um pouco de atraso, para não tremer
    const k = this.x === 0 && this.y === 0 ? 1 : 1 - Math.exp(-dt * 9);
    this.x += (target.x - this.x) * k;
    this.y += (target.y - this.y) * k;
    if (!this.anchor) {
      const r = this.label.getBoundingClientRect();
      this.anchor = { x: r.left - 5.5 * this.unit, y: r.bottom + 4.5 * this.unit };
    }
    const u = this.unit;
    const x0 = this.anchor.x, y0 = this.anchor.y, x1 = x0 + 18.5 * u;
    this.line.setAttribute('points', `${x0.toFixed(1)},${y0.toFixed(1)} ${x1.toFixed(1)},${y0.toFixed(1)} ${this.x.toFixed(1)},${this.y.toFixed(1)}`);
    this.dot.setAttribute('cx', x0.toFixed(1));
    this.dot.setAttribute('cy', y0.toFixed(1));
    this.dot.setAttribute('r', Math.max(2, 1.9 * u).toFixed(1));
    this.end.setAttribute('cx', this.x.toFixed(1));
    this.end.setAttribute('cy', this.y.toFixed(1));
  }
}
