/**
 * Arranjo dos rótulos de região dentro do cérebro, sem DOM (testado): quanto de cada rótulo aparece para
 * nenhum texto cair em cima de outro nem ficar meio escondido sob o vidro do HUD.
 *
 * Cada rótulo tem três degraus: inteiro (nome, contador e trechos de nota), só nome e contador, e só o ponto
 * da âncora (texto escondido e sem toque). A cada quadro os rótulos entram em ordem de prioridade: o que tem o
 * foco do teclado (sempre inteiro, por cima do vidro e dentro da janela: `pinInside`), o da região em destaque no
 * cérebro e, depois, do mais perto para o mais longe. Cada um fica no maior degrau em que não encosta nos que
 * entraram antes, no vidro nem na borda da janela. O que tem o foco ocupa o botão todo, com o anel em volta
 * (`focusBox`): com o foco as notas entram no botão, e o canto vazio entre o nome e as notas mais largas também é
 * dele (o anel passa ali, e o toque ali abre a nota dele).
 *
 * Para não piscar com o cérebro girando: descer é na hora, já um pouco antes do toque (olhando o movimento pelo
 * tempo do esmaecer); subir pede folga em volta da caixa maior, contando o movimento dos próximos instantes, por
 * um instante sem parar, e um tempo mínimo no degrau de agora. Quem acabou de aparecer (a região voltou à vista)
 * passa pelo mesmo teste de quem sobe: com a folga só de ficar, o texto que surge desceria logo depois. Quem tem a
 * vez e já pode subir reserva o degrau de cima: os de trás não sobem para dentro dele (e não teriam de descer logo
 * depois); e quem sobe espera assentar um rótulo de trás que acabou de mudar, em vez de empurrá-lo de volta na
 * hora. Na ordem pela profundidade, quem já mostra mais leva uma pequena vantagem, para dois rótulos quase à mesma
 * distância não trocarem de lugar a cada quadro.
 *
 * Um texto que some ainda esmaece por um instante: ninguém sobe (nem aparece) por cima dele antes do fim. Quem
 * tem a vez e encontra o texto de um rótulo de trás no caminho primeiro o tira dali (o de trás desce e esmaece)
 * e só então sobe, sem os dois textos se cruzarem à vista. Mas o texto que esmaece e já encosta em texto à vista ou
 * no vidro de agora (o movimento que a previsão não pegou, um cartão que abre de uma vez, o foco do teclado que
 * chega) some na hora, sem esmaecer. O texto que acabou de mudar (dados novos: `changed`) e não cabe mais também
 * some na hora: o texto novo nunca esteve à vista ali, e esmaecer seria mostrá-lo onde ele não cabe.
 *
 * O ponto de quem ficou só com ele não ocupa lugar: o texto dos outros pode passar por cima. Ali o ponto não é
 * desenhado (`covered`), como se estivesse por baixo do texto; cada rótulo é pintado por cima dos de antes no DOM,
 * e o ponto vermelho cairia sobre uma palavra.
 */
import type { Box } from './layout';

/** 0: só o ponto; 1: nome e contador; 2: com as linhas de nota */
export type Level = 0 | 1 | 2;
export const DOT: Level = 0;
export const HEAD: Level = 1;
export const FULL: Level = 2;

export interface LabelInput {
  /** desenhado neste quadro (região à vista dentro do cérebro, ou rótulo com o foco do teclado) */
  shown: boolean;
  /** âncora, em px da camada dos rótulos */
  x: number;
  y: number;
  /** velocidade da âncora na tela, em px/s (para olhar um pouco à frente) */
  vx: number;
  vy: number;
  /** 0 = ponto do cérebro mais perto da câmera, 1 = o mais longe */
  depth: number;
  /** nome + contador (o botão), em px */
  headW: number;
  headH: number;
  /** linhas de nota, logo abaixo; 0 × 0 sem notas (ou escondidas pelo CSS, como no celular) */
  notesW: number;
  notesH: number;
  /**
   * o texto mudou desde o quadro anterior (dados novos, já com os tamanhos novos): o que não cabe mais some na hora,
   * sem esmaecer, e o que ainda esmaecia também (agora é o texto novo, que nunca esteve à vista ali)
   */
  changed?: boolean;
}

