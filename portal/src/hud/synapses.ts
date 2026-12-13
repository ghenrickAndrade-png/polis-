import { mulberry32 } from '../rng';
import { FitCanvas, h, readPalette, type Palette } from './dom';

interface Node { x: number; y: number; edges: number[]; glow: number }
interface Edge { a: number; b: number }
interface Firing { edge: number; from: number; t0: number; dur: number; hops: number; red: boolean }

export interface SynapsesLabels { title: string; firing: (n: number) => string; stats: [string, string, string] }

const COLS = 10;
const ROWS = 6;
const BARS = 43;
const RULER_TICKS = 81;

/**
 * Painel "Sinapses": uma rede de nós em grade irregular. Arestas disparam (vermelho + faísca branca
 * que corre de um nó ao outro) e podem propagar para vizinhas; a tira de barras registra a atividade.
 */
export class SynapsesPanel {
  readonly el: HTMLElement;
  private status: HTMLElement;
  private statEls: HTMLElement[] = [];
  private net: FitCanvas;
  private bars: FitCanvas;
  private nodes: Node[] = [];
  private edges: Edge[] = [];
  private firing: Firing[] = [];
  private rand = mulberry32(20240607);
  private pal: Palette = readPalette();
  private activity = 0.25;
  private spawnAcc = 0;
  private hist: number[] = new Array(BARS).fill(0);
  private histAcc = 0;
  private histPeak = 0;
  private lastCount = -1;
  private bornAt = 0;

  constructor(private labels: SynapsesLabels) {
    this.status = h('span', { class: 'panel-status', 'aria-live': 'off' });
    this.net = new FitCanvas('syn-net');
    this.bars = new FitCanvas('syn-bars');
    const stats = h('div', { class: 'stats' });
    for (const cap of labels.stats) {
      const v = h('span', { class: 'stat-value', text: '0' });
      this.statEls.push(v);
      stats.append(h('div', { class: 'stat' }, h('span', { class: 'stat-cap', text: cap }), v));
    }
    this.el = h('section', { class: 'panel panel-synapses', 'aria-label': labels.title },
      h('header', { class: 'panel-head' }, h('span', { class: 'panel-title' }, h('i', { class: 'dot' }), labels.title), this.status),
      this.net.el, this.bars.el, stats);
    this.build();
    // a tira nasce quase vazia e se enche pela direita
    for (let i = BARS - 9; i < BARS; i++) this.hist[i] = Math.max(0, Math.round(this.rand() * 4 - 0.6));
  }

  private build() {
    const r = mulberry32(977);
    for (let j = 0; j < ROWS; j++) {
      for (let i = 0; i < COLS; i++) {
        const jx = (r() - 0.5) * 0.62;
        const jy = (r() - 0.5) * 0.62;
        this.nodes.push({ x: (i + 0.5 + jx) / COLS, y: (j + 0.5 + jy) / ROWS, edges: [], glow: 0 });
      }
    }
    const add = (a: number, b: number) => {
      const id = this.edges.length;
      this.edges.push({ a, b });
      this.nodes[a].edges.push(id);
      this.nodes[b].edges.push(id);
    };
    for (let j = 0; j < ROWS; j++) {
      for (let i = 0; i < COLS; i++) {
        const n = j * COLS + i;
        if (i < COLS - 1 && r() < 0.78) add(n, n + 1);
        if (j < ROWS - 1 && r() < 0.74) add(n, n + COLS);
        if (i < COLS - 1 && j < ROWS - 1 && r() < 0.16) add(n, n + COLS + 1);
        if (i > 0 && j < ROWS - 1 && r() < 0.12) add(n, n + COLS - 1);
      }
    }
    // nenhum nó solto
    for (let n = 0; n < this.nodes.length; n++) {
      if (this.nodes[n].edges.length === 0) add(n, n % COLS < COLS - 1 ? n + 1 : n - 1);
    }
  }

