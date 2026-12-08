import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';

// Base de transportadoras e motoristas (contrato 0786, 08/12/2026). Lógica pura + fiação do router com banco mockado. Dados fictícios.
const m = vi.hoisted(() => {
  process.env.JWT_SECRET = 'teste-jwt-secret-apenas-para-vitest-0123456789';
  return { fila: [] as unknown[][], inserts: [] as unknown[], updates: [] as unknown[], wheres: [] as unknown[], deletes: 0 };
});
vi.mock('../server/db', () => {
  const q: Record<string, unknown> = {
    select: () => q,
    from: () => q,
    leftJoin: () => q,
    where: (w: unknown) => (m.wheres.push(w), q),
    orderBy: () => q,
    groupBy: () => q,
    limit: () => q,
    offset: () => q,
    insert: () => q,
    values: (v: unknown) => (m.inserts.push(v), q),
    onConflictDoNothing: () => q,
    returning: () => q,
    update: () => q,
    set: (v: unknown) => (m.updates.push(v), q),
    delete: () => ((m.deletes += 1), q),
    then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(m.fila.shift() ?? []).then(ok, ko),
  };
  return { db: q, sql: vi.fn() };
});

import { zapTransporteRouter } from '../server/routers/zapTransporte';
import {
  editarTransporteInput, exportarTransporteInput, listarTransporteInput, montarCsvTransporte, planejarSincronia, podeEditarTransporte, regiaoDaUf,
  REGIOES_UF, sincronizarTransporteInput, telefoneParaWhatsappTransporte, TODAS_UFS, ufsDaRegiao, type ItemSincronizar, type LinhaTransporte,
} from '../server/lib/zapTransporte';

const chamador = (role = 'user', id = 7) => zapTransporteRouter.createCaller({ user: { id, email: 'a@b.c', name: 'Ana', role, mustChangePassword: false }, req: { headers: {} }, res: {} } as never);
const sqlDe = (x: unknown) => { const q = new PgDialect().sqlToQuery(x as never); return `${q.sql} ${JSON.stringify(q.params)}`; };
const item = (o: Partial<ItemSincronizar> = {}): ItemSincronizar => ({ nomeHash: 'h1', telefone: '5579999990001', nome: 'JULIANO MOTORISTA ARACAJU SE', tipo: 'motorista', regioes: ['SE'], origem: 'nome', ...o });
const linha = (o: Partial<LinhaTransporte> = {}): LinhaTransporte => ({
  id: 1, nomeHash: 'h1', telefone: '557999990001', nome: 'Juliano', nomeLimpo: 'Juliano', tipo: 'motorista', cidade: 'Aracaju', uf: 'SE', regioes: ['SE'], notas: null, origem: 'nome', editadoNoCrmEm: null, ...o,
});
const linhaListar = (o: Record<string, unknown> = {}) => ({ id: 1, nome: 'Juliano Motorista', nomeLimpo: 'Juliano', telefone: '557999990001', tipo: 'motorista', cidade: 'Aracaju', uf: 'SE', regioes: ['SE'], notas: null, origem: 'nome', criadoPor: 7, criadoPorNome: 'Ana', atualizadoEm: new Date(), ...o });

beforeEach(() => { m.fila.length = 0; m.inserts.length = 0; m.updates.length = 0; m.wheres.length = 0; m.deletes = 0; });

describe('regiões', () => {
  it('27 UFs, cada uma em uma região só', () => {
    expect(TODAS_UFS).toHaveLength(27);
    expect(new Set(TODAS_UFS).size).toBe(27);
    expect(ufsDaRegiao('NE')).toEqual(REGIOES_UF.NE);
    expect(regiaoDaUf('SE')).toBe('NE'); // Sergipe é Nordeste; "SE" também é a sigla da região Sudeste
    expect(regiaoDaUf('SP')).toBe('SE');
    expect(regiaoDaUf('XX')).toBeNull();
  });
});

