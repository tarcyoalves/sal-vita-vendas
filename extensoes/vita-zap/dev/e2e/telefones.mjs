// E2E 0.7.83: botão "Buscar telefones dos clientes sem número" com a extensão REAL (dist de produção) e um WhatsApp falso (dev/falso-whatsapp-fiel.html)
// ao qual se acrescenta um painel "Dados do contato" com o número dentro de span com filhos e marcas invisíveis. Os ids das mensagens são @lid (sem telefone).

import { irPara } from './navegar.mjs';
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

// Dados fictícios guardados: 3 clientes sem telefone (um sem conversa no WhatsApp), 1 só com etiqueta interna (fica de fora)
await sw.evaluate(async () => {
  const c = (id, nome, extra) => ({ id, nome, aliases: [nome.toLowerCase()], etiquetas: [], notas: [], criadoEm: 1, atualizadoEm: 1, ...extra });
  await chrome.storage.local.set({
    'vz.etiquetas': [{ id: 'e1', nome: 'Sal refinado 30x1 kg', cor: '#16a34a', crmId: 1, grupo: 'cliente' }, { id: 'e2', nome: 'Pessoal', cor: '#455a64', grupo: 'outras' }],
    'vz.contatos': {
      a: c('a', 'Euzer Cliente Ibia Mg', { etiquetas: ['e1'] }),
      b: c('b', 'Beto Cliente Lagoa Mg', { fase: 'negociando', faseDesde: '2026-12-01T12:00:00.000Z' }),
      d: c('d', 'Fulano Cliente Sem Conversa', { etiquetas: ['e1'] }),
      e: c('e', 'Pessoal Interno', { etiquetas: ['e2'] }),
    },
  });
});

const wa = await ctx.newPage();
await wa.goto('https://web.whatsapp.com/');
await wa.waitForSelector('[role=listitem]', { state: 'attached', timeout: 8000 });
await wa.waitForTimeout(800);

const painel = await ctx.newPage();
painel.on('pageerror', (e) => console.log('[painel pageerror]', e.message));
await painel.setViewportSize({ width: 430, height: 900 });
await painel.goto(`chrome-extension://${id}/sidepanel.html`);
await painel.addStyleTag({ content: '.painel-bloqueio-overlay{display:none!important}' });
await irPara(painel, 'dados');
await painel.locator('#dados-carteira > summary').click();
const botao = painel.getByRole('button', { name: 'Buscar telefones dos clientes sem número' });
await botao.waitFor({ timeout: 15000 });
console.log('texto antes:', (await painel.locator('[data-buscar-telefones]').innerText()).replace(/\n+/g, ' | '));
await painel.screenshot({ path: `${SAIDA}/buscar-antes.png` });
await botao.click();
// progresso "n de total"
const progresso = [];
for (let i = 0; i < 80; i += 1) {
  const t = await painel.locator('[data-testid="buscar-telefones-progresso"]').innerText().catch(() => null);
  if (t && !progresso.includes(t)) progresso.push(t);
  if (await painel.locator('[data-testid="buscar-telefones-resumo"]').count()) break;
  await painel.waitForTimeout(500);
}
console.log('progresso:', JSON.stringify(progresso));
const resumo = await painel.locator('[data-testid="buscar-telefones-resumo"]').innerText();
console.log('resumo:', resumo.replace(/\n+/g, ' | '));
await painel.screenshot({ path: `${SAIDA}/buscar-depois.png` });
const contatos = await sw.evaluate(async () => (await chrome.storage.local.get('vz.contatos'))['vz.contatos']);
console.log('contatos:', JSON.stringify(Object.values(contatos).map((c) => ({ nome: c.nome, tel: c.telefone ? c.telefone.replace(/\d/g, '0') : null, origem: c.telefoneOrigem }))));
console.log('drawers abertos no total:', await wa.evaluate(() => window.__fake.drawers), '| painel ainda aberto:', await wa.locator('#drawer').count(), '| caixa de mensagem vazia:', JSON.stringify(await wa.locator('#main [contenteditable]').innerText().catch(() => 'sem caixa')), '| enviados:', JSON.stringify(await wa.evaluate(() => window.__fake.enviados)));
await ctx.close();
