import { h } from './dom';
import { DOT, FULL, HEAD, LABEL_TUNING, pinInside, placeLabels, shownLevel, type LabelInput, type LabelState, type Level } from '../labelLayout';
import type { Box } from '../layout';

export interface RegionLabelData { name: string; count: string; notes: string[] }
export interface ScreenPoint { x: number; y: number; visible: boolean; depth: number }

/** Opacidade mínima de um rótulo à vista dentro do cérebro (o esmaecer pela profundidade para aqui). */
const LABEL_MIN_OPACITY = 0.9;
/** vão entre o nome e o contador (o gap de `.l3` no CSS) */
const HEAD_GAP = 2;
/** constante de tempo da velocidade das âncoras na tela (s) */
const SPEED_TAU = 0.12;

interface Item {
  root: HTMLElement;
  name: HTMLElement;
  count: HTMLElement;
  notes: HTMLElement;
  /** as partes que esmaecem juntas: nome e contador; as notas */
  head: readonly HTMLElement[];
  lines: readonly HTMLElement[];
  /** escondido (opacidade 0 e sem toque); começa assim, como no CSS */
  hidden: boolean;
  /** degrau escrito por último nas classes (inteiro = sem classe) */
  level: Level;
  /** quanto o nome e o contador, e as notas, estão à vista (0 a 1, antes da curva do esmaecer) */
  headT: number;
  notesT: number;
  /** opacidade escrita por último em cada parte ('' = inteira, sem estilo) */
  headOp: string;
  notesOp: string;
  /** quanto o ponto da âncora está à vista (0 a 1) e o que ficou escrito em `--l3-dot` */
  dotT: number;
  dotOp: string;
  /** tamanhos medidos (px) do nome e do contador: na troca de dados (`setData`) e pelo ResizeObserver */
  nameW: number; nameH: number; countW: number; countH: number;
  /** o texto escrito por último: `setData` só reescreve (e mede) o rótulo que mudou */
  nameText: string;
  countText: string;
  notesText: readonly string[];
}

/** `v` anda até `target` no máximo `step`. */
function approach(v: number, target: number, step: number): number {
  return v < target ? Math.min(target, v + step) : Math.max(target, v - step);
}

/**
 * Escreve o esmaecer de uma parte do rótulo (só quando muda): de 0 a 1, com a curva suave do `ease` do CSS; em 0
 * a parte some de vez (`visibility`), inteira fica sem estilo. Devolve o que ficou escrito.
 */
function paintFade(els: readonly HTMLElement[], t: number, last: string): string {
  const op = t >= 1 ? '' : t <= 0 ? '0' : (t * t * (3 - 2 * t)).toFixed(3);
  if (op === last) return last;
  for (const e of els) {
    e.style.opacity = op;
    e.style.visibility = t <= 0 ? 'hidden' : '';
  }
  return op;
}

/** O mesmo para o ponto da âncora, o `::before` que o estilo inline não alcança: pela variável `--l3-dot` do CSS. */
function paintDot(root: HTMLElement, t: number, last: string): string {
  const op = t >= 1 ? '' : t <= 0 ? '0' : (t * t * (3 - 2 * t)).toFixed(3);
  if (op === last) return last;
  if (op) root.style.setProperty('--l3-dot', op);
  else root.style.removeProperty('--l3-dot');
  return op;
}

/**
 * Rótulos presos às regiões quando a câmera entra no cérebro: nome, contador de sinais e
 * trechos das notas enviadas para lá, flutuando entre as fibras.
 *
 * Teclado: os sete rótulos ficam sempre na ordem do Tab (dentro e fora do cérebro), na ordem dos dias.
 * Quem recebe o foco do teclado avisa `onFocus`, que vira o cérebro para a região; esse rótulo aparece inteiro
 * mesmo fora do cérebro, então o foco nunca cai num controle invisível. Enter abre a nota (`onPick`).
 * Clique e toque não dão o foco ao rótulo: só abrem a nota. Se o foco do aperto virasse o cérebro, o rótulo
 * sairia de baixo do ponteiro antes de soltar e o clique se perderia.
 *
 * Dentro do cérebro nenhum texto cai sobre outro nem fica meio sob o vidro do HUD: quem não cabe perde as notas
 * e, se ainda não couber, fica só com o ponto (sem texto e sem toque). Quem decide é `placeLabels`
 * (labelLayout.ts); os tamanhos são medidos quando os dados mudam (`setData`) e, com as fontes e a janela, vêm do
 * ResizeObserver, então o quadro não lê o layout, e o texto esmaece escrito no próprio quadro, sem transição do
 * CSS (que recalcularia o estilo fora dele).
 */
