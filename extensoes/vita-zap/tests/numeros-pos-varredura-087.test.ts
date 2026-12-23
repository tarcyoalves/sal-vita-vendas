// @vitest-environment jsdom
//
// 0.7.87: "Depois da varredura, buscar os números que faltam (clientes e transportes)". Quem entra, teto de 25, pausa, Parar, resumo, trava de ocupação,
// só leitura, e a aba Varredura de ponta a ponta (WhatsApp falso por mock do pedido). Nomes e números fictícios.

import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { abrirBanco, type Banco } from '../src/shared/banco';
import type { Etiqueta } from '../src/shared/crm-tipos';
import { hashDoNome, telefoneCanonico } from '../src/shared/equipe';
import type { PedidoConteudo, RespostaConteudo } from '../src/shared/mensagens';
import { alvosPosVarredura, ehAlvoDeTransporte, TETO_NUMEROS_POS_VARREDURA, textoNumerosPosVarredura } from '../src/shared/numeros-pos-varredura';
import { estadoTransporteVazio, type EstadoTransporte, type Transportador } from '../src/shared/transporte-base';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import type { DadosLocais } from '../src/sidepanel/App';
import type { CrmPainel } from '../src/sidepanel/crm';
import { buscarNumerosPosVarredura } from '../src/sidepanel/numeros-pos-varredura';
import { guardarTelefoneDoContato } from '../src/sidepanel/memoria-crm';
import { liberar, tentarTravar } from '../src/sidepanel/trava-whatsapp';
import { Varredura } from '../src/sidepanel/Varredura';
import { instalarChromeFalso, type ChromeFalso } from './ajuda/chrome-falso';
import { contato, gravadoPorNome, porId } from './ajuda/fabrica';

vi.mock('../src/sidepanel/whatsapp', () => ({ pedir: vi.fn() }));
import { pedir as pedirAoWhatsApp } from '../src/sidepanel/whatsapp';

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const RAIZ = join(__dirname, '..');
const ETQ_CLIENTE: Etiqueta = { id: 'e-cli', nome: 'Sal refinado', cor: '#16a34a', crmId: 1 };
const ETQ_INTERNA: Etiqueta = { id: 'e-int', nome: 'Pessoal', cor: '#455a64' };

const transportador = (nome: string, extra: Partial<Transportador> = {}): Transportador => ({ nomeHash: hashDoNome(nome), nome, tipo: 'transportadora', regioes: [], origem: 'nome', atualizadoEm: 1000, ...extra });
const transporteCom = (...ts: Transportador[]): EstadoTransporte => ({ ...estadoTransporteVazio(), itens: Object.fromEntries(ts.map((t) => [t.nomeHash, t])) });
const clientes = (qtd: number) => Array.from({ length: qtd }, (_, i) => contato(`Cli ${String(i).padStart(2, '0')} CLIENTE`, { etiquetas: ['e-cli'], ultimoContatoEm: 1_000_000 - i }));

