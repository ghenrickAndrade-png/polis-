import { h, prefersReducedMotion } from './dom';

export interface IntroOpts {
  words: [string, string];
  /** true: sequência completa (primeira visita); false: só a entrada dos painéis */
  full: boolean;
  setTheme(theme: 'dark' | 'light', persist: boolean): void;
  userTheme: 'dark' | 'light';
  onDone(): void;
}

const wait = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

/**
 * Abertura: a primeira palavra sobre o cérebro no tema escuro, a segunda no tema claro,
 * e então o HUD entra. Qualquer toque ou tecla pula.
 */
export function playIntro(root: HTMLElement, o: IntroOpts): void {
  const finish = () => {
    document.body.classList.add('is-ready');
    o.onDone();
  };
  if (!o.full || prefersReducedMotion()) {
    o.setTheme(o.userTheme, false);
    requestAnimationFrame(finish);
    return;
  }
  const word = h('div', { class: 'intro-word', 'aria-hidden': 'true' });
  const veil = h('div', { class: 'intro' }, word);
  root.append(veil);
  let skipped = false;
  const skip = () => { skipped = true; };
  window.addEventListener('pointerdown', skip, { once: true });
  window.addEventListener('keydown', skip, { once: true });
  const show = async (text: string, ms: number) => {
    word.textContent = text;
    word.classList.remove('is-in');
    void word.offsetWidth;
    word.classList.add('is-in');
    const end = performance.now() + ms;
    while (!skipped && performance.now() < end) await wait(40);
  };
  (async () => {
    o.setTheme('dark', false);
    await wait(260);
    if (!skipped) await show(o.words[0], 1250);
    if (!skipped) { o.setTheme('light', false); await show(o.words[1], 1250); }
    o.setTheme(o.userTheme, false);
    veil.classList.add('is-out');
    window.removeEventListener('pointerdown', skip);
    window.removeEventListener('keydown', skip);
    finish();
    await wait(600);
    veil.remove();
  })();
}
