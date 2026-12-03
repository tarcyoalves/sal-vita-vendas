// @vitest-environment jsdom
//
// 0.7.79: as abas que dependem de dados da extensão (funil, personalizadas, Acompanhar, chip de etiquetas) mostram uma LISTA PRÓPRIA sobre a
// lista do WhatsApp. Bug do dono: aba "CORRETORES DE SAL" com contador 12 mostrava 1 contato, porque o filtro escondia linhas da lista
// virtualizada (só as renderizadas existem no HTML). Aqui o WhatsApp falso renderiza 3 linhas de 16 conversas guardadas.
// Também: selo em resultado de busca de contato nunca visto na lista, modo lateral em bolinhas, selo logo após marcar a etiqueta.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock('../src/content/crm/acao-pendente', async (original) => ({
  ...(await original<typeof import('../src/content/crm/acao-pendente')>()),
  abrirConversaDaListaPropria: vi.fn(async () => ({ ok: true as boolean, titulo: 'x', codigo: '', erro: '', aberta: null as string | null })),
  abrirConversaComRascunho: vi.fn(async () => true),
  abrirConversaPorTelefoneNaPagina: vi.fn(async () => true),
}));

import { iniciarCrm, type ControladorCrm } from '../src/content/crm';
import { abrirConversaDaListaPropria as abrirConversaComRascunho } from '../src/content/crm/acao-pendente';
import { ESTILO } from '../src/content/crm/estilo';
import { limparAvisos } from '../src/content/crm/ui';
import { contarAbas, selecionarDaAba, usaListaPropria } from '../src/shared/crm-abas';
import { CONFIG_PADRAO } from '../src/shared/crm-store';
import type { Conversa } from '../src/shared/crm-tipos';
import { montarListaPropria } from '../src/shared/lista-propria';
import { instalarChromeFalso } from './ajuda/chrome-falso';
import { contato, porId } from './ajuda/fabrica';
import { montarWhatsApp, nomesNaTela, type LinhaFalsa } from './ajuda/whatsapp-falso';

const AGORA = new Date('2026-10-21T15:00:00Z');
const ETIQ = { id: 'e-corretor', nome: 'CORRETOR DE SAL', cor: '#7b1fa2' };

const nomeDe = (i: number): string => `Corretor ${String(i).padStart(2, '0')}`;
function conversa(nome: string, extra: Partial<Conversa> = {}): Conversa {
  const chave = nome.toLowerCase();
  return { chave, nome, ultimaDeMim: false, naoLida: false, naoLidas: 0, grupo: false, arquivada: false, rotuloData: 'Ontem', dataMsg: '2026-10-20', hora: null, previa: `mensagem de ${nome}`, ass: 'a|0', desdeEm: 1, vistaEm: 1, ...extra };
}

/** 16 conversas guardadas: as 12 primeiras de contatos com a etiqueta; só 3 linhas existem no HTML (lista virtualizada). */
const CONVERSAS = Array.from({ length: 16 }, (_, i) => conversa(nomeDe(i)));
const CONTATOS = Array.from({ length: 12 }, (_, i) => contato(nomeDe(i), { etiquetas: [ETIQ.id] }));
const LINHAS_RENDERIZADAS: LinhaFalsa[] = [0, 1, 2].map((i) => ({ nome: nomeDe(i), data: 'Ontem', previa: `mensagem de ${nomeDe(i)}` }));

const CONFIG_ABA = { ...CONFIG_PADRAO, abasPersonalizadas: [{ id: 'cs', nome: 'CORRETORES DE SAL', etiquetas: [ETIQ.id], fases: [] }] };

let ctrl: ControladorCrm | null = null;

function preparar(config: Record<string, unknown> = {}, extra: Record<string, unknown> = {}): void {
  instalarChromeFalso({
    'vz.etiquetas': [ETIQ],
    'vz.contatos': porId(...CONTATOS),
    'vz.conversas': Object.fromEntries(CONVERSAS.map((c) => [c.chave, c])),
    'vz.config': { ...CONFIG_ABA, ...config },
    ...extra,
  });
  montarWhatsApp(LINHAS_RENDERIZADAS, null);
}
async function iniciar(): Promise<ControladorCrm> {
  ctrl = await iniciarCrm({ agora: () => AGORA, periodicoMs: 0 });
  ctrl.ciclo();
  return ctrl;
}
const sombra = (id: string): ShadowRoot => {
  const host = document.getElementById(id);
  if (!host?.shadowRoot) throw new Error(`host ${id} não encontrado`);
  return host.shadowRoot;
};
const aba = (rotulo: string): HTMLButtonElement => {
  const b = [...sombra('vita-zap-topo').querySelectorAll<HTMLButtonElement>('.taba')].find((x) => [...x.childNodes].some((n) => n.nodeType === 3 && n.textContent === rotulo));
  if (!b) throw new Error(`aba "${rotulo}" não encontrada`);
  return b;
};
const contador = (rotulo: string): number => Number(aba(rotulo).querySelector('.n')?.textContent);
const listaPropria = (): ShadowRoot | null => document.getElementById('vita-zap-lista')?.shadowRoot ?? null;

