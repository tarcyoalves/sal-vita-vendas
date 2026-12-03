import { beforeEach, describe, expect, it, vi } from 'vitest';
import { sql } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';

// Carteira do Vita Zap (03/12/2026). Lógica pura + fiação do router com banco mockado. Dados fictícios.
const m = vi.hoisted(() => {
  process.env.JWT_SECRET = 'teste-jwt-secret-apenas-para-vitest-0123456789';
  return {
    leituras: {} as Record<string, unknown[][]>, // por tabela: resultado de cada consulta aguardada, na ordem
    retornos: {} as Record<string, unknown[][]>, // por tabela: resultado de cada .returning()
    inserts: [] as unknown[],
    updates: [] as unknown[],
    wheres: [] as unknown[],
    limites: [] as number[],
  };
});
// Cada cadeia sabe de qual tabela vem: as respostas são enfileiradas POR TABELA, então a ordem entre consultas
// concorrentes (Promise.all) não importa.
vi.mock('../server/db', async () => {
  const { getTableName } = await import('drizzle-orm');
  const cadeia = (tabela = ''): Record<string, unknown> => {
    const q: Record<string, unknown> = {
      select: () => q,
      from: (t: never) => cadeia(getTableName(t)),
      leftJoin: () => q,
      where: (w: unknown) => (m.wheres.push(w), q),
      orderBy: () => q,
      offset: () => q,
      limit: (n: number) => (m.limites.push(n), q),
      insert: (t: never) => cadeia(getTableName(t)),
      update: (t: never) => cadeia(getTableName(t)),
      values: (v: unknown) => (m.inserts.push(v), q),
      set: (v: unknown) => (m.updates.push(v), q),
      onConflictDoNothing: () => q,
      returning: () => Promise.resolve(m.retornos[tabela]?.shift() ?? []),
      then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(m.leituras[tabela]?.shift() ?? []).then(ok, ko),
    };
    return q;
  };
  const raiz: Record<string, unknown> = { select: () => cadeia(), insert: (t: never) => cadeia(getTableName(t)), update: (t: never) => cadeia(getTableName(t)) };
  return { db: raiz, sql: vi.fn() };
});
vi.mock('../server/routers/tasks', () => ({
  userTaskFilter: vi.fn(async () => sql`FILTRO_DO_DONO`),
  meusLeadsFilter: vi.fn(async () => sql`FILTRO_MEUS`),
}));

import { zapCarteiraRouter } from '../server/routers/zapCarteira';
import { zapFunilRouter } from '../server/routers/zapFunil';
import { podeAlterarLinha, planejarSalvar, type LinhaFunil } from '../server/lib/zapFunil';
import {
  agregarComprasPorContato,
  aplicarEspelhoNasTags,
  celulaCsv,
  editarInput,
  etiquetaReservada,
  LIMITE_CARTEIRA,
  LIMITE_NOTA,
  LIMITE_NOTAS_POR_CONTATO,
  mesclarNotas,
  montarCsv,
  naCarteira,
  normalizarNomeEtiqueta,
  planejarEdicao,
  planejarSincronia,
  sincronizarInput,
  telefoneParaWhatsapp,
  type ContextoSincronia,
  type ItemSincronia,
  type LinhaCarteira,
  type Nota,
} from '../server/lib/zapCarteira';

const H1 = 'a'.repeat(32);
const H2 = 'b'.repeat(32);
const AGORA = new Date('2026-12-03T12:00:00Z');
const chamador = (role = 'user', id = 7, name = 'Ana') => zapCarteiraRouter.createCaller({ user: { id, email: 'a@b.c', name, role, mustChangePassword: false }, req: { headers: {} }, res: {} } as never);
const chamadorFunil = (role = 'user', id = 7) => zapFunilRouter.createCaller({ user: { id, email: 'a@b.c', name: 'Ana', role, mustChangePassword: false }, req: { headers: {} }, res: {} } as never);
const nomes: Record<number, string> = { 7: 'Ana', 8: 'Beto', 1: 'Chefe' };
const nomeDe = (id: number) => nomes[id] ?? null;
const CATALOGO = new Map<number, string>([[1, 'COMPRA SAL 30X1'], [2, 'Orçamento enviado'], [3, 'Email Confirmado']]);

const linha = (o: Partial<LinhaCarteira> = {}): LinhaCarteira => ({
  id: 10, chave: '551188887777', telefone: '551188887777', nomeHash: H1, nome: 'Cliente Teste', fase: null, faseDesde: new Date('2026-11-01T00:00:00Z'),
  responsavelUserId: 7, etiquetas: [1], notas: [], ultimaConversaEm: null, taskId: null, cidade: null, uf: null, ...o,
});
const item = (o: Partial<ItemSincronia> = {}): ItemSincronia => ({ telefone: '(11) 98888-7777', nomeHash: H1, etiquetas: [1], ...o });
const ctx = (o: Partial<ContextoSincronia> = {}): ContextoSincronia => ({
  ator: { id: 7, papel: 'user' }, atorNome: 'Ana', catalogo: CATALOGO, tarefas: new Map(), nomeDoUsuario: nomeDe, folga: 100, agora: AGORA, ...o,
});
const nota = (id: string, texto = 'texto', extra: Partial<Nota> = {}): Nota => ({ id, texto, autorNome: 'Ana', criadoEm: AGORA.toISOString(), ...extra });

const L = (o: Record<string, unknown[][]>) => { m.leituras = o; };
const R = (o: Record<string, unknown[][]>) => { m.retornos = o; };
beforeEach(() => { m.leituras = {}; m.retornos = {}; m.inserts = []; m.updates = []; m.wheres = []; m.limites = []; });

