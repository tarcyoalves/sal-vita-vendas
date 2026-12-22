// Idempotência de tasks.create / bulkCreate e da ponte Hermes (tarefa+chave, reserva de follow-up).
// Banco simulado em memória: db.batch é serializado (como a transação + trava consultiva no Neon) e o teste
// confere o SQL que garante a atomicidade.
import { PgDialect } from 'drizzle-orm/pg-core';
import { beforeEach, describe, expect, it, vi } from 'vitest';

type Linha = Record<string, any>;
const h = vi.hoisted(() => {
  process.env.JWT_SECRET ??= 'segredo-so-para-teste';
  const estado = {
    tarefas: [] as Linha[],
    reservas: new Map<string, number>(),
    comandos: [] as string[],
    lotes: [] as string[][],
    fila: Promise.resolve() as Promise<unknown>,
    ultimoId: 0,
    render: (_q: unknown): { sql: string; params: unknown[] } => ({ sql: '', params: [] }),
  };
  const json = (params: unknown[]): Linha[] => JSON.parse(params.find((p) => typeof p === 'string' && p.startsWith('[{')) as string);
  const chaveDe = (r: Linha) => JSON.stringify(Object.entries(r).filter(([k]) => !k.startsWith('email_confirmed') && k !== 'id' && k !== 'sem_documento'));

  function rodar(q: unknown): Linha[] {
    const { sql, params } = estado.render(q);
    estado.comandos.push(sql);
    if (sql.includes('pg_advisory_xact_lock')) return [];
    if (sql.startsWith('INSERT INTO tasks')) {
      const lote = sql.includes('t.cnpj = r.cnpj');
      const antes = [...estado.tarefas];
      return json(params).filter((r) => !antes.some((t) => (lote
        ? (r.cnpj && t.cnpj === r.cnpj) || (r.phone && t.phone === r.phone) || (r.sem_documento && t.title === r.title)
        : chaveDe(t) === chaveDe(r))))
        .map((r) => { const t = { ...r, id: ++estado.ultimoId }; estado.tarefas.push(t); return { id: t.id }; });
    }
    if (sql.startsWith('SELECT t.id FROM tasks t JOIN jsonb_to_recordset')) {
      const r = json(params)[0]!;
      return estado.tarefas.filter((t) => chaveDe(t) === chaveDe(r)).map((t) => ({ id: t.id })).slice(-1);
    }
    // follow-up
    if (sql.includes('FROM tasks t JOIN hermes_idempotencia')) {
      return [{ id: 9, title: 'Padaria', tags: ['hermes-tarefa'], hot_lead: false, phone: '5584999990000', criado_ms: Date.parse('2026-12-01'), chat_id: 'c1', status: 'pending', notes: null }];
    }
    if (sql.includes('INSERT INTO hermes_idempotencia') && params.some((p) => String(p).startsWith('fu-reserva:'))) {
      const [chave, agora, limite] = params as string[];
      const atual = estado.reservas.get(chave!);
      if (atual !== undefined && atual > Date.parse(limite!)) return [];
      estado.reservas.set(chave!, Date.parse(agora!));
      return [{ id: 1 }];
    }
    if (sql.includes('DELETE FROM hermes_idempotencia')) { estado.reservas.delete(String(params[0])); return []; }
    if (sql.startsWith('SELECT notes')) return [{ notes: null }];
    if (sql.includes('UPDATE tasks SET notes')) return [{ id: 9 }];
    return [];
  }

  const ultimoSelect = () => ({ from: () => ({ where: () => {
    const linhas = () => estado.tarefas.slice(-1).map(camel);
    return { then: (ok: (v: unknown) => unknown) => Promise.resolve(linhas()).then(ok), orderBy: async () => estado.tarefas.map(camel) };
  } }) });
  const camel = (t: Linha) => ({ ...t, assignedTo: t.assigned_to, email: t.email });
  const selecaoVazia = { from: () => ({ where: async () => [] as Linha[] }) };
  const db = {
    select: (cols?: unknown) => (cols ? selecaoVazia : ultimoSelect()),
    execute: (q: unknown) => ({ q, then: (ok: (v: unknown) => unknown, ko?: (e: unknown) => unknown) => Promise.resolve().then(() => rodar(q)).then(ok, ko) }),
    batch: (qs: { q: unknown }[]) => {
      const vez = estado.fila.then(() => { estado.lotes.push(qs.map((x) => estado.render(x.q).sql)); return qs.map((x) => rodar(x.q)); });
      estado.fila = vez.catch(() => undefined);
      return vez;
    },
  };
  return { estado, db, runTriggerNow: vi.fn(async () => undefined) };
});
vi.mock('../server/db', () => ({ db: h.db }));
vi.mock('../server/email/automations', () => ({ cancelAllEnrollments: vi.fn(), runTriggerNow: h.runTriggerNow, enrollInSequence: vi.fn() }));

import { tasksRouter } from '../server/routers/tasks';
import { getFollowups, postResultadoFollowup } from '../server/lib/hermes/operacoesFollowup';
import { readFileSync } from 'node:fs';

const dialect = new PgDialect();
h.estado.render = (q) => { const r = dialect.sqlToQuery(q as never); return { sql: r.sql.trim(), params: r.params }; };

