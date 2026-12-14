import { h, prefersReducedMotion } from './dom';

type Theme = 'dark' | 'light';

export interface IntroOpts {
  words: [string, string];
  /** true: sequência completa (primeira visita); false: só a entrada dos painéis */
  full: boolean;
  /** mostra um tema sem salvar nada (a abertura alterna escuro e claro) */
  setTheme(theme: Theme): void;
  /** tema que deve ficar na tela quando a abertura acaba, lido nesse instante (pode ter mudado no meio) */
  endTheme(): Theme;
  onDone(): void;
}

const wait = (ms: number) => new Promise<void>((r) => window.setTimeout(r, ms));

/**
 * Abertura: a primeira palavra sobre o cérebro no tema escuro, a segunda no tema claro,
 * e então o HUD entra. Qualquer toque ou tecla pula. Enquanto a abertura toca, o véu cobre a tela e fica
 * com o toque inteiro que pula (pressionar, soltar e o clique): nada chega aos botões ainda invisíveis do
 * HUD nem ao cérebro. Só depois de o dedo sair ele some e deixa o ponteiro passar.
 */
export function playIntro(root: HTMLElement, o: IntroOpts): void {
  const finish = () => {
    document.body.classList.add('is-ready');
    o.onDone();
  };
  if (!o.full || prefersReducedMotion()) {
    o.setTheme(o.endTheme());
    requestAnimationFrame(finish);
    return;
  }
  const word = h('div', { class: 'intro-word', 'aria-hidden': 'true' });
  const veil = h('div', { class: 'intro' }, word);
  root.append(veil);
  let skipped = false;
  /** um toque que começou no véu ainda não terminou */
  let held = false;
  const skip = () => { skipped = true; };
  const swallow = (e: Event) => { e.preventDefault(); e.stopPropagation(); };
  veil.addEventListener('pointerdown', (e) => { swallow(e); held = true; skip(); });
  veil.addEventListener('click', (e) => { swallow(e); skip(); });
  const release = () => { held = false; };
  window.addEventListener('pointerup', release, true);
  window.addEventListener('pointercancel', release, true);
  window.addEventListener('keydown', skip);
  const show = async (text: string, ms: number) => {
    word.textContent = text;
    word.classList.remove('is-in');
    void word.offsetWidth;
    word.classList.add('is-in');
    const end = performance.now() + ms;
    while (!skipped && performance.now() < end) await wait(40);
  };
  (async () => {
    o.setTheme('dark');
    await wait(260);
    if (!skipped) await show(o.words[0], 1250);
    if (!skipped) { o.setTheme('light'); await show(o.words[1], 1250); }
    o.setTheme(o.endTheme());
    // o véu só deixa o ponteiro passar quando o dedo (ou o botão) solta, e o clique desse toque já caiu nele
    const until = performance.now() + 2000;
    if (held) { while (held && performance.now() < until) await wait(20); await wait(90); }
    veil.classList.add('is-out');
    window.removeEventListener('pointerup', release, true);
    window.removeEventListener('pointercancel', release, true);
    window.removeEventListener('keydown', skip);
    finish();
    await wait(600);
    veil.remove();
  })();
}
