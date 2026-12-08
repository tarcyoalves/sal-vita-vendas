// @vitest-environment jsdom
//
// 0.7.86: a aba Transportes, a lista de palavras na aba Dados, a linha "Hoje: N contatos feitos" e o popover do contato, renderizados de verdade
// (React/DOM + chrome falso + CRM falso). Dados fictícios.

import 'fake-indexeddb/auto';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { secaoTransporte } from '../src/content/crm/painel-transporte';
import { abrirBanco, type Banco } from '../src/shared/banco';
import { criarRepositorioCRM } from '../src/shared/repositorio-crm';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import { ServicoCrm } from '../src/shared/servico-crm';
import { Hoje } from '../src/sidepanel/Hoje';
import { PalavrasTransporte } from '../src/sidepanel/PalavrasTransporte';
import { Transportes } from '../src/sidepanel/Transportes';
import type { CrmPainel } from '../src/sidepanel/crm';
import { absorverNomesNoRepo, lerTransporte, registrarAtividade, repoDosExtras } from '../src/shared/zap-extras';
import { instalarChromeFalso } from './ajuda/chrome-falso';
import { BASE, criarCrmFalso, EMAIL, SENHA, type CrmFalso } from './ajuda/crm-falso';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let raiz: Root;
let el: HTMLElement;
let crm: CrmFalso;
let repo: ReturnType<typeof criarRepositorioCRM>;
let painel: CrmPainel;
const agora = Date.now();
const pausa = (ms = 20) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const botao = (texto: string | RegExp, dentro: ParentNode = el) => [...dentro.querySelectorAll('button')].find((b) => (typeof texto === 'string' ? b.textContent?.trim() === texto : texto.test(b.textContent ?? ''))) as HTMLButtonElement;
const nomes = [{ nome: 'JULIANO MOTORISTA ARACAJU SE' }, { nome: 'Transp Silva Fortaleza CE' }, { nome: 'Luiz Motorista Salvador BA' }];

beforeEach(async () => {
  instalarChromeFalso();
  crm = criarCrmFalso([], () => agora);
  crm.extras.transporte.ativo = true;
  const local = new RepositorioLocal(() => agora);
  const servico = new ServicoCrm(local, crm.transporte, () => agora);
  repo = criarRepositorioCRM(local, servico, () => agora);
  await servico.definirUrl(BASE);
  await servico.entrar(EMAIL, SENHA);
  painel = { dados: await repo.carregar(), agora: new Date(agora), repo, fazer: async (op) => op(repo), recarregar: async () => undefined };
  el = document.createElement('div');
  document.body.append(el);
  raiz = createRoot(el);
});
afterEach(async () => {
  await act(async () => raiz.unmount());
  el.remove();
});

describe('aba Transportes', () => {
  it('lista o que a varredura achou com cidade, estado, região e tipo; filtros e chips por estado; "Abrir conversa" e "Editar regiões" em cada item', async () => {
    await absorverNomesNoRepo(repoDosExtras(repo)!, nomes, agora);
    let lista: unknown = null;
    await act(async () => raiz.render(createElement(Transportes, { crm: painel, aoCampanha: (m) => void (lista = m) })));
    await pausa();
    const j = el.querySelector('[data-transporte="Juliano"]')!;
    expect(j.textContent).toMatch(/Motorista/);
    expect(j.textContent).toMatch(/Aracaju \/ SE/);
    expect(j.textContent).toMatch(/atende: SE/);
    expect(botao('Abrir conversa', j)).toBeTruthy();
    expect(botao('Editar regiões', j)).toBeTruthy();
    expect(el.querySelector('[data-testid="transportes-total"]')!.textContent).toMatch(/^3 contatos/);
    expect([...el.querySelectorAll('[data-chip-uf]')].map((c) => c.textContent)).toEqual(['BA 1', 'CE 1', 'SE 1']);
    // filtro por tipo e por chip de estado
    const tipo = el.querySelector('[data-testid="filtro-tipo"]') as HTMLSelectElement;
    await act(async () => {
      tipo.value = 'motorista';
      tipo.dispatchEvent(new Event('change', { bubbles: true }));
    });
    expect(el.querySelector('[data-testid="transportes-total"]')!.textContent).toMatch(/^2 contatos/);
    await act(async () => (el.querySelector('[data-chip-uf="BA"]') as HTMLElement).click());
    expect(el.querySelectorAll('[data-transporte]')).toHaveLength(1);
    // campanha para este filtro: leva a lista (só os nomes filtrados) à Prévia
    await act(async () => (el.querySelector('[data-testid="transportes-campanha"]') as HTMLElement).click());
    expect(lista).toMatchObject({ listaNomes: ['Luiz Motorista Salvador BA'], rotuloLista: 'Motoristas em BA' });
  });

  it('editar regiões grava e fica pendente para o CRM; a base da empresa vem do CRM só no clique', async () => {
    await absorverNomesNoRepo(repoDosExtras(repo)!, nomes, agora);
    await act(async () => raiz.render(createElement(Transportes, { crm: painel, aoCampanha: () => undefined })));
    await pausa();
    await act(async () => botao('Editar regiões', el.querySelector('[data-transporte="Juliano"]')!).click());
    await act(async () => (el.querySelector('[data-uf-edicao="AL"]') as HTMLElement).click());
    await act(async () => botao('Salvar').click());
    await pausa();
    expect([...Object.values((await lerTransporte(repo)).itens)].find((i) => i.nomeLimpo === 'Juliano')?.regioes).toEqual(['SE', 'AL']);
    expect(crm.extras.transporte.chamadas).toHaveLength(0);
    await act(async () => botao('Enviar agora ao CRM').click());
    await pausa();
    expect(crm.extras.transporte.linhas).toHaveLength(3);
    await act(async () => botao(/Base da empresa/).click());
    await pausa(60);
    expect(el.querySelector('[data-testid="transportes-total"]')!.textContent).toMatch(/^3 contatos/);
    expect(el.querySelector('[data-testid="transportes-campanha"]')).toBeNull(); // campanha só da lista deste computador
  });

  it('servidor sem a base: a tela avisa em português', async () => {
    crm.extras.transporte.ativo = false;
    await act(async () => raiz.render(createElement(Transportes, { crm: painel, aoCampanha: () => undefined })));
    await act(async () => botao(/Base da empresa/).click());
    await pausa(60);
    expect(el.textContent).toMatch(/ainda não tem a base de transportadoras/);
  });
});

