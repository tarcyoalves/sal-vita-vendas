// @vitest-environment jsdom
//
// 0.7.78: a Prévia com os filtros novos, no painel (React + IndexedDB falso + chrome falso + CRM falso). Dados fictícios.
// Contador ao vivo com atraso de 300 ms; a consulta de compras só ao gerar a prévia ou no botão (nunca ao mexer nos filtros, cache de
// 30 min); sem login o filtro fica desabilitado; tags todas/nenhuma; grupo da Triagem; campanha anterior; rotinas de exemplo.

import 'fake-indexeddb/auto';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { abrirBanco, salvarContatos, type Banco } from '../src/shared/banco';
import type { Campanha } from '../src/shared/campanha';
import type { ContatoVarrido } from '../src/shared/contatos';
import { dadosVazios } from '../src/shared/crm-store';
import { hojeNoFuso, somarDias } from '../src/shared/datas';
import { chaveContato } from '../src/shared/nomes';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import type { ResultadoCompras } from '../src/shared/servico-compras';
import type { DadosLocais } from '../src/sidepanel/App';
import { limparCacheCompras } from '../src/sidepanel/compras-motor';
import type { CrmPainel } from '../src/sidepanel/crm';
import { Previa } from '../src/sidepanel/Previa';
import { instalarChromeFalso } from './ajuda/chrome-falso';
import { contato, porId } from './ajuda/fabrica';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const hoje = hojeNoFuso(new Date());
const dataHa = (d: number) => somarDias(hoje, -d);
const isoHa = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();
const c = (nome: string, ultimaConversa: string, p: Partial<ContatoVarrido> = {}): ContatoVarrido => ({ chave: chaveContato(nome), nome, rotuloData: 'x', ultimaConversa, revisarData: null, soNumero: false, pareceGrupo: false, temConversa: true, ultimaDeMim: true, duplicado: false, varridoEm: new Date().toISOString(), ...p });

const CONTATOS = [c('CLIENTE Ana', dataHa(60)), c('CLIENTE Bia', dataHa(10)), c('CLIENTE Caio', dataHa(50))];

let db: Banco;
let raiz: Root;
let el: HTMLElement;
let n = 0;
let ultimasCompras: ReturnType<typeof vi.fn>;
let login = true;

function comprasOk(): ResultadoCompras {
  return {
    ok: true,
    valor: {
      em: Date.now(),
      truncado: false,
      itens: [
        { telefone: '84999990001', ultimaCompraEm: isoHa(62), totalPedidos: 3, nomeCliente: 'Ana' },
        { telefone: '84999990002', ultimaCompraEm: isoHa(10), totalPedidos: 1, nomeCliente: 'Bia' },
      ],
    },
  };
}

function montarCrm(): CrmPainel {
  const d = dadosVazios();
  d.etiquetas = [{ id: 'e1', nome: 'Ativo', cor: '#16a34a' }, { id: 'e2', nome: 'Atacado', cor: '#0288d1' }, { id: 'e3', nome: 'Cliente perdido', cor: '#7f1d1d' }];
  d.contatos = porId(
    contato('CLIENTE Ana', { telefone: '5584999990001', etiquetas: ['e1', 'e2'] }),
    contato('CLIENTE Bia', { telefone: '5584999990002', etiquetas: ['e1'] }),
    contato('CLIENTE Caio', { etiquetas: ['e1', 'e3'] }), // sem telefone
  );
  const repo = Object.assign(new RepositorioLocal(), {
    conta: async () => ({ baseUrl: 'x', usuario: login ? { id: 7, name: 'Ana', email: 'a@b.c', role: 'user' } : null, pendentes: 0, falhas: [], sincronizadoEm: null }),
    ultimasCompras,
  });
  return { dados: d, agora: new Date(), repo, fazer: async (op: (r: unknown) => unknown) => op(repo), recarregar: async () => undefined } as unknown as CrmPainel;
}

async function montar(extra: Partial<DadosLocais> = {}, crm: CrmPainel = montarCrm()) {
  const dados: DadosLocais = { contatos: CONTATOS, campanhas: [], envios: [], naoEnviar: [], ...extra };
  await salvarContatos(db, dados.contatos);
  el = document.createElement('div');
  document.body.append(el);
  raiz = createRoot(el);
  await act(async () => {
    raiz.render(createElement(Previa, { db, dados, crm, aoAprovar: async () => undefined }));
  });
  await esperar(30);
}

