import { noise1 } from '../rng';
import { FitCanvas, h, readPalette, type Palette } from './dom';

export interface SignalLabels { title: string; stats: [string, string, string]; now: string }

const WINDOW_S = 5.8;   // segundos visíveis
const RATE = 50;        // amostras por segundo
const N = Math.ceil(WINDOW_S * RATE);
/** Parado, o traçado redesenha no máximo uma vez a cada tanto (ms). */
const STILL_REDRAW_MS = 1000;
/** Parado, um sinal enviado acrescenta este trecho (s) de uma vez, com o pico, sem rolar. */
const STILL_SPIKE_S = 0.6;
/** O traçado é montado em números inteiros: a altura vai em 1/SUB de pixel (invisível na tela). */
const SUB = 16;

/** Tudo o que o desenho precisa e que só muda com o tamanho ou o tema. */
interface SignalStyle {
  w: number; h: number;
  /** "agora" na ponta direita do eixo; pixels por segundo; linha do meio e amplitude do traçado */
  xNow: number; pxPerS: number; mid: number; amp: number;
  /** a amostra i do buffer fica em x0 + i·dx (a mais nova um pouco antes de "agora") */
  x0: number; dx: number;
  font: string; fade: CanvasGradient; flat: CanvasGradient; grid: Path2D; ticks: Path2D;
}

