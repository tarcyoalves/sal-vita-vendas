// @vitest-environment jsdom
//
// 0.7.96: "Desvincular lead" na faixa do lead (HTML sintético do WhatsApp + CRM falso). Confirmação com o texto combinado; ao confirmar a faixa volta ao
// estado "sem lead" (Vincular a um lead / Criar lead) e o mesmo lead não é religado sozinho.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { iniciarCrm, type ControladorCrm } from '../src/content/crm';
import { limparAvisos } from '../src/content/crm/ui';
import { CHAVES_CRM } from '../src/shared/crm-remoto';
import { criarRepositorioCRM } from '../src/shared/repositorio-crm';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import { ServicoCrm } from '../src/shared/servico-crm';
import { contatoLegado, porId } from './ajuda/fabrica';
import { instalarChromeFalso, type ChromeFalso } from './ajuda/chrome-falso';
import { BASE, criarCrmFalso, EMAIL, SENHA, task, type CrmFalso } from './ajuda/crm-falso';
import { montarWhatsApp } from './ajuda/whatsapp-falso';

const AGORA = new Date('2026-12-16T15:00:00Z');
let ctrl: ControladorCrm | null = null;
let chrome: ChromeFalso;
let crm: CrmFalso;
let servico: ServicoCrm;
let repo: ReturnType<typeof criarRepositorioCRM>;

const faixa = (): ShadowRoot | null => document.getElementById('vita-zap-lead')?.shadowRoot ?? null;
const textoFaixa = (): string => faixa()?.textContent ?? '';
const overlay = (): ShadowRoot => document.getElementById('vita-zap-overlay')!.shadowRoot!;
const botao = (raiz: ParentNode, texto: string): HTMLButtonElement => {
  const b = [...raiz.querySelectorAll<HTMLButtonElement>('button')].find((x) => x.textContent?.trim() === texto);
  if (!b) throw new Error(`botão "${texto}" não encontrado`);
  return b;
};
const vinculos = (): Record<string, number> => (chrome.dados.get(CHAVES_CRM.vinculos) as Record<string, number> | undefined) ?? {};

beforeEach(async () => {
  limparAvisos();
  chrome = instalarChromeFalso({ 'vz.contatos': porId(contatoLegado()) });
  crm = criarCrmFalso([task({ id: 1, title: 'Padaria da Ana', phone: '84999990000' })]);
  const local = new RepositorioLocal();
  servico = new ServicoCrm(local, crm.transporte);
  repo = criarRepositorioCRM(local, servico);
  montarWhatsApp([{ nome: 'Ana Souza Cliente', data: '11:40', previa: 'Quanto fica?' }], 'Ana Souza Cliente');
  await servico.definirUrl(BASE);
  expect((await servico.entrar(EMAIL, SENHA)).ok).toBe(true);
  ctrl = await iniciarCrm({ agora: () => AGORA, periodicoMs: 0, repositorio: repo });
  await vi.waitFor(() => expect(textoFaixa()).toContain('Lead: Padaria da Ana'));
});

afterEach(() => {
  ctrl?.parar();
  ctrl = null;
});

describe('Desvincular lead (faixa)', () => {
  it('pede confirmação com o texto combinado; Cancelar não muda nada', async () => {
    botao(faixa()!, 'Desvincular lead').click();
    expect(overlay().textContent).toContain('Desvincular este contato do lead Padaria da Ana? O lead continua no CRM; só deixa de ficar ligado a esta conversa.');
    botao(overlay(), 'Cancelar').click();
    expect(textoFaixa()).toContain('Lead: Padaria da Ana');
    expect(Object.keys(vinculos()).length).toBeGreaterThan(0);
  });

  it('confirmar: a faixa volta a "sem lead" com Vincular/Criar, o vínculo some e o mesmo lead não volta sozinho', async () => {
    botao(faixa()!, 'Desvincular lead').click();
    botao(overlay(), 'Desvincular').click();
    await vi.waitFor(() => expect(textoFaixa()).toContain('Sem lead no CRM'));
    expect(textoFaixa()).toContain('Vincular a um lead');
    expect(textoFaixa()).toContain('Criar lead');
    expect(textoFaixa()).not.toContain('Lead: Padaria da Ana');
    expect(vinculos()).toEqual({});
    // o ciclo seguinte (e uma nova consulta) não religa
    ctrl!.ciclo();
    await new Promise((r) => setTimeout(r, 120));
    expect(textoFaixa()).toContain('Sem lead no CRM');
    expect((await servico.leadDoContato({ nome: 'Ana Souza Cliente', telefone: '5584999990000' }, { forcar: true })).tipo).toBe('nao-encontrado');
    // continua com o lead no CRM
    expect(crm.tasks).toHaveLength(1);
  });

  it('depois de desvincular dá para vincular de novo pelo botão', async () => {
    botao(faixa()!, 'Desvincular lead').click();
    botao(overlay(), 'Desvincular').click();
    await vi.waitFor(() => expect(textoFaixa()).toContain('Sem lead no CRM'));
    botao(faixa()!, 'Vincular a um lead').click();
    (overlay().querySelector('input') as HTMLInputElement).value = 'padaria';
    botao(overlay(), 'Buscar').click();
    await vi.waitFor(() => expect(overlay().textContent).toContain('Padaria da Ana'));
    botao(overlay(), 'Vincular').click();
    await vi.waitFor(() => expect(textoFaixa()).toContain('Lead: Padaria da Ana'));
  });
});
