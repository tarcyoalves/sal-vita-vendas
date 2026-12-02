// @vitest-environment jsdom
//
// 0.7.71: a aba Funil renderizada (React + chrome falso + banco falso). Dados fictícios. Cobre: estrutura estreita (360 px), abas com contador,
// cartão com selos, coluna vazia, mover/desfazer (e os 8 s), tirar do funil, busca/ordem/filtro, limiar de parados, modo "todas as colunas"
// com arrastar e soltar, navegação até a aba e o que muda nos outros lugares (aba Hoje, armazenamento que a barra do WhatsApp lê).
// "Abrir conversa" só abre: nada é escrito na conversa nem enviado.

import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { abrirBanco, marcarNaoEnviar, type Banco } from '../src/shared/banco';
import { CHAVE_ACAO_PENDENTE } from '../src/shared/crm-store';
import type { Conversa, Fase } from '../src/shared/crm-tipos';
import { ABAS, LINHAS_DE_ABAS } from '../src/sidepanel/abas';
import { App } from '../src/sidepanel/App';
import { Funil, MS_DESFAZER, POR_COLUNA, TEXTO_COLUNA_VAZIA } from '../src/sidepanel/Funil';
import { Hoje } from '../src/sidepanel/Hoje';
import { useCrm } from '../src/sidepanel/crm';
import { instalarChromeFalso, type ChromeFalso } from './ajuda/chrome-falso';
import { contato, porId } from './ajuda/fabrica';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const DIA = 86_400_000;
const haDias = (n: number): string => new Date(Date.now() - n * DIA - 3_600_000).toISOString();
const conv = (nome: string, dataMsg: string | null): Conversa => ({
  chave: nome.toLowerCase(), nome, ultimaDeMim: false, naoLida: false, naoLidas: 0, grupo: false, arquivada: false,
  rotuloData: null, dataMsg, hora: null, previa: 'oi', ass: `${nome}|0`, desdeEm: 0, vistaEm: 0,
});

let raiz: Root;
let el: HTMLElement;
let chrome: ChromeFalso;
let db: Banco;
let n = 0;

const pausa = (ms = 40) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const fluxo = () => act(async () => { for (let i = 0; i < 30; i++) await Promise.resolve(); });
const botao = (texto: string | RegExp, dentro: ParentNode = el): HTMLButtonElement => [...dentro.querySelectorAll('button')].find((b) => (typeof texto === 'string' ? b.textContent?.trim() === texto : texto.test(b.textContent ?? ''))) as HTMLButtonElement;
const aba = (rotulo: string): HTMLButtonElement => [...el.querySelectorAll('[role="tab"]')].find((b) => b.textContent?.startsWith(rotulo)) as HTMLButtonElement;
const cartoes = (): string[] => [...el.querySelectorAll('.funil-cartao .funil-nome')].map((b) => b.textContent ?? '');
const cartao = (nome: string): HTMLElement => [...el.querySelectorAll<HTMLElement>('.funil-cartao')].find((c) => c.querySelector('.funil-nome')?.textContent === nome) as HTMLElement;
const gravado = (nome: string) => Object.values(chrome.dados.get('vz.contatos') as Record<string, { nome: string; fase?: Fase; faseDesde?: string }>).find((c) => c.nome === nome);

function escolher(sel: HTMLSelectElement, valor: string) {
  sel.value = valor;
  sel.dispatchEvent(new Event('change', { bubbles: true }));
}
const mover = (nome: string, valor: string) => act(async () => escolher(cartao(nome).querySelector('select.funil-mover') as HTMLSelectElement, valor));

function Tela(props: { etapaInicial?: Fase | null; comHoje?: boolean }) {
  const crm = useCrm();
  return createElement('div', null, createElement(Funil, { crm, db, etapaInicial: props.etapaInicial }), props.comHoje ? createElement(Hoje, { db, ativa: true, logadoNoCrm: true, ir: () => undefined, crm }) : null);
}
async function montar(props: Parameters<typeof Tela>[0] = {}) {
  await act(async () => raiz.render(createElement(Tela, props)));
  await pausa();
}