export interface LabelState {
  shown: boolean;
  level: Level;
  /** quando o degrau mudou pela última vez (s, no relógio de `now`) */
  since: number;
  /** o degrau à vista logo antes dessa troca: se era maior, o texto que sobra esmaece até `since` + `fade` */
  from: Level;
  /** desde quando o degrau de cima tem folga sem parar (NaN: não tem) */
  free: number;
  /**
   * Só o ponto à vista (nem texto esmaecendo) e ele encosta no texto à vista de outro rótulo: o ponto não é desenhado.
   * Some na hora; volta como um degrau sobe, com folga em volta olhando o movimento e depois do tempo mínimo escondido
   */
  covered: boolean;
  /** desde quando o ponto está escondido assim (s; NaN: à vista) */
  coveredSince: number;
}

export interface PlaceOptions {
  /** relógio, em segundos */
  now: number;
  /** rótulo com o foco do teclado: sempre inteiro, ganha de todos, ignora o vidro e ocupa o botão todo com o anel (`focusBox`) */
  focused: number | null;
  /** região em destaque no cérebro neste quadro: vem logo depois do foco */
  highlight: number | null;
  /** vidro do HUD (barra, painéis, rodapé...), em px da camada, com o lugar aonde ele ainda vai (a barra que balança) */
  obstacles: readonly Box[];
  /** onde o vidro está agora (o texto que esmaece por baixo dele some na hora); sem isto, `obstacles` */
  glass?: readonly Box[];
  /** onde o texto cabe inteiro (a janela); null = sem borda */
  bounds: Box | null;
}

export const LABEL_TUNING = {
  /** canto do botão em relação à âncora (a margem de `.l3` no CSS) */
  dx: 9,
  dy: -6,
  /** raio do ponto da âncora. A caixa do botão começa nele: com texto à vista, o texto dos outros não o cobre; só
   * com o ponto, ele não é caixa de ninguém e, sob o texto de outro rótulo, não é desenhado (`covered`) */
  dot: 3,
  /** distância mínima entre o ponto, que não tem fundo, e o texto de outro rótulo: o fundo macio do texto sai 2 px */
  dotGap: 2,
  /** do fim do contador à primeira linha de nota: a margem de 5 px das notas no CSS (com o foco, o gap de 2 px mais a margem de 3 px) */
  notesGap: 5,
  /** distância mínima entre um texto e outro (ou o vidro): os fundos macios saem 2 px de cada lado */
  gap: 4,
  /** folga a mais exigida para subir de degrau: a histerese */
  clear: 6,
  /** o esmaecer do texto (s; labels3d.ts o escreve a cada quadro): até ele acabar, o texto que sai ainda ocupa o lugar */
  fade: 0.2,
  /** quanto olhar à frente pelo movimento (s): ao descer, o tempo do esmaecer; ao subir (ou aparecer), mais longe */
  aheadDown: 0.2,
  aheadUp: 0.6,
  /** tempo mínimo num degrau antes de subir (s) */
  dwell: 0.6,
  /** o degrau de cima precisa de folga sem parar por este tempo antes de subir (s): a folga de um instante (uma
   * âncora que freia para mudar de rumo e logo dispara) não basta */
  steady: 0.25,
  /** quem acabou de mudar de degrau não é empurrado de volta antes disto (s): quem tem a vez espera ele assentar */
  settle: 0.45,
  /** vantagem na ordem pela profundidade, por degrau já mostrado */
  incumbency: 0.03,
  /** velocidade máxima considerada (px/s): um salto da câmera não vira uma previsão sem fim */
  maxSpeed: 900,
  /** o anel de foco em volta do botão (o `:focus-visible` do CSS: contorno de 2 px a 2 px dele) */
  ring: 4,
  /** distância do rótulo com o foco à borda da janela: o anel de foco sai 4 px do botão */
  edge: 6,
};
export type LabelTuning = typeof LABEL_TUNING;

/** Caixas de um rótulo num degrau: o botão (com o ponto da âncora) e, inteiro, as notas logo abaixo. */
export function labelBoxes(l: LabelInput, level: Level, t: LabelTuning = LABEL_TUNING): Box[] {
  if (level === DOT) return [];
  const left = l.x + t.dx;
  const top = l.y + t.dy;
  const head = { left: Math.min(left, l.x - t.dot), top: Math.min(top, l.y - t.dot), right: left + l.headW, bottom: Math.max(top + l.headH, l.y + t.dot) };
  if (level === HEAD || l.notesW <= 0 || l.notesH <= 0) return [head];
  const nt = top + l.headH + t.notesGap;
  return [head, { left, top: nt, right: left + l.notesW, bottom: nt + l.notesH }];
}

