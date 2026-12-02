// 0.7.72: regras puras do funil sincronizado (dados fictícios): leitura defensiva do que o servidor devolve, casamento do contato do servidor com o local
// (telefone quando os dois têm, senão hash do nome), plano da mescla (servidor vence; contato de outro atendente não vira contato local), pendência por
// contato (marcada na mesma gravação da fase), reversão de recusa, textos em português e o estado guardado.

import { describe, expect, it } from 'vitest';
import { aplicarFunil, definirFase, restaurarFase, type EntradaFunil } from '../src/shared/crm-contatos';
import { sanearDados } from '../src/shared/crm-store';
import { dadosVazios } from '../src/shared/crm-store';
import type { Contato, DadosCrm } from '../src/shared/crm-tipos';
import { hashDoNome } from '../src/shared/equipe';
import {
  acharPorIdentidade,
  alvoDeEnvio,
  contarPendentes,
  ehMotivoDeDono,
  espelhoDasPendencias,
  frasearMotivo,
  indiceDeIdentidade,
  itemParaSalvar,
  listaDoServidor,
  normalizarEstadoFunil,
  planejarMescla,
  resultadoSalvarDoServidor,
  textoEvento,
  textoPendentes,
  textoResponsavel,
  textoResumo,
  type ItemRemoto,
} from '../src/shared/funil-remoto';
import { contato, porId } from './ajuda/fabrica';

const T0 = Date.parse('2026-12-02T12:00:00Z');
const dados = (...cs: Contato[]): DadosCrm => ({ ...dadosVazios(), contatos: porId(...cs) });
const remoto = (nome: string, extra: Partial<ItemRemoto> = {}): ItemRemoto => ({ telefone: null, nomeHash: hashDoNome(nome), nome, fase: 'negociando', faseDesde: '2026-11-20T10:00:00.000Z', responsavelUserId: 7, responsavelNome: 'Ana', meu: true, ...extra });
const EU = { userId: 7, nome: 'Ana', meu: true };

describe('leitura defensiva do que o servidor devolve', () => {
  it('lista: datas viram ISO, item sem hash ou com fase inválida é descartado, truncado é lido', () => {
    const l = listaDoServidor({ itens: [{ telefone: '558499990000', nomeHash: 'a'.repeat(16), nome: ' Ana ', fase: 'novo', faseDesde: new Date('2026-11-01T00:00:00Z'), responsavelUserId: 7, responsavelNome: 'Ana', meu: true }, { nomeHash: '', fase: 'novo' }, { nomeHash: 'b'.repeat(16), fase: 'inventada' }], truncado: true }, T0);
    expect(l?.truncado).toBe(true);
    expect(l?.itens).toHaveLength(1);
    expect(l?.itens[0]).toMatchObject({ telefone: '558499990000', nome: 'Ana', fase: 'novo', faseDesde: '2026-11-01T00:00:00.000Z', meu: true });
    expect(listaDoServidor('lixo', T0)).toBeNull();
    expect(listaDoServidor({ semItens: true }, T0)).toBeNull();
  });

  it('resultado do salvar: ok e recusado, com o responsável e se é o usuário logado', () => {
    const r = resultadoSalvarDoServidor({ itens: [{ i: 0, status: 'ok', fase: 'novo', faseDesde: new Date(T0), responsavelUserId: 7, responsavelNome: 'Ana' }, { i: 1, status: 'recusado', motivo: 'já é acompanhado por Bruno', fase: 'negociando', faseDesde: new Date(T0), responsavelUserId: 8, responsavelNome: 'Bruno' }, { i: 'x' }] }, 7);
    expect(r).toHaveLength(2);
    expect(r?.[0].responsavel).toEqual({ userId: 7, nome: 'Ana', meu: true });
    expect(r?.[1]).toMatchObject({ status: 'recusado', motivo: 'já é acompanhado por Bruno', responsavel: { userId: 8, nome: 'Bruno', meu: false } });
  });

  it('o item enviado leva telefone canônico (com +55 só quando preciso) e hash; sem fase não leva data', () => {
    expect(itemParaSalvar({ nome: 'Ana', telefone: '5584999990000' }, 'novo', '2026-11-01T00:00:00.000Z')).toMatchObject({ telefone: '558499990000', nomeHash: hashDoNome('Ana'), fase: 'novo', faseDesde: '2026-11-01T00:00:00.000Z' });
    const sem = itemParaSalvar({ nome: 'Ana' }, null, '2026-11-01T00:00:00.000Z');
    expect(sem.faseDesde).toBeUndefined();
    expect(sem.telefone).toBeUndefined();
  });
});

