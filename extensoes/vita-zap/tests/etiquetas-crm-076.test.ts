// @vitest-environment jsdom
//
// 0.7.76: várias etiquetas no contato, usando as etiquetas do CRM. Funções puras, catálogo com cache de 1 h, painel do cliente
// (marcação múltipla, sem lead = local, com lead = o mesmo procedimento do botão "Etiquetas" da faixa, falha -> pendente -> reenvio,
// oferta ao vincular), selo na lista, filtro da barra, Prévia e backup. HTML SINTÉTICO do WhatsApp e CRM falso; dados fictícios.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { iniciarCrm, type ControladorCrm } from '../src/content/crm';
import { seloDeEtiquetas } from '../src/content/crm/linha-extra';
import { limparAvisos } from '../src/content/crm/ui';
import { MAX_ETIQUETA, opcoesDeFiltro } from '../src/shared/crm-contatos';
import { exportarJson, lerImportacao, mesclarDados, substituirDados } from '../src/shared/crm-importacao';
import { dadosVazios, sanearDados } from '../src/shared/crm-store';
import type { Contato, Etiqueta } from '../src/shared/crm-tipos';
import {
  ehReservada,
  garantirEtiquetaDoCrm,
  idDoCrm,
  limparPendencia,
  MAX_NOME_ETIQUETA,
  nomesDasEtiquetas,
  paraLevarAoLead,
  registrarPendencia,
  resumoDeEtiquetas,
  sincronizarCatalogo,
  totalPendente,
  unirCatalogo,
} from '../src/shared/etiquetas-crm';
import { criarRepositorioCRM } from '../src/shared/repositorio-crm';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import { ServicoCrm, VALIDADE_CATALOGO_TAGS_MS } from '../src/shared/servico-crm';
import { instalarChromeFalso, type ChromeFalso } from './ajuda/chrome-falso';
import { BASE, criarArmazemMemoria, criarCrmFalso, EMAIL, SENHA, task, type CrmFalso } from './ajuda/crm-falso';
import { contato, gravadoPorNome, porId, contatoLegado } from './ajuda/fabrica';
import { montarWhatsApp, type LinhaFalsa } from './ajuda/whatsapp-falso';

const etq = (id: string, nome: string, cor = '#8e24aa', crmId?: number): Etiqueta => ({ id, nome, cor, ...(crmId ? { crmId } : {}) });
const crmTags = [
  { id: 1, name: 'Cliente Ativo', color: '#16a34a' },
  { id: 3, name: 'Quente', color: '#ef4444' },
  { id: 9, name: 'ativo', color: '#000000' },
  { id: 10, name: 'Email Confirmado', color: '#000000' },
];

// ── Funções puras ────────────────────────────────────────────────────────────

