// 0.7.93: decisão explícita do dono (admin):
//  1. Campanha enviada por OUTRO atendente (meu: false) NÃO bloqueia mais (vários atendentes podem abordar os mesmos clientes).
//  2. Campanha enviada pelo PRÓPRIO atendente (neste ou em outro computador seu, meu: true) CONTINUA bloqueando pelos 14 dias.
//  3. "Não enviar mais" (opt-out) de qualquer atendente CONTINUA bloqueando.
//  4. Na Prévia, contatos cuja conversa saiu do WhatsApp Web com telefone conhecido entram normalmente mesmo sem filtro de região/compra.

import 'fake-indexeddb/auto';
import { beforeEach, describe, expect, it } from 'vitest';
import { abrirBanco, type Banco } from '../src/shared/banco';
import type { ContatoVarrido } from '../src/shared/contatos';
import { hashDoNome, maisRecenteMeuNaEquipe, motivoContatoDaEquipe } from '../src/shared/equipe';
import { aplicarFiltros, FILTROS_PADRAO } from '../src/shared/filtros';
import { chaveContato } from '../src/shared/nomes';
import { ServicoCrm } from '../src/shared/servico-crm';
import {
  atualizarContatados,
  conferirEquipeAntesDeEnviar,
  contatadoPelaEquipe,
  zerarEstadoDaEquipe,
  type DependenciasEquipe,
} from '../src/sidepanel/sincronia-equipe';
import { BASE, criarArmazemMemoria, criarCrmFalso, EMAIL, SENHA, type CrmFalso } from './ajuda/crm-falso';

const AGORA = new Date('2026-12-10T14:00:00.000Z');
let n = 0;

function contato(nome: string, extra: Partial<ContatoVarrido> = {}): ContatoVarrido {
  return {
    chave: chaveContato(nome),
    nome,
    rotuloData: '23/10/2026',
    ultimaConversa: '2026-10-23',
    revisarData: null,
    soNumero: false,
    pareceGrupo: false,
    temConversa: true,
    duplicado: false,
    varridoEm: AGORA.toISOString(),
    ...extra,
  };
}