  setTheme() { this.pal = readPalette(); }
  setStats(a: string, b: string, c: string) {
    this.statEls[0].textContent = a;
    this.statEls[1].textContent = b;
    this.statEls[2].textContent = c;
  }
  /** Marca o instante em que o HUD aparece: as arestas se desenham a partir daí. */
  reveal(now: number) { this.bornAt = now; }
  /** 0..1: quanto a rede está ativa em repouso (cresce com as regiões acesas). */
  setActivity(level: number) { this.activity = Math.max(0, Math.min(1, level)); }
  get firingCount() { return this.firing.length; }

  /** Rajada: muitas arestas disparam de uma vez (quando um sinal entra no cérebro). */
  burst(now: number, strength = 1) {
    const n = Math.round(10 + 14 * strength);
    for (let i = 0; i < n; i++) this.fire(now + this.rand() * 0.5, undefined, 2);
  }

  private fire(now: number, fromNode?: number, hops = 1) {
    if (this.firing.length > 60) return;
    let edge: number;
    let from: number;
    if (fromNode === undefined) {
      edge = Math.floor(this.rand() * this.edges.length);
      from = this.rand() < 0.5 ? this.edges[edge].a : this.edges[edge].b;
    } else {
      const opts = this.nodes[fromNode].edges;
      edge = opts[Math.floor(this.rand() * opts.length)];
      from = fromNode;
    }
    if (this.firing.some((f) => f.edge === edge)) return;
    this.firing.push({ edge, from, t0: now, dur: 0.55 + this.rand() * 0.75, hops, red: this.rand() < 0.22 });
  }

  frame(now: number, dt: number) {
    // nascimento espontâneo
    const rate = 1.2 + this.activity * 7.5; // disparos por segundo
    this.spawnAcc += Math.min(dt, 0.1) * rate;
    while (this.spawnAcc >= 1) { this.spawnAcc -= 1; this.fire(now, undefined, this.rand() < 0.55 ? 2 : 1); }
    // término + propagação
    for (let i = this.firing.length - 1; i >= 0; i--) {
      const f = this.firing[i];
      if (now - f.t0 >= f.dur) {
        const e = this.edges[f.edge];
        const to = f.from === e.a ? e.b : e.a;
        this.nodes[to].glow = 1;
        this.firing.splice(i, 1);
        if (f.hops > 0 && this.rand() < 0.62) this.fire(now, to, f.hops - 1);
      }
    }
    for (const n of this.nodes) n.glow = Math.max(0, n.glow - dt * 1.6);
    // histograma: uma barra nova a cada 0,6 s com o pico do período
    const live = this.firing.filter((f) => now >= f.t0).length;
    this.histPeak = Math.max(this.histPeak, live);
    this.histAcc += dt;
    if (this.histAcc >= 0.6) { this.histAcc = 0; this.hist.shift(); this.hist.push(this.histPeak); this.histPeak = 0; }
    if (live !== this.lastCount) { this.lastCount = live; this.status.textContent = this.labels.firing(live); }
    this.drawNet(now);
    this.drawBars();
  }