describe('catálogo único: locais + CRM', () => {
  it('lista as do CRM e as locais JUNTAS, sem as reservadas do CRM, em ordem alfabética, com a cor de cada uma', () => {
    const itens = unirCatalogo([etq('l1', 'Atacado', '#0288d1')], crmTags);
    expect(itens.map((i) => i.nome)).toEqual(['Atacado', 'Cliente Ativo', 'Quente']);
    expect(itens.find((i) => i.nome === 'Quente')).toMatchObject({ cor: '#ef4444', doCrm: true, crmId: 3, chave: 'crm:3' });
    expect(itens.find((i) => i.nome === 'Atacado')).toMatchObject({ doCrm: false, localId: 'l1' });
    expect(ehReservada('ATIVO')).toBe(true);
    expect(ehReservada('Quente')).toBe(false);
  });

  it('a local que espelha uma do CRM aparece UMA vez: por id (mesmo renomeada no CRM) e por nome', () => {
    const porId = unirCatalogo([etq('l1', 'Quente antigo', '#111111', 3)], crmTags);
    expect(porId.filter((i) => i.crmId === 3)).toHaveLength(1);
    expect(porId.find((i) => i.crmId === 3)).toMatchObject({ nome: 'Quente', localId: 'l1', cor: '#ef4444' }); // nome e cor atuais do CRM
    const porNome = unirCatalogo([etq('l2', 'quente')], crmTags);
    expect(porNome.filter((i) => i.nome.toLowerCase() === 'quente')).toHaveLength(1);
    expect(porNome.find((i) => i.nome === 'Quente')?.localId).toBe('l2');
  });

  it('sincronizarCatalogo: renomeou no CRM, vale o nome novo (casa por id); sem id, adota o id pelo nome; nome repetido não renomeia', () => {
    const d = dadosVazios();
    d.etiquetas = [etq('l1', 'Quente antigo', '#111111', 3), etq('l2', 'cliente ativo'), etq('l3', 'Quente')];
    expect(sincronizarCatalogo(d, crmTags)).toBe(true);
    expect(d.etiquetas.find((e) => e.id === 'l1')?.nome).toBe('Quente antigo'); // "Quente" já existe como l3: não vira duplicado
    expect(d.etiquetas.find((e) => e.id === 'l2')?.crmId).toBe(1); // adotou o id do CRM
    expect(d.etiquetas.find((e) => e.id === 'l3')?.crmId).toBeUndefined(); // o id 3 já era de l1
    const d2 = dadosVazios();
    d2.etiquetas = [etq('l1', 'Quente antigo', '#111111', 3)];
    sincronizarCatalogo(d2, crmTags);
    expect(d2.etiquetas[0]).toMatchObject({ nome: 'Quente', cor: '#ef4444', crmId: 3 });
    expect(sincronizarCatalogo(d2, crmTags)).toBe(false); // nada mudou na segunda vez
  });

  it('id falso do cache local (0 ou negativo) nunca casa; garantirEtiquetaDoCrm acha por id, depois por nome, e só então cria', () => {
    expect(idDoCrm(3)).toBe(3);
    expect(idDoCrm(0)).toBeNull();
    expect(idDoCrm(-4)).toBeNull();
    expect(idDoCrm('3')).toBeNull();
    const d = dadosVazios();
    const criada = garantirEtiquetaDoCrm(d, { id: 3, name: 'Quente', color: '#ef4444' });
    expect(criada).toMatchObject({ nome: 'Quente', cor: '#ef4444', crmId: 3 });
    expect(garantirEtiquetaDoCrm(d, { id: 3, name: 'Quente (novo nome)', color: '#ef4444' }).id).toBe(criada.id);
    d.etiquetas.push(etq('x', 'Atacado'));
    expect(garantirEtiquetaDoCrm(d, { id: 7, name: 'ATACADO', color: '#0288d1' })).toMatchObject({ id: 'x', crmId: 7 });
    expect(d.etiquetas).toHaveLength(2);
  });

  it('o limite de nome é o mesmo das etiquetas locais', () => {
    expect(MAX_NOME_ETIQUETA).toBe(MAX_ETIQUETA);
  });
});

describe('levar ao lead e pendência', () => {
  it('paraLevarAoLead: só o que o lead ainda não tem, sem as reservadas e sem repetir', () => {
    expect(paraLevarAoLead(['Quente', 'atacado', 'ativo', 'Quente'], ['QUENTE'])).toEqual(['atacado']);
    expect(paraLevarAoLead([], ['x'])).toEqual([]);
  });

  it('registrarPendencia: marcar depois de desmarcar troca o desejo; limparPendencia tira o que chegou; vazio some', () => {
    let p = registrarPendencia(undefined, 'Quente', true);
    expect(p).toEqual({ adicionar: ['Quente'], remover: [] });
    p = registrarPendencia(p, 'Atacado', false);
    expect(p).toEqual({ adicionar: ['Quente'], remover: ['Atacado'] });
    p = registrarPendencia(p, 'quente', false);
    expect(p).toEqual({ adicionar: [], remover: ['Atacado', 'quente'] });
    expect(totalPendente(p)).toBe(2);
    expect(limparPendencia(p, ['Atacado', 'Quente'])).toBeUndefined();
    expect(limparPendencia(undefined, ['x'])).toBeUndefined();
  });

  it('nomesDasEtiquetas e resumoDeEtiquetas (até 2 + N)', () => {
    const cat = [etq('a', 'A'), etq('b', 'B'), etq('c', 'C'), etq('ativo', 'ativo')];
    const c = { etiquetas: ['a', 'b', 'c', 'ativo', 'sumiu'] };
    expect(nomesDasEtiquetas(c, cat)).toEqual(['A', 'B', 'C']);
    expect(resumoDeEtiquetas(c, cat, 2)).toMatchObject({ etiquetas: [{ nome: 'A' }, { nome: 'B' }], mais: 2 });
    expect(seloDeEtiquetas(c, cat)).toMatchObject({ maisEtiquetas: 2 });
    expect(seloDeEtiquetas({ etiquetas: [] }, cat)).toEqual({});
  });

  it('filtro da barra: as do CRM entram junto com as locais (a espelhada uma vez; a que ninguém tem ainda vem marcada como "sem contatos")', () => {
    const d = dadosVazios();
    d.etiquetas = [etq('l1', 'Quente antigo', '#111111', 3), etq('l2', 'Atacado')];
    const o = opcoesDeFiltro(d, '', crmTags).filter((x) => x.tipo === 'etiqueta');
    expect(o.map((x) => x.rotulo)).toEqual(['Atacado', 'Cliente Ativo', 'Quente']);
    expect(o.find((x) => x.rotulo === 'Quente')).toMatchObject({ id: 'l1', doCrm: true });
    expect(o.find((x) => x.rotulo === 'Cliente Ativo')).toMatchObject({ id: 'crm:1', semContatos: true });
    expect(opcoesDeFiltro(d, 'quen', crmTags).filter((x) => x.tipo === 'etiqueta').map((x) => x.rotulo)).toEqual(['Quente']);
    expect(opcoesDeFiltro(d, '').filter((x) => x.tipo === 'etiqueta').map((x) => x.rotulo)).toEqual(['Atacado', 'Quente antigo'].sort()); // sem catálogo do CRM: como antes
  });
});

