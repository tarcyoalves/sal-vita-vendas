// Atendente definido pelo dono (sem sorteio): modo dono x fila, resolução do nome, POST /atendente e GET /atendentes.
import { describe, expect, it } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import { definirAtendente, type ArmazemAtendente, type LeadDoDono } from '../server/lib/hermes/atendente';
import { atendenteBodySchema, escolherAtendente, linhaAtendenteDono, modoAtendente, resolverAtendenteDono, type Atendente } from '../server/lib/hermes/puro';

const AGORA = new Date('2026-12-16T12:00:00.000Z');
const ativos: Atendente[] = [
  { nome: 'Ana Souza', userId: 7 }, { nome: 'Bruno Lima', userId: 0 }, { nome: 'Carla Dias', userId: 9 }, { nome: 'Carlos Reis', userId: 11 },
  { nome: 'Érica Pôrto', userId: 12 },
];

describe('modo do atendente (HERMES_ATENDENTE_MODO)', () => {
  it('ausente, vazio ou valor desconhecido → dono; "fila" (qualquer caixa) → fila', () => {
    expect(modoAtendente({})).toBe('dono');
    expect(modoAtendente({ HERMES_ATENDENTE_MODO: '' })).toBe('dono');
    expect(modoAtendente({ HERMES_ATENDENTE_MODO: 'dono' })).toBe('dono');
    expect(modoAtendente({ HERMES_ATENDENTE_MODO: 'xpto' })).toBe('dono');
    expect(modoAtendente({ HERMES_ATENDENTE_MODO: ' FILA ' })).toBe('fila');
  });
  it('modo dono NÃO sorteia: lead sem atendente fica sem atendente, em qualquer sorteio', () => {
    for (const s of [0, 0.5, 0.9999]) {
      expect(escolherAtendente(null, ativos, () => s, 'dono')).toBeNull();
      expect(escolherAtendente('  ', ativos, () => s, 'dono')).toBeNull();
    }
  });
  it('modo dono mantém o atendente que o lead já tem (inclusive fora do cadastro)', () => {
    expect(escolherAtendente('ana souza', ativos, () => 0, 'dono')).toEqual({ nome: 'Ana Souza', userId: 7 });
    expect(escolherAtendente('Vendedor Antigo', ativos, () => 0, 'dono')).toEqual({ nome: 'Vendedor Antigo', userId: 0 });
  });
  it('modo fila continua sorteando', () => {
    expect(escolherAtendente(null, ativos, () => 0, 'fila')?.nome).toBe('Ana Souza');
    expect(escolherAtendente(null, ativos, () => 0.5, 'fila')?.nome).toBe('Carla Dias');
    expect(escolherAtendente(null, ativos, () => 1, 'fila')?.nome).toBe('Érica Pôrto');
    const vistos = new Set<string>();
    for (let i = 0; i < 500; i++) vistos.add(escolherAtendente(null, ativos, Math.random, 'fila')!.nome);
    expect(vistos.size).toBe(ativos.length);
  });
  it('sem o 4º argumento o comportamento antigo (fila) é preservado', () => {
    expect(escolherAtendente(null, ativos, () => 0)?.nome).toBe('Ana Souza');
  });
});

describe('resolverAtendenteDono: nome digitado pelo dono', () => {
  it('nome completo, sem acento nem caixa', () => {
    expect(resolverAtendenteDono('ANA souza', ativos)).toEqual({ ok: true, atendente: ativos[0] });
    expect(resolverAtendenteDono('erica porto', ativos)).toEqual({ ok: true, atendente: ativos[4] });
  });
  it('só o primeiro nome, se único entre os ativos', () => {
    expect(resolverAtendenteDono('Bruno', ativos)).toEqual({ ok: true, atendente: ativos[1] });
    expect(resolverAtendenteDono('érica', ativos)).toEqual({ ok: true, atendente: ativos[4] });
  });
  it('primeiro nome repetido → ambíguo; nome completo resolve a ambiguidade', () => {
    const dois: Atendente[] = [{ nome: 'Carla Dias', userId: 9 }, { nome: 'Carla Melo', userId: 10 }];
    expect(resolverAtendenteDono('carla', dois)).toEqual({ ok: false, motivo: 'atendente_ambiguo' });
    expect(resolverAtendenteDono('Carla Melo', dois)).toEqual({ ok: true, atendente: dois[1] });
  });
  it('desconhecido, vazio ou só pedaço do meio → não encontrado', () => {
    expect(resolverAtendenteDono('Zeca', ativos)).toEqual({ ok: false, motivo: 'atendente_nao_encontrado' });
    expect(resolverAtendenteDono('   ', ativos)).toEqual({ ok: false, motivo: 'atendente_nao_encontrado' });
    expect(resolverAtendenteDono('Souza', ativos)).toEqual({ ok: false, motivo: 'atendente_nao_encontrado' });
    expect(resolverAtendenteDono('Ana', [])).toEqual({ ok: false, motivo: 'atendente_nao_encontrado' });
  });
});

