import { describe, expect, it } from 'vitest';
import { DOT, FULL, HEAD, LABEL_TUNING, focusBox, labelBoxes, pinInside, placeLabels, shownLevel, topLevel, type LabelInput, type LabelState, type Level, type PlaceOptions } from '../../portal/src/labelLayout';
import type { Box } from '../../portal/src/layout';
import { mulberry32 } from '../../portal/src/rng';

const T = LABEL_TUNING;
const VIEW: Box = { left: 0, top: 0, right: 1000, bottom: 700 };

/** Rótulo com nome + contador de 60 × 30 px e duas linhas de nota de 150 × 30 px. */
function label(x: number, y: number, more: Partial<LabelInput> = {}): LabelInput {
  return { shown: true, x, y, vx: 0, vy: 0, depth: 0.5, headW: 60, headH: 30, notesW: 150, notesH: 30, ...more };
}
function opts(more: Partial<PlaceOptions> = {}): PlaceOptions {
  return { now: 10, focused: null, highlight: null, obstacles: [], bounds: VIEW, ...more };
}
/** estado assentado: no degrau desde `since`, e com o de cima livre desde então (se não estiver, o arranjo vê) */
const st = (level: Level, since = 0): LabelState => ({ shown: true, level, since, from: level, free: since, covered: false, coveredSince: NaN });
const levels = (s: LabelState[]) => s.map((x) => x.level);

/** Roda quadros seguidos (a cada `dt` s) a partir de `prev`; devolve os estados do último. */
function run(labels: LabelInput[], prev: (LabelState | undefined)[], o: PlaceOptions, frames: number, dt = 1 / 60) {
  let s = prev as LabelState[];
  for (let f = 0; f < frames; f++) s = placeLabels(labels, s, { ...o, now: o.now + f * dt });
  return s;
}

function overlaps(a: Box, b: Box, pad = 0): boolean {
  return a.left - pad < b.right && a.right + pad > b.left && a.top - pad < b.bottom && a.bottom + pad > b.top;
}

describe('portal/labelLayout: prioridade', () => {
  it('o rótulo com o foco do teclado fica inteiro mesmo sob o vidro e fora da janela, e ganha dos outros', () => {
    const a = label(960, 100, { depth: 0.9 }); // a caixa sai da janela pela direita
    const b = label(950, 105, { depth: 0.1 }); // mais perto, em cima dele
    const glass: Box = { left: 900, top: 80, right: 1000, bottom: 200 };
    const s = placeLabels([a, b], [st(DOT), st(FULL)], opts({ focused: 0, obstacles: [glass] }));
    expect(levels(s)).toEqual([FULL, DOT]);
  });

  it('a região em destaque ganha da mais perto', () => {
    const a = label(100, 100, { depth: 0.8 });
    const b = label(110, 110, { depth: 0.1 });
    expect(levels(placeLabels([a, b], [undefined, undefined], opts({ highlight: 0 })))).toEqual([FULL, DOT]);
    expect(levels(placeLabels([a, b], [undefined, undefined], opts({ highlight: 1 })))).toEqual([DOT, FULL]);
  });

  it('sem foco nem destaque, ganha a mais perto (menor profundidade)', () => {
    const a = label(100, 100, { depth: 0.6 });
    const b = label(110, 110, { depth: 0.2 });
    expect(levels(placeLabels([a, b], [undefined, undefined], opts()))).toEqual([DOT, FULL]);
  });

  it('o rótulo com o foco ocupa o botão todo, com o anel: o texto de outro não fica no canto entre o nome e as notas', () => {
    // A: nome e contador de 45 × 26 px e notas mais largas, de 160 × 30 px. Sem o foco são duas caixas; com o foco as
    // notas entram no botão, que vai de 609 a 769 e de 194 a 255, e o anel sai 4 px em volta (o ponto fica dentro)
    const a = label(600, 200, { headW: 45, headH: 26, notesW: 160, notesH: 30 });
    expect(labelBoxes(a, FULL)).toEqual([{ left: 597, top: 194, right: 654, bottom: 220 }, { left: 609, top: 225, right: 769, bottom: 255 }]);
    expect(focusBox(a)).toEqual({ left: 597, top: 190, right: 773, bottom: 259 });
    // sem notas, o vão delas ainda fica no botão com o foco
    expect(focusBox({ ...a, notesW: 0, notesH: 0 }).bottom).toBe(194 + 26 + T.notesGap + T.ring);
    // B, atrás e sem notas: o nome e o contador à direita do nome de A e acima das notas, longe das duas caixas dele
    const b = label(680, 196, { headW: 50, headH: 26, notesW: 0, notesH: 0, depth: 0.6 });
    const [bHead] = labelBoxes(b, HEAD);
    for (const c of labelBoxes(a, FULL)) expect(overlaps(bHead, c, T.gap)).toBe(false);
    expect(overlaps(bHead, focusBox(a))).toBe(true);
    // sem o foco em A, B cabe ali; com o foco, B fica só com o ponto, que (dentro do anel) não é desenhado
    expect(levels(placeLabels([a, b], [st(FULL), st(HEAD)], opts()))).toEqual([FULL, HEAD]);
    expect(placeLabels([a, b], [st(FULL), st(HEAD)], opts({ focused: 0 }))).toMatchObject([{ level: FULL }, { level: DOT, from: DOT, covered: true }]);
    // o texto de B que ainda esmaece ali some na hora quando o foco chega em A (sem o foco, continua esmaecendo)
    const fadingB: LabelState = { shown: true, level: DOT, since: 9.95, from: HEAD, free: NaN, covered: false, coveredSince: NaN };
    expect(placeLabels([a, b], [st(FULL), fadingB], opts())[1]).toMatchObject({ level: DOT, from: HEAD });
    expect(placeLabels([a, b], [st(FULL), fadingB], opts({ focused: 0 }))[1]).toMatchObject({ level: DOT, from: DOT, covered: true });
    // só com o ponto (o vidro pega o texto de B): desenhado sem o foco em A, escondido com ele
    const glass: Box = { left: 700, top: 150, right: 800, bottom: 205 };
    expect(placeLabels([a, b], [st(FULL), st(DOT)], opts({ obstacles: [glass] }))).toMatchObject([{ level: FULL }, { level: DOT, covered: false }]);
    expect(placeLabels([a, b], [st(FULL), st(DOT)], opts({ obstacles: [glass], focused: 0 }))).toMatchObject([{ level: FULL }, { level: DOT, covered: true }]);
  });

  it('o rótulo com o foco fica inteiro dentro da janela, com o anel: na âncora se cabe, senão encostado na borda', () => {
    const inside = (p: { x: number; y: number }, l: LabelInput) => {
      const moved = { ...l, x: p.x, y: p.y };
      return labelBoxes(moved, FULL).every((b) => b.left - T.edge >= VIEW.left && b.right + T.edge <= VIEW.right && b.top - T.edge >= VIEW.top && b.bottom + T.edge <= VIEW.bottom);
    };
    const mid = label(400, 300);
    expect(pinInside(mid, VIEW)).toEqual({ x: 400, y: 300 });
    expect(pinInside(mid, null)).toEqual({ x: 400, y: 300 });
    // a região ainda abaixo da tela e o texto passando da direita: espera no canto, do lado dela
    const off = label(950, 1100);
    const p = pinInside(off, VIEW);
    expect(inside(p, off)).toBe(true);
    expect(p.x + T.dx + 150 + T.edge).toBeCloseTo(VIEW.right);
    expect(p.y + T.dy + 30 + T.notesGap + 30 + T.edge).toBeCloseTo(VIEW.bottom);
    // acima e à esquerda: o ponto da âncora também fica dentro
    const p2 = pinInside(label(-300, -50), VIEW);
    expect(inside(p2, label(-300, -50))).toBe(true);
    expect(p2.x - T.dot - T.edge).toBeCloseTo(VIEW.left);
    // maior que a janela: fica à vista o começo (o nome)
    const wide = label(500, 300, { notesW: 1200 });
    expect(pinInside(wide, VIEW).x - T.dot - T.edge).toBeCloseTo(VIEW.left);
    // sem notas, o vão delas ainda fica no botão com o foco
    const bare = label(500, 690, { notesW: 0, notesH: 0 });
    expect(pinInside(bare, VIEW).y + T.dy + 30 + T.notesGap + T.edge).toBeCloseTo(VIEW.bottom);
  });
});

