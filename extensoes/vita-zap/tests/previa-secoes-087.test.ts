// @vitest-environment jsdom
//
// 0.7.87: filtros da Prévia em seções recolhíveis. Parte pura (resumo de uma linha, selos, Limpar), a seção recolhível (fechada por padrão, abre sozinha
// quando há filtro ativo) e a Prévia inteira no painel (topo essencial, atalhos de 21/45/60/90 dias, Limpar, rotinas). Dados fictícios.

import 'fake-indexeddb/auto';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { abrirBanco, salvarContatos, type Banco } from '../src/shared/banco';
import type { ContatoVarrido } from '../src/shared/contatos';
import { DIAS_SEM_REPETIR } from '../src/shared/constantes';
import { dadosVazios } from '../src/shared/crm-store';
import { hojeNoFuso, somarDias } from '../src/shared/datas';
import { chaveContato } from '../src/shared/nomes';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import type { DadosLocais } from '../src/sidepanel/App';
import type { CrmPainel } from '../src/sidepanel/crm';
import { ESTADO_EXTRAS_VAZIO } from '../src/sidepanel/FiltrosAvancados';
import { Previa } from '../src/sidepanel/Previa';
import { SecaoFiltro } from '../src/sidepanel/previa/SecaoFiltro';
import { contarPorSecao, filtrosLimpos, haFiltroParaLimpar, itensDoResumo, textoDoResumo, type EstadoFiltrosPrevia } from '../src/sidepanel/previa/resumo-filtros';
import { instalarChromeFalso } from './ajuda/chrome-falso';
import { contato, porId } from './ajuda/fabrica';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const BASE: EstadoFiltrosPrevia = {
  contem: '',
  naoContem: '',
  palavraInteira: true,
  regiao: '',
  regiaoMostrarIncertos: false,
  antesDe: '',
  depoisDe: '',
  dias: DIAS_SEM_REPETIR,
  incluirSemConversa: false,
  soMinha: true,
  aguardandoResposta: false,
  tagsSelecionadas: [],
  fasesSelecionadas: [],
  extras: { ...ESTADO_EXTRAS_VAZIO },
};

describe('resumo de uma linha', () => {
  it('o exemplo do dono: "Filtros: CLIENTE · PR · conversa até 14/11 · sem campanha há 14 dias"', () => {
    expect(textoDoResumo({ ...BASE, contem: 'CLIENTE', regiao: 'PR', antesDe: '2026-11-14' })).toBe('Filtros: CLIENTE · PR · conversa até 14/11 · sem campanha há 14 dias');
  });

  it('sem nada escolhido mostra só o prazo padrão entre campanhas (ele sempre vale)', () => {
    expect(textoDoResumo(BASE)).toBe('Filtros: sem campanha há 14 dias');
  });

  it('inclui o que está nas seções recolhíveis, em palavras curtas e em ordem estável', () => {
    const e: EstadoFiltrosPrevia = {
      ...BASE,
      contem: 'CLIENTE, SAL',
      naoContem: 'FORNECEDOR',
      regiao: 'pr, 45',
      depoisDe: '2026-09-01',
      tagsSelecionadas: ['Ativo'],
      fasesSelecionadas: ['negociando'],
      aguardandoResposta: true,
      dias: 30,
      incluirSemConversa: true,
      extras: { ...ESTADO_EXTRAS_VAZIO, tagsExcluir: ['Perdido'], compraTipo: 'mais-de', compraDias: 45, saiu: 'esconder', diasDe: '30', diasAte: '90', campanhaId: 'ultima', campanhaResultado: 'nao-respondeu' },
    };
    expect(itensDoResumo(e)).toEqual([
      'CLIENTE, SAL',
      'PR, 45',
      'conversa desde 01/09',
      'nome sem "FORNECEDOR"',
      'com a tag: Ativo',
      'sem a tag: Perdido',
      'fase: Negociando',
      'aguardando resposta',
      'sem campanha há 30 dias',
      'campanha anterior: não respondeu',
      'com contatos da agenda',
      'comprou há mais de 45 dias',
      'sem quem saiu do WhatsApp Web',
      'sem conversa entre 30 e 90 dias',
    ]);
  });
});

