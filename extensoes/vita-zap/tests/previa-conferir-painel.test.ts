// @vitest-environment jsdom
//
// 0.7.66: painel da Prévia com região rigorosa, "Conferir um contato" e o bloco "ficaram fora por outra regra". Nomes fictícios.

import 'fake-indexeddb/auto';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { abrirBanco, type Banco } from '../src/shared/banco';
import { chaveContato } from '../src/shared/nomes';
import type { ContatoVarrido } from '../src/shared/contatos';
import { dadosVazios } from '../src/shared/crm-store';
import type { CrmPainel } from '../src/sidepanel/crm';
import type { DadosLocais } from '../src/sidepanel/App';
import { Previa } from '../src/sidepanel/Previa';
import { instalarChromeFalso } from './ajuda/chrome-falso';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function c(nome: string, p: Partial<ContatoVarrido> = {}): ContatoVarrido {
  return { chave: chaveContato(nome), nome, rotuloData: '10/09/2026', ultimaConversa: '2026-09-10', revisarData: null, soNumero: false, pareceGrupo: false, temConversa: true, ultimaDeMim: true, duplicado: false, varridoEm: '2026-11-30T12:00:00.000Z', ...p };
}

const ENTRA = c('Alberto Cliente Cascavel Pr');
const RECENTE = c('Bruno Cliente Londrina Pr');
const OPTOUT = c('Carlos Cliente Maringa Pr');
const GRUPO = c('Davi Cliente Guarapuava Pr', { pareceGrupo: true });
const SEM_MSG = c('Elisa Cliente Toledo Pr', { ultimaDeMim: false });
const SEM_ESTADO = c('Fabio Cliente Sem Estado');
const CONTATOS = [ENTRA, RECENTE, OPTOUT, GRUPO, SEM_MSG, SEM_ESTADO];

let db: Banco;
let raiz: Root;
let el: HTMLElement;

const doisDiasAtras = new Date(Date.now() - 2 * 86400000).toISOString();
const dados: DadosLocais = {
  contatos: CONTATOS,
  campanhas: [],
  envios: [{ id: 'x:' + RECENTE.chave, campanhaId: 'x', chave: RECENTE.chave, nome: RECENTE.nome, enviadoEm: doisDiasAtras, textoConfere: true }],
  naoEnviar: [{ chave: OPTOUT.chave, nome: OPTOUT.nome, desde: '2026-11-01T00:00:00.000Z', motivo: 'pediu para parar' }],
};
const crm = { dados: dadosVazios(), agora: new Date() } as unknown as CrmPainel;

beforeAll(async () => {
  instalarChromeFalso();
  db = await abrirBanco('previa-conferir-066');
  el = document.createElement('div');
  document.body.append(el);
  raiz = createRoot(el);
  await act(async () => {
    raiz.render(createElement(Previa, { db, dados, crm, aoAprovar: async () => undefined }));
  });
});
afterAll(async () => {
  await act(async () => raiz.unmount());
  el.remove();
});

function digitar(input: HTMLInputElement, valor: string) {
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, valor);
  input.dispatchEvent(new Event('input', { bubbles: true }));
}
const campo = (texto: string) => {
  const l = [...el.querySelectorAll('label')].find((x) => (x.textContent ?? '').includes(texto));
  if (!l) throw new Error(`rótulo não encontrado: ${texto}`);
  return l.querySelector('input') as HTMLInputElement;
};
async function agir(fn: () => void) {
  await act(async () => fn());
}
const texto = () => (el.textContent ?? '').replace(/\s+/g, ' ');
const bloco = () => el.querySelector('section[aria-label^="Batem com o nome e a região"]') as HTMLElement | null;
const linhaRevisar = (nome: string) => [...el.querySelectorAll('li')].find((l) => (l.textContent ?? '').includes(nome) && (l.textContent ?? '').includes('lista mostrava'));
const linha = (nome: string) => [...(bloco()?.querySelectorAll('li') ?? [])].find((l) => (l.textContent ?? '').includes(nome));

