// @vitest-environment jsdom
//
// 0.7.80: "Nova campanha por etiqueta" (aba 3. Envio). A lista vem dos contatos ANOTADOS com as etiquetas (mesmo os que a varredura nunca viu); nome, região, data e
// "só conversa minha" não valem; a Prévia normal não muda; todas as travas continuam (não enviar mais, campanha recente, grupo e possível grupo, agendamento).
// Dados fictícios.

import 'fake-indexeddb/auto';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { abrirBanco } from '../src/shared/banco';
import { contatosDaCampanhaPorEtiqueta, descreverModoEtiqueta, filtrosDaCampanhaPorEtiqueta, MODO_ETIQUETA_VAZIO, nomeDaCampanhaPorEtiqueta, type ModoEtiqueta } from '../src/shared/campanha-etiqueta';
import type { ContatoVarrido } from '../src/shared/contatos';
import { dadosVazios } from '../src/shared/crm-store';
import { FILTROS_PADRAO, aplicarFiltros, type ContextoFiltro } from '../src/shared/filtros';
import { chaveContato } from '../src/shared/nomes';
import type { DadosLocais } from '../src/sidepanel/App';
import { PreviaComCampanhaPorEtiqueta } from '../src/sidepanel/CampanhaPorEtiqueta';
import type { CrmPainel } from '../src/sidepanel/crm';
import { instalarChromeFalso } from './ajuda/chrome-falso';
import { contato, porId } from './ajuda/fabrica';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const AGORA = new Date('2026-12-03T15:00:00Z');
const v = (nome: string, p: Partial<ContatoVarrido> = {}): ContatoVarrido => ({ chave: chaveContato(nome), nome, rotuloData: '10/11/2026', ultimaConversa: '2026-11-10', revisarData: null, soNumero: false, pareceGrupo: false, temConversa: true, ultimaDeMim: true, duplicado: false, varridoEm: '2026-12-01T12:00:00.000Z', ...p });
const ctx = (extra: Partial<ContextoFiltro> = {}): ContextoFiltro => ({ agora: AGORA, naoEnviar: new Set(), ultimoEnvioPorChave: new Map(), ...extra });
const modoQuente: ModoEtiqueta = { ...MODO_ETIQUETA_VAZIO, etiquetas: ['q'], nomes: ['Quente'], modo: 'qualquer' };

function crmComEtiquetas() {
  const d = dadosVazios();
  d.etiquetas = [
    { id: 'q', nome: 'Quente', cor: '#ef4444', crmId: 3 },
    { id: 'f', nome: 'Frio', cor: '#0288d1' },
    { id: 'p', nome: 'Padaria', cor: '#00a884' },
  ];
  return d;
}

