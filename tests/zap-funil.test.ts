import { beforeEach, describe, expect, it, vi } from 'vitest';

// Funil do Vita Zap (02/12/2026). Lógica pura + fiação do router com banco mockado. Dados fictícios.
const m = vi.hoisted(() => {
  process.env.JWT_SECRET = 'teste-jwt-secret-apenas-para-vitest-0123456789';
  return {
    leituras: [] as unknown[][], // resultado de cada consulta aguardada, na ordem
    retornos: [] as unknown[][], // resultado de cada .returning()
    inserts: [] as unknown[],
    updates: [] as unknown[],
    limites: [] as number[],
  };
});
vi.mock('../server/db', () => {
  const q: Record<string, unknown> = {
    select: () => q,
    from: () => q,
    leftJoin: () => q,
    where: () => q,
    orderBy: () => q,
    limit: (n: number) => (m.limites.push(n), q),
    insert: () => q,
    update: () => q,
    values: (v: unknown) => (m.inserts.push(v), q),
    set: (v: unknown) => (m.updates.push(v), q),
    onConflictDoNothing: () => q,
    returning: () => Promise.resolve(m.retornos.shift() ?? []),
    then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(m.leituras.shift() ?? []).then(ok, ko),
  };
  return { db: q, sql: vi.fn() };
});

import { zapFunilRouter } from '../server/routers/zapFunil';
import { readFileSync } from 'node:fs';
import {
  destinoAtivo, ehStaffFunil, filtrarVisiveis, cortarLista, LIMITE_LISTA_FUNIL, LIMITE_LOTE_FUNIL, motivoJaAcompanhado,
  planejarSalvar, podeAlterarLinha, podeVerLinha, validarTransferencia, type LinhaFunil, type ItemSalvar,
} from '../server/lib/zapFunil';

const H1 = 'a'.repeat(32);
const H2 = 'b'.repeat(32);
const AGORA = new Date('2026-12-02T12:00:00Z');
const chamador = (role = 'user', id = 7) => zapFunilRouter.createCaller({ user: { id, email: 'a@b.c', name: 'Ana', role, mustChangePassword: false }, req: { headers: {} }, res: {} } as never);
const nomeDe = (id: number) => ({ 7: 'Ana', 8: 'Beto', 1: 'Chefe' } as Record<number, string>)[id] ?? null;
const linha = (o: Partial<LinhaFunil> = {}): LinhaFunil => ({ id: 10, chave: '551188887777', telefone: '551188887777', nomeHash: H1, nome: 'Cliente Teste', fase: 'novo', faseDesde: new Date('2026-11-01T00:00:00Z'), responsavelUserId: 7, ...o });
const item = (o: Partial<ItemSalvar> = {}): ItemSalvar => ({ telefone: '(11) 98888-7777', nomeHash: H1, fase: 'orcamento', ...o });

beforeEach(() => { m.leituras = []; m.retornos = []; m.inserts = []; m.updates = []; m.limites = []; });

