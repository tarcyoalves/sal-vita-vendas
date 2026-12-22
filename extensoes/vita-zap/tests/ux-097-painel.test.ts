// @vitest-environment jsdom
//
// 0.7.97 no painel: Lembretes (Adiar com opções, Desfazer, "Abrir próximo" uma por clique), "Lembrar de novo?" no Funil e o cartão de cliente compacto.

import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { act, createElement, type ReactElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { abrirBanco } from '../src/shared/banco';
import { prazoRapido } from '../src/shared/crm-lembretes';
import { CHAVE_ACAO_PENDENTE } from '../src/shared/crm-store';
import type { Lembrete } from '../src/shared/crm-tipos';
import { useCrm } from '../src/sidepanel/crm';
import { Clientes } from '../src/sidepanel/Clientes';
import { Funil } from '../src/sidepanel/Funil';
import { Lembretes } from '../src/sidepanel/Lembretes';
import { instalarChromeFalso, type ChromeFalso } from './ajuda/chrome-falso';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const HORA = 3_600_000;
const lembrete = (id: string, nome: string, venceEm: number): Lembrete => ({ id, contatoId: `c-${id}`, nome, venceEm, criadoEm: 1, status: 'pendente', rascunho: `Oi ${nome}` });
const contato = (nome: string, extra: Record<string, unknown> = {}) => ({ id: `id-${nome}`, nome, chave: nome.toLowerCase(), etiquetas: [], notas: [], criadoEm: 1, atualizadoEm: 1, ...extra });

let raiz: Root;
let el: HTMLElement;
let chrome: ChromeFalso;
let base: number;
let n = 0;

const pausa = () => act(async () => void (await new Promise((r) => setTimeout(r, 40))));
const botao = (texto: string, dentro: ParentNode = el): HTMLButtonElement => {
  const b = [...dentro.querySelectorAll('button')].find((x) => x.textContent?.trim() === texto);
  if (!b) throw new Error(`botão "${texto}" não encontrado`);
  return b as HTMLButtonElement;
};
const clicar = async (b: HTMLElement) => {
  await act(async () => b.click());
  await pausa();
};
const lembretes = () => chrome.dados.get('vz.lembretes') as Lembrete[];
const vencidos = () => el.querySelector('[data-secao="Vencidos"]') as HTMLElement;
const pedidoDeAbertura = () => chrome.dados.get(CHAVE_ACAO_PENDENTE) as { nome: string; rascunho?: string; disparoAutomatico?: boolean } | undefined;

function ComCrm({ tela }: { tela: (crm: ReturnType<typeof useCrm>) => ReactElement }) {
  return tela(useCrm());
}
async function montar(tela: (crm: ReturnType<typeof useCrm>) => ReactElement) {
  await act(async () => raiz.render(createElement(ComCrm, { tela })));
  await pausa();
}

beforeEach(() => {
  (globalThis as unknown as { indexedDB: IDBFactory }).indexedDB = new IDBFactory();
  localStorage.clear();
  base = Date.now();
  chrome = instalarChromeFalso({
    'vz.lembretes': [lembrete('a', 'Ana', base - 3 * HORA), lembrete('b', 'Bia', base - 2 * HORA)],
    'vz.contatos': { 'id-Caio': contato('CLIENTE Caio', { id: 'id-Caio', fase: 'negociando', telefone: '5584999990000' }) },
  });
  (chrome.chrome as { tabs: { query: () => Promise<unknown[]> } }).tabs.query = async () => [{ id: 3, windowId: 1, active: true }];
  el = document.createElement('div');
  document.body.replaceChildren(el);
  raiz = createRoot(el);
});
afterEach(async () => {
  await act(async () => raiz.unmount());
});

describe('Lembretes', () => {
  it('"Abrir próximo": um clique abre uma conversa só, com o rascunho, sem disparo automático', async () => {
    await montar((crm) => createElement(Lembretes, { crm }));
    expect(pedidoDeAbertura()).toBeUndefined(); // nada abre sozinho
    await clicar(botao('Abrir próximo', vencidos()));
    expect(pedidoDeAbertura()).toMatchObject({ nome: 'Ana', rascunho: 'Oi Ana' });
    expect(pedidoDeAbertura()?.disparoAutomatico).toBeFalsy();
    expect(vencidos().textContent).toContain('1 de 2 aberto');
    await clicar(botao('Abrir próximo', vencidos()));
    expect(pedidoDeAbertura()).toMatchObject({ nome: 'Bia' });
    expect(botao('Abrir próximo', vencidos()).disabled).toBe(true);
    expect(lembretes().every((l) => l.status === 'pendente')).toBe(true); // abrir não conclui
  });

  it('Concluir pode ser desfeito', async () => {
    await montar((crm) => createElement(Lembretes, { crm }));
    await clicar(botao('Concluir', vencidos()));
    expect(lembretes().find((l) => l.id === 'a')?.status).toBe('concluido');
    await clicar(botao('Desfazer'));
    expect(lembretes().find((l) => l.id === 'a')).toMatchObject({ status: 'pendente', venceEm: base - 3 * HORA });
  });

  it('Adiar oferece os prazos e o Desfazer volta à data anterior (mesmo já vencida)', async () => {
    await montar((crm) => createElement(Lembretes, { crm }));
    await clicar(botao('Adiar', vencidos()));
    for (const r of ['Amanhã 9h', 'Em 3 dias', 'Em 1 semana', 'Em 30 dias', 'Em 45 dias', 'Em 60 dias']) botao(r, vencidos());
    await clicar(botao('Em 30 dias', vencidos()));
    expect(lembretes().find((l) => l.id === 'a')?.venceEm).toBe(prazoRapido('30dias', new Date()));
    await clicar(botao('Desfazer'));
    expect(lembretes().find((l) => l.id === 'a')?.venceEm).toBe(base - 3 * HORA);
  });
});

describe('Funil: "Lembrar de novo?"', () => {
  const mover = async (valor: string) => {
    await act(async () => {
      const s = el.querySelector('select.funil-mover') as HTMLSelectElement;
      s.value = valor;
      s.dispatchEvent(new Event('change', { bubbles: true }));
    });
    await pausa();
  };

  it('ao ir para Orçamento pergunta; o clique cria o lembrete', async () => {
    const db = await abrirBanco(`ux097-${base}-${(n += 1)}`);
    await montar((crm) => createElement(Funil, { crm, db, etapaInicial: 'negociando' }));
    const antes = lembretes().length;
    await mover('orcamento');
    const q = el.querySelector('[aria-label="Lembrar de novo?"]') as HTMLElement;
    expect(q.textContent).toContain('CLIENTE Caio');
    expect(lembretes()).toHaveLength(antes); // nada é criado sem o clique
    await clicar(botao('Em 45 dias', q));
    expect(lembretes()).toHaveLength(antes + 1);
    expect(lembretes().at(-1)).toMatchObject({ nome: 'CLIENTE Caio', venceEm: prazoRapido('45dias', new Date()), status: 'pendente' });
  });

  it('para Perdido não pergunta', async () => {
    const db = await abrirBanco(`ux097-${base}-${(n += 1)}`);
    await montar((crm) => createElement(Funil, { crm, db, etapaInicial: 'negociando' }));
    await mover('perdido');
    expect(el.querySelector('[aria-label="Lembrar de novo?"]')).toBeNull();
  });
});

describe('cartão de cliente compacto', () => {
  it('nome, telefone, Abrir e Bloquear envios continuam à vista', async () => {
    const db = await abrirBanco(`ux097-${base}-${(n += 1)}`);
    await montar((crm) => createElement(Clientes, { crm, db }));
    const c = el.querySelector('.cliente-item') as HTMLElement;
    expect(c.textContent).toContain('5584999990000');
    botao('Abrir', c);
    expect(botao('Bloquear envios', c).closest('.cliente-rodape')).not.toBeNull();
    vi.restoreAllMocks();
  });
});
