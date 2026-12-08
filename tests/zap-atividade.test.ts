import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';

// Atividade diária do Vita Zap (contrato 0786, 08/12/2026). Lógica pura + fiação do router com banco mockado. Dados fictícios.
const m = vi.hoisted(() => {
  process.env.JWT_SECRET = 'teste-jwt-secret-apenas-para-vitest-0123456789';
  return { fila: [] as unknown[][], inserts: [] as unknown[], conflitos: [] as unknown[], wheres: [] as unknown[] };
});
vi.mock('../server/db', () => {
  const q: Record<string, unknown> = {
    select: () => q,
    from: () => q,
    leftJoin: () => q,
    where: (w: unknown) => (m.wheres.push(w), q),
    orderBy: () => q,
    limit: () => q,
    insert: () => q,
    values: (v: unknown) => (m.inserts.push(v), q),
    onConflictDoUpdate: (c: unknown) => (m.conflitos.push(c), q),
    then: (ok: (v: unknown) => unknown, ko: (e: unknown) => unknown) => Promise.resolve(m.fila.shift() ?? []).then(ok, ko),
  };
  return { db: q, sql: vi.fn() };
});

import { zapAtividadeRouter } from '../server/routers/zapAtividade';
import {
  dataValida, diaDeFortaleza, maiorPorCampo, montarPainel, painelAtividadeInput, registrarAtividadeInput, somarDias, totaisZerados, validarDias, validarPeriodo,
  type LinhaAtividade,
} from '../server/lib/zapAtividade';

const chamador = (role = 'user', id = 7) => zapAtividadeRouter.createCaller({ user: { id, email: 'a@b.c', name: 'Ana', role, mustChangePassword: false }, req: { headers: {} }, res: {} } as never);
const hojeFor = diaDeFortaleza(new Date());
const dia = (data: string, o: Record<string, number> = {}) => ({ data, contatosFeitos: 10, contatosClientes: 4, agendamentos: 3, leadsCriados: 1, fasesMovidas: 2, mensagensEnviadas: 80, ...o });
const sqlDe = (x: unknown) => new PgDialect().sqlToQuery(x as never).sql;

beforeEach(() => { m.fila.length = 0; m.inserts.length = 0; m.conflitos.length = 0; m.wheres.length = 0; });

describe('datas e fuso de Fortaleza', () => {
  it('dia de Fortaleza é UTC-3', () => {
    expect(diaDeFortaleza(new Date('2026-12-08T02:30:00Z'))).toBe('2026-12-07');
    expect(diaDeFortaleza(new Date('2026-12-08T03:00:00Z'))).toBe('2026-12-08');
  });
  it('rejeita data impossível ou em outro formato', () => {
    expect(dataValida('2026-02-30')).toBe(false);
    expect(dataValida('08/12/2026')).toBe(false);
    expect(dataValida('2028-02-29')).toBe(true);
  });
});