const DADOS = () => ({
  'vz.contatos': porId(
    contato('Ana Souza - Mossoró/RN', { fase: 'negociando', faseDesde: haDias(10), etiquetas: ['q', 'v', 'x'] }),
    contato('Bia', { fase: 'negociando', faseDesde: haDias(2) }),
    contato('Caio', { fase: 'negociando', faseDesde: haDias(8) }),
    contato('Dora', { fase: 'negociando' }),
    contato('Edu', { fase: 'orcamento', faseDesde: haDias(5) }),
    contato('Fábio', { fase: 'fechado', faseDesde: haDias(1) }),
  ),
  'vz.etiquetas': [{ id: 'q', nome: 'Quente', cor: '#c62828' }, { id: 'v', nome: 'Varejo', cor: '#0288d1' }, { id: 'x', nome: 'Extra', cor: '#455a64' }],
  'vz.conversas': { ana: conv('Ana Souza - Mossoró/RN', '2026-10-20'), bia: conv('Bia', '2026-10-01') },
});

beforeEach(async () => {
  (globalThis as unknown as { indexedDB: IDBFactory }).indexedDB = new IDBFactory();
  try { localStorage.clear(); } catch { /* sem armazenamento */ }
  db = await abrirBanco(`funil-${Date.now()}-${(n += 1)}`);
  chrome = instalarChromeFalso(DADOS());
  (chrome.chrome as { tabs: { query: () => Promise<unknown[]> } }).tabs.query = async () => [{ id: 3, windowId: 1, active: true }];
  el = document.createElement('div');
  document.body.append(el);
  raiz = createRoot(el);
});
afterEach(async () => {
  vi.useRealTimers();
  await act(async () => raiz.unmount());
  el.remove();
});