describe('zapFunil: lógica pura', () => {
  it('staff é admin e gerente; atendente só vê/altera o que é dele ou está livre', () => {
    expect(ehStaffFunil('admin')).toBe(true);
    expect(ehStaffFunil('manager')).toBe(true);
    expect(ehStaffFunil('user')).toBe(false);
    const a = { id: 7, papel: 'user' };
    expect(podeVerLinha(a, { responsavelUserId: 7 })).toBe(true);
    expect(podeVerLinha(a, { responsavelUserId: 8 })).toBe(false);
    expect(podeVerLinha({ id: 1, papel: 'manager' }, { responsavelUserId: 8 })).toBe(true);
    expect(podeAlterarLinha(a, { fase: 'novo', responsavelUserId: 8 })).toBe(false);
    expect(podeAlterarLinha(a, { fase: null, responsavelUserId: 8 })).toBe(true);
    expect(filtrarVisiveis(a, [{ responsavelUserId: 7 }, { responsavelUserId: 8 }])).toHaveLength(1);
  });

  it('contato novo: atendente vira responsável e entra no histórico; telefone normalizado como no opt-out', () => {
    const p = planejarSalvar([item({ fase: 'novo' })], [], { id: 7, papel: 'user' }, nomeDe, AGORA);
    expect(p.inserir).toHaveLength(1);
    expect(p.inserir[0]).toMatchObject({ chave: '551188887777', telefone: '551188887777', responsavelUserId: 7, fase: 'novo' });
    expect(p.resultados[0]).toMatchObject({ status: 'ok', responsavelUserId: 7, responsavelNome: 'Ana' });
    expect(p.historico[0]).toMatchObject({ tipo: 'fase', faseDe: null, fasePara: 'novo' });
  });

  it('sem telefone: chave n:<hash>', () => {
    const p = planejarSalvar([{ nomeHash: H2, fase: 'novo' }], [], { id: 7, papel: 'user' }, nomeDe, AGORA);
    expect(p.inserir[0].chave).toBe(`n:${H2}`);
  });

  it('conflito: atendente é recusado com o nome do dono e nada muda; staff altera a fase e o dono continua', () => {
    const r = planejarSalvar([item()], [linha({ responsavelUserId: 8 })], { id: 7, papel: 'user' }, nomeDe, AGORA);
    expect(r.resultados[0]).toMatchObject({ status: 'recusado', motivo: 'já é acompanhado por Beto', responsavelUserId: 8 });
    expect(r.atualizar).toHaveLength(0);
    expect(r.historico).toHaveLength(0);
    const s = planejarSalvar([item()], [linha({ responsavelUserId: 8 })], { id: 1, papel: 'admin' }, nomeDe, AGORA);
    expect(s.resultados[0].status).toBe('ok');
    expect(s.atualizar[0]).toMatchObject({ fase: 'orcamento', responsavelUserId: 8 });
    expect(motivoJaAcompanhado(null)).toBe('já é acompanhado por outro atendente');
  });

  it('mesma fase do mesmo dono não escreve nada; troca de fase atualiza e registra de/para', () => {
    expect(planejarSalvar([item({ fase: 'novo' })], [linha()], { id: 7, papel: 'user' }, nomeDe, AGORA).atualizar).toHaveLength(0);
    const p = planejarSalvar([item({ fase: 'fechado' })], [linha()], { id: 7, papel: 'user' }, nomeDe, AGORA);
    expect(p.atualizar[0].fase).toBe('fechado');
    expect(p.historico[0]).toMatchObject({ faseDe: 'novo', fasePara: 'fechado' });
  });

  it('fase null tira do funil (linha fica); contato fora do funil está livre e vira de quem marca', () => {
    const sai = planejarSalvar([item({ fase: null })], [linha()], { id: 7, papel: 'user' }, nomeDe, AGORA);
    expect(sai.atualizar[0]).toMatchObject({ fase: null, responsavelUserId: 7 });
    const livre = linha({ fase: null, responsavelUserId: 7 });
    const volta = planejarSalvar([item({ fase: 'novo' })], [livre], { id: 8, papel: 'user' }, nomeDe, AGORA);
    expect(volta.atualizar[0]).toMatchObject({ fase: 'novo', responsavelUserId: 8 });
    expect(planejarSalvar([item({ fase: null })], [], { id: 7, papel: 'user' }, nomeDe, AGORA).inserir).toHaveLength(0);
  });

  it('atendente não remove contato de outro; mesmo contato duas vezes no lote vale em ordem', () => {
    expect(planejarSalvar([item({ fase: null })], [linha({ responsavelUserId: 8 })], { id: 7, papel: 'user' }, nomeDe, AGORA).resultados[0].status).toBe('recusado');
    const p = planejarSalvar([item({ fase: 'novo' }), item({ fase: 'negociando' })], [], { id: 7, papel: 'user' }, nomeDe, AGORA);
    expect(p.inserir).toHaveLength(1);
    expect(p.inserir[0].fase).toBe('negociando');
    expect(p.historico).toHaveLength(2);
  });

  it('faseDesde no futuro vira agora; no passado vale', () => {
    const fut = planejarSalvar([item({ faseDesde: new Date('2027-01-01T00:00:00Z') })], [], { id: 7, papel: 'user' }, nomeDe, AGORA);
    expect(fut.inserir[0].faseDesde).toEqual(AGORA);
    const pas = planejarSalvar([item({ faseDesde: new Date('2026-10-01T00:00:00Z') })], [], { id: 7, papel: 'user' }, nomeDe, AGORA);
    expect(pas.inserir[0].faseDesde).toEqual(new Date('2026-10-01T00:00:00Z'));
  });

  it('transferência: só dono ou staff, contato precisa estar no funil, destino ativo', () => {
    expect(validarTransferencia({ id: 7, papel: 'user' }, linha(), 8)).toBeNull();
    expect(validarTransferencia({ id: 8, papel: 'user' }, linha(), 1)).toBe('sem_permissao');
    expect(validarTransferencia({ id: 1, papel: 'admin' }, linha({ responsavelUserId: 8 }), 7)).toBeNull();
    expect(validarTransferencia({ id: 7, papel: 'user' }, undefined, 8)).toBe('nao_encontrado');
    expect(validarTransferencia({ id: 7, papel: 'user' }, linha({ fase: null }), 8)).toBe('nao_encontrado');
    expect(validarTransferencia({ id: 7, papel: 'user' }, linha(), 7)).toBe('mesmo_responsavel');
    expect(destinoAtivo({ role: 'user', sellerStatus: 'active' })).toBe(true);
    expect(destinoAtivo({ role: 'user', sellerStatus: 'inactive' })).toBe(false);
    expect(destinoAtivo({ role: 'user', sellerStatus: null })).toBe(false);
    expect(destinoAtivo({ role: 'manager', sellerStatus: null })).toBe(true);
    expect(destinoAtivo(undefined)).toBe(false);
  });

  it('cortarLista marca o corte', () => {
    expect(cortarLista(Array.from({ length: LIMITE_LISTA_FUNIL + 1 }, (_, i) => i))).toMatchObject({ truncado: true });
    expect(cortarLista([1, 2]).truncado).toBe(false);
  });
});

