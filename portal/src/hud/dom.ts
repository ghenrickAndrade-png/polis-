type Attrs = Record<string, string | number | boolean | undefined | null>;
type Child = Node | string | null | undefined | false;

/** Cria um elemento. `class`, `text` e qualquer atributo; filhos podem ser nós ou strings. */
export function h<K extends keyof HTMLElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: Child[]): HTMLElementTagNameMap[K] {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    if (k === 'class') el.className = String(v);
    else if (k === 'text') el.textContent = String(v);
    else el.setAttribute(k, v === true ? '' : String(v));
  }
  for (const c of children) if (c) el.append(c);
  return el;
}

const SVG_NS = 'http://www.w3.org/2000/svg';
export function svg<K extends keyof SVGElementTagNameMap>(tag: K, attrs: Attrs = {}, ...children: (Node | null | undefined | false)[]): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) {
    if (v === undefined || v === null || v === false) continue;
    el.setAttribute(k, String(v));
  }
  for (const c of children) if (c) el.append(c);
  return el;
}

/** Canvas 2D que acompanha o tamanho CSS do elemento e o devicePixelRatio. */
export class FitCanvas {
  readonly el: HTMLCanvasElement;
  readonly ctx: CanvasRenderingContext2D;
  w = 0;
  h = 0;
  dpr = 1;
  private ro: ResizeObserver | null = null;
  constructor(className: string, private onResize?: () => void) {
    this.el = h('canvas', { class: className, 'aria-hidden': 'true' });
    this.ctx = this.el.getContext('2d') as CanvasRenderingContext2D;
    if (typeof ResizeObserver !== 'undefined') {
      this.ro = new ResizeObserver(() => this.fit());
      this.ro.observe(this.el);
    }
  }
  /** Ajusta o buffer ao tamanho atual. Devolve false se o canvas ainda não tem tamanho. */
  fit(): boolean {
    const w = this.el.clientWidth;
    const hh = this.el.clientHeight;
    const dpr = Math.min(window.devicePixelRatio || 1, 2.5);
    if (w === 0 || hh === 0) return false;
    if (w !== this.w || hh !== this.h || dpr !== this.dpr) {
      this.w = w;
      this.h = hh;
      this.dpr = dpr;
      this.el.width = Math.round(w * dpr);
      this.el.height = Math.round(hh * dpr);
      this.onResize?.();
    }
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    return true;
  }
  dispose() {
    this.ro?.disconnect();
  }
}

/** Cores do tema lidas das variáveis CSS, para os canvases 2D. */
export interface Palette {
  fg: string;
  accent: string;
  /** componentes r,g,b para montar rgba() */
  fgRgb: string;
  accentRgb: string;
}
export function readPalette(root: HTMLElement = document.documentElement): Palette {
  const cs = getComputedStyle(root);
  const fgRgb = cs.getPropertyValue('--fg-rgb').trim() || '240,240,242';
  const accentRgb = cs.getPropertyValue('--accent-rgb').trim() || '232,33,43';
  return { fg: `rgb(${fgRgb})`, accent: `rgb(${accentRgb})`, fgRgb, accentRgb };
}

export const prefersReducedMotion = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
