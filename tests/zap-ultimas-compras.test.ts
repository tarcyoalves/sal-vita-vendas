import { beforeEach, describe, expect, it, vi } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import { sql } from 'drizzle-orm';

// Última compra por telefone para a prévia do Vita Zap. Dados fictícios; o banco é mockado e o SQL é conferido.
const m = vi.hoisted(() => {
  process.env.JWT_SECRET = 'teste-jwt-secret-apenas-para-vitest-0123456789';
  return { fila: [] as unknown[][], wheres: [] as unknown[], limites: [] as number[], selects: 0 };
});
vi.mock('../server/db', () => {
  const cadeia = {
    select: () => {
      m.selects += 1;
      return cadeia;
    },
    from: () => cadeia,
    where: (w: unknown) => {
      m.wheres.push(w);
      return cadeia;
    },
    orderBy: () => cadeia,
    limit: (n: number) => {
      m.limites.push(n);
      return Promise.resolve(m.fila.shift() ?? []);
    },
  };
  return { db: cadeia, sql: vi.fn() };
});
vi.mock('../server/routers/tasks', () => ({
  userTaskFilter: vi.fn(async () => sql`FILTRO_DO_DONO`),
  meusLeadsFilter: vi.fn(async () => sql`FILTRO_MEUS`),
}));

import { zapCrmRouter } from '../server/routers/zapCrm';
import { consolidarUltimasCompras, LIMITE_ULTIMAS_COMPRAS, nomeCurto } from '../server/lib/zapUltimasCompras';

const chamador = (role: 'admin' | 'user') =>
  zapCrmRouter.createCaller({ user: { id: 7, email: 'a@b.c', name: 'Ana', role, mustChangePassword: false }, req: { headers: {} }, res: {} } as never);
const sqls = () => m.wheres.map((w) => new PgDialect().sqlToQuery(w as never).sql);

beforeEach(() => {
  m.fila = [];
  m.wheres = [];
  m.limites = [];
  m.selects = 0;
});

const tarefa = (id: number, title: string, phone: string | null, cnpj: string | null = null) => ({ id, title, phone, notes: null, cnpj });
const pedido = (o: Partial<{ taskId: number | null; cnpj: string; status: string; faturadoEm: string | null; criadoEm: string | null }>) => ({
  taskId: null, cnpj: '', status: 'faturado', faturadoEm: null, criadoEm: '2026-01-01T10:00:00.000Z', ...o,
});

describe('consolidarUltimasCompras (lógica pura)', () => {
  it('liga o pedido ao telefone pelo vínculo da tarefa ou pelo CNPJ e pega a última compra faturada', () => {
    const r = consolidarUltimasCompras(
      [tarefa(1, 'Mercearia Aurora - Mossoro - RN', '(84) 99999-0001', '11222333000144'), tarefa(2, 'Padaria Sol', '84988880002')],
      [
        pedido({ cnpj: '11.222.333/0001-44', faturadoEm: '2026-09-10T00:00:00.000Z' }),
        pedido({ cnpj: '11222333000144', faturadoEm: '2026-10-20T00:00:00.000Z' }),
        pedido({ taskId: 2, faturadoEm: null, criadoEm: '2026-08-01T00:00:00.000Z' }),
      ],
    );
    const aurora = r.itens.find((i) => i.telefone === '84999990001')!;
    expect(aurora.totalPedidos).toBe(2);
    expect(aurora.ultimaCompraEm?.toISOString()).toBe('2026-10-20T00:00:00.000Z');
    expect(aurora.nomeCliente).toBe('Mercearia Aurora');
    const padaria = r.itens.find((i) => i.telefone === '84988880002')!;
    expect(padaria.ultimaCompraEm?.toISOString()).toBe('2026-08-01T00:00:00.000Z'); // sem faturadoEm usa criadoEm, como o Radar
    expect(r.truncado).toBe(false);
  });

  it('pedido não faturado não é compra; lead sem compra volta com null e 0', () => {
    const r = consolidarUltimasCompras([tarefa(1, 'Ana', '84999990001', '11222333000144'), tarefa(2, 'Bia', '84999990002')], [pedido({ cnpj: '11222333000144', status: 'estimado' })]);
    const ana = r.itens.find((i) => i.nomeCliente === 'Ana')!;
    expect([ana.ultimaCompraEm, ana.totalPedidos, ana.pedidosEmAberto]).toEqual([null, 0, 1]);
    expect(r.itens.find((i) => i.nomeCliente === 'Bia')).toMatchObject({ ultimaCompraEm: null, totalPedidos: 0 });
  });

  it('um telefone com duas tarefas vira uma linha; lead sem telefone válido e pedido sem lead não entram', () => {
    const r = consolidarUltimasCompras(
      [tarefa(1, 'Ana', '84999990001'), tarefa(2, 'Ana duplicada', '+55 84 99999-0001'), tarefa(3, 'Sem fone', ' '), tarefa(4, 'Curto', '1234')],
      [pedido({ taskId: 99 }), pedido({ taskId: 2, faturadoEm: '2026-05-05T00:00:00.000Z' })],
    );
    expect(r.itens).toHaveLength(1);
    expect(r.itens[0]).toMatchObject({ telefone: '84999990001', totalPedidos: 1, nomeCliente: 'Ana' });
  });

  it('data inválida não vira compra com data; ordem: compra mais recente primeiro', () => {
    const r = consolidarUltimasCompras(
      [tarefa(1, 'A', '84999990001'), tarefa(2, 'B', '84999990002'), tarefa(3, 'C', '84999990003')],
      [pedido({ taskId: 1, faturadoEm: 'lixo', criadoEm: null }), pedido({ taskId: 2, faturadoEm: '2026-11-01T00:00:00.000Z' }), pedido({ taskId: 3, faturadoEm: '2026-03-01T00:00:00.000Z' })],
    );
    expect(r.itens.map((i) => i.nomeCliente)).toEqual(['B', 'C', 'A']);
    expect(r.itens[2]).toMatchObject({ ultimaCompraEm: null, totalPedidos: 1 });
  });

  it('limite com aviso de corte e nome curto', () => {
    const tarefas = Array.from({ length: 6 }, (_, i) => tarefa(i + 1, `Cliente ${i}`, `8499999000${i}`));
    const r = consolidarUltimasCompras(tarefas, [], 5);
    expect(r.itens).toHaveLength(5);
    expect(r.truncado).toBe(true);
    expect(LIMITE_ULTIMAS_COMPRAS).toBe(5000);
    expect(nomeCurto('x'.repeat(80))).toHaveLength(40);
    expect(nomeCurto('Loja - Natal - RN')).toBe('Loja');
  });
});