const esperar = (ms: number) => act(async () => new Promise<void>((ok) => setTimeout(ok, ms)));
const texto = () => (el.textContent ?? '').replace(/\s+/g, ' ');
const contador = () => (el.querySelector('[data-contador-ao-vivo]')?.textContent ?? '').replace(/\s+/g, ' ');
const botao = (t: string) => {
  const b = [...el.querySelectorAll('button')].find((x) => (x.textContent ?? '').includes(t));
  if (!b) throw new Error(`botão não encontrado: ${t}`);
  return b as HTMLButtonElement;
};
async function clicar(t: string | HTMLElement) {
  await act(async () => (typeof t === 'string' ? botao(t) : t).click());
  await esperar(20);
}
async function escolher(select: HTMLSelectElement, valor: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set?.call(select, valor);
    select.dispatchEvent(new Event('change', { bubbles: true }));
  });
  await esperar(10);
}
async function digitar(input: HTMLInputElement, valor: string) {
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set?.call(input, valor);
    input.dispatchEvent(new Event('input', { bubbles: true }));
  });
}
const sel = (rotulo: string) => el.querySelector(`select[aria-label="${rotulo}"]`) as HTMLSelectElement;
const entram = () => Number(/(\d+) entram/.exec(contador())?.[1]);

beforeEach(async () => {
  instalarChromeFalso();
  limparCacheCompras();
  login = true;
  ultimasCompras = vi.fn(async () => comprasOk());
  db = await abrirBanco(`previa-078-${Date.now()}-${(n += 1)}`);
});
afterEach(async () => {
  await act(async () => raiz?.unmount());
  el?.remove();
});

describe('contador ao vivo', () => {
  it('mostra "Com estes filtros: N entram · M para revisar" no topo dos filtros', async () => {
    await montar();
    expect(contador()).toContain('Com estes filtros: 3 entram · 0 para revisar');
    const titulo = [...el.querySelectorAll('h3')].find((h) => h.textContent === 'Filtros');
    expect(titulo?.nextElementSibling?.hasAttribute('data-contador-ao-vivo')).toBe(true); // logo abaixo do título, no topo dos filtros
  });

  it('atualiza 300 ms depois da última mudança (não a cada tecla) e sem nenhuma chamada ao CRM', async () => {
    await montar();
    const campoNome = [...el.querySelectorAll('label')].find((l) => (l.textContent ?? '').startsWith('Nome NÃO contém'))?.querySelector('input') as HTMLInputElement;
    await digitar(campoNome, 'Caio');
    await esperar(100);
    expect(entram()).toBe(3); // ainda não passou o atraso
    await digitar(campoNome, 'Caio,Bia');
    await esperar(150);
    expect(entram()).toBe(3);
    await esperar(300);
    expect(entram()).toBe(1);
    expect(ultimasCompras).not.toHaveBeenCalled();
  });
});