/**
 * Caixa do rótulo com o foco do teclado: com o foco as notas entram no botão (o vão delas conta mesmo sem nenhuma),
 * que vira um retângulo só, do nome às notas e da largura da maior parte; o anel de foco sai `ring` px em volta dele, e
 * o ponto da âncora fica junto. Tudo isso é dele: o texto de outro rótulo ali cairia no anel, e o toque nele abriria
 * a nota do rótulo com o foco (o botão fica por cima). Nas telas estreitas, sem notas, sobra embaixo só o vão delas.
 */
export function focusBox(l: LabelInput, t: LabelTuning = LABEL_TUNING): Box {
  const left = l.x + t.dx;
  const top = l.y + t.dy;
  return {
    left: Math.min(left - t.ring, l.x - t.dot),
    top: Math.min(top - t.ring, l.y - t.dot),
    right: left + Math.max(l.headW, l.notesW) + t.ring,
    bottom: Math.max(top + l.headH + t.notesGap + l.notesH + t.ring, l.y + t.dot),
  };
}

/** Maior degrau que o rótulo tem: sem notas, nome e contador já são o rótulo inteiro. */
export function topLevel(l: LabelInput): Level {
  return l.notesW > 0 && l.notesH > 0 ? FULL : HEAD;
}

/**
 * Onde desenhar o rótulo com o foco do teclado (a âncora de `l`): ali mesmo ou, se assim ele passaria da borda da
 * janela, encostado por dentro dela, inteiro e com o anel de foco. Com a região ainda fora da tela (o cérebro vira
 * para ela) o rótulo espera na borda do lado dela; maior que a janela, fica à vista o começo (o nome).
 */
export function pinInside(l: LabelInput, bounds: Box | null, t: LabelTuning = LABEL_TUNING): { x: number; y: number } {
  if (!bounds) return { x: l.x, y: l.y };
  // com o foco as notas entram no botão (o anel passa em volta delas) e, mesmo sem nenhuma, o vão delas conta
  const left = Math.min(l.x + t.dx, l.x - t.dot);
  const top = Math.min(l.y + t.dy, l.y - t.dot);
  const right = l.x + t.dx + Math.max(l.headW, l.notesW);
  const bottom = Math.max(l.y + t.dy + l.headH + t.notesGap + l.notesH, l.y + t.dot);
  let dx = right + t.edge > bounds.right ? bounds.right - t.edge - right : 0;
  if (left + dx - t.edge < bounds.left) dx = bounds.left + t.edge - left;
  let dy = bottom + t.edge > bounds.bottom ? bounds.bottom - t.edge - bottom : 0;
  if (top + dy - t.edge < bounds.top) dy = bounds.top + t.edge - top;
  return { x: l.x + dx, y: l.y + dy };
}

/** O degrau que está à vista em `now`: o de agora ou, enquanto o texto que saiu ainda esmaece, o de antes. */
export function shownLevel(s: LabelState, now: number, t: LabelTuning = LABEL_TUNING): Level {
  return now - s.since < t.fade && s.from > s.level ? s.from : s.level;
}

/** Caixa de um rótulo já posto, com a velocidade dele. `soft`: ainda não é texto firme (o degrau de cima reservado, ou texto esmaecendo). */
interface Placed extends Box { vx: number; vy: number; soft: boolean }

/** A caixa `a`, varrida pelo deslocamento (dx, dy) e com `pad` de folga em volta, encosta em `b`? */
function sweptHits(a: Box, dx: number, dy: number, b: Box, pad: number): boolean {
  return Math.min(a.left, a.left + dx) - pad < b.right && Math.max(a.right, a.right + dx) + pad > b.left
    && Math.min(a.top, a.top + dy) - pad < b.bottom && Math.max(a.bottom, a.bottom + dy) + pad > b.top;
}

