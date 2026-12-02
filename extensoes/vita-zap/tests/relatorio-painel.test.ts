// @vitest-environment jsdom
//
// 0.7.73: o relatório da campanha renderizado de verdade (React + IndexedDB falso + chrome falso; dados fictícios): botão "Relatório" na aba Envio,
// legenda fixa, resumo e taxa, filtro, busca, "Abrir conversa" (só abre: pedido de abertura sem rascunho) e "Exportar CSV" (link de download local).
// Nada é enviado, lido do WhatsApp nem gravado pelo relatório.

import 'fake-indexeddb/auto';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { abrirBanco, salvarFollowups, type Banco } from '../src/shared/banco';
import type { Campanha, ItemCampanha, StatusItem } from '../src/shared/campanha';
import type { Envio } from '../src/shared/exportar';
import { FILTROS_PADRAO } from '../src/shared/filtros';
import type { Followup } from '../src/shared/followup';
import { LEGENDA_RELATORIO } from '../src/shared/relatorio-campanha';
import { Execucao } from '../src/sidepanel/Execucao';
import { RelatorioCampanha } from '../src/sidepanel/RelatorioCampanha';
import { useCrm } from '../src/sidepanel/crm';
import { instalarChromeFalso, type ChromeFalso } from './ajuda/chrome-falso';
import { contato, porId } from './ajuda/fabrica';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ENVIADO_EM = '2026-11-10T13:30:00.000Z';
const OBSERVADO_EM = '2026-11-14T15:05:00.000Z';

const item = (nome: string, status: StatusItem, extra: Partial<ItemCampanha> = {}): ItemCampanha => ({
  chave: nome.toLowerCase().replace(/\s+/g, '-'), nome, primeiroNome: nome.split(' ')[0], modelo: 'Oi {primeiroNome}', status, motivo: null, atualizadoEm: status === 'enviado' ? ENVIADO_EM : null, ...extra,
});
const itens = [item('Ana Souza Cliente', 'enviado'), item('Bia Lima Cliente', 'enviado'), item('Caio Cliente', 'pulado', { motivo: 'você pulou' }), item('Dora Cliente', 'pendente')];
const camp: Campanha = { id: 'c1', nome: 'Campanha de novembro', criadaEm: ENVIADO_EM, aprovadaEm: ENVIADO_EM, termoBusca: 'CLIENTE', filtros: FILTROS_PADRAO, modelos: ['Oi {primeiroNome}'], status: 'pausada', motivoPausa: null, itens, problemasSeguidos: 0, ultimoEnvioEm: null, intervaloAtualSeg: null };
const envios: Envio[] = itens.slice(0, 2).map((i, k) => ({ id: `c1:${i.chave}`, campanhaId: 'c1', chave: i.chave, nome: i.nome, enviadoEm: ENVIADO_EM, textoConfere: true, modo: k === 0 ? 'manual' : 'automatico' }));
const followupDaAna: Followup = { id: 'c1:ana-souza-cliente', campanhaId: 'c1', chave: 'ana-souza-cliente', nome: 'Ana Souza Cliente', primeiroNome: 'Ana', mensagemCampanha: 'Oi', enviadoEm: ENVIADO_EM, estado: 'precisa', motivo: null, verificadoEm: OBSERVADO_EM, cobrancas: [], cobrancaModelo: null, cobrancaOrigem: null, classe: 'pediu_preco', atualizadoEm: OBSERVADO_EM };

let raiz: Root;
let el: HTMLElement;
let db: Banco;
let chrome: ChromeFalso;
let n = 0;
let blobs: Blob[] = [];
const pausa = (ms = 40) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const botao = (texto: string | RegExp, dentro: ParentNode = el) => [...dentro.querySelectorAll('button')].find((b) => (typeof texto === 'string' ? b.textContent?.trim() === texto : texto.test(b.textContent ?? ''))) as HTMLButtonElement;
const linhas = (): string[] => [...el.querySelectorAll('[data-linhas-relatorio] li')].map((li) => li.textContent ?? '');

function Tela({ crmAtivo = true }: { crmAtivo?: boolean }) {
  const crm = useCrm();
  return createElement(RelatorioCampanha, { db, campanha: camp, envios, crm: crmAtivo ? crm : undefined });
}
async function montar() {
  await act(async () => raiz.render(createElement(Tela)));
  await pausa(80);
}
const lerBlob = (b: Blob): Promise<string> => new Promise((res) => { const r = new FileReader(); r.onload = () => res(String(r.result)); r.readAsText(b); });

beforeEach(async () => {
  chrome = instalarChromeFalso({ 'vz.contatos': porId(contato('Ana Souza Cliente', { telefone: '5584999990000' })) });
  (chrome.chrome as { tabs: { query: () => Promise<unknown[]> } }).tabs.query = async () => [{ id: 3, windowId: 1, active: true }];
  db = await abrirBanco(`relatorio-${Date.now()}-${(n += 1)}`);
  await salvarFollowups(db, [followupDaAna]);
  blobs = [];
  (URL as unknown as { createObjectURL: (b: Blob) => string }).createObjectURL = (b) => { blobs.push(b); return `blob:falso-${blobs.length}`; };
  (URL as unknown as { revokeObjectURL: () => void }).revokeObjectURL = () => undefined;
  el = document.createElement('div');
  document.body.append(el);
  raiz = createRoot(el);
});
afterEach(async () => {
  await act(async () => raiz.unmount());
  el.remove();
});

