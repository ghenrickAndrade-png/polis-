import { describe, expect, it } from 'vitest';
import * as S from '../../portal/src/state';
import { STORAGE_KEY, Store, type StorageArea } from '../../portal/src/storage';

const T0 = new Date(2026, 2, 2, 10, 0, 0).getTime();

/** localStorage de mentira, dividido entre "abas" (várias Store sobre a mesma área). */
class FakeArea implements StorageArea {
  data = new Map<string, string>();
  failWrites = false;
  getItem(key: string) { return this.data.get(key) ?? null; }
  setItem(key: string, value: string) {
    if (this.failWrites) throw new Error('QuotaExceededError');
    this.data.set(key, value);
  }
}

/** Uma aba: lê o estado ao abrir e muda tudo por `commit` (como o main.ts). */
function tab(area: FakeArea) {
  const store = new Store(() => area);
  let state = store.load();
  return {
    store,
    get state() { return state; },
    commit(action: (s: S.PortalState) => S.PortalState) {
      const { next } = store.update(state, action);
      state = next;
    },
  };
}

const answer = (day: number, region = day - 1, at = T0 + day) => (s: S.PortalState) => S.sendStep(s, 'answer', day, region, `resposta ${day}`, at);

describe('portal/storage', () => {
  it('lê o estado salvo, ou um estado novo; texto ilegível ou sem localStorage não quebra', () => {
    const area = new FakeArea();
    const store = new Store(() => area);
    expect(store.read()).toEqual(S.initialState());
    expect(store.load()).toEqual(S.initialState());
    area.data.set(STORAGE_KEY, '{ isto não é json');
    expect(store.read()).toBeNull();
    expect(store.load()).toEqual(S.initialState());
    const none = new Store(() => null);
    expect(none.read()).toBeNull();
    expect(none.save(S.initialState())).toBe(false);
    const broken = new Store(() => { throw new Error('SecurityError'); });
    expect(broken.load()).toEqual(S.initialState());
  });

  it('uma aba velha que só troca o tema não apaga a resposta dada em outra aba', () => {
    const area = new FakeArea();
    const a = tab(area);
    const b = tab(area); // aberta antes de A responder
    a.commit(answer(1));
    expect(S.dayAnswered(tab(area).state, 1)).toBe(true);
    b.commit((s) => S.setTheme(s, 'light'));
    const saved = tab(area).state;
    expect(S.dayAnswered(saved, 1)).toBe(true);
    expect(saved.theme).toBe('light');
    // e a aba B passa a ter a resposta também
    expect(S.dayAnswered(b.state, 1)).toBe(true);
  });

  it('cada mudança parte do que está salvo agora: duas abas respondendo e anotando somam', () => {
    const area = new FakeArea();
    const a = tab(area);
    const b = tab(area);
    a.commit(answer(1));
    b.commit(answer(2)); // B nunca viu o dia 1, mas o estado salvo já tem: o dia 2 abre
    a.commit((s) => S.sendNote(s, 3, 'nota de A', T0 + 10));
    b.commit((s) => S.sendNote(s, 4, 'nota de B', T0 + 11));
    const saved = tab(area).state;
    expect(S.daysAnswered(saved)).toBe(2);
    expect(saved.signals.filter((x) => x.kind === 'note').map((x) => x.text)).toEqual(['nota de A', 'nota de B']);
  });

  it('não mistura estados: o que outra aba apagou não volta', () => {
    const area = new FakeArea();
    const a = tab(area);
    a.commit(answer(1));
    a.commit((s) => S.sendNote(s, 2, 'nota velha', T0 + 5));
    const b = tab(area);
    b.commit(S.resetAll);
    a.commit((s) => S.sendNote(s, 5, 'nota nova', T0 + 20)); // A ainda tinha a resposta e a nota velha na memória
    const saved = tab(area).state;
    expect(saved.signals.map((x) => x.text)).toEqual(['nota nova']);
    expect(S.journeyStatus(saved)).toBe('not-started');
  });

  it('relógio atrasado: a próxima gravação não apaga o que foi salvo com o relógio adiantado', () => {
    const area = new FakeArea();
    const ahead = Date.now() + 3 * 86_400_000;
    const a = tab(area);
    for (let d = 1; d <= 3; d++) a.commit(answer(d, d - 1, ahead + d));
    // outra visita, com o relógio já acertado (dias antes das respostas): troca o tema e manda uma nota
    const b = tab(area);
    expect(S.daysAnswered(b.state)).toBe(3);
    b.commit((s) => S.setTheme(s, 'light'));
    b.commit((s) => S.sendNote(s, 2, 'nota de hoje', Date.now()));
    const saved = tab(area).state;
    expect(S.daysAnswered(saved)).toBe(3);
    expect(saved.signals.map((x) => x.text)).toEqual(['nota de hoje', 'resposta 1', 'resposta 2', 'resposta 3']);
    expect(saved.startedAt).toBe(ahead + 1);
  });

  it('ação que não muda nada não grava', () => {
    const area = new FakeArea();
    const store = new Store(() => area);
    const s = store.load();
    const { base, next } = store.update(s, (x) => S.sendStep(x, 'answer', 3, 0, 'dia bloqueado', T0));
    expect(next).toBe(base);
    expect(area.data.has(STORAGE_KEY)).toBe(false);
  });

  it('se gravar falha, a memória passa a valer (o portal funciona, só não lembra)', () => {
    const area = new FakeArea();
    const a = tab(area);
    a.commit(answer(1));
    area.failWrites = true;
    a.commit(answer(2));
    expect(S.daysAnswered(a.state)).toBe(2);
    // sem conseguir gravar, ler de novo traria um estado velho: a aba segue com o que tem na memória
    expect(a.store.read()).toBeNull();
    a.commit(answer(3));
    expect(S.daysAnswered(a.state)).toBe(3);
    // quando volta a gravar, o que está na memória é salvo inteiro
    area.failWrites = false;
    a.commit((s) => S.sendNote(s, 1, 'voltou', T0 + 30));
    expect(S.daysAnswered(tab(area).state)).toBe(3);
  });
});
