// Fotografa TODAS as abas do painel com a extensão REAL e dados FICTÍCIOS (carteira, varredura, lembretes) e mede: erro de JavaScript,
// rolagem para o lado e quantidade de texto na primeira tela. Nada fala com o CRM (endereço .invalid) nem com o WhatsApp.
// Uso: npm run build && PLAYWRIGHT_PATH=... CHROME_PATH=... SAIDA_E2E=/pasta [LARGURA=360] [TEMA=dark] node dev/e2e/telas.mjs

import { mkdtempSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const pw = process.env.PLAYWRIGHT_PATH;
const { chromium } = await import(pw ? pathToFileURL(pw).href : 'playwright');
const SAIDA = process.env.SAIDA_E2E ?? mkdtempSync(join(tmpdir(), 'vz-telas-'));
mkdirSync(SAIDA, { recursive: true });
const LARGURA = Number(process.env.LARGURA ?? 400);
const TEMA = process.env.TEMA === 'dark' ? 'dark' : 'light';
const EXT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', process.env.DIST ?? 'dist');

const ctx = await chromium.launchPersistentContext(mkdtempSync(join(tmpdir(), 'vz-e2e-')), {
  executablePath: process.env.CHROME_PATH,
  headless: false,
  colorScheme: TEMA,
  args: ['--headless=new', '--hide-scrollbars', `--disable-extensions-except=${EXT}`, `--load-extension=${EXT}`],
  viewport: { width: LARGURA, height: 800 },
});
const sw = ctx.serviceWorkers()[0] ?? (await ctx.waitForEvent('serviceworker', { timeout: 15000 }));
const id = new URL(sw.url()).host;
const p = await ctx.newPage();
const erros = [];
p.on('pageerror', (e) => erros.push(`pageerror: ${e.message}`));
p.on('console', (m) => m.type() === 'error' && !/ERR_NAME_NOT_RESOLVED|Failed to (fetch|load)/.test(m.text()) && erros.push(`console: ${m.text().slice(0, 200)}`));
await p.goto(`chrome-extension://${id}/sidepanel.html`);
await p.waitForSelector('.app');

await p.evaluate(async () => {
  const DIA = 86_400_000;
  const agora = Date.now();
  const iso = (d) => new Date(agora - d * DIA).toLocaleDateString('en-CA', { timeZone: 'America/Fortaleza' });
  const norm = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
  // nome, fase, dias na fase, dias desde a última conversa, última mensagem é minha
  const base = [
    ['CLIENTE Mercadinho Boa Vista - Natal RN', 'negociando', 12, 2, false],
    ['CLIENTE Distribuidora Serra Azul - Campina Grande PB', 'negociando', 9, 9, true],
    ['CLIENTE Nutri Pasto Rações - Petrolina PE', 'negociando', 4, 1, false],
    ['CLIENTE Atacado São Jorge - Fortaleza CE', 'orcamento', 3, 3, false],
    ['CLIENTE Empório do Sertão - Caicó RN', 'orcamento', 6, 6, true],
    ['CLIENTE Agropecuária Vale Verde - Juazeiro BA', 'novo', 1, 1, false],
    ['CLIENTE Supermercado Avenida - Mossoró RN', 'novo', 5, 5, true],
    ['CLIENTE Casa do Fazendeiro - Teresina PI', 'fechado', 20, 45, true],
    ['CLIENTE Padaria Flor do Trigo - Recife PE', 'fechado', 30, 62, true],
    ['CLIENTE Rancho Santa Clara - Goiânia GO', 'perdido', 40, 80, false],
    ['CLIENTE Laticínios Bom Leite - Patos PB', undefined, 0, 35, true],
    ['CLIENTE Peixaria Porto Novo - Salvador BA', undefined, 0, 95, true],
  ];
  const contatos = {};
  base.forEach(([nome, fase, dias, ult], i) => {
    const cid = `c${i}`;
    contatos[cid] = { id: cid, nome, telefone: `5584900000${String(i).padStart(3, '0')}`, telefoneOrigem: 'manual', aliases: [norm(nome)], ...(fase ? { fase, faseDesde: new Date(agora - dias * DIA).toISOString() } : {}), etiquetas: i % 3 === 0 ? ['e1'] : i % 3 === 1 ? ['e2'] : [], notas: i === 0 ? [{ id: 'n1', texto: 'Quer preço para 14 toneladas, saca de 25 kg.', criadaEm: agora - DIA }] : [], ultimoContatoEm: agora - ult * DIA, criadoEm: agora - 90 * DIA, atualizadoEm: agora };
  });
  const lem = (n, i, h, rascunho) => ({ id: `l${n}`, contatoId: `c${i}`, nome: base[i][0], telefone: `5584900000${String(i).padStart(3, '0')}`, venceEm: agora + h * 3_600_000, criadoEm: agora - 5 * DIA, status: h < 0 ? 'disparado' : 'pendente', ...(rascunho ? { rascunho } : {}) });
  await chrome.storage.local.set({
    'vz.crm.conta': { baseUrl: 'https://crm.exemplo.invalid', usuario: { id: 1, name: 'Atendente Fictício', email: 'a@exemplo.invalid', role: 'user' } },
    'vz.contatos': contatos,
    'vz.etiquetas': [{ id: 'e1', nome: 'Revenda', cor: '#0288d1' }, { id: 'e2', nome: 'Pecuária', cor: '#00a884' }],
    'vz.lembretes': [lem(1, 0, -50, 'Bom dia! Conseguiu ver a proposta do sal que mandei?'), lem(2, 3, -26), lem(3, 4, -3, 'Oi! Fechamos o frete para Caicó?'), lem(4, 6, 0.02), lem(5, 7, 72), lem(6, 8, 168)],
  });
  const db = await new Promise((ok, no) => { const r = indexedDB.open('vita-zap'); r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error); });
  const tx = db.transaction('contatos', 'readwrite');
  for (const [nome, , , ult, minha] of base) tx.objectStore('contatos').put({ chave: norm(nome), nome, rotuloData: null, ultimaConversa: iso(ult), revisarData: null, soNumero: false, pareceGrupo: false, temConversa: true, ultimaDeMim: minha, duplicado: false, varridoEm: new Date(agora).toISOString(), primeiraConversa: iso(ult + 30) });
  await new Promise((ok) => (tx.oncomplete = ok));
  db.close();
});
await p.reload();
await p.waitForSelector('.app');
await p.waitForTimeout(1800);