  private drawNet(now: number) {
    const c = this.net;
    if (!c.fit()) return;
    const { ctx, w, h: hh } = c;
    const { fgRgb, accentRgb } = this.pal;
    ctx.clearRect(0, 0, w, hh);
    const X = (n: Node) => n.x * w;
    const Y = (n: Node) => n.y * hh;
    // a rede aparece aos poucos: primeiro os nós, depois as arestas
    const grow = Math.min(1, Math.max(0, (now - this.bornAt - 0.3) / 1.4));
    ctx.lineWidth = 1;
    ctx.strokeStyle = `rgba(${fgRgb},${(0.15 * grow).toFixed(3)})`;
    ctx.beginPath();
    for (const e of this.edges) { const a = this.nodes[e.a], b = this.nodes[e.b]; ctx.moveTo(X(a), Y(a)); ctx.lineTo(X(b), Y(b)); }
    ctx.stroke();
    // pulsos: um traço curto e grosso corre de um nó ao outro
    ctx.lineCap = 'round';
    for (const f of this.firing) {
      const p = (now - f.t0) / f.dur;
      if (p < 0) continue;
      const e = this.edges[f.edge];
      const a = this.nodes[f.from];
      const b = this.nodes[f.from === e.a ? e.b : e.a];
      const env = Math.sin(Math.min(1, p) * Math.PI);
      ctx.strokeStyle = `rgba(${fgRgb},${(0.1 + 0.25 * env).toFixed(3)})`;
      ctx.lineWidth = 1;
      ctx.beginPath(); ctx.moveTo(X(a), Y(a)); ctx.lineTo(X(b), Y(b)); ctx.stroke();
      const s0 = Math.max(0, p - 0.26), s1 = Math.min(1, p + 0.04);
      ctx.strokeStyle = f.red ? `rgba(${accentRgb},${(0.95 * env + 0.05).toFixed(3)})` : `rgba(${fgRgb},${(0.95 * env + 0.05).toFixed(3)})`;
      ctx.lineWidth = 1.9;
      ctx.beginPath();
      ctx.moveTo(X(a) + (X(b) - X(a)) * s0, Y(a) + (Y(b) - Y(a)) * s0);
      ctx.lineTo(X(a) + (X(b) - X(a)) * s1, Y(a) + (Y(b) - Y(a)) * s1);
      ctx.stroke();
      // o nó de origem fica vermelho, com um halo
      ctx.fillStyle = `rgba(${accentRgb},${(0.22 * env).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(X(a), Y(a), 4.2, 0, 6.283); ctx.fill();
      ctx.fillStyle = `rgba(${accentRgb},${(0.95 * env).toFixed(3)})`;
      ctx.beginPath(); ctx.arc(X(a), Y(a), 1.9, 0, 6.283); ctx.fill();
    }
    ctx.lineCap = 'butt';
    for (const n of this.nodes) {
      if (n.glow > 0.02) {
        ctx.fillStyle = `rgba(${accentRgb},${(0.22 * n.glow).toFixed(3)})`;
        ctx.beginPath(); ctx.arc(X(n), Y(n), 4.2, 0, 6.283); ctx.fill();
        ctx.fillStyle = `rgba(${accentRgb},${n.glow.toFixed(3)})`;
        ctx.beginPath(); ctx.arc(X(n), Y(n), 1.5 + n.glow * 0.9, 0, 6.283); ctx.fill();
      } else {
        ctx.fillStyle = `rgba(${fgRgb},0.55)`;
        ctx.beginPath(); ctx.arc(X(n), Y(n), 1.05, 0, 6.283); ctx.fill();
      }
    }
  }

  /** Régua de marcas (uma maior a cada cinco) e, embaixo, a tira de barras que rola para a esquerda. */
  private drawBars() {
    const c = this.bars;
    if (!c.fit()) return;
    const { ctx, w, h: hh } = c;
    const { fgRgb, accentRgb } = this.pal;
    ctx.clearRect(0, 0, w, hh);
    // régua
    const rulerY = Math.max(3, Math.round(hh * 0.24));
    ctx.fillStyle = `rgba(${fgRgb},0.16)`;
    ctx.fillRect(0, rulerY, w, 1);
    for (let i = 0; i < RULER_TICKS; i++) {
      const x = Math.round((i / (RULER_TICKS - 1)) * (w - 1));
      const th = i % 5 === 0 ? rulerY : Math.max(1, Math.round(rulerY * 0.55));
      ctx.fillRect(x, rulerY - th, 1, th);
    }
    // barras: zero vira um tracinho; as mais novas, à direita, são vermelhas
    const top = rulerY + 3;
    const maxH = Math.max(3, hh - top);
    const max = Math.max(8, ...this.hist);
    const step = w / BARS;
    const bw = Math.max(1, step * 0.74);
    for (let i = 0; i < BARS; i++) {
      const v = this.hist[i] / max;
      const bh = Math.max(1, Math.round(v * maxH));
      ctx.fillStyle = i >= BARS - 4 ? `rgba(${accentRgb},0.95)` : `rgba(${fgRgb},${bh <= 1 ? 0.3 : 0.44})`;
      ctx.fillRect(i * step, hh - bh, bw, bh);
    }
  }
}