describe('contrato de entrada', () => {
  it('sincronizar aceita o contrato e é estrito', () => {
    expect(sincronizarTransporteInput.safeParse({ itens: [item()] }).success).toBe(true);
    expect(sincronizarTransporteInput.safeParse({ itens: [item()], x: 1 }).success).toBe(false);
    expect(sincronizarTransporteInput.safeParse({ itens: [{ ...item(), mensagem: 'oi' }] }).success).toBe(false);
  });
  it('limites: 1..200 itens, telefone 10..15 dígitos, UF válida e maiúscula, até 27 regiões, notas até 2000', () => {
    expect(sincronizarTransporteInput.safeParse({ itens: [] }).success).toBe(false);
    expect(sincronizarTransporteInput.safeParse({ itens: Array.from({ length: 201 }, (_, i) => item({ nomeHash: `h${i}` })) }).success).toBe(false);
    expect(sincronizarTransporteInput.safeParse({ itens: Array.from({ length: 200 }, (_, i) => item({ nomeHash: `h${i}` })) }).success).toBe(true);
    for (const telefone of ['123', '(79) 99999-0001', '1'.repeat(16)]) expect(sincronizarTransporteInput.safeParse({ itens: [item({ telefone })] }).success).toBe(false);
    for (const uf of ['XX', 'se', 'SEE']) expect(sincronizarTransporteInput.safeParse({ itens: [item({ uf })] }).success).toBe(false);
    expect(sincronizarTransporteInput.safeParse({ itens: [item({ regioes: ['SE', 'ZZ'] })] }).success).toBe(false);
    expect(sincronizarTransporteInput.safeParse({ itens: [item({ regioes: [...TODAS_UFS] })] }).success).toBe(true);
    expect(sincronizarTransporteInput.safeParse({ itens: [item({ regioes: [...TODAS_UFS, 'SP'] })] }).success).toBe(false);
    expect(sincronizarTransporteInput.safeParse({ itens: [item({ notas: 'x'.repeat(2001) })] }).success).toBe(false);
    expect(sincronizarTransporteInput.safeParse({ itens: [item({ nome: '' })] }).success).toBe(false);
    expect(sincronizarTransporteInput.safeParse({ itens: [item({ nomeHash: 'h'.repeat(129) })] }).success).toBe(false);
    expect(sincronizarTransporteInput.safeParse({ itens: [item({ tipo: 'cliente' as never })] }).success).toBe(false);
    expect(sincronizarTransporteInput.safeParse({ itens: [item({ origem: 'ia' as never })] }).success).toBe(false);
  });
  it('listar: limite 1..100, região só N/NE/CO/SE/S, UF válida, busca até 80, estrito', () => {
    expect(listarTransporteInput.safeParse({ limite: 100, regiao: 'NE', interesse: 'SP', uf: 'BA', busca: 'x' }).success).toBe(true);
    expect(listarTransporteInput.safeParse({ limite: 101 }).success).toBe(false);
    expect(listarTransporteInput.safeParse({ limite: 0 }).success).toBe(false);
    expect(listarTransporteInput.safeParse({ regiao: 'NO' }).success).toBe(false);
    expect(listarTransporteInput.safeParse({ uf: 'ZZ' }).success).toBe(false);
    expect(listarTransporteInput.safeParse({ interesse: 'ZZ' }).success).toBe(false);
    expect(listarTransporteInput.safeParse({ busca: 'x'.repeat(81) }).success).toBe(false);
    expect(listarTransporteInput.safeParse({ outro: 1 }).success).toBe(false);
    expect(exportarTransporteInput.safeParse(undefined).success).toBe(true);
  });
  it('editar: estrito, id positivo, UF válida', () => {
    expect(editarTransporteInput.safeParse({ id: 1, regioes: ['SP', 'RJ'], notas: 'ok' }).success).toBe(true);
    expect(editarTransporteInput.safeParse({ id: 0 }).success).toBe(false);
    expect(editarTransporteInput.safeParse({ id: 1, telefone: '5579999990001' }).success).toBe(false);
    expect(editarTransporteInput.safeParse({ id: 1, uf: 'ZZ' }).success).toBe(false);
  });
});