describe('zapCrm.ultimasCompras (fiação)', () => {
  it('devolve as linhas consolidadas com consultadoEm e usa só 3 leituras (vendedor, leads, pedidos)', async () => {
    m.fila = [[{ id: 5 }], [tarefa(1, 'Ana', '84999990001', '11222333000144')], [pedido({ cnpj: '11222333000144', faturadoEm: '2026-10-01T00:00:00.000Z' })]];
    const r = await chamador('user').ultimasCompras();
    expect(r.itens).toEqual([{ telefone: '84999990001', ultimaCompraEm: new Date('2026-10-01T00:00:00.000Z'), totalPedidos: 1, pedidosEmAberto: 0, nomeCliente: 'Ana' }]);
    expect(r.truncado).toBe(false);
    expect(r.consultadoEm).toBeInstanceOf(Date);
    expect(m.selects).toBe(3);
  });

  it('o SQL: leads do próprio atendente (inclusive admin), com telefone, fora cancelado não convertido; pedidos só do próprio vendedor', async () => {
    m.fila = [[{ id: 5 }], [], []];
    await chamador('admin').ultimasCompras();
    const [vendedor, leads, pedidos] = sqls();
    expect(vendedor).toMatch(/"user_id" = \$/);
    expect(leads).toMatch(/FILTRO_MEUS/);
    expect(leads).not.toMatch(/FILTRO_DO_DONO/);
    expect(leads).toMatch(/"phone"\), ''\) <> ''/);
    expect(leads).toMatch(/"converted_at" IS NOT NULL/);
    expect(pedidos).toMatch(/"seller_id" = \$/);
  });

  it('sem cadastro de vendedor não há pedidos: não consulta fat_orders e todos voltam sem compra', async () => {
    m.fila = [[], [tarefa(1, 'Ana', '84999990001')]];
    const r = await chamador('user').ultimasCompras();
    expect(m.selects).toBe(2);
    expect(r.itens[0]).toMatchObject({ ultimaCompraEm: null, totalPedidos: 0 });
  });

  it('truncado quando a leitura bate no teto', async () => {
    m.fila = [[{ id: 5 }], Array.from({ length: 20000 }, (_, i) => tarefa(i + 1, `c${i}`, `849${String(i).padStart(8, '0')}`)), []];
    const r = await chamador('user').ultimasCompras();
    expect(r.truncado).toBe(true);
    expect(r.itens).toHaveLength(LIMITE_ULTIMAS_COMPRAS);
  });
});