beforeEach(() => {
  limparAvisos();
  vi.mocked(abrirConversaComRascunho).mockClear();
  vi.mocked(abrirConversaComRascunho).mockResolvedValue({ ok: true, titulo: 'x', codigo: '', erro: '', aberta: null });
});
afterEach(async () => {
  await new Promise((r) => setTimeout(r, 40));
  ctrl?.parar();
  ctrl = null;
});

describe('aba personalizada por etiqueta: contador e lista batem (bug "12 e só 1 contato")', () => {
  it('o contador diz 12 e a lista própria mostra os 12, mesmo com só 3 linhas renderizadas pelo WhatsApp', async () => {
    preparar();
    await iniciar();
    expect(contador('CORRETORES DE SAL')).toBe(12);
    aba('CORRETORES DE SAL').click();
    expect(listaPropria()).not.toBeNull();
    const nomes = nomesNaTela();
    expect(nomes).toHaveLength(12);
    expect(new Set(nomes)).toEqual(new Set(CONTATOS.map((c) => c.nome)));
    // a lista do WhatsApp não foi mexida (nenhuma linha escondida): o bug era esconder linhas dela
    expect([...document.querySelectorAll<HTMLElement>('#lista [role="listitem"]')].every((el) => el.style.display !== 'none')).toBe(true);
    // cada linha traz nome, selo da etiqueta e a data da última conversa conhecida
    const primeira = listaPropria()!.querySelector('.lp-linha')!;
    expect(primeira.querySelector('.etiqueta-linha')?.textContent).toBe(ETIQ.nome);
    expect(primeira.querySelector('.lp-quando')?.textContent).toMatch(/há \d+ dias?|hoje/);
    // título e contagem no topo da lista
    expect(listaPropria()!.querySelector('.lp-titulo')?.textContent).toContain('CORRETORES DE SAL');
    expect(listaPropria()!.querySelector('.lp-titulo .n')?.textContent).toBe('12');
  });

  it('mesma função para contar e listar: selecionarDaAba, contarAbas e montarListaPropria concordam em qualquer configuração', () => {
    const indice = new Map(CONTATOS.map((c) => [c.nome, c]));
    const contatoDe = (c: Conversa) => indice.get(c.nome);
    for (const ocultarGrupos of [false, true]) {
      const config = { ...CONFIG_ABA, ocultarGrupos };
      const conversas = [...CONVERSAS, conversa('Corretor 03 Grupo', { grupo: true }), conversa('Corretor 04', { chave: 'x-arq', arquivada: true })];
      const orfao = contato('Sem Conversa', { etiquetas: [ETIQ.id] });
      const todosContatos = [...CONTATOS, orfao];
      const selecionadas = selecionarDaAba(conversas, contatoDe, config, 'p:cs', todosContatos);
      const lista = montarListaPropria({ conversas, contatoDe, contatos: todosContatos, config, filtro: { aba: 'todas', diasSemResposta: null, etiquetas: [], abaFiltro: [ETIQ.id] }, aba: 'p:cs', tituloDaAba: 'X', agora: AGORA, catalogo: [ETIQ] });
      expect(contarAbas(conversas, contatoDe, config, todosContatos)['p:cs']).toBe(selecionadas.length);
      expect(lista.itens.map((i) => i.chave).sort()).toEqual(selecionadas.map((c) => c.chave).sort());
      expect(lista.totalDaAba).toBe(selecionadas.length);
    }
  });

  it('contato etiquetado que a extensão nunca viu na lista (marcado a partir da busca) também entra no contador e na lista', async () => {
    const alcivan = contato('Alcivan Corretor', { etiquetas: [ETIQ.id], telefone: '5584988880001' });
    preparar({}, { 'vz.contatos': porId(...CONTATOS, alcivan) });
    await iniciar();
    expect(contador('CORRETORES DE SAL')).toBe(13); // 12 com conversa + o Alcivan, sem conversa guardada
    aba('CORRETORES DE SAL').click();
    expect(nomesNaTela()).toHaveLength(13);
    expect(nomesNaTela()).toContain('Alcivan Corretor');
    listaPropria()!.querySelector<HTMLButtonElement>('[data-chave^="contato:"]')!.click();
    await vi.waitFor(() => expect(abrirConversaComRascunho).toHaveBeenCalledTimes(1));
    expect(vi.mocked(abrirConversaComRascunho).mock.calls[0]).toEqual(['Alcivan Corretor', '5584988880001', false]);
  });

  it('clicar numa linha só ABRE a conversa (sem rascunho), pelo mecanismo existente', async () => {
    preparar();
    await iniciar();
    aba('CORRETORES DE SAL').click();
    const alvo = [...listaPropria()!.querySelectorAll<HTMLButtonElement>('.lp-linha')].find((b) => b.querySelector('.lp-nome')?.textContent === nomeDe(7))!;
    alvo.click();
    await vi.waitFor(() => expect(abrirConversaComRascunho).toHaveBeenCalledTimes(1));
    expect(vi.mocked(abrirConversaComRascunho).mock.calls[0][0]).toEqual(nomeDe(7));
    expect(listaPropria()!.querySelector('.lp-aviso')).toBeNull();
  });

  it('se a abertura falha, aviso claro dentro da lista (e o aviso some ao trocar de aba)', async () => {
    preparar();
    vi.mocked(abrirConversaComRascunho).mockResolvedValue({ ok: false, titulo: '', codigo: 'cabecalho', erro: 'x', aberta: 'Game Américas' } as never);
    await iniciar();
    aba('CORRETORES DE SAL').click();
    listaPropria()!.querySelector<HTMLButtonElement>('.lp-linha')!.click();
    await vi.waitFor(() => expect(listaPropria()!.querySelector('.lp-aviso')?.textContent).toContain('A conversa aberta é outra: Game Américas'));
    aba('Todas').click();
    expect(listaPropria()).toBeNull();
  });

  it('"Voltar para Todas" volta à lista do WhatsApp e desliga o chip de etiquetas', async () => {
    preparar({ filtroEtiquetas: [ETIQ.id] });
    const c = await iniciar();
    expect(listaPropria()).not.toBeNull(); // o chip de etiquetas também usa a lista própria
    [...listaPropria()!.querySelectorAll<HTMLButtonElement>('button')].find((b) => b.textContent === 'Voltar para Todas')!.click();
    expect(c.estado.dados.config.aba).toBe('todas');
    expect(c.estado.dados.config.filtroEtiquetas).toEqual([]);
    expect(listaPropria()).toBeNull();
    expect(nomesNaTela()).toHaveLength(3); // as 3 linhas do WhatsApp, sem filtro
  });

  it('com a busca do WhatsApp em uso, a lista própria sai da frente para os resultados aparecerem', async () => {
    preparar();
    await iniciar();
    aba('CORRETORES DE SAL').click();
    expect(listaPropria()).not.toBeNull();
    (document.querySelector('input[role="textbox"]') as HTMLInputElement).value = 'corr';
    ctrl!.ciclo();
    expect(listaPropria()).toBeNull();
  });

  it('muitos contatos: desenha em lotes e "Mostrar mais" traz o resto', async () => {
    const muitos = Array.from({ length: 450 }, (_, i) => conversa(`Cliente ${String(i).padStart(3, '0')}`));
    instalarChromeFalso({
      'vz.etiquetas': [ETIQ],
      'vz.contatos': porId(...muitos.map((c) => contato(c.nome, { etiquetas: [ETIQ.id] }))),
      'vz.conversas': Object.fromEntries(muitos.map((c) => [c.chave, c])),
      'vz.config': { ...CONFIG_ABA, aba: 'p:cs' },
    });
    montarWhatsApp(LINHAS_RENDERIZADAS, null);
    await iniciar();
    expect(contador('CORRETORES DE SAL')).toBe(450);
    expect(listaPropria()!.querySelectorAll('.lp-linha')).toHaveLength(200);
    listaPropria()!.querySelector<HTMLButtonElement>('.lp-mais')!.click();
    expect(listaPropria()!.querySelectorAll('.lp-linha')).toHaveLength(400);
    listaPropria()!.querySelector<HTMLButtonElement>('.lp-mais')!.click();
    expect(listaPropria()!.querySelectorAll('.lp-linha')).toHaveLength(450);
  });
});