/**
 * Painel "Sinal": um traçado ao vivo que rola para a esquerda. Quanto mais regiões acesas, mais viva
 * a onda; cada sinal enviado aparece como um pico. Com movimento reduzido ou pausa (`setReduced`), o
 * traçado fica parado e só muda quando um sinal entra.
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
  private still = false;
  /** o painel está à vista (o trilho escondido não desenha; a onda continua correndo) */
  private visible = true;
  /** parado: há algo novo para desenhar, e quando foi o último desenho (performance.now) */
  private dirty = true;
  private drawnAt = -Infinity;
  /** rótulos do eixo do tempo ("agora", "-1s"…), feitos uma vez */
  private axis: string[];
  /** medidas, fonte, degradês, grade e eixo do desenho: refeitos só quando o tamanho ou o tema mudam */
  private sty: SignalStyle | null = null;
  /**
   * fonte já posta no contexto. Pôr a fonte no canvas (mesmo a mesma) faz o navegador recalcular o estilo da
   * página no meio do quadro; o contexto só a esquece quando o canvas muda de tamanho (e aí `repaint` zera isto)
   */
  private fontOn = '';

  constructor(labels: SignalLabels) {
    this.axis = [labels.now, '-1s', '-2s', '-3s', '-4s', '-5s'];
    this.status = h('span', { class: 'panel-status' });
    // trocar o tamanho do canvas apaga o desenho: ele é refeito na hora (sem um quadro em branco)
    this.cv = new FitCanvas('sig-wave', () => this.repaint());
    // uma fonte que acaba de carregar só vale no canvas quando a fonte é posta de novo
    if (typeof document !== 'undefined' && document.fonts) {
      document.fonts.addEventListener('loadingdone', () => { this.fontOn = ''; this.redraw(true); });
    }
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

  setTheme() { this.pal = readPalette(); this.sty = null; this.redraw(true); }
  setRegionName(name: string) { if (this.status.textContent !== name) this.status.textContent = name; }
  setStats(a: string, b: string, c: string) {
    this.statEls[0].textContent = a;
    this.statEls[1].textContent = b;
    this.statEls[2].textContent = c;
  }
  /** 0..1: amplitude de repouso. */
  setEnergy(e: number) { this.energy = 0.3 + 0.7 * Math.max(0, Math.min(1, e)); }
  /** Pico quando um sinal entra. Parado, o trecho com o pico entra de uma vez. */
  spike(strength = 1) {
    this.kick = Math.min(1.6, this.kick + strength);
    if (this.still) { this.record(STILL_SPIKE_S); this.redraw(); }
  }

  /**
   * Movimento reduzido ou pausa: o traçado para de rolar e só é redesenhado quando os dados mudam
   * (no máximo uma vez por segundo). Parado desde o começo, mostra um trecho fixo da onda em vez da linha vazia.
   */
  setReduced(on: boolean) {
    if (on === this.still) return;
    this.still = on;
    if (on && Number.isNaN(this.buf[(this.head + N - 1) % N])) this.record(WINDOW_S);
    this.redraw(true);
  }

  /**
   * O painel saiu de vista (o trilho escondido): a onda continua sendo gravada, mas nada é desenhado.
   * Ao voltar, desenha logo.
   */
  setVisible(on: boolean) {
    if (on === this.visible) return;
    this.visible = on;
    if (on) this.redraw(true);
  }

  /** Pede um desenho (parado). `soon`: sem esperar o intervalo mínimo (o canvas foi apagado, o tema mudou). */
  private redraw(soon = false) {
    this.dirty = true;
    if (soon) this.drawnAt = -Infinity;
  }

  /** O canvas mudou de tamanho (e foi apagado, com o estado do contexto): redesenha já, se estiver à vista. */
  private repaint() {
    this.fontOn = '';
    this.redraw(true);
    if (this.visible) { this.draw(); this.dirty = false; this.drawnAt = performance.now(); }
  }

  private sample(): number {
    const t = this.t;
    const base = 0.52 * noise1(t * 0.9, 1) + 0.3 * noise1(t * 2.7, 2) + 0.14 * noise1(t * 8.5, 3) + 0.06 * noise1(t * 23, 4);
    const k = this.kick * Math.sin(t * 46) * 0.9;
    return base * this.energy + k;
  }

  /** Grava `seconds` de amostras novas na ponta direita (o resto anda para a esquerda). */
  private record(seconds: number) {
    this.acc += seconds;
    const step = 1 / RATE;
    while (this.acc >= step) {
      this.acc -= step;
      this.t += step;
      this.kick *= 0.94;
      this.buf[this.head] = this.sample();
      this.head = (this.head + 1) % N;
    }
  }

  frame(dt: number) {
    if (this.still) {
      const ms = performance.now();
      if (this.visible && this.dirty && ms - this.drawnAt >= STILL_REDRAW_MS) { this.draw(); this.dirty = false; this.drawnAt = ms; }
      return;
    }
    this.record(Math.min(dt, 0.25));
    if (this.visible) this.draw();
  }

  /** Medidas, fonte, degradês, grade e eixo para este tamanho e tema (criados uma vez, não a cada quadro). */
  private styles(ctx: CanvasRenderingContext2D, w: number, hh: number): SignalStyle {
    const st = this.sty;
    if (st && st.w === w && st.h === hh) return st;
    const { fgRgb, accentRgb } = this.pal;
    const fs = Math.max(9, Math.min(11, hh * 0.062));
    const axisH = Math.round(fs + 5);
    const plotH = hh - axisH;
    const xNow = w - 1;          // marca "agora" na ponta direita do eixo
    const xHead = w - 3;         // a amostra mais nova fica um pouco antes
    const pxPerS = (xNow - 0.11 * w) / 5;
    const dx = pxPerS / RATE;
    const fade = ctx.createLinearGradient(0, 0, w, 0);
    fade.addColorStop(0, `rgba(${accentRgb},0)`);
    fade.addColorStop(0.07, `rgba(${accentRgb},0)`);
    fade.addColorStop(0.34, `rgba(${accentRgb},0.95)`);
    fade.addColorStop(1, `rgba(${accentRgb},0.95)`);
    const flat = ctx.createLinearGradient(0, 0, w, 0);
    flat.addColorStop(0.05, `rgba(${fgRgb},0)`);
    flat.addColorStop(0.3, `rgba(${fgRgb},0.3)`);
    flat.addColorStop(1, `rgba(${fgRgb},0.3)`);
    // grade quase invisível
    const grid = new Path2D();
    for (let s = 0; s <= 5; s++) { const x = Math.round(xNow - s * pxPerS) + 0.5; grid.moveTo(x, 0); grid.lineTo(x, plotH); }
    for (let i = 0; i < 4; i++) { const y = Math.round(plotH * (0.04 + i * 0.227)) + 0.5; grid.moveTo(0, y); grid.lineTo(w, y); }
    // eixo do tempo: as marcas sobem da linha
    const ticks = new Path2D();
    ticks.moveTo(0, plotH + 0.5); ticks.lineTo(w, plotH + 0.5);
    for (let s = 0; s <= 5; s++) { const x = Math.round(xNow - s * pxPerS) + 0.5; ticks.moveTo(x, plotH - 3); ticks.lineTo(x, plotH); }
    this.sty = {
      w, h: hh, xNow, pxPerS, mid: Math.round(plotH * 0.5), amp: plotH * 0.3, x0: xHead - (N - 1) * dx, dx,
      font: `${fs}px "Inter Variable", Inter, system-ui, sans-serif`, fade, flat, grid, ticks,
    };
    return this.sty;
  }

  /**
   * As cores são fixas (do tema), a transparência vai em globalAlpha e a grade vem pronta: nada é criado a
   * cada quadro. Os 290 pontos do traçado vão ao canvas como inteiros (amostra, altura em 1/SUB px) sob uma
   * transformação, porque cada número quebrado passado ao canvas vira um objeto novo no motor do JavaScript.
   */
  private draw() {
    const c = this.cv;
    if (!c.fit()) return;
    const { ctx, w, h: hh, dpr } = c;
    const { fg, accent } = this.pal;
    const st = this.styles(ctx, w, hh);
    const { xNow, pxPerS, mid, amp, x0, dx } = st;
    ctx.clearRect(0, 0, w, hh);
    ctx.lineWidth = 1;
    ctx.strokeStyle = fg;
    ctx.globalAlpha = 0.05;
    ctx.stroke(st.grid);
    ctx.globalAlpha = 0.14;
    ctx.stroke(st.ticks);
    ctx.fillStyle = fg;
    ctx.globalAlpha = 0.4;
    if (this.fontOn !== st.font) {
      this.fontOn = st.font;
      ctx.font = st.font;
    }
    ctx.textBaseline = 'alphabetic';
    for (let s = 0; s <= 5; s++) {
      ctx.textAlign = s === 0 ? 'right' : 'center';
      ctx.fillText(this.axis[s], s === 0 ? w : xNow - s * pxPerS, hh - 2);
    }
    ctx.globalAlpha = 1;
    // traçado: do mais antigo (esquerda, apagando) ao mais novo (cabeça); a amostra i fica em x0 + i·dx
    let first = -1, last = -1, lastY = 0;
    let gap = -1;
    ctx.setTransform(dpr * dx, 0, 0, -dpr / SUB, dpr * x0, dpr * mid);
    ctx.beginPath();
    for (let i = 0; i < N; i++) {
      const v = this.buf[(this.head + i) % N];
      if (Number.isNaN(v)) { gap = i; continue; }
      const y = Math.round(Math.max(-1.55, Math.min(1.55, v)) * amp * SUB) | 0;
      if (first < 0) { ctx.moveTo(i, y); first = i; } else ctx.lineTo(i, y);
      last = i; lastY = y;
    }
    // o traço é pintado na escala normal: a espessura e o degradê ficam em pixels CSS
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    ctx.lineJoin = 'round';
    ctx.lineWidth = 1.1;
    ctx.strokeStyle = st.fade;
    ctx.stroke();
    const gapEnd = gap < 0 ? -1 : x0 + gap * dx;
    if (gapEnd > 0) {
      ctx.strokeStyle = st.flat;
      ctx.beginPath(); ctx.moveTo(0, mid + 0.5); ctx.lineTo(gapEnd, mid + 0.5); ctx.stroke();
    }
    if (last >= 0) {
      const lastX = x0 + last * dx, ly = mid - lastY / SUB;
      ctx.fillStyle = accent;
      ctx.globalAlpha = 0.22;
      ctx.beginPath(); ctx.arc(lastX, ly, 4.2, 0, 6.283); ctx.fill();
      ctx.globalAlpha = 1;
      ctx.beginPath(); ctx.arc(lastX, ly, 1.7, 0, 6.283); ctx.fill();
    }
  }
}
