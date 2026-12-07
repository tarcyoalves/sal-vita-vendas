// @vitest-environment jsdom
//
// 0.7.80: etiqueta de CLIENTE (vai para o CRM) x INTERNA (só neste computador) no painel do cliente: o tipo é perguntado ao criar, cada etiqueta mostra qual é,
// "Tornar etiqueta de cliente" nas internas, e etiqueta de cliente só nasce com login e com a Carteira no servidor. HTML SINTÉTICO do WhatsApp e CRM falso. Dados fictícios.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { iniciarCrm, type ControladorCrm } from '../src/content/crm';
import { limparAvisos } from '../src/content/crm/ui';
import { origemDaEtiqueta } from '../src/shared/carteira-remoto';
import type { Etiqueta } from '../src/shared/crm-tipos';
import { criarEtiquetaDeCliente, podeCriarEtiquetaDeCliente, repoEtiquetaCliente } from '../src/shared/etiqueta-cliente';
import { criarRepositorioCRM } from '../src/shared/repositorio-crm';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import { ServicoCrm } from '../src/shared/servico-crm';
import { instalarChromeFalso, type ChromeFalso } from './ajuda/chrome-falso';
import { BASE, criarCrmFalso, EMAIL, SENHA, task, type CrmFalso } from './ajuda/crm-falso';
import { contatoLegado, gravadoPorNome, porId } from './ajuda/fabrica';
import { montarWhatsApp } from './ajuda/whatsapp-falso';

const AGORA = new Date('2026-12-03T15:00:00Z');
let ctrl: ControladorCrm | null = null;
let chrome: ChromeFalso;
let crm: CrmFalso;
let servico: ServicoCrm;
let repo: ReturnType<typeof criarRepositorioCRM>;

const sombra = (id: string): ShadowRoot => document.getElementById(id)!.shadowRoot!;
const popover = () => sombra('vita-zap-overlay');
const abrirPainelCliente = () => (sombra('vita-zap-cabecalho').querySelector('[title^="Cliente"]') as HTMLButtonElement).click();
const linha = (nome: string): HTMLElement => popover().querySelector(`[data-etiqueta="${nome}"]`) as HTMLElement;
const botao = (t: string): HTMLButtonElement => [...popover().querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent?.trim() === t) as HTMLButtonElement;
const etiquetasLocais = () => (chrome.dados.get('vz.etiquetas') ?? []) as Etiqueta[];
const ana = () => gravadoPorNome(chrome, 'Ana Souza Cliente');

async function iniciar(opcoes: { logar?: boolean; etiquetas?: Etiqueta[]; semCarteira?: boolean } = {}): Promise<void> {
  chrome = instalarChromeFalso({ 'vz.config': { barraSuperior: false }, 'vz.contatos': porId(contatoLegado()), 'vz.etiquetas': opcoes.etiquetas ?? [] });
  crm = criarCrmFalso([task({ id: 1, title: 'Padaria da Ana', phone: '84999990000' })], () => AGORA.getTime());
  crm.carteira.semProcedure = opcoes.semCarteira === true;
  const local = new RepositorioLocal();
  servico = new ServicoCrm(local, crm.transporte);
  repo = criarRepositorioCRM(local, servico);
  montarWhatsApp([{ nome: 'Ana Souza Cliente', data: '11:40', previa: 'Quanto fica?' }], 'Ana Souza Cliente');
  if (opcoes.logar !== false) {
    await servico.definirUrl(BASE);
    expect((await servico.entrar(EMAIL, SENHA)).ok).toBe(true);
  }
  crm.requisicoes.length = 0;
  ctrl = await iniciarCrm({ agora: () => AGORA, periodicoMs: 0, repositorio: repo });
}

/** 0.7.83: o tipo vem da ABA aberta: Cliente = etiqueta de cliente; qualquer outra aba = interna. */
const abrirAba = (id: string): void => (popover().querySelector(`[data-aba-etiqueta="${id}"]`) as HTMLButtonElement).click();

async function novaEtiqueta(nome: string, tipo: 'cliente' | 'interna' | null): Promise<void> {
  abrirPainelCliente();
  await vi.waitFor(() => expect(botao('Nova')).toBeDefined());
  if (tipo) abrirAba(tipo === 'cliente' ? 'cliente' : 'corretor');
  botao('Nova').click();
  (popover().querySelector('input[aria-label="Nome da nova etiqueta"]') as HTMLInputElement).value = nome;
  botao('Criar e aplicar').click();
}