describe('backup (JSON do CRM): ida e volta', () => {
  it('etiquetas com id do CRM e a pendência do contato vão e voltam; backup antigo (sem os campos) continua valendo', () => {
    const d = dadosVazios();
    d.etiquetas = [etq('l1', 'Quente', '#ef4444', 3), etq('l2', 'Atacado')];
    d.contatos = porId(contato('Ana', { etiquetas: ['l1', 'l2'], etiquetasPendentes: { adicionar: ['Quente'], remover: ['Antiga'] } }));
    const lido = lerImportacao(exportarJson(d, new Date('2026-12-02T12:00:00Z')));
    expect(lido.ok).toBe(true);
    if (!lido.ok) return;
    expect(lido.dados.etiquetas).toEqual([{ ...etq('l1', 'Quente', '#ef4444', 3), grupo: 'cliente' }, { ...etq('l2', 'Atacado'), grupo: 'outras' }]); // 0.7.83: cada etiqueta leva a aba
    const ana = Object.values(lido.dados.contatos ?? {})[0] as Contato;
    expect(ana.etiquetas).toEqual(['l1', 'l2']);
    expect(ana.etiquetasPendentes).toEqual({ adicionar: ['Quente'], remover: ['Antiga'] });
    // mesclar e substituir mantêm os campos
    const dest = dadosVazios();
    expect(Object.values(mesclarDados(dest, lido.dados).contatos)[0].etiquetasPendentes).toEqual({ adicionar: ['Quente'], remover: ['Antiga'] });
    expect(substituirDados(dest, lido.dados).etiquetas.find((e) => e.id === 'l1')?.crmId).toBe(3);
    // arquivo antigo: sem crmId e sem pendência
    const antigo = JSON.parse(exportarJson(d));
    for (const e of antigo.etiquetas) delete e.crmId;
    for (const c of Object.values(antigo.contatos) as Contato[]) delete c.etiquetasPendentes;
    const velho = lerImportacao(JSON.stringify(antigo));
    expect(velho.ok).toBe(true);
    if (!velho.ok) return;
    expect(velho.dados.etiquetas?.every((e) => e.crmId === undefined)).toBe(true);
    expect((Object.values(velho.dados.contatos ?? {})[0] as Contato).etiquetasPendentes).toBeUndefined();
  });

  it('dado malformado é descartado sem derrubar: crmId inválido, pendência vazia ou com lixo', () => {
    const s = sanearDados({
      etiquetas: [{ id: 'a', nome: 'A', cor: '#112233', crmId: -3 }, { id: 'b', nome: 'B', cor: '#112233', crmId: 'x' }],
      contatos: { c: { id: 'c', nome: 'C', etiquetas: [], notas: [], aliases: [], etiquetasPendentes: { adicionar: [3, '', 'Ok'], remover: 'lixo' } }, d: { id: 'd', nome: 'D', etiquetas: [], notas: [], aliases: [], etiquetasPendentes: { adicionar: [], remover: [] } } },
    });
    expect(s.etiquetas?.every((e) => e.crmId === undefined)).toBe(true);
    expect(s.contatos?.c.etiquetasPendentes).toEqual({ adicionar: ['Ok'], remover: [] });
    expect(s.contatos?.d.etiquetasPendentes).toBeUndefined();
  });

  it('juntar o contato do arquivo com o existente junta as pendências (o que já devia ir continua indo)', () => {
    const atual = dadosVazios();
    atual.contatos = porId(contato('Ana', { etiquetasPendentes: { adicionar: ['A'], remover: [] } }));
    const arquivo = dadosVazios();
    arquivo.contatos = porId(contato('Ana', { id: 'id-outro', etiquetasPendentes: { adicionar: ['B'], remover: ['A'] } }));
    const lido = lerImportacao(exportarJson(arquivo));
    expect(lido.ok).toBe(true);
    if (!lido.ok) return;
    const junto = Object.values(mesclarDados(atual, lido.dados).contatos);
    expect(junto).toHaveLength(1);
    expect(junto[0].etiquetasPendentes).toEqual({ adicionar: ['A', 'B'], remover: [] });
  });
});

