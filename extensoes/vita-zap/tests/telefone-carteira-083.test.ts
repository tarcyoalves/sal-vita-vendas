// 0.7.83: o que a faixa do WhatsApp sabe (o lead da conversa) chega à Carteira do CRM: taskId e telefone. Núcleo de ponta a ponta (ServicoCrm real + CRM falso +
// storage falso). Dados fictícios. Reproduz o caso do dono: contato com etiqueta de cliente, sem telefone, cuja conversa mostra o lead vinculado na faixa.

import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cancelarEnvioAgendado, enviarCarteira, repoDaCarteira, type DepsCarteira } from '../src/shared/carteira-sync';
import { taskIdDoContato, telefonesDeLeads } from '../src/shared/carteira-remoto';
import { aplicarTelefonesDeLeads } from '../src/shared/carteira-contatos';
import { CHAVES_CRM } from '../src/shared/crm-remoto';
import type { Etiqueta } from '../src/shared/crm-tipos';
import { criarRepositorioCRM } from '../src/shared/repositorio-crm';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import { ServicoCrm } from '../src/shared/servico-crm';
import { instalarChromeFalso, type ChromeFalso } from './ajuda/chrome-falso';
import { BASE, criarCrmFalso, EMAIL, SENHA, type CrmFalso, type TaskFalsa } from './ajuda/crm-falso';
import { contato, gravadoPorNome, porId } from './ajuda/fabrica';

const T0 = Date.parse('2026-12-03T15:00:00.000Z');
const ETQ_CLIENTE: Etiqueta = { id: 'e-sal', nome: 'Sal refinado 30x1 kg', cor: '#16a34a', crmId: 1 };
const LEAD: TaskFalsa = { id: 77, title: 'GTEX - GUILHERME / RAILA - ITUPEVA - SP', phone: '11993755815', notes: '11 99375-5815', tags: ['Acompanhar'], reminderDate: new Date(T0 + 86_400_000), reminderEnabled: true, status: 'pending', lastContactedAt: null, contactCount: 0, convertedAt: null };
const NOME = 'Guilherme Cliente Gtex';

let chrome: ChromeFalso;
let crm: CrmFalso;
let servico: ServicoCrm;
let repo: ReturnType<typeof criarRepositorioCRM>;

async function preparar(contatos = [contato(NOME, { etiquetas: ['e-sal'], aliases: ['guilherme cliente gtex', 'guilherme gtex cliente'] })]): Promise<void> {
  chrome = instalarChromeFalso({ 'vz.contatos': porId(...contatos), 'vz.etiquetas': [ETQ_CLIENTE] });
  crm = criarCrmFalso([{ ...LEAD }], () => T0);
  crm.papel = 'user';
  const local = new RepositorioLocal(() => T0);
  servico = new ServicoCrm(local, crm.transporte, () => T0);
  repo = criarRepositorioCRM(local, servico, () => T0);
  await servico.definirUrl(BASE);
  expect((await servico.entrar(EMAIL, SENHA)).ok).toBe(true);
}
const dep = (): DepsCarteira => ({ repo: repoDaCarteira(repo) as NonNullable<ReturnType<typeof repoDaCarteira>>, agora: () => T0 });
const itens = (): Array<Record<string, unknown>> => crm.chamadas('zapCarteira.sincronizar').flatMap((c) => (c.entrada as { itens: Array<Record<string, unknown>> }).itens);
const vinculos = () => (chrome.dados.get(CHAVES_CRM.vinculos) ?? {}) as Record<string, number>;

beforeEach(() => cancelarEnvioAgendado());
afterEach(() => cancelarEnvioAgendado());

