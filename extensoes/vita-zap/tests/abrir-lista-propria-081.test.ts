// @vitest-environment jsdom
//
// 0.7.81 - bug do dono: clicar em "Euzer Cliente Ibia Mg" na lista própria (aba Negociando) deixava a busca preenchida e a conversa ANTERIOR
// ("Game Américas", um grupo) aberta. Caminho real: iniciarCrm + lista própria + o abridor de verdade (nada mockado), contra o WhatsApp
// falso FIEL (tests/ajuda/whatsapp-real-081.ts): lista própria cobrindo a nativa, clique só no elemento interno, busca com seções.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { iniciarCrm, type ControladorCrm } from '../src/content/crm';
import { limparAvisos } from '../src/content/crm/ui';
import { CONFIG_PADRAO } from '../src/shared/crm-store';
import type { Conversa } from '../src/shared/crm-tipos';
import { instalarChromeFalso } from './ajuda/chrome-falso';
import { contato, porId } from './ajuda/fabrica';
import { montarWhatsAppReal, type ContatoReal } from './ajuda/whatsapp-real-081';

const AGORA = new Date('2026-10-21T15:00:00Z');
const EUZER = 'Euzer Cliente Ibia Mg';
const CONTATOS_WA: ContatoReal[] = [
  { nome: 'Game Américas', telefone: '5511900000001', grupo: true, previa: 'Zé: bora?' },
  { nome: EUZER, telefone: '5531988880001', previa: 'preciso de sal', minha: true, icones: ['ic-keyboard-voice-filled'] },
  { nome: 'Grupo Euzer Cliente Ibia Mg Compras', telefone: '5531900000009', grupo: true, previa: 'Ana: oi' },
  { nome: 'Beto Cliente Lagoa Mg', telefone: '5531988880002', previa: 'ok' },
];
const conversa = (nome: string): Conversa => ({ chave: nome.toLowerCase(), nome, ultimaDeMim: false, naoLida: false, naoLidas: 0, grupo: false, arquivada: false, rotuloData: 'Ontem', dataMsg: '2026-10-20', hora: null, previa: 'wds-ic-read', ass: 'a|0', desdeEm: 1, vistaEm: 1 });
let ctrl: ControladorCrm | null = null;
const sombra = (id: string): ShadowRoot => document.getElementById(id)!.shadowRoot!;
const aba = (rotulo: string): HTMLButtonElement => [...sombra('vita-zap-topo').querySelectorAll<HTMLButtonElement>('.taba')].find((x) => [...x.childNodes].some((n) => n.nodeType === 3 && n.textContent === rotulo))!;
const lista = (): ShadowRoot | null => document.getElementById('vita-zap-lista')?.shadowRoot ?? null;

async function preparar(): Promise<ReturnType<typeof montarWhatsAppReal>> {
  instalarChromeFalso({
    'vz.contatos': porId(contato(EUZER, { fase: 'negociando', telefone: '5531988880001' }), contato('Beto Cliente Lagoa Mg', { fase: 'negociando' })),
    'vz.conversas': Object.fromEntries([EUZER, 'Beto Cliente Lagoa Mg'].map((n) => [n.toLowerCase(), conversa(n)])),
    'vz.config': { ...CONFIG_PADRAO },
  });
  const wa = montarWhatsAppReal(CONTATOS_WA, 'Game Américas');
  ctrl = await iniciarCrm({ agora: () => AGORA, periodicoMs: 0 });
  ctrl.ciclo();
  return wa;
}
beforeEach(() => limparAvisos());
afterEach(async () => {
  await new Promise((r) => setTimeout(r, 40));
  ctrl?.parar?.();
  ctrl = null;
  vi.unstubAllGlobals();
});

describe('lista própria: abrir a conversa certa (bug da 0.7.80)', () => {
  it('clica em "Euzer": abre a conversa DELE (não a do grupo anterior), limpa a busca e a lista volta na mesma aba', async () => {
    const wa = await preparar();
    expect(wa.aberta()).toBe('Game Américas');
    aba('Negociando').click();
    expect(lista()).not.toBeNull();
    [...lista()!.querySelectorAll<HTMLButtonElement>('.lp-linha')].find((b) => b.querySelector('.lp-nome')?.textContent === EUZER)!.click();
    await vi.waitFor(() => expect(wa.aberta()).toBe(EUZER), { timeout: 12000 });
    await vi.waitFor(() => expect(wa.busca()).toBe(''), { timeout: 4000 });
    expect(document.querySelector('#main header span[dir]')?.getAttribute('title')).toBe(EUZER);
    expect(wa.eventos.filter((e) => e.startsWith('abriu:'))).toEqual([`abriu:${EUZER}`]); // nunca abriu o grupo de nome parecido
    await vi.waitFor(() => expect(lista()!.querySelector('.lp-aviso')).toBeNull());
    const host = document.getElementById('vita-zap-lista') as HTMLElement;
    await vi.waitFor(() => expect(host.style.visibility).toBe(''), { timeout: 4000 }); // a lista VOLTA depois de abrir
    expect(host.style.pointerEvents).toBe('');
    expect(aba('Negociando').getAttribute('aria-selected')).toBe('true');
  }, 20000);

  it('prévia gravada com nome de ícone ("wds-ic-read") nunca aparece na lista própria', async () => {
    await preparar();
    aba('Negociando').click();
    const previas = [...lista()!.querySelectorAll('.lp-previa')].map((p) => p.textContent ?? '');
    expect(previas.length).toBeGreaterThan(0);
    for (const p of previas) expect(p).not.toMatch(/(^|\s)(wds-)?ic-/);
  });

  it('se a conversa certa não abre: avisa qual ficou aberta e limpa a busca', async () => {
    instalarChromeFalso({
      'vz.contatos': porId(contato('Fulano Sem Conversa', { fase: 'negociando' })),
      'vz.conversas': { 'fulano sem conversa': conversa('Fulano Sem Conversa') },
      'vz.config': { ...CONFIG_PADRAO },
    });
    const wa = montarWhatsAppReal(CONTATOS_WA, 'Game Américas');
    ctrl = await iniciarCrm({ agora: () => AGORA, periodicoMs: 0 });
    ctrl.ciclo();
    aba('Negociando').click();
    lista()!.querySelector<HTMLButtonElement>('.lp-linha')!.click();
    await vi.waitFor(() => expect(lista()!.querySelector('.lp-aviso')?.textContent).toBe('Não consegui abrir a conversa de Fulano Sem Conversa. A conversa aberta é outra: Game Américas.'), { timeout: 15000 });
    expect(wa.busca()).toBe('');
    expect(wa.aberta()).toBe('Game Américas');
  }, 20000);
});