describe('selos e "Limpar"', () => {
  it('conta só o que está ativo em cada seção (o topo e o padrão não contam)', () => {
    expect(contarPorSecao(BASE)).toEqual({ nome: 0, tags: 0, fase: 0, campanhas: 0, avancado: 0 });
    const e: EstadoFiltrosPrevia = {
      ...BASE,
      contem: 'CLIENTE',
      regiao: 'PR',
      antesDe: '2026-11-14',
      naoContem: 'X',
      tagsSelecionadas: ['A'],
      fasesSelecionadas: ['novo'],
      aguardandoResposta: true,
      dias: 20,
      incluirSemConversa: true,
      extras: { ...ESTADO_EXTRAS_VAZIO, tagsExcluir: ['B'], grupos: ['semRetorno' as never], campanhaId: 'ultima', saiu: 'so', diasAte: '60' },
    };
    expect(contarPorSecao(e)).toEqual({ nome: 1, tags: 2, fase: 3, campanhas: 2, avancado: 3 });
  });

  it('"Limpar" volta tudo ao padrão, menos "Só conversa minha" e "Palavra inteira"', () => {
    const e: EstadoFiltrosPrevia = { ...BASE, soMinha: false, palavraInteira: false, contem: 'A', naoContem: 'B', regiao: 'PR', antesDe: '2026-11-14', dias: 40, tagsSelecionadas: ['T'], fasesSelecionadas: ['novo'], extras: { ...ESTADO_EXTRAS_VAZIO, saiu: 'so' } };
    expect(haFiltroParaLimpar(e)).toBe(true);
    const l = filtrosLimpos(e);
    expect(l).toEqual({ ...BASE, soMinha: false, palavraInteira: false });
    expect(haFiltroParaLimpar(l)).toBe(false);
  });
});

describe('seção recolhível', () => {
  let raiz: Root;
  let el: HTMLElement;
  beforeEach(() => {
    el = document.createElement('div');
    document.body.append(el);
    raiz = createRoot(el);
  });
  afterEach(async () => {
    await act(async () => raiz.unmount());
    el.remove();
  });
  const secao = (ativos: number) => createElement(SecaoFiltro, { id: 'x', titulo: 'Seção de teste', ativos, children: createElement('p', null, 'corpo') });
  const detalhes = () => el.querySelector('details[data-secao-filtro="x"]') as HTMLDetailsElement;
  const selo = () => el.querySelector('[data-selo-secao="x"]');

  it('sem filtro ativo: fechada e sem selo', async () => {
    await act(async () => raiz.render(secao(0)));
    expect(detalhes().open).toBe(false);
    expect(selo()).toBeNull();
  });

  it('com filtro ativo ao carregar: abre sozinha e mostra o selo com a quantidade', async () => {
    await act(async () => raiz.render(secao(2)));
    expect(detalhes().open).toBe(true);
    expect(selo()?.textContent).toBe('2');
    expect(selo()?.getAttribute('aria-label')).toBe('2 filtros ativos');
  });

  it('um filtro que passa a valer depois (rotina aplicada) abre a seção; zerar o filtro não fecha na cara da pessoa', async () => {
    await act(async () => raiz.render(secao(0)));
    expect(detalhes().open).toBe(false);
    await act(async () => raiz.render(secao(1)));
    expect(detalhes().open).toBe(true);
    expect(selo()?.getAttribute('aria-label')).toBe('1 filtro ativo');
    await act(async () => raiz.render(secao(0)));
    expect(detalhes().open).toBe(true);
    expect(selo()).toBeNull();
  });
});