beforeEach(() => limparAvisos());
afterEach(() => {
  ctrl?.parar();
  ctrl = null;
});

describe('cada etiqueta mostra se é de cliente ou interna', () => {
  it('as do CRM e as com crmId são "De cliente"; as locais são "Interna" e só elas oferecem "Tornar de cliente"; o chip também diz o tipo', async () => {
    await iniciar({ etiquetas: [{ id: 'loc', nome: 'Atacado', cor: '#0288d1' }, { id: 'esp', nome: 'Quente', cor: '#ef4444', crmId: 3 }] });
    abrirPainelCliente();
    await vi.waitFor(() => expect(linha('Reativar')).not.toBeNull()); // veio do catálogo do CRM (aba Cliente)
    expect(linha('Quente').querySelector('[data-origem]')?.getAttribute('data-origem')).toBe('cliente');
    expect(linha('Reativar').textContent).toContain('De cliente');
    expect(linha('Quente').querySelector('[data-tornar-cliente]')).toBeNull();
    (linha('Quente').querySelector('input') as HTMLInputElement).click();
    abrirAba('outras'); // a interna mora na aba "Outras"
    expect(linha('Atacado').querySelector('[data-origem]')?.getAttribute('data-origem')).toBe('interna');
    expect(linha('Atacado').textContent).toContain('Interna');
    expect(linha('Atacado').querySelector('[data-tornar-cliente]')).not.toBeNull();
    (linha('Atacado').querySelector('input') as HTMLInputElement).click();
    await vi.waitFor(() => expect(popover().querySelectorAll('[data-chip-etiqueta]')).toHaveLength(2));
    expect(popover().querySelector('[data-chip-etiqueta="Atacado"]')?.getAttribute('data-origem')).toBe('interna');
    expect(popover().querySelector('[data-chip-etiqueta="Quente"]')?.getAttribute('data-origem')).toBe('cliente');
  });
});

describe('etiqueta de cliente criada agora, antes de o catálogo do CRM ser buscado de novo', () => {
  it('a local com crmId já é "De cliente" na lista (não depende de o catálogo guardado a conhecer)', async () => {
    await iniciar({ etiquetas: [{ id: 'nova', nome: 'Recém criada', cor: '#8e24aa', crmId: 77 }] }); // crmId 77 não está no catálogo que o CRM falso devolve
    abrirPainelCliente();
    await vi.waitFor(() => expect(linha('Recém criada')).not.toBeNull()); // crmId: já está na aba Cliente
    await vi.waitFor(() => expect(linha('Reativar')).not.toBeNull());
    expect(linha('Recém criada').querySelector('[data-origem]')?.getAttribute('data-origem')).toBe('cliente');
    expect(linha('Recém criada').querySelector('[data-tornar-cliente]')).toBeNull();
  });
});

