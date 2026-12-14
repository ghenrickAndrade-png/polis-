import { h } from './dom';

export interface RegionLabelData { name: string; count: string; notes: string[] }
export interface ScreenPoint { x: number; y: number; visible: boolean; depth: number }

/** Opacidade mínima de um rótulo à vista dentro do cérebro (o esmaecer pela profundidade para aqui). */
const LABEL_MIN_OPACITY = 0.9;

/**
 * Rótulos presos às regiões quando a câmera entra no cérebro: nome, contador de sinais e
 * trechos das notas enviadas para lá, flutuando entre as fibras.
 *
 * Teclado: os sete rótulos ficam sempre na ordem do Tab (dentro e fora do cérebro), na ordem dos dias.
 * Quem recebe o foco do teclado avisa `onFocus`, que vira o cérebro para a região; esse rótulo aparece inteiro
 * mesmo fora do cérebro, então o foco nunca cai num controle invisível. Enter abre a nota (`onPick`).
 * Clique e toque não dão o foco ao rótulo: só abrem a nota. Se o foco do aperto virasse o cérebro, o rótulo
 * sairia de baixo do ponteiro antes de soltar e o clique se perderia.
 */
export class Labels3D {
  readonly el: HTMLElement;
  private items: { root: HTMLElement; name: HTMLElement; count: HTMLElement; notes: HTMLElement; hidden: boolean }[] = [];
  private strength = 0;
  /** rótulo com o foco do teclado (com o anel de foco); foco devolvido por script depois de um clique não conta */
  private focused: number | null = null;

  constructor(n: number, onPick: (region: number) => void, private onFocus: (region: number | null) => void, order?: readonly number[]) {
    this.el = h('div', { class: 'labels3d' });
    for (let i = 0; i < n; i++) {
      const name = h('span', { class: 'l3-name' });
      const count = h('span', { class: 'l3-count' });
      const notes = h('span', { class: 'l3-notes' });
      // fora do cérebro só aparece com o foco do teclado: se a nota fecha pelo ponteiro, os cartões não lhe devolvem o foco
      const root = h('button', { class: 'l3', type: 'button', 'data-keyboard-only': true }, name, count, notes);
      // o aperto do mouse (e o do toque, que o navegador repete como mouse) não leva o foco; o clique continua valendo.
      // Se outro rótulo tinha o foco do teclado, ele o solta: a região da vez passa a ser a da nota que vai abrir
      root.addEventListener('mousedown', (e) => {
        e.preventDefault();
        if (this.focused !== null && this.focused !== i) this.items[this.focused].root.blur();
      });
      root.addEventListener('click', () => onPick(i));
      root.addEventListener('focus', () => { if (root.matches(':focus-visible')) this.setFocused(i); });
      // o foco chegou sem anel e a pessoa usou o teclado nele (o anel aparece): passa a valer como foco do teclado
      root.addEventListener('keyup', () => { if (this.focused !== i && document.activeElement === root && root.matches(':focus-visible')) this.setFocused(i); });
      root.addEventListener('blur', () => { if (this.focused === i) this.setFocused(null); });
      this.items.push({ root, name, count, notes, hidden: false });
    }
    const seq = order && order.length === n ? order : this.items.map((_, i) => i);
    for (const i of seq) this.el.append(this.items[i].root);
  }

  private setFocused(i: number | null) {
    this.focused = i;
    this.onFocus(i);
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

  /** `zoom` controla quanto os rótulos aparecem (somem na vista geral, menos o que tem o foco). */
  frame(zoom: number, pos: (region: number) => ScreenPoint, dt: number) {
    const want = Math.max(0, Math.min(1, (zoom - 1.45) / 0.6));
    this.strength += (want - this.strength) * (1 - Math.exp(-dt * 6));
    const on = this.strength > 0.02;
    this.el.classList.toggle('is-on', on);
    for (let i = 0; i < this.items.length; i++) {
      const it = this.items[i];
      // fora do cérebro só o rótulo com o foco do teclado acompanha a região; os outros ficam escondidos (e sem toque)
      if (!on && i !== this.focused) {
        if (!it.hidden) { it.root.style.opacity = '0'; it.root.style.pointerEvents = 'none'; it.hidden = true; }
        continue;
      }
      it.hidden = false;
      const p = pos(i);
      // o rótulo com o foco aparece inteiro, mesmo enquanto o cérebro ainda vira a região para a frente. Os de trás
      // esmaecem pouco: a opacidade leva junto o fundo macio do texto, e abaixo de 0,9 o texto perde contraste sobre as fibras
      const a = i === this.focused ? 1 : on && p.visible ? this.strength * Math.max(LABEL_MIN_OPACITY, Math.min(1, 1.15 - p.depth * 0.5)) : 0;
      it.root.style.opacity = a.toFixed(3);
      it.root.style.pointerEvents = a > 0.4 ? 'auto' : 'none';
      it.root.style.transform = `translate3d(${p.x.toFixed(1)}px, ${p.y.toFixed(1)}px, 0)`;
    }
  }
}
