import { describe, expect, it } from 'vitest';
import * as S from '../../portal/src/state';

const T0 = new Date(2026, 2, 2, 10, 0, 0).getTime();
const answer = (s: S.PortalState, day: number, region = day - 1, at = T0) => S.sendStep(s, 'answer', day, region, `resposta ${day}`, at);

describe('portal/state', () => {
  it('começa vazio e sem jornada', () => {
    const s = S.initialState();
    expect(S.journeyStatus(s)).toBe('not-started');
    expect(S.nextDay(s)).toBe(1);
    expect(S.daysAnswered(s)).toBe(0);
  });

  it('só abre o próximo dia depois de responder o anterior', () => {
    let s = S.initialState();
    expect(S.canOpenDay(s, 1)).toBe(true);
    expect(S.canOpenDay(s, 2)).toBe(false);
    expect(answer(s, 2)).toBe(s); // dia bloqueado: nada muda
    s = answer(s, 1);
    expect(S.canOpenDay(s, 2)).toBe(true);
    expect(S.canOpenDay(s, 3)).toBe(false);
    expect(S.journeyStatus(s)).toBe('running');
    expect(s.startedAt).toBe(T0);
  });

  it('ignora resposta vazia e dias fora de 1..7', () => {
    const s = S.initialState();
    expect(S.sendStep(s, 'answer', 1, 0, '   ', T0)).toBe(s);
    expect(S.sendStep(s, 'answer', 0, 0, 'x', T0)).toBe(s);
    expect(S.sendStep(s, 'answer', 8, 0, 'x', T0)).toBe(s);
    expect(S.sendStep(s, 'answer', 1.5, 0, 'x', T0)).toBe(s);
  });

  it('gesto e noite exigem a resposta do dia; reenviar substitui', () => {
    let s = S.initialState();
    expect(S.sendStep(s, 'move', 1, 0, '', T0)).toBe(s);
    expect(S.sendStep(s, 'tonight', 1, 0, 'nota', T0)).toBe(s);
    s = answer(s, 1);
    s = S.sendStep(s, 'move', 1, 0, '', T0 + 1);
    s = S.sendStep(s, 'tonight', 1, 0, 'primeira', T0 + 2);
    s = S.sendStep(s, 'tonight', 1, 0, 'segunda', T0 + 3);
    expect(S.dayComplete(s, 1)).toBe(true);
    expect(s.signals.filter((x) => x.kind === 'tonight')).toHaveLength(1);
    expect(S.stepSignal(s, 1, 'tonight')?.text).toBe('segunda');
    s = S.sendStep(s, 'answer', 1, 0, 'nova resposta', T0 + 4);
    expect(s.signals.filter((x) => x.kind === 'answer')).toHaveLength(1);
    expect(S.stepSignal(s, 1, 'answer')?.text).toBe('nova resposta');
  });

  it('limpa espaços e corta textos longos', () => {
    const s = S.sendStep(S.initialState(), 'answer', 1, 0, `  oi \n\n tudo   bem  ${'x'.repeat(2000)}`, T0);
    const text = S.stepSignal(s, 1, 'answer')?.text ?? '';
    expect(text.startsWith('oi tudo bem x')).toBe(true);
    expect(text.length).toBe(S.MAX_TEXT);
  });

  it('sete respostas fecham a jornada', () => {
    let s = S.initialState();
    for (let d = 1; d <= 7; d++) s = answer(s, d, d - 1, T0 + d);
    expect(S.daysAnswered(s)).toBe(7);
    expect(S.nextDay(s)).toBe(8);
    expect(S.journeyStatus(s)).toBe('done');
    expect(S.canOpenDay(s, 7)).toBe(true);
    expect(S.canOpenDay(s, 8)).toBe(false);
  });

  it('notas: valida região, descarta as mais antigas além do limite e preserva a jornada', () => {
    let s = answer(S.initialState(), 1);
    expect(S.sendNote(s, 7, 'x', T0)).toBe(s);
    expect(S.sendNote(s, -1, 'x', T0)).toBe(s);
    expect(S.sendNote(s, 2, '  ', T0)).toBe(s);
    for (let i = 0; i < S.MAX_NOTES + 5; i++) s = S.sendNote(s, i % 7, `nota ${i}`, T0 + 10 + i);
    const notes = s.signals.filter((x) => x.kind === 'note');
    expect(notes).toHaveLength(S.MAX_NOTES);
    expect(notes[0].text).toBe('nota 5');
    expect(S.dayAnswered(s, 1)).toBe(true);
  });

  it('reviveState aceita lixo sem quebrar', () => {
    for (const bad of [null, undefined, 3, 'x', [], { signals: 'x' }, { signals: [{ kind: 'boom' }, null, 7] }]) {
      const s = S.reviveState(bad);
      expect(s.signals).toEqual([]);
      expect(s.theme).toBe('dark');
      expect(s.startedAt).toBeNull();
    }
  });

  it('reviveState mantém o que é válido, ordena por tempo e infere o início', () => {
    const raw = {
      v: 0, theme: 'light', introSeen: true,
      signals: [
        { kind: 'note', day: 0, region: 3, text: 'depois', at: T0 + 50 },
        { kind: 'answer', day: 1, region: 5, text: 'antes', at: T0 },
        { kind: 'answer', day: 9, region: 5, text: 'dia inválido', at: T0 },
        { kind: 'answer', day: 1, region: 12, text: 'região inválida', at: T0 },
      ],
    };
    const s = S.reviveState(raw);
    expect(s.theme).toBe('light');
    expect(s.introSeen).toBe(true);
    expect(s.signals.map((x) => x.text)).toEqual(['antes', 'depois']);
    expect(s.startedAt).toBe(T0);
    expect(S.reviveState(JSON.parse(JSON.stringify(s)))).toEqual(s);
  });

  it('resetAll apaga sinais mas mantém tema e abertura vista', () => {
    let s = S.markIntroSeen(S.setTheme(answer(S.initialState(), 1), 'light'));
    s = S.resetAll(s);
    expect(s.signals).toEqual([]);
    expect(s.startedAt).toBeNull();
    expect(s.theme).toBe('light');
    expect(s.introSeen).toBe(true);
  });
});
