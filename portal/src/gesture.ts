/** Regras dos gestos no cérebro, sem DOM (testadas). */

/** Quanto um toque pode andar (px, a partir do ponto onde começou) e ainda valer como toque: o dedo treme mais que o mouse. */
export function tapSlop(pointerType: string): number {
  return pointerType === 'mouse' ? 5 : 10;
}

/**
 * O ponteiro saiu da folga do toque e vira arrasto. Conta a distância até o ponto de partida, não o
 * caminho percorrido: um dedo que treme no lugar continua sendo um toque.
 */
export function leftSlop(from: { x: number; y: number; slop: number }, x: number, y: number): boolean {
  return Math.hypot(x - from.x, y - from.y) > from.slop;
}