describe('carteira: regra de entrada', () => {
  it('está na carteira quem tem fase, etiqueta ou lead; só isso', () => {
    expect(naCarteira({ fase: 'novo', etiquetas: [], taskId: null })).toBe(true);
    expect(naCarteira({ fase: null, etiquetas: [3], taskId: null })).toBe(true);
    expect(naCarteira({ fase: null, etiquetas: [], taskId: 9 })).toBe(true);
    expect(naCarteira({ fase: null, etiquetas: [], taskId: null })).toBe(false);
  });

  it('nomes de etiqueta: sem acento, minúsculo, espaços colapsados; reservadas não passam', () => {
    expect(normalizarNomeEtiqueta('  Orçamento   Enviado ')).toBe('orcamento enviado');
    expect(etiquetaReservada('EMAIL  confirmado')).toBe(true);
    expect(etiquetaReservada('Ativo')).toBe(true);
    expect(etiquetaReservada('COMPRA SAL 30X1')).toBe(false);
  });

  it('o contato do funil com etiqueta (sem fase) não está livre para outro atendente', () => {
    const a = { id: 8, papel: 'user' };
    expect(podeAlterarLinha(a, { fase: null, responsavelUserId: 7 })).toBe(true); // comportamento antigo
    expect(podeAlterarLinha(a, { fase: null, responsavelUserId: 7, noCarteira: true })).toBe(false);
    expect(podeAlterarLinha({ id: 7, papel: 'user' }, { fase: null, responsavelUserId: 7, noCarteira: true })).toBe(true);
    const l: LinhaFunil = { id: 10, chave: 'x', telefone: '551188887777', nomeHash: H1, nome: 'C', fase: null, faseDesde: AGORA, responsavelUserId: 7, noCarteira: true };
    const p = planejarSalvar([{ telefone: '11988887777', nomeHash: H1, fase: 'novo' }], [l], a, nomeDe, AGORA);
    expect(p.resultados[0]).toMatchObject({ status: 'recusado', motivo: 'já é acompanhado por Ana' });
  });
});

describe('carteira: notas', () => {
  it('nota nova entra com autor e data; reenviar o mesmo id não duplica', () => {
    const a = mesclarNotas([], [{ id: 'nota-0001', texto: ' Ligar terça ' }], [], 'Ana', AGORA);
    expect(a.notas).toEqual([{ id: 'nota-0001', texto: 'Ligar terça', autorNome: 'Ana', criadoEm: AGORA.toISOString() }]);
    const b = mesclarNotas(a.notas, [{ id: 'nota-0001', texto: 'Ligar terça' }], [], 'Beto', AGORA);
    expect(b.notas).toHaveLength(1);
    expect(b.mudou).toBe(false);
  });

  it('id estável: texto novo atualiza a mesma nota e mantém autor e data originais', () => {
    const c = mesclarNotas([nota('nota-0001', 'velho', { autorNome: 'Chefe', criadoEm: '2026-11-01T00:00:00.000Z' })], [{ id: 'nota-0001', texto: 'novo' }], [], 'Ana', AGORA);
    expect(c.notas[0]).toMatchObject({ texto: 'novo', autorNome: 'Chefe', criadoEm: '2026-11-01T00:00:00.000Z' });
    expect(c.mudou).toBe(true);
  });

  it('data informada vale, mas no futuro vira agora', () => {
    const ok = mesclarNotas([], [{ id: 'nota-0001', texto: 'a', criadoEm: new Date('2026-11-20T10:00:00Z') }], [], 'Ana', AGORA);
    expect(ok.notas[0].criadoEm).toBe('2026-11-20T10:00:00.000Z');
    const fut = mesclarNotas([], [{ id: 'nota-0002', texto: 'a', criadoEm: new Date('2030-01-01T00:00:00Z') }], [], 'Ana', AGORA);
    expect(fut.notas[0].criadoEm).toBe(AGORA.toISOString());
  });

  it('limites: 2000 caracteres por nota e 50 por contato, com aviso (sem derrubar o resto)', () => {
    const longa = mesclarNotas([], [{ id: 'nota-0001', texto: 'x'.repeat(LIMITE_NOTA + 1) }, { id: 'nota-0002', texto: 'x'.repeat(LIMITE_NOTA) }], [], 'Ana', AGORA);
    expect(longa.notas.map((n) => n.id)).toEqual(['nota-0002']);
    expect(longa.avisos[0]).toMatch(/2000/);
    const cheias = Array.from({ length: LIMITE_NOTAS_POR_CONTATO }, (_, i) => nota(`nota-${String(i).padStart(4, '0')}`));
    const r = mesclarNotas(cheias, [{ id: 'nota-nova1', texto: 'a' }, { id: 'nota-0000', texto: 'mudou' }], [], 'Ana', AGORA);
    expect(r.notas).toHaveLength(50);
    expect(r.avisos.join(' ')).toMatch(/limite de 50/);
    expect(r.notas[0].texto).toBe('mudou'); // editar existente segue valendo com a lista cheia
  });

  it('remover por id libera espaço; texto vazio é ignorado com aviso', () => {
    const r = mesclarNotas([nota('nota-0001'), nota('nota-0002')], [{ id: 'nota-0003', texto: '   ' }], ['nota-0001'], 'Ana', AGORA);
    expect(r.notas.map((n) => n.id)).toEqual(['nota-0002']);
    expect(r.avisos[0]).toMatch(/vazio/);
  });
});

describe('carteira: espelho das etiquetas no lead', () => {
  it('mantém as tags do lead, acrescenta as novas e tira só as removidas', () => {
    expect(aplicarEspelhoNasTags(['Quente', 'ativo'], ['COMPRA SAL 30X1'], [])).toEqual(['Quente', 'ativo', 'COMPRA SAL 30X1']);
    expect(aplicarEspelhoNasTags(['Quente', 'COMPRA SAL 30X1'], [], ['COMPRA SAL 30X1'])).toEqual(['Quente']);
    expect(aplicarEspelhoNasTags(['COMPRA SAL 30X1'], ['COMPRA SAL 30X1'], [])).toBeNull();
  });
  it('nunca mexe nas reservadas (Email Confirmado, ativo)', () => {
    expect(aplicarEspelhoNasTags(['Email Confirmado'], ['ativo'], ['Email Confirmado'])).toBeNull();
  });
});