describe('qual aba usa lista própria e qual filtra a lista nativa', () => {
  const cfg = (extra: Partial<typeof CONFIG_PADRAO> = {}) => ({ ...CONFIG_ABA, ...extra });
  it('fixas que só olham o estado da lista do WhatsApp continuam nativas; funil, personalizadas, Acompanhar e o chip de etiquetas usam a lista própria', () => {
    for (const id of ['todas', 'naoLidas', 'aguardando', 'precisa']) expect(usaListaPropria(cfg(), id), id).toBe(false);
    for (const id of ['acompanhar', 'fase:negociando', 'fase:novo', 'p:cs']) expect(usaListaPropria(cfg(), id), id).toBe(true);
    for (const id of ['todas', 'naoLidas', 'aguardando', 'precisa']) expect(usaListaPropria(cfg({ filtroEtiquetas: [ETIQ.id] }), id), `${id}+chip`).toBe(true);
  });

  it('aba de funil: a lista própria mostra quem está na fase (o contador é o mesmo número)', async () => {
    const comFase = CONVERSAS.slice(0, 5);
    instalarChromeFalso({
      'vz.etiquetas': [ETIQ],
      'vz.contatos': porId(...comFase.map((c) => contato(c.nome, { fase: 'negociando' }))),
      'vz.conversas': Object.fromEntries(CONVERSAS.map((c) => [c.chave, c])),
      'vz.config': { ...CONFIG_PADRAO, aba: 'fase:negociando' },
    });
    montarWhatsApp(LINHAS_RENDERIZADAS, null);
    await iniciar();
    expect(contador('Negociando')).toBe(5);
    expect(nomesNaTela()).toHaveLength(5);
    expect(listaPropria()!.querySelector('.fase-linha')?.textContent).toBe('Negociando');
  });

  it('aba fixa nativa (Precisa de resposta): continua filtrando as linhas da lista do WhatsApp, sem lista própria', async () => {
    preparar({ aba: 'precisa' });
    await iniciar();
    expect(listaPropria()).toBeNull();
  });
});

