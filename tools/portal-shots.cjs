/* eslint-disable */
// Screenshots automáticos do portal "Mente Social" com Chromium headless (QA visual).
// Uso: npm run build:portal && node tools/portal-shots.cjs [filtro-do-nome] [--out dir]
// Serve dist/portal/index.html, semeia o localStorage de cada cena e salva em shots/portal/.
// Depois das fotos roda um percurso de ponta a ponta pela interface (filtro "flow" roda só ele).
const http = require('http');
const fs = require('fs');
const path = require('path');
const mod = require('@sparticuz/chromium');
const chromium = mod.default || mod;
const puppeteer = require('puppeteer-core');

const file = path.join(__dirname, '..', 'dist', 'portal', 'index.html');
const args = process.argv.slice(2);
const outIdx = args.indexOf('--out');
const outDir = outIdx >= 0 ? args[outIdx + 1] : path.join(__dirname, '..', 'shots', 'portal');
const filter = args.find((a, i) => !a.startsWith('--') && (outIdx < 0 || i !== outIdx + 1));
if (!fs.existsSync(file)) { console.error('dist/portal/index.html não existe: rode `npm run build:portal` antes.'); process.exit(1); }
fs.mkdirSync(outDir, { recursive: true });

const DAY = 86400000;
const REGIONS = [5, 3, 1, 0, 4, 2, 6]; // região de cada dia (ver portal/src/content.ts)
function seeded(n, theme = 'dark') {
  const now = Date.now();
  const signals = [];
  for (let d = 1; d <= n; d++) {
    const at = now - (n - d) * DAY - 3600000;
    signals.push({ kind: 'answer', day: d, region: REGIONS[d - 1], text: 'Aprendi com a minha avó, na cozinha dela.', at });
    signals.push({ kind: 'move', day: d, region: REGIONS[d - 1], text: 'gesto', at: at + 60000 });
    if (d < n) signals.push({ kind: 'tonight', day: d, region: REGIONS[d - 1], text: 'Quis ficar só no recreio.', at: at + 120000 });
  }
  if (n > 0) signals.push({ kind: 'note', day: 0, region: 3, text: 'A fila do ônibus é sempre a mesma.', at: now - 120000 });
  return { v: 1, theme, introSeen: true, startedAt: n ? now - n * DAY : null, signals };
}
const fresh = { v: 1, theme: 'dark', introSeen: true, startedAt: null, signals: [] };
const P = 'window.__portal';