export class Labels3D {
  readonly el: HTMLElement;
  private items: Item[] = [];
  private strength = 0;
  /** rótulo com o foco do teclado (com o anel de foco); foco devolvido por script depois de um clique não conta */
  private focused: number | null = null;
  /** entradas do arranjo (reaproveitadas a cada quadro) e o degrau de cada rótulo no quadro anterior */
  private inputs: LabelInput[] = [];
  private states: LabelState[] = [];
  /** vidro do HUD (com o lugar aonde ainda vai e onde está agora) e a área da janela, em px da camada: medidos no layout */
  private obstacles: readonly Box[] = [];
  private glass: readonly Box[] = [];
  private bounds: Box | null = null;
  private clock = 0;
  /** já há uma posição anterior de cada âncora (para a velocidade) */
  private primed = false;

  constructor(n: number, onPick: (region: number) => void, private onFocus: (region: number | null) => void, order?: readonly number[]) {
    this.el = h('div', { class: 'labels3d' });
    const ro = typeof ResizeObserver === 'function' ? new ResizeObserver((entries) => this.measured(entries)) : null;
    for (let i = 0; i < n; i++) {
      const name = h('span', { class: 'l3-name' });
      const count = h('span', { class: 'l3-count' });
      const notes = h('span', { class: 'l3-notes' });
      // fora do cérebro só aparece com o foco do teclado: se a nota fecha pelo ponteiro, os cartões não lhe devolvem o foco
      const root = h('button', { class: 'l3', type: 'button', 'data-keyboard-only': true }, name, count, notes);
      // o aperto do mouse (e o do toque, que o navegador repete como mouse) não leva o foco; o clique continua valendo.
      // Se outro rótulo tinha o foco do teclado, ele o solta: a região da vez passa a ser a da nota que vai abrir
      root.addEventListener('mousedown', (e) => {
        e.preventDefault();
        if (this.focused !== null && this.focused !== i) this.items[this.focused].root.blur();
      });
      root.addEventListener('click', () => onPick(i));
      root.addEventListener('focus', () => { if (root.matches(':focus-visible')) this.setFocused(i); });
      // o foco chegou sem anel e a pessoa usou o teclado nele (o anel aparece): passa a valer como foco do teclado
      root.addEventListener('keyup', () => { if (this.focused !== i && document.activeElement === root && root.matches(':focus-visible')) this.setFocused(i); });
      root.addEventListener('blur', () => { if (this.focused === i) this.setFocused(null); });
      this.items.push({ root, name, count, notes, head: [name, count], lines: [notes], hidden: true, level: FULL, headT: 1, notesT: 1, headOp: '', notesOp: '', dotT: 1, dotOp: '', nameW: 0, nameH: 0, countW: 0, countH: 0, nameText: '', countText: '', notesText: [] });
      this.inputs.push({ shown: false, x: 0, y: 0, vx: 0, vy: 0, depth: 1, headW: 0, headH: 0, notesW: 0, notesH: 0 });
      for (const e of [name, count, notes]) ro?.observe(e);
    }
    const seq = order && order.length === n ? order : this.items.map((_, i) => i);
    for (const i of seq) this.el.append(this.items[i].root);
  }

  private setFocused(i: number | null) {
    this.focused = i;
    this.onFocus(i);
  }

  /** Nome e contador juntos (o botão), dos tamanhos de cada um. */
  private headSize(i: number) {
    const it = this.items[i];
    const inp = this.inputs[i];
    inp.headW = Math.max(it.nameW, it.countW);
    inp.headH = it.nameH + HEAD_GAP + it.countH;
  }

