// @vitest-environment jsdom
//
// 0.7.67: botão "Conferir nas conversas (N)" na Prévia: progresso, Parar, bloqueio com o WhatsApp ocupado e reavaliação da lista. Nomes fictícios.

import 'fake-indexeddb/auto';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { abrirBanco, listarConversasMinhas, type Banco } from '../src/shared/banco';
import type { ContatoVarrido } from '../src/shared/contatos';
import { dadosVazios } from '../src/shared/crm-store';
import { chaveContato } from '../src/shared/nomes';
import type { PedidoConteudo, RespostaConteudo } from '../src/shared/mensagens';
import type { DadosLocais } from '../src/sidepanel/App';
import type { CrmPainel } from '../src/sidepanel/crm';
import { Previa } from '../src/sidepanel/Previa';
import { liberar, tentarTravar } from '../src/sidepanel/trava-whatsapp';
import { instalarChromeFalso } from './ajuda/chrome-falso';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const c = (nome: string, p: Partial<ContatoVarrido> = {}): ContatoVarrido => ({ chave: chaveContato(nome), nome, rotuloData: '10/09/2026', ultimaConversa: '2026-09-10', revisarData: null, soNumero: false, pareceGrupo: false, temConversa: true, ultimaDeMim: false, duplicado: false, varridoEm: '2026-11-30T12:00:00.000Z', ...p });
const dados: DadosLocais = { contatos: [c('Ana Cliente'), c('Bia Cliente'), c('Caio Cliente', { ultimaDeMim: true })], campanhas: [], envios: [], naoEnviar: [] };
const crm = { dados: dadosVazios(), agora: new Date() } as unknown as CrmPainel;

let db: Banco;
let raiz: Root;
let el: HTMLElement;
let n = 0;

async function montar(pedir: (p: PedidoConteudo) => Promise<RespostaConteudo>, esperar: (ms: number) => Promise<void> = async () => undefined) {
  instalarChromeFalso();
  db = await abrirBanco(`previa-conferir-067-${(n += 1)}`);
  el = document.createElement('div');
  document.body.append(el);
  raiz = createRoot(el);
  await act(async () => {
    raiz.render(createElement(Previa, { db, dados, crm, aoAprovar: async () => undefined, dependenciasConferir: { pedir, esperar, aleatorio: () => 0 } }));
  });
}
afterEach(async () => {
  await act(async () => raiz.unmount());
  el.remove();
  liberar('campanha');
  liberar('conferencia');
});
beforeEach(() => liberar('campanha'));

async function ateTerminar() {
  for (let i = 0; i < 40 && (el.textContent ?? '').includes('Conferindo'); i += 1) await act(async () => new Promise<void>((ok) => setTimeout(ok, 10)));
}
const texto = () => (el.textContent ?? '').replace(/\s+/g, ' ');
const botoes = (rotulo: string) => [...el.querySelectorAll('button')].filter((b) => (b.textContent ?? '').includes(rotulo));
const lerOk = (eu: Record<string, boolean>) => async (p: PedidoConteudo): Promise<RespostaConteudo> =>
  p.tipo === 'lerConversa' ? { ok: true, mensagens: [{ de: 'cliente', texto: 'oi', quando: null }, ...(eu[p.nome] ? [{ de: 'eu' as const, texto: 'olá', quando: null }] : [])] } : { ok: false, codigo: 'interno', erro: 'inesperado' };

describe('Prévia: Conferir nas conversas', () => {
  it('mostra o botão com N, confere, reavalia a lista e grava o sinal', async () => {
    const pedidos: PedidoConteudo[] = [];
    await montar(async (p) => {
      pedidos.push(p);
      return lerOk({ 'Ana Cliente': true })(p);
    });
    expect(texto()).toContain('1 entram');
    expect(texto()).toContain('a lista não mostra mensagem sua');
    expect(botoes('Conferir nas conversas (2)').length).toBeGreaterThanOrEqual(2); // motivo da lista + "Fora da campanha"
    await act(async () => botoes('Conferir nas conversas (2)')[0].click());
    await ateTerminar();
    expect(pedidos.every((p) => p.tipo === 'lerConversa')).toBe(true);
    expect(pedidos.map((p) => (p as { nome: string }).nome)).toEqual(['Ana Cliente', 'Bia Cliente']);
    expect(texto()).toContain('2 entram'); // Ana passou a entrar
    expect(texto()).toMatch(/conferido na conversa em \d\d\/\d\d: nenhuma mensagem sua/);
    expect(texto()).toContain('Conferi 2 conversas: 1 com mensagem sua');
    expect((await listarConversasMinhas(db)).map((s) => [s.chave, s.temMensagemMinha]).sort()).toEqual([[chaveContato('Ana Cliente'), true], [chaveContato('Bia Cliente'), false]]);
    expect(botoes('Conferir nas conversas')).toHaveLength(0); // ninguém mais sem conferir
    expect(botoes('Incluir mesmo assim').length).toBeGreaterThan(0); // quem ficou fora ainda pode ser incluído à mão
  });

  it('progresso "1 de 2" com botão Parar; Parar interrompe as próximas conversas', async () => {
    let liberarPrimeira!: () => void;
    const pedidos: string[] = [];
    await montar(
      async (p) => {
        pedidos.push((p as { nome: string }).nome);
        if (pedidos.length === 1) await new Promise<void>((ok) => (liberarPrimeira = ok));
        return lerOk({})(p);
      },
    );
    await act(async () => botoes('Conferir nas conversas (2)')[0].click());
    expect(texto()).toContain('Conferindo 1 de 2: Ana Cliente');
    expect(botoes('Conferir nas conversas').every((b) => b.disabled)).toBe(true);
    await act(async () => botoes('Parar')[0].click());
    await act(async () => liberarPrimeira());
    await ateTerminar();
    expect(pedidos).toEqual(['Ana Cliente']);
    expect(texto()).toContain('Parei a pedido seu');
    expect(texto()).not.toContain('Conferindo 1 de 2');
  });

  it('com uma campanha enviando (WhatsApp ocupado) o botão fica desligado e nada é aberto', async () => {
    const pedir = vi.fn(lerOk({}));
    tentarTravar('campanha');
    await montar(pedir);
    const b = botoes('Conferir nas conversas (2)');
    expect(b.length).toBeGreaterThan(0);
    expect(b.every((x) => x.disabled)).toBe(true);
    expect(b[0].title).toContain('uma campanha está enviando');
    await act(async () => b[0].click());
    expect(pedir).not.toHaveBeenCalled();
  });
});