describe('contrato de entrada do registrar', () => {
  const ok = { dias: [dia('2026-12-08')] };
  it('aceita o formato do contrato', () => expect(registrarAtividadeInput.safeParse({ ...ok, versaoExtensao: '0.7.86' }).success).toBe(true));
  it('é estrito: campo desconhecido é recusado (no envio e no dia)', () => {
    expect(registrarAtividadeInput.safeParse({ ...ok, extra: 1 }).success).toBe(false);
    expect(registrarAtividadeInput.safeParse({ dias: [{ ...dia('2026-12-08'), textoDaMensagem: 'oi' }] }).success).toBe(false);
  });
  it('limites: 1..31 dias, 0..5000, mensagens até 50000, inteiro, versão até 20', () => {
    expect(registrarAtividadeInput.safeParse({ dias: [] }).success).toBe(false);
    expect(registrarAtividadeInput.safeParse({ dias: Array.from({ length: 32 }, (_, i) => dia(somarDias('2026-11-01', i))) }).success).toBe(false);
    expect(registrarAtividadeInput.safeParse({ dias: [dia('2026-12-08', { contatosFeitos: 5001 })] }).success).toBe(false);
    expect(registrarAtividadeInput.safeParse({ dias: [dia('2026-12-08', { contatosFeitos: 5000 })] }).success).toBe(true);
    expect(registrarAtividadeInput.safeParse({ dias: [dia('2026-12-08', { mensagensEnviadas: 50_000 })] }).success).toBe(true);
    expect(registrarAtividadeInput.safeParse({ dias: [dia('2026-12-08', { mensagensEnviadas: 50_001 })] }).success).toBe(false);
    expect(registrarAtividadeInput.safeParse({ dias: [dia('2026-12-08', { agendamentos: -1 })] }).success).toBe(false);
    expect(registrarAtividadeInput.safeParse({ dias: [dia('2026-12-08', { agendamentos: 1.5 })] }).success).toBe(false);
    expect(registrarAtividadeInput.safeParse({ ...ok, versaoExtensao: 'x'.repeat(21) }).success).toBe(false);
    expect(registrarAtividadeInput.safeParse({ dias: [dia('2026-13-01')] }).success).toBe(false);
  });
});

describe('validarDias (relógio e conjunto)', () => {
  const agora = new Date('2026-12-08T15:00:00Z');
  it('aceita hoje, amanhã (tolerância) e 31 dias atrás', () => {
    expect(() => validarDias([{ data: '2026-12-08' }, { data: '2026-12-09' }, { data: '2026-11-07' }], agora)).not.toThrow();
  });
  it('recusa futuro além de +1 dia, passado além de 31 dias e datas repetidas', () => {
    expect(() => validarDias([{ data: '2026-12-10' }], agora)).toThrow(/futuro/);
    expect(() => validarDias([{ data: '2026-11-06' }], agora)).toThrow(/mais de 31/);
    expect(() => validarDias([{ data: '2026-12-08' }, { data: '2026-12-08' }], agora)).toThrow(/repetida/);
  });
});

describe('período do painel', () => {
  it('até 92 dias; de depois de até é recusado', () => {
    expect(() => validarPeriodo('2026-09-07', '2026-12-08')).toThrow(/92/); // 93 dias contando os dois extremos
    expect(() => validarPeriodo('2026-09-08', '2026-12-08')).not.toThrow(); // exatamente 92 dias
    expect(() => validarPeriodo('2026-12-08', '2026-12-07')).toThrow();
    expect(() => validarPeriodo('2026-12-08', '2026-12-08')).not.toThrow();
  });
  it('entrada estrita e com datas válidas', () => {
    expect(painelAtividadeInput.safeParse({ de: '2026-12-01', ate: '2026-12-08' }).success).toBe(true);
    expect(painelAtividadeInput.safeParse({ de: '2026-12-01', ate: '2026-12-08', x: 1 }).success).toBe(false);
    expect(painelAtividadeInput.safeParse({ de: 'ontem', ate: '2026-12-08' }).success).toBe(false);
  });
});

describe('maior valor por campo (idempotência)', () => {
  const a = { ...totaisZerados(), contatosFeitos: 10, agendamentos: 5 };
  const b = { ...totaisZerados(), contatosFeitos: 7, agendamentos: 9, leadsCriados: 2 };
  it('guarda o maior de cada campo', () => expect(maiorPorCampo(a, b)).toEqual({ ...totaisZerados(), contatosFeitos: 10, agendamentos: 9, leadsCriados: 2 }));
  it('reenviar o mesmo total não muda nada e a ordem não importa', () => {
    expect(maiorPorCampo(a, a)).toEqual(a);
    expect(maiorPorCampo(maiorPorCampo(a, b), a)).toEqual(maiorPorCampo(maiorPorCampo(b, a), b));
  });
  it('primeiro envio: sem registro anterior grava o recebido', () => expect(maiorPorCampo(null, b)).toEqual(b));
});