describe('selos da lista', () => {
  const seloDe = (el: Element): ShadowRoot | null => (el.querySelector('[data-vita-zap-linha]') as HTMLElement | null)?.shadowRoot ?? null;

  it('resultado de busca de contato que a extensão nunca viu na lista: o selo vem do contato (causa do "Alcivan sem selo")', async () => {
    const alcivan = contato('Alcivan Corretor', { etiquetas: [ETIQ.id] });
    instalarChromeFalso({ 'vz.etiquetas': [ETIQ], 'vz.contatos': porId(alcivan), 'vz.conversas': {}, 'vz.config': { ...CONFIG_PADRAO } });
    montarWhatsApp([{ nome: 'Alcivan Corretor', data: '', previa: '' }, { nome: 'Mateus Corretor', data: 'Ontem', previa: 'oi' }], null);
    (document.querySelector('input[role="textbox"]') as HTMLInputElement).value = 'CORRET'; // busca ativa: a leitura NÃO grava conversas
    await iniciar();
    const linha = document.querySelector('[data-nome="Alcivan Corretor"]')!;
    expect(Object.keys(ctrl!.estado.dados.conversas)).toHaveLength(0);
    expect(seloDe(linha)?.querySelector('[data-etiqueta-linha]')?.textContent).toBe(ETIQ.nome);
    // quem não tem etiqueta nem fase continua sem selo
    expect(seloDe(document.querySelector('[data-nome="Mateus Corretor"]')!)).toBeNull();
  });

  it('o selo aparece logo depois de marcar a etiqueta (mudança nos contatos redesenha em poucos instantes, sem esperar o ciclo de 30 s)', async () => {
    preparar({ aba: 'todas' }, { 'vz.contatos': porId(contato(nomeDe(0)), ...CONTATOS.slice(1)) });
    const c = await iniciar();
    const linha = document.querySelector(`[data-nome="${nomeDe(0)}"]`)!;
    expect(seloDe(linha)).toBeNull();
    await c.estado.fazer((r) => r.alternarEtiqueta({ nome: nomeDe(0) }, ETIQ.id));
    await vi.waitFor(() => expect(seloDe(linha)?.querySelector('[data-etiqueta-linha]')?.textContent).toBe(ETIQ.nome), { timeout: 1500 });
  });

  it('modo lateral: bolinhas de 8 px (não mais barras de 4 px) e com o nome no title', () => {
    expect(ESTILO).toMatch(/\.linha\.modo-lateral \.mini \{[^}]*width: 8px; height: 8px;[^}]*border-radius: 50%/);
    expect(ESTILO).not.toMatch(/\.linha\.modo-lateral[^}]*width: 4px/);
  });
});

describe('defeitos achados na auditoria 0.7.79', () => {
  it('painel Cliente: o campo de telefone já vem preenchido com o telefone lido da conversa, mesmo antes de o contato existir', async () => {
    instalarChromeFalso({ 'vz.config': { barraSuperior: false } });
    montarWhatsApp(LINHAS_RENDERIZADAS, nomeDe(1)); // o WhatsApp falso põe o telefone 5584999990000 no id das mensagens
    await iniciar();
    (sombra('vita-zap-cabecalho').querySelector('[title^="Cliente"]') as HTMLButtonElement).click();
    const campo = sombra('vita-zap-overlay').querySelector<HTMLInputElement>('input[aria-label="Telefone do contato"]');
    expect(campo?.value).toBe('+5584999990000');
  });
});
