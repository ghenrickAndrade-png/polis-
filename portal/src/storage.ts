import { initialState, reviveState, type PortalState, type Theme } from './state';

const KEY = 'polis.portal.v1';

/** localStorage pode não existir ou lançar erro (modo privado, iframe isolado): o portal funciona sem ele. */
export function loadState(fallbackTheme: Theme): PortalState {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? reviveState(JSON.parse(raw), fallbackTheme) : initialState(fallbackTheme);
  } catch {
    return initialState(fallbackTheme);
  }
}

export function saveState(s: PortalState): boolean {
  try {
    localStorage.setItem(KEY, JSON.stringify(s));
    return true;
  } catch {
    return false;
  }
}