describe('portal/labelLayout: degraus', () => {
  const front = label(100, 100, { depth: 0.1 });
  it('quem bate só com as notas perde as notas; quem bate com o nome fica só com o ponto', () => {
    // as notas de B cairiam nas notas de A; o nome e o contador de B cabem
    const b1 = label(200, 80, { depth: 0.5 });
    expect(levels(placeLabels([front, b1], [st(FULL), st(FULL)], opts()))).toEqual([FULL, HEAD]);
    // o nome de B cai sobre o nome de A
    const b2 = label(150, 100, { depth: 0.5 });
    expect(levels(placeLabels([front, b2], [st(FULL), st(FULL)], opts()))).toEqual([FULL, DOT]);
  });

  it('desce os dois degraus no mesmo quadro, sem esperar; o texto que sai esmaece', () => {
    // B vem para a esquerda a 150 px/s com o nome a 20 px das notas de A: encostaria nelas em 0,2 s
    const b = label(282, 135, { depth: 0.5, vx: -150 });
    expect(labelBoxes(b, HEAD)[0].left - labelBoxes(front, FULL)[1].right).toBe(20);
    const s = placeLabels([front, b], [st(FULL, 9.99), st(FULL, 9.99)], opts());
    expect(s[1]).toEqual({ shown: true, level: DOT, since: 10, from: FULL, free: NaN, covered: false, coveredSince: NaN });
  });

  it('o texto que já encosta em texto à vista não esmaece por cima dele: some na hora', () => {
    // o nome de B já está sobre o de A: B fica só com o ponto, sem nada esmaecendo
    const b = label(150, 100, { depth: 0.5 });
    // (o ponto de B, sob o nome de A, também não é desenhado)
    expect(placeLabels([front, b], [st(FULL, 9.99), st(FULL, 9.99)], opts())[1]).toEqual({ shown: true, level: DOT, since: 10, from: DOT, free: NaN, covered: true, coveredSince: 10 });
    // o foco do teclado chega em A, que estava atrás: o texto de B some na hora (não esmaece sobre o de A)
    expect(placeLabels([{ ...front, depth: 0.9 }, b], [st(DOT, 0), st(FULL, 0)], opts({ focused: 0 }))).toMatchObject([{ level: FULL }, { level: DOT, from: DOT }]);
    // só as notas de C já encostam (no nome de A); o nome de C só encostaria pelo movimento: as notas somem, o nome esmaece
    const c = label(60, 50, { depth: 0.5, vy: 150 });
    expect(overlaps(labelBoxes(c, HEAD)[0], labelBoxes(front, HEAD)[0], T.gap)).toBe(false);
    expect(overlaps(labelBoxes(c, FULL)[1], labelBoxes(front, HEAD)[0], T.gap)).toBe(true);
    expect(placeLabels([front, c], [st(FULL, 0), st(FULL, 0)], opts())[1]).toMatchObject({ level: DOT, from: HEAD });
    // dois textos que esmaecem e se encontram: fica o de quem tem a vez
    const d = label(400, 300, { depth: 0.2 });
    const e = label(450, 300, { depth: 0.4 });
    const fading: LabelState = { shown: true, level: DOT, since: 9.95, from: FULL, free: NaN, covered: false, coveredSince: NaN };
    expect(placeLabels([d, e], [fading, fading], opts())).toMatchObject([{ level: DOT, from: FULL }, { level: DOT, from: DOT }]);
  });

  it('sob o vidro que chega de uma vez o texto some na hora; o vidro que ainda vem só o faz descer', () => {
    const b = label(100, 100); // nome 97..169 × 94..124, notas 109..259 × 129..159
    const card: Box = { left: 0, top: 0, right: 300, bottom: 300 };
    // o cartão abriu de uma vez sobre o rótulo: some tudo, sem esmaecer
    expect(placeLabels([b], [st(FULL)], opts({ obstacles: [card] }))[0]).toEqual({ shown: true, level: DOT, since: 10, from: DOT, free: NaN, covered: false, coveredSince: NaN });
    // a barra ainda vai balançar até ali (`obstacles`), mas agora (`glass`) só cobre as notas: elas somem, o nome esmaece
    const now: Box = { left: 0, top: 140, right: 300, bottom: 300 };
    expect(placeLabels([b], [st(FULL)], opts({ obstacles: [card], glass: [now] }))[0]).toMatchObject({ level: DOT, from: HEAD });
    // e se agora ela ainda não cobre nada, o texto todo esmaece
    expect(placeLabels([b], [st(FULL)], opts({ obstacles: [card], glass: [] }))[0]).toMatchObject({ level: DOT, from: FULL });
    // o rótulo com o foco fica por cima do vidro
    expect(placeLabels([b], [st(FULL)], opts({ obstacles: [card], focused: 0 }))[0]).toMatchObject({ level: FULL, from: FULL });
  });

  it('dados novos: o texto que acabou de mudar e não cabe mais some na hora, sem esmaecer (nem fora da janela)', () => {
    // A inteiro, com as notas (709..859) longe da borda da direita (1000)
    const a = label(700, 100);
    expect(placeLabels([a], [st(FULL)], opts())[0]).toMatchObject({ level: FULL, from: FULL });
    // outra aba grava notas mais longas, que passariam da borda (709..1029): A perde as notas
    const grown: LabelInput = { ...a, notesW: 320 };
    // sem a troca marcada (o movimento levou o texto que estava à vista até a borda), as notas esmaecem
    expect(placeLabels([grown], [st(FULL)], opts())[0]).toMatchObject({ level: HEAD, from: FULL });
    // o texto novo nunca esteve à vista ali: some na hora, nem por um quadro fora da janela
    const s = placeLabels([{ ...grown, changed: true }], [st(FULL)], opts())[0];
    expect(s).toMatchObject({ level: HEAD, since: 10, from: HEAD });
    expect(shownLevel(s, 10)).toBe(HEAD);
    // as notas que ainda esmaeciam (A desceu há 0,05 s) agora são as novas: também somem na hora, sem mexer no degrau
    const fading: LabelState = { shown: true, level: HEAD, since: 9.95, from: FULL, free: NaN, covered: false, coveredSince: NaN };
    expect(placeLabels([{ ...grown, changed: true }], [fading], opts())[0]).toMatchObject({ level: HEAD, since: 9.95, from: HEAD });
    expect(placeLabels([grown], [fading], opts())[0]).toMatchObject({ level: HEAD, since: 9.95, from: FULL });
    // o texto novo que cabe fica no degrau em que estava, sem esmaecer nada
    expect(placeLabels([{ ...a, notesW: 200, changed: true }], [st(FULL)], opts())[0]).toMatchObject({ level: FULL, since: 0, from: FULL });
    // B, de trás, com o nome sob as notas novas de A: some na hora (o texto já encosta no de A), e o ponto não é desenhado
    const b = label(780, 140, { depth: 0.8, notesW: 0, notesH: 0 });
    expect(placeLabels([{ ...a, notesW: 200, changed: true }, b], [st(FULL), st(HEAD)], opts())).toMatchObject([{ level: FULL }, { level: DOT, from: DOT, covered: true }]);
  });

  it('nas telas estreitas (sem notas) os degraus são nome + contador e o ponto', () => {
    const a = label(100, 100, { depth: 0.1, notesW: 0, notesH: 0 });
    const b = label(200, 80, { depth: 0.5, notesW: 0, notesH: 0 });
    const c = label(150, 100, { depth: 0.6, notesW: 0, notesH: 0 });
    const s = placeLabels([a, b, c], [undefined, undefined, undefined], opts());
    expect(levels(s)).toEqual([HEAD, HEAD, DOT]);
    // nunca devolve o degrau das notas para quem não as tem, nem vindo dele
    expect(levels(placeLabels([a, b, c], [st(FULL), st(FULL), st(FULL)], opts()))).toEqual([HEAD, HEAD, DOT]);
  });

  it('o vidro do HUD conta como obstáculo para todos menos o foco', () => {
    // o vidro pega o nome: só o ponto
    const glass: Box = { left: 0, top: 0, right: 300, bottom: 130 };
    expect(levels(placeLabels([label(100, 100)], [undefined], opts({ obstacles: [glass] })))).toEqual([DOT]);
    // o vidro pega só as notas: nome e contador
    const low: Box = { left: 0, top: 140, right: 300, bottom: 400 };
    expect(levels(placeLabels([label(100, 100)], [undefined], opts({ obstacles: [low] })))).toEqual([HEAD]);
    expect(levels(placeLabels([label(100, 100)], [undefined], opts({ obstacles: [glass], focused: 0 })))).toEqual([FULL]);
  });

  it('a borda da janela corta: o texto que sairia dela desce de degrau', () => {
    expect(levels(placeLabels([label(960, 100)], [undefined], opts()))).toEqual([DOT]);
    // as notas passariam da borda de baixo
    expect(levels(placeLabels([label(100, 650)], [undefined], opts()))).toEqual([HEAD]);
  });

  it('o ponto de quem ficou só com ele não é desenhado sob o texto de outro rótulo: some na hora, volta com folga', () => {
    // A inteiro: nome 97..169 × 94..124, notas 109..259 × 129..159
    const a = label(100, 100, { depth: 0.1 });
    // B, atrás: o nome cairia nas notas de A (só o ponto), e o ponto dele cai nelas: some na hora
    const b = label(200, 140, { depth: 0.5 });
    expect(placeLabels([a, b], [st(FULL), st(DOT)], opts())).toMatchObject([{ level: FULL, covered: false }, { level: DOT, covered: true, coveredSince: 10 }]);
    // C só com o ponto por causa do vidro, longe do texto dos outros: o ponto é desenhado
    const c = label(400, 300);
    expect(placeLabels([a, c], [st(FULL), st(DOT)], opts({ obstacles: [{ left: 405, top: 280, right: 500, bottom: 330 }] }))[1]).toMatchObject({ level: DOT, covered: false });
    // D só com o ponto (o vidro pega o texto), à direita das notas de A: o ponto (raio `dot`) some a menos de
    // `dotGap` delas, que é o fundo macio do texto
    const glass: Box = { left: 272, top: 0, right: 600, bottom: 700 };
    const d = (x: number, vx = 0) => label(x, 140, { depth: 0.5, vx });
    const place = (x: number, prevD: LabelState, vx = 0) => placeLabels([a, d(x, vx)], [st(FULL), prevD], opts({ obstacles: [glass] }))[1];
    expect(263 - T.dot - T.dotGap).toBeLessThan(259);
    expect(place(263, st(DOT))).toMatchObject({ level: DOT, covered: true, coveredSince: 10 });
    expect(place(265, st(DOT))).toMatchObject({ level: DOT, covered: false });
    // escondido, volta como um degrau sobe: só depois do tempo mínimo e com a folga a mais em volta
    const hid = (since: number): LabelState => ({ ...st(DOT), covered: true, coveredSince: since });
    expect(place(265, hid(9.9))).toMatchObject({ covered: true, coveredSince: 9.9 });
    expect(place(265, hid(9))).toMatchObject({ covered: true, coveredSince: 9 });
    expect(271 - T.dot - T.dotGap - T.clear).toBeGreaterThan(259);
    expect(place(271, hid(9))).toMatchObject({ covered: false, coveredSince: NaN });
    expect(place(271, hid(9.9))).toMatchObject({ covered: true });
    // e olhando o movimento: vindo de encontro às notas a 20 px/s (12 px em 0,6 s), continua escondido
    expect(place(271, hid(9), -20)).toMatchObject({ covered: true });
  });

  it('o texto que ainda esmaece também esconde o ponto dos outros; o ponto volta depois do tempo mínimo', () => {
    // E desceu para só o ponto há 0,05 s: o nome e o contador ainda esmaecem (97..169 × 94..124)
    const e = label(100, 100, { depth: 0.1 });
    const fadingE: LabelState = { shown: true, level: DOT, since: 9.95, from: HEAD, free: NaN, covered: false, coveredSince: NaN };
    // F só com o ponto (o vidro pega o texto dele, não o de E), com o ponto dentro do nome de E
    const f = label(120, 110, { depth: 0.5 });
    const o = opts({ obstacles: [{ left: 175, top: 100, right: 300, bottom: 140 }] });
    const s = placeLabels([e, f], [fadingE, st(DOT)], o);
    expect(s).toMatchObject([{ level: DOT, from: HEAD, covered: false }, { level: DOT, covered: true, coveredSince: 10 }]);
    expect(shownLevel(s[0], 10)).toBe(HEAD);
    // acabado o esmaecer, nada mais cobre o ponto de F, mas ele só volta passado o tempo mínimo escondido
    const s2 = run([e, f], s, { ...o, now: 10.02 }, 32);
    expect(shownLevel(s2[0], 10.02 + 31 / 60)).toBe(DOT);
    expect(s2[1]).toMatchObject({ level: DOT, covered: true, coveredSince: 10 });
    expect(run([e, f], s2, { ...o, now: 10 + T.dwell + 0.01 }, 1)[1]).toMatchObject({ level: DOT, covered: false });
  });

  it('o ponto da âncora de quem tem a vez também fica descoberto', () => {
    const a = label(300, 100, { depth: 0.1 });
    // o texto de B terminaria logo à esquerda do botão de A, em cima do ponto dele
    const b = label(300 - 9 - 60 - 2, 100, { depth: 0.5, notesW: 0, notesH: 0 });
    expect(levels(placeLabels([a, b], [undefined, undefined], opts()))).toEqual([FULL, DOT]);
  });
});

