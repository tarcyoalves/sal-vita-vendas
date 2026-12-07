// 0.7.83: depois de "Juntar contatos repetidos", o registro do NOME ANTIGO sai da Carteira do CRM (zapCarteira.remover). ServicoCrm real, RepositorioLocal no chrome
// falso e CRM FALSO que espelha o contrato do servidor. Dados fictícios. Cobre: remove pelo hash do nome antigo; NÃO remove quando o telefone canônico é o mesmo;
// fila persistente na falha de rede e reenvio no próximo envio da Carteira; FORBIDDEN e `removido:false` não voltam para a fila; servidor sem o endpoint não quebra.

import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { cancelarEnvioAgendado, enviarCarteira, repoDaCarteira, type DepsCarteira } from '../src/shared/carteira-sync';
import { dadosVazios } from '../src/shared/crm-store';
import { fraseCarteiraDaFusao, juntarRepetidos, refDeRemocaoDaCarteira, type ResumoFusao } from '../src/shared/duplicados';
import { hashDoNome, telefoneCanonico, telefoneNoFio } from '../src/shared/equipe';
import { entrarNaFilaDeRemocao, normalizarFilaDeRemocao } from '../src/shared/remocao-carteira';
import { criarRepositorioCRM } from '../src/shared/repositorio-crm';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import { ServicoCrm } from '../src/shared/servico-crm';
import { instalarChromeFalso, type ChromeFalso } from './ajuda/chrome-falso';
import type { LinhaCarteira } from './ajuda/carteira-falsa';
import { BASE, criarCrmFalso, EMAIL, SENHA, type CrmFalso } from './ajuda/crm-falso';
import { contato, porId } from './ajuda/fabrica';

const T0 = Date.parse('2026-12-07T15:00:00.000Z');
const ANTIGO = 'Bruno Apyce';
const ATUAL = 'Bruno Apyce Cliente Americana Sp';
const idAntigo = 'id-bruno-apyce';
const idAtual = 'id-bruno-apyce-cliente-americana-sp';
const TEL_A = '5584999990001';
const TEL_B = '5584999990002';

let chrome: ChromeFalso;
let crm: CrmFalso;
let repo: ReturnType<typeof criarRepositorioCRM>;
const dep = (): DepsCarteira => ({ repo: repoDaCarteira(repo) as NonNullable<ReturnType<typeof repoDaCarteira>>, agora: () => T0 });
const remocoes = () => crm.chamadas('zapCarteira.remover');
const fila = () => normalizarFilaDeRemocao(chrome.dados.get('vz.crm.carteiraRemover'));
const linhaServidor = (nome: string): LinhaCarteira => crm.funil.linhas.find((l) => l.nomeHash === hashDoNome(nome)) as LinhaCarteira;

function linhaNoServidor(nome: string, telefone: string | null, responsavel = 7): void {
  crm.funil.linhas.push({ telefone: telefoneCanonico(telefone), nomeHash: hashDoNome(nome), nome, fase: 'negociando', faseDesde: new Date(T0), atualizadoEm: new Date(T0), responsavelUserId: responsavel } as LinhaCarteira);
}

async function preparar(antigo: { telefone?: string }, atual: { telefone?: string }, opcoes: { papel?: string } = {}): Promise<void> {
  chrome = instalarChromeFalso({
    'vz.contatos': porId(contato(ANTIGO, { fase: 'negociando', faseDesde: '2026-11-20T12:00:00.000Z', ...antigo }), contato(ATUAL, { ...atual })),
    'vz.etiquetas': [],
  });
  crm = criarCrmFalso([], () => T0);
  crm.papel = opcoes.papel ?? 'user';
  const local = new RepositorioLocal(() => T0);
  const servico = new ServicoCrm(local, crm.transporte, () => T0);
  repo = criarRepositorioCRM(local, servico, () => T0);
  await servico.definirUrl(BASE);
  expect((await servico.entrar(EMAIL, SENHA)).ok).toBe(true);
  crm.requisicoes.length = 0;
}

