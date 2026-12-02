// @vitest-environment jsdom
//
// 0.7.72: a aba Funil sincronizada com o CRM, renderizada (React + chrome falso + banco falso + ServicoCrm real + CRM FALSO com o contrato do zapFunil).
// Dados fictícios. Cobre: faixa de estado (sincronizado / pendentes / CRM indisponível / sem login), "Atualizar do CRM", resumo, mover online e offline,
// recusa com o motivo, responsável no cartão, Transferir (confirmação com o nome, erro em português), Histórico, filtro Meus/Todos/por atendente (só gestor),
// contato de outro atendente (gestor) e o limite de 1 listagem a cada 10 minutos por abertura. Nada é enviado ao WhatsApp.

import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { abrirBanco, lerEstadoFunil, type Banco } from '../src/shared/banco';
import type { Contato } from '../src/shared/crm-tipos';
import { hashDoNome } from '../src/shared/equipe';
import { criarRepositorioCRM } from '../src/shared/repositorio-crm';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import { ServicoCrm } from '../src/shared/servico-crm';
import { Funil } from '../src/sidepanel/Funil';
import { useCrm } from '../src/sidepanel/crm';
import { instalarChromeFalso, type ChromeFalso } from './ajuda/chrome-falso';
import { BASE, criarCrmFalso, EMAIL, SENHA, type CrmFalso } from './ajuda/crm-falso';
import { contato, gravadoPorNome, porId } from './ajuda/fabrica';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const EU = { userId: 7, nome: 'Ana', meu: true };
const haDias = (n: number): string => new Date(Date.now() - n * 86_400_000).toISOString();

let raiz: Root;
let el: HTMLElement;
let chrome: ChromeFalso;
let crm: CrmFalso;
let repo: ReturnType<typeof criarRepositorioCRM>;
let db: Banco;
let n = 0;

const pausa = (ms = 60) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const botao = (texto: string | RegExp, dentro: ParentNode = el): HTMLButtonElement | undefined => [...dentro.querySelectorAll('button')].find((b) => (typeof texto === 'string' ? b.textContent?.trim() === texto : texto.test(b.textContent ?? ''))) as HTMLButtonElement | undefined;
const clicar = (texto: string | RegExp, dentro: ParentNode = el) => act(async () => botao(texto, dentro)?.click());
const aba = (rotulo: string): HTMLButtonElement => [...el.querySelectorAll('[role="tab"]')].find((b) => b.textContent?.startsWith(rotulo)) as HTMLButtonElement;
const irPara = (rotulo: string) => act(async () => aba(rotulo).click());
const cartoes = (): string[] => [...el.querySelectorAll('.funil-cartao .funil-nome')].map((b) => b.textContent ?? '');
const cartao = (nome: string): HTMLElement => [...el.querySelectorAll<HTMLElement>('.funil-cartao')].find((c) => c.querySelector('.funil-nome')?.textContent === nome) as HTMLElement;
const status = (): string => el.querySelector('.funil-sync-status')?.textContent ?? '';
const gravado = (nome: string) => gravadoPorNome(chrome, nome);

function escolher(sel: HTMLSelectElement, valor: string) {
  sel.value = valor;
  sel.dispatchEvent(new Event('change', { bubbles: true }));
}
const mover = (nome: string, valor: string) => act(async () => escolher(cartao(nome).querySelector('select.funil-mover') as HTMLSelectElement, valor));

function Tela() {
  const c = useCrm(repo);
  return createElement(Funil, { crm: c, db, etapaInicial: 'negociando' });
}
async function montar() {
  await act(async () => raiz.render(createElement(Tela)));
  await pausa(150);
}
async function desmontar() {
  await act(async () => raiz.unmount());
  raiz = createRoot(el);
}

