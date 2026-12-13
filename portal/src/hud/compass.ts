import { FitCanvas, h, readPalette, type Palette } from './dom';

const TICK_DEG = 10;      // uma marca a cada 10°
const VISIBLE_DEG = 86;   // faixa visível: cerca de nove marcas

/**
 * Régua de rumo: uma fita de marcas que desliza conforme o cérebro gira, mais forte no centro e
 * sumindo nas pontas, com um marcador fixo no meio e o ângulo atual em cima.
 */
export class Compass {
  readonly el: HTMLElement;
  private cv: FitCanvas;
  private label: HTMLElement;
  private pal: Palette = readPalette();
  private lastDeg = -1;

  constructor(ariaLabel: string) {
    this.cv = new FitCanvas('compass-ticks');
    this.label = h('span', { class: 'compass-deg', text: '0°' });
    this.el = h('div', { class: 'compass', role: 'img', 'aria-label': ariaLabel }, this.label, this.cv.el);
  }
  setTheme() { this.pal = readPalette(); this.lastDeg = -999; }

  frame(turnDeg: number) {
    const c = this.cv;
    if (!c.fit()) return;
    const deg = Math.round(((turnDeg % 360) + 360) % 360) % 360;
    if (deg !== this.lastDeg) this.label.textContent = `${deg}°`;
    this.lastDeg = deg;
    const { ctx, w, h: hh } = c;
    const { fgRgb, accentRgb } = this.pal;
    ctx.clearRect(0, 0, w, hh);
    const pxPerDeg = w / VISIBLE_DEG;
    const cx = w / 2;
    const top = Math.round(hh * 0.4);
    const th = Math.max(3, Math.round(hh * 0.4));
    const half = VISIBLE_DEG / 2;
    const first = Math.ceil((turnDeg - half) / TICK_DEG) * TICK_DEG;
    for (let d = first; d <= turnDeg + half; d += TICK_DEG) {
      const x = cx + (d - turnDeg) * pxPerDeg;
      const edge = Math.max(0, 1 - Math.abs(x - cx) / (w / 2));
      ctx.fillStyle = `rgba(${fgRgb},${(0.42 * Math.min(1, edge * 1.6)).toFixed(3)})`;
      ctx.fillRect(Math.round(x), top, 1, th);
    }
    ctx.fillStyle = `rgba(${accentRgb},0.7)`;
    ctx.fillRect(Math.round(cx) - 0.25, 0, 1.5, hh);
  }
}