describe('quem entra na busca do fim da varredura', () => {
  it('clientes (etiqueta de cliente, fase ou lead) sem número primeiro; depois transportadoras e motoristas sem número; sem duplicar quem está nos dois', () => {
    const ana = contato('Ana CLIENTE', { etiquetas: ['e-cli'] });
    const beto = contato('Beto CLIENTE', { fase: 'negociando' });
    const caio = contato('Caio CLIENTE', { etiquetas: ['e-cli'], telefone: '5584999990000' });
    const duda = contato('Duda CLIENTE', { etiquetas: ['e-int'] });
    const transp = transporteCom(
      transportador('Rapido Norte Transportes'),
      transportador('Joao Motorista', { tipo: 'motorista', atualizadoEm: 3000 }),
      transportador('Com Telefone Transportes', { telefone: '5584999991111' }),
      transportador('Excluido Transportes'),
      transportador('Ana CLIENTE'), // mesmo nome de um cliente: entra uma vez só
    );
    transp.excluidos = [hashDoNome('Excluido Transportes')];
    const r = alvosPosVarredura({ contatos: porId(ana, beto, caio, duda), etiquetas: [ETQ_CLIENTE, ETQ_INTERNA] }, undefined, transp);
    expect(r.map((a) => `${a.origem}:${a.nome}`)).toEqual(['carteira:Ana CLIENTE', 'carteira:Beto CLIENTE', 'transporte:Joao Motorista', 'transporte:Rapido Norte Transportes']);
    expect(r.filter((a) => a.origem === 'transporte').every((a) => ehAlvoDeTransporte(a.contatoId))).toBe(true);
    expect(r.find((a) => a.nome === 'Joao Motorista')?.porque).toContain('motorista');
  });

  it('sem CRM local nem base de Transportes: lista vazia', () => {
    expect(alvosPosVarredura(null, undefined, null)).toEqual([]);
  });

  it('o resumo diz "Números: N achados, M ficaram para a próxima"', () => {
    expect(textoNumerosPosVarredura({ achados: 8, tentados: 25, ficaram: 3, parou: false, aviso: null, naoAchados: 0 })).toBe('Números: 8 achados, 3 ficaram para a próxima.');
    expect(textoNumerosPosVarredura({ achados: 1, tentados: 2, ficaram: 1, parou: false, aviso: null, naoAchados: 0 })).toBe('Números: 1 achado, 1 ficou para a próxima.');
    expect(textoNumerosPosVarredura({ achados: 0, tentados: 4, ficaram: 0, parou: false, aviso: null, naoAchados: 4 })).toBe('Números: 0 achados, 0 ficaram para a próxima (4 sem número visível).');
    expect(textoNumerosPosVarredura({ achados: 2, tentados: 5, ficaram: 20, parou: true, aviso: null, naoAchados: 0 })).toBe('Números: 2 achados, 20 ficaram para a próxima (parei a pedido seu).');
  });
});