  /** Tamanhos novos do nome, do contador ou das notas (fonte carregada, notas escondidas no celular). */
  private measured(entries: ResizeObserverEntry[]) {
    for (const e of entries) {
      const box = e.borderBoxSize?.[0];
      const w = box ? box.inlineSize : e.contentRect.width;
      const hh = box ? box.blockSize : e.contentRect.height;
      for (let i = 0; i < this.items.length; i++) {
        const it = this.items[i];
        const inp = this.inputs[i];
        if (e.target === it.name) { it.nameW = w; it.nameH = hh; }
        else if (e.target === it.count) { it.countW = w; it.countH = hh; }
        else if (e.target === it.notes) { inp.notesW = w; inp.notesH = hh; }
        else continue;
        this.headSize(i);
        break;
      }
    }
  }

  /**
   * Dados novos. Só o rótulo cujo texto mudou é reescrito, e é medido na hora: o arranjo do quadro seguinte já usa os
   * tamanhos novos. Pelo ResizeObserver eles só chegariam depois do layout desse quadro, que pintaria o texto novo (as
   * notas mais longas que outra aba gravou, a nota enviada agora) no degrau de antes: por cima dos outros rótulos, sob
   * o vidro ou fora da janela. É uma leitura do layout por troca de dados, nunca por quadro (o `applyStats` de 20 s
   * traz os mesmos textos: nada é escrito nem medido); o ResizeObserver continua com as fontes e a janela. E o que
   * não cabe mais no texto novo some na hora, sem esmaecer (`changed` no arranjo).
   */
  setData(data: RegionLabelData[]) {
    const changed: number[] = [];
    data.forEach((d, i) => {
      const it = this.items[i];
      if (!it) return;
      const sameNotes = d.notes.length === it.notesText.length && d.notes.every((t, k) => t === it.notesText[k]);
      const sameHead = d.name === it.nameText && d.count === it.countText;
      if (sameHead && sameNotes) return;
      if (d.name !== it.nameText) it.name.textContent = d.name;
      if (d.count !== it.countText) it.count.textContent = d.count;
      if (!sameHead) it.root.setAttribute('aria-label', `${d.name}: ${Number(d.count)} sinais`);
      if (!sameNotes) it.notes.replaceChildren(...d.notes.map((t) => h('i', { text: t })));
      it.nameText = d.name;
      it.countText = d.count;
      it.notesText = d.notes.slice();
      changed.push(i);
    });
    // primeiro as escritas de todos, depois as leituras: um layout só. As notas escondidas pelo CSS (no celular) medem
    // 0 × 0, como o ResizeObserver as vê; o deslocamento do rótulo (translate3d) não muda a largura nem a altura
    for (const i of changed) {
      const it = this.items[i];
      const inp = this.inputs[i];
      const n = it.name.getBoundingClientRect();
      const c = it.count.getBoundingClientRect();
      const ns = it.notes.getBoundingClientRect();
      it.nameW = n.width; it.nameH = n.height;
      it.countW = c.width; it.countH = c.height;
      inp.notesW = ns.width; inp.notesH = ns.height;
      this.headSize(i);
      inp.changed = true;
    }
  }

  /**
   * Vidro do HUD que os rótulos evitam (com o lugar aonde ele ainda vai, como a barra que balança), onde ele está agora
   * (`glass`, sem isto o mesmo) e a área da janela, em px da camada. Medidos no layout, não a cada quadro; as caixas
   * podem mudar no lugar (a paralaxe e o balanço movem o vidro sem ler o layout).
   */
  setObstacles(obstacles: readonly Box[], bounds: Box | null, glass: readonly Box[] = obstacles) {
    this.obstacles = obstacles;
    this.glass = glass;
    this.bounds = bounds;
  }

