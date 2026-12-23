// E2E 0.7.87: aba 2. Prévia com os filtros em seções recolhíveis, na extensão REAL (dist de produção) e um WhatsApp falso (dev/falso-whatsapp-fiel.html).
// Faz uma varredura (sem a busca de números), abre a Prévia e confere: topo essencial, resumo de uma linha, cinco seções fechadas, atalho de 45 dias, selo e
// abertura automática de uma seção, "Limpar". Tira capturas de tela em SAIDA_E2E. Dados fictícios.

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

const painel = await ctx.newPage();
painel.on('pageerror', (e) => console.log('[painel pageerror]', e.message));
await painel.setViewportSize({ width: 430, height: 1100 });
await painel.goto(`chrome-extension://${id}/sidepanel.html`);
await painel.addStyleTag({ content: '.painel-bloqueio-overlay{display:none!important}' });
const wa = await ctx.newPage();
await wa.goto('https://web.whatsapp.com/');
await wa.waitForSelector('[role=listitem]', { state: 'attached', timeout: 8000 });
await painel.bringToFront();
await irPara(painel, 'varredura');
await painel.locator('[data-testid="numeros-depois"]').uncheck().catch(() => undefined); // esta prova é só dos filtros
await painel.getByLabel(/Conferir automaticamente/).uncheck().catch(() => undefined); // a conferência tem pausas humanas e passa do limite de espera
await painel.getByRole('button', { name: /Varrer todas as conversas/ }).click().catch(() => undefined);
await painel.getByRole('button', { name: 'Varrer conversas' }).click();
await painel.getByRole('button', { name: 'Varrer conversas' }).waitFor({ timeout: 90000 });
await painel.waitForTimeout(1200);
await irPara(painel, 'previa');
await painel.locator('[data-filtros-previa]').waitFor({ timeout: 15000 });
const resumo = async () => (await painel.locator('[data-resumo-filtros]').innerText()).replace(/\s+/g, ' ');
const abertas = async () => painel.evaluate(() => [...document.querySelectorAll('details[data-secao-filtro]')].map((d) => `${d.getAttribute('data-secao-filtro')}:${d.open ? 'aberta' : 'fechada'}:${d.querySelector('[data-selo-secao]')?.textContent ?? '-'}`));
console.log('resumo inicial:', await resumo());
console.log('seções:', JSON.stringify(await abertas()));
await painel.locator('[data-filtros-previa]').screenshot({ path: `${SAIDA}/previa-filtros-1-padrao.png` });
await painel.getByRole('button', { name: '45 dias ou mais' }).click();
await painel.getByLabel('Região', { exact: false }).first().fill('RN');
await painel.locator('summary', { hasText: 'Mais filtros de nome' }).click(); // a pessoa abre a seção para usar
await painel.getByLabel('Nome NÃO contém').fill('Corretor');
await painel.waitForTimeout(700);
console.log('resumo com filtros:', await resumo());
console.log('seções depois:', JSON.stringify(await abertas()));
console.log('contador:', (await painel.locator('[data-contador-ao-vivo]').innerText()).replace(/\s+/g, ' '));
await painel.locator('[data-filtros-previa]').screenshot({ path: `${SAIDA}/previa-filtros-2-ativos.png` });
await painel.locator('[data-limpar-filtros]').click();
await painel.waitForTimeout(500);
console.log('resumo depois de Limpar:', await resumo(), '| seções:', JSON.stringify(await abertas()));
await painel.screenshot({ path: `${SAIDA}/previa-pagina.png`, fullPage: false });
await ctx.close();
