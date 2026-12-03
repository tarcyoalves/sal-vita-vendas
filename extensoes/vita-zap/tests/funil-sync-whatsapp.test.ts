// @vitest-environment jsdom
//
// 0.7.72 no WhatsApp Web (HTML SINTÉTICO; ServicoCrm real e CRM FALSO com o contrato do zapFunil; dados fictícios): o cabeçalho da conversa e a faixa do lead
// mostram o RESPONSÁVEL ("Responsável: você" / "Responsável: Fulano"); o painel Cliente também, e dele dá para mudar a fase (sobe ao CRM na hora), transferir
// (seletor só ao abrir, confirmação com o nome, erro em português) e ver o histórico. A barra superior não faz nenhuma chamada nova ao CRM: contadores locais.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { iniciarCrm, type ControladorCrm } from '../src/content/crm';
import { limparAvisos } from '../src/content/crm/ui';
import type { Contato } from '../src/shared/crm-tipos';
import { hashDoNome } from '../src/shared/equipe';
import { criarRepositorioCRM } from '../src/shared/repositorio-crm';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import { ServicoCrm } from '../src/shared/servico-crm';
import { instalarChromeFalso, type ChromeFalso } from './ajuda/chrome-falso';
import { BASE, criarCrmFalso, EMAIL, SENHA, task, type CrmFalso } from './ajuda/crm-falso';
import { contato, gravadoPorNome, porId } from './ajuda/fabrica';
import { montarWhatsApp, type LinhaFalsa } from './ajuda/whatsapp-falso';

const AGORA = new Date('2026-10-21T15:00:00Z');
const LINHAS: LinhaFalsa[] = [
  { nome: 'Ana Souza Cliente', data: '11:40', previa: 'Quanto fica o saco?' },
  { nome: 'Bruno Lima', data: '10:20', previa: 'Bom dia' },
];
const EU = { userId: 7, nome: 'Ana', meu: true };

let ctrl: ControladorCrm | null = null;
let chrome: ChromeFalso;
let crm: CrmFalso;
let repo: ReturnType<typeof criarRepositorioCRM>;

const sombra = (id: string): ShadowRoot => {
  const host = document.getElementById(id);
  if (!host?.shadowRoot) throw new Error(`host ${id} não encontrado`);
  return host.shadowRoot;
};
const popover = () => sombra('vita-zap-overlay');
const cabecalho = () => sombra('vita-zap-cabecalho');
const respDoCabecalho = (): string | null => cabecalho().querySelector('.respfunil')?.textContent ?? null;
const abrirPainelCliente = () => (cabecalho().querySelector('[title^="Cliente"]') as HTMLButtonElement).click();
const botao = (raiz: ParentNode, texto: string): HTMLButtonElement => {
  const b = [...raiz.querySelectorAll<HTMLButtonElement>('button')].find((x) => x.textContent?.trim().replace(/^✓\s*/, '') === texto);
  if (!b) throw new Error(`botão "${texto}" não encontrado`);
  return b;
};
const ana = () => gravadoPorNome(chrome, 'Ana Souza Cliente');
const seletor = (): HTMLSelectElement => popover().querySelector('select[aria-label="Passar para"]') as HTMLSelectElement;
const escolher = (sel: HTMLSelectElement, valor: string) => {
  sel.value = valor;
  sel.dispatchEvent(new Event('change', { bubbles: true }));
};
const noServidor = (nome: string, fase: 'novo' | 'negociando' | 'fechado', responsavelUserId: number) =>
  crm.funil.linhas.push({ telefone: null, nomeHash: hashDoNome(nome), nome, fase, faseDesde: new Date('2026-10-18T10:00:00Z'), atualizadoEm: new Date('2026-10-18T10:00:00Z'), responsavelUserId });

async function iniciar(contatos: Contato[], opcoes: { papel?: string; entrar?: boolean } = {}): Promise<void> {
  chrome = instalarChromeFalso({ 'vz.contatos': porId(...contatos.map((c) => (c.nome === 'Ana Souza Cliente' && !c.telefone ? { ...c, telefone: '5584999990000' } : c))), 'vz.config': { barraSuperior: false } }); // contato de antes da 0.7.80: o lead achado pelo telefone vincula como antes
  crm = criarCrmFalso([task({ id: 1, title: 'Padaria da Ana', phone: '84999990000' })], () => AGORA.getTime());
  crm.papel = opcoes.papel ?? 'user';
  const local = new RepositorioLocal();
  const servico = new ServicoCrm(local, crm.transporte);
  repo = criarRepositorioCRM(local, servico);
  montarWhatsApp(LINHAS, 'Ana Souza Cliente');
  if (opcoes.entrar !== false) {
    await servico.definirUrl(BASE);
    expect((await servico.entrar(EMAIL, SENHA)).ok).toBe(true);
  }
  crm.requisicoes.length = 0;
  ctrl = await iniciarCrm({ agora: () => AGORA, periodicoMs: 0, repositorio: repo });
}