describe('última compra', () => {
  it('sem login: o filtro fica desabilitado, com a explicação, e não restringe nada', async () => {
    login = false;
    await montar();
    expect(sel('Última compra').disabled).toBe(true);
    expect(el.querySelector('[data-compra-sem-login]')?.textContent).toContain('Entre no CRM (aba Dados)');
    expect(entram()).toBe(3);
    expect(ultimasCompras).not.toHaveBeenCalled();
  });

  it('ligar o filtro e mexer em outros filtros NÃO consulta o CRM; quem depende das compras fica em "para revisar" até consultar', async () => {
    await montar();
    await escolher(sel('Última compra'), 'mais-de');
    expect(sel('Prazo da compra').value).toBe('45');
    await esperar(350);
    expect(contador()).toContain('0 entram · 2 para revisar'); // Caio não tem telefone: fora, não revisar
    expect(contador()).toContain('As compras do CRM ainda não foram consultadas');
    await escolher(sel('Prazo da compra'), '90');
    await escolher(sel('Prazo da compra'), '60');
    expect(ultimasCompras).not.toHaveBeenCalled();
  });

  it('o botão Consultar compras faz UMA chamada e o contador passa a usar o cache: 62 dias entra, 10 dias sai, sem telefone sai', async () => {
    await montar();
    await escolher(sel('Última compra'), 'mais-de');
    await clicar('Consultar compras');
    expect(ultimasCompras).toHaveBeenCalledTimes(1);
    await esperar(350);
    expect(contador()).toContain('1 entram · 0 para revisar');
    expect(texto()).toContain('Compras do CRM consultadas às');
    expect(texto()).toContain('sem telefone para conferir compras'); // motivo de Caio
    await escolher(sel('Prazo da compra'), '90'); // mudar o filtro: ninguém comprou há mais de 90 dias
    await esperar(350);
    expect(contador()).toContain('0 entram');
    expect(ultimasCompras).toHaveBeenCalledTimes(1);
  });

  it('Gerar prévia com o filtro ligado consulta UMA vez (cache de 30 min): gerar de novo não chama; Atualizar compras chama', async () => {
    await montar();
    await escolher(sel('Última compra'), 'mais-de');
    await clicar('Gerar prévia');
    expect(ultimasCompras).toHaveBeenCalledTimes(1);
    expect(texto()).toContain('Prévia · 1 marcado');
    expect(texto()).toContain('CLIENTE Ana');
    await clicar('Gerar prévia de novo');
    expect(ultimasCompras).toHaveBeenCalledTimes(1);
    await clicar('Atualizar compras');
    expect(ultimasCompras).toHaveBeenCalledTimes(2);
  });

  it('o CRM falha: o aviso diz por quê e ninguém entra sozinho (quem tem telefone fica em "para revisar")', async () => {
    ultimasCompras.mockResolvedValue({ ok: false, situacao: 'falhou', motivo: 'CRM indisponível (503)' });
    await montar();
    await escolher(sel('Última compra'), 'mais-de');
    await clicar('Consultar compras');
    await esperar(350);
    expect(texto()).toContain('Não consegui consultar as compras (CRM indisponível (503))');
    expect(contador()).toContain('0 entram · 2 para revisar');
    expect(contador()).toContain('Não consegui consultar as compras do CRM');
  });

  it('"Mostrar para revisar quem não tem telefone conhecido": Caio sai de "fora" para "revisar"', async () => {
    await montar();
    await escolher(sel('Última compra'), 'mais-de');
    await clicar('Consultar compras');
    await esperar(350);
    expect(contador()).toContain('1 entram · 0 para revisar');
    const caixa = el.querySelector('input[aria-label="Mostrar para revisar quem não tem telefone conhecido"]') as HTMLInputElement;
    await clicar(caixa);
    await esperar(350);
    expect(contador()).toContain('1 entram · 1 para revisar');
  });
});

describe('tags: todas e nenhuma destas', () => {
  it('"Tem todas" exige as duas; "Sem Cliente perdido" tira o Caio e o motivo aparece', async () => {
    await montar();
    await clicar('Ativo');
    await clicar('Atacado');
    await esperar(350);
    expect(entram()).toBe(3); // qualquer uma: todos têm "Ativo"
    await clicar(el.querySelector('input[name="tags-modo"][type="radio"]:not(:checked)') as HTMLElement);
    await esperar(350);
    expect(entram()).toBe(1); // todas: só a Ana tem Ativo e Atacado
    expect(texto()).toContain('não tem todas as tags (Ativo, Atacado); falta: Atacado');
    await clicar(el.querySelector('input[name="tags-modo"][type="radio"]:not(:checked)') as HTMLElement); // volta para "qualquer uma"
    await clicar('Sem Cliente perdido');
    await esperar(350);
    expect(entram()).toBe(2);
    expect(texto()).toContain('tem a tag que o filtro exclui (Cliente perdido)');
  });
});

describe('grupo da Triagem', () => {
  it('multiescolha usando a mesma Triagem da aba Hoje: Sumido traz quem está há 30+ dias sem conversa', async () => {
    await montar();
    const caixa = [...el.querySelectorAll('[data-filtro-triagem] label')].find((l) => (l.textContent ?? '').includes('Sumido'))?.querySelector('input') as HTMLInputElement;
    await clicar(caixa);
    await esperar(400);
    expect(entram()).toBe(2); // Ana (60 dias) e Caio (50); Bia (10 dias) está em dia
    expect(texto()).toContain('na Triagem em "Em dia" (o filtro pede Sumido)');
    await clicar('Gerar prévia');
    expect(texto()).toContain('Triagem: Sumido'); // o motivo de quem entrou
    expect(ultimasCompras).not.toHaveBeenCalled();
  });
});