describe('filtros e lista da campanha por etiqueta (puro)', () => {
  it('limpa nome, região, data e "só conversa minha" SEM mexer no objeto da Prévia normal; mantém o resto', () => {
    const normal = { ...FILTROS_PADRAO, contem: ['CLIENTE'], naoContem: ['PESSOAL'], regiao: ['PR'], ultimaConversaAntesDe: '2026-10-01', ultimaConversaDepoisDe: '2026-09-01', soComMensagemMinha: true, excluirContatadosHaDias: 30, fases: ['novo' as const], diasSemConversaDe: 10 };
    const copia = JSON.stringify(normal);
    const f = filtrosDaCampanhaPorEtiqueta(normal, { ...modoQuente, modo: 'todas', naoTem: ['Frio'] });
    expect(JSON.stringify(normal)).toBe(copia);
    expect(f).toMatchObject({ contem: [], naoContem: [], regiao: undefined, ultimaConversaAntesDe: null, ultimaConversaDepoisDe: null, soComMensagemMinha: false, diasSemConversaDe: undefined, tags: ['Quente'], tagsModo: 'todas', tagsExcluir: ['Frio'] });
    expect(f.excluirContatadosHaDias).toBe(30); // campanha recente continua valendo
    expect(f.fases).toEqual(['novo']);
  });

  it('a lista tem todos os anotados com a etiqueta, mesmo sem varredura; o varrido vale mais que o sintético; quem não tem a etiqueta fica de fora', () => {
    const crm = crmComEtiquetas();
    crm.contatos = porId(contato('Ana Lima', { etiquetas: ['q'], ultimoContatoEm: Date.parse('2026-11-20T15:00:00Z') }), contato('Bia Souza', { etiquetas: ['q', 'p'] }), contato('Caio', { etiquetas: ['p'] }));
    const varridos = [v('Bia Souza', { possivelGrupo: true }), v('Caio'), v('Desconhecido Varrido')];
    const lista = contatosDaCampanhaPorEtiqueta(crm, varridos, modoQuente, AGORA);
    expect(lista.map((c) => c.nome)).toEqual(['Ana Lima', 'Bia Souza']);
    const ana = lista[0]!;
    expect(ana).toMatchObject({ ultimaConversa: '2026-11-20', temConversa: true, pareceGrupo: false, ultimaDeMim: null });
    expect(lista[1]!.possivelGrupo).toBe(true); // veio do registro varrido
  });

  it('prévia: entram os anotados; ficam fora/revisar por não enviar mais, campanha recente, possível grupo e "não pode ter"; sem o filtro de nome CLIENTE', () => {
    const crm = crmComEtiquetas();
    crm.contatos = porId(
      contato('Ana Lima', { etiquetas: ['q'] }),
      contato('Bia Souza', { etiquetas: ['q'] }),
      contato('Caio Dias', { etiquetas: ['q'] }),
      contato('Dora Reis', { etiquetas: ['q'] }),
      contato('Edu Maia', { etiquetas: ['q', 'f'] }),
    );
    const varridos = [v('Bia Souza', { possivelGrupo: true })];
    const lista = contatosDaCampanhaPorEtiqueta(crm, varridos, { ...modoQuente, naoTem: ['Frio'] }, AGORA);
    const tags = new Map(lista.map((c) => [c.chave, new Set(Object.values(crm.contatos).find((x) => x.nome === c.nome)!.etiquetas.map((id) => crm.etiquetas.find((e) => e.id === id)!.nome.toLowerCase()))]));
    const filtros = filtrosDaCampanhaPorEtiqueta({ ...FILTROS_PADRAO, contem: ['CLIENTE'], soComMensagemMinha: true }, { ...modoQuente, naoTem: ['Frio'] });
    const r = aplicarFiltros(lista, filtros, ctx({ tagsPorChave: tags, naoEnviar: new Set([chaveContato('Caio Dias')]), ultimoEnvioPorChave: new Map([[chaveContato('Dora Reis'), '2026-11-30T12:00:00.000Z']]) }));
    const por = new Map(r.map((a) => [a.contato.nome, a.decisao]));
    expect(por.get('Ana Lima')?.situacao).toBe('incluido');
    expect(por.get('Bia Souza')?.situacao).toBe('revisar');
    expect(por.get('Bia Souza')?.motivo).toMatch(/grupo/i);
    expect(por.get('Caio Dias')?.situacao).toBe('excluido');
    expect(por.get('Dora Reis')?.situacao).toBe('excluido');
    expect(por.get('Dora Reis')?.motivo).toMatch(/campanha|enviad|dias/i);
    expect(por.get('Edu Maia')?.situacao).toBe('excluido');
    expect(por.get('Edu Maia')?.motivo).toMatch(/Frio/);
  });

  it('modo "todas": quem tem só uma das etiquetas entra na lista mas sai da prévia com o motivo', () => {
    const crm = crmComEtiquetas();
    crm.contatos = porId(contato('Ana Lima', { etiquetas: ['q', 'p'] }), contato('Bia Souza', { etiquetas: ['q'] }));
    const modo: ModoEtiqueta = { ...MODO_ETIQUETA_VAZIO, etiquetas: ['q', 'p'], nomes: ['Quente', 'Padaria'], modo: 'todas' };
    const lista = contatosDaCampanhaPorEtiqueta(crm, [], modo, AGORA);
    expect(lista).toHaveLength(2);
    const tags = new Map(lista.map((c) => [c.chave, new Set((c.nome === 'Ana Lima' ? ['quente', 'padaria'] : ['quente']))]));
    const r = aplicarFiltros(lista, filtrosDaCampanhaPorEtiqueta(FILTROS_PADRAO, modo), ctx({ tagsPorChave: tags }));
    expect(r.find((a) => a.contato.nome === 'Ana Lima')?.decisao.situacao).toBe('incluido');
    expect(r.find((a) => a.contato.nome === 'Bia Souza')?.decisao).toMatchObject({ situacao: 'excluido' });
  });

  it('textos: nome sugerido e frase do banner', () => {
    expect(nomeDaCampanhaPorEtiqueta({ nomes: ['Quente', 'Padaria'], modo: 'qualquer' }, AGORA)).toBe('Etiqueta Quente ou Padaria 03/12');
    expect(descreverModoEtiqueta({ ...modoQuente, nomes: ['Quente', 'Padaria'], modo: 'todas', naoTem: ['Frio'] })).toBe('Quente e Padaria (só quem tem todas); sem Frio');
  });
});

