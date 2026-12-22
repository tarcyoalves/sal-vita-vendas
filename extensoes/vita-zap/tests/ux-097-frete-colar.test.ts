// @vitest-environment jsdom
//
// 0.7.97: "Colar na conversa" (cotação de frete). No WhatsApp SINTÉTICO: só preenche a caixa da conversa aberta, nunca envia e não sobrescreve
// rascunho sem confirmação. No painel: o botão pede a colagem e pergunta antes de substituir.

import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { colarNaConversaAberta, lerConversa, pararObservacao } from '../src/content/execucao';
import type { TabelaFrete } from '../src/shared/frete';
import type { LeadsCRM } from '../src/shared/leads';
import type { PedidoConteudo, RespostaConteudo } from '../src/shared/mensagens';
import { CalculadoraFrete } from '../src/sidepanel/CalculadoraFrete';
import { instalarChromeFalso } from './ajuda/chrome-falso';
import { montarWhatsAppWeb2026, rodar, type WhatsAppWeb2026 } from './ajuda/whatsapp-web-2026';

const pedir = vi.fn(async (_p: PedidoConteudo, _f?: boolean): Promise<RespostaConteudo> => ({ ok: true, nome: 'Ana Cliente' }));
vi.mock('../src/sidepanel/whatsapp', () => ({ pedir: (p: PedidoConteudo, f?: boolean) => pedir(p, f) }));

const COTACAO = 'Cotação de frete (prazo: Prazo B)\n\nCarga batida\nFrete por tonelada: R$ 100,00';

describe('colarNaConversaAberta (WhatsApp falso)', () => {
  let wa: WhatsAppWeb2026;
  beforeAll(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: new Date('2026-11-17T13:00:00Z') });
  });
  afterAll(() => vi.useRealTimers());
  beforeEach(() => {
    pararObservacao();
    wa = montarWhatsAppWeb2026([{ nome: 'Ana Cliente', data: '15/11/2026', icone: 'msg-dblcheck', previa: 'Segue a tabela' }]);
  });
  const caixa = () => document.querySelector<HTMLElement>('#main footer div[contenteditable="true"]')!;
  const digitar = (t: string) => {
    const p = document.createElement('p');
    p.textContent = t;
    caixa().replaceChildren(p);
  };
  const junto = (t: string) => t.replace(/\s+/g, ' ').trim();

  it('sem conversa aberta: avisa e não faz nada', async () => {
    expect(await rodar(colarNaConversaAberta(COTACAO))).toMatchObject({ ok: false, codigo: 'cabecalho' });
  });

  it('caixa vazia: preenche o campo e não envia', async () => {
    await rodar(lerConversa('Ana Cliente'));
    const r = await rodar(colarNaConversaAberta(COTACAO));
    expect(r).toMatchObject({ ok: true, nome: 'Ana Cliente' });
    expect(junto(wa.textoDaCaixa())).toBe(junto(COTACAO));
    expect(wa.proibido).toEqual([]);
  });

  it('com rascunho: não mexe; só substitui com a confirmação e na mesma conversa', async () => {
    await rodar(lerConversa('Ana Cliente'));
    digitar('meu rascunho');
    expect(await rodar(colarNaConversaAberta(COTACAO))).toMatchObject({ ok: false, codigo: 'rascunho_diferente' });
    expect(wa.textoDaCaixa()).toBe('meu rascunho');
    expect(await rodar(colarNaConversaAberta(COTACAO, true, 'Outro Contato'))).toMatchObject({ ok: false, codigo: 'cabecalho' });
    expect(wa.textoDaCaixa()).toBe('meu rascunho');
    expect(await rodar(colarNaConversaAberta(COTACAO, true, 'Ana Cliente'))).toMatchObject({ ok: true });
    expect(junto(wa.textoDaCaixa())).toBe(junto(COTACAO));
    expect(wa.proibido).toEqual([]);
  });
});

describe('botões no bloco Frete', () => {
  (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
  const TABELA: TabelaFrete = { prazos: [{ id: 'p2', rotulo: 'Prazo B', fator: 0.9 }], prazoPadrao: 'p2', adicionais: [{ id: 'batida', rotulo: 'Carga batida', valorPorTonelada: 0 }], embalagens: [{ id: 'e1', rotulo: 'Saco 10 kg', pesoKg: 10 }], atualizadoEm: null, atualizadoPor: null };
  const servico = { freteObter: async () => ({ ok: true, tabela: TABELA, em: 1, doCache: false, desatualizado: false }) } as unknown as Pick<LeadsCRM, 'freteObter'>;
  let raiz: Root;
  let el: HTMLElement;
  const pausa = () => act(async () => void (await new Promise((r) => setTimeout(r, 20))));
  const q = <T extends HTMLElement>(s: string) => el.querySelector<T>(s)!;
  const clicar = async (s: string) => {
    await act(async () => q(s).click());
    await pausa();
  };

  beforeEach(async () => {
    instalarChromeFalso();
    localStorage.clear();
    pedir.mockClear();
    el = document.createElement('div');
    document.body.replaceChildren(el);
    raiz = createRoot(el);
    await act(async () => raiz.render(createElement(CalculadoraFrete, { servico })));
    await pausa();
    await clicar('[data-testid="frete-alternar"]');
    await act(async () => {
      const i = q<HTMLInputElement>('[data-testid="frete-valor"]');
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(i, '90');
      i.dispatchEvent(new Event('input', { bubbles: true }));
    });
  });
  afterEach(async () => {
    await act(async () => raiz.unmount());
    vi.restoreAllMocks();
  });

  it('um clique pede a colagem uma vez, com o texto só do frete', async () => {
    await clicar('[data-testid="frete-colar-botao"]');
    expect(pedir).toHaveBeenCalledTimes(1);
    const p = pedir.mock.calls[0][0];
    expect(p.tipo).toBe('colarNaConversa');
    expect((p as { texto: string }).texto).toContain('Frete por tonelada: R$ 100,00');
    expect((p as { substituirRascunho?: boolean }).substituirRascunho).toBeUndefined();
    expect(q('[data-testid="frete-colar-msg"]').textContent).toContain('Ana Cliente. Confira e aperte Enter');
  });

  it('rascunho na caixa: pergunta; recusando não substitui, aceitando manda substituir naquela conversa', async () => {
    const rascunho: RespostaConteudo = { ok: false, codigo: 'rascunho_diferente', erro: 'A conversa de "Ana Cliente" já tem um rascunho diferente na caixa. Não mexi nele.' };
    const confirmar = vi.spyOn(window, 'confirm').mockReturnValue(false);
    pedir.mockResolvedValueOnce(rascunho);
    await clicar('[data-testid="frete-colar-botao"]');
    expect(confirmar).toHaveBeenCalledTimes(1);
    expect(pedir).toHaveBeenCalledTimes(1);
    expect(q('[data-testid="frete-colar-msg"]').textContent).toContain('continua como estava');
    confirmar.mockReturnValue(true);
    pedir.mockResolvedValueOnce(rascunho);
    await clicar('[data-testid="frete-colar-botao"]');
    expect(pedir).toHaveBeenCalledTimes(3);
    expect(pedir.mock.calls[2][0]).toMatchObject({ tipo: 'colarNaConversa', substituirRascunho: true, conversa: 'Ana Cliente' });
  });
});
