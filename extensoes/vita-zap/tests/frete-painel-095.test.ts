// @vitest-environment jsdom
//
// 0.7.95: a calculadora de frete no painel (jsdom). Tabela FICTÍCIA; o serviço é um falso que conta as chamadas. Abre/fecha e lembra, cálculo exibido,
// vírgula, troca de prazo, cenários separados, estados sem login / sem tabela, cache de 30 min (com o ServicoCrm de verdade) e o lugar no topo do App.

import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { TabelaFrete } from '../src/shared/frete';
import type { LeadsCRM } from '../src/shared/leads';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import { ServicoCrm } from '../src/shared/servico-crm';
import { VALIDADE_FRETE_MS, type ResultadoFrete } from '../src/shared/servico-frete';
import { App } from '../src/sidepanel/App';
import { CalculadoraFrete } from '../src/sidepanel/CalculadoraFrete';
import { instalarChromeFalso } from './ajuda/chrome-falso';
import { BASE, criarCrmFalso, EMAIL, SENHA } from './ajuda/crm-falso';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const TABELA: TabelaFrete = {
  prazos: [
    { id: 'p1', rotulo: 'Prazo A', fator: 0.8 },
    { id: 'p2', rotulo: 'Prazo B', fator: 0.9 },
  ],
  prazoPadrao: 'p2',
  adicionais: [
    { id: 'batida', rotulo: 'Carga batida', valorPorTonelada: 0 },
    { id: 'paletizada', rotulo: 'Paletizada', valorPorTonelada: 10 },
    { id: 'descarga', rotulo: 'Descarga pela salina', valorPorTonelada: 25 },
  ],
  embalagens: [
    { id: 'e1', rotulo: 'Saco 10 kg', pesoKg: 10 },
    { id: 'e2', rotulo: 'Fardo 40 kg', pesoKg: 40 },
  ],
  atualizadoEm: '2026-12-01T12:00:00.000Z',
  atualizadoPor: 'Admin fictício',
};

let raiz: Root;
let el: HTMLElement;
const pausa = (ms = 30) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const q = <T extends Element = HTMLElement>(sel: string): T | null => el.querySelector<T>(sel);
const texto = (sel: string): string => (q(sel)?.textContent ?? '').replace(/\s+/g, ' ').trim();

/** Digita como o usuário (o React só enxerga o valor pelo setter nativo). */
async function digitar(input: HTMLInputElement, valor: string): Promise<void> {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, valor);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
async function escolher(sel: HTMLSelectElement, valor: string): Promise<void> {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')!.set!.call(sel, valor);
    sel.dispatchEvent(new Event('change', { bubbles: true }));
  });
}
const clicar = (sel: string) => act(async () => q(sel)!.click());

function servicoFalso(resposta: ResultadoFrete) {
  const freteObter = vi.fn(async (_o?: { forcar?: boolean }): Promise<ResultadoFrete> => resposta);
  return { freteObter, servico: { freteObter } as Pick<LeadsCRM, 'freteObter'> };
}
const ok = (tabela: TabelaFrete | null): ResultadoFrete => ({ ok: true, tabela, em: 1, doCache: false, desatualizado: false });

async function montar(servico: Pick<LeadsCRM, 'freteObter'>): Promise<void> {
  await act(async () => raiz.render(createElement(CalculadoraFrete, { servico })));
  await pausa();
}

beforeEach(() => {
  instalarChromeFalso();
  localStorage.clear();
  el = document.createElement('div');
  document.body.append(el);
  raiz = createRoot(el);
});
afterEach(async () => {
  await act(async () => raiz.unmount());
  el.remove();
});

describe('bloco Frete: abrir e fechar', () => {
  it('nasce recolhido (só a linha "Frete"), abre e fecha, e lembra a escolha', async () => {
    const { servico } = servicoFalso(ok(TABELA));
    await montar(servico);
    expect(q('[data-testid="frete-alternar"]')!.textContent).toContain('Frete');
    expect(q('[data-testid="frete-alternar"]')!.getAttribute('aria-expanded')).toBe('false');
    expect(q('[data-testid="frete-corpo"]')).toBeNull();
    await clicar('[data-testid="frete-alternar"]');
    expect(q('[data-testid="frete-corpo"]')).not.toBeNull();
    expect(q('[data-testid="frete-alternar"]')!.getAttribute('aria-expanded')).toBe('true');
    // remontar (painel reaberto): continua aberto
    await act(async () => raiz.unmount());
    raiz = createRoot(el);
    await montar(servico);
    expect(q('[data-testid="frete-corpo"]')).not.toBeNull();
    await clicar('[data-testid="frete-alternar"]');
    expect(q('[data-testid="frete-corpo"]')).toBeNull();
    await act(async () => raiz.unmount());
    raiz = createRoot(el);
    await montar(servico);
    expect(q('[data-testid="frete-corpo"]')).toBeNull();
  });

  it('busca a tabela ao abrir o painel e a cada abertura do bloco (o serviço é quem aplica os 30 min), nunca por timer', async () => {
    const { servico, freteObter } = servicoFalso(ok(TABELA));
    vi.useFakeTimers({ toFake: ['setInterval', 'setTimeout'] });
    try {
      await act(async () => raiz.render(createElement(CalculadoraFrete, { servico })));
      expect(freteObter).toHaveBeenCalledTimes(1);
      await clicar('[data-testid="frete-alternar"]');
      expect(freteObter).toHaveBeenCalledTimes(2);
      await clicar('[data-testid="frete-alternar"]'); // fechar não consulta
      expect(freteObter).toHaveBeenCalledTimes(2);
      await act(async () => void (await vi.advanceTimersByTimeAsync(3 * 60 * 60_000)));
      expect(freteObter).toHaveBeenCalledTimes(2);
    } finally {
      vi.useRealTimers();
    }
  });
});

