import { h, prefersReducedMotion } from './dom';

const MAX_CHARS = 64;

/**
 * "Enviar para dentro do cérebro": o texto sai do campo, letra por letra, e mergulha no ponto da região.
 * Resolve quando as primeiras letras chegam (hora de disparar o pulso).
 */
export function flyText(text: string, from: DOMRect, to: { x: number; y: number }, layer: HTMLElement): Promise<void> {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean || prefersReducedMotion() || typeof Element.prototype.animate !== 'function') return Promise.resolve();
  const shown = clean.length > MAX_CHARS ? `${clean.slice(0, MAX_CHARS - 1)}…` : clean;
  const line = h('div', { class: 'flight-line', 'aria-hidden': 'true' });
  line.style.left = `${from.left}px`;
  line.style.top = `${from.top}px`;
  line.style.maxWidth = `${Math.max(120, from.width)}px`;
  const spans: HTMLElement[] = [];
  for (const ch of shown) {
    const s = h('span', { class: 'flight-ch', text: ch === ' ' ? ' ' : ch });
    spans.push(s);
    line.append(s);
  }
  layer.append(line);
  const total = 760;
  const stagger = Math.min(16, 420 / spans.length);
  let lastEnd = 0;
  spans.forEach((s, i) => {
    const r = s.getBoundingClientRect();
    const dx = to.x - (r.left + r.width / 2);
    const dy = to.y - (r.top + r.height / 2);
    // arco: cada letra sobe um pouco antes de mergulhar; lado alternado para abrir o feixe
    const side = (i % 2 === 0 ? 1 : -1) * (10 + (i * 37) % 26);
    const lift = -24 - ((i * 53) % 34);
    const delay = i * stagger;
    lastEnd = Math.max(lastEnd, delay + total);
    s.animate(
      [
        { transform: 'translate3d(0,0,0) scale(1)', opacity: 1, filter: 'blur(0px)', color: 'var(--text)' },
        { transform: `translate3d(${dx * 0.42 + side}px, ${dy * 0.3 + lift}px, 0) scale(0.92)`, opacity: 1, filter: 'blur(0px)', color: 'var(--text)', offset: 0.4 },
        { transform: `translate3d(${dx}px, ${dy}px, 0) scale(0.12)`, opacity: 0, filter: 'blur(1.5px)', color: 'var(--accent)' },
      ],
      { duration: total, delay, easing: 'cubic-bezier(.55,.02,.3,1)', fill: 'forwards' },
    );
  });
  window.setTimeout(() => line.remove(), lastEnd + 80);
  return new Promise((resolve) => window.setTimeout(resolve, total * 0.72));
}

/** Um "+1" vermelho que sobe e some no ponto onde o sinal entrou. */
export function floatPlus(text: string, at: { x: number; y: number }, layer: HTMLElement): void {
  if (typeof Element.prototype.animate !== 'function') return;
  const el = h('span', { class: 'plus', 'aria-hidden': 'true', text });
  el.style.left = `${at.x}px`;
  el.style.top = `${at.y}px`;
  layer.append(el);
  const still = prefersReducedMotion();
  el.animate(
    still
      ? [{ opacity: 0 }, { opacity: 1, offset: 0.2 }, { opacity: 0 }]
      : [
        { transform: 'translate3d(6px, -4px, 0)', opacity: 0 },
        { transform: 'translate3d(8px, -12px, 0)', opacity: 1, offset: 0.18 },
        { transform: 'translate3d(10px, -30px, 0)', opacity: 0 },
      ],
    { duration: 1300, easing: 'cubic-bezier(.2,.7,.2,1)', fill: 'forwards' },
  ).finished.then(() => el.remove(), () => el.remove());
}
