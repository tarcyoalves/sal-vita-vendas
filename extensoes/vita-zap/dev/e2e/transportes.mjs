// E2E 0.7.86 (Transportes): varredura com nomes de motorista e transportadora e a aba Transportes. Extensão REAL, WhatsApp falso.
// (copia de rodar.mjs com outras conversas)
// E2E com a extensão REAL carregada no Chrome, o content script real, e um WhatsApp falso (dev/harness.html servido em https://web.whatsapp.com/).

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
const harness = readFileSync(juntar(RAIZ, 'dev', 'harness.html'), 'utf8');
// tira o chrome falso e o content.js da página (o content script REAL entra pela extensão)
const ini = harness.indexOf('// chrome.* falso');
const fim = harness.indexOf('window.__harnessStorage = dados;');
const fim2 = harness.indexOf('})();', fim) + '})();'.length;
const semShim = (harness.slice(0, ini) + harness.slice(fim2)).replace(/<script src="\.\.\/dist\/content\.js"><\/script>/, '');

const linhasHtml = (conversas) => conversas.map((c) => `<div role="listitem" data-nome="${c.nome}"><div><div class="l1"><span dir="auto" title="${c.nome}">${c.nome}</span><div>${c.data}</div></div><div class="l2">${c.minha ? '<span data-icon="msg-dblcheck">&#10003;</span>' : ''}<span title="${c.previa}"><span>${c.previa}</span></span></div></div></div>`).join('');

let conversas = [
  { nome: 'CLIENTE Ana Teste', data: '10/10/2026', previa: 'Me procura daqui 60 dias', minha: false },
  { nome: 'JULIANO MOTORISTA ARACAJU SE', data: 'Ontem', previa: 'Chego amanhã', minha: false },
  { nome: 'Transp Silva Fortaleza CE', data: 'Segunda', previa: 'Combinado', minha: true },
  { nome: 'Motorola Assistência', data: 'Terça', previa: 'Ok', minha: false },
];
const paginaFalsa = () => semShim.replace(/document\.getElementById\('lista'\)\.innerHTML = CONVERSAS\.map[\s\S]*?\.join\(''\);/, `document.getElementById('lista').innerHTML = ${JSON.stringify(linhasHtml(conversas))};`);

const dir = mkdtempSync(join(tmpdir(), 'vz-e2e-'));
const ctx = await chromium.launchPersistentContext(dir, {
  executablePath: CHROME,
  headless: false,
  args: ['--headless=new', `--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-sandbox', '--window-size=500,900'],
  viewport: { width: 480, height: 860 },
});
await ctx.route('https://web.whatsapp.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: paginaFalsa() }));

let sw = ctx.serviceWorkers()[0];
if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
const id = new URL(sw.url()).host;
console.log('extensão id', id);

const wa = await ctx.newPage();
wa.on('console', (m) => { if (m.type() === 'error') console.log('[wa erro]', m.text()); });
await wa.goto('https://web.whatsapp.com/');
await wa.waitForTimeout(1500);
console.log('html:', (await wa.content()).length, (await wa.content()).includes('CLIENTE Ana'), '');
console.log('url', wa.url(), 'itens', await wa.locator('[role=listitem]').count(), 'listaHTML', (await wa.locator('#lista').innerHTML().catch(()=> 'sem #lista')).slice(0,200));
await wa.waitForSelector('[role=listitem]', {state:'attached', timeout: 5000});

const painel = await ctx.newPage();
painel.on('pageerror', (e) => console.log('[painel pageerror]', e.message));
painel.on('console', (m) => { if (m.type() === 'error') console.log('[painel erro]', m.text().slice(0, 200)); });
await painel.goto(`chrome-extension://${id}/sidepanel.html`);
await painel.addStyleTag({ content: '.painel-bloqueio-overlay{display:none!important}' }); // sem CRM falso rodando: só esconde o aviso de login (não muda nada do que é testado)
await painel.getByRole('button', { name: '1. Varredura' }).waitFor({ timeout: 15000 });
await painel.getByRole('button', { name: '1. Varredura' }).click();

async function varrer() {
  await painel.getByRole('button', { name: /Varrer todas as conversas/ }).click().catch(() => undefined);
  await painel.getByRole('button', { name: 'Varrer conversas' }).click();
  await painel.getByRole('button', { name: 'Varrer conversas' }).waitFor({ timeout: 90000 });
  await painel.waitForTimeout(800);
}

await varrer();
await painel.getByRole('button', { name: 'Transportes' }).click();
await painel.waitForSelector('[data-testid="aba-transportes"]', { timeout: 15000 });
await painel.waitForSelector('[data-transporte="Juliano"]', { timeout: 15000 });
const texto = await painel.locator('[data-testid="aba-transportes"]').innerText();
console.log('--- aba Transportes ---\n' + texto);
await painel.screenshot({ path: `${SAIDA}/transportes.png` });
const falhas = [];
if (!/Juliano[\s\S]*Motorista[\s\S]*Aracaju \/ SE/.test(texto)) falhas.push('Juliano com tipo, cidade e UF não apareceu');
if (!/Silva[\s\S]*Transportadora[\s\S]*Fortaleza \/ CE/.test(texto)) falhas.push('Transportadora Silva não apareceu');
if (/Motorola/.test(texto)) falhas.push('Motorola apareceu (falso positivo)');
if (!/^2 contatos/m.test(await painel.locator('[data-testid="transportes-total"]').innerText())) falhas.push('total esperado: 2 contatos');
await painel.locator('[data-chip-uf="SE"]').click();
if ((await painel.locator('[data-transporte]').count()) !== 1) falhas.push('filtro por SE devia deixar 1');
await painel.getByRole('button', { name: 'Dados' }).first().click();
await painel.waitForSelector('[data-testid="palavras-transporte"]', { timeout: 15000 });
console.log(falhas.length === 0 ? 'E2E TRANSPORTES: OK' : 'E2E TRANSPORTES: FALHOU\n' + falhas.join('\n'));
await ctx.close();
process.exit(falhas.length === 0 ? 0 : 1);