describe('bloco Frete: cálculo', () => {
  async function aberto() {
    const f = servicoFalso(ok(TABELA));
    await montar(f.servico);
    await clicar('[data-testid="frete-alternar"]');
    return f;
  }
  const valor = (): HTMLInputElement => q<HTMLInputElement>('[data-testid="frete-valor"]')!;
  const celula = (cenario: string, col: string): string => texto(`[data-cenario="${cenario}"] [data-col="${col}"]`);

  it('sem número digitado: pede o frete do motorista e não mostra tabela', async () => {
    await aberto();
    expect(el.textContent).toContain('Digite o frete do motorista');
    expect(q('[data-testid="frete-tabela"]')).toBeNull();
  });

  it('mostra por tonelada e por embalagem em cada cenário, no prazo padrão', async () => {
    await aberto();
    expect(q<HTMLSelectElement>('[data-testid="frete-prazo"]')!.value).toBe('p2');
    await digitar(valor(), '90');
    // fator 0,9: batida 90/0,9 = 100,00; paletizada 100/0,9 = 111,11; descarga 115/0,9 = 127,78
    expect(celula('batida', 'tonelada')).toBe('100,00');
    expect(celula('paletizada', 'tonelada')).toBe('111,11');
    expect(celula('descarga', 'tonelada')).toBe('127,78');
    // por embalagem = por t x kg / 1000 (sem arredondar antes): 10 kg e 40 kg
    expect(celula('batida', 'e1')).toBe('1,00');
    expect(celula('batida', 'e2')).toBe('4,00');
    expect(celula('descarga', 'e2')).toBe('5,11');
    const cabecalho = [...el.querySelectorAll('thead th')].map((t) => t.textContent);
    expect(cabecalho).toEqual(['Cenário', 'por t', 'Saco 10 kg', 'Fardo 40 kg']);
  });

  it('aceita vírgula (e milhar com ponto)', async () => {
    await aberto();
    await digitar(valor(), '90,45');
    expect(celula('batida', 'tonelada')).toBe('100,50');
    await digitar(valor(), '1.080');
    expect(celula('batida', 'tonelada')).toBe('1.200,00');
  });

  it('trocar o prazo recalcula na hora', async () => {
    await aberto();
    await digitar(valor(), '80');
    expect(celula('batida', 'tonelada')).toBe('88,89');
    await escolher(q<HTMLSelectElement>('[data-testid="frete-prazo"]')!, 'p1');
    expect(celula('batida', 'tonelada')).toBe('100,00');
    expect(celula('paletizada', 'tonelada')).toBe('112,50');
  });

  it('cenários SEPARADOS: três linhas, cada uma com o seu adicional, nenhuma com a soma', async () => {
    await aberto();
    await digitar(valor(), '90');
    expect([...el.querySelectorAll('tbody tr')].map((t) => t.querySelector('th')!.textContent)).toEqual(['Carga batida', 'Paletizada', 'Descarga pela salina']);
    const somado = ((90 + 10 + 25) / 0.9).toFixed(2).replace('.', ',');
    expect(el.textContent).not.toContain(somado);
  });

  it('texto que não é número: avisa e não mostra tabela', async () => {
    await aberto();
    await digitar(valor(), 'abc');
    expect(q('[data-testid="frete-invalido"]')).not.toBeNull();
    expect(q('[data-testid="frete-tabela"]')).toBeNull();
    await digitar(valor(), '');
    expect(q('[data-testid="frete-invalido"]')).toBeNull();
  });

  it('muitas embalagens: vira cartões (sem tabela larga), com os mesmos valores e R$', async () => {
    const larga: TabelaFrete = { ...TABELA, embalagens: [1, 2, 3, 4, 5].map((n) => ({ id: `e${n}`, rotulo: `Emb ${n}`, pesoKg: n * 10 })) };
    await montar(servicoFalso(ok(larga)).servico);
    await clicar('[data-testid="frete-alternar"]');
    await digitar(valor(), '90');
    expect(q('[data-testid="frete-tabela"]')).toBeNull();
    expect(el.querySelectorAll('[data-testid="frete-cartoes"] .frete-cartao')).toHaveLength(3);
    expect(texto('[data-cenario="batida"] [data-col="tonelada"]')).toBe('R$ 100,00');
    expect(texto('[data-cenario="batida"] [data-col="e5"]')).toBe('R$ 5,00');
  });

  it('"Atualizar tabela" força a consulta', async () => {
    const f = await aberto();
    f.freteObter.mockClear();
    const botao = [...el.querySelectorAll('button')].find((b) => b.textContent === 'Atualizar tabela')!;
    await act(async () => botao.click());
    expect(f.freteObter).toHaveBeenCalledWith({ forcar: true });
  });

  it('nunca mostra preço de produto: só frete', async () => {
    await aberto();
    await digitar(valor(), '90');
    expect(el.textContent ?? '').not.toMatch(/produto|preço do sal|tabela de preço/i);
  });
});