describe('corpo de POST /api/hermes/atendente', () => {
  it('aceita telefone com DDI e nome; rejeita telefone inválido, nome vazio e campo extra', () => {
    expect(atendenteBodySchema.safeParse({ telefone: '5584999990000', atendente: ' Ana ' })).toMatchObject({ success: true, data: { atendente: 'Ana' } });
    expect(atendenteBodySchema.safeParse({ telefone: '123', atendente: 'Ana' }).success).toBe(false);
    expect(atendenteBodySchema.safeParse({ telefone: '5584999990000', atendente: '  ' }).success).toBe(false);
    expect(atendenteBodySchema.safeParse({ telefone: '5584999990000', atendente: 'Ana', x: 1 }).success).toBe(false);
  });
  it('nota de origem diz que foi o dono e a data', () => {
    expect(linhaAtendenteDono(AGORA, 'Ana Souza')).toBe('[2026-12-16T12:00:00.000Z] hermes/origem: atendente definido pelo dono em 2026-12-16: Ana Souza');
  });
});

// Armazém em memória com a MESMA regra do SQL (lead por telefone; tarefas Hermes abertas por telefone/CNPJ).
interface Linha { id: number; fone: string; cnpj: string | null; hermesTarefa: boolean; status: 'pending' | 'completed' | 'cancelled'; assigned: string | null; userId: number; notas: string[] }
function armazem(linhas: Linha[], vendedores: Atendente[] = ativos): ArmazemAtendente {
  return {
    achar: async (tel) => {
      const l = linhas.find((x) => !x.hermesTarefa && x.status !== 'cancelled' && tel.endsWith(x.fone));
      return l ? { id: l.id, cnpj: l.cnpj } : null;
    },
    ativos: async () => vendedores,
    aplicar: async (lead: LeadDoDono, a, tel) => {
      let n = 0;
      const lead0 = linhas.find((x) => x.id === lead.id)!;
      lead0.assigned = a.nome; lead0.userId = a.userId;
      for (const t of linhas) {
        if (t.hermesTarefa && t.status === 'pending' && (tel.endsWith(t.fone) || (lead.cnpj !== null && t.cnpj === lead.cnpj))) { t.assigned = a.nome; t.userId = a.userId; n++; }
      }
      return n;
    },
    nota: async (id, linha) => { linhas.find((x) => x.id === id)!.notas.push(linha); },
  };
}
const base = (): Linha[] => [
  { id: 1, fone: '84999990000', cnpj: '11222333000181', hermesTarefa: false, status: 'pending', assigned: null, userId: 0, notas: [] },
  { id: 2, fone: '84999990000', cnpj: null, hermesTarefa: true, status: 'pending', assigned: null, userId: 0, notas: [] },
  { id: 3, fone: '84999990000', cnpj: null, hermesTarefa: true, status: 'completed', assigned: null, userId: 0, notas: [] },
  { id: 4, fone: '', cnpj: '11222333000181', hermesTarefa: true, status: 'pending', assigned: 'Bruno Lima', userId: 0, notas: [] },
  { id: 5, fone: '84988887777', cnpj: null, hermesTarefa: false, status: 'pending', assigned: null, userId: 0, notas: [] },
  { id: 6, fone: '84999990000', cnpj: null, hermesTarefa: true, status: 'pending', assigned: null, userId: 0, notas: [] },
];