const juntar = async (): Promise<ResumoFusao> => {
  const r = await repo.juntarRepetidos(idAtual, idAntigo);
  if ('erro' in r) throw new Error(r.erro);
  return r;
};

beforeEach(() => cancelarEnvioAgendado());
afterEach(() => cancelarEnvioAgendado());

describe('identidade do registro antigo (regra pura)', () => {
  it('sem telefone: só o hash do nome antigo; com telefone diferente: telefone canônico e hash', () => {
    expect(refDeRemocaoDaCarteira({ nome: ANTIGO }, { nome: ATUAL, telefone: TEL_B })).toEqual({ nomeHash: hashDoNome(ANTIGO) });
    expect(refDeRemocaoDaCarteira({ nome: ANTIGO, telefone: TEL_A }, { nome: ATUAL, telefone: TEL_B })).toEqual({ telefone: telefoneNoFio(telefoneCanonico(TEL_A)), nomeHash: hashDoNome(ANTIGO) });
  });

  it('mesmo telefone canônico (com ou sem o 9 extra, com máscara): mesma linha, nada a remover', () => {
    expect(refDeRemocaoDaCarteira({ nome: ANTIGO, telefone: '5584999990001' }, { nome: ATUAL, telefone: '+55 (84) 9999-90001' })).toBeNull();
    expect(refDeRemocaoDaCarteira({ nome: ANTIGO, telefone: '558499990001' }, { nome: ATUAL, telefone: '5584999990001' })).toBeNull();
  });

  it('o atual herda o telefone do antigo na fusão: o resumo diz que não há o que remover', () => {
    const d = dadosVazios();
    d.contatos = porId(contato(ANTIGO, { telefone: TEL_A }), contato(ATUAL));
    const r = juntarRepetidos(d, idAtual, idAntigo, T0);
    expect('erro' in r ? null : r.remocaoCarteira).toBeNull();
  });

  it('a fila não repete a mesma identidade e lê o que está guardado sem quebrar', () => {
    const a = entrarNaFilaDeRemocao(undefined, { nomeHash: 'h1' }, 1);
    expect(entrarNaFilaDeRemocao(a, { nomeHash: 'h1' }, 2)).toHaveLength(1);
    expect(entrarNaFilaDeRemocao(a, { nomeHash: 'h1', telefone: '5584999990001' }, 2)).toHaveLength(2);
    expect(normalizarFilaDeRemocao('lixo')).toEqual([]);
    expect(normalizarFilaDeRemocao([{ nomeHash: '' }, null, { nomeHash: 'ok', em: 5 }])).toEqual([{ nomeHash: 'ok', em: 5 }]);
  });
});