const noServidor = (nome: string, fase: 'novo' | 'orcamento' | 'negociando' | 'fechado' | 'perdido', responsavelUserId: number | null) =>
  crm.funil.linhas.push({ telefone: null, nomeHash: hashDoNome(nome), nome, fase, faseDesde: new Date(Date.now() - 3 * 86_400_000), atualizadoEm: new Date(), responsavelUserId });

async function preparar(contatos: Contato[], opcoes: { papel?: string; entrar?: boolean } = {}) {
  (globalThis as unknown as { indexedDB: IDBFactory }).indexedDB = new IDBFactory();
  try { localStorage.clear(); } catch { /* sem armazenamento */ }
  db = await abrirBanco(`funil-sync-painel-${Date.now()}-${(n += 1)}`);
  chrome = instalarChromeFalso({ 'vz.contatos': porId(...contatos) });
  (chrome.chrome as { tabs: { query: () => Promise<unknown[]> } }).tabs.query = async () => [{ id: 3, windowId: 1, active: true }];
  crm = criarCrmFalso([]);
  crm.papel = opcoes.papel ?? 'user';
  const local = new RepositorioLocal();
  const servico = new ServicoCrm(local, crm.transporte);
  repo = criarRepositorioCRM(local, servico);
  await servico.definirUrl(BASE);
  if (opcoes.entrar !== false) await servico.entrar(EMAIL, SENHA);
  crm.requisicoes.length = 0;
}

const conhecido = (nome: string, fase: Contato['fase'], extra: Partial<Contato> = {}) => contato(nome, { fase, faseDesde: haDias(2), responsavel: EU, ...extra });

beforeEach(() => {
  el = document.createElement('div');
  document.body.append(el);
  raiz = createRoot(el);
});
afterEach(async () => {
  vi.useRealTimers();
  await act(async () => raiz.unmount());
  el.remove();
});

describe('faixa de estado e "Atualizar do CRM"', () => {
  it('ao abrir: envia o que só existia aqui, lista, mescla e mostra "Sincronizado com o CRM às HH:MM" e o resumo', async () => {
    await preparar([contato('Ana', { fase: 'negociando', faseDesde: haDias(1) }), contato('Bia', { fase: 'negociando' })]);
    noServidor('Bia', 'fechado', 8); // a Bia já é do Bruno
    noServidor('Remota LTDA', 'negociando', 7);
    await montar();
    expect(status()).toMatch(/^Sincronizado com o CRM às \d{2}:\d{2}$/);
    expect(el.querySelector('.funil-resumo')?.textContent).toBe('1 enviado ao CRM, 1 já era de outro atendente, 1 veio do CRM');
    expect(cartoes().sort()).toEqual(['Ana', 'Remota LTDA']);
    expect(cartao('Ana').querySelector('.funil-resp')?.textContent).toBe('Responsável: você');
    const rec = el.querySelector('.funil-recusados');
    expect(rec?.textContent).toContain('Bia: Já é acompanhado por Bruno.');
    expect(gravado('Bia')?.fase).toBeUndefined();
    expect(crm.chamadas('zapFunil.salvar')).toHaveLength(1);
    expect(crm.chamadas('zapFunil.listar')).toHaveLength(1);
    await clicar('Entendi');
    expect(el.querySelector('.funil-recusados')).toBeNull();
  });

  it('abrir a aba de novo dentro de 10 minutos não consulta o CRM; "Atualizar do CRM" consulta sempre', async () => {
    await preparar([conhecido('Ana', 'negociando')]);
    noServidor('Ana', 'negociando', 7);
    await montar();
    expect(crm.chamadas('zapFunil.listar')).toHaveLength(1);
    await desmontar();
    crm.requisicoes.length = 0;
    await montar();
    expect(crm.requisicoes.filter((r) => r.url.pathname.includes('zapFunil'))).toHaveLength(0);
    expect(status()).toMatch(/^Sincronizado com o CRM às/);
    noServidor('Nova do CRM', 'negociando', 7);
    expect(cartoes()).not.toContain('Nova do CRM');
    await clicar('Atualizar do CRM');
    await pausa();
    expect(cartoes()).toContain('Nova do CRM');
    expect(crm.chamadas('zapFunil.listar')).toHaveLength(1);
  });

  it('sem login: o quadro local funciona, com aviso, e nada vai ao CRM', async () => {
    await preparar([contato('Ana', { fase: 'negociando' }), contato('Bia', { fase: 'negociando' })], { entrar: false });
    await montar();
    expect(status()).toBe('Sem login no CRM: o quadro funciona só neste computador. Entre na aba Dados para sincronizar.');
    expect(botao('Atualizar do CRM')?.disabled).toBe(true);
    expect(cartoes().sort()).toEqual(['Ana', 'Bia']);
    expect(el.querySelector('.funil-selo-pendente')).toBeNull(); // sem login nada "pende"
    await mover('Bia', 'novo');
    expect(gravado('Bia')?.fase).toBe('novo');
    expect(crm.requisicoes).toHaveLength(0);
  });
});

