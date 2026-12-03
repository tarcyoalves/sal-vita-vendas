// @vitest-environment jsdom
//
// 0.7.80: o cartão "Carteira do CRM" da aba Dados: estado (pendentes), "Enviar agora", "Atualizar do CRM", contatos que o CRM não aceitou e a lista de etiquetas
// com o tipo de cada uma + "Tornar etiqueta de cliente". CRM falso que espelha o contrato do zapCarteira. Dados fictícios.

import 'fake-indexeddb/auto';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { hashDoNome } from '../src/shared/equipe';
import type { DadosCrm } from '../src/shared/crm-tipos';
import { criarRepositorioCRM } from '../src/shared/repositorio-crm';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import { ServicoCrm } from '../src/shared/servico-crm';
import { cancelarEnvioAgendado } from '../src/shared/carteira-sync';
import { CarteiraCrm } from '../src/sidepanel/CarteiraCrm';
import type { CrmPainel } from '../src/sidepanel/crm';
import { instalarChromeFalso } from './ajuda/chrome-falso';
import { adminEditar } from './ajuda/carteira-falsa';
import { BASE, criarCrmFalso, EMAIL, SENHA, type CrmFalso } from './ajuda/crm-falso';
import { contato, porId } from './ajuda/fabrica';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let raiz: Root | null = null;
let el: HTMLElement;
let crm: CrmFalso;
let repo: ReturnType<typeof criarRepositorioCRM>;
let dados: DadosCrm;

afterEach(async () => {
  cancelarEnvioAgendado();
  await act(async () => raiz?.unmount());
  el?.remove();
  raiz = null;
});

const esperar = (ms = 40) => act(async () => new Promise<void>((ok) => setTimeout(ok, ms)));

async function abrir(opcoes: { logar?: boolean } = {}): Promise<void> {
  instalarChromeFalso({
    'vz.etiquetas': [{ id: 'q', nome: 'Quente', cor: '#ef4444', crmId: 3 }, { id: 'i', nome: 'Pessoal', cor: '#455a64' }],
    'vz.contatos': porId(
      contato('Ana Lima', { etiquetas: ['q', 'i'], telefone: '5584999990001' }),
      contato('Bia Souza', { etiquetas: ['q'], telefone: '5584999990002' }),
    ),
  });
  crm = criarCrmFalso([], () => Date.parse('2026-12-03T15:00:00Z'));
  const local = new RepositorioLocal();
  const servico = new ServicoCrm(local, crm.transporte);
  repo = criarRepositorioCRM(local, servico);
  await servico.definirUrl(BASE);
  if (opcoes.logar !== false) expect((await servico.entrar(EMAIL, SENHA)).ok).toBe(true);
  crm.requisicoes.length = 0;
  dados = await repo.carregar();
  const painel = { get dados() { return dados; }, agora: new Date(), repo, fazer: async (op: (r: unknown) => Promise<unknown>) => op(repo), recarregar: async () => { dados = await repo.carregar(); } } as unknown as CrmPainel;
  el = document.createElement('div');
  document.body.append(el);
  raiz = createRoot(el);
  await act(async () => {
    raiz!.render(createElement(CarteiraCrm, { crm: painel }));
  });
  await esperar();
}

const botao = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLButtonElement;
const clicar = async (id: string) => {
  botao(id).click();
  await esperar(80);
};

describe('cartão Carteira do CRM (aba Dados)', () => {
  it('mostra o que está pendente e as etiquetas com o tipo; a interna oferece "Tornar etiqueta de cliente"', async () => {
    await abrir();
    expect(el.querySelector('[data-testid="carteira-estado"]')?.textContent).toContain('2 contatos pendentes');
    const itens = [...el.querySelectorAll('[data-etiqueta-origem]')].map((li) => [li.querySelector('strong')?.textContent, li.getAttribute('data-etiqueta-origem')]);
    expect(itens).toEqual([['Quente', 'cliente'], ['Pessoal', 'interna']]);
    expect(el.querySelector('[data-tornar-cliente="Pessoal"]')).not.toBeNull();
    expect(el.querySelector('[data-tornar-cliente="Quente"]')).toBeNull();
    expect(el.textContent).toContain('Etiquetas internas nunca saem deste computador');
  });

  it('"Enviar agora" sobe os pendentes e o estado passa a "nada pendente"; "Atualizar do CRM" traz o que o admin mudou e escreve o resumo', async () => {
    await abrir();
    await clicar('carteira-enviar');
    expect(crm.chamadas('zapCarteira.sincronizar')).toHaveLength(1);
    expect(el.textContent).toContain('2 contatos enviados à Carteira do CRM');
    expect(el.querySelector('[data-testid="carteira-estado"]')?.textContent).toContain('Nada pendente');
    expect(botao('carteira-enviar').disabled).toBe(true);
    adminEditar(crm.funil, { nomeHash: hashDoNome('Ana Lima') }, { etiquetas: [3, 1], notaAdicionar: { id: 'nota-adm-0001', texto: 'Ligar de manhã' } }, new Date(Date.parse('2026-12-03T15:05:00Z') + 60_000));
    await clicar('carteira-atualizar');
    expect(crm.chamadas('zapCarteira.listar').length).toBeGreaterThan(0);
    expect(el.textContent).toContain('1 contato mudou no CRM');
    expect(dados.contatos[Object.keys(dados.contatos).find((k) => dados.contatos[k]!.nome === 'Ana Lima')!]!.notas.map((n) => n.texto)).toEqual(['Ligar de manhã']);
  });

  it('contato que o CRM não aceitou aparece com o motivo', async () => {
    await abrir();
    crm.funil.linhas.push({ telefone: null, nomeHash: hashDoNome('Bia Souza'), nome: 'Bia Souza', fase: 'novo', faseDesde: new Date(), atualizadoEm: new Date(), responsavelUserId: 8 });
    await clicar('carteira-enviar');
    const lista = el.querySelector('[data-testid="carteira-recusados"]')?.textContent ?? '';
    expect(lista).toContain('Bia Souza');
    expect(lista).toContain('Já é acompanhado por Bruno.');
  });

  it('"Tornar etiqueta de cliente" cria no CRM e a etiqueta passa a "de cliente"', async () => {
    await abrir();
    (el.querySelector('[data-tornar-cliente="Pessoal"]') as HTMLButtonElement).click();
    await esperar(120);
    expect(crm.carteira.catalogo.find((t) => t.name === 'Pessoal')?.origem).toBe('vitazap');
    expect([...el.querySelectorAll('[data-etiqueta-origem]')].map((li) => li.getAttribute('data-etiqueta-origem'))).toEqual(['cliente', 'cliente']);
    expect(el.textContent).toContain('agora é de cliente');
  });

  it('sem login: nada é enviado; "Enviar agora" explica que falta entrar no CRM', async () => {
    await abrir({ logar: false });
    await clicar('carteira-enviar');
    expect(el.textContent).toContain('sem login no CRM');
    expect(crm.requisicoes).toHaveLength(0);
  });
});