describe('planejarSincronia (upsert, nunca apaga)', () => {
  it('registro novo vira inserção, com telefone canônico', () => {
    const p = planejarSincronia([item()], []);
    expect(p.atualizar).toHaveLength(0);
    expect(p.inserir).toHaveLength(1);
    expect(p.inserir[0]).toMatchObject({ telefone: '557999990001', tipo: 'motorista', regioes: ['SE'], origem: 'nome' });
  });
  it('casa por telefone e por hash do nome (sem telefone)', () => {
    expect(planejarSincronia([item()], [linha()]).atualizar).toHaveLength(1);
    const semTel = planejarSincronia([item({ telefone: undefined })], [linha({ telefone: null })]);
    expect(semTel.atualizar).toHaveLength(1);
    expect(semTel.inserir).toHaveLength(0);
  });
  it('mesmo nome com telefones diferentes são pessoas diferentes', () => {
    const p = planejarSincronia([item({ telefone: '5579988880002' })], [linha()]);
    expect(p.inserir).toHaveLength(1);
    expect(p.atualizar).toHaveLength(0);
  });
  it('reenvio idempotente: não duplica nem no lote nem no segundo envio', () => {
    expect(planejarSincronia([item(), item()], []).inserir).toHaveLength(1);
    const segundo = planejarSincronia([item()], [linha()]);
    expect(segundo.inserir).toHaveLength(0);
    expect(segundo.atualizar).toHaveLength(1);
  });
  it('nunca dá a um registro um telefone que já é de OUTRO registro (o índice único recusaria o lote inteiro)', () => {
    const existentes = [linha({ id: 1, nomeHash: 'h-juliano', telefone: null }), linha({ id: 2, nomeHash: 'h-outro', telefone: '557999990001' })];
    const p = planejarSincronia([item({ nomeHash: 'h-juliano', telefone: '5579999990001' })], existentes);
    const comTelefone = p.atualizar.filter((a) => a.mudanca.telefone === '557999990001');
    expect(comTelefone.every((a) => a.id === 2)).toBe(true);
    expect(p.inserir.filter((n) => n.telefone === '557999990001')).toHaveLength(0);
  });
  it('regiões vazias não apagam as já gravadas; preenchidas atualizam', () => {
    expect(planejarSincronia([item({ regioes: [] })], [linha({ regioes: ['SP'] })]).atualizar[0].mudanca.regioes).toBeUndefined();
    expect(planejarSincronia([item({ regioes: ['BA', 'SE'] })], [linha()]).atualizar[0].mudanca.regioes).toEqual(['BA', 'SE']);
  });
  it('depois de editado no CRM, a extensão não sobrescreve regiões nem notas', () => {
    const p = planejarSincronia([item({ regioes: ['AM'], notas: 'da extensão', cidade: 'Maceió' })], [linha({ editadoNoCrmEm: new Date() })]);
    const mud = p.atualizar[0].mudanca;
    expect(mud.regioes).toBeUndefined();
    expect(mud.notas).toBeUndefined();
    expect(mud.cidade).toBe('Maceió'); // os demais campos continuam atualizando
  });
  it('detecção pelo nome não desfaz o que o atendente marcou à mão', () => {
    const mud = planejarSincronia([item({ tipo: 'transportadora', origem: 'nome' })], [linha({ origem: 'manual' })]).atualizar[0].mudanca;
    expect(mud.tipo).toBeUndefined();
    const mud2 = planejarSincronia([item({ tipo: 'transportadora', origem: 'manual' })], [linha({ origem: 'nome' })]).atualizar[0].mudanca;
    expect(mud2.tipo).toBe('transportadora');
  });
  it('registro achado só pelo nome ganha o telefone que passou a ser conhecido', () => {
    expect(planejarSincronia([item()], [linha({ telefone: null })]).atualizar[0].mudanca.telefone).toBe('557999990001');
  });
  it('lista de regiões vem sem repetição', () => {
    expect(planejarSincronia([item({ regioes: ['SP', 'SP', 'BA'] })], []).inserir[0].regioes).toEqual(['BA', 'SP']);
  });
});

describe('permissão de edição e telefone', () => {
  it('staff ou quem criou', () => {
    expect(podeEditarTransporte({ id: 1, papel: 'admin' }, 9)).toBe(true);
    expect(podeEditarTransporte({ id: 1, papel: 'manager' }, null)).toBe(true);
    expect(podeEditarTransporte({ id: 7, papel: 'user' }, 7)).toBe(true);
    expect(podeEditarTransporte({ id: 7, papel: 'user' }, 8)).toBe(false);
    expect(podeEditarTransporte({ id: 7, papel: 'user' }, null)).toBe(false);
  });
  it('número do WhatsApp recebe o 9 de volta', () => {
    expect(telefoneParaWhatsappTransporte('557999990001')).toBe('5579999990001');
    expect(telefoneParaWhatsappTransporte(null)).toBeNull();
  });
});

describe('zapTransporte.listar (todo usuário logado)', () => {
  it('atendente lista a base inteira, com contagem por UF e flag podeEditar', async () => {
    m.fila.push([linhaListar(), linhaListar({ id: 2, criadoPor: 99, criadoPorNome: 'Beto', telefone: null })], [{ n: 2 }], [{ uf: 'SE', n: 2 }]);
    const r = await chamador('user', 7).listar({});
    expect(r.total).toBe(2);
    expect(r.contagemPorUf).toEqual({ SE: 2 });
    expect(r.itens.map((i) => i.podeEditar)).toEqual([true, false]);
    expect(r.itens[0].telefoneWhatsapp).toBe('5579999990001');
    expect(r.itens[1].telefoneWhatsapp).toBeNull();
    expect(r.proximo).toBeNull();
  });
  it('paginação: proximo aponta para a posição seguinte quando há mais', async () => {
    m.fila.push([linhaListar({ id: 1 }), linhaListar({ id: 2 }), linhaListar({ id: 3 })], [{ n: 3 }], []);
    const r = await chamador('user').listar({ limite: 2, cursor: 10 });
    expect(r.itens).toHaveLength(2);
    expect(r.proximo).toBe(12);
  });
  it('filtros viram SQL: tipo, UF, região, interesse e busca', async () => {
    m.fila.push([], [{ n: 0 }], []);
    await chamador('user').listar({ tipo: 'motorista', uf: 'BA', regiao: 'NE', interesse: 'SP', busca: 'Jul' });
    const dados = sqlDe(m.wheres[0]);
    expect(dados).toContain('"tipo"');
    expect(dados).toContain('"uf"');
    expect(dados).toContain('"BA"');
    expect(dados).toContain('@>');
    expect(dados).toContain('"SP"');
    expect(dados).toContain('%Jul%');
    for (const u of REGIOES_UF.NE) expect(dados).toContain(`"${u}"`); // região NE inteira
  });
  it('as contagens por UF ignoram o filtro de UF/região (os chips continuam clicáveis)', async () => {
    m.fila.push([], [{ n: 0 }], []);
    await chamador('user').listar({ uf: 'BA', regiao: 'NE', tipo: 'motorista' });
    const contagem = sqlDe(m.wheres[2]);
    expect(contagem).toContain('"tipo"');
    expect(contagem).not.toContain('"BA"');
  });
  it('exige login', async () => {
    const semLogin = zapTransporteRouter.createCaller({ user: null, req: { headers: {} }, res: {} } as never);
    await expect(semLogin.listar({})).rejects.toThrow();
  });
});