describe('zapAtividade.registrar', () => {
  it('grava com userId da sessão (nunca da entrada) e usa GREATEST por campo em ON CONFLICT (user_id, data)', async () => {
    const r = await chamador('user', 7).registrar({ dias: [dia(hojeFor)], versaoExtensao: '0.7.86' });
    expect(r).toEqual({ ok: true, gravados: 1 });
    const valores = m.inserts[0] as Array<Record<string, unknown>>;
    expect(valores[0]).toMatchObject({ userId: 7, data: hojeFor, contatosFeitos: 10, versaoExtensao: '0.7.86' });
    const conf = m.conflitos[0] as { target: unknown[]; set: Record<string, unknown> };
    expect(conf.target).toHaveLength(2);
    for (const campo of ['contatosFeitos', 'contatosClientes', 'agendamentos', 'leadsCriados', 'fasesMovidas', 'mensagensEnviadas']) {
      expect(sqlDe(conf.set[campo])).toMatch(/GREATEST/);
    }
  });
  it('recusa data no futuro e data repetida antes de tocar no banco', async () => {
    await expect(chamador().registrar({ dias: [dia(somarDias(hojeFor, 3))] })).rejects.toThrow(/futuro/);
    await expect(chamador().registrar({ dias: [dia(hojeFor), dia(hojeFor)] })).rejects.toThrow(/repetida/);
    expect(m.inserts).toHaveLength(0);
  });
  it('exige login', async () => {
    const semLogin = zapAtividadeRouter.createCaller({ user: null, req: { headers: {} }, res: {} } as never);
    await expect(semLogin.registrar({ dias: [dia(hojeFor)] })).rejects.toThrow();
  });
});

describe('zapAtividade.painel: permissão', () => {
  it('atendente não vê o painel', async () => {
    await expect(chamador('user').painel({ de: hojeFor, ate: hojeFor })).rejects.toMatchObject({ code: 'FORBIDDEN' });
  });
  it('admin e gerente veem; período acima de 92 dias é recusado', async () => {
    for (const papel of ['admin', 'manager']) {
      m.fila.push([], [{ userId: 3, nome: 'Bia' }]);
      const r = await chamador(papel, 1).painel({ de: hojeFor, ate: hojeFor });
      expect(r.porAtendente).toHaveLength(1);
    }
    await expect(chamador('admin', 1).painel({ de: '2026-01-01', ate: '2026-12-08' })).rejects.toThrow(/92/);
  });
});

describe('montarPainel', () => {
  const linha = (userId: number, data: string, o: Partial<LinhaAtividade> = {}): LinhaAtividade => ({ userId, data, ...totaisZerados(), contatosFeitos: 5, mensagensEnviadas: 20, atualizadoEm: new Date(`${data}T20:00:00Z`), ...o });
  it('soma por atendente, conta dias ativos e traz o último envio', () => {
    const [ana] = montarPainel([{ userId: 1, nome: 'Ana' }], [linha(1, '2026-12-07'), linha(1, '2026-12-08', { agendamentos: 2 }), linha(1, '2026-12-06', { contatosFeitos: 0, mensagensEnviadas: 0 })]);
    expect(ana.totais.contatosFeitos).toBe(10);
    expect(ana.totais.agendamentos).toBe(2);
    expect(ana.diasAtivos).toBe(2); // o dia zerado não conta
    expect(ana.ultimoEnvio).toEqual(new Date('2026-12-08T20:00:00Z'));
    expect(ana.porDia.map((d) => d.data)).toEqual(['2026-12-06', '2026-12-07', '2026-12-08']);
  });
  it('inclui quem não teve registro, com zeros e sem último envio, depois de quem trabalhou', () => {
    const r = montarPainel([{ userId: 1, nome: 'Ana' }, { userId: 2, nome: 'Beto' }], [linha(2, '2026-12-08')]);
    expect(r.map((x) => x.nome)).toEqual(['Beto', 'Ana']);
    expect(r[1]).toMatchObject({ diasAtivos: 0, ultimoEnvio: null, totais: totaisZerados(), porDia: [] });
  });
});
