// @vitest-environment jsdom
//
// 0.7.73: a configuração das sugestões, na aba Dados (React + chrome falso + banco falso; dados fictícios): interruptor geral DESLIGADO por padrão,
// as 4 regras de exemplo desligadas, liga/desliga, criar/editar/excluir pelo formulário "Quando... / Sugerir...", expediente, validações em português.

import 'fake-indexeddb/auto';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { abrirBanco, lerEspelhoSugestoes, type Banco } from '../src/shared/banco';
import type { ConfigSugestoes } from '../src/shared/sugestoes';
import { Sugestoes } from '../src/sidepanel/Sugestoes';
import { useCrm } from '../src/sidepanel/crm';
import { instalarChromeFalso, type ChromeFalso } from './ajuda/chrome-falso';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let raiz: Root;
let el: HTMLElement;
let db: Banco;
let chrome: ChromeFalso;
let n = 0;
const pausa = (ms = 50) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const botao = (texto: string | RegExp, dentro: ParentNode = el) => [...dentro.querySelectorAll('button')].find((b) => (typeof texto === 'string' ? b.textContent?.trim() === texto : texto.test(b.textContent ?? ''))) as HTMLButtonElement;
const clicar = (texto: string | RegExp, dentro: ParentNode = el) => act(async () => botao(texto, dentro)?.click());
const guardado = (): ConfigSugestoes | undefined => (chrome.dados.get('vz.config') as { sugestoes?: ConfigSugestoes } | undefined)?.sugestoes;
const regras = (): string[] => [...el.querySelectorAll('[data-regra]')].map((li) => li.getAttribute('data-regra') ?? '');
const linha = (id: string): HTMLElement => el.querySelector(`[data-regra="${id}"]`) as HTMLElement;
const marcar = (input: HTMLInputElement, valor: boolean) => act(async () => { if (input.checked !== valor) input.click(); });

function digitar(campo: HTMLInputElement | HTMLTextAreaElement, valor: string) {
  const proto = campo instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
  Object.getOwnPropertyDescriptor(proto, 'value')?.set?.call(campo, valor);
  campo.dispatchEvent(new Event('input', { bubbles: true }));
}
function escolher(sel: HTMLSelectElement, valor: string) {
  sel.value = valor;
  sel.dispatchEvent(new Event('change', { bubbles: true }));
}
const campoDe = (rotulo: string): HTMLInputElement | HTMLSelectElement => {
  const l = [...el.querySelectorAll('[data-form-regra] label')].find((x) => x.textContent?.trim().startsWith(rotulo));
  if (!l) throw new Error(`campo "${rotulo}" não encontrado`);
  return l.querySelector('input, select') as HTMLInputElement | HTMLSelectElement;
};

function Tela() {
  const crm = useCrm();
  return createElement(Sugestoes, { db, crm });
}
async function montar(inicial: Record<string, unknown> = {}) {
  chrome = instalarChromeFalso({ ...inicial });
  db = await abrirBanco(`sugestoes-painel-${Date.now()}-${(n += 1)}`);
  await act(async () => raiz.render(createElement(Tela)));
  await pausa(80);
}

beforeEach(() => {
  el = document.createElement('div');
  document.body.append(el);
  raiz = createRoot(el);
});
afterEach(async () => {
  vi.unstubAllGlobals();
  await act(async () => raiz.unmount());
  el.remove();
});

describe('padrão', () => {
  it('"Sugestões ligadas" começa DESLIGADO, com a explicação, e as 4 regras de exemplo estão desligadas', async () => {
    await montar();
    const geral = [...el.querySelectorAll('label.check')].find((l) => l.textContent?.includes('Sugestões ligadas'))!.querySelector('input') as HTMLInputElement;
    expect(geral.checked).toBe(false);
    expect(el.textContent).toContain('Nada acontece sozinho: só com o seu clique, e nenhuma mensagem é enviada.');
    expect(el.textContent).toContain('Desligadas (padrão), nenhuma sugestão aparece.');
    expect(regras()).toEqual(['exemplo-preco', 'exemplo-novo', 'exemplo-espera', 'exemplo-ausencia']);
    for (const id of regras()) expect((linha(id).querySelector('input[type="checkbox"]') as HTMLInputElement).checked).toBe(false);
    expect(linha('exemplo-preco').textContent).toContain('mover para Orçamento');
    expect(linha('exemplo-espera').textContent).toContain('criar lembrete em 1 hora');
    // só olhar não grava nada
    expect(guardado()).toBeUndefined();
  });
});