describe('0.7.93: trava de campanha só para envios próprios', () => {
  let crm: CrmFalso;
  let db: Banco;
  let d: DependenciasEquipe;

  beforeEach(async () => {
    zerarEstadoDaEquipe();
    crm = criarCrmFalso([], () => AGORA.getTime());
    const servico = new ServicoCrm(criarArmazemMemoria(), crm.transporte, () => AGORA.getTime());
    await servico.definirUrl(BASE);
    await servico.entrar(EMAIL, SENHA); // userId = 7
    db = await abrirBanco(`trava-093-${Date.now()}-${(n += 1)}`);
    d = { db, repo: servico, telefoneDe: () => null, agora: () => AGORA };
  });

  it('maisRecenteMeuNaEquipe ignora envios de outro atendente e pega o próprio mesmo quando outro falou depois', () => {
    const m = maisRecenteMeuNaEquipe([
      { i: 0, tipo: 'campanha', enviadoEm: Date.parse('2026-12-05T12:00:00Z'), meu: true },
      { i: 0, tipo: 'campanha', enviadoEm: Date.parse('2026-12-09T12:00:00Z'), meu: false },
    ]);
    expect(m).toEqual({ em: '2026-12-05T12:00:00.000Z', tipo: 'campanha', meu: true });
    expect(maisRecenteMeuNaEquipe([{ i: 0, tipo: 'campanha', enviadoEm: Date.parse('2026-12-09T12:00:00Z'), meu: false }])).toBeNull();
  });

  it('outro atendente mandou campanha há 2 dias: contato ENTRA na prévia e fica LIVRE no Executor', async () => {
    crm.equipe.envios.push({
      chave: 'n:x',
      telefone: null,
      nomeHash: hashDoNome('Cliente Ficticio Sul'),
      tipo: 'campanha',
      enviadoEm: new Date(AGORA.getTime() - 2 * 86_400_000),
      userId: 3, // outro atendente
    });

    await atualizarContatados(d, [{ nome: 'Cliente Ficticio Sul', chave: chaveContato('Cliente Ficticio Sul') }], { forcar: true });
    expect(contatadoPelaEquipe().size).toBe(0);

    const avaliados = aplicarFiltros([contato('Cliente Ficticio Sul')], { ...FILTROS_PADRAO, contem: ['CLIENTE'], ultimaConversaAntesDe: '2026-11-10' }, {
      agora: AGORA,
      naoEnviar: new Set(),
      ultimoEnvioPorChave: new Map(),
      contatadoPelaEquipePorChave: contatadoPelaEquipe(),
    });
    expect(avaliados[0].decisao.situacao).toBe('incluido');

    const conf = await conferirEquipeAntesDeEnviar(d, { nome: 'Cliente Ficticio Sul', chave: chaveContato('Cliente Ficticio Sul') }, 14);
    expect(conf).toEqual({ tipo: 'livre' });
  });

  it('o próprio atendente mandou campanha há 2 dias (em outro PC): continua BLOQUEADO na prévia e no Executor', async () => {
    crm.equipe.envios.push({
      chave: 'n:x',
      telefone: null,
      nomeHash: hashDoNome('Cliente Ficticio Norte'),
      tipo: 'campanha',
      enviadoEm: new Date(AGORA.getTime() - 2 * 86_400_000),
      userId: 7, // mesmo usuário em outro computador
    });

    await atualizarContatados(d, [{ nome: 'Cliente Ficticio Norte', chave: chaveContato('Cliente Ficticio Norte') }], { forcar: true });
    expect(contatadoPelaEquipe().has(chaveContato('Cliente Ficticio Norte'))).toBe(true);

    const avaliados = aplicarFiltros([contato('Cliente Ficticio Norte')], { ...FILTROS_PADRAO, contem: ['CLIENTE'], ultimaConversaAntesDe: '2026-11-10' }, {
      agora: AGORA,
      naoEnviar: new Set(),
      ultimoEnvioPorChave: new Map(),
      contatadoPelaEquipePorChave: contatadoPelaEquipe(),
    });
    expect(avaliados[0].decisao).toEqual({
      situacao: 'excluido',
      motivo: 'recebeu campanha há 2 dia(s) em outro computador seu (mínimo 14)',
    });

    const conf = await conferirEquipeAntesDeEnviar(d, { nome: 'Cliente Ficticio Norte', chave: chaveContato('Cliente Ficticio Norte') }, 14);
    expect(conf).toMatchObject({ tipo: 'bloqueado', status: 'pulado' });
    expect(motivoContatoDaEquipe({ em: new Date(AGORA.getTime() - 2 * 86_400_000).toISOString(), tipo: 'campanha', meu: true }, AGORA, 14)).toContain('por você em outro computador');
  });

  it('"Não enviar mais" marcado por outro atendente continua bloqueando normalmente', async () => {
    crm.equipe.optOuts.push({
      chave: 'n:x',
      telefone: null,
      nomeHash: hashDoNome('Cliente Ficticio Leste'),
      nome: 'Cliente Ficticio Leste',
      userId: 3,
      origem: 'manual',
      criadoEm: AGORA,
    });
    const conf = await conferirEquipeAntesDeEnviar(d, { nome: 'Cliente Ficticio Leste', chave: chaveContato('Cliente Ficticio Leste') }, 14);
    expect(conf).toMatchObject({ tipo: 'bloqueado', status: 'nao_enviar' });
  });

  it('contato que saiu do WhatsApp Web com telefone conhecido entra quando telefonePorChave é fornecido', () => {
    const c = contato('Cliente Ficticio Antigo', { saiuDoWhatsappEm: '2026-12-01T12:00:00.000Z' });
    const comTel = aplicarFiltros([c], { ...FILTROS_PADRAO, contem: ['CLIENTE'], ultimaConversaAntesDe: '2026-11-10' }, {
      agora: AGORA,
      naoEnviar: new Set(),
      ultimoEnvioPorChave: new Map(),
      telefonePorChave: new Map([[c.chave, '5584999990000']]),
    });
    expect(comTel[0].decisao.situacao).toBe('incluido');
  });
});
