import { describe, expect, it } from 'vitest';
import { leftSlop, tapSlop } from '../../portal/src/gesture';
import { BRAIN_BOX, fitFraming, isCompact, tiltedBox, type Box } from '../../portal/src/layout';
import { mulberry32 } from '../../portal/src/rng';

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

describe('portal/layout: placa girada em 3D (a barra que balança)', () => {
  /** A mesma conta com matrizes 4×4, como o CSS: perspective(d) · rotateX · rotateY · rotateZ, aplicada a cada canto. */
  function byMatrices(cx: number, cy: number, w: number, h: number, rx: number, ry: number, rz: number, d: number): Box {
    const k = Math.PI / 180;
    const mul = (a: number[][], b: number[][]) => a.map((row) => b[0].map((_, j) => row.reduce((s, v, n) => s + v * b[n][j], 0)));
    const [cX, sX, cY, sY, cZ, sZ] = [Math.cos(rx * k), Math.sin(rx * k), Math.cos(ry * k), Math.sin(ry * k), Math.cos(rz * k), Math.sin(rz * k)];
    const P = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, -1 / d, 1]];
    const X = [[1, 0, 0, 0], [0, cX, -sX, 0], [0, sX, cX, 0], [0, 0, 0, 1]];
    const Y = [[cY, 0, sY, 0], [0, 1, 0, 0], [-sY, 0, cY, 0], [0, 0, 0, 1]];
    const Z = [[cZ, -sZ, 0, 0], [sZ, cZ, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
    const M = mul(mul(mul(P, X), Y), Z);
    const xs: number[] = [];
    const ys: number[] = [];
    for (const [x, y] of [[-w / 2, -h / 2], [w / 2, -h / 2], [-w / 2, h / 2], [w / 2, h / 2]]) {
      const v = M.map((row) => row[0] * x + row[1] * y + row[3]);
      xs.push(cx + v[0] / v[3]);
      ys.push(cy + v[1] / v[3]);
    }
    return { left: Math.min(...xs), top: Math.min(...ys), right: Math.max(...xs), bottom: Math.max(...ys) };
  }

  it('sem giro, a própria caixa; girada de 90° no plano, troca largura e altura', () => {
    expect(tiltedBox(720, 67, 568, 48, 0, 0, 0, 900)).toEqual({ left: 436, top: 43, right: 1004, bottom: 91 });
    const b = tiltedBox(720, 67, 568, 48, 0, 0, 90, 900);
    expect(b.left).toBeCloseTo(696, 6);
    expect(b.right).toBeCloseTo(744, 6);
    expect(b.top).toBeCloseTo(-217, 6);
    expect(b.bottom).toBeCloseTo(351, 6);
  });

  it('a caixa que o Chromium dá para a barra girada (getBoundingClientRect, 1440 × 810)', () => {
    // barra de 568 × 48 px centrada em (720, 67), `translateX(-50%) perspective(900px) rotateX rotateY rotateZ`
    const cases: [number, number, number, Box][] = [
      [0, 24, -5.4, { left: 421.15, top: 22.07, right: 950.65, bottom: 124.97 }],
      [16, -58, 14, { left: 602.48, top: 36.76, right: 923.91, bottom: 101.88 }],
      [-9, 40, 3, { left: 447.44, top: 35.62, right: 901.95, bottom: 114.01 }],
    ];
    for (const [rx, ry, rz, want] of cases) {
      const b = tiltedBox(720, 67, 568, 48, rx, ry, rz, 900);
      for (const k of ['left', 'top', 'right', 'bottom'] as const) expect(Math.abs(b[k] - want[k])).toBeLessThan(0.05);
    }
  });

  it('é a conta das matrizes do CSS, em qualquer giro do balanço; escreve na caixa dada', () => {
    const rnd = mulberry32(31);
    const out: Box = { left: 0, top: 0, right: 0, bottom: 0 };
    for (let n = 0; n < 200; n++) {
      const [rx, ry, rz] = [(rnd() - 0.5) * 36, (rnd() - 0.5) * 120, (rnd() - 0.5) * 32];
      const w = 300 + rnd() * 500;
      const h = 40 + rnd() * 20;
      const want = byMatrices(500, 60, w, h, rx, ry, rz, 900);
      expect(tiltedBox(500, 60, w, h, rx, ry, rz, 900, out)).toBe(out);
      for (const k of ['left', 'top', 'right', 'bottom'] as const) expect(out[k]).toBeCloseTo(want[k], 6);
    }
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
