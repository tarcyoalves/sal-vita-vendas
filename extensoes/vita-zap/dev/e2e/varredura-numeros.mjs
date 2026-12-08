// E2E 0.7.87: aba Varredura com "Depois da varredura, buscar os números que faltam" na extensão REAL (dist de produção) e um WhatsApp falso
// (dev/falso-whatsapp-fiel.html) com o painel "Dados do contato" (número dentro de span com filhos e marcas invisíveis). Dados fictícios.
// Confere: a varredura roda, depois abre só quem importa e não tem número (máximo 25), grava o número e mostra "Números: N achados, M ficaram para a próxima".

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
let html = readFileSync(juntar(RAIZ, 'dev', 'falso-whatsapp-fiel.html'), 'utf8');
// ids sem telefone (como o WhatsApp atual com @lid): o número só existe no painel Dados do contato
html = html.replace("(c.grupo ? '-1600@g.us' : '@c.us')", "(c.grupo ? '-1600@g.us' : '@lid')").replace("'_' + c.tel + (c.grupo", "'_' + '1234567890123' + (c.grupo");
// painel Dados do contato: clicar no título do cabeçalho abre; o X fecha. Número em span com filhos, com LRM/RLM e NBSP.
html = html.replace('</body>', `<script>
(function () {
  var main = document.getElementById('main');
  document.addEventListener('click', function (e) {
    var t = e.target.closest('#main header span[dir="auto"]');
    if (t && !document.getElementById('drawer')) {
      var nome = t.getAttribute('title');
      var c = window.__fake.convs.concat(window.__fake.soBusca).find(function (x) { return x.nome === nome; });
      if (!c || c.grupo) return;
      var tel = c.tel; var f = '+' + tel.slice(0,2) + '\\u00a0' + tel.slice(2,4) + '\\u00a0' + tel.slice(4,9) + '-' + tel.slice(9);
      var d = document.createElement('div'); d.id = 'drawer'; d.setAttribute('data-testid', 'contact-info-drawer');
      d.style.cssText = 'width:300px;background:#fff;border-left:1px solid #ddd;padding:12px';
      d.innerHTML = '<button type="button" aria-label="Fechar"><span data-icon="x">x</span></button><h3>Dados do contato</h3><div><span dir="auto"><span>\\u200e' + f + '\\u200f</span></span></div><div>Recado: oi</div>';
      document.getElementById('app').append(d); window.__fake.drawers = (window.__fake.drawers || 0) + 1;
    }
    var x = e.target.closest('#drawer button[aria-label="Fechar"]');
    if (x) document.getElementById('drawer').remove();
  });
})();
</script></body>`);

const dir = mkdtempSync(join(tmpdir(), 'vz-e2e-'));
const ctx = await chromium.launchPersistentContext(dir, {
  executablePath: CHROME, headless: false,
  args: ['--headless=new', `--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-sandbox', '--window-size=1100,900'],
  viewport: { width: 1000, height: 860 },
});
await ctx.route('https://web.whatsapp.com/**', (r) => r.fulfill({ status: 200, contentType: 'text/html; charset=utf-8', body: html }));
let sw = ctx.serviceWorkers()[0];
if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
const id = new URL(sw.url()).host;

// Dados fictícios guardados: 30 clientes sem telefone (teto de 25), 1 com etiqueta só interna (fica de fora) e 1 transportadora na base de Transportes
const nomesDoFalso = await (async () => {
  const p = await ctx.newPage();
  await p.goto('https://web.whatsapp.com/');
  await p.waitForSelector('[role=listitem]', { state: 'attached', timeout: 8000 });
  const nomes = await p.evaluate(() => window.__fake.convs.filter((c) => !c.grupo).map((c) => c.nome));
  await p.close();
  return nomes;
})();
const clientes = nomesDoFalso.slice(0, 30);
console.log('clientes de teste:', clientes.length);
await sw.evaluate(async (nomes) => {
  const c = (id, nome, extra) => ({ id, nome, aliases: [nome.toLowerCase()], etiquetas: [], notas: [], criadoEm: 1, atualizadoEm: 1, ...extra });
  const contatos = {};
  nomes.forEach((nome, i) => { contatos['c' + i] = c('c' + i, nome, { etiquetas: ['e1'], ultimoContatoEm: 1000 - i }); });
  contatos.z = c('z', 'Pessoal Interno', { etiquetas: ['e2'] });
  await chrome.storage.local.set({
    'vz.etiquetas': [{ id: 'e1', nome: 'Sal refinado 30x1 kg', cor: '#16a34a', crmId: 1, grupo: 'cliente' }, { id: 'e2', nome: 'Pessoal', cor: '#455a64', grupo: 'outras' }],
    'vz.contatos': contatos,
  });
}, clientes);

const painel = await ctx.newPage();
painel.on('pageerror', (e) => console.log('[painel pageerror]', e.message));
await painel.setViewportSize({ width: 430, height: 900 });
await painel.goto(`chrome-extension://${id}/sidepanel.html`);
await painel.addStyleTag({ content: '.painel-bloqueio-overlay{display:none!important}' });
await painel.getByRole('button', { name: '1. Varredura' }).waitFor({ timeout: 15000 });
await painel.getByRole('button', { name: '1. Varredura' }).click();
const wa = (await ctx.pages()).find((p) => p.url().startsWith('https://web.whatsapp.com')) ?? (await ctx.newPage());
if (!wa.url().startsWith('https://web.whatsapp.com')) await wa.goto('https://web.whatsapp.com/');
await wa.waitForSelector('[role=listitem]', { state: 'attached', timeout: 8000 });
await wa.bringToFront();
await painel.bringToFront();

const caixa = painel.locator('[data-testid="numeros-depois"]');
console.log('opção ligada por padrão:', await caixa.isChecked());
await painel.screenshot({ path: `${SAIDA}/varredura-numeros-antes.png` });
await painel.getByRole('button', { name: /Varrer todas as conversas/ }).click().catch(() => undefined);
await painel.getByRole('button', { name: 'Varrer conversas' }).click();
const progresso = [];
for (let i = 0; i < 400; i += 1) {
  const t = await painel.locator('[data-testid="numeros-progresso"]').innerText().catch(() => null);
  if (t && !progresso.includes(t.replace(/\n+/g, ' '))) progresso.push(t.replace(/\n+/g, ' '));
  if (await painel.locator('[data-testid="numeros-resumo"]').count()) break;
  await painel.waitForTimeout(500);
}
console.log('primeiro e último progresso:', JSON.stringify([progresso[0], progresso[progresso.length - 1]]), 'total de linhas de progresso:', progresso.length);
const resumo = (await painel.locator('[data-testid="numeros-resumo"]').innerText()).replace(/\n+/g, ' | ');
console.log('resumo:', resumo);
await painel.screenshot({ path: `${SAIDA}/varredura-numeros-depois.png` });
const contatos = await sw.evaluate(async () => (await chrome.storage.local.get('vz.contatos'))['vz.contatos']);
const comTel = Object.values(contatos).filter((c) => c.telefone).length;
console.log('contatos com telefone guardado:', comTel, '| interno sem telefone:', !contatos.z.telefone);
console.log('drawers abertos no total:', await wa.evaluate(() => window.__fake.drawers), '| painel ainda aberto:', await wa.locator('#drawer').count(), '| caixa de mensagem vazia:', JSON.stringify(await wa.locator('#main [contenteditable]').innerText().catch(() => 'sem caixa')), '| enviados:', JSON.stringify(await wa.evaluate(() => window.__fake.enviados)));
await ctx.close();