describe('bloco Frete: estados', () => {
  it('sem login: "Entre no CRM para ver a tabela de frete"', async () => {
    await montar(servicoFalso({ ok: false, situacao: 'sem-login', motivo: 'sem login no CRM' }).servico);
    await clicar('[data-testid="frete-alternar"]');
    expect(texto('[data-testid="frete-sem-login"]')).toBe('Entre no CRM para ver a tabela de frete');
    expect(q('[data-testid="frete-valor"]')).toBeNull();
  });

  it('o admin ainda não cadastrou: mensagem clara e botão para tentar de novo', async () => {
    await montar(servicoFalso(ok(null)).servico);
    await clicar('[data-testid="frete-alternar"]');
    expect(texto('[data-testid="frete-sem-tabela"]')).toBe('O admin ainda não cadastrou a tabela de frete no CRM (menu Tabela de frete do Vita Zap)');
    expect([...el.querySelectorAll('button')].some((b) => b.textContent === 'Atualizar tabela')).toBe(true);
  });

  it('CRM sem o router ou fora do ar: mostra o motivo, sem quebrar', async () => {
    await montar(servicoFalso({ ok: false, situacao: 'falhou', motivo: 'o servidor do CRM ainda não tem a tabela de frete' }).servico);
    await clicar('[data-testid="frete-alternar"]');
    expect(texto('[data-testid="frete-erro"]')).toContain('ainda não tem a tabela de frete');
  });

  it('o serviço lança erro (extensão sem resposta): mostra o motivo', async () => {
    const servico = { freteObter: vi.fn(async () => { throw new Error('A extensão não respondeu.'); }) } as unknown as Pick<LeadsCRM, 'freteObter'>;
    await montar(servico);
    await clicar('[data-testid="frete-alternar"]');
    expect(texto('[data-testid="frete-erro"]')).toContain('A extensão não respondeu');
  });

  it('a consulta falhou mas há tabela guardada: avisa que é a última', async () => {
    await montar(servicoFalso({ ok: true, tabela: TABELA, em: 1, doCache: true, desatualizado: true }).servico);
    await clicar('[data-testid="frete-alternar"]');
    expect(el.textContent).toContain('mostrando a última tabela guardada');
  });
});

describe('bloco Frete: cache de 30 min com o serviço de verdade', () => {
  it('abrir o painel, abrir o bloco e abrir de novo dentro de 30 min: 1 chamada ao CRM; depois de 30 min, mais 1', async () => {
    let agora = new Date('2026-12-16T15:00:00Z').getTime();
    const crm = criarCrmFalso([], () => agora);
    crm.frete.tabela = { ...TABELA, atualizadoEm: new Date(TABELA.atualizadoEm!) };
    const servico = new ServicoCrm(new RepositorioLocal(() => agora), crm.transporte, () => agora, async () => '');
    await servico.definirUrl(BASE);
    await servico.entrar(EMAIL, SENHA);
    await montar(servico);
    await clicar('[data-testid="frete-alternar"]');
    await digitar(q<HTMLInputElement>('[data-testid="frete-valor"]')!, '90');
    expect(texto('[data-cenario="batida"] [data-col="tonelada"]')).toBe('100,00');
    await clicar('[data-testid="frete-alternar"]');
    await clicar('[data-testid="frete-alternar"]');
    expect(crm.chamadas('zapFrete.obter')).toHaveLength(1);
    agora += VALIDADE_FRETE_MS + 1000;
    await clicar('[data-testid="frete-alternar"]');
    await clicar('[data-testid="frete-alternar"]');
    expect(crm.chamadas('zapFrete.obter')).toHaveLength(2);
  });
});

describe('bloco Frete no topo do App', () => {
  it('fica no cabeçalho "Vita Zap", antes das abas, e não esconde nada do topo', async () => {
    (globalThis as unknown as { indexedDB: IDBFactory }).indexedDB = new IDBFactory();
    await act(async () => raiz.render(createElement(App)));
    await pausa(150);
    const topo = q('header.topo')!;
    expect(topo.textContent).toContain('Vita Zap');
    expect(topo.querySelector('.topo-marca')?.getAttribute('title')).toContain('você aperta o Enter');
    expect(topo.contains(q('[data-testid="frete"]'))).toBe(true); // 0.8.0: a calculadora mora na linha do cabeçalho
    expect(q('[data-testid="frete-alternar"]')!.compareDocumentPosition(q('nav.abas')!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });
});