describe('Prévia no painel', () => {
  const hoje = hojeNoFuso(new Date());
  const dataHa = (d: number) => somarDias(hoje, -d);
  const c = (nome: string, ultimaConversa: string): ContatoVarrido => ({ chave: chaveContato(nome), nome, rotuloData: 'x', ultimaConversa, revisarData: null, soNumero: false, pareceGrupo: false, temConversa: true, duplicado: false, varridoEm: new Date().toISOString(), ultimaDeMim: true } as ContatoVarrido);
  const CONTATOS = [c('CLIENTE Ana', dataHa(60)), c('CLIENTE Bia', dataHa(10)), c('CLIENTE Caio', dataHa(50))];
  let db: Banco;
  let raiz: Root;
  let el: HTMLElement;
  let n = 0;
  const esperar = (ms: number) => act(async () => new Promise<void>((ok) => setTimeout(ok, ms)));
  const texto = () => (el.textContent ?? '').replace(/\s+/g, ' ');
  const resumo = () => (el.querySelector('[data-resumo-filtros]')?.textContent ?? '').replace(/\s+/g, ' ');
  const contador = () => (el.querySelector('[data-contador-ao-vivo]')?.textContent ?? '').replace(/\s+/g, ' ');
  const entram = () => Number(/(\d+) entram/.exec(contador())?.[1]);
  const secao = (id: string) => el.querySelector(`details[data-secao-filtro="${id}"]`) as HTMLDetailsElement;
  const selo = (id: string) => el.querySelector(`[data-selo-secao="${id}"]`)?.textContent ?? null;
  const botao = (t: string) => [...el.querySelectorAll('button')].find((x) => (x.textContent ?? '').trim() === t) as HTMLButtonElement;
  const campo = (rotulo: string) => [...el.querySelectorAll('label')].find((l) => (l.textContent ?? '').startsWith(rotulo))?.querySelector('input') as HTMLInputElement;
  async function digitar(input: HTMLInputElement, valor: string) {
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, valor);
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    await esperar(350);
  }

  async function montar() {
    const d = dadosVazios();
    const repo = Object.assign(new RepositorioLocal(), { conta: async () => ({ baseUrl: 'x', usuario: null, pendentes: 0, falhas: [], sincronizadoEm: null }) });
    d.contatos = porId(contato('CLIENTE Ana'));
    const crm = { dados: d, agora: new Date(), repo, fazer: async (op: (r: unknown) => unknown) => op(repo), recarregar: async () => undefined } as unknown as CrmPainel;
    const dados: DadosLocais = { contatos: CONTATOS, campanhas: [], envios: [], naoEnviar: [] };
    await salvarContatos(db, dados.contatos);
    el = document.createElement('div');
    document.body.append(el);
    raiz = createRoot(el);
    await act(async () => raiz.render(createElement(Previa, { db, dados, crm, aoAprovar: async () => undefined })));
    await esperar(40);
  }

  beforeEach(async () => {
    localStorage.clear();
    instalarChromeFalso();
    db = await abrirBanco(`previa-secoes-087-${Date.now()}-${(n += 1)}`);
  });
  afterEach(async () => {
    await act(async () => raiz?.unmount());
    el?.remove();
  });

  it('no topo só o essencial; as cinco seções existem, FECHADAS e sem selo', async () => {
    await montar();
    for (const id of ['nome', 'tags', 'fase', 'campanhas', 'avancado']) {
      expect(secao(id), id).toBeTruthy();
      expect(secao(id).open, id).toBe(false);
      expect(selo(id), id).toBeNull();
    }
    const topo = el.querySelector('[data-filtros-essenciais]') as HTMLElement;
    expect(topo.textContent).toContain('Nome contém');
    expect(topo.textContent).toContain('Região');
    expect(topo.textContent).toContain('Última conversa até o dia');
    expect(topo.textContent).toContain('Só contatos com conversa já feita por mim');
    // o que é "mais" não está no topo
    expect(topo.textContent).not.toContain('Nome NÃO contém');
    expect(topo.textContent).not.toContain('Palavra inteira');
    expect(topo.textContent).not.toContain('Excluir quem recebeu campanha');
    expect(topo.textContent).not.toContain('Incluir contatos salvos da agenda');
    expect([...el.querySelectorAll('summary')].map((s) => s.textContent?.trim()).filter((t) => ['Mais filtros de nome', 'Tags e etiquetas', 'Fase e funil', 'Campanhas anteriores', 'Avançado'].includes(t ?? ''))).toHaveLength(5);
  });

  it('o resumo de uma linha acompanha o que se digita, e "Limpar" só aparece quando há o que limpar', async () => {
    await montar();
    expect(resumo()).toContain('Filtros: CLIENTE · sem campanha há 14 dias');
    expect(el.querySelector('[data-limpar-filtros]')).not.toBeNull(); // "CLIENTE" já é um filtro (o padrão da preferência)
    await digitar(campo('Região'), 'PR');
    expect(resumo()).toContain('Filtros: CLIENTE · PR · sem campanha há 14 dias');
  });

  it('atalhos 21/45/60/90: "45 dias ou mais" preenche "Última conversa até", filtra e aparece no resumo; clicar de novo desfaz', async () => {
    await montar();
    expect(entram()).toBe(3);
    await act(async () => botao('45 dias ou mais').click());
    await esperar(350);
    expect(campo('Última conversa até o dia').value).toBe(dataHa(45));
    expect(resumo()).toContain('conversa até ');
    expect(botao('45 dias ou mais').getAttribute('aria-pressed')).toBe('true');
    expect(entram()).toBe(2); // Ana (60) e Caio (50); Bia (10) fica de fora
    await act(async () => botao('45 dias ou mais').click());
    await esperar(350);
    expect(campo('Última conversa até o dia').value).toBe('');
    expect(entram()).toBe(3);
    for (const d of [21, 45, 60, 90]) expect(botao(`${d} dias ou mais`)).toBeTruthy();
  });

  it('um filtro numa seção fechada põe o selo e abre a seção; o resumo mostra o filtro', async () => {
    await montar();
    await digitar(campo('Nome NÃO contém'), 'Caio');
    expect(selo('nome')).toBe('1');
    expect(secao('nome').open).toBe(true);
    expect(resumo()).toContain('nome sem "Caio"');
    expect(entram()).toBe(2);
  });

  it('"Limpar" tira os filtros (menos "Só conversa minha"), o resumo volta e quem estava fora entra de novo', async () => {
    await montar();
    await digitar(campo('Nome NÃO contém'), 'Caio');
    await digitar(campo('Região'), 'PR');
    expect(entram()).toBe(0); // região PR: ninguém tem UF nem telefone conhecido
    await act(async () => (el.querySelector('[data-limpar-filtros]') as HTMLButtonElement).click());
    await esperar(350);
    expect(campo('Nome NÃO contém').value).toBe('');
    expect(campo('Região').value).toBe('');
    expect(campo('Nome contém').value).toBe('');
    expect(resumo()).toBe('Filtros: sem campanha há 14 dias');
    expect(el.querySelector('[data-limpar-filtros]')).toBeNull();
    expect(selo('nome')).toBeNull();
    expect(entram()).toBe(3);
    expect(campo('Só contatos com conversa já feita por mim').checked).toBe(true); // regra de segurança continua como estava
  });

  it('um modelo de rotina que ativa filtros abre as seções certas, com selo (os filtros ainda são os mesmos estados de antes)', async () => {
    await montar();
    const exemplos = el.querySelector('[data-rotinas-exemplo]') as HTMLElement;
    await act(async () => ([...exemplos.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes('Negociação parada')) as HTMLElement).click());
    await esperar(40);
    expect(selo('fase')).not.toBeNull();
    expect(secao('fase').open).toBe(true);
    expect(resumo()).toContain('grupo:');
  });

  it('a explicação curta tem um "?" e a completa continua na tela, recolhida', async () => {
    await montar();
    expect(texto()).toContain('Vale a sigla no nome ou o DDD do telefone');
    const mais = el.querySelector('details.dica-mais') as HTMLDetailsElement;
    expect(mais.open).toBe(false);
    expect(mais.querySelector('summary')?.textContent).toBe('?');
    expect(mais.textContent).toContain('Atende quem tem a UF como palavra no nome');
    await act(async () => (mais.querySelector('summary') as HTMLElement).click());
  });

  it('nada de emoji nos textos novos dos filtros', async () => {
    await montar();
    const t = [...el.querySelectorAll('[data-filtros-previa] summary, [data-resumo-filtros], [data-filtros-essenciais] label')].map((x) => x.textContent ?? '').join(' ');
    expect(t).not.toMatch(/\p{Extended_Pictographic}/u);
  });
});
