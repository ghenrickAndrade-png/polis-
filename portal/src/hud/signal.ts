import { noise1 } from '../rng';
import { FitCanvas, h, readPalette, type Palette } from './dom';

export interface SignalLabels { title: string; stats: [string, string, string]; now: string }

const WINDOW_S = 5.8;   // segundos visíveis
const RATE = 50;        // amostras por segundo
const N = Math.ceil(WINDOW_S * RATE);

/**
 * Painel "Sinal": um traçado ao vivo que rola para a esquerda. Quanto mais regiões acesas, mais viva
 * a onda; cada sinal enviado aparece como um pico.
 */
export class SignalPanel {
  readonly el: HTMLElement;
  private status: HTMLElement;
  private statEls: HTMLElement[] = [];
  private cv: FitCanvas;
  private pal: Palette = readPalette();
  /** NaN = "sem dado" (antes de o portal abrir): desenhado como linha reta apagada */
  private buf = new Float32Array(N).fill(NaN);
  private head = 0;
  private acc = 0;
  private t = 0;
  private energy = 0.35;
  private kick = 0;

  constructor(private labels: SignalLabels) {
    this.status = h('span', { class: 'panel-status' });
    this.cv = new FitCanvas('sig-wave');
    const stats = h('div', { class: 'stats' });
    for (const cap of labels.stats) {
      const v = h('span', { class: 'stat-value', text: '0' });
      this.statEls.push(v);
      stats.append(h('div', { class: 'stat' }, h('span', { class: 'stat-cap', text: cap }), v));
    }
    this.el = h('section', { class: 'panel panel-signal', 'aria-label': labels.title },
      h('header', { class: 'panel-head' }, h('span', { class: 'panel-title' }, h('i', { class: 'dot' }), labels.title), this.status),
      this.cv.el, stats);
  }

  setTheme() { this.pal = readPalette(); }
  setRegionName(name: string) { if (this.status.textContent !== name) this.status.textContent = name; }
  setStats(a: string, b: string, c: string) {
    this.statEls[0].textContent = a;
    this.statEls[1].textContent = b;
    this.statEls[2].textContent = c;
  }
  /** 0..1: amplitude de repouso. */
  setEnergy(e: number) { this.energy = 0.3 + 0.7 * Math.max(0, Math.min(1, e)); }
  /** Pico quando um sinal entra. */
  spike(strength = 1) { this.kick = Math.min(1.6, this.kick + strength); }

  private sample(): number {
    const t = this.t;
    const base = 0.52 * noise1(t * 0.9, 1) + 0.3 * noise1(t * 2.7, 2) + 0.14 * noise1(t * 8.5, 3) + 0.06 * noise1(t * 23, 4);
    const k = this.kick * Math.sin(t * 46) * 0.9;
    return base * this.energy + k;
  }

  frame(dt: number) {
    this.acc += Math.min(dt, 0.25);
    const step = 1 / RATE;
    while (this.acc >= step) {
      this.acc -= step;
      this.t += step;
      this.kick *= 0.94;
      this.buf[this.head] = this.sample();
      this.head = (this.head + 1) % N;
    }
    this.draw();
  }

  private draw() {
    const c = this.cv;
    if (!c.fit()) return;
    const { ctx, w, h: hh } = c;
    const { fgRgb, accentRgb } = this.pal;
    ctx.clearRect(0, 0, w, hh);
    const fs = Math.max(9, Math.min(11, hh * 0.062));
    const axisH = Math.round(fs + 5);
    const plotH = hh - axisH;
    const xNow = w - 1;          // marca "agora" na ponta direita do eixo
    const xHead = w - 3;         // a amostra mais nova fica um pouco antes
    const pxPerS = (xNow - 0.11 * w) / 5;
    const mid = Math.round(plotH * 0.5);
    const amp = plotH * 0.3;
    // grade quase invisível
    ctx.lineWidth = 1;
    ctx.strokeStyle = `rgba(${fgRgb},0.05)`;
    ctx.beginPath();
    for (let s = 0; s <= 5; s++) { const x = Math.round(xNow - s * pxPerS) + 0.5; ctx.moveTo(x, 0); ctx.lineTo(x, plotH); }
    for (let i = 0; i < 4; i++) { const y = Math.round(plotH * (0.04 + i * 0.227)) + 0.5; ctx.moveTo(0, y); ctx.lineTo(w, y); }
    ctx.stroke();
    // eixo do tempo: as marcas sobem da linha
    ctx.strokeStyle = `rgba(${fgRgb},0.14)`;
    ctx.beginPath();
    ctx.moveTo(0, plotH + 0.5); ctx.lineTo(w, plotH + 0.5);
    for (let s = 0; s <= 5; s++) { const x = Math.round(xNow - s * pxPerS) + 0.5; ctx.moveTo(x, plotH - 3); ctx.lineTo(x, plotH); }
    ctx.stroke();
    ctx.fillStyle = `rgba(${fgRgb},0.4)`;
    ctx.font = `${fs}px "Inter Variable", Inter, system-ui, sans-serif`;
    ctx.textBaseline = 'alphabetic';
    for (let s = 0; s <= 5; s++) {
      const label = s === 0 ? this.labels.now : `-${s}s`;
      ctx.textAlign = s === 0 ? 'right' : 'center';
      ctx.fillText(label, s === 0 ? w : xNow - s * pxPerS, hh - 2);
    }
    // traçado: do mais antigo (esquerda, apagando) ao mais novo (cabeça)
    let started = false;
    let lastX = 0, lastY = mid;
    let gapEnd = -1;
    const fade = ctx.createLinearGradient(0, 0, w, 0);
    fade.addColorStop(0, `rgba(${accentRgb},0)`);
    fade.addColorStop(0.07, `rgba(${accentRgb},0)`);
    fade.addColorStop(0.34, `rgba(${accentRgb},0.95)`);
    fade.addColorStop(1, `rgba(${accentRgb},0.95)`);
    ctx.lineJoin = 'round';
    ctx.lineWidth = 1.1;
    ctx.strokeStyle = fade;
    ctx.beginPath();
    for (let i = 0; i < N; i++) {
      const v = this.buf[(this.head + i) % N];
      const x = xHead - ((N - 1 - i) / RATE) * pxPerS;
      if (Number.isNaN(v)) { gapEnd = x; continue; }
      const y = mid - Math.max(-1.55, Math.min(1.55, v)) * amp;
      if (!started) { ctx.moveTo(x, y); started = true; } else ctx.lineTo(x, y);
      lastX = x; lastY = y;
    }
    ctx.stroke();
    if (gapEnd > 0) {
      const flat = ctx.createLinearGradient(0, 0, w, 0);
      flat.addColorStop(0.05, `rgba(${fgRgb},0)`);
      flat.addColorStop(0.3, `rgba(${fgRgb},0.3)`);
      flat.addColorStop(1, `rgba(${fgRgb},0.3)`);
      ctx.strokeStyle = flat;
      ctx.beginPath(); ctx.moveTo(0, mid + 0.5); ctx.lineTo(gapEnd, mid + 0.5); ctx.stroke();
    }
    if (started) {
      ctx.fillStyle = `rgba(${accentRgb},0.22)`;
      ctx.beginPath(); ctx.arc(lastX, lastY, 4.2, 0, 6.283); ctx.fill();
      ctx.fillStyle = `rgb(${accentRgb})`;
      ctx.beginPath(); ctx.arc(lastX, lastY, 1.7, 0, 6.283); ctx.fill();
    }
  }
}