describe('motor: teto de 25, pausa humana, Parar, só leitura', () => {
  const alvosDe = (qtd: number) => alvosPosVarredura({ contatos: porId(...clientes(qtd)), etiquetas: [ETQ_CLIENTE] }, undefined, null);
  let pedidos: PedidoConteudo[];
  let pausas: number[];
  const montar = (extra: Partial<Parameters<typeof buscarNumerosPosVarredura>[0]> = {}) => ({
    pedir: async (p: PedidoConteudo): Promise<RespostaConteudo> => {
      pedidos.push(p);
      return { ok: true, telefone: `55849999${String(pedidos.length).padStart(5, '0')}` };
    },
    aleatorio: () => 0.5,
    esperar: async (ms: number) => void pausas.push(ms),
    guardarDoContato: async () => 'guardado' as const,
    guardarDoTransporte: async () => undefined,
    lerTransporte: async () => null,
    ...extra,
  });
  beforeEach(() => {
    pedidos = [];
    pausas = [];
  });

  it('40 pessoas sem número: abre só 25, uma por vez, só com o pedido lerTelefone, pausa de 3 a 7 s entre elas, e diz que 15 ficaram para a próxima', async () => {
    expect(TETO_NUMEROS_POS_VARREDURA).toBe(25);
    const r = await buscarNumerosPosVarredura(montar(), alvosDe(40));
    expect(pedidos).toHaveLength(25);
    expect(pedidos.every((p) => p.tipo === 'lerTelefone')).toBe(true);
    expect(r).toMatchObject({ achados: 25, tentados: 25, ficaram: 15, parou: false });
    expect(textoNumerosPosVarredura(r)).toBe('Números: 25 achados, 15 ficaram para a próxima.');
    expect(pausas).toHaveLength(24); // entre uma e outra, nunca depois da última
    expect(pausas.every((ms) => ms >= 3000 && ms <= 7000)).toBe(true);
  });

  it('20 pessoas: abre as 20 e nada fica para depois', async () => {
    const r = await buscarNumerosPosVarredura(montar(), alvosDe(20));
    expect(r).toMatchObject({ achados: 20, ficaram: 0 });
  });

  it('Parar no meio: para antes da próxima conversa e conta quantas ficaram', async () => {
    let parar = false;
    const r = await buscarNumerosPosVarredura(
      montar({
        pedir: async (p) => {
          pedidos.push(p);
          if (pedidos.length === 3) parar = true;
          return { ok: true, telefone: `55849999${String(pedidos.length).padStart(5, '0')}` };
        },
      }),
      alvosDe(40),
      { parar: () => parar },
    );
    expect(pedidos).toHaveLength(3);
    expect(r).toMatchObject({ achados: 3, tentados: 3, ficaram: 37, parou: true });
    expect(textoNumerosPosVarredura(r)).toContain('parei a pedido seu');
  });

  it('número que o WhatsApp não mostrou ou conversa que não existe: conta como não achado e segue; erro geral (WhatsApp ocupado) para a rodada', async () => {
    let i = 0;
    const r = await buscarNumerosPosVarredura(
      montar({
        pedir: async (p) => {
          pedidos.push(p);
          i += 1;
          if (i === 1) return { ok: false, codigo: 'nao_encontrado', erro: 'sem conversa' };
          if (i === 2) return { ok: true };
          if (i === 4) return { ok: false, codigo: 'ocupado', erro: 'o WhatsApp está ocupado' };
          return { ok: true, telefone: '5584999990001' };
        },
      }),
      alvosDe(10),
    );
    expect(pedidos).toHaveLength(4);
    expect(r).toMatchObject({ achados: 1, parou: true, aviso: 'o WhatsApp está ocupado', ficaram: 6 });
    expect(r.naoAchados).toBe(3);
  });

  it('transportadora: o número entra pela base de Transportes; número que já é de OUTRO transportador não é gravado', async () => {
    const guardados: Array<[string, string]> = [];
    const base = transporteCom(transportador('Norte Transportes'), transportador('Sul Transportes'), transportador('Leste Transportes', { telefone: '5584999990001' }));
    const alvos = alvosPosVarredura(null, undefined, base);
    expect(alvos.map((a) => a.nome).sort()).toEqual(['Norte Transportes', 'Sul Transportes']);
    const r = await buscarNumerosPosVarredura(
      montar({
        pedir: async (p) => ({ ok: true, telefone: p.tipo === 'lerTelefone' && p.nome === 'Norte Transportes' ? '5584999990001' : '5584999990002' }),
        guardarDoTransporte: async (nome, tel) => void guardados.push([nome, tel]),
        lerTransporte: async () => base,
      }),
      alvos,
    );
    expect(guardados).toEqual([['Sul Transportes', telefoneCanonico('5584999990002')]]);
    expect(r.achados).toBe(1);
    expect(r.naoAchados).toBe(1);
  });

  it('o motor novo e a aba Varredura não digitam, colam, limpam a caixa nem enviam; só o pedido lerTelefone (via o motor que já existe)', () => {
    for (const arq of ['src/sidepanel/numeros-pos-varredura.ts', 'src/shared/numeros-pos-varredura.ts']) {
      const fonte = readFileSync(join(RAIZ, arq), 'utf8').replace(/\/\/.*$/gm, '');
      expect(fonte, arq).not.toMatch(/colar|abrirEColar|digitar|limparCaixa|enviarMensagem|tipo:\s*'/);
    }
    const motor = readFileSync(join(RAIZ, 'src/sidepanel/buscar-telefones-motor.ts'), 'utf8');
    expect(motor.match(/tipo:\s*'(\w+)'/g)).toEqual(["tipo: 'lerTelefone'"]);
    const v = readFileSync(join(RAIZ, 'src/sidepanel/Varredura.tsx'), 'utf8');
    expect(v).not.toMatch(/tipo:\s*'(abrirEColar|enviar|colar)/);
  });
});

describe('aba Varredura: busca de números depois da varredura', () => {
  let db: Banco;
  let raiz: Root;
  let el: HTMLElement;
  let chrome: ChromeFalso;
  let n = 0;
  const texto = () => (el.textContent ?? '').replace(/\s+/g, ' ');
  const botao = (t: string) => [...el.querySelectorAll('button')].find((b) => (b.textContent ?? '').includes(t)) as HTMLButtonElement | undefined;
  async function esperarAte(cond: () => boolean, ms = 4000) {
    const fim = Date.now() + ms;
    while (!cond() && Date.now() < fim) await act(async () => new Promise<void>((ok) => setTimeout(ok, 15)));
    if (!cond()) throw new Error(`não chegou lá: ${texto().slice(0, 500)}`);
  }
  let abertos: string[];

  async function montar(contatos: ReturnType<typeof contato>[], opc: { semCrm?: boolean; respostaTelefone?: (nome: string) => RespostaConteudo | Promise<RespostaConteudo>; extraStorage?: Record<string, unknown> } = {}) {
    chrome = instalarChromeFalso({ 'vz.contatos': porId(...contatos), 'vz.etiquetas': [ETQ_CLIENTE, ETQ_INTERNA], ...(opc.extraStorage ?? {}) });
    db = await abrirBanco(`numeros-087-${Date.now()}-${(n += 1)}`);
    abertos = [];
    const pedir = async (p: PedidoConteudo): Promise<RespostaConteudo> => {
      if (p.tipo === 'verificar') return { ok: true, avisos: [] };
      if (p.tipo === 'varrer') return { ok: true, linhas: [], avisos: [] };
      if (p.tipo === 'lerTelefone') {
        abertos.push(p.nome);
        return opc.respostaTelefone?.(p.nome) ?? { ok: true, telefone: `5584999${String(abertos.length).padStart(6, '0')}` };
      }
      return { ok: false, codigo: 'interno', erro: 'pedido inesperado' };
    };
    vi.mocked(pedirAoWhatsApp).mockImplementation(pedir);
    const repo = new RepositorioLocal();
    const crm = { repo, dados: null, agora: new Date(), fazer: async (f: (r: never) => unknown) => f(repo as never), recarregar: async () => undefined };
    el = document.createElement('div');
    document.body.append(el);
    raiz = createRoot(el);
    const dados: DadosLocais = { contatos: [], campanhas: [], envios: [], naoEnviar: [] };
    await act(async () => {
      raiz.render(
        createElement(Varredura, {
          db,
          dados,
          aoMudar: async () => undefined,
          aoContinuar: () => undefined,
          ...(opc.semCrm ? {} : { crm: crm as unknown as CrmPainel }),
          dependenciasConferir: { pedir, esperar: async () => undefined, aleatorio: () => 0 },
        }),
      );
    });
  }
  const varrer = async () => {
    await esperarAte(() => botao('Varrer conversas')?.disabled === false); // máquina ocupada: o botão pode demorar a aparecer
    await act(async () => botao('Varrer conversas')!.click());
  };

  beforeEach(() => {
    localStorage.clear();
    liberar('telefones');
    liberar('campanha');
    liberar('conferencia');
  });
  afterEach(async () => {
    await act(async () => raiz?.unmount());
    el?.remove();
    liberar('telefones');
    liberar('campanha');
    vi.mocked(pedirAoWhatsApp).mockReset();
  });

  it('a opção vem LIGADA por padrão, com a frase "só abre para ler" e o teto, e a escolha é guardada', async () => {
    await montar([]);
    const caixa = el.querySelector('[data-testid="numeros-depois"]') as HTMLInputElement;
    expect(texto()).toContain('Depois da varredura, buscar os números que faltam (clientes e transportes)');
    expect(texto()).toContain('Só abre as conversas para ler o número: não escreve nem envia nada. Vai até 25 conversas por varredura');
    expect(caixa.checked).toBe(true);
    await act(async () => caixa.click());
    expect(localStorage.getItem('vitaZap:numerosDepois')).toBe('0');
  });

  it('no fim da varredura abre quem importa e não tem número, grava o número no contato e mostra "Números: N achados, M ficaram para a próxima"', async () => {
    const lista = clientes(30);
    await montar(lista);
    await varrer();
    await esperarAte(() => texto().includes('Números: 25 achados, 5 ficaram para a próxima.'));
    expect(abertos).toHaveLength(25);
    const gravados = lista.map((c) => gravadoPorNome(chrome, c.nome)).filter((c) => c?.telefone);
    expect(gravados).toHaveLength(25);
  });

  it('com a opção desligada nenhuma conversa é aberta para ler número', async () => {
    await montar(clientes(3));
    await act(async () => (el.querySelector('[data-testid="numeros-depois"]') as HTMLInputElement).click());
    await varrer();
    await act(async () => new Promise<void>((ok) => setTimeout(ok, 150)));
    expect(abertos).toHaveLength(0);
    expect(texto()).not.toContain('Números:');
  });

  it('WhatsApp ocupado com outra coisa (trava de ocupação): não busca e avisa o motivo', async () => {
    await montar(clientes(3));
    expect(tentarTravar('campanha')).toBe(true);
    await varrer();
    await esperarAte(() => texto().includes('Não busquei os números agora'));
    expect(texto()).toContain('uma campanha está enviando');
    expect(abertos).toHaveLength(0);
  });

  it('o botão Parar interrompe a busca e o resumo diz quantos ficaram', async () => {
    await montar(clientes(10), {
      respostaTelefone: async () => {
        if (abertos.length === 3) {
          await act(async () => new Promise<void>((ok) => setTimeout(ok, 30))); // deixa o React desenhar o botão Parar
          (el.querySelector('[data-testid="numeros-parar"]') as HTMLButtonElement | null)?.click();
        }
        return { ok: true, telefone: `5584999${String(abertos.length).padStart(6, '0')}` };
      },
    });
    await varrer();
    await esperarAte(() => texto().includes('Números:'));
    expect(texto()).toMatch(/Números: \d+ achados?, \d+ ficaram? para a próxima \(parei a pedido seu\)/);
    expect(abertos.length).toBeLessThan(10);
  });

  it('durante a busca de números o botão "Pausar varredura" CONTINUA na tela, para tudo, e não dá para começar outra varredura junto', async () => {
    let viuPausar = false;
    let varrerTravado = false;
    await montar(clientes(10), {
      respostaTelefone: async () => {
        if (abertos.length === 2) {
          await act(async () => new Promise<void>((ok) => setTimeout(ok, 30)));
          const pausar = el.querySelector('[data-testid="pausar-etapas-do-fim"]') as HTMLButtonElement | null;
          viuPausar = (pausar?.textContent ?? '').includes('Pausar varredura');
          varrerTravado = [...el.querySelectorAll('button')].some((b) => (b.textContent ?? '').includes('Varrendo') && b.disabled);
          pausar?.click();
        }
        return { ok: true, telefone: `5584999${String(abertos.length).padStart(6, '0')}` };
      },
    });
    await varrer();
    await esperarAte(() => texto().includes('Números:'));
    expect(viuPausar).toBe(true);
    expect(varrerTravado).toBe(true);
    expect(abertos.length).toBeLessThan(10);
    expect(el.querySelector('[data-testid="pausar-etapas-do-fim"]')).toBeNull();
    expect(botao('Varrer conversas')?.disabled).toBe(false);
  });

  it('ninguém precisa de número: diz isso em vez de abrir conversa', async () => {
    await montar([contato('Zé CLIENTE')]);
    await varrer();
    await esperarAte(() => texto().includes('nenhum cliente nem transporte está sem número'));
    expect(abertos).toHaveLength(0);
  });

  it('sem o CRM local no painel: a varredura funciona como sempre e não busca número', async () => {
    await montar(clientes(2), { semCrm: true });
    await varrer();
    await act(async () => new Promise<void>((ok) => setTimeout(ok, 150)));
    expect(abertos).toHaveLength(0);
  });

  it('o número lido de um contato que já tem telefone igual ao de outro contato não é gravado (nunca junta contatos sozinho)', async () => {
    const a = contato('Ana CLIENTE', { etiquetas: ['e-cli'] });
    const b = contato('Bia CLIENTE', { etiquetas: ['e-cli'], telefone: '5584999990050' });
    await montar([a, b], { respostaTelefone: () => ({ ok: true, telefone: '5584999990050' }) });
    const r = await guardarTelefoneDoContato(new RepositorioLocal(), a.id, '5584999990050');
    expect(r).toBe('de-outro-contato');
    await varrer();
    await esperarAte(() => texto().includes('Números:'));
    expect(gravadoPorNome(chrome, 'Ana CLIENTE')?.telefone).toBeUndefined();
  });
});
