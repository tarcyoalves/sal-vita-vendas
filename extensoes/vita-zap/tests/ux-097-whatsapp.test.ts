// @vitest-environment jsdom
//
// 0.7.97 dentro do WhatsApp Web (HTML sintético): "Lembrar de novo?" no painel do cliente, Adiar com opções e Desfazer na central de lembretes, e o
// "Desfazer" de um lembrete do CRM (volta a data no CRM e tira o "dispensei").

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { iniciarCrm, type ControladorCrm } from '../src/content/crm';
import { limparAvisos } from '../src/content/crm/ui';
import { instanteNoFuso, prazoRapido } from '../src/shared/crm-lembretes';
import { CHAVES_CRM, idLembreteCrm } from '../src/shared/crm-remoto';
import type { Lembrete } from '../src/shared/crm-tipos';
import type { LeadsCRM } from '../src/shared/leads';
import { criarRepositorioCRM } from '../src/shared/repositorio-crm';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import { instalarChromeFalso, type ChromeFalso } from './ajuda/chrome-falso';
import { montarWhatsApp } from './ajuda/whatsapp-falso';

const AGORA = new Date('2026-10-21T15:00:00Z');
let ctrl: ControladorCrm | null = null;
let chrome: ChromeFalso;
const sombra = (id: string): ShadowRoot => document.getElementById(id)!.shadowRoot!;
const popover = () => sombra('vita-zap-overlay');
const botao = (texto: string): HTMLButtonElement => {
  const b = [...popover().querySelectorAll<HTMLButtonElement>('button')].find((x) => x.textContent?.trim().replace(/^✓\s*/, '') === texto);
  if (!b) throw new Error(`botão "${texto}" não encontrado`);
  return b;
};
const lembretes = () => (chrome.dados.get('vz.lembretes') ?? []) as Lembrete[];
const VENCIDO = instanteNoFuso('2026-10-20', 9);

beforeEach(async () => {
  limparAvisos();
  chrome = instalarChromeFalso({ 'vz.config': { barraSuperior: false }, 'vz.lembretes': [{ id: 'v1', contatoId: 'c1', nome: 'Ana Souza', venceEm: VENCIDO, criadoEm: 1, status: 'disparado' }] });
  montarWhatsApp([{ nome: 'Ana Souza', data: '11:40', previa: 'Quanto fica o saco?' }], 'Ana Souza');
  ctrl = await iniciarCrm({ agora: () => AGORA, periodicoMs: 0 });
});
afterEach(() => {
  ctrl?.parar();
  ctrl = null;
});

describe('painel do cliente: "Lembrar de novo?"', () => {
  it('ao marcar Fechado pergunta; o clique cria o lembrete', async () => {
    (sombra('vita-zap-cabecalho').querySelector('[title^="Cliente"]') as HTMLButtonElement).click();
    botao('Fechado').click();
    await vi.waitFor(() => expect(popover().textContent).toContain('Lembrar de novo?'));
    expect(lembretes()).toHaveLength(1);
    botao('Em 60 dias').click();
    await vi.waitFor(() => expect(lembretes()).toHaveLength(2));
    expect(popover().textContent).not.toContain('Lembrar de novo?');
  });
});

describe('central de lembretes', () => {
  it('Adiar com opções e Desfazer', async () => {
    (sombra('vita-zap-barra').querySelector('[title^="Lembretes"]') as HTMLButtonElement).click();
    botao('Adiar').click();
    botao('Em 3 dias').click();
    await vi.waitFor(() => expect(lembretes()[0].venceEm).toBe(prazoRapido('3dias', AGORA)));
    await vi.waitFor(() => botao('Desfazer'));
    botao('Desfazer').click();
    await vi.waitFor(() => expect(lembretes()[0]).toMatchObject({ venceEm: VENCIDO, status: 'disparado' }));
  });
});

describe('Desfazer em lembrete que vem do CRM', () => {
  const id = idLembreteCrm(7, VENCIDO);
  function preparar(cacheVenceEm: number) {
    chrome = instalarChromeFalso({
      [CHAVES_CRM.conta]: { usuario: { id: 1, name: 'x', email: 'x@exemplo.invalid', role: 'user' } },
      [CHAVES_CRM.lembretes]: { itens: [{ taskId: 7, titulo: 'Padaria', venceEm: cacheVenceEm }] },
      [CHAVES_CRM.dispensados]: { [id]: 5 },
    });
    const reagendarTask = vi.fn(async (_t: number, _e: number) => ({ ok: true as const }));
    return { reagendarTask, repo: criarRepositorioCRM(new RepositorioLocal(), { reagendarTask } as unknown as LeadsCRM) };
  }
  const antes: Lembrete = { id, contatoId: 'x', nome: 'Padaria', venceEm: VENCIDO, criadoEm: 1, status: 'pendente' };

  it('depois de Adiar: volta a data no CRM', async () => {
    const { repo, reagendarTask } = preparar(VENCIDO + 86_400_000);
    expect(await repo.restaurarLembrete(antes)).toBe(true);
    expect(reagendarTask).toHaveBeenCalledWith(7, VENCIDO);
    expect(chrome.dados.get(CHAVES_CRM.dispensados)).toEqual({});
  });

  it('depois de Concluir: só tira o "dispensei", sem mexer no CRM', async () => {
    const { repo, reagendarTask } = preparar(VENCIDO);
    expect(await repo.restaurarLembrete(antes)).toBe(true);
    expect(reagendarTask).not.toHaveBeenCalled();
    expect(chrome.dados.get(CHAVES_CRM.dispensados)).toEqual({});
  });
});