describe('mover com o CRM', () => {
  it('online: a etapa muda na hora e vai ao CRM (uma chamada); o selo de pendente some', async () => {
    await preparar([conhecido('Ana', 'negociando')]);
    noServidor('Ana', 'negociando', 7);
    await montar();
    crm.requisicoes.length = 0;
    await mover('Ana', 'fechado');
    await pausa();
    expect(crm.chamadas('zapFunil.salvar')).toHaveLength(1);
    expect(crm.funil.linhas[0].fase).toBe('fechado');
    expect(gravado('Ana')?.fase).toBe('fechado');
    expect(gravado('Ana')?.pendenteFunil).toBeUndefined();
    expect(el.textContent).toContain('Movido para Fechado.');
    expect(status()).toMatch(/^Sincronizado com o CRM às/);
  });

  it('CRM fora do ar: a marcação fica, aparece "N pendentes de envio" e "CRM indisponível"; ao voltar, "Atualizar do CRM" envia', async () => {
    await preparar([conhecido('Ana', 'negociando'), conhecido('Bia', 'negociando')]);
    noServidor('Ana', 'negociando', 7);
    noServidor('Bia', 'negociando', 7);
    await montar();
    crm.semRede = true;
    await mover('Ana', 'fechado');
    await mover('Bia', 'perdido');
    await pausa();
    expect(gravado('Ana')?.fase).toBe('fechado');
    expect(status()).toBe('CRM indisponível: funcionando só neste computador. 2 pendentes de envio.');
    expect(el.querySelector('.funil-sync-motivo')?.textContent).toMatch(/Sem conexão com o CRM/);
    await irPara('Fechado');
    expect(cartao('Ana').querySelector('.funil-selo-pendente')?.textContent).toBe('Pendente de envio');
    crm.semRede = false;
    crm.requisicoes.length = 0;
    await clicar('Atualizar do CRM');
    await pausa();
    expect(crm.chamadas('zapFunil.salvar')).toHaveLength(1); // os dois num lote só
    expect(crm.funil.linhas.map((l) => l.fase).sort()).toEqual(['fechado', 'perdido']);
    expect(status()).toMatch(/^Sincronizado com o CRM às/);
    expect(el.querySelector('.funil-selo-pendente')).toBeNull();
  });

  it('o CRM recusa ("já é acompanhado por Bruno"): a etapa volta, o motivo aparece e o contato passa a mostrar quem é o responsável', async () => {
    await preparar([conhecido('Ana', 'negociando')]);
    noServidor('Ana', 'negociando', 7);
    await montar();
    noServidor('Mercado Mar', 'novo', 8);
    // o usuário marca na extensão um contato que o Bruno já acompanha (a extensão ainda não sabia)
    await act(async () => void (await repo.definirFase({ nome: 'Mercado Mar' }, 'negociando')));
    await clicar('Atualizar do CRM');
    await pausa();
    const rec = el.querySelector('.funil-recusados');
    expect(rec?.textContent).toContain('Mercado Mar: Já é acompanhado por Bruno.');
    expect(cartoes()).not.toContain('Mercado Mar');
    expect(gravado('Mercado Mar')?.fase).toBeUndefined();
    expect(gravado('Mercado Mar')?.responsavel).toEqual({ userId: 8, nome: 'Bruno', meu: false });
  });

  it('recusa logo depois de mover um cartão: etapa de antes volta e o aviso mostra o motivo; corrida recarrega a lista', async () => {
    await preparar([conhecido('Ana', 'negociando')]);
    noServidor('Ana', 'negociando', 7);
    await montar();
    crm.funil.corridaNoProximoSalvar = 'o contato mudou de responsável agora há pouco; atualize a lista';
    crm.requisicoes.length = 0;
    await mover('Ana', 'fechado');
    await pausa(120);
    expect(gravado('Ana')?.fase).toBe('negociando');
    expect(el.querySelector('.funil-recusados')?.textContent).toContain('O contato mudou de responsável agora há pouco; atualize a lista.');
    expect(crm.chamadas('zapFunil.listar')).toHaveLength(1); // a corrida recarregou a lista
  });
});

