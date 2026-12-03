// 0.7.78: a consulta de compras com o CRM: o ServicoCrm de verdade contra o CRM falso (dados fictícios). Uma chamada por pedido,
// sem login nenhuma chamada, servidor antigo, lista cortada; e o cache de 30 minutos do painel (sem chamada dentro do prazo).

import { beforeEach, describe, expect, it } from 'vitest';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import { comprasDoServidor, mapaDeCompras } from '../src/shared/servico-compras';
import { ServicoCrm } from '../src/shared/servico-crm';
import { chaveDoCasamento } from '../src/shared/filtros-avancados';
import { METODOS_LEADS } from '../src/shared/leads';
import { limparCacheCompras, lerCacheCompras, obterCompras, VALIDADE_COMPRAS_MS } from '../src/sidepanel/compras-motor';
import { instalarChromeFalso } from './ajuda/chrome-falso';
import { BASE, criarCrmFalso, EMAIL, SENHA, task, type CrmFalso } from './ajuda/crm-falso';

let crm: CrmFalso;
let servico: ServicoCrm;
let agora = new Date('2026-12-03T15:00:00Z').getTime();
const CAMINHO = 'zapCrm.ultimasCompras';
const DIA = 86_400_000;
const iso = (diasAtras: number) => new Date(agora - diasAtras * DIA).toISOString();

async function entrar(): Promise<void> {
  await servico.definirUrl(BASE);
  expect((await servico.entrar(EMAIL, SENHA)).ok).toBe(true);
}

beforeEach(() => {
  instalarChromeFalso();
  limparCacheCompras();
  agora = new Date('2026-12-03T15:00:00Z').getTime();
  crm = criarCrmFalso(
    [
      task({ id: 1, title: 'Ana Mercearia - Mossoro - RN', phone: '84999990001' }),
      task({ id: 2, title: 'Bia Padaria', phone: '84999990002' }),
      task({ id: 3, title: 'Sem telefone', phone: null }),
    ],
    () => agora,
  );
  crm.compras.pedidos = [
    { taskId: 1, status: 'faturado', faturadoEm: iso(90) },
    { taskId: 1, status: 'faturado', faturadoEm: iso(62) },
    { taskId: 1, status: 'estimado', faturadoEm: null },
    { taskId: 2, status: 'estimado', faturadoEm: null },
  ];
  servico = new ServicoCrm(new RepositorioLocal(), crm.transporte, () => agora, async () => '');
});

describe('zapCrm.ultimasCompras: uma consulta', () => {
  it('contrato: o método existe no LeadsCRM e o caminho é zapCrm.ultimasCompras', () => {
    expect(METODOS_LEADS).toContain('ultimasCompras');
  });

  it('sem login: nenhuma chamada de rede', async () => {
    expect(await servico.ultimasCompras()).toMatchObject({ ok: false, situacao: 'sem-login' });
    expect(crm.requisicoes).toHaveLength(0);
  });

  it('com login: UMA chamada traz uma linha por telefone, com a última compra faturada', async () => {
    await entrar();
    const r = await servico.ultimasCompras();
    expect(crm.chamadas(CAMINHO)).toHaveLength(1);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.valor.em).toBe(agora);
    expect(r.valor.truncado).toBe(false);
    expect(r.valor.itens.map((i) => [i.telefone, i.ultimaCompraEm, i.totalPedidos])).toEqual([
      ['84999990001', iso(62), 2],
      ['84999990002', null, 0],
    ]);
    const mapa = mapaDeCompras(r.valor.itens);
    expect(mapa.get(chaveDoCasamento('+55 84 99999-0001') as string)?.totalPedidos).toBe(2);
  });

  it('servidor antigo (sem a consulta): falha com a explicação e sem quebrar', async () => {
    await entrar();
    crm.compras.semProcedure = true;
    const r = await servico.ultimasCompras();
    expect(r).toMatchObject({ ok: false, situacao: 'falhou' });
    if (!r.ok) expect(r.motivo).toMatch(/ainda não tem a consulta de compras/);
  });

  it('lista cortada pelo servidor: avisa', async () => {
    await entrar();
    crm.compras.truncado = true;
    const r = await servico.ultimasCompras();
    expect(r.ok && r.valor.truncado).toBe(true);
  });

  it('resposta fora do contrato é recusada; item estranho é ignorado', () => {
    expect(comprasDoServidor({ foo: 1 }, 1)).toBeNull();
    const v = comprasDoServidor({ itens: [{ telefone: 'abc', totalPedidos: 1 }, { telefone: '84999990001', ultimaCompraEm: 'lixo' }, { telefone: '84999990001', ultimaCompraEm: '2026-10-01T00:00:00.000Z', totalPedidos: 2, nomeCliente: 'x'.repeat(80) }] }, 5);
    expect(v?.itens).toHaveLength(1);
    expect(v?.itens[0].nomeCliente).toHaveLength(40);
  });
});

describe('cache de 30 minutos do painel', () => {
  it('dentro do prazo não chama o CRM de novo; depois de 30 minutos ou com "forçar", chama', async () => {
    await entrar();
    const relogio = { t: agora };
    const a = await obterCompras(servico, () => relogio.t);
    expect(a).toMatchObject({ ok: true, doCache: false });
    relogio.t += 29 * 60_000;
    const b = await obterCompras(servico, () => relogio.t);
    expect(b).toMatchObject({ ok: true, doCache: true });
    expect(crm.chamadas(CAMINHO)).toHaveLength(1);
    const c = await obterCompras(servico, () => relogio.t, true);
    expect(c).toMatchObject({ ok: true, doCache: false });
    expect(crm.chamadas(CAMINHO)).toHaveLength(2);
    relogio.t += VALIDADE_COMPRAS_MS + 1;
    expect(lerCacheCompras(relogio.t)).toBeNull();
    agora = relogio.t; // o relógio do serviço acompanha
    await obterCompras(servico, () => relogio.t);
    expect(crm.chamadas(CAMINHO)).toHaveLength(3);
  });

  it('falha não guarda cache; sem login não chama', async () => {
    expect(await obterCompras(servico, () => agora)).toMatchObject({ ok: false, situacao: 'sem-login' });
    expect(crm.requisicoes).toHaveLength(0);
    await entrar();
    crm.compras.semProcedure = true;
    expect(await obterCompras(servico, () => agora)).toMatchObject({ ok: false });
    expect(lerCacheCompras(agora)).toBeNull();
  });
});
