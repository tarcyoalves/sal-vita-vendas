// @vitest-environment jsdom
//
// 0.7.70: regras da fase (faseDesde, quem sempre aparece na aba Clientes, lista "Em negociação") e a aba Hoje do painel
// lateral com os blocos "Em negociação" e "Orçamento" (React + chrome falso). Dados fictícios; só leitura.

import 'fake-indexeddb/auto';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { contatosNaFase, montarClientes } from '../src/shared/crm-clientes';
import { definirFase, juntarContatos } from '../src/shared/crm-contatos';
import { exportarJson, lerImportacao } from '../src/shared/crm-importacao';
import { CHAVE_ACAO_PENDENTE, dadosVazios, sanearDados } from '../src/shared/crm-store';
import type { Conversa, DadosCrm, Fase } from '../src/shared/crm-tipos';
import { abrirBanco, type Banco } from '../src/shared/banco';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import { Clientes } from '../src/sidepanel/Clientes';
import { Hoje } from '../src/sidepanel/Hoje';
import { useCrm } from '../src/sidepanel/crm';
import { instalarChromeFalso, type ChromeFalso } from './ajuda/chrome-falso';
import { contato, porId } from './ajuda/fabrica';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const AGORA = new Date('2026-10-21T15:00:00Z');
const DIA = 86_400_000;
/** ISO de "há N dias e 1 hora" em relação a AGORA (a folga evita cair na virada do dia). */
const haDias = (n: number, ref: Date = AGORA): string => new Date(ref.getTime() - n * DIA - 3_600_000).toISOString();

const conv = (nome: string, dataMsg: string | null): Conversa => ({
  chave: nome.toLowerCase(), nome, ultimaDeMim: false, naoLida: false, naoLidas: 0, grupo: false, arquivada: false,
  rotuloData: null, dataMsg, hora: null, previa: 'oi', ass: `${nome}|0`, desdeEm: 0, vistaEm: 0,
});

function dadosCom(...cs: ReturnType<typeof contato>[]): DadosCrm {
  const d = dadosVazios();
  d.contatos = porId(...cs);
  return d;
}

describe('definirFase: faseDesde', () => {
  it('carimba ao entrar na fase, recarimba ao trocar, mantém ao repetir e apaga ao tirar', () => {
    const c = contato('Ana');
    definirFase(c, 'negociando', Date.parse('2026-10-01T12:00:00Z'));
    expect(c.fase).toBe('negociando');
    expect(c.faseDesde).toBe('2026-10-01T12:00:00.000Z');
    definirFase(c, 'negociando', Date.parse('2026-10-05T12:00:00Z'));
    expect(c.faseDesde).toBe('2026-10-01T12:00:00.000Z'); // mesma fase: continua a data de entrada
    definirFase(c, 'fechado', Date.parse('2026-10-09T12:00:00Z'));
    expect(c.faseDesde).toBe('2026-10-09T12:00:00.000Z');
    definirFase(c, null, Date.parse('2026-10-10T12:00:00Z'));
    expect(c.fase).toBeUndefined();
    expect(c.faseDesde).toBeUndefined();
  });

  it('pelo repositório, contato SEM telefone (nem registro prévio) guarda a fase pelo id e a reencontra pelo nome', async () => {
    instalarChromeFalso();
    const repo = new RepositorioLocal(() => AGORA.getTime());
    await repo.definirFase({ nome: 'Padaria do Zé' }, 'negociando');
    const d = await repo.carregar();
    const [c] = Object.values(d.contatos);
    expect(c).toMatchObject({ nome: 'Padaria do Zé', fase: 'negociando', faseDesde: AGORA.toISOString() });
    expect(c.telefone).toBeUndefined();
    await repo.definirFase({ nome: 'padaria do ze' }, 'fechado'); // mesmo contato (alias do nome)
    const d2 = await repo.carregar();
    expect(Object.values(d2.contatos)).toHaveLength(1);
    expect(Object.values(d2.contatos)[0].fase).toBe('fechado');
  });

  it('juntar contatos leva a data de entrada junto com a fase', () => {
    const a = contato('Ana');
    const b = contato('Aninha', { fase: 'orcamento', faseDesde: '2026-10-02T10:00:00.000Z' });
    const d = dadosCom(a, b);
    juntarContatos(d, a.id, b.id, 5);
    expect(d.contatos[a.id]).toMatchObject({ fase: 'orcamento', faseDesde: '2026-10-02T10:00:00.000Z' });
    const c = contato('Caio', { fase: 'novo', faseDesde: '2026-10-01T10:00:00.000Z' });
    const e = contato('Caiozinho', { fase: 'fechado', faseDesde: '2026-10-09T10:00:00.000Z' });
    const d2 = dadosCom(c, e);
    juntarContatos(d2, c.id, e.id, 5);
    expect(d2.contatos[c.id]).toMatchObject({ fase: 'novo', faseDesde: '2026-10-01T10:00:00.000Z' }); // quem já tinha fase fica
  });
});