/** A caixa `a`, varrida e com folga, fica inteira dentro de `b`? */
function sweptInside(a: Box, dx: number, dy: number, b: Box, pad: number): boolean {
  return Math.min(a.left, a.left + dx) - pad >= b.left && Math.max(a.right, a.right + dx) + pad <= b.right
    && Math.min(a.top, a.top + dy) - pad >= b.top && Math.max(a.bottom, a.bottom + dy) + pad <= b.bottom;
}

/**
 * Decide o degrau de cada rótulo neste quadro. Pura e determinística: depende só das entradas, dos estados do
 * quadro anterior (`prev`, mesmo índice) e do relógio. Rótulos fora da tela voltam ao degrau inteiro (o estado
 * de quando não há arranjo), e quando reaparecem começam do maior degrau com a folga de subir, sem cobrir texto à
 * vista. O texto que ainda esmaece está em `from` (`shownLevel`); quando ele tem de sumir na hora (ou acabou de
 * mudar: `changed`), `from` baixa.
 * `covered`: o ponto de quem só mostra o ponto está sob o texto de outro rótulo e não é desenhado.
 */
export function placeLabels(labels: readonly LabelInput[], prev: readonly (LabelState | undefined)[], o: PlaceOptions, t: LabelTuning = LABEL_TUNING): LabelState[] {
  const n = labels.length;
  const out: LabelState[] = new Array(n);
  const order: number[] = [];
  const rank: number[] = new Array(n);
  for (let i = 0; i < n; i++) {
    if (!labels[i].shown) {
      const p = prev[i];
      out[i] = p && !p.shown && p.level === FULL && !p.covered ? p : { shown: false, level: FULL, since: o.now, from: FULL, free: NaN, covered: false, coveredSince: NaN };
      continue;
    }
    order.push(i);
    const p = prev[i];
    rank[i] = i === o.focused ? -3 : i === o.highlight ? -2 : labels[i].depth - (p && p.shown ? p.level * t.incumbency : 0);
  }
  order.sort((a, b) => rank[a] - rank[b] || a - b);

  // velocidades limitadas: um salto da câmera não vira uma previsão sem fim
  const vxs: number[] = new Array(n);
  const vys: number[] = new Array(n);
  for (const i of order) {
    const speed = Math.hypot(labels[i].vx, labels[i].vy);
    const k = speed > t.maxSpeed ? t.maxSpeed / speed : 1;
    vxs[i] = labels[i].vx * k;
    vys[i] = labels[i].vy * k;
  }
  const placed: Placed[] = [];
  const none: readonly Box[] = [];
  /**
   * Algum rótulo de menos vez (depois da posição `at` na ordem) mudou de degrau há pouco e teria de descer se `boxes`
   * (do rótulo `i`) aparecessem? O mesmo teste com que ele desce, olhando o movimento até o fim do assentar dele.
   * Quem sobe (ou aparece) espera ele assentar, em vez de empurrá-lo de volta logo depois da troca.
   */
  const settling = (at: number, i: number, boxes: readonly Box[]) => {
    for (let m = at + 1; m < order.length; m++) {
      const j = order[m];
      const q = prev[j];
      if (!q || !q.shown || o.now - q.since >= t.settle) continue;
      const ahead = q.since + t.settle - o.now + t.aheadDown;
      const dx = (vxs[j] - vxs[i]) * ahead;
      const dy = (vys[j] - vys[i]) * ahead;
      for (const c of labelBoxes(labels[j], Math.min(q.level, topLevel(labels[j])) as Level, t)) {
        for (const b of boxes) if (sweptHits(c, dx, dy, b, t.gap)) return true;
      }
    }
    return false;
  };
  /**
   * `boxes` (do rótulo `i`) cairiam sobre texto à vista de um rótulo de menos vez, inclusive o que ainda esmaece?
   * O mesmo teste com que aquele rótulo desce.
   */
  const coversLower = (at: number, i: number, boxes: readonly Box[]) => {
    for (let m = at + 1; m < order.length; m++) {
      const j = order[m];
      const q = prev[j];
      if (!q || !q.shown) continue;
      const dx = (vxs[j] - vxs[i]) * t.aheadDown;
      const dy = (vys[j] - vys[i]) * t.aheadDown;
      for (const c of labelBoxes(labels[j], Math.min(shownLevel(q, o.now, t), topLevel(labels[j])) as Level, t)) {
        for (const b of boxes) if (sweptHits(c, dx, dy, b, t.gap)) return true;
      }
    }
    return false;
  };
  const push = (boxes: readonly Box[], from: number, vx: number, vy: number, soft: boolean, to: Placed[] = placed) => {
    for (let k = from; k < boxes.length; k++) to.push({ left: boxes[k].left, top: boxes[k].top, right: boxes[k].right, bottom: boxes[k].bottom, vx, vy, soft });
  };
  /** o texto firme de cada rótulo neste quadro (as caixas do degrau dele; o do foco, o botão todo com o anel) */
  const firm: Box[][] = new Array(n);
  for (let at = 0; at < order.length; at++) {
    const i = order[at];
    const l = labels[i];
    const p = prev[i];
    const focused = i === o.focused;
    const vx = vxs[i];
    const vy = vys[i];
    const obstacles = focused ? none : o.obstacles;
    const bounds = focused ? null : o.bounds;
    /**
     * O degrau `lv` cabe, olhando `ahead` segundos à frente e com `pad` de folga? Para descer, conta só o texto
     * firme dos outros; para subir ou aparecer (`up`), também o degrau de cima que eles reservaram e o texto deles
     * que ainda esmaece.
     */
    const fits = (lv: Level, ahead: number, pad: number, up: boolean) => {
      for (const b of labelBoxes(l, lv, t)) {
        for (const q of placed) if ((up || !q.soft) && sweptHits(b, (vx - q.vx) * ahead, (vy - q.vy) * ahead, q, pad)) return false;
        for (const q of obstacles) if (sweptHits(b, vx * ahead, vy * ahead, q, pad)) return false;
        if (bounds && !sweptInside(b, vx * ahead, vy * ahead, bounds, pad)) return false;
      }
      return true;
    };
    const max = topLevel(l);
    let level: Level;
    /** pronto para subir, mas um rótulo de trás mostra texto no caminho: ele sai primeiro */
    let claim = false;
    if (focused) {
      level = max;
    } else if (!p || !p.shown) {
      // acabou de aparecer: o maior degrau com a folga de subir, sem cobrir texto à vista. Com a folga só de ficar,
      // o texto que surge no meio de um giro desceria logo depois (piscaria). Se o lugar é de um rótulo de trás,
      // entra menor e sobe depois, quando ele sair
      level = max;
      while (level > DOT) {
        const boxes = labelBoxes(l, level, t);
        if (fits(level, t.aheadUp, t.gap + t.clear, true) && !settling(at, i, boxes) && !coversLower(at, i, boxes)) break;
        level = (level - 1) as Level;
      }
    } else {
      const was = Math.min(p.level, max) as Level;
      level = was;
      while (level > DOT && !fits(level, t.aheadDown, t.gap, false)) level = (level - 1) as Level;
      if (level === was && level < max && o.now - p.since >= t.dwell && o.now - p.free >= t.steady && fits((level + 1) as Level, t.aheadUp, t.gap + t.clear, true)) {
        const next = labelBoxes(l, (level + 1) as Level, t);
        if (!settling(at, i, next)) {
          if (coversLower(at, i, next)) claim = true;
          else level = (level + 1) as Level;
        }
      }
    }
    // o degrau de cima tem folga? (conta o tempo sem parar, e quem já pode subir mas espera o reserva)
    const nextFree = level < max && fits((level + 1) as Level, t.aheadUp, t.gap + t.clear, true);
    const same = !!p && p.shown && p.level === level;
    const free = !nextFree ? NaN : same && !Number.isNaN(p.free) ? p.free : o.now;
    // o texto que sai esmaece; o que acabou de mudar, não: some na hora
    let from: Level = same ? p.from : p && p.shown ? Math.min(shownLevel(p, o.now, t), max) as Level : level;
    if (l.changed && from > level) from = level;
    // (`covered` sai no fim, com o texto de todos já posto)
    const s = same && Object.is(p.free, free) && p.from === from ? p : {
      shown: true, level, since: same ? p.since : o.now, from, free,
      covered: same ? p.covered : false, coveredSince: same ? p.coveredSince : NaN,
    };
    out[i] = s;
    // o que tem o foco ocupa o botão todo, com o anel (`focusBox`): o canto entre o nome e as notas é dele. Está sempre
    // no degrau de cima, sem nada a reservar nem texto esmaecendo
    if (focused) {
      firm[i] = [focusBox(l, t)];
      push(firm[i], 0, vx, vy, false);
      continue;
    }
    // o degrau de cima: tomado (os de trás saem dele agora) ou, se já tem folga e só espera, reservado (não sobem nele)
    const reserve = !claim && nextFree;
    const mine = labelBoxes(l, level, t);
    firm[i] = mine;
    push(mine, 0, vx, vy, false);
    if (claim || reserve) push(labelBoxes(l, (level + 1) as Level, t), mine.length, vx, vy, reserve);
    // o texto que acabou de sair ainda esmaece: ninguém sobe nem aparece por cima dele
    const fading = shownLevel(s, o.now, t);
    if (fading > level) push(labelBoxes(l, fading, t), mine.length, vx, vy, true);
  }

  // O texto que esmaece e já encosta em texto à vista ou no vidro de agora some na hora: o movimento que a previsão
  // não pegou, um cartão que abre de uma vez, o foco do teclado que chega. Esmaecer por cima de outro texto seria
  // texto sobre texto. Na ordem da vez, cada um contra o texto firme de todos e o que ficou esmaecendo dos de antes;
  // perde primeiro as notas, depois o nome e o contador
  const glass = o.glass ?? o.obstacles;
  /** o texto que ficou esmaecendo à vista, com a velocidade do dono */
  const kept: Placed[] = [];
  for (const i of order) {
    const s = out[i];
    const l = labels[i];
    const shownNow = Math.min(shownLevel(s, o.now, t), topLevel(l)) as Level;
    if (shownNow <= s.level) continue;
    const own = firm[i].length;
    let v = shownNow;
    for (; v > s.level; v = (v - 1) as Level) {
      const boxes = labelBoxes(l, v, t);
      let hit = false;
      for (let k = own; k < boxes.length && !hit; k++) {
        const b = boxes[k];
        if (i !== o.focused) for (const g of glass) if (sweptHits(b, 0, 0, g, 0)) { hit = true; break; }
        for (const j of order) {
          if (hit) break;
          if (j !== i) for (const c of firm[j]) if (sweptHits(b, 0, 0, c, t.gap)) { hit = true; break; }
        }
        for (const c of kept) if (!hit && sweptHits(b, 0, 0, c, t.gap)) hit = true;
      }
      if (!hit) break;
    }
    if (v < shownNow) out[i] = { ...s, from: v };
    if (v > s.level) {
      const boxes = labelBoxes(l, v, t);
      push(boxes, own, vxs[i], vys[i], true, kept);
    }
  }

  // O ponto de quem ficou só com ele (sem texto, nem esmaecendo) não é caixa de ninguém: o texto dos outros, firme ou
  // ainda esmaecendo, pode passar por cima dele. Ali ele não é desenhado, como se estivesse por baixo do texto (pintado
  // depois no DOM, cairia sobre uma palavra): some na hora em que encosta no fundo macio do texto. Para não piscar com
  // o texto que passa, volta como um degrau sobe: depois do tempo mínimo escondido e com folga em volta, olhando o
  // movimento dos próximos instantes
  for (const i of order) {
    const s = out[i];
    const q = prev[i];
    let covered = false;
    if (shownLevel(s, o.now, t) === DOT) {
      const l = labels[i];
      const dot: Box = { left: l.x - t.dot, top: l.y - t.dot, right: l.x + t.dot, bottom: l.y + t.dot };
      const hits = (ahead: number, pad: number) => {
        for (const j of order) {
          if (j === i) continue;
          const dx = (vxs[i] - vxs[j]) * ahead;
          const dy = (vys[i] - vys[j]) * ahead;
          for (const c of firm[j]) if (sweptHits(dot, dx, dy, c, pad)) return true;
        }
        for (const c of kept) if (sweptHits(dot, (vxs[i] - c.vx) * ahead, (vys[i] - c.vy) * ahead, c, pad)) return true;
        return false;
      };
      const was = !!q && q.shown && q.covered;
      covered = hits(0, t.dotGap) || (was && (o.now - q.coveredSince < t.dwell || hits(t.aheadUp, t.dotGap + t.clear)));
    }
    const since = !covered ? NaN : q && q.shown && q.covered ? q.coveredSince : o.now;
    if (covered !== s.covered || !Object.is(since, s.coveredSince)) out[i] = { ...s, covered, coveredSince: since };
  }
  return out;
}
