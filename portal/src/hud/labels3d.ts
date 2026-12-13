import { h } from './dom';

export interface RegionLabelData { name: string; count: string; notes: string[] }
export interface ScreenPoint { x: number; y: number; visible: boolean; depth: number }

/**
 * Rótulos presos às regiões quando a câmera entra no cérebro: nome, contador de sinais e
 * trechos das notas enviadas para lá, flutuando entre as fibras.
 */
export class Labels3D {
  readonly el: HTMLElement;
  private items: { root: HTMLElement; name: HTMLElement; count: HTMLElement; notes: HTMLElement }[] = [];
  private strength = 0;

  constructor(n: number, onPick: (region: number) => void) {
    this.el = h('div', { class: 'labels3d' });
    for (let i = 0; i < n; i++) {
      const name = h('span', { class: 'l3-name' });
      const count = h('span', { class: 'l3-count' });
      const notes = h('span', { class: 'l3-notes' });
      const root = h('button', { class: 'l3', type: 'button', tabindex: -1 }, name, count, notes);
      root.addEventListener('click', () => onPick(i));
      this.items.push({ root, name, count, notes });
      this.el.append(root);
    }
  }

  setData(data: RegionLabelData[]) {
    data.forEach((d, i) => {
      const it = this.items[i];
      if (!it) return;
      it.name.textContent = d.name;
      it.count.textContent = d.count;
      it.root.setAttribute('aria-label', `${d.name}: ${Number(d.count)} sinais`);
      it.notes.replaceChildren(...d.notes.map((t) => h('i', { text: t })));
    });
  }

  /** `zoom` controla quanto os rótulos aparecem (somem na vista geral). */
  frame(zoom: number, pos: (region: number) => ScreenPoint, dt: number) {
    const want = Math.max(0, Math.min(1, (zoom - 1.45) / 0.6));
    this.strength += (want - this.strength) * (1 - Math.exp(-dt * 6));
    const on = this.strength > 0.02;
    this.el.classList.toggle('is-on', on);
    if (!on) return;
    for (let i = 0; i < this.items.length; i++) {
      const p = pos(i);
      const it = this.items[i];
      const a = p.visible ? this.strength * Math.max(0.25, Math.min(1, 1.15 - p.depth * 0.5)) : 0;
      it.root.style.opacity = a.toFixed(3);
      it.root.style.pointerEvents = a > 0.4 ? 'auto' : 'none';
      it.root.tabIndex = a > 0.4 ? 0 : -1;
      it.root.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0)`;
    }
  }
}