describe('casar o contato do servidor com o contato local', () => {
  const ana = contato('Ana', { telefone: '558499990000' });
  const anaSemTel = contato('Ana Souza');
  const outraAna = contato('Ana', { telefone: '558488880000', id: 'id-outra-ana' });

  it('os dois com telefone: vale o telefone (mesmo nome, outro telefone NÃO é o mesmo contato)', () => {
    const ind = indiceDeIdentidade(dados(ana, outraAna));
    expect(acharPorIdentidade(ind, { telefone: '558499990000', nomeHash: hashDoNome('Ana') })?.id).toBe(ana.id);
    expect(acharPorIdentidade(ind, { telefone: '558477770000', nomeHash: hashDoNome('Ana') })).toBeUndefined();
  });

  it('um dos lados sem telefone: vale o hash do nome (inclusive de nomes antigos, os aliases)', () => {
    const renomeado = contato('Ana Souza Nova', { aliases: ['ana souza', 'ana souza nova'] });
    const ind = indiceDeIdentidade(dados(anaSemTel, renomeado));
    expect(acharPorIdentidade(ind, { telefone: null, nomeHash: hashDoNome('Ana Souza') })?.id).toBeDefined();
    expect(acharPorIdentidade(ind, { telefone: '558411110000', nomeHash: hashDoNome('Ana Souza') })?.id).toBeDefined();
    expect(acharPorIdentidade(ind, { telefone: null, nomeHash: hashDoNome('Zé') })).toBeUndefined();
  });
});

describe('mescla: o servidor vence', () => {
  it('contato local casado recebe fase, data e responsável; contato do servidor sem par e do usuário vira contato com o nome do servidor', () => {
    const local = contato('Ana', { fase: 'novo', faseDesde: '2026-11-01T00:00:00.000Z', responsavel: EU });
    const plano = planejarMescla(dados(local), { itens: [remoto('Ana', { fase: 'fechado' }), remoto('Padaria Sol', { telefone: '558433330000' })], truncado: false, em: T0 });
    expect(plano.entradas).toEqual([
      { tipo: 'servidor', contatoId: local.id, fase: 'fechado', faseDesde: '2026-11-20T10:00:00.000Z', responsavel: EU },
      { tipo: 'servidor', criar: { nome: 'Padaria Sol', telefone: '558433330000' }, fase: 'negociando', faseDesde: '2026-11-20T10:00:00.000Z', responsavel: EU },
    ]);
    expect(plano.outros).toEqual([]);
    expect(plano.viuDeOutros).toBe(false);
  });

  it('contato de OUTRO atendente sem par local vai para "outros" (não cria contato) e marca o usuário como gestor', () => {
    const plano = planejarMescla(dados(), { itens: [remoto('Mercado Mar', { meu: false, responsavelUserId: 8, responsavelNome: 'Bruno' })], truncado: false, em: T0 });
    expect(plano.entradas).toEqual([]);
    expect(plano.outros.map((o) => o.nome)).toEqual(['Mercado Mar']);
    expect(plano.viuDeOutros).toBe(true);
  });

  it('local com fase conhecido pelo CRM e ausente de uma listagem COMPLETA perde a fase; se a lista veio cortada, nada é removido; pendente nunca é tocado', () => {
    const sumiu = contato('Sumiu', { fase: 'novo', responsavel: EU });
    const pendente = contato('Pendente', { fase: 'perdido', responsavel: EU, pendenteFunil: { fase: 'perdido', antes: { fase: 'novo' }, desde: T0 } });
    const soLocal = contato('So Local', { fase: 'novo' });
    const completa = planejarMescla(dados(sumiu, pendente, soLocal), { itens: [], truncado: false, em: T0 });
    expect(completa.entradas).toEqual([{ tipo: 'limpar', contatoId: sumiu.id }]);
    expect(planejarMescla(dados(sumiu), { itens: [], truncado: true, em: T0 }).entradas).toEqual([]);
  });

  it('item de fase nula (saiu do funil) limpa o contato local', () => {
    const l = contato('Ana', { fase: 'novo', responsavel: EU });
    const plano = planejarMescla(dados(l), { itens: [remoto('Ana', { fase: null, faseDesde: null })], truncado: false, em: T0 });
    expect(plano.entradas).toEqual([{ tipo: 'servidor', contatoId: l.id, fase: null, responsavel: null }]);
  });
});