describe('ligar e desligar', () => {
  it('o interruptor geral grava, e ligar uma regra grava só aquela regra', async () => {
    await montar();
    const geral = [...el.querySelectorAll('label.check')].find((l) => l.textContent?.includes('Sugestões ligadas'))!.querySelector('input') as HTMLInputElement;
    await marcar(geral, true);
    await pausa();
    expect(guardado()?.ligadas).toBe(true);
    expect(guardado()?.regras.every((r) => !r.ligada)).toBe(true);
    await marcar(linha('exemplo-preco').querySelector('input[type="checkbox"]') as HTMLInputElement, true);
    await pausa();
    expect(guardado()?.regras.filter((r) => r.ligada).map((r) => r.id)).toEqual(['exemplo-preco']);
    await marcar(linha('exemplo-preco').querySelector('input[type="checkbox"]') as HTMLInputElement, false);
    await pausa();
    expect(guardado()?.regras.some((r) => r.ligada)).toBe(false);
  });

  it('guarda no espelho do backup (copia local; nada sai do computador)', async () => {
    await montar();
    await marcar([...el.querySelectorAll('label.check')].find((l) => l.textContent?.includes('Sugestões ligadas'))!.querySelector('input') as HTMLInputElement, true);
    await pausa();
    expect((await lerEspelhoSugestoes(db))?.ligadas).toBe(true);
  });
});