describe('juntar: o registro antigo sai da Carteira do CRM', () => {
  it('chama remover com o hash do nome antigo (sem telefone, porque o antigo não tinha) e a linha do atual não é tocada', async () => {
    await preparar({}, { telefone: TEL_B });
    linhaNoServidor(ANTIGO, null);
    linhaNoServidor(ATUAL, TEL_B);
    const r = await juntar();
    expect(remocoes()).toHaveLength(1);
    expect(remocoes()[0]!.entrada).toEqual({ nomeHash: hashDoNome(ANTIGO) });
    expect(linhaServidor(ANTIGO).fase).toBeNull();
    expect(linhaServidor(ATUAL).fase).toBe('negociando');
    expect(r.carteira).toBe('saiu');
    expect(fraseCarteiraDaFusao(r.carteira)).toBe('Juntado. O registro antigo também saiu da Carteira do CRM.');
    expect(fila()).toEqual([]);
  });

  it('o antigo tinha OUTRO telefone: vai o telefone dele junto com o hash', async () => {
    await preparar({ telefone: TEL_A }, { telefone: TEL_B });
    linhaNoServidor(ANTIGO, TEL_A);
    linhaNoServidor(ATUAL, TEL_B);
    await juntar();
    expect(remocoes()[0]!.entrada).toEqual({ telefone: telefoneNoFio(telefoneCanonico(TEL_A)), nomeHash: hashDoNome(ANTIGO) });
    expect(linhaServidor(ANTIGO).fase).toBeNull();
    expect(linhaServidor(ATUAL).fase).toBe('negociando');
  });

  it('o telefone canônico é o MESMO: não chama remover (apagaria o atual) e não diz nada da Carteira', async () => {
    await preparar({ telefone: TEL_A }, { telefone: '5584999990001' });
    linhaNoServidor(ATUAL, TEL_A);
    const r = await juntar();
    expect(remocoes()).toHaveLength(0);
    expect(linhaServidor(ATUAL).fase).toBe('negociando');
    expect(r.carteira).toBeUndefined();
    expect(fila()).toEqual([]);
  });

  it('o antigo já não estava na Carteira (removido:false): conta como pronto e não volta para a fila', async () => {
    await preparar({}, { telefone: TEL_B });
    const r = await juntar();
    expect(remocoes()).toHaveLength(1);
    expect(r.carteira).toBe('saiu');
    expect(fila()).toEqual([]);
  });
});

describe('juntar: falhas', () => {
  it('sem rede: fica numa fila persistente ("sai na próxima sincronização") e o próximo envio da Carteira tenta de novo e limpa a fila', async () => {
    await preparar({}, { telefone: TEL_B });
    linhaNoServidor(ANTIGO, null);
    crm.semRede = true;
    const r = await juntar();
    expect(r.carteira).toBe('pendente');
    expect(fraseCarteiraDaFusao(r.carteira)).toBe('Juntado. O registro antigo sai da Carteira do CRM na próxima sincronização.');
    expect(fila()).toHaveLength(1);
    expect(linhaServidor(ANTIGO).fase).toBe('negociando');
    crm.semRede = false;
    const envio = await enviarCarteira(dep(), 'teste');
    expect(envio.ok).toBe(true);
    expect(remocoes().length).toBeGreaterThanOrEqual(1);
    expect(linhaServidor(ANTIGO).fase).toBeNull();
    expect(fila()).toEqual([]);
  });

  it('sem login: fica na fila e nenhuma chamada de remoção é feita', async () => {
    await preparar({}, { telefone: TEL_B });
    linhaNoServidor(ANTIGO, null);
    await repo.sair();
    crm.requisicoes.length = 0;
    const r = await juntar();
    expect(r.carteira).toBe('pendente');
    expect(remocoes()).toHaveLength(0);
    expect(fila()).toHaveLength(1);
  });

  it('FORBIDDEN (contato de outro atendente): avisa que continua e NÃO volta para a fila, nem no próximo envio', async () => {
    await preparar({}, { telefone: TEL_B });
    linhaNoServidor(ANTIGO, null, 99);
    const r = await juntar();
    expect(remocoes()).toHaveLength(1);
    expect(r.carteira).toBe('continua');
    expect(fila()).toEqual([]);
    expect(linhaServidor(ANTIGO).fase).toBe('negociando');
    await enviarCarteira(dep(), 'teste');
    expect(remocoes()).toHaveLength(1);
  });

  it('servidor SEM o endpoint: a fusão funciona, nada é dito da Carteira e não há exceção; a fila espera o CRM ser atualizado', async () => {
    await preparar({}, { telefone: TEL_B });
    crm.carteira.semProcedure = true;
    const r = await juntar();
    expect(r.carteira).toBeUndefined();
    expect(Object.keys(chrome.dados.get('vz.contatos') as object)).toEqual([idAtual]);
    await expect(enviarCarteira(dep(), 'teste')).resolves.toBeTruthy();
  });
});