describe('backup: faseDesde vai e volta', () => {
  it('exportar e importar preservam fase e faseDesde; contato antigo (sem a data) continua sem', () => {
    const d = dadosCom(contato('Ana', { fase: 'negociando', faseDesde: '2026-10-01T12:00:00.000Z' }), contato('Bia', { fase: 'orcamento' }));
    const r = lerImportacao(exportarJson(d, AGORA));
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const porNome = Object.fromEntries(Object.values(r.dados.contatos ?? {}).map((c) => [c.nome, c]));
    expect(porNome.Ana).toMatchObject({ fase: 'negociando', faseDesde: '2026-10-01T12:00:00.000Z' });
    expect(porNome.Bia.fase).toBe('orcamento');
    expect(porNome.Bia.faseDesde).toBeUndefined();
  });

  it('data inválida ou sem fase é descartada ao ler', () => {
    const base = { id: 'x', nome: 'Ana', aliases: [], etiquetas: [], notas: [], criadoEm: 1, atualizadoEm: 1 };
    const r = sanearDados({ contatos: { a: { ...base, id: 'a', fase: 'novo', faseDesde: 'ontem de manhã' }, b: { ...base, id: 'b', faseDesde: '2026-10-01T12:00:00.000Z' }, c: { ...base, id: 'c', fase: 'novo', faseDesde: '2026-10-01T12:00:00.000Z' } } });
    expect(r.contatos?.a.faseDesde).toBeUndefined();
    expect(r.contatos?.b.faseDesde).toBeUndefined();
    expect(r.contatos?.c.faseDesde).toBe('2026-10-01T12:00:00.000Z');
  });
});

describe('aba Clientes: quem tem fase sempre aparece', () => {
  it('com apenasClientes, contato com fase sem "cliente" no nome (ou grupo) aparece; sem fase continua de fora', () => {
    const d = dadosCom(contato('Padaria do Zé', { fase: 'negociando' }), contato('Mercado Sol'), contato('Ana Cliente'));
    d.conversas['grupo vendas'] = { ...conv('Grupo Vendas', '2026-10-20'), grupo: true };
    d.contatos.g = contato('Grupo Vendas', { id: 'g', fase: 'orcamento' });
    const nomes = (op: Parameters<typeof montarClientes>[2]) => montarClientes(d, AGORA, op).map((l) => l.nome).sort();
    expect(nomes({ apenasClientes: true })).toEqual(['Ana Cliente', 'Grupo Vendas', 'Padaria do Zé']);
    expect(nomes({ apenasClientes: true, fase: 'negociando' })).toEqual(['Padaria do Zé']);
    expect(nomes({ apenasClientes: true, soComDados: true })).toEqual(['Grupo Vendas', 'Padaria do Zé']);
    expect(nomes({})).toContain('Mercado Sol');
  });
});