  /**
   * `zoom` controla quanto os rótulos aparecem (somem na vista geral, menos o que tem o foco). `highlight` é a
   * região em destaque no cérebro neste quadro: o rótulo dela tem a vez logo depois do que tem o foco do teclado.
   */
  frame(zoom: number, pos: (region: number) => ScreenPoint, dt: number, highlight: number | null = null) {
    const want = Math.max(0, Math.min(1, (zoom - 1.45) / 0.6));
    this.strength += (want - this.strength) * (1 - Math.exp(-dt * 6));
    const on = this.strength > 0.02;
    this.el.classList.toggle('is-on', on);
    this.clock += dt;
    const k = dt > 0 ? 1 - Math.exp(-dt / SPEED_TAU) : 0;
    for (let i = 0; i < this.items.length; i++) {
      const inp = this.inputs[i];
      // fora do cérebro só o rótulo com o foco do teclado acompanha a região; os outros ficam escondidos (e sem toque)
      const p = pos(i);
      const shown = i === this.focused || (on && p.visible);
      const lastX = inp.x;
      const lastY = inp.y;
      inp.x = p.x;
      inp.y = p.y;
      // o rótulo com o foco fica inteiro dentro da janela: com a região fora da tela, espera na borda (sem rolar a página)
      if (i === this.focused) {
        const q = pinInside(inp, this.bounds);
        inp.x = q.x;
        inp.y = q.y;
      }
      // a velocidade acompanha a âncora também com o rótulo escondido: quem reaparece no meio de um giro já entra com o
      // movimento de verdade (parado, caberia por um instante e desceria logo depois, piscando o texto). Um salto da
      // âncora (o ponto da região que troca de lado na borda do cérebro) conta como movimento rápido: o texto não
      // aparece num lugar que ainda pula (o arranjo põe um teto na velocidade que usa)
      if (this.primed && dt > 0) {
        inp.vx += ((inp.x - lastX) / dt - inp.vx) * k;
        inp.vy += ((inp.y - lastY) / dt - inp.vy) * k;
      }
      inp.shown = shown;
      inp.depth = p.depth;
    }
    this.primed = true;
    this.states = placeLabels(this.inputs, this.states, { now: this.clock, focused: this.focused, highlight, obstacles: this.obstacles, glass: this.glass, bounds: this.bounds });
    const step = dt / LABEL_TUNING.fade;
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      const inp = this.inputs[i];
      // o texto novo (setData) já entrou no arranjo
      inp.changed = false;
      const level = this.states[i].level;
      if (level !== it.level) {
        // degraus: sem as notas, ou só o ponto (o texto que sai já não pega o toque)
        it.root.classList.toggle('is-head', level === HEAD);
        it.root.classList.toggle('is-dot', level === DOT);
        it.level = level;
      }
      if (!inp.shown) {
        if (!it.hidden) { it.root.style.opacity = '0'; it.root.style.pointerEvents = 'none'; it.hidden = true; }
        continue;
      }
      // o texto que entra ou sai esmaece aqui, no quadro (uma transição do CSS recalcularia o estilo fora dele).
      // Quem reaparece entra já no degrau que cabe: um texto que sobra não esmaece à vista por cima dos outros. O texto
      // que o arranjo manda sumir na hora (já encostava em outro texto ou no vidro) não esmaece: some já. O rótulo que
      // ganha o foco do teclado aparece inteiro na hora, junto com o anel (os outros já lhe dão o lugar na hora)
      const fade = it.hidden || i === this.focused ? 1 : step;
      it.hidden = false;
      const vis = shownLevel(this.states[i], this.clock);
      it.headT = vis < HEAD ? 0 : approach(it.headT, level >= HEAD ? 1 : 0, fade);
      it.notesT = vis < FULL ? 0 : approach(it.notesT, level === FULL ? 1 : 0, fade);
      it.headOp = paintFade(it.head, it.headT, it.headOp);
      it.notesOp = paintFade(it.lines, it.notesT, it.notesOp);
      // só o ponto, sob o texto de outro rótulo: o ponto não é desenhado (pintado depois, cairia sobre uma palavra).
      // Some na hora e volta esmaecendo, como o texto
      it.dotT = this.states[i].covered ? 0 : approach(it.dotT, 1, fade);
      it.dotOp = paintDot(it.root, it.dotT, it.dotOp);
      // o rótulo com o foco aparece inteiro, mesmo enquanto o cérebro ainda vira a região para a frente. Os de trás
      // esmaecem pouco: a opacidade leva junto o fundo macio do texto, e abaixo de 0,9 o texto perde contraste sobre as fibras
      const a = i === this.focused ? 1 : this.strength * Math.max(LABEL_MIN_OPACITY, Math.min(1, 1.15 - inp.depth * 0.5));
      it.root.style.opacity = a.toFixed(3);
      // só o ponto: o rótulo não pega o toque (o cérebro embaixo dele pega)
      it.root.style.pointerEvents = a > 0.4 && level !== DOT ? 'auto' : 'none';
      it.root.style.transform = `translate3d(${inp.x.toFixed(1)}px, ${inp.y.toFixed(1)}px, 0)`;
    }
  }
}
