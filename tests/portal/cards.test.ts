import { describe, expect, it } from 'vitest';
import { ACTION_QUIET_MS, CONFIRM_DELAY_MS, actionClickOk, confirmClickOk, tabFromKey } from '../../portal/src/hud/cards';

describe('portal/cards: guardas de clique', () => {
  it('ação: só vale clique simples, e não logo depois de o cartão mudar', () => {
    const t = 10_000;
    expect(actionClickOk(1, t, 0)).toBe(true);
    expect(actionClickOk(0, t, 0)).toBe(true); // teclado (Enter/Espaço) e clique repassado pelo rótulo
    expect(actionClickOk(2, t, 0)).toBe(false); // segundo clique de um duplo clique ou toque duplo
    expect(actionClickOk(3, t, 0)).toBe(false);
    const quietUntil = t + ACTION_QUIET_MS;
    expect(actionClickOk(1, t + ACTION_QUIET_MS - 1, quietUntil)).toBe(false);
    expect(actionClickOk(1, t + ACTION_QUIET_MS, quietUntil)).toBe(true);
  });

  it('confirmação de apagar: só clique simples e só depois da espera', () => {
    const armedAt = 5_000;
    expect(confirmClickOk(1, armedAt + 100, armedAt)).toBe(false);
    expect(confirmClickOk(1, armedAt + CONFIRM_DELAY_MS - 1, armedAt)).toBe(false);
    expect(confirmClickOk(1, armedAt + CONFIRM_DELAY_MS, armedAt)).toBe(true);
    expect(confirmClickOk(0, armedAt + 2_000, armedAt)).toBe(true);
    expect(confirmClickOk(2, armedAt + 2_000, armedAt)).toBe(false);
    expect(CONFIRM_DELAY_MS).toBeGreaterThanOrEqual(600);
  });
});

describe('portal/cards: teclas das abas', () => {
  it('setas andam em círculo; Home e End vão às pontas', () => {
    const all = [0, 1, 2];
    expect(tabFromKey('ArrowRight', 0, all)).toBe(1);
    expect(tabFromKey('ArrowRight', 2, all)).toBe(0);
    expect(tabFromKey('ArrowLeft', 0, all)).toBe(2);
    expect(tabFromKey('ArrowLeft', 2, all)).toBe(1);
    expect(tabFromKey('Home', 2, all)).toBe(0);
    expect(tabFromKey('End', 0, all)).toBe(2);
  });

  it('abas travadas ficam de fora', () => {
    expect(tabFromKey('ArrowRight', 0, [0])).toBe(0);
    expect(tabFromKey('ArrowLeft', 0, [0])).toBe(0);
    expect(tabFromKey('End', 0, [0])).toBe(0);
    expect(tabFromKey('ArrowRight', 0, [0, 2])).toBe(2);
  });

  it('outras teclas não navegam', () => {
    for (const k of ['Enter', ' ', 'Tab', 'ArrowUp', 'ArrowDown', 'a']) expect(tabFromKey(k, 1, [0, 1, 2])).toBeNull();
    expect(tabFromKey('ArrowRight', 0, [])).toBeNull();
  });
});