describe('navegação', () => {
  it('"Funil" é a aba logo depois de "Hoje" e cabe em linhas de no máximo 5', () => {
    const ids = LINHAS_DE_ABAS.flatMap((l) => l.ids);
    expect(ids[ids.indexOf('hoje') + 1]).toBe('funil');
    expect(ABAS.find((a) => a.id === 'funil')?.rotulo).toBe('Funil');
    for (const l of LINHAS_DE_ABAS) expect(l.ids.length).toBeLessThanOrEqual(5);
  });

  it('no painel: clicar em "Funil" abre o quadro; "Abrir o Funil" da aba Hoje abre já em Negociando', async () => {
    (globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;
    await act(async () => raiz.render(createElement(App)));
    await pausa(150);
    expect(el.querySelector('section[aria-label="Funil"]')).toBeNull();
    const nav = el.querySelector('nav[aria-label="Navegação do painel"]') as HTMLElement;
    const rotulos = [...nav.querySelectorAll('button')].map((b) => b.textContent?.trim());
    expect(rotulos.indexOf('Funil')).toBe(rotulos.indexOf('Hoje') + 1);

    // Pelo link da aba Hoje (a etapa preferida estava em "Novo", mas o link leva a Negociando).
    localStorage.setItem('vitaZap:funil.etapa', 'novo');
    await act(async () => botao('Abrir o Funil').click());
    await pausa();
    expect(el.querySelector('section[aria-label="Funil"]')).not.toBeNull();
    expect(aba('Negociando').getAttribute('aria-selected')).toBe('true');
    expect(cartoes()).toHaveLength(4);

    // Pela aba da barra.
    await act(async () => botao('Hoje', nav).click());
    await act(async () => botao('Funil', nav).click());
    await pausa();
    expect(el.querySelector('section[aria-label="Funil"]')).not.toBeNull();
  });

  it('o bloco "Em negociação" da aba Hoje tem o link "Abrir o Funil" (e o "Orçamento" não)', async () => {
    const abrir = vi.fn();
    function H() {
      return createElement(Hoje, { db, ativa: true, logadoNoCrm: true, ir: () => undefined, crm: useCrm(), abrirFunil: abrir });
    }
    await act(async () => raiz.render(createElement(H)));
    await pausa();
    const negociando = el.querySelector('[data-fase-bloco="negociando"]') as HTMLElement;
    const orcamento = el.querySelector('[data-fase-bloco="orcamento"]') as HTMLElement;
    expect(botao('Abrir o Funil', orcamento)).toBeUndefined();
    await act(async () => botao('Abrir o Funil', negociando).click());
    expect(abrir).toHaveBeenCalledWith('negociando');
  });
});

describe('quadro estreito (360 px): uma etapa por vez, sem depender de rolagem para o lado', () => {
  it('padrão: abas das 5 etapas com contador, só uma lista de cartões e NENHUMA área de colunas rolável', async () => {
    await montar();
    const abas = [...el.querySelectorAll('[role="tab"]')].map((b) => b.textContent?.replace(/\s+/g, ' ').trim());
    expect(abas).toEqual(['Novo 0', 'Orçamento 1', 'Negociando 4', 'Fechado 1', 'Perdido 0']);
    expect(el.querySelector('[role="tablist"]')).not.toBeNull();
    expect(el.querySelector('.funil-colunas')).toBeNull();
    expect(el.querySelectorAll('.funil-cartoes')).toHaveLength(1);
    expect(el.querySelector('[role="tabpanel"]')?.getAttribute('data-etapa')).toBe('negociando');
    expect(cartoes()).toHaveLength(4);
    // Nada com largura fixa em px no estilo inline do quadro (a largura vem do CSS fluido).
    for (const e of el.querySelectorAll<HTMLElement>('section *')) expect(e.style.width).toBe('');
  });

  it('trocar de etapa mostra os cartões dela e guarda a escolha', async () => {
    await montar();
    await act(async () => aba('Orçamento').click());
    expect(cartoes()).toEqual(['Edu']);
    expect(aba('Orçamento').getAttribute('aria-selected')).toBe('true');
    await act(async () => raiz.unmount());
    raiz = createRoot(el);
    await montar();
    expect(aba('Orçamento').getAttribute('aria-selected')).toBe('true'); // preferência salva
  });

  it('resumo no topo: total e "N parados há mais de 7 dias em Negociando"; limiar 3/7/14 configurável e salvo', async () => {
    await montar();
    expect(el.querySelector('.funil-total')?.textContent).toBe('6 contatos no funil');
    const p = el.querySelector('.funil-parados') as HTMLElement;
    expect(p.textContent).toContain('2 parados há mais de');
    expect(p.textContent).toContain('dias em Negociando');
    const sel = el.querySelector('select[aria-label="Dias para considerar parado"]') as HTMLSelectElement;
    expect([...sel.options].map((o) => o.value)).toEqual(['3', '7', '14']);
    expect(sel.value).toBe('7');
    await act(async () => escolher(sel, '3'));
    expect(el.querySelector('.funil-parados')?.getAttribute('data-parados')).toBe('2'); // 10 e 8 dias; o de 2 não
    await act(async () => escolher(sel, '14'));
    expect(el.querySelector('.funil-parados')?.textContent).toContain('Ninguém parado');
    expect(localStorage.getItem('vitaZap:funil.limiar')).toBe('14');
    await act(async () => raiz.unmount());
    raiz = createRoot(el);
    await montar();
    expect((el.querySelector('select[aria-label="Dias para considerar parado"]') as HTMLSelectElement).value).toBe('14');
  });

  it('"Ver quem é" vai para Negociando ordenado pelos parados', async () => {
    await montar();
    await act(async () => aba('Fechado').click());
    await act(async () => botao('Ver quem é').click());
    expect(aba('Negociando').getAttribute('aria-selected')).toBe('true');
    expect(cartoes()[0]).toBe('Ana Souza - Mossoró/RN');
  });
});

describe('cartão', () => {
  it('nome, cidade/UF do nome, dias na etapa, última conversa, 2 etiquetas (+1) e "Abrir conversa"', async () => {
    await montar();
    const c = cartao('Ana Souza - Mossoró/RN');
    expect(c.querySelector('.funil-local')?.textContent).toBe('Mossoró/RN');
    expect(c.querySelector('.funil-dias')?.textContent).toBe('Na etapa: 10 dias');
    expect(c.querySelector('.funil-conversa')?.textContent).toBe('Última conversa: 20/10/2026');
    expect([...c.querySelectorAll('.etq')].map((x) => x.textContent)).toEqual(['Quente', 'Varejo']);
    expect(c.querySelector('.funil-mais')?.textContent).toBe('+1');
    expect(botao('Abrir conversa', c)).toBeDefined();
    const bia = cartao('Bia');
    expect(bia.querySelector('.funil-local')).toBeNull(); // nada inventado
    const dora = cartao('Dora');
    expect(dora.querySelector('.funil-dias')?.textContent).toBe('Na etapa: —');
    expect(dora.querySelector('.funil-conversa')?.textContent).toBe('Última conversa: —');
  });

  it('selos de lembrete vencido, "Não enviar mais" e pausa', async () => {
    const ana = Object.values(DADOS()['vz.contatos']).find((c) => c.nome.startsWith('Ana'))!;
    chrome = instalarChromeFalso({ ...DADOS(), 'vz.lembretes': [{ id: 'l1', contatoId: ana.id, nome: ana.nome, venceEm: Date.now() - 1000, criadoEm: 1, status: 'pendente' }] });
    await marcarNaoEnviar(db, { chave: 'bia', nome: 'Bia', desde: new Date().toISOString(), motivo: 'pediu' });
    await marcarNaoEnviar(db, { chave: 'caio', nome: 'Caio', desde: new Date().toISOString(), motivo: 'x', ate: new Date(Date.now() + 9 * DIA).toISOString(), prazoDias: 30 });
    await montar();
    expect(cartao('Ana Souza - Mossoró/RN').textContent).toContain('Lembrete vencido');
    expect(cartao('Bia').textContent).toContain('Não enviar mais');
    expect(cartao('Caio').textContent).toContain('Em pausa');
    expect(cartao('Dora').querySelector('.funil-selo')).toBeNull();
  });

  it('"Abrir conversa" só pede para abrir: não escreve rascunho nem envia', async () => {
    await montar();
    await act(async () => botao('Abrir conversa', cartao('Bia')).click());
    await vi.waitFor(() => expect(chrome.dados.get(CHAVE_ACAO_PENDENTE)).toMatchObject({ tipo: 'abrirConversa', nome: 'Bia' }));
    const pedido = chrome.dados.get(CHAVE_ACAO_PENDENTE) as { rascunho?: string; enviarAutomatico?: boolean };
    expect(pedido.rascunho).toBeUndefined();
    expect(pedido.enviarAutomatico).toBeUndefined();
  });
});

describe('colunas vazias', () => {
  it('explica o que fazer', async () => {
    await montar();
    await act(async () => aba('Perdido').click());
    expect(cartoes()).toEqual([]);
    expect(el.querySelector('.funil-vazio')?.textContent).toBe(TEXTO_COLUNA_VAZIA);
    expect(TEXTO_COLUNA_VAZIA).toBe('Para colocar alguém aqui, abra a conversa e marque a fase no botão Cliente, ou use Mover para… em outro cartão.');
  });

  it('com busca sem resultado, a mensagem é outra e mostra "0 de N"', async () => {
    await montar();
    await act(async () => escolherBusca('zzz'));
    expect(el.querySelector('.funil-vazio')?.textContent).toBe('Ninguém com esses filtros nesta etapa.');
    expect(el.querySelector('.funil-filtrando')?.textContent).toBe('Mostrando 0 de 4.');
  });
});

function escolherBusca(v: string) {
  const i = el.querySelector('#funil-busca') as HTMLInputElement;
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(i, v);
  i.dispatchEvent(new Event('input', { bubbles: true }));
}

describe('busca, ordem e filtro', () => {
  it('ordem: parados (padrão), mais recentes, nome; a escolha é lembrada', async () => {
    await montar();
    expect(cartoes()).toEqual(['Ana Souza - Mossoró/RN', 'Caio', 'Bia', 'Dora']);
    const sel = el.querySelector('#funil-ordem') as HTMLSelectElement;
    await act(async () => escolher(sel, 'recentes'));
    expect(cartoes()).toEqual(['Ana Souza - Mossoró/RN', 'Bia', 'Caio', 'Dora']);
    await act(async () => escolher(sel, 'nome'));
    expect(cartoes()).toEqual(['Ana Souza - Mossoró/RN', 'Bia', 'Caio', 'Dora']);
    expect(localStorage.getItem('vitaZap:funil.ordem')).toBe('nome');
  });

  it('busca por nome e filtro "só com lembrete vencido"', async () => {
    const bia = Object.values(DADOS()['vz.contatos']).find((c) => c.nome === 'Bia')!;
    chrome = instalarChromeFalso({ ...DADOS(), 'vz.lembretes': [{ id: 'l1', contatoId: bia.id, nome: 'Bia', venceEm: Date.now() - 1000, criadoEm: 1, status: 'pendente' }] });
    await montar();
    await act(async () => escolherBusca('caio'));
    expect(cartoes()).toEqual(['Caio']);
    expect(el.querySelector('.funil-filtrando')?.textContent).toBe('Mostrando 1 de 4.');
    expect(aba('Negociando').textContent).toContain('4'); // o contador da aba é o total da etapa
    await act(async () => escolherBusca(''));
    await act(async () => (el.querySelector('.funil-vencidos input') as HTMLInputElement).click());
    expect(cartoes()).toEqual(['Bia']);
  });

  it('"Mostrar mais" depois de 50 cartões numa etapa', async () => {
    chrome = instalarChromeFalso({ 'vz.contatos': porId(...Array.from({ length: POR_COLUNA + 5 }, (_, i) => contato(`Cli ${String(i).padStart(3, '0')}`, { fase: 'novo', faseDesde: haDias(i + 1) }))) });
    await montar();
    await act(async () => aba('Novo').click());
    expect(cartoes()).toHaveLength(POR_COLUNA);
    await act(async () => botao('Mostrar mais (5)').click());
    expect(cartoes()).toHaveLength(POR_COLUNA + 5);
  });
});

describe('mover, desfazer e tirar do funil', () => {
  it('menu "Mover para…": 4 etapas (sem a atual) + "Tirar do funil"', async () => {
    await montar();
    const sel = cartao('Bia').querySelector('select.funil-mover') as HTMLSelectElement;
    expect([...sel.options].map((o) => o.textContent)).toEqual(['Mover para…', 'Novo', 'Orçamento', 'Fechado', 'Perdido', 'Tirar do funil']);
  });

  it('mover grava a etapa e recarimba a data, atualiza a lista e o contador, e mostra "Movido para Fechado. Desfazer"', async () => {
    await montar({ comHoje: true });
    const antes = gravado('Bia')?.faseDesde;
    await mover('Bia', 'fechado');
    await pausa();
    expect(gravado('Bia')).toMatchObject({ fase: 'fechado' });
    expect(gravado('Bia')?.faseDesde).not.toBe(antes);
    expect(cartoes()).not.toContain('Bia');
    expect(aba('Negociando').textContent).toContain('3');
    expect(aba('Fechado').textContent).toContain('2');
    const aviso = el.querySelector('.funil-desfazer') as HTMLElement;
    expect(aviso.getAttribute('role')).toBe('status');
    expect(aviso.textContent).toContain('Movido para Fechado.');
    expect(botao('Desfazer')).toBeDefined();
    // A aba Hoje (mesmo CRM) já mostra um a menos em "Em negociação".
    expect(el.querySelector('[data-fase-bloco="negociando"] h3')?.textContent).toContain('Em negociação (3)');
  });

  it('desfazer devolve a etapa e a data de entrada antigas', async () => {
    await montar();
    const antes = gravado('Bia')?.faseDesde;
    await mover('Bia', 'perdido');
    await pausa();
    await act(async () => botao('Desfazer').click());
    await pausa();
    expect(gravado('Bia')).toMatchObject({ fase: 'negociando', faseDesde: antes });
    expect(cartoes()).toContain('Bia');
    expect(el.querySelector('.funil-desfazer')).toBeNull();
  });

  it('o aviso some depois de 8 segundos', async () => {
    await montar();
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    await mover('Bia', 'novo');
    await fluxo();
    expect(el.querySelector('.funil-desfazer')).not.toBeNull();
    expect(MS_DESFAZER).toBe(8000);
    await act(async () => void vi.advanceTimersByTime(MS_DESFAZER - 100));
    expect(el.querySelector('.funil-desfazer')).not.toBeNull();
    await act(async () => void vi.advanceTimersByTime(200));
    expect(el.querySelector('.funil-desfazer')).toBeNull();
    expect(gravado('Bia')?.fase).toBe('novo'); // continua movida
  });

  it('um segundo movimento troca o aviso (desfaz só o último)', async () => {
    await montar();
    await mover('Bia', 'novo');
    await pausa();
    await mover('Caio', 'perdido');
    await pausa();
    expect(el.querySelectorAll('.funil-desfazer')).toHaveLength(1);
    await act(async () => botao('Desfazer').click());
    await pausa();
    expect(gravado('Caio')?.fase).toBe('negociando');
    expect(gravado('Bia')?.fase).toBe('novo');
  });

  it('"Tirar do funil" apaga etapa e data, o cartão some, o contato continua e dá para desfazer', async () => {
    await montar({ comHoje: true });
    const antes = gravado('Edu')?.faseDesde;
    await act(async () => aba('Orçamento').click());
    await mover('Edu', 'tirar');
    await pausa();
    expect(gravado('Edu')).toBeDefined();
    expect(gravado('Edu')?.fase).toBeUndefined();
    expect(gravado('Edu')?.faseDesde).toBeUndefined();
    expect(cartoes()).toEqual([]);
    expect(el.querySelector('.funil-desfazer')?.textContent).toContain('Tirado do funil.');
    expect(el.querySelector('.funil-total')?.textContent).toBe('5 contatos no funil');
    await act(async () => botao('Desfazer').click());
    await pausa();
    expect(gravado('Edu')).toMatchObject({ fase: 'orcamento', faseDesde: antes });
    expect(cartoes()).toEqual(['Edu']);
  });

  it('o que a barra do WhatsApp lê (armazenamento) muda na hora: uma gravação e o evento de mudança', async () => {
    await montar();
    const ouvido: string[] = [];
    chrome.ouvintes.add((m) => ouvido.push(...Object.keys(m)));
    await mover('Bia', 'orcamento');
    await pausa();
    expect(ouvido).toContain('vz.contatos');
  });
});

describe('"Ver todas as colunas" (painel largo)', () => {
  async function modoTodas() {
    await montar({ comHoje: true });
    await act(async () => botao('Ver todas as colunas').click());
  }

  it('mostra as 5 colunas lado a lado com o total de cada, e lembra a escolha', async () => {
    await modoTodas();
    expect(el.querySelector('[role="tablist"]')).toBeNull();
    const colunas = [...el.querySelectorAll('.funil-coluna')];
    expect(colunas.map((c) => c.getAttribute('data-coluna'))).toEqual(['novo', 'orcamento', 'negociando', 'fechado', 'perdido']);
    expect(colunas.map((c) => c.querySelector('h3')?.textContent?.replace(/\s+/g, ' ').trim())).toEqual(['Novo 0', 'Orçamento 1', 'Negociando 4', 'Fechado 1', 'Perdido 0']);
    expect(colunas[0].querySelector('.funil-vazio')?.textContent).toBe(TEXTO_COLUNA_VAZIA);
    expect(localStorage.getItem('vitaZap:funil.modo')).toBe('todas');
    await act(async () => botao('Uma etapa por vez').click());
    expect(el.querySelector('.funil-colunas')).toBeNull();
  });

  it('arrastar um cartão e soltar em outra coluna muda a etapa (e o menu "Mover para…" continua em cada cartão)', async () => {
    await modoTodas();
    const dt = { dados: '' as string, setData(_t: string, v: string) { this.dados = v; }, getData() { return this.dados; }, effectAllowed: '' };
    const evento = (tipo: string) => Object.assign(new Event(tipo, { bubbles: true, cancelable: true }), { dataTransfer: dt });
    const bia = cartao('Bia');
    expect(bia.getAttribute('draggable')).toBe('true');
    expect(bia.querySelector('select.funil-mover')).not.toBeNull();
    await act(async () => void bia.dispatchEvent(evento('dragstart')));
    const alvo = el.querySelector('[data-coluna="fechado"]') as HTMLElement;
    const sobre = evento('dragover');
    await act(async () => void alvo.dispatchEvent(sobre));
    expect(sobre.defaultPrevented).toBe(true);
    await act(async () => void alvo.dispatchEvent(evento('drop')));
    await pausa();
    expect(gravado('Bia')?.fase).toBe('fechado');
    expect(alvo.textContent).toContain('Bia');
    expect(el.querySelector('.funil-desfazer')?.textContent).toContain('Movido para Fechado.');
  });

  it('soltar na mesma coluna não faz nada', async () => {
    await modoTodas();
    const dt = { setData: () => undefined, getData: () => '', effectAllowed: '' };
    const evento = (tipo: string) => Object.assign(new Event(tipo, { bubbles: true, cancelable: true }), { dataTransfer: dt });
    await act(async () => void cartao('Bia').dispatchEvent(evento('dragstart')));
    await act(async () => void (el.querySelector('[data-coluna="negociando"]') as HTMLElement).dispatchEvent(evento('drop')));
    await pausa();
    expect(el.querySelector('.funil-desfazer')).toBeNull();
    expect(gravado('Bia')?.fase).toBe('negociando');
  });

  it('no modo de uma etapa só, o cartão não é arrastável (o menu é o caminho)', async () => {
    await montar();
    expect(cartao('Bia').getAttribute('draggable')).toBeNull();
  });
});

describe('arquitetura: a tela só grava etapa pelo módulo do funil', () => {
  it('Funil.tsx não chama definirFase/restaurarFase nem lê contato.fase', async () => {
    const { readFileSync } = await import('node:fs');
    const { join } = await import('node:path');
    const codigo = readFileSync(join(__dirname, '../src/sidepanel/Funil.tsx'), 'utf8').replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');
    expect(codigo).not.toMatch(/definirFase|restaurarFase|\.fase\b|chrome\./);
    expect(codigo).toMatch(/repositorioFunilLocal/);
  });
});