describe('aba Dados: palavras', () => {
  it('mostra o padrão, salva uma lista nova e volta ao padrão', async () => {
    await act(async () => raiz.render(createElement(PalavrasTransporte, { crm: painel })));
    await pausa();
    const m = el.querySelector('[data-testid="palavras-motorista"]') as HTMLTextAreaElement;
    expect(m.value).toContain('MOTORISTA');
    await act(async () => {
      const set = Object.getOwnPropertyDescriptor(HTMLTextAreaElement.prototype, 'value')!.set!;
      set.call(m, 'bitrem, Carreteiro*');
      m.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await act(async () => botao('Salvar palavras').click());
    await pausa();
    expect((await lerTransporte(repo)).palavras?.motorista).toEqual(['BITREM', 'CARRETEIRO*']);
    await act(async () => botao('Voltar ao padrão').click());
    await pausa();
    expect((await lerTransporte(repo)).palavras).toBeNull();
  });
});

describe('aba Hoje: a linha da atividade', () => {
  let db: Banco;
  it('mostra "Hoje: N contatos feitos, N agendados" (o que o dono vê)', async () => {
    db = await abrirBanco(`hoje-086-${Date.now()}`);
    const r = repoDosExtras(repo)!;
    await registrarAtividade(r, { tipo: 'mensagem', chave: 'a', cliente: false, fonte: 'conversa', em: Date.now() });
    await registrarAtividade(r, { tipo: 'mensagem', chave: 'b', cliente: false, fonte: 'conversa', em: Date.now() });
    await registrarAtividade(r, { tipo: 'agendamento' });
    await act(async () => raiz.render(createElement(Hoje, { db, ativa: true, logadoNoCrm: true, ir: () => undefined, crm: painel })));
    await pausa(80);
    expect(el.querySelector('[data-atividade-hoje]')!.textContent).toBe('Hoje: 2 contatos feitos, 1 agendado');
    db.close();
  });
});

describe('popover do contato: Transporte', () => {
  it('"É transportadora/motorista" marca à mão (sem palavra no nome); mostra "Transporte: Motorista · SE"; "Não é transporte" tira e não volta', async () => {
    const host = document.createElement('div');
    document.body.append(host);
    const s = secaoTransporte({ repo }, { nome: 'Seu Zé do Frete Grande' }, () => undefined);
    host.append(s.el);
    await s.render();
    await act(async () => (s.el.querySelector('[data-marcar-transporte]') as HTMLElement).click());
    const ufs = s.el.querySelector('[data-transporte-ufs]') as HTMLInputElement;
    ufs.value = 'se, ba';
    (s.el.querySelector('[data-transporte-tipo]') as HTMLSelectElement).value = 'transportadora';
    await act(async () => (s.el.querySelector('[data-salvar-transporte]') as HTMLElement).click());
    await pausa();
    const item = Object.values((await lerTransporte(repo)).itens)[0]!;
    expect(item).toMatchObject({ origem: 'manual', tipo: 'transportadora', regioes: ['SE', 'BA'] });
    expect(s.el.querySelector('[data-transporte-resumo]')!.textContent).toBe('Transporte: Transportadora · sem estado');
    await act(async () => (s.el.querySelector('[data-nao-transporte]') as HTMLElement).click());
    await pausa();
    expect(Object.keys((await lerTransporte(repo)).itens)).toHaveLength(0);
    expect(s.el.querySelector('[data-marcar-transporte]')).toBeTruthy();
    // detectado pelo nome: o popover mostra o resumo, e nenhuma etiqueta foi criada
    await absorverNomesNoRepo(repoDosExtras(repo)!, [{ nome: 'JULIANO MOTORISTA ARACAJU SE' }], agora);
    const s2 = secaoTransporte({ repo }, { nome: 'JULIANO MOTORISTA ARACAJU SE' }, () => undefined);
    await s2.render();
    expect(s2.el.querySelector('[data-transporte-resumo]')!.textContent).toBe('Transporte: Motorista · SE');
    expect((await repo.listarEtiquetas()).length).toBe(0);
    host.remove();
  });
});
