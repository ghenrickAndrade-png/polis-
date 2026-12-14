import { initialState, reviveState, type PortalState } from './state';

/** Chave do estado no localStorage. */
export const STORAGE_KEY = 'polis.portal.v1';

/** O pedaço do localStorage que o portal usa. */
export interface StorageArea {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
}

/** localStorage pode não existir ou lançar erro só de ser lido (modo privado, iframe isolado). */
function browserArea(): StorageArea | null {
  try {
    return localStorage;
  } catch {
    return null;
  }
}

/**
 * Onde o estado mora. Várias abas dividem o mesmo localStorage, então cada mudança é "ler, mudar, gravar":
 * parte do que está salvo agora, e não da cópia que esta aba leu ao abrir, para não apagar o que outra aba fez.
 * Sem localStorage, ou depois de uma gravação falhar (cota cheia, modo privado de navegadores antigos), a cópia
 * na memória passa a ser a única que vale: o portal funciona, só não lembra.
 */
export class Store {
  /** false depois de uma gravação falhar: aí ler de novo traria um estado velho (ou vazio) */
  private writable = true;

  constructor(private area: () => StorageArea | null = browserArea) {}

  /** Estado salvo agora; null se não dá para confiar no que está lá (sem localStorage, gravação falhou, texto ilegível). */
  read(): PortalState | null {
    if (!this.writable) return null;
    try {
      const a = this.area();
      if (!a) return null;
      const raw = a.getItem(STORAGE_KEY);
      return raw ? reviveState(JSON.parse(raw)) : initialState();
    } catch {
      return null;
    }
  }

  /** Estado da partida: o salvo ou, sem ele, um estado novo. Nunca lança erro. */
  load(): PortalState {
    return this.read() ?? initialState();
  }

  save(s: PortalState): boolean {
    try {
      const a = this.area();
      if (!a) return false;
      a.setItem(STORAGE_KEY, JSON.stringify(s));
      this.writable = true;
      return true;
    } catch {
      this.writable = false;
      return false;
    }
  }

  /**
   * Aplica `action` ao estado salvo agora (ou a `memory`, se não dá para ler) e grava o resultado se algo mudou.
   * `base` é o estado de partida; `next === base` quando a ação não mudou nada.
   */
  update(memory: PortalState, action: (s: PortalState) => PortalState): { base: PortalState; next: PortalState } {
    const base = this.read() ?? memory;
    const next = action(base);
    if (next !== base) this.save(next);
    return { base, next };
  }
}