describe('resultado de campanha anterior', () => {
  const campanha = (): Campanha =>
    ({
      id: 'c1', nome: 'Reativação', criadaEm: isoHa(5), aprovadaEm: isoHa(5), termoBusca: 'CLIENTE', filtros: {}, modelos: ['Oi'], status: 'concluida', motivoPausa: null,
      itens: [CONTATOS[0], CONTATOS[1]].map((x) => ({ chave: x.chave, nome: x.nome, primeiroNome: x.nome, modelo: 'Oi', status: 'enviado', motivo: null, atualizadoEm: isoHa(5) })),
      problemasSeguidos: 0, ultimoEnvioEm: isoHa(5), intervaloAtualSeg: null,
    }) as unknown as Campanha;

  it('"A última campanha com envios" + Recebeu: entram os dois que receberam; "Não respondeu" só vale quando observado (aqui ninguém foi observado: revisar)', async () => {
    await montar({ campanhas: [campanha()] });
    expect(texto()).toContain('A última campanha com envios (Reativação)');
    expect(texto()).toContain('só vale quando a extensão observou');
    await escolher(sel('Campanha anterior'), 'ultima');
    await escolher(sel('Resultado da campanha'), 'recebeu');
    await esperar(400);
    expect(contador()).toContain('2 entram');
    await escolher(sel('Resultado da campanha'), 'nao-respondeu');
    await esperar(400);
    expect(contador()).toContain('0 entram · 2 para revisar');
    expect(texto()).toContain('a extensão ainda não observou se respondeu');
    expect(texto()).toContain('não estava em "Reativação'); // Caio
  });
});

describe('rotinas de exemplo', () => {
  const abrirExemplos = () => el.querySelector('[data-rotinas-exemplo]') as HTMLElement;

  it('os 4 modelos existem, sem emoji, e clicar só carrega filtros e texto: nada de prévia, nada enviado, nenhuma chamada ao CRM', async () => {
    await montar();
    const nomes = [...abrirExemplos().querySelectorAll('button')].map((b) => b.textContent ?? '').filter((t) => !t.includes('×'));
    expect(nomes).toHaveLength(4);
    for (const t of nomes) expect(t).not.toMatch(/\p{Extended_Pictographic}/u);
    await clicar([...abrirExemplos().querySelectorAll('button')].find((b) => (b.textContent ?? '').includes('Negociação parada')) as HTMLElement);
    expect(el.querySelector('[data-aviso-rotina]')?.textContent).toContain('Modelo "Negociação parada" carregado');
    expect(texto()).not.toContain('Prévia ·');
    const caixa = [...el.querySelectorAll('[data-filtro-triagem] label')].find((l) => (l.textContent ?? '').includes('Negociação parada'))?.querySelector('input') as HTMLInputElement;
    expect(caixa.checked).toBe(true);
    expect(ultimasCompras).not.toHaveBeenCalled();
  });

  it('"Reposição": carrega "Comprou há mais de 45 dias" (com login) sem consultar; sem login avisa e não carrega', async () => {
    await montar();
    await clicar([...abrirExemplos().querySelectorAll('button')].find((b) => (b.textContent ?? '').includes('Reposição')) as HTMLElement);
    expect(sel('Última compra').value).toBe('mais-de');
    expect(sel('Prazo da compra').value).toBe('45');
    expect(ultimasCompras).not.toHaveBeenCalled();
    await act(async () => raiz.unmount());
    el.remove();
    login = false;
    await montar();
    await clicar([...abrirExemplos().querySelectorAll('button')].find((b) => (b.textContent ?? '').includes('Reposição')) as HTMLElement);
    expect(el.querySelector('[data-aviso-rotina]')?.textContent).toContain('Esta rotina usa as compras do CRM');
    expect(sel('Última compra').value).toBe('');
  });

  it('o número ao lado do modelo é "—" quando falta o dado (compras ainda não consultadas) e real quando dá para saber', async () => {
    await montar();
    const chip = (t: string) => [...abrirExemplos().querySelectorAll('button')].find((b) => (b.textContent ?? '').includes(t))?.textContent ?? '';
    expect(chip('Reposição')).toContain('—');
    expect(chip('Segundo toque')).toContain('—'); // não há campanha enviada
  });
});
