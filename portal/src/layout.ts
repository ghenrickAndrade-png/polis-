/**
 * Decisões de arranjo da tela, sem DOM (testadas): quando usar o arranjo de tela estreita e como
 * encaixar o cérebro num pedaço livre da janela.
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