describe('zapTransporte.sincronizar', () => {
  it('insere novos com criadoPor da sessão e atualiza existentes; devolve contagens', async () => {
    m.fila.push([{ ...linha(), id: 5 }], [{ id: 10 }], []);
    const r = await chamador('user', 7).sincronizar({ itens: [item(), item({ nomeHash: 'h2', telefone: '5579988880002', nome: 'Rota Transportes' })] });
    expect(r).toEqual({ ok: true, criados: 1, atualizados: 1 });
    const inseridos = m.inserts[0] as Array<Record<string, unknown>>;
    expect(inseridos[0]).toMatchObject({ nomeHash: 'h2', criadoPor: 7 });
    expect(m.updates).toHaveLength(1);
  });
});

describe('zapTransporte.editar', () => {
  it('quem criou edita e grava editadoNoCrmEm', async () => {
    m.fila.push([{ id: 1, criadoPor: 7 }], []);
    await chamador('user', 7).editar({ id: 1, regioes: ['SP', 'BA'], notas: ' ok ' });
    const set = m.updates[0] as Record<string, unknown>;
    expect(set.regioes).toEqual(['BA', 'SP']);
    expect(set.notas).toBe('ok');
    expect(set.editadoNoCrmEm).toBeInstanceOf(Date);
  });
  it('outro atendente não edita; admin e gerente editam', async () => {
    m.fila.push([{ id: 1, criadoPor: 99 }]);
    await expect(chamador('user', 7).editar({ id: 1, notas: 'x' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    for (const papel of ['admin', 'manager']) {
      m.fila.push([{ id: 1, criadoPor: 99 }], []);
      await expect(chamador(papel, 1).editar({ id: 1, notas: 'x' })).resolves.toEqual({ ok: true });
    }
  });
  it('registro inexistente e edição vazia são recusados', async () => {
    m.fila.push([]);
    await expect(chamador('admin', 1).editar({ id: 1, notas: 'x' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
    m.fila.push([{ id: 1, criadoPor: 1 }]);
    await expect(chamador('admin', 1).editar({ id: 1 })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
  });
});

describe('zapTransporte.remover e exportarCsv: só staff', () => {
  it('atendente não remove nem exporta, mesmo sendo quem criou', async () => {
    await expect(chamador('user', 7).remover({ id: 1 })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    await expect(chamador('user', 7).exportarCsv({})).rejects.toMatchObject({ code: 'FORBIDDEN' });
    expect(m.deletes).toBe(0);
  });
  it('admin e gerente removem e exportam', async () => {
    for (const papel of ['admin', 'manager']) {
      m.fila.push([{ id: 1 }]);
      await expect(chamador(papel, 1).remover({ id: 1 })).resolves.toEqual({ ok: true });
    }
    m.fila.push([linhaListar({ nome: '=HYPERLINK("http://x")' })]);
    const r = await chamador('manager', 1).exportarCsv({ uf: 'SE' });
    expect(r.total).toBe(1);
    expect(r.csv.startsWith('﻿Nome;')).toBe(true);
    expect(r.csv).toContain("'=HYPERLINK"); // fórmula neutralizada
  });
  it('remover registro inexistente dá NOT_FOUND', async () => {
    m.fila.push([]);
    await expect(chamador('admin', 1).remover({ id: 42 })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });
});

describe('CSV', () => {
  it('BOM, ponto e vírgula, CRLF e escape de aspas', () => {
    const csv = montarCsvTransporte([['A;B', 'x "y"', null]]);
    expect(csv.startsWith('﻿')).toBe(true);
    expect(csv).toContain('"A;B";"x ""y""";');
    expect(csv.endsWith('\r\n')).toBe(true);
  });
});
