// @vitest-environment jsdom
//
// 0.7.83: o aviso "Este contato parece ser o mesmo que ..." no painel do cliente (popover do WhatsApp). Nada é juntado sem o clique; "Não são a mesma pessoa" não
// pergunta de novo. HTML sintético do WhatsApp e CRM falso; dados fictícios.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { iniciarCrm, type ControladorCrm } from '../src/content/crm';
import { limparAvisos } from '../src/content/crm/ui';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import { criarRepositorioCRM } from '../src/shared/repositorio-crm';
import { ServicoCrm } from '../src/shared/servico-crm';
import { instalarChromeFalso, type ChromeFalso } from './ajuda/chrome-falso';
import { BASE, criarCrmFalso, EMAIL, SENHA } from './ajuda/crm-falso';
import { contato, porId } from './ajuda/fabrica';
import { montarWhatsApp } from './ajuda/whatsapp-falso';

const AGORA = new Date('2026-12-07T15:00:00Z');
const ANTIGO = 'Bruno Apyce';
const ATUAL = 'Bruno Apyce Cliente Americana Sp';
let ctrl: ControladorCrm | null = null;
let chrome: ChromeFalso;

const sombra = (id: string): ShadowRoot => document.getElementById(id)!.shadowRoot!;
const popover = () => sombra('vita-zap-overlay');
const abrirPainelCliente = () => (sombra('vita-zap-cabecalho').querySelector('[title^="Cliente"]') as HTMLButtonElement).click();
const total = () => Object.keys((chrome.dados.get('vz.contatos') ?? {}) as object).length;

async function iniciar(): Promise<void> {
  chrome = instalarChromeFalso({
    'vz.config': { barraSuperior: false },
    'vz.contatos': porId(contato(ANTIGO, { fase: 'negociando', faseDesde: '2026-11-20T12:00:00.000Z', etiquetas: ['e1'] }), contato(ATUAL, {})),
    'vz.etiquetas': [{ id: 'e1', nome: 'Atacado', cor: '#0288d1', grupo: 'outras' }],
  });
  const crm = criarCrmFalso([], () => AGORA.getTime());
  const local = new RepositorioLocal();
  const servico = new ServicoCrm(local, crm.transporte);
  const repo = criarRepositorioCRM(local, servico);
  montarWhatsApp([{ nome: ATUAL, data: '11:40', previa: 'Oi' }], ATUAL);
  await servico.definirUrl(BASE);
  expect((await servico.entrar(EMAIL, SENHA)).ok).toBe(true);
  ctrl = await iniciarCrm({ agora: () => AGORA, periodicoMs: 0, repositorio: repo });
}

beforeEach(() => limparAvisos());
afterEach(() => {
  ctrl?.parar();
  ctrl = null;
});

describe('aviso de contato repetido no painel do cliente', () => {
  it('mostra o aviso, não junta sozinho e junta só ao clicar em Juntar (a fase do antigo passa para o atual)', async () => {
    await iniciar();
    abrirPainelCliente();
    await vi_waitFor(() => popover().querySelector('[data-repetido]') != null);
    expect(popover().querySelector('[data-repetido]')?.textContent).toContain(`parece ser o mesmo que "${ANTIGO}"`);
    expect(total()).toBe(2);
    (popover().querySelector('[data-juntar]') as HTMLButtonElement).click();
    await vi_waitFor(() => total() === 1);
    const [c] = Object.values(chrome.dados.get('vz.contatos') as Record<string, { nome: string; fase?: string; etiquetas: string[] }>);
    expect(c).toMatchObject({ nome: ATUAL, fase: 'negociando', etiquetas: ['e1'] });
    await vi_waitFor(() => popover().querySelector('[data-repetido]') == null);
  });

  it('"Não são a mesma pessoa": nada é juntado e o aviso não volta', async () => {
    await iniciar();
    abrirPainelCliente();
    await vi_waitFor(() => popover().querySelector('[data-repetido]') != null);
    (popover().querySelector('[data-nao-sao-iguais]') as HTMLButtonElement).click();
    await vi_waitFor(() => popover().querySelector('[data-repetido]') == null);
    expect(total()).toBe(2);
    expect((chrome.dados.get('vz.config') as { naoSaoIguais?: string[] }).naoSaoIguais).toHaveLength(1);
    abrirPainelCliente();
    abrirPainelCliente();
    await new Promise((r) => setTimeout(r, 60));
    expect(popover().querySelector('[data-repetido]')).toBeNull();
  });
});

async function vi_waitFor(cond: () => boolean, ms = 2000): Promise<void> {
  const fim = Date.now() + ms;
  while (!cond()) {
    if (Date.now() > fim) throw new Error('tempo esgotado');
    await new Promise((r) => setTimeout(r, 10));
  }
}