describe('contatosNaFase', () => {
  const DADOS = (): DadosCrm => {
    const d = dadosCom(
      contato('Ana', { fase: 'negociando', faseDesde: haDias(2) }),
      contato('Bia', { fase: 'negociando', faseDesde: haDias(10) }),
      contato('Caio', { fase: 'negociando', faseDesde: AGORA.toISOString() }),
      contato('Dora', { fase: 'negociando' }), // antigo: sem data
      contato('Edu', { fase: 'orcamento', faseDesde: haDias(5) }),
    );
    d.conversas = { ana: conv('Ana', '2026-10-20'), bia: conv('Bia', '2026-10-01'), dora: conv('Dora', '2026-09-01') };
    return d;
  };

  it('ordena pelo que está parado há mais tempo na fase; dias inteiros; sem data vai por último com "—"', () => {
    const r = contatosNaFase(DADOS(), 'negociando', AGORA);
    expect(r.total).toBe(4);
    expect(r.linhas.map((l) => [l.nome, l.diasNaFase])).toEqual([['Bia', 10], ['Ana', 2], ['Caio', 0], ['Dora', null]]);
    expect(r.linhas[0].ultimaInteracaoTexto).toBe('há 20 dias');
    expect(r.linhas[2].ultimaInteracaoTexto).toBe(''); // Caio nunca foi visto na lista
    expect(contatosNaFase(DADOS(), 'orcamento', AGORA).linhas.map((l) => l.nome)).toEqual(['Edu']);
  });

  it('vazio, e corta em 20 sem perder o total', () => {
    expect(contatosNaFase(dadosVazios(), 'negociando', AGORA)).toEqual({ total: 0, linhas: [] });
    const muitos = dadosCom(...Array.from({ length: 25 }, (_, i) => contato(`Cli ${String(i).padStart(2, '0')}`, { fase: 'negociando', faseDesde: haDias(i + 1) })));
    const r = contatosNaFase(muitos, 'negociando', AGORA);
    expect(r.total).toBe(25);
    expect(r.linhas).toHaveLength(20);
    expect(r.linhas[0].diasNaFase).toBe(25); // o mais parado primeiro
  });
});

// ── Aba Hoje renderizada ─────────────────────────────────────────────────────

let raiz: Root;
let el: HTMLElement;
let chrome: ChromeFalso;
let db: Banco;
let n = 0;

const pausa = (ms = 40) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const botao = (texto: string | RegExp, dentro: ParentNode = el): HTMLButtonElement => [...dentro.querySelectorAll('button')].find((b) => (typeof texto === 'string' ? b.textContent?.trim() === texto : texto.test(b.textContent ?? ''))) as HTMLButtonElement;
const bloco = (fase: Fase): HTMLElement | null => el.querySelector(`[data-fase-bloco="${fase}"]`);
const nomesDoBloco = (fase: Fase): string[] => [...(bloco(fase)?.querySelectorAll('li b') ?? [])].map((b) => b.textContent ?? '');

async function montarHoje(verFase: (f: Fase) => void = () => undefined) {
  function Tela() {
    return createElement(Hoje, { db, ativa: true, logadoNoCrm: true, ir: () => undefined, crm: useCrm(), verFase });
  }
  await act(async () => {
    raiz.render(createElement(Tela));
  });
  await pausa();
}

beforeEach(async () => {
  db = await abrirBanco(`fase-hoje-${Date.now()}-${(n += 1)}`);
  el = document.createElement('div');
  document.body.append(el);
  raiz = createRoot(el);
});
afterEach(async () => {
  await act(async () => raiz.unmount());
  el.remove();
});