describe('carteira: sincronizar (planejamento)', () => {
  it('contato novo com etiqueta comercial entra; o atendente vira o responsável', () => {
    const p = planejarSincronia([item({ nome: 'Cliente Teste', ultimaConversaEm: new Date('2026-12-03T10:00:00Z') })], [], ctx());
    expect(p.inserir).toHaveLength(1);
    expect(p.inserir[0]).toMatchObject({ chave: '551188887777', telefone: '551188887777', etiquetas: [1], responsavelUserId: 7, fase: null });
    expect(p.inserir[0].ultimaConversaEm?.toISOString()).toBe('2026-12-03T10:00:00.000Z');
    expect(p.resultados[0]).toMatchObject({ status: 'ok', contato: { responsavelNome: 'Ana', naCarteira: true, etiquetas: [1] } });
    expect(p.historico).toHaveLength(0); // sem fase, sem histórico
  });

  it('etiqueta fora do catálogo recusa o contato inteiro e não grava nada', () => {
    const p = planejarSincronia([item({ etiquetas: [1, 99] })], [], ctx());
    expect(p.resultados[0]).toMatchObject({ status: 'recusado', codigo: 'etiqueta_inexistente' });
    expect(p.resultados[0].motivo).toContain('99');
    expect(p.inserir).toHaveLength(0);
  });

  it('contato sem fase, sem etiqueta e sem lead é ignorado (ex.: só etiqueta interna)', () => {
    const p = planejarSincronia([item({ etiquetas: [] }), { nomeHash: H2, nome: 'Corretor' }], [], ctx());
    expect(p.resultados.map((r) => r.status)).toEqual(['ignorado', 'ignorado']);
    expect(p.resultados[0].codigo).toBe('sem_criterio');
    expect(p.inserir).toHaveLength(0);
  });

  it('só fase também entra (sem etiqueta), com histórico', () => {
    const p = planejarSincronia([{ nomeHash: H2, nome: 'Fulano', fase: 'orcamento' }], [], ctx());
    expect(p.inserir[0]).toMatchObject({ chave: `n:${H2}`, fase: 'orcamento', responsavelUserId: 7 });
    expect(p.historico[0]).toMatchObject({ tipo: 'fase', faseDe: null, fasePara: 'orcamento' });
  });

  it('contato de outro responsável: atendente é recusado com o nome; staff altera e o dono continua', () => {
    const outro = linha({ responsavelUserId: 8 });
    const r = planejarSincronia([item({ etiquetas: [2] })], [outro], ctx());
    expect(r.resultados[0]).toMatchObject({ status: 'recusado', codigo: 'ja_acompanhado', motivo: 'já é acompanhado por Beto' });
    expect(r.atualizar).toHaveLength(0);
    const s = planejarSincronia([item({ etiquetas: [2] })], [outro], ctx({ ator: { id: 1, papel: 'admin' }, atorNome: 'Chefe' }));
    expect(s.resultados[0].status).toBe('ok');
    expect(s.atualizar[0]).toMatchObject({ etiquetas: [2], responsavelUserId: 8 });
  });

  it('contato que saiu da carteira fica livre: outro atendente pode pegar', () => {
    const livre = linha({ responsavelUserId: 8, etiquetas: [], fase: null, taskId: null });
    const r = planejarSincronia([item()], [livre], ctx());
    expect(r.resultados[0].status).toBe('ok');
    expect(r.atualizar[0]).toMatchObject({ responsavelUserId: 7, etiquetas: [1] });
  });

  it('tirar a última etiqueta tira o contato da carteira (mantém a linha); nada muda se já está igual', () => {
    const r = planejarSincronia([item({ etiquetas: [] })], [linha()], ctx());
    expect(r.resultados[0]).toMatchObject({ status: 'ok', contato: { naCarteira: false } });
    expect(r.atualizar[0].etiquetas).toEqual([]);
    const igual = planejarSincronia([item({ etiquetas: [1] })], [linha()], ctx());
    expect(igual.atualizar).toHaveLength(0);
    expect(igual.inserir).toHaveLength(0);
  });

  it('carteira cheia recusa só contato NOVO; quem já está nela continua atualizando', () => {
    const cheio = ctx({ folga: 0 });
    const novo = planejarSincronia([item()], [], cheio);
    expect(novo.resultados[0]).toMatchObject({ status: 'recusado', codigo: 'carteira_cheia' });
    expect(novo.resultados[0].motivo).toContain(LIMITE_CARTEIRA.toLocaleString('pt-BR'));
    const existente = planejarSincronia([item({ etiquetas: [1, 2] })], [linha()], cheio);
    expect(existente.resultados[0].status).toBe('ok');
    const dois = planejarSincronia([item(), item({ nomeHash: H2, telefone: undefined })], [], ctx({ folga: 1 }));
    expect(dois.resultados.map((r) => r.status)).toEqual(['ok', 'recusado']);
  });

  it('com lead do próprio atendente, as etiquetas viram espelho no lead (adicionar e remover só o que saiu)', () => {
    const tarefas = new Map([[50, { tags: ['Quente'], minha: true }]]);
    const novo = planejarSincronia([item({ taskId: 50, etiquetas: [1, 2] })], [], ctx({ tarefas }));
    expect(novo.inserir[0].taskId).toBe(50);
    expect(novo.espelhos).toEqual([{ taskId: 50, adicionar: ['COMPRA SAL 30X1', 'Orçamento enviado'], remover: [] }]);
    const tira = planejarSincronia([item({ etiquetas: [2] })], [linha({ taskId: 50, etiquetas: [1, 2] })], ctx({ tarefas }));
    expect(tira.espelhos).toEqual([{ taskId: 50, adicionar: ['Orçamento enviado'], remover: ['COMPRA SAL 30X1'] }]);
  });

  it('lead que não é do atendente (ou inexistente): vínculo ignorado com aviso; lead de staff vinculado sem espelho', () => {
    const r = planejarSincronia([item({ taskId: 77 })], [], ctx());
    expect(r.inserir[0].taskId).toBeNull();
    expect(r.resultados[0].avisos.join(' ')).toMatch(/77/);
    const tarefas = new Map([[78, { tags: [], minha: false }]]);
    const s = planejarSincronia([item({ taskId: 78 })], [], ctx({ tarefas, ator: { id: 1, papel: 'admin' }, atorNome: 'Chefe' }));
    expect(s.inserir[0].taskId).toBe(78);
    expect(s.espelhos).toEqual([]);
  });

  it('taskId null desfaz o vínculo; só o vínculo já mantém o contato na carteira', () => {
    const tarefas = new Map([[50, { tags: [], minha: true }]]);
    const so = planejarSincronia([{ nomeHash: H2, nome: 'X', taskId: 50 }], [], ctx({ tarefas }));
    expect(so.resultados[0]).toMatchObject({ status: 'ok', contato: { taskId: 50, naCarteira: true } });
    const des = planejarSincronia([item({ etiquetas: undefined, taskId: null })], [linha({ taskId: 50, etiquetas: [] })], ctx({ tarefas }));
    expect(des.resultados[0].contato?.naCarteira).toBe(false);
  });

  it('notas: ids estáveis no lote, limite 50 e aviso por item', () => {
    const p = planejarSincronia([item({ notas: [{ id: 'nota-0001', texto: 'a' }, { id: 'nota-0001', texto: 'a2' }, { id: 'nota-0002', texto: 'b' }] })], [], ctx());
    expect(p.inserir[0].notas.map((n) => [n.id, n.texto, n.autorNome])).toEqual([['nota-0001', 'a2', 'Ana'], ['nota-0002', 'b', 'Ana']]);
    const cheias = Array.from({ length: 50 }, (_, i) => nota(`nota-${String(i).padStart(4, '0')}`));
    const q = planejarSincronia([item({ notas: [{ id: 'nota-extra', texto: 'x' }] })], [linha({ notas: cheias })], ctx());
    expect(q.resultados[0].avisos.join(' ')).toMatch(/limite de 50/);
    expect(q.atualizar).toHaveLength(0);
  });

  it('mudança de fase grava histórico; a última conversa nunca anda para trás; uf normalizada', () => {
    const base = linha({ fase: 'novo', ultimaConversaEm: new Date('2026-12-02T00:00:00Z') });
    const p = planejarSincronia([item({ fase: 'negociando', ultimaConversaEm: new Date('2026-11-01T00:00:00Z'), uf: 'rn', cidade: ' Mossoró ' })], [base], ctx());
    expect(p.atualizar[0]).toMatchObject({ fase: 'negociando', uf: 'RN', cidade: 'Mossoró' });
    expect(p.atualizar[0].ultimaConversaEm?.toISOString()).toBe('2026-12-02T00:00:00.000Z');
    expect(p.historico[0]).toMatchObject({ tipo: 'fase', faseDe: 'novo', fasePara: 'negociando', deUserId: 7 });
  });

  it('validação do lote: máx. 200 itens; hash do nome obrigatório', () => {
    expect(sincronizarInput.safeParse({ itens: Array.from({ length: 201 }, () => item()) }).success).toBe(false);
    expect(sincronizarInput.safeParse({ itens: [{ nomeHash: 'zz' }] }).success).toBe(false);
    expect(sincronizarInput.safeParse({ itens: [{ nomeHash: H1, etiquetas: [1], notas: [{ id: 'nota-0001', texto: 'x' }] }] }).success).toBe(true);
  });
});

