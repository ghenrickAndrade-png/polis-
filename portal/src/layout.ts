/**
 * Decisões de arranjo da tela, sem DOM (testadas): quando usar o arranjo de tela estreita, como
 * encaixar o cérebro num pedaço livre da janela e onde fica na tela uma placa girada em 3D (a barra que balança).
 */

/**
 * Arranjo de tela estreita (barra no alto, cartões em folha): janelas estreitas ou quase quadradas, e
 * celulares deitados (largos, mas baixos demais para os painéis laterais do palco).
 */
export function isCompact(w: number, h: number): boolean {
  return w < 860 || w / h < 1.18 || (w > h && h <= 500);
}

/** Enquadramento extra do cérebro (o mesmo de `BrainView.setFraming`). */
export interface Framing { scale: number; offsetX: number; offsetY: number }
/** Retângulo em px da janela. */
export interface Box { left: number; top: number; right: number; bottom: number }

/**
 * Caixa do cérebro na tela em escala 1, em frações da altura da janela: a maior largura (de perfil, com o
 * tronco) e a maior altura entre as vistas de cada região; `cy` é quanto o centro dela fica abaixo (+) ou
 * acima (−) do meio. Medidas nas capturas do cérebro sozinho (sem HUD).
 */
export const BRAIN_BOX = { w: 0.77, h: 0.64, cy: -0.02 };

/**
 * Enquadramento que põe o cérebro inteiro dentro de `free` (numa janela `w`×`h`), centrado ali.
 * Só encolhe (escala até 1); `margin` deixa um respiro em volta.
 */
export function fitFraming(w: number, h: number, free: Box, margin = 0.92): Framing {
  const fw = Math.max(1, free.right - free.left);
  const fh = Math.max(1, free.bottom - free.top);
  const scale = Math.min(1, (fw * margin) / (h * BRAIN_BOX.w), (fh * margin) / (h * BRAIN_BOX.h));
  return {
    scale,
    offsetX: (free.left + fw / 2) / w - 0.5,
    offsetY: (free.top + fh / 2) / h - 0.5 - BRAIN_BOX.cy * scale,
  };
}

/**
 * Caixa na tela de um retângulo de `w` × `h` px com o centro em (`cx`, `cy`), girado em volta do próprio centro como
 * no CSS `perspective(d) rotateX(rx) rotateY(ry) rotateZ(rz)` (graus; o z positivo vem para quem olha e cresce na
 * perspectiva): a caixa dos quatro cantos projetados, a mesma do `getBoundingClientRect`. Escreve em `out` e o devolve.
 */
export function tiltedBox(cx: number, cy: number, w: number, h: number, rx: number, ry: number, rz: number, d: number, out: Box = { left: 0, top: 0, right: 0, bottom: 0 }): Box {
  const k = Math.PI / 180;
  const cX = Math.cos(rx * k), sX = Math.sin(rx * k);
  const cY = Math.cos(ry * k), sY = Math.sin(ry * k);
  const cZ = Math.cos(rz * k), sZ = Math.sin(rz * k);
  out.left = out.top = Infinity;
  out.right = out.bottom = -Infinity;
  for (let c = 0; c < 4; c++) {
    const x = (c & 1 ? 0.5 : -0.5) * w;
    const y = (c & 2 ? 0.5 : -0.5) * h;
    // a lista do CSS age no ponto da direita para a esquerda: rotateZ, rotateY, rotateX e a perspectiva
    const x1 = x * cZ - y * sZ, y1 = x * sZ + y * cZ;
    const z2 = -x1 * sY;
    const y3 = y1 * cX - z2 * sX, z3 = y1 * sX + z2 * cX;
    // um canto atrás de quem olha não acontece com os ângulos do balanço; o limite só evita dividir por zero
    const q = d / Math.max(d * 0.05, d - z3);
    const px = cx + x1 * cY * q, py = cy + y3 * q;
    if (px < out.left) out.left = px;
    if (px > out.right) out.right = px;
    if (py < out.top) out.top = py;
    if (py > out.bottom) out.bottom = py;
  }
  return out;
}

/** Cartões da jornada e o "sobre": com um deles aberto no palco, a Leitura sai. */
const SIDE_VIEWS: ReadonlySet<string> = new Set(['journey', 'day', 'done', 'about']);

/** O que está à vista agora, pelas mesmas condições do style.css. */
export interface ShownParts {
  /** coluna da esquerda (Sinapses e Sinal): só à vista ela desenha */
  left: boolean;
  /** Leitura: só à vista os números são escritos */
  readout: boolean;
  /** o que some de vez (visibility: hidden) e não pode ficar com o foco: o trilho e o rodapé, ou o botão de zoom */
  gone: 'rail-dock' | 'zoom' | null;
}

/**
 * Nas telas estreitas, o trilho e o rodapé somem com um cartão ou a nota (e antes do primeiro cartão, quando
 * `view` ainda está vazio). No palco, a coluna esquerda some com a nota, a Leitura com a jornada, o "sobre" ou
 * a nota, e o botão de zoom com qualquer cartão.
 */
export function shownParts(compact: boolean, view: string, note: boolean): ShownParts {
  const open = view !== 'none' || note;
  if (compact) return { left: !open, readout: !open, gone: open ? 'rail-dock' : null };
  return { left: !note, readout: !(note || SIDE_VIEWS.has(view)), gone: view !== 'none' ? 'zoom' : null };
}