describe('aba Hoje: "Em negociação" e "Orçamento"', () => {
  it('lista nome, dias na fase e última conversa, do mais parado ao mais recente; sem data mostra "—"', async () => {
    const agora = new Date();
    const d = (dias: number) => haDias(dias, agora);
    chrome = instalarChromeFalso({
      'vz.contatos': porId(
        contato('Ana', { fase: 'negociando', faseDesde: d(2) }),
        contato('Bia', { fase: 'negociando', faseDesde: d(10) }),
        contato('Dora', { fase: 'negociando' }),
        contato('Edu', { fase: 'orcamento', faseDesde: d(5) }),
        contato('Fim', { fase: 'fechado', faseDesde: d(1) }),
      ),
      'vz.conversas': { bia: conv('Bia', '2026-09-01') },
    });
    await montarHoje();
    expect(bloco('negociando')?.querySelector('h3')?.textContent).toContain('Em negociação (3)');
    expect(nomesDoBloco('negociando')).toEqual(['Bia', 'Ana', 'Dora']);
    const itens = [...(bloco('negociando')?.querySelectorAll('li') ?? [])].map((li) => li.textContent ?? '');
    expect(itens[0]).toContain('Na fase: 10 dias');
    expect(itens[0]).toMatch(/Última conversa: há \d+ dias?/);
    expect(itens[1]).toContain('Na fase: 2 dias');
    expect(itens[1]).toContain('Última conversa: —'); // nunca vista na lista
    expect(itens[2]).toContain('Na fase: —');
    expect(bloco('orcamento')?.querySelector('h3')?.textContent).toContain('Orçamento (1)');
    expect(nomesDoBloco('orcamento')).toEqual(['Edu']);
    expect(bloco('fechado' as Fase)).toBeNull();
  });

  it('sem ninguém: "Em negociação (0)" com a dica e sem o bloco "Orçamento"', async () => {
    chrome = instalarChromeFalso({ 'vz.contatos': porId(contato('Ana', { fase: 'fechado' })) });
    await montarHoje();
    expect(bloco('negociando')?.querySelector('h3')?.textContent).toContain('Em negociação (0)');
    expect(bloco('negociando')?.textContent).toContain('Ninguém nesta fase');
    expect(bloco('negociando')?.querySelector('li')).toBeNull();
    expect(bloco('orcamento')).toBeNull();
  });

  it('mostra até 20 (o título tem o total), "Abrir conversa" pede a conversa ao WhatsApp e "ver todos" leva à fase', async () => {
    const agora = new Date();
    chrome = instalarChromeFalso({
      'vz.contatos': porId(...Array.from({ length: 23 }, (_, i) => contato(`Cli ${String(i).padStart(2, '0')}`, { fase: 'negociando', faseDesde: haDias(i + 1, agora) }))),
    });
    (chrome.chrome as { tabs: { query: () => Promise<unknown[]> } }).tabs.query = async () => [{ id: 3, windowId: 1, active: true }];
    const pedidos: Fase[] = [];
    await montarHoje((f) => pedidos.push(f));
    expect(bloco('negociando')?.querySelector('h3')?.textContent).toContain('Em negociação (23)');
    expect(nomesDoBloco('negociando')).toHaveLength(20);
    expect(nomesDoBloco('negociando')[0]).toBe('Cli 22'); // o parado há 23 dias
    expect(bloco('negociando')?.textContent).toContain('Mostrando 20 de 23');

    await act(async () => botao('Abrir conversa', bloco('negociando') as HTMLElement).click());
    await vi.waitFor(() => expect(chrome.dados.get(CHAVE_ACAO_PENDENTE)).toMatchObject({ tipo: 'abrirConversa', nome: 'Cli 22' }));
    expect((chrome.dados.get(CHAVE_ACAO_PENDENTE) as { rascunho?: string }).rascunho).toBeUndefined(); // abre, não escreve nem envia

    await act(async () => botao('Ver todos na aba Clientes', bloco('negociando') as HTMLElement).click());
    expect(pedidos).toEqual(['negociando']);
  });

  it('sem o CRM (prop ausente) a aba Hoje continua igual: nenhum bloco', async () => {
    chrome = instalarChromeFalso();
    await act(async () => {
      raiz.render(createElement(Hoje, { db, ativa: true, logadoNoCrm: true, ir: () => undefined }));
    });
    await pausa();
    expect(bloco('negociando')).toBeNull();
    expect(el.querySelectorAll('[data-cartao]')).toHaveLength(5);
  });
});

describe('aba Clientes já filtrada na fase', () => {
  it('"faseInicial" abre o filtro de fase marcado e mostra quem tem fase mesmo sem "cliente" no nome', async () => {
    chrome = instalarChromeFalso({
      'vz.contatos': porId(contato('Padaria do Zé', { fase: 'negociando', faseDesde: haDias(3) }), contato('Mercado Sol', { fase: 'orcamento' }), contato('Ana Cliente')),
    });
    function Tela() {
      return createElement(Clientes, { crm: useCrm(), faseInicial: 'negociando' });
    }
    await act(async () => {
      raiz.render(createElement(Tela));
    });
    await pausa();
    expect((el.querySelector('#filtro-fase') as HTMLSelectElement).value).toBe('negociando');
    expect([...el.querySelectorAll('ul.lista > li b')].map((b) => b.textContent)).toEqual(['Padaria do Zé']);
  });
});