describe('painel: botão, escolha das etiquetas e Prévia com a lista nova', () => {
  let raiz: Root;
  let el: HTMLElement;
  afterEach(async () => {
    await act(async () => raiz?.unmount());
    el?.remove();
  });
  const esperar = (ms = 30) => act(async () => new Promise<void>((ok) => setTimeout(ok, ms)));
  const clicar = async (seletor: string) => {
    (el.querySelector(seletor) as HTMLElement).click();
    await esperar(10);
  };

  async function abrir(dados: DadosLocais, crmDados = crmComEtiquetas()) {
    instalarChromeFalso();
    const db = await abrirBanco(`campanha-etq-${Math.random()}`);
    const crm = { dados: crmDados, agora: AGORA, repo: { catalogoTags: async () => ({ ok: false as const, erro: { tipo: 'rede', mensagem: 'x' } }) }, fazer: async () => undefined, recarregar: async () => undefined } as unknown as CrmPainel;
    el = document.createElement('div');
    document.body.append(el);
    raiz = createRoot(el);
    await act(async () => {
      raiz.render(createElement(PreviaComCampanhaPorEtiqueta, { db, dados, crm, aoAprovar: async () => undefined }));
    });
    await esperar();
  }

  it('sem etiquetas o botão fica desligado; com etiquetas monta a lista e a Prévia mostra quem entra (mesmo sem varredura e sem "CLIENTE" no nome)', async () => {
    const vazio: DadosLocais = { contatos: [], campanhas: [], envios: [], naoEnviar: [] };
    await abrir(vazio, dadosVazios());
    expect((el.querySelector('[data-testid="campanha-etiqueta-nova"]') as HTMLButtonElement).disabled).toBe(true);
    await act(async () => raiz.unmount());
    el.remove();

    const crm = crmComEtiquetas();
    crm.contatos = porId(contato('Ana Lima', { etiquetas: ['q'] }), contato('Bia Souza', { etiquetas: ['q'] }), contato('Caio Dias', { etiquetas: ['p'] }));
    await abrir({ contatos: [v('Bia Souza CLIENTE')], campanhas: [], envios: [], naoEnviar: [] }, crm);
    expect(el.textContent).toContain('1 entram'); // Prévia normal: só o contato varrido com "CLIENTE" no nome
    await clicar('[data-testid="campanha-etiqueta-nova"]');
    await clicar('[data-etiqueta-escolha="Quente"]');
    await clicar('[data-testid="campanha-etiqueta-montar"]');
    const banner = el.querySelector('[data-testid="campanha-etiqueta-banner"]')?.textContent ?? '';
    expect(banner).toContain('Quente');
    expect(el.textContent).toContain('2 entram');
    const campo = [...el.querySelectorAll('input')].find((i) => (i as HTMLInputElement).value.startsWith('Etiqueta Quente')) as HTMLInputElement | undefined;
    expect(campo?.value).toMatch(/^Etiqueta Quente \d\d\/\d\d$/);
    // voltar à Prévia normal: a lista e as preferências são as de antes
    await clicar('[data-testid="campanha-etiqueta-sair"]');
    expect(el.querySelector('[data-testid="campanha-etiqueta-banner"]')).toBeNull();
    expect(el.textContent).toContain('1 entram');
  });

  it('exige pelo menos uma etiqueta', async () => {
    const crm = crmComEtiquetas();
    crm.contatos = porId(contato('Ana Lima', { etiquetas: ['q'] }));
    await abrir({ contatos: [], campanhas: [], envios: [], naoEnviar: [] }, crm);
    await clicar('[data-testid="campanha-etiqueta-nova"]');
    await clicar('[data-testid="campanha-etiqueta-montar"]');
    expect(el.textContent).toContain('Escolha pelo menos uma etiqueta');
  });
});