// cada cena: viewport, estado salvo, espera e um script opcional rodado na página antes da foto
const SCENES = [
  { name: 'desk_first', vp: [1440, 810], state: fresh, wait: 1800 },
  { name: 'desk_home_dark', vp: [1440, 810], state: seeded(4), wait: 1800, js: `${P}.cards.close()` },
  { name: 'desk_gauge_dark', vp: [1440, 810], state: seeded(4), wait: 1800 },
  { name: 'desk_day_dark', vp: [1440, 810], state: seeded(4), wait: 1500, js: `${P}.cards.close(); ${P}.cards.openJourney()` },
  { name: 'desk_day_move', vp: [1440, 810], state: seeded(4), wait: 1500, js: `${P}.cards.openDay(2, 1)` },
  { name: 'desk_note_dark', vp: [1440, 810], state: seeded(4), wait: 1500, js: `${P}.cards.openNote(3, 'Lente', 'Um problema privado que é público.')` },
  { name: 'desk_inside_dark', vp: [1440, 810], state: seeded(4), wait: 1500, js: `${P}.cards.close(); ${P}.brain.setCamera({ zoom: 3.1 }, { immediate: true })` },
  { name: 'desk_done_dark', vp: [1440, 810], state: seeded(7), wait: 1500, js: `${P}.cards.close(); ${P}.cards.openJourney()` },
  { name: 'desk_about_dark', vp: [1440, 810], state: seeded(4), wait: 1500, js: `${P}.cards.show('about')` },
  { name: 'desk_home_light', vp: [1440, 810], state: seeded(4, 'light'), wait: 1800, js: `${P}.cards.close()` },
  { name: 'desk_day_light', vp: [1440, 810], state: seeded(4, 'light'), wait: 1500, js: `${P}.cards.close(); ${P}.cards.openJourney()` },
  { name: 'desk_small_1080', vp: [1080, 608], state: seeded(4), wait: 1500, js: `${P}.cards.close(); ${P}.cards.openJourney()` },
  { name: 'desk_wide_1920', vp: [1920, 1080], state: seeded(4), wait: 1800 },
  { name: 'phone_first', vp: [390, 844], state: fresh, wait: 1800, touch: true },
  { name: 'phone_home_dark', vp: [390, 844], state: seeded(4), wait: 1800, touch: true, js: `${P}.cards.close()` },
  { name: 'phone_day_dark', vp: [390, 844], state: seeded(4), wait: 1500, touch: true, js: `${P}.cards.close(); ${P}.cards.openJourney()` },
  { name: 'phone_note_dark', vp: [390, 844], state: seeded(4), wait: 1500, touch: true, js: `${P}.cards.openNote(3, 'Lente', 'Um problema privado que é público.')` },
  { name: 'phone_inside_dark', vp: [390, 844], state: seeded(4), wait: 1500, touch: true, js: `${P}.cards.close(); ${P}.brain.setCamera({ zoom: 3.1 }, { immediate: true })` },
  { name: 'phone_home_light', vp: [390, 844], state: seeded(4, 'light'), wait: 1800, touch: true, js: `${P}.cards.close()` },
  { name: 'phone_short_700', vp: [390, 700], state: seeded(4), wait: 1800, touch: true, js: `${P}.cards.close()` },
  { name: 'tablet_portrait', vp: [820, 1180], state: seeded(4), wait: 1800, touch: true, js: `${P}.cards.close()` },
  { name: 'phone_landscape', vp: [844, 390], state: seeded(4), wait: 1800, touch: true, js: `${P}.cards.close()` },
  { name: 'intro_word1', vp: [1440, 810], state: null, wait: 950, raw: true },
  { name: 'intro_word2', vp: [1440, 810], state: null, wait: 2150, raw: true },
];

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const server = http.createServer((req, res) => {
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    fs.createReadStream(file).pipe(res);
  });
  await new Promise((r) => server.listen(0, r));
  const base = `http://127.0.0.1:${server.address().port}/portal/`;
  const browser = await puppeteer.launch({
    executablePath: await chromium.executablePath(),
    args: [...chromium.args, '--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'],
    headless: 'shell',
  });
  let failures = 0;
  for (const s of SCENES.filter((x) => !filter || x.name.includes(filter))) {
    const page = await browser.newPage();
    await page.setViewport({ width: s.vp[0], height: s.vp[1], deviceScaleFactor: 1, isMobile: !!s.touch, hasTouch: !!s.touch });
    page.on('pageerror', (e) => { failures++; console.error(`[${s.name}] pageerror`, e.message); });
    page.on('console', (m) => { if (m.type() === 'error') { failures++; console.error(`[${s.name}] console.error`, m.text()); } });
    // as páginas dividem o mesmo localStorage: cada cena escreve (ou apaga) o estado antes de o portal ler
    await page.evaluateOnNewDocument((st) => {
      try { if (st) localStorage.setItem('polis.portal.v1', JSON.stringify(st)); else localStorage.removeItem('polis.portal.v1'); } catch {}
    }, s.state);
    await page.goto(base);
    if (!s.raw) await page.waitForSelector('body.is-ready', { timeout: 60000 });
    await sleep(s.wait);
    if (s.js) { await page.evaluate(s.js); await sleep(1400); }
    await page.screenshot({ path: path.join(outDir, `${s.name}.png`) });
    // nada (fora do trilho rolável do celular) pode sair da tela
    const overflow = await page.evaluate(() => {
      const bad = [];
      for (const el of document.querySelectorAll('.panel, .card, .topbar, .notebar.is-on, .dock-btn, .dock-links')) {
        const r = el.getBoundingClientRect();
        if (r.width === 0) continue;
        const rail = el.closest('.rail');
        if (rail && getComputedStyle(rail).overflowX === 'auto') continue;
        if (r.left < -1 || r.top < -1 || r.right > innerWidth + 1 || r.bottom > innerHeight + 1) bad.push(`${el.className} [${Math.round(r.left)},${Math.round(r.top)} → ${Math.round(r.right)},${Math.round(r.bottom)}]`);
      }
      return bad;
    });
    if (overflow.length) failures++;
    console.log(`${s.name}.png${overflow.length ? '  FORA DA TELA: ' + overflow.join(' | ') : ''}`);
    await page.close();
  }
  if (!filter || filter === 'flow') failures += await flow(browser, base);
  await browser.close();
  server.close();
  if (failures) { console.error(`${failures} problema(s)`); process.exit(2); }
})();

