import { h } from './dom';

export interface ReadoutRow { key: string; label: string; bar: boolean }

/** Painel "Leitura": linhas de rótulo, barra fina e valor. */
export class ReadoutPanel {
  readonly el: HTMLElement;
  private fills = new Map<string, HTMLElement>();
  private values = new Map<string, HTMLElement>();
  private last = new Map<string, string>();
  /** fração de cada barra escrita por último (em décimos de milésimo) */
  private lastFrac = new Map<string, number>();

  constructor(title: string, rows: ReadoutRow[]) {
    const list = h('dl', { class: 'readout-rows' });
    for (const r of rows) {
      const value = h('dd', { class: 'ro-value', text: '—' });
      this.values.set(r.key, value);
      const row = h('div', { class: r.bar ? 'ro-row' : 'ro-row ro-row-plain' }, h('dt', { class: 'ro-label', text: r.label }));
      if (r.bar) {
        const fill = h('i', { class: 'ro-fill' });
        this.fills.set(r.key, fill);
        row.append(h('span', { class: 'ro-track', 'aria-hidden': 'true' }, fill));
      }
      row.append(value);
      list.append(row);
    }
    this.el = h('section', { class: 'panel panel-readout', 'aria-label': title },
      h('header', { class: 'panel-head' }, h('span', { class: 'panel-title', text: title })), list);
  }

  /** `frac` 0..1 move a barra (se a linha tiver barra). Só escreve no DOM o que mudou. */
  set(key: string, text: string, frac?: number) {
    if (this.last.get(key) !== text) {
      this.last.set(key, text);
      const v = this.values.get(key);
      if (v) v.textContent = text;
    }
    if (frac !== undefined) {
      const f = this.fills.get(key);
      const q = Math.round(Math.max(0.004, Math.min(1, frac)) * 10000);
      if (f && this.lastFrac.get(key) !== q) {
        this.lastFrac.set(key, q);
        f.style.transform = `scaleX(${(q / 10000).toFixed(4)})`;
      }
    }
  }
}