describe('portal/labelLayout: sem piscar', () => {
  // A: nome e contador em 97..169 × 94..124 (com o ponto), notas em 109..259 × 129..159
  const a = label(100, 100, { depth: 0.1 });
  const aNotes = labelBoxes(a, FULL)[1];
  /** B logo abaixo das notas de A, com o topo do nome `d` px abaixo delas */
  const under = (d: number) => label(200, aNotes.bottom + d + 6, { depth: 0.5 });

  it('histerese: desce ao encostar, mas só sobe com folga a mais em volta', () => {
    // menos que o vão mínimo: desce
    expect(levels(placeLabels([a, under(T.gap - 1)], [st(FULL), st(FULL)], opts()))).toEqual([FULL, DOT]);
    // entre o vão mínimo e o vão de subir: fica como está (inteiro continua inteiro, só o ponto continua só o ponto)
    const mid = under(T.gap + T.clear / 2);
    expect(overlaps(labelBoxes(mid, FULL)[0], aNotes, T.gap)).toBe(false);
    expect(levels(run([a, mid], [st(FULL), st(FULL)], opts(), 120))).toEqual([FULL, FULL]);
    expect(levels(run([a, mid], [st(FULL), st(DOT)], opts(), 120))).toEqual([FULL, DOT]);
    // com folga a mais que o vão de subir, sobe
    expect(levels(run([a, under(T.gap + T.clear + 1)], [st(FULL), st(DOT)], opts(), 3))).toEqual([FULL, HEAD]);
  });

  it('com folga de sobra, sobe um degrau por vez, depois do tempo mínimo em cada um', () => {
    const far = label(600, 400, { depth: 0.5 });
    const s0 = placeLabels([a, far], [st(FULL), st(DOT, 9.75)], opts());
    expect(s0[1].level).toBe(DOT); // ainda não passou o tempo mínimo
    const t1 = 9.75 + T.dwell + 0.01;
    const s1 = placeLabels([a, far], s0, opts({ now: t1 }));
    expect(s1[1]).toEqual({ shown: true, level: HEAD, since: t1, from: DOT, free: t1, covered: false, coveredSince: NaN });
    expect(placeLabels([a, far], s1, opts({ now: t1 + T.dwell / 2 }))[1].level).toBe(HEAD);
    expect(placeLabels([a, far], s1, opts({ now: t1 + T.dwell + 0.01 }))[1].level).toBe(FULL);
  });

  it('tempo mínimo: quem acabou de descer não volta antes dele, mesmo com o caminho livre', () => {
    const b = label(150, 100, { depth: 0.5 });
    const s0 = placeLabels([a, b], [st(FULL), st(FULL)], opts({ now: 0 }));
    expect(s0[1].level).toBe(DOT);
    // A sai da frente logo depois
    const gone = { ...a, shown: false };
    const s1 = run([gone, b], s0, opts({ now: 0.05 }), Math.round((T.dwell - 0.06) * 60));
    expect(s1[1].level).toBe(DOT);
    expect(run([gone, b], s1, opts({ now: T.dwell + 0.01 }), 1)[1].level).toBe(HEAD);
  });

  it('olha o movimento: desce antes de encostar e não sobe se vai encostar logo', () => {
    // B (sem notas) à direita do nome de A, a 20 px dele, longe das notas; vindo para a esquerda a `vx` px/s
    const at = (vx: number) => label(169 + 20 + 3, 90, { depth: 0.5, vx, notesW: 0, notesH: 0 });
    expect(labelBoxes(at(0), HEAD)[0].left - 169).toBe(20);
    expect(placeLabels([a, at(0)], [st(FULL), st(HEAD)], opts())[1].level).toBe(HEAD);
    expect(placeLabels([a, at(-40)], [st(FULL), st(HEAD)], opts())[1].level).toBe(HEAD); // 8 px em 0,2 s: ainda longe
    expect(placeLabels([a, at(-150)], [st(FULL), st(HEAD)], opts())[1].level).toBe(DOT); // 30 px em 0,2 s: encosta
    // parado, sobe; vindo a 40 px/s, encosta em 0,6 s: continua só o ponto
    expect(placeLabels([a, at(0)], [st(FULL), st(DOT)], opts())[1].level).toBe(HEAD);
    expect(placeLabels([a, at(-40)], [st(FULL), st(DOT)], opts())[1].level).toBe(DOT);
  });

  it('quem reaparece passa pelo teste de subir: com a folga só de ficar, ou vindo de encontro, entra menor', () => {
    // entre o vão mínimo e o vão de subir: quem já mostra fica inteiro, quem reaparece fica só com o ponto
    const mid = under(T.gap + T.clear / 2);
    expect(levels(placeLabels([a, mid], [st(FULL), st(FULL)], opts()))).toEqual([FULL, FULL]);
    expect(levels(placeLabels([a, mid], [st(FULL), undefined], opts()))).toEqual([FULL, DOT]);
    expect(levels(placeLabels([a, mid], [st(FULL), { ...st(FULL), shown: false }], opts()))).toEqual([FULL, DOT]);
    expect(levels(placeLabels([a, under(T.gap + T.clear + 1)], [st(FULL), undefined], opts()))).toEqual([FULL, FULL]);
    // a 20 px do nome de A e vindo a 40 px/s (encosta em 0,6 s): quem já mostra fica, quem reaparece não mostra texto
    const at = (vx: number) => label(169 + 20 + 3, 90, { depth: 0.5, vx, notesW: 0, notesH: 0 });
    expect(placeLabels([a, at(-40)], [st(FULL), st(HEAD)], opts())[1].level).toBe(HEAD);
    expect(placeLabels([a, at(-40)], [st(FULL), undefined], opts())[1].level).toBe(DOT);
    expect(placeLabels([a, at(0)], [st(FULL), undefined], opts())[1].level).toBe(HEAD);
  });

  it('só sobe com o degrau de cima livre por um instante sem parar: uma folga de um quadro não basta', () => {
    const b = label(150, 100, { depth: 0.5, notesW: 0, notesH: 0 });
    // B só no ponto há muito tempo, com A em cima; A sai da frente por um quadro e volta
    let s = run([a, b], [st(FULL), st(DOT)], opts(), 2);
    s = placeLabels([{ ...a, shown: false }, b], s, opts({ now: 10.05 }));
    expect(s[1]).toMatchObject({ level: DOT, free: 10.05 });
    s = run([a, b], s, opts({ now: 10.07 }), 2);
    expect(levels(s)).toEqual([FULL, DOT]);
    expect(s[1].free).toBeNaN();
    // A sai de vez: B sobe só depois do instante sem parar
    s = run([{ ...a, shown: false }, b], s, opts({ now: 10.2 }), Math.round((T.steady - 0.02) * 60));
    expect(s[1].level).toBe(DOT);
    s = run([{ ...a, shown: false }, b], s, opts({ now: 10.2 + T.steady + 0.01 }), 1);
    expect(s[1].level).toBe(HEAD);
  });

  it('quem tem a vez reserva o degrau de cima: o de trás não sobe para dentro dele', () => {
    // A mostra só nome e contador (desceu há pouco) e já tem folga para as notas; o nome de B cairia onde elas vão
    const b = label(140, 140, { depth: 0.5, notesW: 0, notesH: 0 });
    expect(overlaps(labelBoxes(b, HEAD)[0], labelBoxes(a, HEAD)[0], T.gap)).toBe(false);
    expect(overlaps(labelBoxes(b, HEAD)[0], aNotes, T.gap)).toBe(true);
    const s = placeLabels([a, b], [st(HEAD, 9.9), st(DOT, 0)], opts());
    expect(levels(s)).toEqual([HEAD, DOT]);
    // passado o tempo mínimo, A sobe e B continua onde estava (sem subir e descer de novo)
    expect(levels(run([a, b], s, opts({ now: 10.6 }), 30))).toEqual([FULL, DOT]);
  });

  it('quem tem a vez espera assentar o de trás que acabou de mudar, contando o movimento até lá', () => {
    // B (sem notas) acabou de subir para nome e contador, 12 px abaixo de onde as notas de A cairiam
    const b = (vy: number, y = 177) => label(200, y, { depth: 0.5, vy, notesW: 0, notesH: 0 });
    expect(labelBoxes(b(0), HEAD)[0].top - aNotes.bottom).toBe(12);
    // parado, cabe: A sobe e B fica
    expect(levels(placeLabels([a, b(0)], [st(HEAD, 0), st(HEAD, 9.9)], opts()))).toEqual([FULL, HEAD]);
    // subindo a 15 px/s, B encostaria nas notas antes de assentar: A espera
    expect(levels(placeLabels([a, b(-15)], [st(HEAD, 0), st(HEAD, 9.9)], opts()))).toEqual([HEAD, HEAD]);
    // quadro a quadro: A sobe depois, e B só desce passado o tempo de assentar (não volta atrás logo depois de subir)
    let s: LabelState[] = [st(HEAD, 0), st(HEAD, 9.9)];
    let bDown = NaN;
    for (let f = 0; f <= 60; f++) {
      const now = 10 + f / 60;
      s = placeLabels([a, b(-15, 177 - 15 * (now - 10))], s, opts({ now }));
      if (s[1].level === DOT && Number.isNaN(bDown)) bDown = now;
    }
    expect(levels(s)).toEqual([FULL, DOT]);
    expect(bDown - 9.9).toBeGreaterThanOrEqual(0.4);
  });

  it('vantagem de quem já mostra mais: dois rótulos quase à mesma distância não trocam de lugar', () => {
    const p = label(100, 100, { depth: 0.5 });
    const q = label(110, 110, { depth: 0.48 });
    expect(levels(placeLabels([p, q], [st(FULL, 0), st(DOT, 0)], opts()))).toEqual([FULL, DOT]);
    // bem mais perto, a outra passa à frente: a de antes sai primeiro (desce e esmaece) e só então ela sobe
    const q2 = { ...q, depth: 0.3 };
    const s1 = placeLabels([p, q2], [st(FULL, 0), st(DOT, 0)], opts());
    expect(levels(s1)).toEqual([DOT, DOT]);
    expect(levels(placeLabels([p, q2], s1, opts({ now: 10 + T.fade / 2 })))).toEqual([DOT, DOT]);
    expect(levels(run([p, q2], s1, opts({ now: 10 + T.fade + 0.01 }), 1))).toEqual([DOT, HEAD]);
  });

  it('fora da tela volta ao degrau inteiro; ao reaparecer, já entra no maior que cabe', () => {
    const b = label(600, 300);
    const s0 = placeLabels([{ ...b, shown: false }], [st(DOT, 9.9)], opts());
    expect(s0[0]).toEqual({ shown: false, level: FULL, since: 10, from: FULL, free: NaN, covered: false, coveredSince: NaN });
    const s1 = placeLabels([b], s0, opts({ now: 10.01 }));
    expect(s1[0]).toEqual({ shown: true, level: FULL, since: 10.01, from: FULL, free: NaN, covered: false, coveredSince: NaN });
  });

  it('é determinística', () => {
    const ls = [label(100, 100, { depth: 0.3, vx: 30 }), label(150, 120, { depth: 0.2, vy: -20 }), label(400, 300)];
    const prev = [st(FULL, 1), st(HEAD, 2), undefined];
    expect(placeLabels(ls, prev, opts({ highlight: 2 }))).toEqual(placeLabels(ls, prev, opts({ highlight: 2 })));
  });
});