const medir = async (nome) => {
  const m = await p.evaluate(() => {
    const visivel = (el) => { const r = el.getBoundingClientRect(); return r.width > 0 && r.height > 0 && r.top < innerHeight && r.bottom > 0; };
    let palavras = 0;
    const w = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    // Só conta a palavra que aparece de fato: dentro da janela e não cortada por um pai com o resto escondido.
    const cortada = (r, el) => {
      for (let e = el; e; e = e.parentElement) if (getComputedStyle(e).overflowY === 'hidden') { const c = e.getBoundingClientRect(); if (r.top + r.height / 2 > c.bottom || r.left > c.right || c.width <= 1) return true; }
      return false;
    };
    const faixa = document.createRange();
    while (w.nextNode()) {
      const no = w.currentNode;
      if (!no.parentElement || !visivel(no.parentElement) || !no.parentElement.checkVisibility()) continue;
      for (const m of no.textContent.matchAll(/\S+/g)) {
        faixa.setStart(no, m.index);
        faixa.setEnd(no, m.index + m[0].length);
        const r = faixa.getBoundingClientRect();
        if (r.width > 0 && r.top < innerHeight && r.bottom > 0 && !cortada(r, no.parentElement)) palavras += 1;
      }
    }
    return { palavras, botoes: [...document.querySelectorAll('button')].filter(visivel).length, altura: document.documentElement.scrollHeight, estouro: document.documentElement.scrollWidth - innerWidth };
  });
  console.log(`${nome.padEnd(14)} palavras ${String(m.palavras).padStart(4)}  botões ${String(m.botoes).padStart(3)}  altura ${String(m.altura).padStart(5)}  estouro ${m.estouro}`);
  if (m.estouro > 0) erros.push(`${nome}: rola ${m.estouro}px para o lado`);
  await p.screenshot({ path: join(SAIDA, `${nome}.png`), fullPage: true });
};

const { irPara, ABAS } = await import('./navegar.mjs');
for (const aba of ABAS) {
  await irPara(p, aba);
  await p.waitForTimeout(500);
  await medir(aba);
}
// Uso de verdade: a fila "Agora", desfazer, texto recolhido, "?" e os grupos da aba Dados.
if (!process.env.SO_MEDIR) {
  const confere = (ok, oque) => { if (!ok) erros.push(oque); };
  const nome = () => p.locator('.agora-nome').innerText();
  const selo = () => p.locator('.area-selo').innerText();
  await irPara(p, 'hoje');
  const primeiro = await nome();
  const vencidos = Number(await selo());
  await p.locator('.agora-acoes button', { hasText: 'Pular' }).click();
  confere((await nome()) !== primeiro, 'Pular não trocou de cliente');
  const segundo = await nome();
  await p.locator('.agora-acoes button', { hasText: 'Concluir' }).click();
  await p.locator('.agora-recado', { hasText: 'Concluído' }).waitFor({ timeout: 5000 });
  confere(Number(await selo()) === vencidos - 1, 'Concluir não baixou o número de vencidos');
  confere((await nome()) !== segundo, 'Concluir não passou ao próximo');
  await p.locator('.agora-recado button').click();
  await p.waitForFunction((n) => document.querySelector('.area-selo')?.textContent === String(n), vencidos, { timeout: 5000 }).catch(() => erros.push('Desfazer não devolveu o lembrete'));
  await irPara(p, 'varredura');
  const ajuda = p.locator('main p.ajuda:visible').first();
  const antes = (await ajuda.boundingBox()).height;
  await ajuda.click();
  confere((await ajuda.boundingBox()).height > antes, 'clicar no texto não abriu a explicação');
  await p.locator('.topo-ajuda').click();
  confere(await p.locator('.app.explicado').count() === 1, 'o "?" não abriu as explicações');
  await p.locator('.topo-ajuda').click();
  await irPara(p, 'dados');
  await p.locator('#dados-politica > summary').click();
  confere(await p.getByRole('button', { name: 'Salvar política' }).isVisible(), 'o grupo Limites de envio não abriu');
}
console.log(erros.length ? `FALHOU\n${erros.join('\n')}` : 'E2E TELAS: OK');
await ctx.close();
process.exit(erros.length ? 1 : 0);