describe('carteira: editar (planejamento)', () => {
  const base = { catalogo: CATALOGO, tarefa: undefined as { tags: string[]; doResponsavel: boolean } | null | undefined, novoIdNota: () => 'crm-nota-1', agora: AGORA };
  const admin = { id: 1, papel: 'admin' };

  it('atendente só edita o que é dele; staff edita qualquer um', () => {
    const outro = linha({ responsavelUserId: 8 });
    expect(planejarEdicao(outro, editarInput.parse({ id: 10, fase: 'novo' }), { id: 7, papel: 'user' }, 'Ana', base)).toMatchObject({ erro: { codigo: 'sem_permissao' } });
    expect('plano' in planejarEdicao(outro, editarInput.parse({ id: 10, fase: 'novo' }), admin, 'Chefe', base)).toBe(true);
  });

  it('fase, etiquetas e transferência: histórico das duas, etiqueta inexistente recusada', () => {
    const r = planejarEdicao(linha({ fase: 'novo' }), editarInput.parse({ id: 10, fase: 'fechado', etiquetas: [2, 1, 2], responsavelUserId: 8 }), admin, 'Chefe', base);
    if (!('plano' in r)) throw new Error('esperava plano');
    expect(r.plano.linha).toMatchObject({ fase: 'fechado', etiquetas: [1, 2], responsavelUserId: 8 });
    expect(r.plano.historico.map((h) => h.tipo)).toEqual(['fase', 'transferencia']);
    expect(r.plano.historico[1]).toMatchObject({ deUserId: 7, paraUserId: 8 });
    expect(planejarEdicao(linha(), editarInput.parse({ id: 10, etiquetas: [42] }), admin, 'Chefe', base)).toMatchObject({ erro: { codigo: 'etiqueta_inexistente' } });
  });

  it('notas: adicionar (id gerado, autor), remover e limite de 50', () => {
    const r = planejarEdicao(linha(), editarInput.parse({ id: 10, notaAdicionar: ' Cliente pediu preço ' }), admin, 'Chefe', base);
    if (!('plano' in r)) throw new Error('esperava plano');
    expect(r.plano.linha.notas).toEqual([{ id: 'crm-nota-1', texto: 'Cliente pediu preço', autorNome: 'Chefe', criadoEm: AGORA.toISOString() }]);
    const rem = planejarEdicao(r.plano.linha, editarInput.parse({ id: 10, notaRemover: 'crm-nota-1' }), admin, 'Chefe', base);
    expect('plano' in rem && rem.plano.linha.notas).toEqual([]);
    expect(planejarEdicao(linha(), editarInput.parse({ id: 10, notaRemover: 'nao-existe' }), admin, 'Chefe', base)).toMatchObject({ erro: { codigo: 'nota_nao_encontrada' } });
    const cheias = Array.from({ length: 50 }, (_, i) => nota(`nota-${String(i).padStart(4, '0')}`));
    expect(planejarEdicao(linha({ notas: cheias }), editarInput.parse({ id: 10, notaAdicionar: 'mais uma' }), admin, 'Chefe', base)).toMatchObject({ erro: { codigo: 'limite_notas' } });
    expect(editarInput.safeParse({ id: 10, notaAdicionar: 'x'.repeat(2001) }).success).toBe(false);
  });

  it('vincular a lead: exige lead existente; espelha etiquetas só se o lead é do responsável', () => {
    expect(planejarEdicao(linha(), editarInput.parse({ id: 10, vincularTaskId: 50 }), admin, 'Chefe', base)).toMatchObject({ erro: { codigo: 'tarefa_invalida' } });
    const ok = planejarEdicao(linha(), editarInput.parse({ id: 10, vincularTaskId: 50 }), admin, 'Chefe', { ...base, tarefa: { tags: ['Quente'], doResponsavel: true } });
    expect('plano' in ok && ok.plano.espelho).toEqual({ taskId: 50, adicionar: ['COMPRA SAL 30X1'], remover: [] });
    const alheio = planejarEdicao(linha(), editarInput.parse({ id: 10, vincularTaskId: 50 }), admin, 'Chefe', { ...base, tarefa: { tags: [], doResponsavel: false } });
    expect('plano' in alheio && alheio.plano.espelho).toBeNull();
    const desfaz = planejarEdicao(linha({ taskId: 50 }), editarInput.parse({ id: 10, vincularTaskId: null }), admin, 'Chefe', base);
    expect('plano' in desfaz && desfaz.plano.linha.taskId).toBeNull();
  });

  it('sem mudança real: mudou=false', () => {
    const r = planejarEdicao(linha({ fase: 'novo' }), editarInput.parse({ id: 10, fase: 'novo', etiquetas: [1] }), admin, 'Chefe', base);
    expect('plano' in r && r.plano.mudou).toBe(false);
  });
});