describe('definirAtendente (POST /api/hermes/atendente)', () => {
  it('200: define lead e tarefas abertas do Hermes (por telefone e por CNPJ); concluída e outro contato ficam intactos; grava a nota', async () => {
    const l = base();
    const r = await definirAtendente({ telefone: '5584999990000', atendente: 'ana' }, armazem(l), AGORA);
    expect(r).toEqual({ http: 200, corpo: { ok: true, atendente: 'Ana Souza', lead_id: 1, tarefas_atualizadas: 3 } });
    expect(l[0]).toMatchObject({ assigned: 'Ana Souza', userId: 7 });
    expect([l[1].assigned, l[3].assigned, l[5].assigned]).toEqual(['Ana Souza', 'Ana Souza', 'Ana Souza']);
    expect(l[2].assigned).toBeNull();
    expect(l[4].assigned).toBeNull();
    expect(l[0].notas).toEqual(['[2026-12-16T12:00:00.000Z] hermes/origem: atendente definido pelo dono em 2026-12-16: Ana Souza']);
  });
  it('200: o dono pode TROCAR o atendente já definido', async () => {
    const l = base();
    const arm = armazem(l);
    await definirAtendente({ telefone: '5584999990000', atendente: 'Ana' }, arm, AGORA);
    const r = await definirAtendente({ telefone: '5584999990000', atendente: 'Carla Dias' }, arm, AGORA);
    expect(r.corpo).toMatchObject({ ok: true, atendente: 'Carla Dias', tarefas_atualizadas: 3 });
    expect(l[0]).toMatchObject({ assigned: 'Carla Dias', userId: 9 });
    expect(l[1].assigned).toBe('Carla Dias');
    expect(l[0].notas).toHaveLength(2);
  });
  it('404: telefone sem lead (nada é gravado)', async () => {
    const l = base();
    const r = await definirAtendente({ telefone: '5511911112222', atendente: 'Ana' }, armazem(l), AGORA);
    expect(r).toEqual({ http: 404, corpo: { ok: false, motivo: 'lead_nao_encontrado' } });
    expect(l.every((x) => x.assigned !== 'Ana Souza')).toBe(true);
  });
  it('422 ambíguo (e prefixo parcial não casa): devolve as opções e não grava', async () => {
    const l = base();
    const r = await definirAtendente({ telefone: '5584999990000', atendente: 'Carl' }, armazem(l), AGORA);
    expect(r.http).toBe(422);
    expect(r.corpo).toMatchObject({ ok: false, motivo: 'atendente_nao_encontrado' });
    const r2 = await definirAtendente({ telefone: '5584999990000', atendente: 'Carla' }, armazem(l, [...ativos, { nome: 'Carla Melo', userId: 20 }]), AGORA);
    expect(r2).toEqual({ http: 422, corpo: { ok: false, motivo: 'atendente_ambiguo', opcoes: ['Ana Souza', 'Bruno Lima', 'Carla Dias', 'Carlos Reis', 'Érica Pôrto', 'Carla Melo'] } });
    expect(l[0].assigned).toBeNull();
    expect(l[0].notas).toEqual([]);
  });
  it('422 não encontrado: lista os nomes ativos', async () => {
    const r = await definirAtendente({ telefone: '5584999990000', atendente: 'Zeca' }, armazem(base()), AGORA);
    expect(r).toEqual({ http: 422, corpo: { ok: false, motivo: 'atendente_nao_encontrado', opcoes: ativos.map((a) => a.nome) } });
  });
});

describe('SQL das tarefas abertas do contato', () => {
  it('só pending, só tarefas do Hermes, por telefone OU CNPJ do lead', async () => {
    process.env.DATABASE_URL = process.env.DATABASE_URL || 'postgres://u:p@127.0.0.1:1/db';
    const { sqlTarefasAbertasDoContato } = await import('../server/lib/hermes/operacoes');
    const q = new PgDialect().sqlToQuery(sqlTarefasAbertasDoContato(['5584999990000', '558499990000'], '11222333000181'));
    expect(q.sql).toContain(`status = 'pending'`);
    expect(q.sql).toContain(`'hermes-tarefa' = ANY(tags)`);
    expect(q.sql).toContain('cnpj = $');
    expect(q.params).toEqual(['5584999990000', '558499990000', '11222333000181']);
    const semCnpj = new PgDialect().sqlToQuery(sqlTarefasAbertasDoContato(['5584999990000'], null));
    expect(semCnpj.sql).toContain('FALSE');
  });
});
