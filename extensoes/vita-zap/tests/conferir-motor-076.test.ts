// @vitest-environment jsdom
//
// 0.7.76: o motor da conferência: pausa de 0,8 a 2 s (só da conferência), leitura que PARA na primeira mensagem nossa, espera extra de 3 s
// por conversa sem mensagem renderizada, nova tentativa no fim da rodada, resumo em uma linha e limite por rodada. Leitura REAL do content
// script sobre HTML sintético do WhatsApp (⚠️ os seletores reais só se validam no WhatsApp real). Nomes fictícios.

import 'fake-indexeddb/auto';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { ESPERA_EXTRA_CONFERENCIA_MS, lerConversa, pararObservacao } from '../src/content/execucao';
import { abrirBanco, listarConversasMinhas, type Banco } from '../src/shared/banco';
import { LIMITE_CONFERENCIA, LIMITE_CONFERENCIA_AUTOMATICA } from '../src/shared/conversa-minha';
import type { PedidoConteudo, RespostaConteudo } from '../src/shared/mensagens';
import { chaveContato } from '../src/shared/nomes';
import { conferirConversas, MOTIVO_NAO_LEU, PAUSA_CONFERENCIA_MAX_MS, PAUSA_CONFERENCIA_MIN_MS, pausaEntreConversas, resumoDaConferencia, type DependenciasConferir } from '../src/sidepanel/conferir-conversas-motor';
import { montarWhatsAppWeb2026, rodar, type ChatFalso, type MensagemFalsa } from './ajuda/whatsapp-web-2026';

const AGORA = new Date('2026-12-02T15:00:00Z');
let n = 0;
let db: Banco;

const doCliente = (id: string, texto: string): MensagemFalsa => ({ id, texto, autor: 'Ana Cliente' });
// 30 mensagens do cliente, UMA minha no meio e mais 10 do cliente depois: o fim da conversa é do cliente.
const MUITAS: MensagemFalsa[] = [
  ...Array.from({ length: 30 }, (_, i) => doCliente(`A${i}`, `cliente ${i}`)),
  { id: 'M1', texto: 'Segue a tabela', minha: true },
  ...Array.from({ length: 10 }, (_, i) => doCliente(`Z${i}`, `resposta ${i}`)),
];
const SO_CLIENTE: MensagemFalsa[] = Array.from({ length: 45 }, (_, i) => ({ id: `S${i}`, texto: `oi ${i}`, autor: 'Bia Cliente' }));
const CHATS: ChatFalso[] = [
  { nome: 'Ana Cliente', data: '15/11/2026', previa: 'resposta 9', mensagens: MUITAS },
  { nome: 'Bia Cliente', data: '14/11/2026', previa: 'oi 44', mensagens: SO_CLIENTE },
];

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: AGORA });
  vi.spyOn(Math, 'random').mockReturnValue(0);
});
afterAll(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});
beforeEach(async () => {
  pararObservacao();
  montarWhatsAppWeb2026(CHATS);
  db = await abrirBanco(`conferir-motor-076-${Date.now()}-${(n += 1)}`);
});

const alvo = (...nomes: string[]) => nomes.map((nome) => ({ nome, chave: chaveContato(nome) }));
function deps(pedir: DependenciasConferir['pedir'], pausas: number[] = []): DependenciasConferir {
  return { db, pedir, agora: () => new Date(), aleatorio: () => 0, esperar: async (ms) => void pausas.push(ms) };
}
const lerOk = (mensagens: Array<{ de: 'eu' | 'cliente' }>): RespostaConteudo => ({ ok: true, mensagens: mensagens.map((m) => ({ ...m, texto: 'x', quando: null })) });

describe('pausa só da conferência', () => {
  it('0,8 a 2 s (a do follow-up continua 1,5 a 4 s)', () => {
    expect(PAUSA_CONFERENCIA_MIN_MS).toBe(800);
    expect(PAUSA_CONFERENCIA_MAX_MS).toBe(2000);
    expect(pausaEntreConversas(() => 0)).toBe(800);
    expect(pausaEntreConversas(() => 0.999999)).toBeLessThan(2000);
    for (let i = 0; i < 50; i += 1) {
      const p = pausaEntreConversas(() => i / 50);
      expect(p).toBeGreaterThanOrEqual(800);
      expect(p).toBeLessThan(2000);
    }
  });
});

