// Rotas /api/hermes/* (server/hermesRoutes.ts): segredo próprio, kill-switch, limites de corpo, validação, código-fonte.
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import express from 'express';
import type { AddressInfo } from 'node:net';
import type { Server } from 'node:http';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { HERMES_SCOPES } from '../shared/sales';
import { rotaMapeada, schemasNecessarios, SO_CRM } from '../server/lib/schemasNecessarios';

const raiz = join(__dirname, '..');
const SEGREDO = 'segredo-hermes-comercial-teste-123456';
let servidor: Server;
let base = '';
let schemasAguardados = 0;

async function chamar(metodo: string, caminho: string, opts: { auth?: string; corpo?: unknown; bruto?: string } = {}) {
  const r = await fetch(base + caminho, {
    method: metodo,
    headers: { 'content-type': 'application/json', ...(opts.auth ? { authorization: opts.auth } : {}) },
    body: opts.bruto ?? (opts.corpo !== undefined ? JSON.stringify(opts.corpo) : undefined),
  });
  return { status: r.status, json: await r.json().catch(() => null) as Record<string, unknown> | null };
}

beforeAll(async () => {
  process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://u:p@127.0.0.1:1/db';
  const { registerHermesRoutes } = await import('../server/hermesRoutes');
  const app = express();
  app.use(express.json({ limit: '4mb' }));
  registerHermesRoutes(app, { aguardarSchemas: async () => { schemasAguardados++; throw new Error('não deve chegar ao banco nestes testes'); } });
  servidor = app.listen(0);
  base = `http://127.0.0.1:${(servidor.address() as AddressInfo).port}`;
});
afterAll(() => { servidor?.close(); delete process.env.HERMES_COMERCIAL_SECRET; delete process.env.HERMES_COMERCIAL_DESLIGADO; });

const lead = { chat_id: 'c1', telefone: '84999990000' };

describe('segredo e kill-switch', () => {
  it('sem segredo ou segredo curto → 503 "escopo desativado", sem tocar o schema', async () => {
    delete process.env.HERMES_COMERCIAL_SECRET;
    expect((await chamar('POST', '/api/hermes/lead', { auth: `Bearer ${SEGREDO}`, corpo: lead })).status).toBe(503);
    process.env.HERMES_COMERCIAL_SECRET = 'curto';
    const r = await chamar('GET', '/api/hermes/tags', { auth: 'Bearer curto' });
    expect(r.status).toBe(503);
    expect(r.json).toEqual({ error: 'escopo desativado' });
    expect(schemasAguardados).toBe(0);
  });
  it('segredo errado ou ausente → 401; o segredo do Sales AI não abre', async () => {
    process.env.HERMES_COMERCIAL_SECRET = SEGREDO;
    process.env[HERMES_SCOPES.leitura] = 'segredo-do-sales-ai-leitura-999';
    expect((await chamar('POST', '/api/hermes/tarefa', { corpo: lead })).status).toBe(401);
    expect((await chamar('POST', '/api/hermes/tarefa', { auth: 'Bearer errado-errado-errado-1', corpo: lead })).status).toBe(401);
    expect((await chamar('GET', '/api/hermes/tags', { auth: `Bearer ${process.env[HERMES_SCOPES.leitura]}` })).status).toBe(401);
    expect(schemasAguardados).toBe(0);
    delete process.env[HERMES_SCOPES.leitura];
  });
  it('o segredo do Hermes comercial não abre as rotas do Sales AI (escopo isolado)', () => {
    const fonte = readFileSync(join(raiz, 'server/lib/sales/rotasPuro.ts'), 'utf8') + readFileSync(join(raiz, 'shared/sales.ts'), 'utf8');
    expect(fonte.includes('HERMES_COMERCIAL_SECRET')).toBe(false);
    expect(Object.values(HERMES_SCOPES)).not.toContain('HERMES_COMERCIAL_SECRET');
  });
  it('HERMES_COMERCIAL_DESLIGADO=1 → 503 mesmo com segredo certo', async () => {
    process.env.HERMES_COMERCIAL_SECRET = SEGREDO;
    process.env.HERMES_COMERCIAL_DESLIGADO = '1';
    const r = await chamar('POST', '/api/hermes/lead', { auth: `Bearer ${SEGREDO}`, corpo: lead });
    expect(r.status).toBe(503);
    delete process.env.HERMES_COMERCIAL_DESLIGADO;
    expect(schemasAguardados).toBe(0);
  });
});

describe('corpo', () => {
  it('maior que 4 KB → 413 (antes de autenticar ou tocar o banco)', async () => {
    process.env.HERMES_COMERCIAL_SECRET = SEGREDO;
    const r = await chamar('POST', '/api/hermes/interacao', { auth: `Bearer ${SEGREDO}`, corpo: { ...lead, resumo: 'x'.repeat(5000), categoria: 'a' } });
    expect(r.status).toBe(413);
    expect(schemasAguardados).toBe(0);
  });
});