// ── Catálogo no serviço: cache de 1 hora ─────────────────────────────────────

describe('catálogo do CRM (tags.list): 1 hora em cache; sem login, o último guardado', () => {
  let crm: CrmFalso;
  let agora = Date.UTC(2026, 11, 2, 15, 0);
  let servico: ServicoCrm;
  beforeEach(() => {
    agora = Date.UTC(2026, 11, 2, 15, 0);
    crm = criarCrmFalso([], () => agora);
    servico = new ServicoCrm(criarArmazemMemoria(), crm.transporte, () => agora);
  });

  it('sem login: nenhuma chamada e catálogo vazio', async () => {
    expect(await servico.catalogoTags()).toEqual({ ok: true, tags: [] });
    expect(crm.chamadas('tags.list')).toHaveLength(0);
  });

  it('com login: 1 consulta; dentro de 1 h usa o guardado; passou 1 h consulta de novo; `forcar` consulta sempre', async () => {
    await servico.definirUrl(BASE);
    await servico.entrar(EMAIL, SENHA);
    const a = await servico.catalogoTags();
    expect(a.ok && a.tags.map((t) => t.name)).toContain('Quente');
    expect(crm.chamadas('tags.list')).toHaveLength(1);
    agora += VALIDADE_CATALOGO_TAGS_MS - 60_000;
    await servico.catalogoTags();
    expect(crm.chamadas('tags.list')).toHaveLength(1);
    agora += 120_000;
    await servico.catalogoTags();
    expect(crm.chamadas('tags.list')).toHaveLength(2);
    await servico.catalogoTags({ forcar: true });
    expect(crm.chamadas('tags.list')).toHaveLength(3);
  });

  it('CRM fora do ar com catálogo guardado: devolve o último guardado', async () => {
    await servico.definirUrl(BASE);
    await servico.entrar(EMAIL, SENHA);
    await servico.catalogoTags();
    agora += VALIDADE_CATALOGO_TAGS_MS + 1;
    crm.semRede = true;
    const r = await servico.catalogoTags();
    expect(r.ok && r.tags.length).toBeGreaterThan(0);
  });
});

// ── Painel do cliente (HTML sintético do WhatsApp + CRM falso) ───────────────

const AGORA = new Date('2026-12-02T15:00:00Z');
const LINHAS: LinhaFalsa[] = [
  { nome: 'Ana Souza Cliente', data: '11:40', previa: 'Quanto fica?' },
  { nome: 'Bruno Lima', data: '10:20', previa: 'Bom dia' },
];

let ctrl: ControladorCrm | null = null;
let chrome: ChromeFalso;
let crmFalso: CrmFalso;
let servico: ServicoCrm;
let repo: ReturnType<typeof criarRepositorioCRM>;

const sombra = (id: string): ShadowRoot => {
  const host = document.getElementById(id);
  if (!host?.shadowRoot) throw new Error(`host ${id} não encontrado`);
  return host.shadowRoot;
};
const popover = () => sombra('vita-zap-overlay');
const abrirPainelCliente = () => (sombra('vita-zap-cabecalho').querySelector('[title^="Cliente"]') as HTMLButtonElement).click();
const caixa = (nome: string): HTMLInputElement => popover().querySelector(`[data-etiqueta="${nome}"] input[type="checkbox"]`) as HTMLInputElement;
const marcada = (nome: string): boolean => caixa(nome).hasAttribute('checked');
const chips = (): string[] => [...popover().querySelectorAll('[data-chip-etiqueta]')].map((c) => c.getAttribute('data-chip-etiqueta') ?? '');
const ana = () => gravadoPorNome(chrome, 'Ana Souza Cliente');
const etiquetasLocais = () => (chrome.dados.get('vz.etiquetas') ?? []) as Etiqueta[];
const textoPopover = () => popover().textContent ?? '';
const abaDe = (id: string): void => (popover().querySelector(`[data-aba-etiqueta="${id}"]`) as HTMLButtonElement).click();
const botaoTexto = (t: string): HTMLButtonElement => {
  const b = [...popover().querySelectorAll<HTMLButtonElement>('button')].find((x) => x.textContent?.trim() === t);
  if (!b) throw new Error(`botão "${t}" não encontrado`);
  return b;
};

