// E2E 0.7.83: popover de etiquetas com abas e nome longo (screenshot), extensão real + WhatsApp falso.

import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { dirname, join as juntar } from 'node:path';
import { fileURLToPath } from 'node:url';
const AQUI = dirname(fileURLToPath(import.meta.url));
// Playwright: instale com `npm i --no-save playwright` (ou aponte PLAYWRIGHT_PATH para o index.mjs de uma instalação existente).
const { chromium } = await import(process.env.PLAYWRIGHT_PATH ?? 'playwright');
const CHROME = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';
const SAIDA = process.env.SAIDA_E2E ?? mkdtempSync(juntar(tmpdir(), 'vz-e2e-saida-'));
const RAIZ = juntar(AQUI, '..', '..');
const EXT = juntar(RAIZ, 'dist');
const html = readFileSync(juntar(RAIZ, 'dev', 'falso-whatsapp-fiel.html'), 'utf8');
const dir = mkdtempSync(join(tmpdir(), 'vz-e2e-'));
const ctx = await chromium.launchPersistentContext(dir, { executablePath: CHROME, headless: false, args: ['--headless=new', `--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-sandbox'], viewport: { width: 1100, height: 800 } });
await ctx.route('https://web.whatsapp.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }));
let sw = ctx.serviceWorkers()[0];
if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
await sw.evaluate(async () => {
  const c = (id, nome, extra) => ({ id, nome, aliases: [nome.toLowerCase()], etiquetas: [], notas: [], criadoEm: 1, atualizadoEm: 1, ...extra });
  await chrome.storage.local.set({
    'vz.config': { barraSuperior: false },
    'vz.etiquetas': [
      { id: 'e1', nome: 'Sal refinado 30x1 kg', cor: '#16a34a', crmId: 1 },
      { id: 'e2', nome: 'CORRETOR DE SAL', cor: '#455a64' },
      { id: 'e3', nome: 'Transportadora Rápida Nordeste Cargas', cor: '#0288d1' },
      { id: 'e4', nome: 'Atacado', cor: '#8e24aa' },
    ],
    'vz.contatos': { a: c('a', 'Euzer Cliente Ibia Mg', { etiquetas: ['e1', 'e2'] }) },
  });
});
const wa = await ctx.newPage();
await wa.goto('https://web.whatsapp.com/');
await wa.waitForSelector('[role=listitem]', { state: 'attached', timeout: 8000 });
await wa.addStyleTag({ content: '#vita-zap-bloqueio{display:none!important}' });
await wa.locator('[role=listitem][data-nome="Euzer Cliente Ibia Mg"] span[dir=auto]').first().click();
await wa.waitForTimeout(1500);
await wa.locator('#vita-zap-cabecalho >> [title^="Cliente"]').click();
await wa.waitForTimeout(800);
const abas = await wa.locator('#vita-zap-overlay >> [data-aba-etiqueta]').allInnerTexts();
console.log('abas:', JSON.stringify(abas));
for (const aba of ['corretor', 'transportadoras', 'cliente']) {
  await wa.locator(`#vita-zap-overlay >> [data-aba-etiqueta="${aba}"]`).click();
  await wa.waitForTimeout(300);
  await wa.locator('#vita-zap-overlay >> .pop').screenshot({ path: `${SAIDA}/popover-aba-${aba}.png` });
  const m = await wa.evaluate(() => {
    const raiz = document.getElementById('vita-zap-overlay').shadowRoot;
    const pop = raiz.querySelector('.pop').getBoundingClientRect();
    return [...raiz.querySelectorAll('[data-etiqueta]')].map((l) => {
      const f = [...l.children].map((e) => e.getBoundingClientRect());
      let cruz = 0;
      for (let i = 0; i < f.length; i++) for (let j = i + 1; j < f.length; j++) { const a = f[i], b = f[j]; if (a.width && b.width && a.left < b.right - 0.5 && b.left < a.right - 0.5 && a.top < b.bottom - 0.5 && b.top < a.bottom - 0.5) cruz++; }
      return { nome: l.getAttribute('data-etiqueta'), sobreposicoes: cruz, transborda: f.some((r) => r.right > pop.right + 1), altura: Math.round(l.getBoundingClientRect().height) };
    });
  });
  console.log(aba, JSON.stringify(m));
}
await ctx.close();