beforeEach(() => limparAvisos());
afterEach(async () => {
  await new Promise((r) => setTimeout(r, 40));
  ctrl?.parar();
  ctrl = null;
});

describe('responsável no cabeçalho, na faixa e no painel Cliente', () => {
  it('"Responsável: você" no cabeçalho e na faixa do lead; "Responsável: Bruno" quando é de outro (gestor)', async () => {
    await iniciar([contato('Ana Souza Cliente', { fase: 'negociando', faseDesde: '2026-10-18T10:00:00.000Z', responsavel: EU })]);
    ctrl?.ciclo();
    expect(respDoCabecalho()).toBe('Responsável: você');
    await vi.waitFor(() => expect(sombra('vita-zap-lead').textContent).toContain('Responsável: você'));
    abrirPainelCliente();
    expect(popover().querySelector('.resp-cabecalho')?.textContent).toBe('Responsável: você');
    expect(popover().textContent).toContain('Responsável');
  });

  it('de outro atendente: mostra o nome; sem fase ou sem o CRM conhecer o contato não mostra responsável', async () => {
    await iniciar([contato('Ana Souza Cliente', { fase: 'negociando', responsavel: { userId: 8, nome: 'Bruno', meu: false } })], { papel: 'manager' });
    ctrl?.ciclo();
    expect(respDoCabecalho()).toBe('Responsável: Bruno');
  });

  it('contato que o CRM ainda não conhece: nada de responsável (e o painel diz que está pendente)', async () => {
    await iniciar([contato('Ana Souza Cliente', { fase: 'negociando' })]);
    ctrl?.ciclo();
    expect(respDoCabecalho()).toBeNull();
    abrirPainelCliente();
    expect(popover().textContent).toContain('Ainda não confirmado pelo CRM.');
    expect(popover().textContent).toContain('Pendente de envio ao CRM');
  });
});

describe('painel Cliente: a fase sobe ao CRM', () => {
  it('marcar a fase grava aqui na hora e envia ao CRM (uma chamada); o responsável passa a ser você', async () => {
    await iniciar([contato('Ana Souza Cliente')]);
    abrirPainelCliente();
    botao(popover(), 'Negociando').click();
    await vi.waitFor(() => expect(crm.chamadas('zapFunil.salvar')).toHaveLength(1));
    expect(ana()?.fase).toBe('negociando');
    await vi.waitFor(() => expect(ana()?.responsavel).toEqual(EU));
    expect(crm.funil.linhas[0]).toMatchObject({ fase: 'negociando', responsavelUserId: 7 });
    await vi.waitFor(() => expect(respDoCabecalho()).toBe('Responsável: você'));
  });

  it('o CRM recusa: o aviso diz o motivo e a fase volta', async () => {
    await iniciar([contato('Ana Souza Cliente')]);
    noServidor('Ana Souza Cliente', 'fechado', 8);
    abrirPainelCliente();
    botao(popover(), 'Negociando').click();
    await vi.waitFor(() => expect(ana()?.recusaFunil?.motivo).toBe('Já é acompanhado por Bruno.'));
    expect(ana()?.fase).toBeUndefined();
    expect(document.getElementById('vita-zap-overlay')?.shadowRoot?.textContent).toContain('O CRM não aceitou: Já é acompanhado por Bruno.');
  });

  it('CRM fora do ar: a fase fica gravada e pendente (nada se perde); sem login nada é enviado', async () => {
    await iniciar([contato('Ana Souza Cliente')]);
    crm.semRede = true;
    abrirPainelCliente();
    botao(popover(), 'Negociando').click();
    await vi.waitFor(() => expect(ana()?.fase).toBe('negociando'));
    await new Promise((r) => setTimeout(r, 60));
    expect(ana()?.responsavel).toBeUndefined();
    expect(crm.funil.linhas).toHaveLength(0);
    ctrl?.parar();
    chrome.dados.clear();

    await iniciar([contato('Ana Souza Cliente')], { entrar: false });
    abrirPainelCliente();
    botao(popover(), 'Fechado').click();
    await vi.waitFor(() => expect(ana()?.fase).toBe('fechado'));
    await new Promise((r) => setTimeout(r, 60));
    expect(crm.requisicoes).toHaveLength(0);
  });
});

