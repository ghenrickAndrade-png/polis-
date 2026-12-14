import { describe, expect, it } from 'vitest';
import * as S from '../../portal/src/state';
import { computeStats, dailyHistogram, fmtDeg, fmtNum, formatAgo, pad3, regionLevels, regionSignalCounts, startOfDay } from '../../portal/src/stats';

const DAY = 86_400_000;
const NOW = new Date(2026, 2, 10, 15, 30, 0).getTime();

function journey(days: number): S.PortalState {
  let s = S.initialState();
  for (let d = 1; d <= days; d++) {
    const at = NOW - (days - d) * DAY - 3_600_000;
    s = S.sendStep(s, 'answer', d, d - 1, 'r', at);
    s = S.sendStep(s, 'move', d, d - 1, '', at + 1000);
  }
  return s;
}

describe('portal/stats', () => {
  it('estado vazio', () => {
    const st = computeStats(S.initialState(), NOW);
    expect(st).toMatchObject({ firedToday: 0, firedWeek: 0, regionsLit: 0, daysDone: 0, perDay: 0, lastPulseAt: null, signals: 0, topRegion: null });
  });

  it('conta hoje, semana, regiões e média por dia', () => {
    const s = journey(3);
    const st = computeStats(s, NOW);
    expect(st.signals).toBe(6);
    expect(st.firedToday).toBe(2);
    expect(st.firedWeek).toBe(6);
    expect(st.regionsLit).toBe(3);
    expect(st.daysDone).toBe(3);
    expect(st.perDay).toBeCloseTo(2, 5);
    expect(st.lastPulseAt).toBe(NOW - 3_600_000 + 1000);
  });

  it('sinais com mais de uma semana saem da contagem semanal', () => {
    let s = S.sendStep(S.initialState(), 'answer', 1, 0, 'r', NOW - 9 * DAY);
    s = S.sendNote(s, 0, 'n', NOW - 6 * DAY);
    const st = computeStats(s, NOW);
    expect(st.firedWeek).toBe(1);
    expect(st.firedToday).toBe(0);
    expect(st.perDay).toBeCloseTo(2 / 10, 5);
  });

  it('região líder é a de mais sinais; empate fica com a primeira', () => {
    let s = journey(2);
    expect(computeStats(s, NOW).topRegion).toBe(0);
    s = S.sendNote(s, 4, 'a', NOW);
    s = S.sendNote(s, 4, 'b', NOW);
    s = S.sendNote(s, 4, 'c', NOW);
    expect(computeStats(s, NOW).topRegion).toBe(4);
    expect(regionSignalCounts(s)).toEqual([2, 2, 0, 0, 3, 0, 0]);
  });

  it('níveis das regiões ficam em 0..1 e crescem com os passos', () => {
    let s = S.sendStep(S.initialState(), 'answer', 1, 5, 'r', NOW);
    expect(regionLevels(s)[5]).toBeCloseTo(0.55, 5);
    s = S.sendStep(s, 'move', 1, 5, '', NOW);
    s = S.sendStep(s, 'tonight', 1, 5, 'n', NOW);
    expect(regionLevels(s)[5]).toBe(1);
    for (let i = 0; i < 30; i++) s = S.sendNote(s, 2, 'nota', NOW);
    const lv = regionLevels(s);
    expect(lv[2]).toBe(1);
    expect(lv.every((x) => x >= 0 && x <= 1)).toBe(true);
    expect(lv.filter((x) => x > 0)).toHaveLength(2);
  });

  it('histograma diário põe o dia mais recente no fim', () => {
    const s = journey(3);
    expect(dailyHistogram(s, NOW, 5)).toEqual([0, 0, 2, 2, 2]);
    expect(dailyHistogram(s, NOW, 2)).toEqual([2, 2]);
  });

  it('instantes fora do alcance de Date não viram NaN na média por dia', () => {
    // estado montado à mão, sem passar por reviveState (que já descarta esses valores)
    const huge: S.PortalState = { ...S.initialState(), startedAt: 9e15 };
    expect(computeStats(huge, NOW).perDay).toBe(0);
    const neg: S.PortalState = { ...S.initialState(), signals: [{ kind: 'note', day: 0, region: 2, text: 'x', at: -1e16 }] };
    const st = computeStats(neg, NOW);
    expect(Number.isFinite(st.perDay)).toBe(true);
    expect(st.perDay).toBe(1);
  });

  it('sinais à frente do relógio (relógio atrasado) contam como agora', () => {
    let s = S.sendStep(S.initialState(), 'answer', 1, 0, 'r', NOW + 3 * DAY);
    s = S.sendStep(s, 'answer', 2, 1, 'r', NOW + 4 * DAY);
    s = S.sendNote(s, 2, 'n', NOW - DAY);
    const st = computeStats(s, NOW);
    expect(st.signals).toBe(3);
    expect(st.firedToday).toBe(2);
    expect(st.firedWeek).toBe(3);
    expect(st.lastPulseAt).toBe(NOW);
    expect(formatAgo(st.lastPulseAt, NOW)).toBe('agora');
    expect(st.perDay).toBeCloseTo(3 / 2, 5); // de ontem (a nota) até hoje
    expect(computeStats(S.sendStep(S.initialState(), 'answer', 1, 0, 'r', NOW + 9 * DAY), NOW).perDay).toBe(1);
    expect(dailyHistogram(s, NOW, 3)).toEqual([0, 1, 2]);
  });

  it('formatAgo', () => {
    expect(formatAgo(null, NOW, '—')).toBe('—');
    expect(formatAgo(NOW - 5_000, NOW)).toBe('agora');
    expect(formatAgo(NOW + 5_000, NOW)).toBe('agora');
    expect(formatAgo(NOW - 120_000, NOW)).toBe('2 min');
    expect(formatAgo(NOW - 3 * 3_600_000, NOW)).toBe('3 h');
    expect(formatAgo(NOW - 4 * DAY, NOW)).toBe('4 d');
  });

  it('formatadores usam vírgula decimal e preenchimento', () => {
    expect(pad3(7)).toBe('007');
    expect(pad3(1234)).toBe('999');
    expect(pad3(-3)).toBe('000');
    expect(fmtDeg(34.56)).toBe('34,6°');
    expect(fmtDeg(4.9, true)).toBe('+4,9°');
    expect(fmtDeg(-2, true)).toBe('-2,0°');
    expect(fmtNum(1.25, 2)).toBe('1,25');
    expect(startOfDay(NOW)).toBe(new Date(2026, 2, 10).getTime());
  });
});
