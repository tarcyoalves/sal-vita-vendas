// E2E 0.7.91: aba Clientes com "Bloquear envios" (lista negra), selo, filtro "Bloqueados" e "Desbloquear". Extensão real, dados fictícios.
// Uso: PLAYWRIGHT_PATH=... SAIDA_E2E=/pasta node dev/e2e/lista-negra.mjs   (o dist/ precisa estar construído)

import { irPara } from './navegar.mjs';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
const AQUI = dirname(fileURLToPath(import.meta.url));
const { chromium } = await import(process.env.PLAYWRIGHT_PATH ?? 'playwright');
const CHROME = process.env.CHROME_PATH ?? '/usr/bin/google-chrome';
const SAIDA = process.env.SAIDA_E2E ?? mkdtempSync(join(tmpdir(), 'vz-e2e-saida-'));
const EXT = join(AQUI, '..', '..', 'dist');
const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'vz-e2e-')), {
  executablePath: CHROME, headless: false, args: ['--headless=new', `--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`, '--no-sandbox'], viewport: { width: 480, height: 900 },
});
let sw = ctx.serviceWorkers()[0];
if (!sw) sw = await ctx.waitForEvent('serviceworker', { timeout: 15000 });
const id = new URL(sw.url()).host;
await sw.evaluate(async () => {
  const conv = (nome) => ({ chave: nome.toLowerCase(), nome, ultimaDeMim: false, naoLida: true, naoLidas: 1, grupo: false, arquivada: false, rotuloData: null, dataMsg: '2026-12-01', hora: null, previa: 'oi', ass: `${nome}|0`, desdeEm: 0, vistaEm: 0 });
  const c = (id, nome) => ({ id, nome, aliases: [nome.toLowerCase()], etiquetas: [], notas: [], criadoEm: 1, atualizadoEm: 1 });
  await chrome.storage.local.set({
    'vz.conversas': { ana: conv('Ana Cliente'), bruno: conv('Bruno Cliente'), carla: conv('Carla Cliente') },
    'vz.contatos': { a: c('a', 'Ana Cliente'), b: c('b', 'Bruno Cliente'), c: c('c', 'Carla Cliente') },
  });
});
const p = await ctx.newPage();
const erros = [];
p.on('pageerror', (e) => erros.push(e.message));
p.on('dialog', (d) => void d.accept());
await p.goto(`chrome-extension://${id}/sidepanel.html`);
await p.addStyleTag({ content: '.painel-bloqueio-overlay{display:none!important}' });
await irPara(p, 'clientes');
await p.waitForSelector('li.cliente-item', { timeout: 15000 });
await p.locator('li.cliente-item', { hasText: 'Ana Cliente' }).getByRole('button', { name: 'Bloquear envios' }).click();
await p.screenshot({ path: `${SAIDA}/clientes-escolha.png` });
await p.locator('[data-escolher-bloqueio]').getByRole('button', { name: 'Bloquear' }).click();
await p.waitForSelector('[data-selo-bloqueio]');
await p.locator('li.cliente-item', { hasText: 'Bruno Cliente' }).getByRole('button', { name: 'Bloquear envios' }).click();
await p.locator('[data-escolher-bloqueio] select').selectOption('30');
await p.locator('[data-escolher-bloqueio]').getByRole('button', { name: 'Bloquear' }).click();
await p.waitForTimeout(400);
await p.screenshot({ path: `${SAIDA}/clientes-bloqueados.png` });
await p.locator('[data-filtro-bloqueados]').click();
await p.waitForSelector('[data-lista-negra] li');
await p.screenshot({ path: `${SAIDA}/clientes-lista-negra.png` });
console.log('selos:', await p.locator('[data-selo-bloqueio]').allInnerTexts());
console.log('lista negra:', (await p.locator('[data-lista-negra]').innerText()).replace(/\n+/g, ' | '));
await p.locator('[data-lista-negra] li', { hasText: 'Ana Cliente' }).getByRole('button', { name: 'Desbloquear' }).click();
await p.waitForTimeout(600);
console.log('depois de desbloquear:', await p.locator('[data-filtro-bloqueados]').innerText(), '| erros:', JSON.stringify(erros));
await ctx.close();