describe('rotas F3/F4 (follow-up e vendas)', () => {
  const novas: [string, string, unknown][] = [
    ['GET', '/api/hermes/followups', undefined], ['POST', '/api/hermes/followups/1/resultado', { tentativa: 1, enviado: true }],
    ['GET', '/api/hermes/vendas/relatorio', undefined], ['POST', '/api/hermes/vendas/gerar-tarefas', {}],
    ['GET', '/api/hermes/atendentes', undefined], ['POST', '/api/hermes/atendente', { telefone: '5584999990000', atendente: 'Ana' }],
  ];
  it('sem segredo configurado → 503; segredo errado ou ausente → 401; kill-switch → 503; nada toca o schema', async () => {
    for (const [m, c, corpo] of novas) {
      delete process.env.HERMES_COMERCIAL_SECRET;
      expect((await chamar(m, c, { auth: `Bearer ${SEGREDO}`, corpo })).status).toBe(503);
      process.env.HERMES_COMERCIAL_SECRET = SEGREDO;
      expect((await chamar(m, c, { corpo })).status).toBe(401);
      expect((await chamar(m, c, { auth: 'Bearer errado-errado-errado-1', corpo })).status).toBe(401);
      process.env.HERMES_COMERCIAL_DESLIGADO = '1';
      expect((await chamar(m, c, { auth: `Bearer ${SEGREDO}`, corpo })).status).toBe(503);
      delete process.env.HERMES_COMERCIAL_DESLIGADO;
    }
    expect(schemasAguardados).toBe(0);
  });
  it('corpo > 4 KB nos POST → 413', async () => {
    process.env.HERMES_COMERCIAL_SECRET = SEGREDO;
    for (const c of ['/api/hermes/followups/1/resultado', '/api/hermes/vendas/gerar-tarefas', '/api/hermes/atendente']) {
      expect((await chamar('POST', c, { auth: `Bearer ${SEGREDO}`, corpo: { x: 'x'.repeat(5000) } })).status).toBe(413);
    }
  });
});
describe('código-fonte', () => {
  const fonte = readFileSync(join(raiz, 'server/hermesRoutes.ts'), 'utf8');
  const rotas = [...fonte.matchAll(/\bapp\.(get|post)\(\s*'([^']+)'([^\n]*)/g)].map((m) => ({ metodo: m[1].toUpperCase(), caminho: m[2], resto: m[3] }));
  it('as 11 rotas do contrato, todas com regra de schema do CRM', () => {
    expect(rotas.map((r) => `${r.metodo} ${r.caminho}`)).toEqual([
      'POST /api/hermes/lead', 'POST /api/hermes/tarefa', 'POST /api/hermes/interacao', 'GET /api/hermes/lead', 'GET /api/hermes/tags',
      'GET /api/hermes/atendentes', 'POST /api/hermes/atendente',
      'GET /api/hermes/followups', 'POST /api/hermes/followups/:id/resultado', 'GET /api/hermes/vendas/relatorio', 'POST /api/hermes/vendas/gerar-tarefas',
    ]);
    for (const r of rotas) {
      expect(rotaMapeada(r.caminho, r.metodo)).toBe(true);
      expect(schemasNecessarios({ caminho: r.caminho, metodo: r.metodo })).toEqual(SO_CRM);
    }
  });
  it('portão antes do handler; teto de corpo antes do portão nos POST; só o portão aguarda o schema', () => {
    for (const r of rotas) {
      const iPortao = r.resto.indexOf('portao');
      expect(iPortao).toBeGreaterThan(-1);
      expect(iPortao).toBeLessThan(r.resto.indexOf('handler('));
      if (r.metodo === 'POST') expect(r.resto.indexOf('corpo')).toBeLessThan(iPortao);
    }
    expect(fonte.split('aguardarSchemas(').length - 1).toBe(1);
    const i = fonte.indexOf('const portao');
    expect(fonte.indexOf('decidirAutenticacao(', i)).toBeLessThan(fonte.indexOf('deps.aguardarSchemas(req)', i));
  });
  it('a ponte não envia e-mail por conta própria nem usa "as any"', () => {
    const ops = readFileSync(join(raiz, 'server/lib/hermes/operacoes.ts'), 'utf8');
    expect(/\b(sendEmail|sendBatch)\s*\(/.test(ops + fonte)).toBe(false);
    expect(/\bas any\b/.test(ops + fonte)).toBe(false);
    // não marca o e-mail como confirmado
    expect(/email_confirmed\s*=\s*TRUE|emailConfirmed:\s*true/i.test(ops)).toBe(false);
  });
});