async function iniciar(logar: boolean, inicial: Record<string, unknown> = {}): Promise<void> {
  chrome = instalarChromeFalso({ 'vz.config': { barraSuperior: false }, 'vz.contatos': porId(contatoLegado()), ...inicial });
  crmFalso = criarCrmFalso([task({ id: 1, title: 'Padaria da Ana', phone: '84999990000', tags: ['Cliente Ativo'] })], () => AGORA.getTime());
  const local = new RepositorioLocal();
  servico = new ServicoCrm(local, crmFalso.transporte);
  repo = criarRepositorioCRM(local, servico);
  montarWhatsApp(LINHAS, 'Ana Souza Cliente');
  if (logar) {
    await servico.definirUrl(BASE);
    expect((await servico.entrar(EMAIL, SENHA)).ok).toBe(true);
  }
  ctrl = await iniciarCrm({ agora: () => AGORA, periodicoMs: 0, repositorio: repo });
}

beforeEach(() => limparAvisos());
afterEach(() => {
  ctrl?.parar();
  ctrl = null;
});

describe('painel do cliente: etiquetas do CRM e locais, com marcação múltipla', () => {
  it('o catálogo do CRM só é buscado ao ABRIR o painel; lista as do CRM com cor, sem as reservadas, junto com as locais', async () => {
    await iniciar(true, { 'vz.etiquetas': [etq('l1', 'Atacado', '#0288d1')] });
    expect(crmFalso.chamadas('tags.list')).toHaveLength(0);
    abrirPainelCliente();
    await vi.waitFor(() => expect(caixa('Quente')).not.toBeNull());
    expect(crmFalso.chamadas('tags.list')).toHaveLength(1);
    expect(caixa('Reativar')).not.toBeNull();
    abaDe('outras'); // 0.7.83: a interna mora na aba "Outras"
    expect(caixa('Atacado')).not.toBeNull();
    abaDe('cliente');
    expect(popover().querySelector('[data-etiqueta="ativo"]')).toBeNull();
    expect(popover().querySelector('[data-etiqueta="Quente"] .eti-cor')?.getAttribute('style')).toContain('#ef4444');
    // fechar e abrir de novo dentro de 1 h: usa o guardado
    abrirPainelCliente();
    abrirPainelCliente();
    await vi.waitFor(() => expect(caixa('Quente')).not.toBeNull());
    expect(crmFalso.chamadas('tags.list')).toHaveLength(1);
  });

  it('busca por parte do nome e marcação MÚLTIPLA: as marcadas viram chips no topo do painel', async () => {
    await iniciar(true);
    abrirPainelCliente();
    await vi.waitFor(() => expect(caixa('Quente')).not.toBeNull());
    const busca = popover().querySelector('input[aria-label="Buscar etiquetas"]') as HTMLInputElement;
    busca.value = 'quen';
    busca.dispatchEvent(new Event('input'));
    expect(popover().querySelector('[data-etiqueta="Reativar"]')).toBeNull();
    expect(caixa('Quente')).not.toBeNull();
    (popover().querySelector('input[aria-label="Buscar etiquetas"]') as HTMLInputElement).value = '';
    (popover().querySelector('input[aria-label="Buscar etiquetas"]') as HTMLInputElement).dispatchEvent(new Event('input'));
    caixa('Quente').click();
    // 0.7.90: "Cliente Ativo" já estava no lead e no catálogo do CRM: o alinhamento a trouxe para o contato.
    await vi.waitFor(() => expect(chips().sort()).toEqual(['Cliente Ativo', 'Quente']));
    caixa('Reativar').click();
    await vi.waitFor(() => expect(chips().sort()).toEqual(['Cliente Ativo', 'Quente', 'Reativar']));
    const locais = etiquetasLocais();
    expect(locais.find((e) => e.nome === 'Quente')).toMatchObject({ crmId: 3, cor: '#ef4444' });
    expect(ana()?.etiquetas.sort()).toEqual(locais.map((e) => e.id).sort());
    expect(marcada('Quente') && marcada('Reativar')).toBe(true);
    caixa('Quente').click();
    await vi.waitFor(() => expect(chips().sort()).toEqual(['Cliente Ativo', 'Reativar']));
  });

  it('SEM lead vinculado: fica no contato local e NADA é mandado ao CRM', async () => {
    await iniciar(true);
    crmFalso.tasks.length = 0; // nenhum lead para este telefone
    abrirPainelCliente();
    await vi.waitFor(() => expect(caixa('Quente')).not.toBeNull());
    caixa('Quente').click();
    await vi.waitFor(() => expect(chips()).toEqual(['Quente']));
    expect(crmFalso.chamadas('tasks.update')).toHaveLength(0);
    expect(textoPopover()).toContain('fica só neste computador');
    expect(ana()?.etiquetasPendentes).toBeUndefined();
  });

  it('sem login: usa o último catálogo guardado (nenhuma chamada) e marca só local', async () => {
    await iniciar(false);
    abrirPainelCliente();
    await new Promise((r) => setTimeout(r, 60));
    expect(crmFalso.requisicoes).toHaveLength(0);
    abaDe('corretor'); // aba de etiquetas internas
    botaoTexto('Nova').click();
    (popover().querySelector('input[aria-label="Nome da nova etiqueta"]') as HTMLInputElement).value = 'Só local';
    botaoTexto('Criar e aplicar').click();
    await vi.waitFor(() => expect(chips()).toEqual(['Só local']));
    expect(crmFalso.requisicoes).toHaveLength(0);
  });

  it('COM lead vinculado: marcar e desmarcar chama o MESMO procedimento do botão Etiquetas da faixa (tasks.update com tags), 1 vez por ação', async () => {
    await iniciar(true);
    await vi.waitFor(() => expect(crmFalso.chamadas('tasks.findForWhatsapp')).toHaveLength(1)); // a faixa já achou o lead
    const espiao = vi.spyOn(servico, 'alterarEtiquetas');
    abrirPainelCliente();
    await vi.waitFor(() => expect(caixa('Quente')).not.toBeNull());
    await vi.waitFor(() => expect(textoPopover()).toContain('também muda as etiquetas do lead'));
    expect(crmFalso.chamadas('tasks.findForWhatsapp')).toHaveLength(1); // o painel reaproveitou o lead em cache
    caixa('Quente').click();
    await vi.waitFor(() => expect(crmFalso.tasks[0].tags).toContain('Quente'));
    expect(espiao).toHaveBeenCalledTimes(1);
    expect(espiao.mock.calls[0][1]).toEqual({ adicionar: ['Quente'], remover: [] });
    expect(crmFalso.chamadas('tasks.update')).toHaveLength(1);
    expect(crmFalso.tasks[0].tags).toEqual(['Cliente Ativo', 'Quente']); // as que já existiam ficam
    caixa('Quente').click();
    await vi.waitFor(() => expect(crmFalso.tasks[0].tags).not.toContain('Quente'));
    expect(crmFalso.chamadas('tasks.update')).toHaveLength(2);
    await vi.waitFor(() => expect(ana()?.etiquetasPendentes).toBeUndefined());
  });

  it('falha ao mandar ao lead: o contato fica marcado, aparece "pendente de envio"; na PRÓXIMA ação tudo vai numa chamada só e some a pendência', async () => {
    await iniciar(true);
    abrirPainelCliente();
    await vi.waitFor(() => expect(caixa('Quente')).not.toBeNull());
    await vi.waitFor(() => expect(textoPopover()).toContain('também muda as etiquetas do lead'));
    crmFalso.forcarStatus = 500;
    caixa('Quente').click();
    await vi.waitFor(() => expect(textoPopover()).toContain('Pendente de envio ao CRM: 1 etiqueta'));
    expect(chips().sort()).toEqual(['Cliente Ativo', 'Quente']); // continua marcada aqui (e a do lead, trazida pelo alinhamento da 0.7.90)
    expect(ana()?.etiquetasPendentes).toEqual({ adicionar: ['Quente'], remover: [] });
    expect(crmFalso.tasks[0].tags).toEqual(['Cliente Ativo']);
    crmFalso.forcarStatus = null;
    const antes = crmFalso.chamadas('tasks.update').length;
    caixa('Reativar').click(); // próxima ação do usuário
    await vi.waitFor(() => expect(crmFalso.tasks[0].tags.sort()).toEqual(['Cliente Ativo', 'Quente', 'Reativar']));
    expect(crmFalso.chamadas('tasks.update').length - antes).toBe(1); // as duas foram juntas
    await vi.waitFor(() => expect(ana()?.etiquetasPendentes).toBeUndefined());
    expect(textoPopover()).not.toContain('Pendente de envio');
  });

  it('o botão "Mandar agora" reenvia a pendência sem outra marcação', async () => {
    await iniciar(true);
    abrirPainelCliente();
    await vi.waitFor(() => expect(textoPopover()).toContain('também muda as etiquetas do lead'));
    crmFalso.forcarStatus = 500;
    caixa('Quente').click();
    await vi.waitFor(() => expect(textoPopover()).toContain('Pendente de envio'));
    crmFalso.forcarStatus = null;
    botaoTexto('Mandar agora').click();
    await vi.waitFor(() => expect(crmFalso.tasks[0].tags).toContain('Quente'));
    await vi.waitFor(() => expect(textoPopover()).not.toContain('Pendente de envio'));
  });

  it('a pendência guardada de uma sessão anterior é reenviada ao abrir o painel (ação do usuário), sem timer', async () => {
    const c = contato('Ana Souza Cliente', { telefone: '5584999990000', etiquetas: ['l1'], etiquetasPendentes: { adicionar: ['Atacado'], remover: [] } });
    await iniciar(true, { 'vz.etiquetas': [etq('l1', 'Atacado', '#0288d1')], 'vz.contatos': porId(c) });
    expect(crmFalso.chamadas('tasks.update')).toHaveLength(0); // nada sozinho ao abrir a conversa
    abrirPainelCliente();
    await vi.waitFor(() => expect(crmFalso.tasks[0].tags).toContain('Atacado'));
    await vi.waitFor(() => expect(ana()?.etiquetasPendentes).toBeUndefined());
  });

  it('oferta ao vincular: "Levar a etiqueta deste contato para o lead do CRM?" com 1 clique; "Agora não" dispensa', async () => {
    const c = contato('Ana Souza Cliente', { telefone: '5584999990000', etiquetas: ['l1', 'l2'] });
    await iniciar(true, { 'vz.etiquetas': [etq('l1', 'Atacado', '#0288d1'), etq('l2', 'Região Sul')], 'vz.contatos': porId(c) });
    abrirPainelCliente();
    await vi.waitFor(() => expect(textoPopover()).toContain('Levar as 2 etiquetas deste contato para o lead do CRM?'));
    expect(crmFalso.chamadas('tasks.update')).toHaveLength(0); // só oferece
    botaoTexto('Levar para o lead').click();
    await vi.waitFor(() => expect(crmFalso.tasks[0].tags.sort()).toEqual(['Atacado', 'Cliente Ativo', 'Região Sul']));
    expect(crmFalso.chamadas('tasks.update')).toHaveLength(1);
    await vi.waitFor(() => expect(textoPopover()).not.toContain('Levar as'));
  });

  it('a oferta só existe quando há lead: sem login nenhuma oferta; "Agora não" some com ela', async () => {
    const c = contato('Ana Souza Cliente', { telefone: '5584999990000', etiquetas: ['l1'] });
    await iniciar(false, { 'vz.etiquetas': [etq('l1', 'Atacado', '#0288d1')], 'vz.contatos': porId(c) });
    abrirPainelCliente();
    await new Promise((r) => setTimeout(r, 60));
    expect(textoPopover()).not.toContain('Levar a');
    ctrl?.parar();
    document.body.innerHTML = '';
    await iniciar(true, { 'vz.etiquetas': [etq('l1', 'Atacado', '#0288d1')], 'vz.contatos': porId(c) });
    abrirPainelCliente();
    await vi.waitFor(() => expect(textoPopover()).toContain('Levar a etiqueta deste contato para o lead do CRM?'));
    botaoTexto('Agora não').click();
    expect(textoPopover()).not.toContain('Levar a etiqueta');
  });

  it('etiqueta do CRM renomeada: a local com o id do CRM ganha o nome novo e continua uma só', async () => {
    const c = contato('Ana Souza Cliente', { telefone: '5584999990000', etiquetas: ['l1'] });
    await iniciar(true, { 'vz.etiquetas': [etq('l1', 'Quente (antigo)', '#111111', 3)], 'vz.contatos': porId(c) });
    abrirPainelCliente();
    await vi.waitFor(() => expect(etiquetasLocais().find((e) => e.id === 'l1')?.nome).toBe('Quente'));
    expect(etiquetasLocais().filter((e) => e.nome === 'Quente')).toHaveLength(1); // continua uma só (a "Cliente Ativo" do lead veio do alinhamento da 0.7.90)
    expect(ana()?.etiquetas).toContain('l1');
    await vi.waitFor(() => expect(chips().sort()).toEqual(['Cliente Ativo', 'Quente']));
  });
});