describe('carteira: compras, WhatsApp e CSV', () => {
  it('última compra e pedidos por contato: pelo vínculo, pelo telefone e pelo CNPJ do pedido', () => {
    const leads = [
      { id: 50, title: 'Mercado Sol - Mossoró - RN', phone: '(11) 98888-7777', cnpj: '12345678000190' },
      { id: 51, title: 'Outro', phone: '84 99999-0000', cnpj: null },
    ];
    const pedidos = [
      { taskId: 50, cnpj: null, status: 'faturado', faturadoEm: '2026-10-01T00:00:00Z', criadoEm: null },
      { taskId: null, cnpj: '12.345.678/0001-90', status: 'faturado', faturadoEm: '2026-11-15T00:00:00Z', criadoEm: null },
      { taskId: 50, cnpj: null, status: 'estimado', faturadoEm: null, criadoEm: '2026-11-20T00:00:00Z' },
    ];
    const r = agregarComprasPorContato(
      [{ id: 1, telefone: '551188887777', taskId: null }, { id: 2, telefone: null, taskId: 51 }, { id: 3, telefone: '558411112222', taskId: null }],
      leads, pedidos,
    );
    expect(r.get(1)).toMatchObject({ totalPedidos: 2, pedidosEmAberto: 1 });
    expect(r.get(1)?.ultimaCompraEm?.toISOString()).toBe('2026-11-15T00:00:00.000Z');
    expect(r.get(2)).toMatchObject({ ultimaCompraEm: null, totalPedidos: 0 });
    expect(r.get(3)).toMatchObject({ ultimaCompraEm: null, totalPedidos: 0 });
  });

  it('wa.me: celular do funil (sem o 9) ganha o 9; fixo e internacional ficam', () => {
    expect(telefoneParaWhatsapp('551188887777')).toBe('5511988887777');
    expect(telefoneParaWhatsapp('551133334444')).toBe('551133334444');
    expect(telefoneParaWhatsapp(null)).toBeNull();
  });

  it('CSV: BOM, ponto e vírgula, aspas, CRLF e sem injeção de fórmula', () => {
    expect(celulaCsv('a;b')).toBe('"a;b"');
    expect(celulaCsv('diz "oi"')).toBe('"diz ""oi"""');
    expect(celulaCsv('=SOMA(A1)')).toBe("'=SOMA(A1)");
    expect(celulaCsv(null)).toBe('');
    const csv = montarCsv([['João', '551188887777', 'Mossoró', 'RN', 'Ana', 'novo', '', 'COMPRA SAL 30X1, Orçamento', '', '', 2, 50, 'Lead; teste', 1, '']]);
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const [cab, dados] = csv.slice(1).split('\r\n');
    expect(cab.split(';')[0]).toBe('Nome');
    expect(dados).toContain('"Lead; teste"');
    expect(csv.endsWith('\r\n')).toBe(true);
  });
});

// ─── Fiação do router (banco mockado, respostas por tabela) ──────────────────────────────────────────────────────

const sqlDe = (w: unknown) => new PgDialect().sqlToQuery(w as never).sql;

