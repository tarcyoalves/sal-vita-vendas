// 0.7.89 (pedido do dono: "preciso que seja tudo automatizado"): durante a campanha a leitura automática ao abrir a conversa fica parada (para não
// abrir o painel no meio de um envio). Por isso, depois que cada contato fica COMPLETO, com a conversa dele ainda aberta, a campanha lê o número.
// Dados fictícios.

import 'fake-indexeddb/auto';
import { describe, expect, it } from 'vitest';
import { abrirBanco, salvarCampanha, salvarConfig } from '../src/shared/banco';
import type { Campanha, ItemCampanha } from '../src/shared/campanha';
import { FILTROS_PADRAO } from '../src/shared/filtros';
import type { PedidoConteudo, RespostaConteudo } from '../src/shared/mensagens';
import { CONFIG_PADRAO } from '../src/shared/politica';
import { lerNumeroDepoisDoEnvio } from '../src/sidepanel/equipe';
import { Executor } from '../src/sidepanel/executor';

const AGORA = new Date('2026-12-08T13:00:00.000Z');
let n = 0;

async function montar(aposConcluir: (i: ItemCampanha) => Promise<void>, agendar: (fn: () => void, ms: number) => () => void = () => () => undefined) {
  const db = await abrirBanco(`num-depois-${Date.now()}-${(n += 1)}`);
  await salvarConfig(db, { ...CONFIG_PADRAO, numeroComMaisDe30Dias: true });
  const itens: ItemCampanha[] = ['Ana', 'Bia'].map((nome) => ({ chave: nome.toLowerCase(), nome, primeiroNome: nome, modelo: 'Oi {primeiroNome}', status: 'pendente', motivo: null, atualizadoEm: null }));
  const campanha: Campanha = { id: 'c1', nome: 'C', criadaEm: AGORA.toISOString(), aprovadaEm: AGORA.toISOString(), termoBusca: 'CLIENTE', filtros: FILTROS_PADRAO, modelos: [], status: 'pausada', motivoPausa: null, itens, problemasSeguidos: 0, ultimoEnvioEm: null, intervaloAtualSeg: null };
  await salvarCampanha(db, campanha);
  const ordem: string[] = [];
  const ex = new Executor(
    {
      db,
      pedir: async (p) => {
        if (p.tipo === 'abrirEColar') ordem.push(`abrir:${p.nome}`);
        return p.tipo === 'abrirEColar' ? { ok: true, idsAntes: [] } : { ok: true };
      },
      agora: () => AGORA,
      aleatorio: () => 0.5,
      agendar,
      obterEnvioAutomatico: () => false,
      aoEnviar: (item) => void ordem.push(`enviado:${item.nome}`),
      aposConcluir: async (item) => {
        ordem.push(`numero:${item.nome}`);
        await aposConcluir(item);
      },
    },
    campanha,
  );
  return { ex, ordem };
}

describe('campanha: lê o número depois de cada contato concluído', () => {
  it('depois do envio confirmado e ANTES do próximo contato', async () => {
    const t = await montar(async () => undefined);
    await t.ex.iniciar();
    await t.ex.aoReceberEvento({ tipo: 'vitaZap:envioDetectado', nome: 'Ana', texto: 'Oi Ana', textoConfere: true });
    expect(t.ordem.slice(0, 3)).toEqual(['abrir:Ana', 'enviado:Ana', 'numero:Ana']);
    expect(t.ex.atual.campanha.itens[0].status).toBe('enviado');
  });

  it('leitura que trava ou falha não segura nem derruba a campanha (teto de tempo)', async () => {
    const t = await montar(() => new Promise<void>(() => undefined), (fn) => { fn(); return () => undefined; });
    await t.ex.iniciar();
    await t.ex.aoReceberEvento({ tipo: 'vitaZap:envioDetectado', nome: 'Ana', texto: 'Oi Ana', textoConfere: true });
    expect(t.ex.atual.campanha.itens[0].status).toBe('enviado');
    const t2 = await montar(async () => { throw new Error('WhatsApp ocupado'); });
    await t2.ex.iniciar();
    await t2.ex.aoReceberEvento({ tipo: 'vitaZap:envioDetectado', nome: 'Ana', texto: 'Oi Ana', textoConfere: true });
    expect(t2.ex.atual.campanha.itens[0].status).toBe('enviado');
  });
});

describe('lerNumeroDepoisDoEnvio', () => {
  function repoFalso() {
    const contatos: Record<string, { id: string; nome: string; telefone?: string }> = {};
    const vistos: unknown[] = [];
    return {
      contatos,
      vistos,
      carregar: async () => ({ contatos }) as never,
      registrarContato: async (r: { nome: string; telefone?: string }) => {
        const id = `c${Object.keys(contatos).length + 1}`;
        contatos[id] = { id, nome: r.nome, ...(r.telefone ? { telefone: r.telefone } : {}) };
      },
      registrarVistos: async (itens: unknown[]) => void vistos.push(...itens),
    };
  }
  const resposta = (telefone?: string): RespostaConteudo => ({ ok: true, ...(telefone ? { telefone } : {}), motivoTelefone: telefone ? 'ok' : 'sem-numero' }) as RespostaConteudo;

  it('número já conhecido: não abre nada', async () => {
    const pedidos: PedidoConteudo[] = [];
    await lerNumeroDepoisDoEnvio({ repo: repoFalso() as never, telefoneDe: () => '5534999990001', pedir: async (p) => (pedidos.push(p), resposta('5534999990001')) }, { nome: 'Ana Cliente Teste', chave: 'ana' });
    expect(pedidos).toHaveLength(0);
  });

  it('cliente sem número: lê e guarda no contato', async () => {
    const repo = repoFalso();
    await lerNumeroDepoisDoEnvio({ repo: repo as never, telefoneDe: async () => null, pedir: async () => resposta('+55 34 99999-0002') }, { nome: 'Ana Cliente Teste', chave: 'ana' });
    expect(Object.values(repo.contatos)[0]).toMatchObject({ nome: 'Ana Cliente Teste', telefone: expect.stringMatching(/^55349?99990002$/) });
  });

  it('contato que não é cliente: só na memória de telefones', async () => {
    const repo = repoFalso();
    await lerNumeroDepoisDoEnvio({ repo: repo as never, telefoneDe: async () => null, pedir: async () => resposta('5534999990003') }, { nome: 'Tio Teste', chave: 'tio' });
    expect(Object.keys(repo.contatos)).toHaveLength(0);
    expect(repo.vistos).toEqual([{ ref: { nome: 'Tio Teste', telefone: '5534999990003' } }]);
  });

  it('sem número ou erro: não grava e não lança', async () => {
    const repo = repoFalso();
    await lerNumeroDepoisDoEnvio({ repo: repo as never, telefoneDe: async () => null, pedir: async () => resposta() }, { nome: 'Ana Cliente Teste', chave: 'ana' });
    await lerNumeroDepoisDoEnvio({ repo: repo as never, telefoneDe: async () => null, pedir: async () => { throw new Error('x'); } }, { nome: 'Ana Cliente Teste', chave: 'ana' });
    expect(Object.keys(repo.contatos)).toHaveLength(0);
  });
});
