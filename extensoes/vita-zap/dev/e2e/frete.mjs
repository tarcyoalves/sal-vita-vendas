// E2E 0.7.95 (calculadora de frete no topo do painel): extensão REAL carregada no Chrome, painel em 360 px de largura. Não há CRM: a conta e a tabela
// de frete (FICTÍCIA, números de mentira) são injetadas no chrome.storage.local, com a consulta de agora para o cache de 30 min valer (nenhuma chamada).
// Uso: npm run build && PLAYWRIGHT_PATH=/caminho/playwright/index.mjs SAIDA_E2E=/pasta node dev/e2e/frete.mjs  (gera frete.png)

import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const AQUI = dirname(fileURLToPath(import.meta.url));
const { chromium } = await import(process.env.PLAYWRIGHT_PATH ?? 'playwright');
const CHROME = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';
const SAIDA = process.env.SAIDA_E2E ?? mkdtempSync(join(tmpdir(), 'vz-e2e-saida-'));
const EXT = join(AQUI, '..', '..', 'dist');

const TABELA = {
  prazos: [{ id: 'p1', rotulo: 'Prazo A', fator: 0.8 }, { id: 'p2', rotulo: 'Prazo B', fator: 0.9 }, { id: 'p3', rotulo: 'À vista', fator: 1 }],
  prazoPadrao: 'p2',
  adicionais: [{ id: 'batida', rotulo: 'Carga batida', valorPorTonelada: 0 }, { id: 'paletizada', rotulo: 'Paletizada', valorPorTonelada: 10 }, { id: 'descarga', rotulo: 'Descarga pela salina', valorPorTonelada: 25 }],
  embalagens: [{ id: 'e1', rotulo: 'Saco 10 kg', pesoKg: 10 }, { id: 'e2', rotulo: 'Fardo 40 kg', pesoKg: 40 }, { id: 'e3', rotulo: 'Big bag 1000 kg', pesoKg: 1000 }],
  atualizadoEm: '2026-12-01T12:00:00.000Z',
  atualizadoPor: 'Admin fictício',
};

const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'vz-e2e-')), {
  executablePath: CHROME,
  headless: false,
  args: ['--headless=new', `--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-sandbox'],
  viewport: { width: 360, height: 760 },
});
let sw = ctx.serviceWorkers()[0];
if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
const id = new URL(sw.url()).host;

const painel = await ctx.newPage();
painel.on('pageerror', (e) => console.log('[painel pageerror]', e.message));
await painel.goto(`chrome-extension://${id}/sidepanel.html`);
await painel.evaluate(async (tabela) => {
  await chrome.storage.local.set({
    'vz.crm.conta': { baseUrl: 'https://crm.exemplo.invalid', usuario: { id: 1, name: 'Atendente fictício', email: 'a@exemplo.invalid', role: 'user' } },
    'vz.crm.frete': { em: Date.now(), tabela },
  });
  localStorage.setItem('vitaZap:frete.aberto', '0');
}, TABELA);
await painel.reload();
const falhas = [];
await painel.waitForSelector('[data-testid="frete-alternar"]', { timeout: 15000 });
if (await painel.locator('[data-testid="frete-corpo"]').count()) falhas.push('devia nascer recolhido');
await painel.screenshot({ path: `${SAIDA}/frete-fechado.png`, clip: { x: 0, y: 0, width: 360, height: 130 } });
await painel.locator('[data-testid="frete-alternar"]').click();
await painel.waitForSelector('[data-testid="frete-corpo"]', { timeout: 15000 });
await painel.waitForTimeout(800);
console.log('corpo:', await painel.locator('[data-testid="frete-corpo"]').innerText());
await painel.locator('[data-testid="frete-valor"]').fill('90,50');
await painel.waitForSelector('[data-testid="frete-tabela"]');
const medidas = await painel.evaluate(() => ({ rolagem: document.documentElement.scrollWidth - document.documentElement.clientWidth, tabela: document.querySelector('[data-testid="frete-tabela"]').getBoundingClientRect().right, largura: window.innerWidth }));
console.log('medidas', medidas);
if (medidas.rolagem > 0) falhas.push(`rolagem horizontal de ${medidas.rolagem}px`);
if (medidas.tabela > medidas.largura) falhas.push('tabela passa da largura do painel');
const abaTopo = await painel.locator('header.topo').innerText();
if (!/Vita Zap/.test(abaTopo)) falhas.push('logo sumiu do topo');
await painel.screenshot({ path: `${SAIDA}/frete.png`, clip: { x: 0, y: 0, width: 360, height: 520 } });
console.log(await painel.locator('[data-testid="frete"]').innerText());
console.log(falhas.length === 0 ? 'E2E FRETE: OK' : 'E2E FRETE: FALHOU\n' + falhas.join('\n'));
await ctx.close();
process.exit(falhas.length === 0 ? 0 : 1);