// ── Selo na lista, filtro da barra ───────────────────────────────────────────

describe('etiquetas na lista de conversas e no filtro da barra', () => {
  const hostDaLinha = (nome: string): Element | null => (document.querySelector(`#lista [data-nome="${nome}"]`) as HTMLElement).querySelector('[data-vita-zap-linha]');

  it('selo da linha: até 2 etiquetas + "+N", junto com o selo da fase', async () => {
    const c = contato('Ana Souza Cliente', { etiquetas: ['l1', 'l2', 'l3', 'l4'], fase: 'negociando' });
    chrome = instalarChromeFalso({
      'vz.config': { barraSuperior: false },
      'vz.etiquetas': [etq('l1', 'Quente', '#c62828'), etq('l2', 'Atacado', '#0288d1'), etq('l3', 'Sul'), etq('l4', 'Fiel')],
      'vz.contatos': porId(c),
    });
    montarWhatsApp(LINHAS, null);
    ctrl = await iniciarCrm({ agora: () => AGORA, periodicoMs: 0 });
    const raiz = hostDaLinha('Ana Souza Cliente')?.shadowRoot;
    expect(raiz).toBeTruthy();
    expect([...(raiz?.querySelectorAll('[data-etiqueta-linha]') ?? [])].map((e) => e.getAttribute('data-etiqueta-linha'))).toEqual(['Quente', 'Atacado']);
    expect(raiz?.querySelector('[data-etiqueta-mais]')?.textContent).toBe('+2');
    expect(raiz?.querySelector('.fase-linha')?.textContent).toBe('Negociando');
    expect(hostDaLinha('Bruno Lima')).toBeNull(); // quem não tem nada não ganha selo
  });

  it('contato só com 1 etiqueta (sem fase): selo com a etiqueta e sem "+N"', async () => {
    const c = contato('Ana Souza Cliente', { etiquetas: ['l1'] });
    chrome = instalarChromeFalso({ 'vz.config': { barraSuperior: false }, 'vz.etiquetas': [etq('l1', 'Quente', '#c62828')], 'vz.contatos': porId(c) });
    montarWhatsApp(LINHAS, null);
    ctrl = await iniciarCrm({ agora: () => AGORA, periodicoMs: 0 });
    const raiz = hostDaLinha('Ana Souza Cliente')?.shadowRoot;
    expect(raiz?.querySelector('[data-etiqueta-linha]')?.textContent).toBe('Quente');
    expect(raiz?.querySelector('[data-etiqueta-mais]')).toBeNull();
  });

  it('filtro "Etiquetas" da barra: múltipla escolha incluindo as do CRM (quem ainda não tem contatos vem marcada)', async () => {
    await iniciar(true, { 'vz.etiquetas': [etq('l1', 'Atacado', '#0288d1'), etq('l2', 'Quente (antigo)', '#111111', 3)] });
    const chip = [...sombra('vita-zap-barra').querySelectorAll<HTMLButtonElement>('.chip')].find((b) => b.textContent?.startsWith('Etiquetas')) as HTMLButtonElement;
    chip.click();
    await vi.waitFor(() => expect(textoPopover()).toContain('Cliente Ativo'));
    const rotulos = [...popover().querySelectorAll<HTMLButtonElement>('button.tag')].map((b) => b.textContent?.trim());
    expect(rotulos).toEqual(expect.arrayContaining(['Atacado', 'Quente', 'Cliente Ativo', 'Reativar']));
    expect(rotulos.filter((r) => r === 'Quente')).toHaveLength(1); // a local espelhada e a do CRM são uma só
    expect(popover().querySelector('button[title^="Etiqueta do CRM (nenhum contato"]')).not.toBeNull();
  });
});