describe('painel da Prévia 0.7.66', () => {
  it('região rigorosa: sem a UF e sem telefone o contato fica FORA com o motivo claro; a caixa de revisar vem desligada', async () => {
    await agir(() => digitar(campo('Nome contém'), 'CLIENTE'));
    await agir(() => digitar(campo('Região (UF'), 'PR, 41, 42, 43, 44, 45, 46'));
    expect(campo('Mostrar para revisar quem não dá para conferir a região').checked).toBe(false);
    // 0.7.76: Elisa (o cliente respondeu por último) agora é "a conferir" (revisar), não mais fora; Fabio segue FORA pela região.
    expect(texto()).toContain('1 para revisar');
    expect(texto()).toContain('sem "PR" no nome e sem telefone conhecido para conferir o DDD');
    expect(texto()).toContain('Fabio Cliente Sem Estado');
  });

  it('o bloco lista só quem bate com nome e região (Fabio não), com o motivo de cada um', () => {
    const b = bloco();
    expect(b).not.toBeNull();
    expect(b!.textContent).toContain('Batem com o nome e a região, mas ficaram fora por outra regra (3)');
    expect(b!.textContent).not.toContain('Fabio');
    expect(b!.textContent).not.toContain('Elisa'); // a conferir: está em "revisar", não é exclusão
    expect(linha('Bruno')?.textContent).toContain('recebeu campanha há 2 dia(s)');
    expect(linha('Carlos')?.textContent).toContain('marcado "Não enviar mais"');
    expect(linha('Davi')?.textContent).toContain('grupo ou lista de transmissão');
  });

  it('botão "Incluir mesmo assim" só para recebeu-campanha (e, na lista "revisar", para o "a conferir"); nunca para não enviar mais nem grupo', () => {
    const tem = (nome: string) => [...(linha(nome)?.querySelectorAll('button') ?? [])].some((b) => (b.textContent ?? '').includes('Incluir mesmo assim'));
    expect(tem('Bruno')).toBe(true);
    expect(linhaRevisar('Elisa')?.textContent).toContain('a conferir');
    expect([...(linhaRevisar('Elisa')?.querySelectorAll('button') ?? [])].some((b) => (b.textContent ?? '').includes('Incluir mesmo assim'))).toBe(true);
    expect(tem('Carlos')).toBe(false);
    expect(tem('Davi')).toBe(false);
  });

  it('"recebeu campanha" pede confirmação: recusar não inclui; aceitar inclui e some o botão', async () => {
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(false);
    const btn = () => [...(linha('Bruno')?.querySelectorAll('button') ?? [])].find((b) => (b.textContent ?? '').includes('Incluir mesmo assim'));
    await agir(() => btn()!.click());
    expect(confirmar).toHaveBeenCalledTimes(1);
    expect(btn()).toBeDefined();
    confirmar.mockReturnValue(true);
    await agir(() => btn()!.click());
    expect(btn()).toBeUndefined();
    confirmar.mockRestore();
  });

  it('"a conferir" inclui direto, sem confirmação', async () => {
    const confirmar = vi.spyOn(window, 'confirm');
    const btn = [...(linhaRevisar('Elisa')?.querySelectorAll('button') ?? [])].find((b) => (b.textContent ?? '').includes('Incluir mesmo assim'));
    await agir(() => btn!.click());
    expect(confirmar).not.toHaveBeenCalled();
    confirmar.mockRestore();
  });

  it('Conferir um contato: acha sem acento/caixa, mostra situação, motivo, data e o total varrido com a última varredura', async () => {
    await agir(() => digitar(campo('Conferir um contato'), 'ALBERTO'));
    const t = texto();
    expect(t).toContain('Alberto Cliente Cascavel Pr — Entra');
    expect(t).toContain('UF PR no nome');
    expect(t).toContain('última conversa 10/09/2026');
    expect(t).toContain('6 contatos varridos · última varredura em 30/11/2026');
    await agir(() => digitar(campo('Conferir um contato'), 'fabio'));
    expect(texto()).toContain('Fabio Cliente Sem Estado — Fora');
    expect(texto()).toContain('sem "PR" no nome e sem telefone conhecido para conferir o DDD');
  });

  it('Conferir um contato: sem resultado mostra a orientação; com 1 letra não busca', async () => {
    await agir(() => digitar(campo('Conferir um contato'), 'zzzz'));
    expect(texto()).toContain('Nenhum contato varrido com esse nome. Faça a varredura de novo (role a lista de conversas até o fim)');
    await agir(() => digitar(campo('Conferir um contato'), 'z'));
    expect(texto()).not.toContain('Nenhum contato varrido com esse nome');
  });

  it('ligar "Mostrar para revisar quem não dá para conferir a região" devolve o contato a "revisar" e salva a preferência', async () => {
    await agir(() => campo('Mostrar para revisar quem não dá para conferir a região').click());
    expect(texto()).toContain('2 para revisar');
    expect(localStorage.getItem('vitaZap:regiaoMostrarIncertos')).toBe('1');
    expect(texto()).toContain('1 — sem telefone conhecido para conferir o DDD');
    await agir(() => campo('Mostrar para revisar quem não dá para conferir a região').click());
    expect(texto()).toContain('1 para revisar');
    expect(localStorage.getItem('vitaZap:regiaoMostrarIncertos')).toBe('0');
  });
});