describe('leitura que para na primeira mensagem nossa', () => {
  it('conferir:true devolve só do fim até a PRIMEIRA mensagem nossa (não lê as 40); sem conferir lê as 40 de sempre', async () => {
    const lida = await rodar(lerConversa('Ana Cliente', true));
    expect(lida.ok).toBe(true);
    const ms = lida.ok ? (lida.mensagens ?? []) : [];
    expect(ms.length).toBe(11); // a minha + as 10 do cliente depois dela
    expect(ms[0].de).toBe('eu');
    expect(ms.slice(1).every((m) => m.de === 'cliente')).toBe(true);
    pararObservacao();
    const completa = await rodar(lerConversa('Ana Cliente'));
    expect(completa.ok && (completa.mensagens ?? []).length).toBe(40);
  });

  it('sem nenhuma mensagem nossa lê até as 40 do fim e responde "nenhuma minha"', async () => {
    const lida = await rodar(lerConversa('Bia Cliente', true));
    const ms = lida.ok ? (lida.mensagens ?? []) : [];
    expect(ms).toHaveLength(40);
    expect(ms.some((m) => m.de === 'eu')).toBe(false);
  });

  it('o motor pede "conferir" e grava o sinal: Ana tem mensagem nossa, Bia não', async () => {
    const pedidos: PedidoConteudo[] = [];
    const d = deps(async (p) => {
      pedidos.push(p);
      return p.tipo === 'lerConversa' ? lerConversa(p.nome, p.conferir === true) : ({ ok: false, codigo: 'interno', erro: 'x' } as RespostaConteudo);
    });
    const r = await rodar(conferirConversas(d, alvo('Ana Cliente', 'Bia Cliente')));
    expect(r).toMatchObject({ conferidas: 2, comMensagemMinha: 1, semMensagemMinha: 1, falhas: [] });
    expect(pedidos.every((p) => p.tipo === 'lerConversa' && p.conferir === true)).toBe(true);
    const m = new Map((await listarConversasMinhas(db)).map((s) => [s.chave, s.temMensagemMinha]));
    expect([m.get(chaveContato('Ana Cliente')), m.get(chaveContato('Bia Cliente'))]).toEqual([true, false]);
  });
});

describe('espera extra de 3 s por conversa que abriu sem mensagem renderizada', () => {
  it('só a conferência espera mais (ESPERA_EXTRA_CONFERENCIA_MS); o follow-up não muda', async () => {
    expect(ESPERA_EXTRA_CONFERENCIA_MS).toBe(3000);
    const medir = async (conferir: boolean): Promise<number> => {
      pararObservacao();
      montarWhatsAppWeb2026([{ nome: 'Vazia Cliente', data: '15/11/2026', previa: 'x', mensagens: [] }]); // conversa nova a cada medida
      const t = Date.now();
      await rodar(lerConversa('Vazia Cliente', conferir));
      return Date.now() - t;
    };
    const semEspera = await medir(false);
    const comEspera = await medir(true);
    expect(comEspera - semEspera).toBeGreaterThanOrEqual(ESPERA_EXTRA_CONFERENCIA_MS - 500);
    expect(comEspera - semEspera).toBeLessThanOrEqual(ESPERA_EXTRA_CONFERENCIA_MS + 500);
  });
});

