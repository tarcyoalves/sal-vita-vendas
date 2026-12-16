// E2E 0.7.96 (pilha de avisos de lembrete): extensão REAL no Chrome com o WhatsApp falso (dev/harness.html servido como https://web.whatsapp.com/).
// O service worker manda 5 `vitaZap:lembreteDisparado` (dados FICTÍCIOS) para a aba; confere 3 cartões sem sobreposição + "e mais 2" e grava a imagem.
// Uso: npm run build && PLAYWRIGHT_PATH=/caminho/playwright/index.mjs SAIDA_E2E=/pasta node dev/e2e/lembretes.mjs  (gera lembretes-pilha.png)

import { readFileSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const AQUI = dirname(fileURLToPath(import.meta.url));
const { chromium } = await import(process.env.PLAYWRIGHT_PATH ?? 'playwright');
const CHROME = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';
const SAIDA = process.env.SAIDA_E2E ?? mkdtempSync(join(tmpdir(), 'vz-e2e-saida-'));
const RAIZ = join(AQUI, '..', '..');
const EXT = join(RAIZ, 'dist');
const harness = readFileSync(join(RAIZ, 'dev', 'harness.html'), 'utf8');
const ini = harness.indexOf('// chrome.* falso');
const fim = harness.indexOf('window.__harnessStorage = dados;');
const fim2 = harness.indexOf('})();', fim) + '})();'.length;
const pagina = (harness.slice(0, ini) + harness.slice(fim2)).replace(/<script src="\.\.\/dist\/content\.js"><\/script>/, '');

const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'vz-e2e-')), {
  executablePath: CHROME,
  headless: false,
  args: ['--headless=new', `--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-sandbox', '--window-size=1280,800'],
  viewport: { width: 1280, height: 760 },
});
await ctx.route('https://web.whatsapp.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: pagina }));
let sw = ctx.serviceWorkers()[0];
if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
const id = new URL(sw.url()).host;
// conta fictícia já logada: sem isto a tela de bloqueio do CRM cobre o WhatsApp
const ajuda = await ctx.newPage();
await ajuda.goto(`chrome-extension://${id}/sidepanel.html`);
await ajuda.evaluate(() => chrome.storage.local.set({ 'vz.crm.conta': { baseUrl: 'https://crm.exemplo.invalid', usuario: { id: 1, name: 'Atendente fictício', email: 'a@exemplo.invalid', role: 'user' } } }));
await ajuda.close();

const wa = await ctx.newPage();
await wa.goto('https://web.whatsapp.com/');
await wa.waitForSelector('[role=listitem]', { state: 'attached', timeout: 10000 });
await wa.waitForTimeout(1500);
const nomes = [
  'Cliente Um - 11.111.111/0001-11 - (77)90000-0001 - cliente1@exemplo.invalid - VITÓRIA DA CONQUISTA - BA',
  'Cliente Dois - (84)90000-0002 - MOSSORÓ - RN',
  'Cliente Tres - 33.333.333/0001-33 - (11)90000-0003 - SÃO PAULO - SP',
  'Cliente Quatro - (21)90000-0004',
  'Cliente Cinco - (85)90000-0005 - FORTALEZA - CE',
];
const agora = Date.now();
await sw.evaluate(async ({ nomes, agora }) => {
  const abas = await chrome.tabs.query({ url: '*://web.whatsapp.com/*' });
  for (const aba of abas) for (let i = 0; i < nomes.length; i++) await chrome.tabs.sendMessage(aba.id, { tipo: 'vitaZap:lembreteDisparado', lembrete: { id: `l${i}`, nome: nomes[i], telefone: `55779000000${i}`, disparadoEm: agora } });
}, { nomes, agora });
await wa.waitForTimeout(600);
const falhas = [];
const info = await wa.evaluate(() => {
  const raiz = document.getElementById('vita-zap-overlay')?.shadowRoot;
  const cartoes = [...(raiz?.querySelectorAll('.aviso-lembrete') ?? [])].map((c) => { const r = c.getBoundingClientRect(); return { top: r.top, bottom: r.bottom, left: r.left, right: r.right, texto: c.textContent }; });
  return { cartoes, mais: raiz?.querySelector('.mais-lembretes')?.textContent ?? null };
});
console.log(JSON.stringify(info, null, 1));
if (info.cartoes.length !== 3) falhas.push(`esperava 3 cartões, vieram ${info.cartoes.length}`);
if (info.mais !== 'e mais 2 lembretes') falhas.push(`texto do "e mais": ${info.mais}`);
for (let i = 1; i < info.cartoes.length; i++) if (info.cartoes[i].top < info.cartoes[i - 1].bottom) falhas.push(`cartão ${i + 1} sobrepõe o anterior`);
await wa.screenshot({ path: `${SAIDA}/lembretes-pilha.png` });
console.log(falhas.length === 0 ? 'E2E LEMBRETES: OK' : 'E2E LEMBRETES: FALHOU\n' + falhas.join('\n'));
await ctx.close();
process.exit(falhas.length === 0 ? 0 : 1);