describe('portal/labelLayout: propriedades em cenas sorteadas', () => {
  /** Cena sorteada: sete rótulos, vidro (o de agora dentro do previsto, ou o mesmo), foco e destaque ao acaso. */
  function scene(rnd: () => number) {
    const labels: LabelInput[] = [];
    for (let i = 0; i < 7; i++) {
      const notes = rnd() < 0.7;
      labels.push({
        shown: rnd() < 0.85, x: rnd() * 1000, y: rnd() * 700, vx: (rnd() - 0.5) * 600, vy: (rnd() - 0.5) * 600, depth: rnd(),
        headW: 40 + rnd() * 50, headH: 26 + rnd() * 8, notesW: notes ? 90 + rnd() * 100 : 0, notesH: notes ? 14 + rnd() * 20 : 0,
      });
    }
    const obstacles: Box[] = [];
    const now: Box[] = [];
    for (let k = Math.floor(rnd() * 4); k > 0; k--) {
      const l = rnd() * 900, t = rnd() * 600;
      const b = { left: l, top: t, right: l + 40 + rnd() * 300, bottom: t + 30 + rnd() * 200 };
      obstacles.push(b);
      // o vidro de agora: o mesmo, um pedaço dele (a barra que ainda vai balançar até ali) ou nenhum (ainda vem)
      const r = rnd();
      if (r < 0.5) now.push(b);
      else if (r < 0.8) now.push({ left: b.left, top: b.top, right: b.left + (b.right - b.left) * rnd(), bottom: b.top + (b.bottom - b.top) * rnd() });
    }
    const glass = rnd() < 0.3 ? undefined : now;
    const pick = () => (rnd() < 0.4 ? Math.floor(rnd() * 7) : null);
    // muitos estados de antes com texto ainda esmaecendo (desceram há menos de `fade`)
    // e pontos escondidos há pouco ou há muito
    const prev = labels.map((): LabelState | undefined => {
      if (rnd() < 0.2) return undefined;
      const covered = rnd() < 0.3;
      return {
        shown: rnd() < 0.8, level: Math.floor(rnd() * 3) as Level, since: rnd() < 0.5 ? 10 - rnd() * 0.3 : rnd() * 10, from: Math.floor(rnd() * 3) as Level, free: rnd() < 0.5 ? NaN : rnd() * 10,
        covered, coveredSince: covered ? 10 - rnd() : NaN,
      };
    });
    return { labels, obstacles, glass, focused: pick(), highlight: pick(), prev };
  }

  /**
   * As regras de um quadro: nenhum texto à vista, firme ou ainda esmaecendo, cai sobre outro, no botão com o anel do
   * rótulo com o foco nem sobre o vidro; o firme nem sai da janela (só o foco pode); nenhum ponto desenhado cai sobre
   * texto ou no anel. Soma em `seen` o texto esmaecendo à vista, os pontos à vista e os escondidos sob texto.
   */
  function checkFrame(sc: ReturnType<typeof scene>, state: LabelState[], now: number, seenCount: { fading: number; dots: number; covered: number }) {
    const glass = sc.glass ?? sc.obstacles;
    // o texto firme (o degrau) e o texto à vista (com o que ainda esmaece); o rótulo com o foco ocupa o botão todo,
    // com as notas dentro e o anel em volta
    const firm = sc.labels.map((l, i) => (l.shown ? labelBoxes(l, state[i].level) : []));
    const seen = sc.labels.map((l, i) => (!l.shown ? [] : i === sc.focused ? [focusBox(l)] : labelBoxes(l, Math.min(shownLevel(state[i], now), topLevel(l)) as Level)));
    for (let i = 0; i < 7; i++) {
      if (!sc.labels[i].shown) { expect(state[i]).toMatchObject({ level: FULL, covered: false }); continue; }
      if (i === sc.focused) { expect(state[i]).toMatchObject({ level: sc.labels[i].notesW > 0 ? FULL : HEAD, covered: false }); continue; }
      if (seen[i].length > firm[i].length) seenCount.fading++;
      // o ponto: com texto à vista ele está na caixa do botão; só com ele, ou fica longe do texto dos outros (o
      // fundo macio do texto) ou não é desenhado, escondido desde um instante já passado
      const l = sc.labels[i];
      const dot: Box = { left: l.x - T.dot, top: l.y - T.dot, right: l.x + T.dot, bottom: l.y + T.dot };
      const near = seen.some((bs, j) => j !== i && bs.some((c) => overlaps(dot, c, T.dotGap - 1e-9)));
      if (seen[i].length > 0) expect(state[i]).toMatchObject({ covered: false, coveredSince: NaN });
      else if (state[i].covered) { seenCount.covered++; expect(state[i].coveredSince).toBeLessThanOrEqual(now); }
      else { seenCount.dots++; expect(near).toBe(false); expect(state[i].coveredSince).toBeNaN(); }
      for (const b of seen[i]) {
        for (let j = 0; j < 7; j++) if (j !== i) for (const c of seen[j]) expect(overlaps(b, c, T.gap - 1e-9)).toBe(false);
        for (const g of glass) expect(overlaps(b, g)).toBe(false);
      }
      for (const b of firm[i]) {
        for (const ob of sc.obstacles) expect(overlaps(b, ob, T.gap - 1e-9)).toBe(false);
        expect(b.left >= VIEW.left + T.gap && b.right <= VIEW.right - T.gap && b.top >= VIEW.top + T.gap && b.bottom <= VIEW.bottom - T.gap).toBe(true);
      }
    }
  }

  it('nenhum texto à vista, firme ou ainda esmaecendo, cai sobre outro, no botão com o anel do rótulo com o foco nem sobre o vidro; o firme nem sai da janela (só o foco pode); nenhum ponto desenhado cai sobre texto ou no anel', () => {
    const rnd = mulberry32(20261214);
    const seen = { fading: 0, dots: 0, covered: 0 };
    for (let s = 0; s < 400; s++) {
      const sc = scene(rnd);
      let state = sc.prev as LabelState[];
      // alguns quadros com movimento: o arranjo vale a cada um deles
      for (let f = 0; f < 9; f++) {
        const now = 10 + f / 30;
        state = placeLabels(sc.labels, state, { now, focused: sc.focused, highlight: sc.highlight, obstacles: sc.obstacles, glass: sc.glass, bounds: VIEW });
        checkFrame(sc, state, now, seen);
        for (const l of sc.labels) { l.x += l.vx / 30; l.y += l.vy / 30; }
      }
    }
    // as cenas têm de fato texto esmaecendo à vista, pontos à vista e pontos escondidos sob texto
    expect(seen.fading).toBeGreaterThan(200);
    expect(seen.dots).toBeGreaterThan(200);
    expect(seen.covered).toBeGreaterThan(50);
  });

  it('dados novos no meio do movimento (os tamanhos mudam de um quadro para o outro): as mesmas regras valem, e o texto que mudou não esmaece onde não cabe', () => {
    const rnd = mulberry32(14122026);
    const seen = { fading: 0, dots: 0, covered: 0 };
    let changed = 0;
    let dropped = 0;
    for (let s = 0; s < 300; s++) {
      const sc = scene(rnd);
      let state = sc.prev as LabelState[];
      for (let f = 0; f < 9; f++) {
        const now = 10 + f / 30;
        // no terceiro quadro chegam dados novos para alguns rótulos: notas mais longas, mais curtas ou nenhuma
        if (f === 2) {
          for (const l of sc.labels) {
            if (rnd() >= 0.6) continue;
            const notes = rnd() < 0.8;
            l.headW = 40 + rnd() * 50;
            l.notesW = notes ? 90 + rnd() * 250 : 0;
            l.notesH = notes ? 14 + rnd() * 30 : 0;
            l.changed = true;
          }
        }
        const prev = state;
        state = placeLabels(sc.labels, prev, { now, focused: sc.focused, highlight: sc.highlight, obstacles: sc.obstacles, glass: sc.glass, bounds: VIEW });
        checkFrame(sc, state, now, seen);
        sc.labels.forEach((l, i) => {
          if (!l.changed || !l.shown) return;
          changed++;
          // nada do texto novo esmaece: à vista fica só o degrau firme, que cabe (dentro da janela, longe do vidro e
          // do texto dos outros, pelo `checkFrame`)
          expect(shownLevel(state[i], now)).toBe(state[i].level);
          const p = prev[i];
          if (p && p.shown && state[i].level < Math.min(shownLevel(p, now), topLevel(l))) dropped++;
        });
        for (const l of sc.labels) { l.changed = false; l.x += l.vx / 30; l.y += l.vy / 30; }
      }
    }
    // as cenas têm de fato rótulos que mudam e, entre eles, texto novo que não cabe mais
    expect(changed).toBeGreaterThan(500);
    expect(dropped).toBeGreaterThan(50);
    expect(seen.fading).toBeGreaterThan(100);
  });

  it('girando sem parar, nenhum rótulo volta atrás em menos de 0,4 s, o ponto escondido não volta antes do tempo mínimo e as trocas são raras', () => {
    // âncoras em órbitas (como o cérebro girando a 8°/s), profundidade pelo lado da órbita; o destaque troca a cada 2,3 s
    const rnd = mulberry32(7);
    let changes = 0;
    let dotChanges = 0;
    for (let s = 0; s < 60; s++) {
      const orbit = Array.from({ length: 7 }, () => ({ cx: 300 + rnd() * 400, cy: 200 + rnd() * 300, r: 60 + rnd() * 260, a0: rnd() * Math.PI * 2, tilt: 0.3 + rnd() * 0.7 }));
      const hl = Math.floor(rnd() * 7);
      const w = (8 * Math.PI) / 180;
      const labels: LabelInput[] = orbit.map(() => label(0, 0, { notesW: 120 + rnd() * 60 }));
      let state: LabelState[] = [];
      const log: { t: number; from: Level; to: Level }[][] = labels.map(() => []);
      /** o ponto de quem segue só com ele: escondido ou desenhado de novo */
      const dots: { t: number; covered: boolean }[][] = labels.map(() => []);
      const dt = 1 / 30;
      for (let f = 0; f < 20 * 30; f++) {
        const now = f * dt;
        orbit.forEach((o, i) => {
          const a = o.a0 + w * now;
          const l = labels[i];
          l.x = o.cx + o.r * Math.cos(a);
          l.y = o.cy + o.r * o.tilt * Math.sin(a) * 0.4;
          l.vx = -o.r * w * Math.sin(a);
          l.vy = o.r * o.tilt * 0.4 * w * Math.cos(a);
          l.depth = 0.5 + 0.5 * Math.sin(a);
          l.shown = Math.sin(a) < 0.6 && l.x > 0 && l.x < 1000 && l.y > 0 && l.y < 700;
        });
        const highlight = Math.floor(now / 2.3) % 2 ? hl : (hl + 3) % 7;
        const next = placeLabels(labels, state, { now, focused: null, highlight, obstacles: [{ left: 0, top: 0, right: 1000, bottom: 60 }], bounds: VIEW });
        next.forEach((x, i) => {
          const p = state[i];
          if (p?.shown && x.shown && x.level !== p.level) log[i].push({ t: now, from: p.level, to: x.level });
          if (p?.shown && x.shown && x.level === DOT && p.level === DOT && x.covered !== p.covered) dots[i].push({ t: now, covered: x.covered });
        });
        state = next;
      }
      for (const c of log) {
        changes += c.length;
        // volta ao degrau de antes: só depois de 0,4 s (descer dois degraus seguidos não é voltar)
        for (let k = 1; k < c.length; k++) if (c[k].to === c[k - 1].from) expect(c[k].t - c[k - 1].t).toBeGreaterThanOrEqual(0.4);
        expect(c.length / 20).toBeLessThan(1);
      }
      for (const c of dots) {
        dotChanges += c.length;
        for (let k = 1; k < c.length; k++) if (c[k - 1].covered && !c[k].covered) expect(c[k].t - c[k - 1].t).toBeGreaterThanOrEqual(T.dwell - 1e-9);
      }
    }
    // em média, bem menos de uma troca por segundo por rótulo (e o ponto que some e volta, menos ainda)
    expect(changes / (60 * 7 * 20)).toBeLessThan(0.2);
    expect(dotChanges).toBeGreaterThan(0);
    expect(dotChanges / (60 * 7 * 20)).toBeLessThan(0.05);
  });
});