describe('painel Cliente: transferir e histórico', () => {
  it('Transferir: só busca os atendentes ao abrir, confirma com o nome, tira o contato do quadro e avisa', async () => {
    await iniciar([contato('Ana Souza Cliente', { fase: 'negociando', faseDesde: '2026-10-18T10:00:00.000Z', responsavel: EU })]);
    noServidor('Ana Souza Cliente', 'negociando', 7);
    abrirPainelCliente();
    expect(crm.chamadas('zapFunil.atendentes')).toHaveLength(0);
    botao(popover(), 'Transferir').click();
    await vi.waitFor(() => expect(seletor().options.length).toBeGreaterThan(1));
    expect(crm.chamadas('zapFunil.atendentes')).toHaveLength(1);
    expect([...seletor().options].map((o) => o.textContent)).toEqual(['Escolha o atendente', 'Bruno', 'Carla Gerente']);
    escolher(seletor(), '8');
    (popover().querySelector('input[aria-label="Observação da transferência"]') as HTMLInputElement).value = 'região dele';
    (popover().querySelector('input[aria-label="Observação da transferência"]') as HTMLInputElement).dispatchEvent(new Event('input', { bubbles: true }));
    botao(popover(), 'Transferir…').click();
    expect(popover().textContent).toContain('Transferir Ana Souza Cliente para Bruno?');
    botao(popover(), 'Confirmar').click();
    await vi.waitFor(() => expect(crm.chamadas('zapFunil.transferir')).toHaveLength(1));
    expect(crm.chamadas('zapFunil.transferir')[0].entrada).toMatchObject({ paraUserId: 8, obs: 'região dele', nomeHash: hashDoNome('Ana Souza Cliente') });
    await vi.waitFor(() => expect(ana()?.fase).toBeUndefined());
    expect(ana()?.responsavel).toEqual({ userId: 8, nome: 'Bruno', meu: false });
    expect(crm.funil.linhas[0].responsavelUserId).toBe(8);
  });

  it('Transferir com erro do servidor (destino que ficou inativo depois da lista guardada): a frase em português aparece e o contato continua', async () => {
    await iniciar([contato('Ana Souza Cliente', { fase: 'negociando', faseDesde: '2026-10-18T10:00:00.000Z', responsavel: EU })]);
    noServidor('Ana Souza Cliente', 'negociando', 7);
    abrirPainelCliente();
    botao(popover(), 'Transferir').click();
    await vi.waitFor(() => expect(seletor().options.length).toBeGreaterThan(1));
    escolher(seletor(), '9');
    crm.funil.usuarios.find((u) => u.id === 9)!.ativo = false; // a Carla foi desativada depois de a lista ser guardada
    botao(popover(), 'Transferir…').click();
    botao(popover(), 'Confirmar').click();
    await vi.waitFor(() => expect(popover().textContent).toContain('Destino inválido: escolha um atendente ativo.'));
    expect(ana()?.fase).toBe('negociando');
    expect(crm.funil.linhas[0].responsavelUserId).toBe(7);
  });

  it('Histórico: só vai ao CRM ao abrir; mostra as mudanças com quem fez e quando', async () => {
    await iniciar([contato('Ana Souza Cliente', { fase: 'novo', faseDesde: '2026-10-18T10:00:00.000Z', responsavel: EU })], { papel: 'admin' });
    noServidor('Ana Souza Cliente', 'novo', 7);
    abrirPainelCliente();
    botao(popover(), 'Negociando').click();
    await vi.waitFor(() => expect(crm.chamadas('zapFunil.salvar')).toHaveLength(1));
    expect(crm.chamadas('zapFunil.historico')).toHaveLength(0);
    botao(popover(), 'Histórico').click();
    await vi.waitFor(() => expect(popover().querySelector('.historico-funil')).not.toBeNull());
    expect(crm.chamadas('zapFunil.historico')).toHaveLength(1);
    expect(popover().querySelector('.historico-funil')?.textContent).toContain('Novo → Negociando');
    expect(popover().querySelector('.historico-funil')?.textContent).toContain('por Ana');
  });
});

describe('barra superior: nada novo no CRM', () => {
  it('abrir a conversa e redesenhar a barra não chama o zapFunil: os contadores são locais', async () => {
    chrome = instalarChromeFalso({ 'vz.contatos': porId(contato('Ana Souza Cliente', { fase: 'negociando', responsavel: EU })) });
    crm = criarCrmFalso([], () => AGORA.getTime());
    const local = new RepositorioLocal();
    const servico = new ServicoCrm(local, crm.transporte);
    repo = criarRepositorioCRM(local, servico);
    montarWhatsApp(LINHAS, 'Ana Souza Cliente');
    await servico.definirUrl(BASE);
    await servico.entrar(EMAIL, SENHA);
    crm.requisicoes.length = 0;
    ctrl = await iniciarCrm({ agora: () => AGORA, periodicoMs: 0, repositorio: repo });
    ctrl.ciclo();
    await new Promise((r) => setTimeout(r, 80));
    expect(crm.requisicoes.filter((r) => r.url.pathname.includes('zapFunil'))).toHaveLength(0);
  });
});