const caller = tasksRouter.createCaller({ user: { id: 7, name: 'Ana', email: 'ana@x.com', role: 'user', mustChangePassword: false } } as never);
const base = { title: 'Padaria', reminderDate: new Date('2027-01-05T12:00:00Z'), email: 'dono@padaria.com' };

beforeEach(() => {
  h.estado.tarefas = []; h.estado.reservas.clear(); h.estado.comandos = []; h.estado.lotes = []; h.estado.ultimoId = 0;
  h.runTriggerNow.mockClear();
  delete process.env.HERMES_FOLLOWUP_ATIVO;
});

describe('tasks.create', () => {
  it('pedidos idênticos simultâneos viram uma tarefa e uma automação', async () => {
    const r = await Promise.all([caller.create(base), caller.create(base), caller.create(base)]);
    expect(h.estado.tarefas).toHaveLength(1);
    expect(new Set(r.map((t) => t!.id))).toEqual(new Set([1]));
    expect(h.runTriggerNow).toHaveBeenCalledTimes(1);
  });
  it('trava e INSERT condicional vão na mesma transação; a repetição tem prazo e só olha pendentes', async () => {
    await caller.create(base);
    const [trava, insert] = h.estado.lotes[0]!;
    expect(trava).toContain('pg_advisory_xact_lock');
    expect(insert).toContain('WHERE NOT EXISTS');
    expect(insert).toContain("t.status = 'pending'");
    expect(insert).toContain("interval '60 seconds'");
  });
  it('segundo follow-up do mesmo cliente (outra data ou anotação) é criado', async () => {
    await caller.create(base);
    await caller.create({ ...base, reminderDate: new Date('2027-01-12T12:00:00Z') });
    await caller.create({ ...base, notes: 'retornar' });
    expect(h.estado.tarefas).toHaveLength(3);
  });
});

describe('tasks.bulkCreate', () => {
  const items = [{ title: 'A', cnpj: '11.222.333/0001-81' }, { title: 'B', cnpj: '12.345.678/0001-00', notes: 'obs' }, { title: 'C', phone: '84999990003' }];
  it('duas importações simultâneas não duplicam e contam como duplicadas', async () => {
    const [a, b] = await Promise.all([caller.bulkCreate({ items }), caller.bulkCreate({ items })]);
    expect(h.estado.tarefas).toHaveLength(3);
    expect(a.length + b.length).toBe(3);
    expect(a.duplicadas + b.duplicadas).toBe(3);
  });
  it('documento inválido: linha aceita, fora de tasks.cnpj, preservado nas observações e relatado', async () => {
    const r = await caller.bulkCreate({ items });
    expect(r).toMatchObject({ length: 3, documentosInvalidos: 1 });
    expect(h.estado.tarefas[0]!.cnpj).toBe('11222333000181');
    expect(h.estado.tarefas[1]).toMatchObject({ cnpj: null, notes: 'obs\nCNPJ/CPF do arquivo (inválido): 12.345.678/0001-00' });
    expect((await caller.bulkCreate({ items })).length).toBe(0); // reimportar não duplica nem a inválida
  });
});

describe('Hermes: follow-up com reserva', () => {
  const agora = new Date('2026-12-15T12:00:00Z'); // terça, 9h em Fortaleza
  const depois = (ms: number) => new Date(agora.getTime() + ms);
  const itens = async (d: Date) => (await getFollowups(d)).corpo.itens as unknown[];

  it('simulação não reserva', async () => {
    expect(await itens(agora)).toHaveLength(1);
    expect(await itens(agora)).toHaveLength(1);
    expect(h.estado.reservas.size).toBe(0);
  });
  it('consultas simultâneas ou repetidas não devolvem o mesmo item até a reserva vencer', async () => {
    process.env.HERMES_FOLLOWUP_ATIVO = '1';
    const r = await Promise.all([itens(agora), itens(agora), itens(agora)]);
    expect(r.flat()).toHaveLength(1);
    expect(await itens(depois(3 * 3_600_000))).toHaveLength(0); // mesmo dia: ainda reservado
    expect(await itens(depois(24 * 3_600_000))).toHaveLength(1); // dia útil seguinte: reserva vencida
  });
  it('enviado=false libera na hora (contrato)', async () => {
    process.env.HERMES_FOLLOWUP_ATIVO = '1';
    await itens(agora);
    await postResultadoFollowup(9, { tentativa: 1, enviado: false }, agora);
    expect(await itens(depois(1000))).toHaveLength(1);
  });
});

describe('Hermes: tarefa e chave no mesmo comando', () => {
  it.each(['operacoes', 'operacoesFollowup'])('%s grava a chave por CTE do INSERT, nunca depois', (f) => {
    const fonte = readFileSync(`server/lib/hermes/${f}.ts`, 'utf8');
    expect(fonte).toMatch(/RETURNING id\s*\), gravada AS \(\s*INSERT INTO hermes_idempotencia \(chave, task_id\) SELECT/);
    expect(fonte).not.toMatch(/INSERT INTO hermes_idempotencia \(chave, task_id\) VALUES/);
  });
});