describe('pendência por contato', () => {
  it('só marca pendência em contato que o CRM já conhece; voltar ao estado confirmado apaga a marca', () => {
    const novo = contato('Novo');
    definirFase(novo, 'novo', T0);
    expect(novo.pendenteFunil).toBeUndefined();
    expect(contarPendentes(dados(novo))).toBe(1); // tem fase e o CRM não o conhece: sobe na primeira sincronização

    const c = contato('Ana', { fase: 'novo', faseDesde: '2026-11-01T00:00:00.000Z', responsavel: EU });
    expect(contarPendentes(dados(c))).toBe(0);
    definirFase(c, 'negociando', T0);
    expect(c.pendenteFunil).toMatchObject({ fase: 'negociando', antes: { fase: 'novo', faseDesde: '2026-11-01T00:00:00.000Z' } });
    definirFase(c, 'fechado', T0 + 1000);
    expect(c.pendenteFunil).toMatchObject({ fase: 'fechado', antes: { fase: 'novo' }, desde: T0 });
    expect(alvoDeEnvio(c)).toMatchObject({ fase: 'fechado' });
    restaurarFase(c, { fase: 'novo', faseDesde: '2026-11-01T00:00:00.000Z' }, T0 + 2000);
    expect(c.pendenteFunil).toBeUndefined();
    definirFase(c, null, T0 + 3000);
    expect(alvoDeEnvio(c)).toEqual({ fase: null });
    expect(espelhoDasPendencias(dados(c))).toEqual([expect.objectContaining({ contatoId: c.id, fase: null })]);
  });

  it('o contato sai do saneamento com responsável e pendência intactos; pendência sem responsável é descartada', () => {
    const c = contato('Ana', { fase: 'novo', responsavel: { userId: 8, nome: 'Bruno', meu: false }, pendenteFunil: { fase: 'novo', antes: {}, desde: T0 } });
    const lido = sanearDados({ contatos: { [c.id]: JSON.parse(JSON.stringify(c)) } }).contatos?.[c.id];
    expect(lido?.responsavel).toEqual({ userId: 8, nome: 'Bruno', meu: false });
    expect(lido?.pendenteFunil).toMatchObject({ fase: 'novo', desde: T0 });
    const sem = sanearDados({ contatos: { [c.id]: { ...JSON.parse(JSON.stringify(c)), responsavel: undefined } } }).contatos?.[c.id];
    expect(sem?.pendenteFunil).toBeUndefined();
  });
});

describe('aplicar o que o CRM respondeu', () => {
  const aplicar = (d: DadosCrm, ...e: EntradaFunil[]) => aplicarFunil(d, e, T0);

  it('confirmado: grava o responsável e apaga a pendência igual ao que foi enviado; se o usuário mudou de novo no meio, a nova mudança continua pendente', () => {
    const c = contato('Ana', { fase: 'novo', faseDesde: '2026-11-01T00:00:00.000Z', responsavel: EU });
    definirFase(c, 'negociando', T0);
    const enviado = { fase: 'negociando' as const, faseDesde: c.faseDesde };
    const d = dados(c);
    aplicar(d, { tipo: 'confirmado', contatoId: c.id, enviado, responsavel: EU });
    expect(d.contatos[c.id].pendenteFunil).toBeUndefined();

    definirFase(c, 'fechado', T0 + 5000);
    const d2 = dados(c);
    aplicar(d2, { tipo: 'confirmado', contatoId: c.id, enviado: { fase: 'negociando', faseDesde: enviado.faseDesde }, responsavel: EU });
    expect(d2.contatos[c.id].pendenteFunil).toMatchObject({ fase: 'fechado' });
  });

  it('recusado: volta ao estado anterior, guarda o motivo e passa a mostrar o outro responsável', () => {
    const c = contato('Ana');
    definirFase(c, 'negociando', T0);
    const d = dados(c);
    const r = aplicar(d, { tipo: 'recusado', contatoId: c.id, enviado: { fase: 'negociando', faseDesde: c.faseDesde }, antes: {}, motivo: 'Já é acompanhado por Bruno.', responsavel: { userId: 8, nome: 'Bruno', meu: false } });
    expect(r.recusados).toBe(1);
    expect(d.contatos[c.id].fase).toBeUndefined();
    expect(d.contatos[c.id].recusaFunil?.motivo).toBe('Já é acompanhado por Bruno.');
    expect(textoResponsavel(d.contatos[c.id].responsavel)).toBe('Responsável: Bruno');
  });

  it('servidor: o que está pendente de envio não é sobrescrito; "esquecer" tira só o que o CRM sabia', () => {
    const c = contato('Ana', { fase: 'perdido', responsavel: EU, pendenteFunil: { fase: 'perdido', antes: { fase: 'novo' }, desde: T0 } });
    const d = dados(c);
    aplicar(d, { tipo: 'servidor', contatoId: c.id, fase: 'novo', responsavel: EU });
    expect(d.contatos[c.id].fase).toBe('perdido');
    aplicar(d, { tipo: 'esquecer', contatoId: c.id });
    expect(d.contatos[c.id]).toMatchObject({ fase: 'perdido' });
    expect(d.contatos[c.id].responsavel).toBeUndefined();
    expect(d.contatos[c.id].pendenteFunil).toBeUndefined();
  });

  it('transferido: sem manter a fase, o contato sai do quadro; mantendo (gestor), fica com o outro responsável', () => {
    const a = contato('Ana', { fase: 'novo', responsavel: EU });
    const b = contato('Bia', { fase: 'novo', responsavel: EU });
    const d = dados(a, b);
    aplicar(d, { tipo: 'transferido', contatoId: a.id, responsavel: { userId: 8, nome: 'Bruno', meu: false }, manterFase: false }, { tipo: 'transferido', contatoId: b.id, responsavel: { userId: 8, nome: 'Bruno', meu: false }, manterFase: true });
    expect(d.contatos[a.id].fase).toBeUndefined();
    expect(d.contatos[a.id].responsavel?.nome).toBe('Bruno');
    expect(d.contatos[b.id].fase).toBe('novo');
  });
});

