import { describe, expect, it } from 'vitest';
import { leftSlop, tapSlop } from '../../portal/src/gesture';
import { BRAIN_BOX, fitFraming, isCompact, type Box } from '../../portal/src/layout';

/** Caixa do cérebro na tela com um enquadramento (a escala é em volta do centro da janela). */
function brainBox(w: number, h: number, f: { scale: number; offsetX: number; offsetY: number }): Box {
  const cx = w / 2 + f.offsetX * w;
  const cy = h / 2 + BRAIN_BOX.cy * h * f.scale + f.offsetY * h;
  const hw = (BRAIN_BOX.w * h * f.scale) / 2;
  const hh = (BRAIN_BOX.h * h * f.scale) / 2;
  return { left: cx - hw, right: cx + hw, top: cy - hh, bottom: cy + hh };
}

describe('portal/layout', () => {
  it('arranjo de tela estreita: celulares em pé e deitados, tablet em pé; o palco nas telas grandes', () => {
    for (const [w, h] of [[1440, 810], [1080, 608], [1920, 1080], [1280, 720], [1180, 820]]) expect(isCompact(w, h)).toBe(false);
    for (const [w, h] of [[390, 844], [360, 740], [820, 1180], [844, 390], [740, 360], [667, 375], [932, 430], [915, 412]]) expect(isCompact(w, h)).toBe(true);
  });

  it('deitado, com o cartão à direita: o cérebro inteiro cabe no espaço livre à esquerda', () => {
    // [largura, altura, borda esquerda do cartão] como no CSS: largura min(54vw, 540px), 10px da borda
    for (const [w, h] of [[844, 390], [740, 360], [667, 375], [932, 430], [915, 412]]) {
      const panelLeft = w - 10 - Math.min(0.54 * w, 540);
      const free = { left: 0, top: 58, right: panelLeft, bottom: h };
      const f = fitFraming(w, h, free);
      const b = brainBox(w, h, f);
      expect(f.scale).toBeGreaterThan(0.5);
      expect(f.scale).toBeLessThanOrEqual(1);
      expect(b.left).toBeGreaterThanOrEqual(free.left);
      expect(b.right).toBeLessThanOrEqual(free.right);
      expect(b.top).toBeGreaterThanOrEqual(free.top);
      expect(b.bottom).toBeLessThanOrEqual(free.bottom);
      // centrado no espaço livre
      expect(Math.abs((b.left + b.right) / 2 - (free.left + free.right) / 2)).toBeLessThan(1);
      expect(Math.abs((b.top + b.bottom) / 2 - (free.top + free.bottom) / 2)).toBeLessThan(1);
    }
  });

  it('com espaço de sobra, não aumenta o cérebro', () => {
    expect(fitFraming(1000, 500, { left: 0, top: 0, right: 1000, bottom: 500 }).scale).toBe(1);
  });
});

describe('portal/gesture', () => {
  it('folga do toque: 5 px no mouse, 10 px no dedo e na caneta', () => {
    expect(tapSlop('mouse')).toBe(5);
    expect(tapSlop('touch')).toBe(10);
    expect(tapSlop('pen')).toBe(10);
  });

  it('dedo que treme no lugar continua sendo toque; afastar-se além da folga vira arrasto', () => {
    const down = { x: 100, y: 200, slop: tapSlop('touch') };
    // caminho que soma mais de 6 px mas termina perto de onde começou
    const wobble: [number, number][] = [[103, 200], [100, 201], [102, 199], [101, 200]];
    for (const [x, y] of wobble) expect(leftSlop(down, x, y)).toBe(false);
    expect(leftSlop(down, 106, 200)).toBe(false);
    expect(leftSlop(down, 108, 207)).toBe(true);
    const mouse = { x: 0, y: 0, slop: tapSlop('mouse') };
    expect(leftSlop(mouse, 3, 3)).toBe(false);
    expect(leftSlop(mouse, 6, 0)).toBe(true);
  });
});