describe('equipe: responsável, transferir e histórico', () => {
  it('Transferir: busca os atendentes só ao abrir o seletor, pede confirmação com o nome e tira o contato do quadro', async () => {
    await preparar([conhecido('Ana Cliente', 'negociando')]);
    noServidor('Ana Cliente', 'negociando', 7);
    await montar();
    expect(crm.chamadas('zapFunil.atendentes')).toHaveLength(0);
    await clicar('Transferir', cartao('Ana Cliente'));
    await pausa();
    expect(crm.chamadas('zapFunil.atendentes')).toHaveLength(1);
    const sel = cartao('Ana Cliente').querySelector('.funil-transferir select') as HTMLSelectElement;
    expect([...sel.options].map((o) => o.textContent)).toEqual(['Escolha o atendente', 'Bruno', 'Carla Gerente']);
    expect(botao('Transferir…', cartao('Ana Cliente'))?.disabled).toBe(true);
    await act(async () => escolher(sel, '8'));
    const obs = cartao('Ana Cliente').querySelector('.funil-transferir input') as HTMLInputElement;
    expect(obs.maxLength).toBe(200);
    await clicar('Transferir…', cartao('Ana Cliente'));
    expect(cartao('Ana Cliente').querySelector('.funil-confirma')?.textContent).toContain('Transferir Ana Cliente para Bruno?');
    await clicar('Voltar', cartao('Ana Cliente'));
    await clicar('Transferir…', cartao('Ana Cliente'));
    await clicar('Confirmar', cartao('Ana Cliente'));
    await pausa();
    expect(crm.chamadas('zapFunil.transferir')).toHaveLength(1);
    expect(crm.funil.linhas[0].responsavelUserId).toBe(8);
    expect(cartoes()).toEqual([]); // saiu do quadro
    expect(el.querySelector('.funil-aviso')?.textContent).toBe('Ana Cliente agora é acompanhado por Bruno. Ele saiu do seu quadro e ficou com o novo responsável.');
    expect(gravado('Ana Cliente')?.responsavel).toEqual({ userId: 8, nome: 'Bruno', meu: false });
  });

  it('Transferir com erro do servidor: a frase em português aparece no cartão e o contato fica', async () => {
    await preparar([conhecido('Ana Cliente', 'negociando')]);
    noServidor('Ana Cliente', 'negociando', 7);
    await montar();
    crm.funil.linhas[0].responsavelUserId = 8; // mudou no servidor sem a extensão saber
    await clicar('Transferir', cartao('Ana Cliente'));
    await pausa();
    const sel = cartao('Ana Cliente').querySelector('.funil-transferir select') as HTMLSelectElement;
    await act(async () => escolher(sel, '9'));
    await clicar('Transferir…', cartao('Ana Cliente'));
    await clicar('Confirmar', cartao('Ana Cliente'));
    await pausa();
    expect(cartao('Ana Cliente').textContent).toContain('Só o responsável pelo contato ou um gestor pode transferi-lo.');
    expect(cartoes()).toEqual(['Ana Cliente']);
  });

  it('Histórico: só vai ao CRM quando aberto; mostra mudança de etapa e transferência com quem fez', async () => {
    await preparar([conhecido('Ana Cliente', 'novo')], { papel: 'admin' });
    noServidor('Ana Cliente', 'novo', 7);
    await montar();
    await irPara('Novo');
    await mover('Ana Cliente', 'negociando');
    await pausa();
    expect(crm.chamadas('zapFunil.historico')).toHaveLength(0);
    await irPara('Negociando');
    await clicar('Histórico', cartao('Ana Cliente'));
    await pausa();
    expect(crm.chamadas('zapFunil.historico')).toHaveLength(1);
    const h = cartao('Ana Cliente').querySelector('.funil-historico');
    expect(h?.textContent).toContain('Novo → Negociando');
    expect(h?.textContent).toContain('por Ana');
    await clicar('Histórico', cartao('Ana Cliente'));
    expect(cartao('Ana Cliente').querySelector('.funil-historico')).toBeNull();
  });

  it('atendente comum: não há filtro Meus/Todos', async () => {
    await preparar([conhecido('Ana', 'negociando')]);
    noServidor('Ana', 'negociando', 7);
    await montar();
    expect(el.querySelector('#funil-resp')).toBeNull();
  });

  it('gestor: filtro Meus (padrão) / Todos / por atendente; no Todos cada cartão mostra o responsável; mover contato de outro vai direto ao CRM', async () => {
    await preparar([conhecido('Meu Cliente', 'negociando')], { papel: 'manager' });
    noServidor('Meu Cliente', 'negociando', 7);
    noServidor('Mercado do Bruno', 'negociando', 8);
    noServidor('Padaria da Carla', 'negociando', 9);
    await montar();
    const filtro = el.querySelector('#funil-resp') as HTMLSelectElement;
    expect(filtro).not.toBeNull();
    expect(filtro.value).toBe('meus');
    expect(cartoes()).toEqual(['Meu Cliente']);
    expect([...filtro.options].map((o) => o.textContent)).toEqual(['Meus', 'Todos', 'Ana', 'Bruno', 'Carla Gerente']);

    await act(async () => escolher(filtro, 'todos'));
    expect(cartoes().sort()).toEqual(['Mercado do Bruno', 'Meu Cliente', 'Padaria da Carla']);
    expect(cartao('Mercado do Bruno').querySelector('.funil-resp')?.textContent).toBe('Responsável: Bruno');
    expect(cartao('Meu Cliente').querySelector('.funil-resp')?.textContent).toBe('Responsável: você');
    expect(aba('Negociando').textContent).toContain('3');

    await act(async () => escolher(filtro, 'u:8'));
    expect(cartoes()).toEqual(['Mercado do Bruno']);
    expect(localStorage.getItem('vitaZap:funil.responsavel')).toBe('u:8');

    await mover('Mercado do Bruno', 'fechado');
    await pausa();
    expect(crm.funil.linhas.find((l) => l.nome === 'Mercado do Bruno')).toMatchObject({ fase: 'fechado', responsavelUserId: 8 });
    expect(gravado('Mercado do Bruno')).toBeUndefined(); // não virou contato local
    expect(cartoes()).toEqual([]);
    await irPara('Fechado');
    expect(cartoes()).toEqual(['Mercado do Bruno']);
    expect((await lerEstadoFunil(db)).outros.map((o) => o.nome).sort()).toEqual(['Mercado do Bruno', 'Padaria da Carla']);
  });
});