describe('o lead que a faixa mostra chega à Carteira', () => {
  it('CASO DO DONO: vínculo guardado pelo nome da CONVERSA (alias do contato) e contato sem telefone: o item sai com taskId e com o telefone do lead', async () => {
    await preparar();
    // A faixa vinculou pelo nome com que a conversa aparece (não é o nome guardado no contato). Sem telefone: só a chave de nome.
    expect((await servico.vincularLead({ nome: 'Guilherme Gtex Cliente' }, 77)).ok).toBe(true);
    expect(Object.keys(vinculos())).toEqual(['nome:guilherme gtex cliente']);
    // Antes da 0.7.83 a Carteira procurava só pelo nome guardado no contato: taskId nulo e nenhum telefone.
    expect(taskIdDoContato({ id: 'x', nome: NOME }, vinculos())).toBeNull();
    const r = await enviarCarteira(dep(), 'teste');
    expect(r).toMatchObject({ ok: true, enviados: 1 });
    expect(itens()[0]).toMatchObject({ taskId: 77, telefone: '551193755815', etiquetas: expect.arrayContaining([1]) }); // 0.7.90: tags do lead que o contato não tinha também vêm para ele
    expect(gravadoPorNome(chrome, NOME)).toMatchObject({ telefone: '5511993755815', telefoneOrigem: 'lead' });
  });

  it('foto antiga (já enviada sem taskId nem telefone) gera diferença e é reenviada na próxima sincronização', async () => {
    await preparar();
    expect(await enviarCarteira(dep(), 'primeira')).toMatchObject({ ok: true, enviados: 1 });
    expect(itens()[0]).not.toHaveProperty('taskId');
    expect(itens()[0]).not.toHaveProperty('telefone');
    await servico.vincularLead({ nome: 'Guilherme Gtex Cliente' }, 77); // a faixa passa a mostrar o lead
    expect(await enviarCarteira(dep(), 'segunda')).toMatchObject({ ok: true, enviados: 1 });
    expect(itens()[1]).toMatchObject({ taskId: 77, telefone: '551193755815' });
    expect(await enviarCarteira(dep(), 'terceira')).toMatchObject({ ok: true, enviados: 0 }); // e depois não repete
  });

  it('lead achado só pelo telefone (chave tel:): a faixa grava também as chaves do contato e a Carteira o enxerga', async () => {
    await preparar([contato(NOME, { etiquetas: ['e-sal'] })]);
    const c = gravadoPorNome(chrome, NOME)!;
    chrome.dados.set(CHAVES_CRM.vinculos, { 'tel:5511993755815': 77 });
    const e = await servico.leadDoContato({ nome: NOME, telefone: '5511993755815', contatoId: c.id });
    expect(e.tipo).toBe('lead');
    expect(vinculos()).toMatchObject({ 'tel:5511993755815': 77, [`id:${c.id}`]: 77, 'nome:guilherme cliente gtex': 77 });
    await enviarCarteira(dep(), 'teste');
    expect(itens()[0]).toMatchObject({ taskId: 77, telefone: '551193755815' });
  });

  it('"Lead encontrado. Vincular?" ainda sem resposta NÃO vira vínculo nem telefone', async () => {
    await preparar([contato(NOME, { etiquetas: ['e-sal'] })]);
    const e = await servico.leadDoContato({ nome: NOME, telefone: '5511993755815' }, { semVincular: true });
    expect(e.tipo).toBe('sugerido');
    expect(vinculos()).toEqual({});
    await enviarCarteira(dep(), 'teste');
    expect(itens()[0]).not.toHaveProperty('taskId');
    expect(gravadoPorNome(chrome, NOME)?.telefone).toBeUndefined();
  });

  it('não sobrescreve o telefone que o contato já tem', async () => {
    await preparar([contato(NOME, { etiquetas: ['e-sal'], telefone: '5584999990000', telefoneOrigem: 'manual' })]);
    await servico.vincularLead({ nome: NOME }, 77);
    await enviarCarteira(dep(), 'teste');
    expect(gravadoPorNome(chrome, NOME)).toMatchObject({ telefone: '5584999990000', telefoneOrigem: 'manual' });
    expect(itens()[0]).toMatchObject({ taskId: 77, telefone: '558499990000' });
  });
});

describe('telefone do lead no contato: salvaguardas (regras puras)', () => {
  const leads = [{ id: 77, telefone: '11993755815' }];
  const a = contato('Ana Cliente', { aliases: ['ana cliente'] });
  const b = contato('Ana Cliente 2', { aliases: ['ana cliente 2'] });

  it('só com vínculo que existe; sem vínculo nada é proposto', () => {
    expect(telefonesDeLeads({ contatos: porId(a) }, {}, leads)).toEqual([]);
    expect(telefonesDeLeads({ contatos: porId(a) }, { 'nome:ana cliente': 77 }, leads)).toEqual([{ contatoId: a.id, taskId: 77, telefone: '5511993755815' }]);
  });

  it('o mesmo lead ligado a dois contatos: ninguém recebe (nunca junta sozinho)', () => {
    expect(telefonesDeLeads({ contatos: porId(a, b) }, { 'nome:ana cliente': 77, 'nome:ana cliente 2': 77 }, leads)).toEqual([]);
  });

  it('o número já é de outro contato: não grava', () => {
    const dono = contato('Outra Pessoa', { telefone: '5511993755815' });
    expect(telefonesDeLeads({ contatos: porId(a, dono) }, { 'nome:ana cliente': 77 }, leads)).toEqual([]);
    const dados = { contatos: porId(a, dono) } as never;
    expect(aplicarTelefonesDeLeads(dados, [{ contatoId: a.id, telefone: '5511993755815' }], 1)).toBe(0);
  });

  it('nome que aponta para dois leads diferentes é ambíguo: ninguém é adivinhado', () => {
    expect(taskIdDoContato({ id: 'x', nome: 'Ana Cliente', aliases: ['ana cliente!'] }, { 'nome:ana  cliente!': 1, 'nome:ana cliente!': 2 })).toBeNull();
  });
});
