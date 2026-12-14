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
    for (const bad of [null, undefined, 3, 'x', [], { signals: 'x' }, { signals: [{ kind: 'boom' }, null, 7] }, { theme: 'roxo' }]) {
      const s = S.reviveState(bad);
      expect(s.signals).toEqual([]);
      expect(s.theme).toBeNull(); // sem escolha de tema
      expect(s.startedAt).toBeNull();
      expect(S.reviveState(bad, 'dark').theme).toBe('dark');
    }
  });

  it('tema: só a escolha explícita fica no estado; abrir, responder e anotar não gravam o tema da página', () => {
    let s = S.initialState();
    expect(s.theme).toBeNull();
    s = S.markIntroSeen(s);
    s = S.startJourney(s, T0);
    s = answer(s, 1);
    s = S.sendNote(s, 2, 'nota', T0 + 1);
    s = S.resetJourney(s);
    s = S.resetAll(s);
    expect(s.theme).toBeNull();
    const saved = S.reviveState(JSON.parse(JSON.stringify(s)));
    expect(saved.theme).toBeNull();
    expect(saved).toEqual(s);
    // a chave grava a escolha, e ela sobrevive a recarregar e a apagar tudo
    const chosen = S.setTheme(s, 'light');
    expect(S.reviveState(JSON.parse(JSON.stringify(chosen))).theme).toBe('light');
    expect(S.resetAll(chosen).theme).toBe('light');
  });

  it('save antigo com tema gravado: o tema continua valendo como escolha', () => {
    expect(S.reviveState({ v: 1, theme: 'light', introSeen: true, startedAt: null, signals: [] }).theme).toBe('light');
    expect(S.reviveState({ v: 1, theme: 'dark', introSeen: true, startedAt: null, signals: [] }, 'light').theme).toBe('dark');
  });

  it('sameState compara o conteúdo, não a identidade', () => {
    const a = S.sendNote(answer(S.markIntroSeen(S.initialState()), 1), 3, 'nota', T0 + 5);
    const b = S.reviveState(JSON.parse(JSON.stringify(a)), null);
    expect(b).not.toBe(a);
    expect(S.sameState(a, b)).toBe(true);
    expect(S.sameState(a, S.setTheme(a, 'dark'))).toBe(false);
    expect(S.sameState(a, S.sendNote(a, 3, 'outra', T0 + 6))).toBe(false);
    expect(S.sameState(a, S.sendStep(a, 'answer', 1, 0, 'resposta nova', T0 + 7))).toBe(false);
    expect(S.sameState(a, { ...a, introSeen: false })).toBe(false);
    expect(S.sameState(a, { ...a, startedAt: T0 + 1 })).toBe(false);
    expect(S.sameState(a, { ...a, signals: a.signals.map((x) => ({ ...x, at: x.at + 1 })) })).toBe(false);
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

  it('resetJourney apaga respostas, gestos e noites, mas guarda as notas livres, o tema e a abertura', () => {
    let s = S.markIntroSeen(S.setTheme(S.initialState(), 'light'));
    s = S.sendNote(s, 2, 'nota antes', T0 - 10);
    for (let d = 1; d <= 7; d++) {
      s = answer(s, d, d - 1, T0 + d);
      s = S.sendStep(s, 'move', d, d - 1, '', T0 + d + 1);
      s = S.sendStep(s, 'tonight', d, d - 1, 'noite', T0 + d + 2);
    }
    s = S.sendNote(s, 4, 'nota depois', T0 + 100);
    expect(S.journeyStatus(s)).toBe('done');
    const r = S.resetJourney(s);
    expect(r.signals.map((x) => x.text)).toEqual(['nota antes', 'nota depois']);
    expect(r.signals.every((x) => x.kind === 'note')).toBe(true);
    expect(r.startedAt).toBeNull();
    expect(r.theme).toBe('light');
    expect(r.introSeen).toBe(true);
    expect(S.journeyStatus(r)).toBe('not-started');
    expect(S.nextDay(r)).toBe(1);
    // e continua assim depois de salvar e recarregar
    expect(S.reviveState(JSON.parse(JSON.stringify(r)), 'dark')).toEqual(r);
  });

  it('nota livre não começa a jornada, nem depois de recarregar', () => {
    const s = S.sendNote(S.markIntroSeen(S.initialState()), 3, 'só uma nota', T0);
    expect(s.startedAt).toBeNull();
    const r = S.reviveState(JSON.parse(JSON.stringify(s)), 'dark');
    expect(r.startedAt).toBeNull();
    expect(r.signals).toHaveLength(1);
    expect(S.journeyStatus(r)).toBe('not-started');
  });

  it('sem início válido, o início vem do primeiro passo da jornada (não de nota)', () => {
    const signals = [
      { kind: 'note', day: 0, region: 3, text: 'nota', at: T0 },
      { kind: 'answer', day: 1, region: 5, text: 'resposta', at: T0 + 500 },
    ];
    expect(S.reviveState({ signals }, 'dark').startedAt).toBe(T0 + 500); // save antigo, sem o campo
    expect(S.reviveState({ startedAt: null, signals }, 'dark').startedAt).toBe(T0 + 500);
    expect(S.reviveState({ startedAt: 'ontem', signals }, 'dark').startedAt).toBe(T0 + 500);
    expect(S.reviveState({ startedAt: 9e15, signals }, 'dark').startedAt).toBe(T0 + 500);
    expect(S.reviveState({ startedAt: T0 - 50, signals }, 'dark').startedAt).toBe(T0 - 50);
  });

  it('instantes impossíveis: descarta o sinal e anula o início', () => {
    const sig = (at: unknown) => ({ kind: 'note', day: 0, region: 2, text: `t=${String(at)}`, at });
    const raw = {
      startedAt: 9e15,
      signals: [sig(-1e16), sig(0), sig(-5), sig(9e15), sig(8.7e15), sig(Infinity), sig(NaN), sig('123'), sig(T0 + 3_600_000), sig(T0)],
    };
    const s = S.reviveState(raw, 'dark');
    expect(s.signals.map((x) => x.at)).toEqual([T0, T0 + 3_600_000]);
    expect(s.startedAt).toBeNull();
    expect(S.journeyStatus(s)).toBe('not-started');
    for (const bad of [9e15, -1e16, 0, -1, Infinity, NaN, '1']) {
      expect(S.reviveState({ startedAt: bad, signals: [] }, 'dark').startedAt).toBeNull();
    }
    expect(S.reviveState({ startedAt: 8.64e15, signals: [] }, 'dark').startedAt).toBe(8.64e15);
  });

  it('relógio atrasado: o que foi salvo "no futuro" fica, e gravar de novo não apaga nada', () => {
    // três respostas e uma nota salvas com o relógio adiantado; agora o relógio está dias atrás de todas
    const ahead = Date.now() + 30 * 86_400_000;
    let s = S.markIntroSeen(S.initialState());
    for (let d = 1; d <= 3; d++) s = answer(s, d, d - 1, ahead + d * 86_400_000);
    s = S.sendNote(s, 4, 'nota do futuro', ahead + 4 * 86_400_000);
    const before = s.signals.map((x) => x.text);
    const loaded = S.reviveState(JSON.parse(JSON.stringify(s)));
    expect(loaded).toEqual(s);
    expect(S.daysAnswered(loaded)).toBe(3);
    expect(loaded.startedAt).toBe(ahead + 86_400_000);
    // a próxima mudança (uma nota de hoje) parte do estado lido e o grava inteiro
    const next = S.sendNote(loaded, 2, 'nota de hoje', Date.now());
    const again = S.reviveState(JSON.parse(JSON.stringify(next)));
    expect(again.signals).toHaveLength(5);
    expect(again.signals.map((x) => x.text)).toEqual(['nota de hoje', ...before]);
    expect(S.daysAnswered(again)).toBe(3);
    expect(again.startedAt).toBe(ahead + 86_400_000);
  });

  it('validTime aceita só instantes de Date depois de 1970 (sem olhar o relógio)', () => {
    expect(S.validTime(T0)).toBe(true);
    expect(S.validTime(1)).toBe(true);
    expect(S.validTime(Date.now() + 365 * 86_400_000)).toBe(true);
    expect(S.validTime(8.64e15)).toBe(true);
    expect(S.validTime(8.64e15 + 1)).toBe(false);
    expect(S.validTime(0)).toBe(false);
    expect(S.validTime(-1e16)).toBe(false);
    expect(S.validTime(NaN)).toBe(false);
    expect(S.validTime(Infinity)).toBe(false);
    expect(S.validTime('5')).toBe(false);
    expect(S.validTime(null)).toBe(false);
  });
});