describe('criar etiqueta: o tipo é perguntado', () => {
  it('de cliente: cria no CRM (origem vitazap), guarda o crmId e marca o contato', async () => {
    await iniciar();
    await novaEtiqueta('Lote Natal', 'cliente');
    await vi.waitFor(() => expect(etiquetasLocais().some((e) => e.nome === 'Lote Natal')).toBe(true));
    const e = etiquetasLocais().find((x) => x.nome === 'Lote Natal')!;
    expect(origemDaEtiqueta(e)).toBe('cliente');
    expect(crm.carteira.catalogo.find((t) => t.name === 'Lote Natal')).toMatchObject({ id: e.crmId, origem: 'vitazap' });
    expect(crm.chamadas('zapCarteira.criarEtiqueta')).toHaveLength(1);
    expect(ana()?.etiquetas).toEqual([e.id]);
  });

  it('interna: nada vai ao CRM', async () => {
    await iniciar();
    await novaEtiqueta('Só meu', 'interna');
    await vi.waitFor(() => expect(etiquetasLocais().some((e) => e.nome === 'Só meu')).toBe(true));
    expect(origemDaEtiqueta(etiquetasLocais().find((x) => x.nome === 'Só meu')!)).toBe('interna');
    expect(crm.chamadas('zapCarteira.criarEtiqueta')).toHaveLength(0);
    expect(crm.carteira.catalogo.some((t) => t.name === 'Só meu')).toBe(false);
  });

  it('o tipo segue a aba aberta: na aba Cliente a etiqueta é de cliente; nas outras, interna (sem perguntar)', async () => {
    await iniciar();
    abrirPainelCliente();
    await vi.waitFor(() => expect(botao('Nova')).toBeDefined());
    botao('Nova').click();
    expect(popover().querySelector('[data-tipo-da-aba]')?.getAttribute('data-tipo-da-aba')).toBe('cliente');
    abrirAba('transportadoras');
    botao('Nova').click();
    expect(popover().querySelector('[data-tipo-da-aba]')?.getAttribute('data-tipo-da-aba')).toBe('interna');
    expect(etiquetasLocais()).toHaveLength(0);
  });

  it('de cliente sem login: explica e oferece criar como interna (nada é criado)', async () => {
    await iniciar({ logar: false });
    await novaEtiqueta('Lote Natal', 'cliente');
    await vi.waitFor(() => expect(popover().textContent).toContain('Entre no CRM'));
    expect(popover().textContent).toContain('outra aba (etiqueta interna)');
    expect(etiquetasLocais()).toHaveLength(0);
    expect(crm.requisicoes).toHaveLength(0);
  });

  it('de cliente com o servidor sem a Carteira: explica e não cria', async () => {
    await iniciar({ semCarteira: true });
    await servico.carteiraSincronizar([], 'teste'); // lote vazio nem chama
    await novaEtiqueta('Lote Natal', 'cliente');
    await vi.waitFor(() => expect(popover().textContent).toMatch(/Carteira/));
    expect(etiquetasLocais().some((e) => e.nome === 'Lote Natal')).toBe(false);
  });

  it('nome que já existe como interna: não cria a de cliente e ensina o caminho', async () => {
    await iniciar({ etiquetas: [{ id: 'loc', nome: 'Atacado', cor: '#0288d1' }] });
    await novaEtiqueta('atacado', 'cliente');
    await vi.waitFor(() => expect(popover().textContent).toContain('Tornar etiqueta de cliente'));
    expect(etiquetasLocais()).toHaveLength(1);
  });
});

describe('Tornar etiqueta de cliente (a interna vai para o CRM)', () => {
  it('cria no CRM pelo nome, adota o id e os contatos que já tinham a etiqueta passam a levá-la à Carteira', async () => {
    await iniciar({ etiquetas: [{ id: 'loc', nome: 'Atacado', cor: '#0288d1' }] });
    abrirPainelCliente();
    await vi.waitFor(() => expect(popover().querySelector('[data-aba-etiqueta="outras"]')).not.toBeNull());
    abrirAba('outras');
    await vi.waitFor(() => expect(linha('Atacado')).not.toBeNull());
    (linha('Atacado').querySelector('input') as HTMLInputElement).click();
    await vi.waitFor(() => expect(ana()?.etiquetas).toEqual(['loc']));
    (linha('Atacado').querySelector('[data-tornar-cliente]') as HTMLButtonElement).click();
    await vi.waitFor(() => expect(etiquetasLocais()[0]?.crmId).toBeGreaterThan(0));
    expect(crm.carteira.catalogo.find((t) => t.name === 'Atacado')?.origem).toBe('vitazap');
    await vi.waitFor(() => expect(popover().textContent).toContain('agora é de cliente'));
    expect(origemDaEtiqueta(etiquetasLocais()[0]!)).toBe('cliente');
  });
});

describe('regras do serviço (sem tela)', () => {
  it('podeCriarEtiquetaDeCliente: sem repositório, sem login e com Carteira indisponível', async () => {
    expect(await podeCriarEtiquetaDeCliente(null)).toMatchObject({ pode: false });
    await iniciar({ logar: false });
    expect(repoEtiquetaCliente(repo)).not.toBeNull();
    expect(await podeCriarEtiquetaDeCliente(repoEtiquetaCliente(repo))).toMatchObject({ pode: false, motivo: expect.stringContaining('Entre no CRM') });
    await servico.entrar(EMAIL, SENHA);
    expect(await podeCriarEtiquetaDeCliente(repoEtiquetaCliente(repo))).toEqual({ pode: true });
    const r = await criarEtiquetaDeCliente(repoEtiquetaCliente(repo)!, 'Email Confirmado', '#111111');
    expect(r).toMatchObject({ ok: false });
  });
});