describe('nova tentativa no fim da rodada e motivo final', () => {
  it('conversa sem mensagem na 1ª vez é tentada de novo NO FIM (depois das outras); se der certo, entra como conferida', async () => {
    const ordem: string[] = [];
    const tentativas = new Map<string, number>();
    const d = deps(async (p) => {
      if (p.tipo !== 'lerConversa') return { ok: false, codigo: 'interno', erro: 'x' };
      ordem.push(p.nome);
      const k = (tentativas.get(p.nome) ?? 0) + 1;
      tentativas.set(p.nome, k);
      return p.nome === 'Ana Cliente' && k === 1 ? { ok: true, mensagens: [] } : lerOk([{ de: 'eu' }]);
    });
    const r = await conferirConversas(d, alvo('Ana Cliente', 'Bia Cliente', 'Caio Cliente'));
    expect(ordem).toEqual(['Ana Cliente', 'Bia Cliente', 'Caio Cliente', 'Ana Cliente']);
    expect(r).toMatchObject({ conferidas: 3, comMensagemMinha: 3, falhas: [] });
  });

  it('continuou sem mensagem: grava NADA e o motivo é "não consegui ler esta conversa (abra e role um pouco para cima, depois confira de novo)"', async () => {
    const d = deps(async () => ({ ok: true, mensagens: [] }));
    const r = await conferirConversas(d, alvo('Ana Cliente'));
    expect(r.falhas).toEqual([{ nome: 'Ana Cliente', motivo: MOTIVO_NAO_LEU }]);
    expect(MOTIVO_NAO_LEU).toBe('não consegui ler esta conversa (abra e role um pouco para cima, depois confira de novo)');
    expect(await listarConversasMinhas(db)).toEqual([]);
  });

  it('uma só segunda tentativa por conversa (2 pedidos no total) e Parar entre as duas rodadas não reabre', async () => {
    let pedidos = 0;
    const d = deps(async () => (pedidos += 1, { ok: true, mensagens: [] }));
    await conferirConversas(d, alvo('Ana Cliente', 'Bia Cliente'));
    expect(pedidos).toBe(4);
    pedidos = 0;
    const d2 = deps(async () => (pedidos += 1, { ok: true, mensagens: [] }));
    const r = await conferirConversas(d2, alvo('Ana Cliente', 'Bia Cliente'), { parar: () => pedidos >= 2 });
    expect(pedidos).toBe(2); // parou antes de tentar de novo
    expect(r.parou).toBe(true);
    expect(r.falhas.map((f) => f.motivo)).toEqual([MOTIVO_NAO_LEU, MOTIVO_NAO_LEU]);
  });

  it('erro geral na segunda tentativa para a rodada com o aviso', async () => {
    let k = 0;
    const d = deps(async () => (k += 1, k === 1 ? { ok: true, mensagens: [] } : { ok: false, codigo: 'nao_pronto', erro: 'WhatsApp fora' }));
    const r = await conferirConversas(d, alvo('Ana Cliente'));
    expect(r).toMatchObject({ parou: true, aviso: 'WhatsApp fora' });
  });
});

describe('limite por rodada', () => {
  it('manual 40; automática 60 (opção `limite`), com os restantes contados', async () => {
    expect(LIMITE_CONFERENCIA).toBe(40);
    expect(LIMITE_CONFERENCIA_AUTOMATICA).toBe(60);
    const nomes = Array.from({ length: 70 }, (_, i) => `Cli ${i}`);
    const lidos: string[] = [];
    const d = deps(async (p) => (p.tipo === 'lerConversa' ? (lidos.push(p.nome), lerOk([{ de: 'eu' }])) : { ok: false, codigo: 'interno', erro: 'x' }));
    const r = await conferirConversas(d, alvo(...nomes), { limite: LIMITE_CONFERENCIA_AUTOMATICA });
    expect(r).toMatchObject({ conferidas: 60, restantes: 10 });
    expect(lidos).toHaveLength(60);
  });

  it('pausas entre conversas ficam em 0,8–2 s e não há pausa depois da última (sem nova tentativa)', async () => {
    const pausas: number[] = [];
    const d = deps(async () => lerOk([{ de: 'eu' }]), pausas);
    await conferirConversas(d, alvo('A1', 'A2', 'A3'));
    expect(pausas).toEqual([800, 800]);
  });
});

describe('resumo em uma linha', () => {
  const base = { conferidas: 0, comMensagemMinha: 0, semMensagemMinha: 0, falhas: [] as Array<{ nome: string; motivo: string }>, parou: false, aviso: null, restantes: 0 };
  it('"Conferidas 39 conversas: 38 com mensagem sua (entraram), 1 não deu para ler."', () => {
    expect(resumoDaConferencia({ ...base, conferidas: 38, comMensagemMinha: 38, falhas: [{ nome: 'X', motivo: MOTIVO_NAO_LEU }] })).toBe('Conferidas 39 conversas: 38 com mensagem sua (entraram), 1 não deu para ler.');
  });
  it('com as que não têm mensagem sua, parada a pedido e erro geral', () => {
    expect(resumoDaConferencia({ ...base, conferidas: 5, comMensagemMinha: 3, semMensagemMinha: 2 })).toBe('Conferidas 5 conversas: 3 com mensagem sua (entraram), 2 sem mensagem sua (ficaram fora).');
    expect(resumoDaConferencia({ ...base, conferidas: 1, comMensagemMinha: 1, parou: true })).toBe('Conferida 1 conversa: 1 com mensagem sua (entraram). Parei a pedido seu.');
    expect(resumoDaConferencia({ ...base, parou: true, aviso: 'WhatsApp fora' })).toBe('Nenhuma conversa conferida. Parei: WhatsApp fora');
  });
});