/**
 * Percurso real pela interface, com cliques e teclado: começa a jornada, responde o dia 1, faz o gesto,
 * guarda a noite, manda uma nota, troca o tema e recarrega para ver se tudo ficou salvo.
 */
async function flow(browser, base) {
  const page = await browser.newPage();
  await page.setViewport({ width: 1440, height: 810, deviceScaleFactor: 1 });
  const errors = [];
  page.on('pageerror', (e) => errors.push(`pageerror ${e.message}`));
  page.on('console', (m) => { if (m.type() === 'error') errors.push(`console.error ${m.text()}`); });
  await page.evaluateOnNewDocument((st) => {
    try { if (!sessionStorage.getItem('flow-seeded')) { localStorage.setItem('polis.portal.v1', JSON.stringify(st)); sessionStorage.setItem('flow-seeded', '1'); } } catch {}
  }, fresh);
  const fails = [];
  const check = async (label, fn) => {
    try { const ok = await page.evaluate(fn); if (!ok) fails.push(label); } catch (e) { fails.push(`${label}: ${e.message}`); }
  };
  const clickDisc = async (sel) => { await page.waitForSelector(sel, { visible: true, timeout: 8000 }); await page.$eval(sel, (b) => b.click()); await sleep(900); };
  try {
    await page.goto(base);
    await page.waitForSelector('body.is-ready', { timeout: 60000 });
    await page.waitForSelector('.card-journey', { visible: true, timeout: 8000 });
    await clickDisc('.card-journey .disc-action');
    await check('abre o dia 1 na aba Pergunta', () => !!document.querySelector('.card-day') && document.querySelector('#tab-0')?.getAttribute('aria-selected') === 'true');
    await check('disco de envio apagado com o campo vazio', () => document.querySelector('.card-day .disc-action')?.disabled === true);
    await check('abas Gesto e À noite travadas antes da resposta', () => document.querySelector('#tab-1')?.disabled === true && document.querySelector('#tab-2')?.disabled === true);
    await page.type('#f-answer-1', 'Aprendi a cozinhar com a minha avó.');
    await clickDisc('.card-day .disc-action:not(:disabled)');
    await check('resposta do dia 1 salva', () => window.__portal.state.signals.some((x) => x.kind === 'answer' && x.day === 1));
    await check('foi para a aba Gesto', () => document.querySelector('#tab-1')?.getAttribute('aria-selected') === 'true');
    await clickDisc('.card-day .disc-action:not(:disabled)');
    await check('gesto do dia 1 salvo', () => window.__portal.state.signals.some((x) => x.kind === 'move' && x.day === 1));
    await page.waitForSelector('#f-tonight-1', { timeout: 4000 });
    await page.type('#f-tonight-1', 'Quis ficar sozinho no recreio.');
    await clickDisc('.card-day .tabpanel .action:not(.action-next) .disc-action:not(:disabled)');
    await check('noite do dia 1 salva', () => window.__portal.state.signals.some((x) => x.kind === 'tonight' && x.day === 1));
    await check('dia 2 liberado na fileira', () => [...document.querySelectorAll('.stepper .step')][1]?.disabled === false);
    await page.keyboard.press('Escape');
    await sleep(500);
    await check('Esc fecha o cartão', () => document.body.dataset.view === 'none');
    await page.evaluate(() => window.__portal.cards.openNote(3, 'Lente', ''));
    await sleep(500);
    await page.type('#note-input', 'A fila do ônibus é sempre a mesma.');
    await page.keyboard.press('Enter');
    await sleep(1100);
    await check('nota salva na região 3', () => window.__portal.state.signals.some((x) => x.kind === 'note' && x.region === 3));
    await check('campo da nota limpo depois do envio', () => document.querySelector('#note-input')?.value === '');
    await page.$eval('.theme-toggle', (b) => b.click());
    await sleep(400);
    await check('tema claro aplicado e salvo', () => document.documentElement.dataset.theme === 'light' && window.__portal.state.theme === 'light');
    await page.reload();
    await page.waitForSelector('body.is-ready', { timeout: 60000 });
    await sleep(600);
    await check('depois de recarregar: respostas e tema continuam', () => window.__portal.state.signals.length >= 4 && document.documentElement.dataset.theme === 'light');
  } catch (e) {
    fails.push(`percurso interrompido: ${e.message}`);
  }
  await page.close();
  for (const f of fails) console.error(`[flow] FALHOU: ${f}`);
  for (const e of errors) console.error(`[flow] ${e}`);
  console.log(`flow: ${fails.length ? fails.length + ' falha(s)' : 'ok'}`);
  return fails.length + errors.length;
}
