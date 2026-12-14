import { describe, expect, it } from 'vitest';
import { REGION_COUNT } from '../../portal/src/brain/contract';
import { BRAND, DAYS, REGION_LABELS, UI, dayByNumber, dayByRegion } from '../../portal/src/content';
import { CONCEPTS } from '../../src/content/concepts';
import { DAY_COUNT, REGION_COUNT as STATE_REGIONS } from '../../portal/src/state';

/** limites de tamanho: garantem que nada estoura os cartões */
const LIMITS: Record<string, number> = { label: 10, title: 44, question: 170, context: 250, placeholder: 44, move: 240, tonight: 220, tonightPlaceholder: 44, inGame: 140, noteHint: 60 };

describe('portal/content', () => {
  it('tem sete dias, um por região, na ordem', () => {
    expect(DAYS).toHaveLength(DAY_COUNT);
    expect(DAYS.map((d) => d.day)).toEqual([1, 2, 3, 4, 5, 6, 7]);
    expect(new Set(DAYS.map((d) => d.region)).size).toBe(REGION_COUNT);
    expect(STATE_REGIONS).toBe(REGION_COUNT);
    for (const d of DAYS) {
      expect(d.region).toBeGreaterThanOrEqual(0);
      expect(d.region).toBeLessThan(REGION_COUNT);
      expect(dayByNumber(d.day)).toBe(d);
      expect(dayByRegion(d.region)).toBe(d);
    }
  });

  it('todo texto existe, cabe no limite e não tem ponto de exclamação', () => {
    for (const d of DAYS) {
      for (const [key, max] of Object.entries(LIMITS)) {
        const v = (d as unknown as Record<string, string>)[key];
        expect(typeof v, `${key} do dia ${d.day}`).toBe('string');
        expect(v.trim().length, `${key} do dia ${d.day} vazio`).toBeGreaterThan(0);
        expect(v.length, `${key} do dia ${d.day}: ${v.length} > ${max}`).toBeLessThanOrEqual(max);
        expect(v.includes('!'), `${key} do dia ${d.day}`).toBe(false);
      }
      expect(d.question.trim().endsWith('?'), `pergunta do dia ${d.day}`).toBe(true);
    }
  });

  it('cada dia aponta para uma área e conceitos que existem no Caderno do jogo', () => {
    const areas = new Set(CONCEPTS.map((c) => c.area));
    const titles = new Set(CONCEPTS.map((c) => c.title));
    for (const d of DAYS) {
      expect(areas.has(d.area), `área "${d.area}" (dia ${d.day})`).toBe(true);
      expect(d.concepts.length).toBeGreaterThan(0);
      for (const c of d.concepts) expect(titles.has(c), `conceito "${c}" (dia ${d.day})`).toBe(true);
    }
  });

  it('rótulos das regiões e marca estão preenchidos', () => {
    expect(REGION_LABELS).toHaveLength(REGION_COUNT);
    expect(REGION_LABELS.every((l) => l.length > 0)).toBe(true);
    expect(new Set(REGION_LABELS).size).toBe(REGION_COUNT);
    expect(BRAND.introWords).toHaveLength(2);
    expect(UI.day.tabs).toHaveLength(3);
  });
});