describe('zapCarteira.criarEtiqueta', () => {
  it('cria no catálogo com origem vitazap quando não existe', async () => {
    L({ tags: [[{ id: 1, nome: 'COMPRA SAL 30X1', cor: '#111111', origem: 'crm' }]] });
    R({ tags: [[{ id: 5, nome: 'Quer Big Bag', cor: '#22aa22', origem: 'vitazap' }]] });
    const r = await chamador().criarEtiqueta({ nome: ' Quer Big Bag ', cor: '#22aa22' });
    expect(r).toEqual({ id: 5, nome: 'Quer Big Bag', cor: '#22aa22', origem: 'vitazap', criada: true });
    expect(m.inserts[0]).toMatchObject({ name: 'Quer Big Bag', color: '#22aa22', origem: 'vitazap' });
  });

  it('nome já existente (sem acento, outra caixa) devolve a existente e não cria', async () => {
    L({ tags: [[{ id: 2, nome: 'Orçamento enviado', cor: '#0000ff', origem: 'crm' }]] });
    const r = await chamador().criarEtiqueta({ nome: 'ORCAMENTO   ENVIADO' });
    expect(r).toMatchObject({ id: 2, criada: false, cor: '#0000ff' });
    expect(m.inserts).toHaveLength(0);
  });

  it('nome reservado e cor inválida são recusados', async () => {
    await expect(chamador().criarEtiqueta({ nome: 'ativo' })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    await expect(chamador().criarEtiqueta({ nome: 'x', cor: 'vermelho' })).rejects.toThrow();
  });
});

describe('zapCarteira.sincronizar (fiação)', () => {
  const existente = (o: Record<string, unknown> = {}) => ({
    id: 10, chave: '551188887777', telefone: '551188887777', nomeHash: H1, nome: 'Cliente Teste', fase: null, faseDesde: new Date('2026-11-01T00:00:00Z'),
    responsavelUserId: 7, etiquetas: [1], notas: [], ultimaConversaEm: null, taskId: null, cidade: null, uf: null, atualizadoEm: new Date('2026-12-01T00:00:00Z'), ...o,
  });
  const catalogo = [{ id: 1, nome: 'COMPRA SAL 30X1', cor: '#111111', origem: 'crm' }, { id: 2, nome: 'Orçamento enviado', cor: '#222222', origem: 'vitazap' }];

  it('contato novo: INSERT com as colunas da carteira e resposta por item', async () => {
    L({ zap_funil: [[], [{ n: 10 }]], tags: [catalogo], users: [[{ id: 7, name: 'Ana' }]] });
    R({ zap_funil: [[{ id: 55, chave: '551188887777' }]] });
    const r = await chamador().sincronizar({ itens: [{ telefone: '(11) 98888-7777', nomeHash: H1, nome: 'Cliente Teste', etiquetas: [1, 2], notas: [{ id: 'nota-0001', texto: 'Quer 30 t' }], cidade: 'Mossoró', uf: 'rn' }] });
    expect(r.gravados).toBe(1);
    expect(r.itens[0]).toMatchObject({ i: 0, status: 'ok', contato: { etiquetas: [1, 2], notasTotal: 1, responsavelNome: 'Ana', naCarteira: true } });
    expect(m.inserts[0]).toMatchObject([{ chave: '551188887777', etiquetas: [1, 2], cidade: 'Mossoró', uf: 'RN', responsavelUserId: 7, taskId: null }]);
    expect((m.inserts[0] as Array<{ notas: Nota[] }>)[0].notas[0]).toMatchObject({ id: 'nota-0001', texto: 'Quer 30 t', autorNome: 'Ana' });
  });

  it('etiqueta inexistente e contato de outro responsável: itens recusados, nada gravado', async () => {
    L({ zap_funil: [[existente({ responsavelUserId: 8 })], [{ n: 5 }]], tags: [catalogo], users: [[{ id: 7, name: 'Ana' }, { id: 8, name: 'Beto' }]] });
    const r = await chamador().sincronizar({ itens: [{ telefone: '11988887777', nomeHash: H1, etiquetas: [1] }, { nomeHash: H2, etiquetas: [99] }] });
    expect(r.gravados).toBe(0);
    expect(r.itens[0]).toMatchObject({ status: 'recusado', codigo: 'ja_acompanhado', motivo: 'já é acompanhado por Beto' });
    expect(r.itens[1]).toMatchObject({ status: 'recusado', codigo: 'etiqueta_inexistente' });
    expect(m.inserts).toHaveLength(0);
    expect(m.updates).toHaveLength(0);
  });

  it('com lead do atendente: as etiquetas também vão para tasks.tags, mantendo as existentes', async () => {
    L({ zap_funil: [[existente({ etiquetas: [1] })]], tags: [catalogo], tasks: [[{ id: 50, tags: ['Quente'] }]], users: [[{ id: 7, name: 'Ana' }]] });
    R({ zap_funil: [[{ id: 10 }]] });
    const r = await chamador().sincronizar({ itens: [{ telefone: '11988887777', nomeHash: H1, etiquetas: [1, 2], taskId: 50 }] });
    expect(r.itens[0]).toMatchObject({ status: 'ok', contato: { taskId: 50, etiquetas: [1, 2] } });
    const upd = m.updates as Array<Record<string, unknown>>;
    expect(upd[0]).toMatchObject({ etiquetas: [1, 2], taskId: 50 });
    expect(upd[1]).toMatchObject({ tags: ['Quente', 'COMPRA SAL 30X1', 'Orçamento enviado'] });
  });

  it('carteira cheia (20.000): contato novo é recusado com mensagem', async () => {
    L({ zap_funil: [[], [{ n: LIMITE_CARTEIRA }]], tags: [catalogo], users: [[{ id: 7, name: 'Ana' }]] });
    const r = await chamador().sincronizar({ itens: [{ nomeHash: H1, etiquetas: [1] }] });
    expect(r.itens[0]).toMatchObject({ status: 'recusado', codigo: 'carteira_cheia' });
    expect(r.gravados).toBe(0);
  });

  it('corrida: INSERT que perdeu para outra pessoa vira recusado, sem duplicar', async () => {
    L({ zap_funil: [[], [{ n: 1 }]], tags: [catalogo], users: [[{ id: 7, name: 'Ana' }]] });
    R({ zap_funil: [[]] }); // ON CONFLICT DO NOTHING não devolveu linha
    const r = await chamador().sincronizar({ itens: [{ nomeHash: H1, etiquetas: [1] }] });
    expect(r.itens[0]).toMatchObject({ status: 'recusado' });
    expect(r.gravados).toBe(0);
  });
});

describe('zapCarteira: listar, remover, permissões', () => {
  const row = (o: Record<string, unknown> = {}) => ({
    id: 10, chave: '551188887777', telefone: '551188887777', nomeHash: H1, nome: 'Cliente Teste', fase: null, faseDesde: AGORA,
    responsavelUserId: 7, etiquetas: [1], notas: [{ id: 'nota-0001', texto: 'oi', autorNome: 'Ana', criadoEm: AGORA.toISOString() }],
    ultimaConversaEm: AGORA, taskId: null, cidade: 'Mossoró', uf: 'RN', atualizadoEm: AGORA, ...o,
  });

  it('listar devolve etiquetas, notas e dono; paginação por id com `proximo`', async () => {
    L({ zap_funil: [[row({ id: 10 }), row({ id: 11, nomeHash: H2 })]], users: [[{ id: 7, name: 'Ana' }]] });
    const r = await chamador().listar({ limite: 1 });
    expect(r.itens).toHaveLength(1);
    expect(r.proximo).toBe(10);
    expect(r.itens[0]).toMatchObject({ etiquetas: [1], naCarteira: true, meu: true, responsavelNome: 'Ana', cidade: 'Mossoró' });
    expect(r.itens[0].notas).toHaveLength(1);
    expect(m.limites[0]).toBe(2);
    expect(sqlDe(m.wheres[0])).toContain('"responsavel_user_id" =');
  });

  it('listar com `desde` inclui quem saiu da carteira (naCarteira false) para a extensão limpar', async () => {
    L({ zap_funil: [[row({ etiquetas: [], fase: null, taskId: null })]], users: [[{ id: 7, name: 'Ana' }]] });
    const r = await chamador().listar({ desde: new Date('2026-12-01T00:00:00Z') });
    expect(r.itens[0]).toMatchObject({ naCarteira: false, etiquetas: [] });
    expect(r.proximo).toBeNull();
    expect(sqlDe(m.wheres[0])).toContain('"atualizado_em" >=');
    expect(sqlDe(m.wheres[0])).not.toContain('cardinality');
  });

  it('sem `desde` só entra quem está na carteira; staff vê todos, ou só os dele com somenteMeus', async () => {
    L({ zap_funil: [[row()], [row()]], users: [[], []] });
    await chamador('admin', 1).listar();
    await chamador('admin', 1).listar({ somenteMeus: true });
    const [todos, meus] = m.wheres.map(sqlDe).filter((q) => q.includes('"zap_funil"'));
    expect(todos).toContain('cardinality');
    expect(todos).not.toContain('"responsavel_user_id" =');
    expect(meus).toContain('"responsavel_user_id" =');
  });

  it('atendente não vê contato de outro mesmo que a consulta devolva (defesa em profundidade)', async () => {
    L({ zap_funil: [[row({ responsavelUserId: 8 })]] });
    const r = await chamador('user', 7).listar();
    expect(r.itens).toHaveLength(0);
  });

  it('remover: o responsável tira da carteira (fase, etiquetas e vínculo) e a linha fica; contato fora da carteira não faz nada', async () => {
    L({ zap_funil: [[row({ fase: 'novo', taskId: 50 })]] });
    R({ zap_funil: [[{ id: 10 }]] });
    const r = await chamador().remover({ telefone: '11988887777', nomeHash: H1 });
    expect(r).toEqual({ ok: true, removido: true });
    expect(m.updates[0]).toMatchObject({ fase: null, etiquetas: [], taskId: null });
    expect(m.inserts[0]).toMatchObject({ tipo: 'fase', faseDe: 'novo', fasePara: null });
    L({ zap_funil: [[row({ etiquetas: [], fase: null, taskId: null })]] });
    expect(await chamador().remover({ nomeHash: H1 })).toEqual({ ok: true, removido: false });
  });

  it('remover contato de outro: atendente leva FORBIDDEN; gerente pode', async () => {
    L({ zap_funil: [[row({ responsavelUserId: 8 })]] });
    await expect(chamador('user', 7).remover({ nomeHash: H1, telefone: '11988887777' })).rejects.toMatchObject({ code: 'FORBIDDEN' });
    L({ zap_funil: [[row({ responsavelUserId: 8 })]] });
    R({ zap_funil: [[{ id: 10 }]] });
    expect((await chamador('manager', 1).remover({ nomeHash: H1, telefone: '11988887777' })).removido).toBe(true);
  });

  it('detalhe: contato de outro atendente não existe para o atendente (NOT_FOUND)', async () => {
    L({ zap_funil: [[row({ responsavelUserId: 8 })]] });
    await expect(chamador('user', 7).detalhe({ id: 10 })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('exportarCsv é só de staff', async () => {
    await expect(chamador('user').exportarCsv()).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
});

describe('zapCarteira: listarTudo, detalhe, editar e CSV (fiação)', () => {
  const row = (o: Record<string, unknown> = {}) => ({
    id: 10, chave: '551188887777', telefone: '551188887777', nomeHash: H1, nome: 'Cliente Teste', fase: 'novo', faseDesde: AGORA,
    responsavelUserId: 7, etiquetas: [1], notas: [], notasTotal: 2, ultimaConversaEm: AGORA, taskId: 50, cidade: 'Mossoró', uf: 'RN', atualizadoEm: AGORA, ...o,
  });
  const catalogo = [{ id: 1, nome: 'COMPRA SAL 30X1', cor: '#111111', origem: 'crm' }];
  const lead = { id: 50, title: 'Mercado Sol - Mossoró - RN', phone: '(11) 98888-7777', cnpj: null };
  const pedido = (taskId: number, faturadoEm: string) => ({ taskId, cnpj: '', status: 'faturado', faturadoEm, criadoEm: null });

  it('listarTudo: página de 50 com total, etiquetas resolvidas, última compra, lead e WhatsApp', async () => {
    L({ tags: [catalogo], zap_funil: [[{ n: 120 }], [row()]], tasks: [[lead]], fat_orders: [[pedido(50, '2026-11-15T00:00:00Z')]], users: [[{ id: 7, name: 'Ana' }]] });
    const r = await chamador('admin', 1, 'Chefe').listarTudo({ pagina: 2, fase: 'novo', etiquetaIds: [1], etiquetaModo: 'todas', comLead: true, busca: 'sol' });
    expect(r).toMatchObject({ total: 120, pagina: 2, porPagina: 50, paginas: 3 });
    expect(r.itens[0]).toMatchObject({
      nome: 'Cliente Teste', responsavelNome: 'Ana', totalPedidos: 1, taskId: 50, leadTitulo: 'Mercado Sol - Mossoró - RN',
      notasTotal: 2, telefoneWhatsapp: '5511988887777', etiquetas: [{ id: 1, nome: 'COMPRA SAL 30X1' }],
    });
    expect(r.itens[0].ultimaCompraEm?.toISOString()).toBe('2026-11-15T00:00:00.000Z');
    expect(m.limites).toContain(50);
    const filtro = sqlDe(m.wheres[0]);
    expect(filtro).toContain('@>'); // etiquetas: todas
    expect(filtro).toContain('"task_id" is not null');
    expect(filtro).toContain('ilike');
  });

  it('listarTudo: etiquetas "qualquer" usa interseção; filtros de fase e sem fase', async () => {
    L({ tags: [catalogo, catalogo], zap_funil: [[{ n: 0 }], [], [{ n: 0 }], []] });
    await chamador('admin', 1).listarTudo({ etiquetaIds: [1, 2] });
    expect(sqlDe(m.wheres[0])).toContain('&&');
    await chamador('admin', 1).listarTudo({ fase: 'sem_fase', responsavelUserId: 7 });
    const filtro = sqlDe(m.wheres[2]);
    expect(filtro).toContain('"fase" is null');
    expect(filtro).toContain('"responsavel_user_id" =');
  });

  it('listarTudo: atendente só enxerga a própria carteira (o filtro de responsável vem do login, não do pedido)', async () => {
    L({ tags: [catalogo], zap_funil: [[{ n: 0 }], []] });
    await chamador('user', 7).listarTudo({ responsavelUserId: 8 });
    const q = new PgDialect().sqlToQuery(m.wheres[0] as never);
    expect(q.sql).toContain('"responsavel_user_id" =');
    expect(q.params).toContain(7);
    expect(q.params).not.toContain(8);
  });

  it('listarTudo com "sem comprar há N dias" lê tudo e filtra: só fica quem nunca comprou ou comprou antes do corte', async () => {
    const recente = row({ id: 11, nomeHash: H2, taskId: 51, telefone: '558499990000' });
    L({
      tags: [catalogo], zap_funil: [[row(), recente]],
      tasks: [[lead, { id: 51, title: 'Recente', phone: '84 99999-0000', cnpj: null }]],
      fat_orders: [[pedido(50, '2026-01-10T00:00:00Z'), pedido(51, new Date(Date.now() - 5 * 86_400_000).toISOString())]], users: [[{ id: 7, name: 'Ana' }]],
    });
    const r = await chamador('admin', 1).listarTudo({ semCompraHaDias: 60, ordenar: 'ultimaCompra' });
    expect(r.total).toBe(1);
    expect(r.itens[0].id).toBe(10);
  });

  it('listarTudo ordenado por última compra: mais recente primeiro, quem nunca comprou por último', async () => {
    const a = row({ id: 1, taskId: 50 });
    const b = row({ id: 2, nomeHash: H2, taskId: 51, telefone: '558499990000' });
    const c = row({ id: 3, nomeHash: 'c'.repeat(32), taskId: null, telefone: '558411112222' });
    L({
      tags: [catalogo], zap_funil: [[c, a, b]],
      tasks: [[lead, { id: 51, title: 'Outro', phone: '84 99999-0000', cnpj: null }]],
      fat_orders: [[pedido(50, '2026-01-10T00:00:00Z'), pedido(51, '2026-11-30T00:00:00Z')]],
    });
    const r = await chamador('manager', 1).listarTudo({ ordenar: 'ultimaCompra' });
    expect(r.itens.map((i) => i.id)).toEqual([2, 1, 3]);
  });

  it('detalhe: dados completos do contato do próprio atendente', async () => {
    const detalheLead = { id: 50, title: 'Mercado Sol - Mossoró - RN', status: 'pending', phone: '(11) 98888-7777', reminderDate: AGORA, reminderEnabled: true, assignedTo: 'Ana', tags: ['Quente'], convertedAt: null, lastContactedAt: AGORA, contactCount: 3 };
    L({
      zap_funil: [[{ ...row(), notas: [{ id: 'nota-0001', texto: 'oi', autorNome: 'Ana', criadoEm: AGORA.toISOString() }] }]],
      tags: [catalogo],
      zap_funil_historico: [[{ tipo: 'fase', faseDe: null, fasePara: 'novo', deUserId: null, paraUserId: 7, obs: null, autorUserId: 7, quando: AGORA }]],
      // As duas leituras de `tasks` acontecem em paralelo; a ordem entre elas depende do agendamento. Entram nas duas formas.
      tasks: [[{ ...detalheLead, cnpj: null }], [{ ...detalheLead, cnpj: null }]],
      fat_orders: [[pedido(50, '2026-11-15T00:00:00Z')]],
      zap_contatos_enviados: [[{ tipo: 'campanha', enviadoEm: AGORA, userId: 7, telefone: '551188887777', nomeHash: H1 }, { tipo: 'cobranca', enviadoEm: AGORA, userId: 7, telefone: '559999999999', nomeHash: H1 }]],
      zap_opt_outs: [[{ origem: 'manual', criadoEm: AGORA, userId: 7, telefone: '551188887777', nomeHash: H1 }]],
      zap_backups: [[{ criadoEm: AGORA, tamanhoBytes: 1234, versaoExtensao: '0.7.80' }]],
      users: [[{ id: 7, name: 'Ana' }]],
    });
    const r = await chamador('user', 7).detalhe({ id: 10 });
    expect(r.contato).toMatchObject({ nome: 'Cliente Teste', fase: 'novo', meu: true, notasTotal: 1 });
    expect(r.contato.notas).toHaveLength(1);
    expect(r.historico[0]).toMatchObject({ tipo: 'fase', fasePara: 'novo', paraNome: 'Ana' });
    expect(r.lead).toMatchObject({ id: 50, titulo: 'Mercado Sol - Mossoró - RN', lembreteAtivo: true, contatos: 3 });
    expect(r.compras).toMatchObject({ totalPedidos: 1 });
    expect(r.campanhas).toHaveLength(1); // a de telefone diferente não é deste contato
    expect(r.optOut).toMatchObject({ origem: 'manual', porNome: 'Ana' });
    expect(r.ultimoBackup).toMatchObject({ tamanhoBytes: 1234, responsavelNome: 'Ana' });
  });

  it('editar (gerente): transfere, muda fase e etiquetas, grava histórico e espelha no lead do responsável', async () => {
    L({
      zap_funil: [[row({ taskId: 50, fase: 'novo' })]],
      tags: [[{ id: 1, nome: 'COMPRA SAL 30X1', cor: '#111', origem: 'crm' }, { id: 2, nome: 'Orçamento enviado', cor: '#222', origem: 'vitazap' }]],
      tasks: [[{ id: 50, tags: ['Quente'] }], [{ id: 50, tags: ['Quente'] }]],
      users: [[{ name: 'Ana' }], [{ role: 'user', sellerStatus: 'active' }], [{ id: 8, name: 'Beto' }]],
    });
    R({ zap_funil: [[{ id: 10 }]] });
    const r = await chamador('manager', 1, 'Chefe').editar({ id: 10, fase: 'negociando', etiquetas: [1, 2], responsavelUserId: 8, notaAdicionar: 'Ligar amanhã' });
    expect(r).toMatchObject({ ok: true, alterado: true, contato: { fase: 'negociando', etiquetas: [1, 2], responsavelUserId: 8 } });
    const upd = m.updates as Array<Record<string, unknown>>;
    expect(upd[0]).toMatchObject({ fase: 'negociando', etiquetas: [1, 2], responsavelUserId: 8 });
    expect((upd[0].notas as Nota[])[0]).toMatchObject({ texto: 'Ligar amanhã', autorNome: 'Chefe' });
    expect((m.inserts[0] as Array<{ tipo: string }>).map((h) => h.tipo)).toEqual(['fase', 'transferencia']);
    expect(upd[1]).toMatchObject({ tags: ['Quente', 'COMPRA SAL 30X1', 'Orçamento enviado'] });
  });

  it('editar: destino inativo e contato de outro atendente são barrados', async () => {
    L({ zap_funil: [[row({ taskId: null })]], users: [[{ role: 'user', sellerStatus: 'inactive' }]] });
    await expect(chamador('admin', 1).editar({ id: 10, responsavelUserId: 9 })).rejects.toMatchObject({ code: 'BAD_REQUEST' });
    L({ zap_funil: [[row({ responsavelUserId: 8 })]] });
    await expect(chamador('user', 7).editar({ id: 10, fase: 'novo' })).rejects.toMatchObject({ code: 'NOT_FOUND' });
  });

  it('exportarCsv: BOM, ponto e vírgula e as colunas pedidas', async () => {
    L({ tags: [catalogo], zap_funil: [[row()]], tasks: [[lead]], fat_orders: [[pedido(50, '2026-11-15T12:00:00Z')]], users: [[{ id: 7, name: 'Ana' }]] });
    const r = await chamador('admin', 1).exportarCsv({ fase: 'novo' });
    expect(r.total).toBe(1);
    expect(r.csv.startsWith('﻿Nome;Telefone;Cidade;UF;Responsável;Fase;')).toBe(true);
    const dados = r.csv.split('\r\n')[1].split(';');
    expect(dados[0]).toBe('Cliente Teste');
    expect(dados[4]).toBe('Ana');
    expect(dados[9]).toBe('15/11/2026');
    expect(dados[10]).toBe('1');
    expect(m.limites).toContain(LIMITE_CARTEIRA);
  });
});

describe('extensão antiga: zapFunil.listar não muda', () => {
  it('sem `desde` filtra só quem tem fase e devolve exatamente os campos antigos', async () => {
    L({
      zap_funil: [[{ id: 1, chave: '551188887777', telefone: '551188887777', nomeHash: H1, nome: 'C', fase: 'novo', faseDesde: AGORA, responsavelUserId: 7, atualizadoEm: AGORA, noCarteira: true }]],
      users: [[{ id: 7, name: 'Ana' }]],
    });
    const r = await chamadorFunil('user', 7).listar();
    expect(Object.keys(r.itens[0]).sort()).toEqual(['atualizadoEm', 'faseDesde', 'fase', 'meu', 'nome', 'nomeHash', 'responsavelNome', 'responsavelUserId', 'telefone'].sort());
    expect(Object.keys(r).sort()).toEqual(['consultadoEm', 'itens', 'truncado']);
    expect(sqlDe(m.wheres[0])).toContain('"fase" is not null');
    expect(sqlDe(m.wheres[0])).not.toContain('cardinality');
  });
});