describe('zapFunil: router', () => {
  it('está registrado em appRouter e exige login', async () => {
    const indice = readFileSync('server/routers/index.ts', 'utf8');
    expect(indice).toContain("import { zapFunilRouter } from './zapFunil'");
    expect(indice).toMatch(/zapFunil:\s*zapFunilRouter/);
    expect(Object.keys(zapFunilRouter._def.procedures).sort()).toEqual(['atendentes', 'historico', 'listar', 'salvar', 'transferir']);
    const anon = zapFunilRouter.createCaller({ user: null, req: { headers: {} }, res: {} } as never);
    await expect(anon.listar()).rejects.toMatchObject({ code: 'UNAUTHORIZED' });
  });

  it('listar: pede limite+1, devolve nome do responsável e flag de corte', async () => {
    const rows = Array.from({ length: LIMITE_LISTA_FUNIL + 1 }, (_, i) => ({ ...linha({ id: i + 1 }), atualizadoEm: AGORA }));
    m.leituras = [rows, [{ id: 7, name: 'Ana' }]];
    const r = await chamador().listar();
    expect(m.limites[0]).toBe(LIMITE_LISTA_FUNIL + 1);
    expect(r.truncado).toBe(true);
    expect(r.itens).toHaveLength(LIMITE_LISTA_FUNIL);
    expect(r.itens[0]).toMatchObject({ responsavelNome: 'Ana', meu: true, fase: 'novo' });
  });

  it('salvar: insere contato novo e grava histórico; resposta por item', async () => {
    m.leituras = [[], [{ id: 7, name: 'Ana' }]];
    m.retornos = [[{ id: 55, chave: '551188887777' }]];
    const r = await chamador().salvar({ itens: [{ telefone: '11 98888-7777', nomeHash: H1, nome: 'Cliente Teste', fase: 'novo' }] });
    expect(r.itens[0]).toMatchObject({ i: 0, status: 'ok', responsavelNome: 'Ana' });
    expect(r.gravados).toBe(1);
    expect(m.inserts).toHaveLength(2); // zap_funil + histórico
    expect((m.inserts[1] as Array<{ funilId: number; tipo: string }>)[0]).toMatchObject({ funilId: 55, tipo: 'fase' });
  });

  it('salvar: atendente recusado quando o contato é de outro e nada é gravado', async () => {
    m.leituras = [[linha({ responsavelUserId: 8 })], [{ id: 7, name: 'Ana' }, { id: 8, name: 'Beto' }]];
    const r = await chamador().salvar({ itens: [{ telefone: '11 98888-7777', nomeHash: H1, fase: 'fechado' }] });
    expect(r.itens[0]).toMatchObject({ status: 'recusado', motivo: 'já é acompanhado por Beto' });
    expect(m.inserts).toHaveLength(0);
    expect(m.updates).toHaveLength(0);
  });

  it('salvar: corrida no UPDATE (0 linhas) vira recusado e não grava histórico', async () => {
    m.leituras = [[linha()], [{ id: 7, name: 'Ana' }]];
    m.retornos = [[]];
    const r = await chamador().salvar({ itens: [{ telefone: '11 98888-7777', nomeHash: H1, fase: 'fechado' }] });
    expect(r.itens[0].status).toBe('recusado');
    expect(r.gravados).toBe(0);
    expect(m.inserts).toHaveLength(0);
  });

  it('salvar: validação zod (fase inválida, lote vazio, lote grande, campo extra, hash ruim)', async () => {
    const c = chamador();
    const base = { telefone: '11988887777', nomeHash: H1, fase: 'novo' as const };
    await expect(c.salvar({ itens: [] })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(c.salvar({ itens: Array.from({ length: LIMITE_LOTE_FUNIL + 1 }, () => base) })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(c.salvar({ itens: [{ ...base, fase: 'ganho' as never }] })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(c.salvar({ itens: [{ ...base, valor: 10 } as never] })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(c.salvar({ itens: [{ ...base, nomeHash: 'xyz' }] })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('transferir: dono transfere para atendente ativo e grava histórico; terceiro leva FORBIDDEN', async () => {
    m.leituras = [[linha()], [{ role: 'user', sellerStatus: 'active' }], [], [{ id: 8, name: 'Beto' }]]; // [] = INSERT do histórico (aguardado)
    m.retornos = [[{ id: 10 }]];
    const r = await chamador().transferir({ telefone: '11 98888-7777', nomeHash: H1, paraUserId: 8, obs: 'cliente de outra região' });
    expect(r).toMatchObject({ ok: true, responsavelUserId: 8, responsavelNome: 'Beto' });
    expect((m.inserts[0] as { tipo: string }).tipo).toBe('transferencia');
    m.leituras = [[linha({ responsavelUserId: 8 })]];
    await expect(chamador().transferir({ telefone: '11 98888-7777', nomeHash: H1, paraUserId: 1 })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });

  it('transferir: destino inativo, contato inexistente, obs grande', async () => {
    m.leituras = [[linha()], [{ role: 'user', sellerStatus: 'inactive' }]];
    await expect(chamador().transferir({ telefone: '11 98888-7777', nomeHash: H1, paraUserId: 8 })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    m.leituras = [[]];
    await expect(chamador().transferir({ nomeHash: H2, paraUserId: 8 })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    await expect(chamador().transferir({ nomeHash: H1, paraUserId: 8, obs: 'x'.repeat(201) })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });

  it('historico: atendente só vê o do contato dele; staff vê todos', async () => {
    m.leituras = [[linha({ responsavelUserId: 8 })]];
    expect((await chamador().historico({ telefone: '11 98888-7777', nomeHash: H1 })).itens).toEqual([]);
    m.leituras = [[linha({ responsavelUserId: 8 })], [{ tipo: 'fase', faseDe: null, fasePara: 'novo', deUserId: null, paraUserId: 8, obs: null, autorUserId: 8, quando: AGORA }], [{ id: 8, name: 'Beto' }]];
    const r = await chamador('manager', 1).historico({ telefone: '11 98888-7777', nomeHash: H1 });
    expect(r.itens[0]).toMatchObject({ tipo: 'fase', fasePara: 'novo', autorNome: 'Beto' });
  });

  it('atendentes: lista mínima id/nome', async () => {
    m.leituras = [[{ id: 7, nome: 'Ana' }, { id: 8, nome: 'Beto' }]];
    expect((await chamador().atendentes()).itens).toEqual([{ id: 7, nome: 'Ana' }, { id: 8, nome: 'Beto' }]);
  });
});