describe('criar, editar e excluir', () => {
  it('nova regra pelo formulário simples: palavras → etiqueta; nasce DESLIGADA', async () => {
    await montar();
    await clicar('Nova regra');
    digitar(campoDe('Nome da regra') as HTMLInputElement, 'Pediu prazo');
    await act(async () => escolher(campoDe('Quando') as HTMLSelectElement, 'palavras'));
    digitar(campoDe('Palavras') as HTMLInputElement, 'prazo, entrega, Quando chega');
    await act(async () => escolher(campoDe('Sugerir') as HTMLSelectElement, 'etiqueta'));
    digitar(campoDe('Nome da etiqueta') as HTMLInputElement, 'Quente');
    await clicar('Salvar regra');
    await pausa();
    const nova = guardado()?.regras.at(-1);
    expect(nova).toMatchObject({ nome: 'Pediu prazo', ligada: false, gatilho: { tipo: 'palavras', palavras: ['prazo', 'entrega', 'Quando chega'] }, acao: { tipo: 'etiqueta', etiqueta: 'Quente' } });
    expect(regras()).toHaveLength(5);
    expect(el.querySelector('[data-form-regra]')).toBeNull();
  });

  it('cada tipo de "Quando" e de "Sugerir" tem o seu campo', async () => {
    await montar();
    await clicar('Nova regra');
    digitar(campoDe('Nome da regra') as HTMLInputElement, 'Espera');
    await act(async () => escolher(campoDe('Quando') as HTMLSelectElement, 'sem_resposta_nossa'));
    digitar(campoDe('Esperando há') as HTMLInputElement, '6');
    await act(async () => escolher(campoDe('Sugerir') as HTMLSelectElement, 'lembrete'));
    digitar(campoDe('Daqui a') as HTMLInputElement, '2');
    await act(async () => escolher(el.querySelector('select[aria-label="Unidade do lembrete"]') as HTMLSelectElement, 'dias'));
    await clicar('Salvar regra');
    await pausa();
    expect(guardado()?.regras.at(-1)).toMatchObject({ gatilho: { tipo: 'sem_resposta_nossa', horas: 6 }, acao: { tipo: 'lembrete', quantidade: 2, unidade: 'dias' } });

    await clicar('Nova regra');
    digitar(campoDe('Nome da regra') as HTMLInputElement, 'Resposta');
    await act(async () => escolher(campoDe('Quando') as HTMLSelectElement, 'fora_expediente'));
    await act(async () => escolher(campoDe('Sugerir') as HTMLSelectElement, 'resposta'));
    digitar(campoDe('Ou procurar') as HTMLInputElement, 'ausen');
    await clicar('Salvar regra');
    await pausa();
    expect(guardado()?.regras.at(-1)).toMatchObject({ gatilho: { tipo: 'fora_expediente' }, acao: { tipo: 'resposta', respostaId: null, procurar: 'ausen' } });
  });

  it('erros em português, sem gravar: nome vazio, sem palavras, horas inválidas', async () => {
    await montar();
    await clicar('Nova regra');
    await clicar('Salvar regra');
    expect(el.querySelector('[role="alert"]')?.textContent).toBe('Dê um nome para a regra.');
    digitar(campoDe('Nome da regra') as HTMLInputElement, 'X');
    await clicar('Salvar regra');
    expect(el.querySelector('[role="alert"]')?.textContent).toBe('Escreva pelo menos uma palavra (separe por vírgula).');
    await act(async () => escolher(campoDe('Quando') as HTMLSelectElement, 'sem_resposta_nossa'));
    digitar(campoDe('Esperando há') as HTMLInputElement, '0');
    await clicar('Salvar regra');
    expect(el.querySelector('[role="alert"]')?.textContent).toContain('número inteiro de horas');
    expect(guardado()).toBeUndefined();
    await clicar('Cancelar');
    expect(el.querySelector('[data-form-regra]')).toBeNull();
  });

  it('editar mantém o id e o estado ligado/desligado', async () => {
    await montar();
    await marcar(linha('exemplo-preco').querySelector('input[type="checkbox"]') as HTMLInputElement, true);
    await pausa();
    await act(async () => botao('Editar', linha('exemplo-preco'))?.click());
    digitar(campoDe('Nome da regra') as HTMLInputElement, 'Preço (meu nome)');
    await act(async () => escolher(campoDe('Etapa') as HTMLSelectElement, 'negociando'));
    await clicar('Salvar regra');
    await pausa();
    const r = guardado()?.regras.find((x) => x.id === 'exemplo-preco');
    expect(r).toMatchObject({ nome: 'Preço (meu nome)', ligada: true, acao: { tipo: 'etapa', fase: 'negociando' } });
    expect(regras()).toHaveLength(4);
  });

  it('excluir pede confirmação; recusar não apaga', async () => {
    await montar();
    vi.stubGlobal('confirm', () => false);
    await act(async () => botao('Excluir', linha('exemplo-novo'))?.click());
    await pausa();
    expect(regras()).toHaveLength(4);
    vi.stubGlobal('confirm', () => true);
    await act(async () => botao('Excluir', linha('exemplo-novo'))?.click());
    await pausa();
    expect(regras()).not.toContain('exemplo-novo');
    expect(guardado()?.regras.map((r) => r.id)).not.toContain('exemplo-novo');
  });
});

describe('expediente', () => {
  it('horário configurável, com validação (fim antes do início volta ao padrão)', async () => {
    await montar();
    const inicio = [...el.querySelectorAll('label')].find((l) => l.textContent?.trim().startsWith('Início'))!.querySelector('input') as HTMLInputElement;
    await act(async () => digitar(inicio, '09:30'));
    await pausa();
    expect(guardado()?.expediente.inicio).toBe('09:30');
    await act(async () => digitar(inicio, '19:00')); // depois do fim (18:00): volta ao padrão
    await pausa();
    expect(guardado()?.expediente).toMatchObject({ inicio: '08:00', fim: '18:00' });
  });
});

describe('contadores', () => {
  it('mostra quantas vezes foi aplicada e quantas vezes o dono disse "Agora não"', async () => {
    await montar({ 'vz.config': { sugestoes: { ligadas: true, contadores: { 'exemplo-preco': { aplicadas: 3, agoraNao: 2 } } } } });
    expect(linha('exemplo-preco').textContent).toContain('aplicada 3 vez(es)');
    expect(linha('exemplo-preco').textContent).toContain('"Agora não" 2 vez(es)');
  });
});