describe('textos em português', () => {
  it('resumo da sincronização, pendentes, responsável e motivo', () => {
    expect(textoResumo({ enviados: 12, recusados: 2, vieram: 3 })).toBe('12 enviados ao CRM, 2 já eram de outro atendente, 3 vieram do CRM');
    expect(textoResumo({ enviados: 1, recusados: 1, vieram: 1 })).toBe('1 enviado ao CRM, 1 já era de outro atendente, 1 veio do CRM');
    expect(textoResumo({ enviados: 0, recusados: 0, vieram: 0 })).toMatch(/Nada novo/);
    expect(textoPendentes(1)).toBe('1 pendente de envio');
    expect(textoPendentes(3)).toBe('3 pendentes de envio');
    expect(textoResponsavel({ userId: 7, nome: 'Ana', meu: true })).toBe('Responsável: você');
    expect(textoResponsavel({ userId: 8, nome: 'Bruno', meu: false })).toBe('Responsável: Bruno');
    expect(textoResponsavel({ userId: 9, nome: null, meu: false })).toBe('Responsável: outro atendente');
    expect(textoResponsavel(undefined)).toBeNull();
    expect(frasearMotivo('já é acompanhado por Bruno')).toBe('Já é acompanhado por Bruno.');
    expect(ehMotivoDeDono('já é acompanhado por Bruno')).toBe(true);
    expect(ehMotivoDeDono('este contato acabou de ser marcado por outra pessoa; atualize a lista')).toBe(false);
  });

  it('linha do histórico', () => {
    const rot = (f: string | null) => (f ? f.toUpperCase() : 'sem etapa');
    const base = { deNome: null, paraNome: null, obs: null, autorNome: null, quando: T0 };
    expect(textoEvento({ ...base, tipo: 'fase', faseDe: 'novo', fasePara: 'fechado' }, rot)).toBe('NOVO → FECHADO');
    expect(textoEvento({ ...base, tipo: 'fase', faseDe: null, fasePara: 'novo' }, rot)).toBe('Entrou em NOVO');
    expect(textoEvento({ ...base, tipo: 'fase', faseDe: 'novo', fasePara: null }, rot)).toBe('Saiu do funil (era NOVO)');
    expect(textoEvento({ ...base, tipo: 'transferencia', faseDe: 'novo', fasePara: 'novo', deNome: 'Ana', paraNome: 'Bruno' }, rot)).toBe('Transferido de Ana para Bruno');
  });
});

describe('estado guardado', () => {
  it('normaliza lixo e preserva o que vale', () => {
    expect(normalizarEstadoFunil(undefined).pendentes).toEqual([]);
    const e = normalizarEstadoFunil({ usuarioId: 7, sincronizadoEm: '2026-12-02T12:00:00.000Z', listouEm: 'lixo', viuDeOutros: true, pendentes: [{ contatoId: 'a', nome: 'Ana', fase: null, desde: 1 }, { contatoId: 'b' }], outros: [{ nomeHash: 'c'.repeat(16), fase: 'novo', nome: 'Z', meu: false }] });
    expect(e).toMatchObject({ usuarioId: 7, sincronizadoEm: '2026-12-02T12:00:00.000Z', listouEm: null, viuDeOutros: true });
    expect(e.pendentes).toEqual([{ contatoId: 'a', nome: 'Ana', fase: null, desde: 1 }]);
    expect(e.outros).toHaveLength(1);
  });
});