describe('relatório da campanha, na tela', () => {
  it('mostra a legenda fixa, o resumo e a taxa de resposta OBSERVADA (nunca "lido" nem "entregue")', async () => {
    await montar();
    expect(el.querySelector('[data-legenda-relatorio]')?.textContent).toBe(LEGENDA_RELATORIO);
    const resumo = el.querySelector('[data-resumo-relatorio]')?.textContent ?? '';
    expect(resumo).toContain('1 preparado (não enviado)');
    expect(resumo).toContain('1 enviado');
    expect(resumo).toContain('1 respondeu');
    expect(resumo).toContain('1 pulado/fora');
    expect(el.querySelector('[data-taxa-relatorio]')?.textContent).toContain('Resposta observada: 1 de 2 enviados (50%)');
    expect(el.textContent).not.toMatch(/\blid[oa]s?\b|entregue/i);
  });

  it('uma linha por contato: situação em palavras simples, data/hora, manual ou automático, data da observação e motivo', async () => {
    await montar();
    const [ana, bia, caio, dora] = linhas();
    expect(ana).toContain('Respondeu');
    expect(ana).toContain('enviado em 10/11/2026 10:30 (manual)');
    expect(ana).toContain('resposta observada em 14/11/2026 12:05');
    expect(bia).toContain('Enviado');
    expect(bia).toContain('(automático)');
    expect(caio).toContain('Pulado/Fora');
    expect(caio).toContain('você pulou');
    expect(dora).toContain('Preparado (não enviado)');
  });

  it('filtra por situação e busca por nome (sem acento)', async () => {
    await montar();
    await act(async () => botao(/^Pulado\/Fora/)?.click());
    expect(linhas()).toHaveLength(1);
    expect(linhas()[0]).toContain('Caio Cliente');
    await act(async () => botao(/^Todos/)?.click());
    const busca = el.querySelector('input[type="search"]') as HTMLInputElement;
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(busca, 'LIMA');
      busca.dispatchEvent(new Event('input', { bubbles: true }));
    });
    expect(linhas()).toHaveLength(1);
    expect(linhas()[0]).toContain('Bia Lima Cliente');
  });

  it('"Abrir conversa" só abre: grava o pedido de abertura sem rascunho e ativa a aba do WhatsApp', async () => {
    await montar();
    await act(async () => botao('Abrir conversa')?.click());
    await pausa();
    const pedido = chrome.dados.get('vz.acaoPendente') as { tipo: string; nome: string; telefone?: string; rascunho?: string };
    expect(pedido).toMatchObject({ tipo: 'abrirConversa', nome: 'Ana Souza Cliente', telefone: '5584999990000' });
    expect(pedido.rascunho).toBeUndefined();
    expect(chrome.abasAtivadas).toEqual([3]);
  });

  it('"Exportar CSV": arquivo local (link de download), UTF-8 com BOM, separador ";", telefone só de quem a extensão conhece', async () => {
    await montar();
    await act(async () => botao('Exportar CSV')?.click());
    const link = el.querySelector('a[download]') as HTMLAnchorElement;
    expect(link.getAttribute('download')).toMatch(/^vita-zap-relatorio-.*\.csv$/);
    expect(link.getAttribute('href')).toMatch(/^blob:/);
    const bruto = await lerBlob(blobs[0]);
    const texto = bruto.replace(/^﻿/, '');
    expect(texto.split('\r\n')[0]).toBe('nome;situação;enviado em;respondeu em;motivo;telefone');
    expect(texto).toContain('Ana Souza Cliente;Respondeu;10/11/2026 10:30 (manual);14/11/2026 12:05;;5584999990000');
    expect(texto).toContain('Caio Cliente;Pulado/Fora;;;você pulou;');
    expect(blobs[0].type).toBe('text/csv;charset=utf-8');
  });

  it('sem o CRM local (sem painel de contatos) o botão "Abrir conversa" não existe e o CSV não tem telefone', async () => {
    await act(async () => raiz.render(createElement(Tela, { crmAtivo: false })));
    await pausa(80);
    expect(botao('Abrir conversa')).toBeUndefined();
    await act(async () => botao('Exportar CSV')?.click());
    expect(await lerBlob(blobs[0])).not.toMatch(/telefone/);
  });

  it('nenhuma mensagem é enviada: o relatório não fala com o content script', async () => {
    const enviar = vi.fn();
    (chrome.chrome as { runtime: { sendMessage?: unknown } }).runtime.sendMessage = enviar;
    await montar();
    await act(async () => botao('Exportar CSV')?.click());
    await act(async () => botao('Abrir conversa')?.click());
    expect(enviar).not.toHaveBeenCalled();
  });
});

describe('botão "Relatório" na aba Envio', () => {
  it('aparece na tela da campanha e abre/fecha o relatório', async () => {
    function EnvioTela() {
      const crm = useCrm();
      return createElement(Execucao, { db, dados: { contatos: [], campanhas: [camp], envios, naoEnviar: [] }, campanhaId: 'c1', aoEscolher: () => undefined, aoMudar: async () => undefined, crm });
    }
    await act(async () => raiz.render(createElement(EnvioTela)));
    await pausa(120);
    expect(el.querySelector('[data-relatorio-campanha]')).toBeNull();
    await act(async () => botao('Relatório')?.click());
    await pausa(80);
    expect(el.querySelector('[data-relatorio-campanha]')).not.toBeNull();
    expect(el.querySelector('[data-legenda-relatorio]')?.textContent).toBe(LEGENDA_RELATORIO);
    await act(async () => botao('Relatório')?.click());
    expect(el.querySelector('[data-relatorio-campanha]')).toBeNull();
  });
});
