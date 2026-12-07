// @vitest-environment jsdom
//
// 0.7.83: (1) leitura do painel "Dados do contato" em várias formas de HTML (número dentro de span com filhos, marcas invisíveis, "~", title/aria-label) e
// recusa de grupo; (2) por que o painel não abria sozinho (nome com "Cliente" em qualquer caixa, contato achado, marca antiga, travas); (3) leitura que falha
// não bloqueia por 7 dias; (4) o botão "Ler telefone desta conversa" da faixa. HTML sintético; dados fictícios.

import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { gerarRetrato } from '../src/content/retrato';
import { TEMPOS_DADOS, lerDadosDoContato, telefoneDoPainelDeDados } from '../src/content/crm/dados-do-contato';
import { TelefoneAutomatico } from '../src/content/crm/telefone-automatico';
import { esquecerOcupacao, marcarOcupado } from '../src/content/ocupacao';
import { acharContato } from '../src/shared/crm-contatos';
import { chaveDaConversa, ehContatoCliente } from '../src/shared/crm-regras';
import { CHAVES_CRM } from '../src/shared/crm-remoto';
import { dadosVazios } from '../src/shared/crm-store';
import type { DadosCrm } from '../src/shared/crm-tipos';
import { telefoneSoDoTexto } from '../src/shared/telefone';
import { JANELA_FALHA_MS, marcarLeitura, normalizarMapaTelefone, podeAbrirDados, type LeituraDados } from '../src/shared/telefone-auto';
import { instalarChromeFalso } from './ajuda/chrome-falso';
import { contato, porId } from './ajuda/fabrica';
import { montarWhatsAppComBusca } from './ajuda/whatsapp-busca-falso';
import { montarWhatsApp } from './ajuda/whatsapp-falso';

const DIA = 86_400_000;
const AGORA = Date.parse('2026-12-07T15:00:00Z');

/** Monta uma conversa aberta e, ao lado, um painel "Dados do contato" com o HTML dado. */
function comPainel(htmlDoPainel: string, aria = 'Dados do contato'): void {
  montarWhatsApp([{ nome: 'Ana Cliente', data: '11:40', previa: 'x' }], 'Ana Cliente');
  const d = document.createElement('div');
  d.setAttribute('data-testid', 'contact-info-drawer');
  d.setAttribute('aria-label', aria);
  d.innerHTML = htmlDoPainel;
  document.getElementById('app')!.append(d);
}

beforeEach(() => instalarChromeFalso());
afterEach(() => esquecerOcupacao());

describe('o texto é só um telefone?', () => {
  it('aceita +DDI com marcas invisíveis, espaços especiais e "~"; recusa texto com mais coisa ou dois números', () => {
    expect(telefoneSoDoTexto('+55 84 99999-0000')).toBe('5584999990000');
    expect(telefoneSoDoTexto('‎+55 84 99999-0000‏')).toBe('5584999990000');
    expect(telefoneSoDoTexto('~ +55 84 99999-0000')).toBe('5584999990000');
    expect(telefoneSoDoTexto('~+55 84 99999-0000')).toBe('5584999990000');
    expect(telefoneSoDoTexto('+1 415 555 0100')).toBe('14155550100');
    expect(telefoneSoDoTexto('Telefone +55 84 99999-0000')).toBeNull();
    expect(telefoneSoDoTexto('+55 84 99999-0000 +55 84 98888-0000')).toBeNull();
    expect(telefoneSoDoTexto('84 99999-0000')).toBeNull(); // sem "+": não é o formato do painel
    expect(telefoneSoDoTexto('')).toBeNull();
  });
});

describe('painel "Dados do contato" em várias formas', () => {
  const formas: Array<[string, string]> = [
    ['folha simples (como antes)', '<div><span>Ana</span><span>+55 84 99999-0000</span></div>'],
    ['span com filhos', '<div><span class="a"><span>+55</span><span> 84 99999-0000</span></span></div>'],
    ['número dentro de span dentro de span dentro de div', '<section><div><div><span><span dir="auto">+55 84 99999-0000</span></span></div></div></section>'],
    ['marcas LRM/RLM', '<span>‎+55 84 99999-0000‏</span>'],
    ['espaços especiais (sem quebra e estreito)', '<span>+55 84 99999-0000</span><span>+55 84 99999 0000</span>'],
    ['"~" na frente', '<span>~ +55 84 99999-0000</span>'],
    ['só no title', '<div title="+55 84 99999-0000"></div>'],
    ['só no aria-label', '<button aria-label="+55 84 99999-0000"></button>'],
  ];
  for (const [nome, html] of formas) {
    it(`lê: ${nome}`, () => {
      comPainel(html);
      expect(telefoneDoPainelDeDados()).toBe('5584999990000');
    });
  }

  it('não lê: bloco grande com o número no meio de outro texto, nem rótulo "Telefone +55..."', () => {
    comPainel('<div><span>Telefone +55 84 99999-0000</span><p>Recado: ligue depois</p></div>');
    expect(telefoneDoPainelDeDados()).toBeNull();
  });

  it('GRUPO: o painel lista participantes e nenhum número é devolvido', () => {
    comPainel('<h2>Dados do grupo</h2><div>Participantes</div><span>+55 84 99999-0000</span><span>+55 84 98888-0000</span>');
    expect(telefoneDoPainelDeDados()).toBeNull();
    comPainel('<h2>Group info</h2><span>+55 84 99999-0000</span>');
    expect(telefoneDoPainelDeDados()).toBeNull();
  });

  it('leitura ativa: painel que mostra o número dentro de span com filhos abre, lê e fecha', async () => {
    Object.assign(TEMPOS_DADOS, { abrir: 300, ler: 300 });
    const wa = montarWhatsAppComBusca([{ nome: 'Ana Cliente', telefone: '5584999990000', conversa: true }], {});
    (document.querySelector('[data-nome="Ana Cliente"]') as HTMLElement).click();
    const r = await lerDadosDoContato();
    expect(r).toEqual({ telefone: '5584999990000', motivo: 'ok' });
    expect(wa.drawerAberto()).toBe(false);
  });

  it('leitura ativa sem painel: diz o motivo ("painel não abriu") e o painel que abriu sem número ("não achei número")', async () => {
    Object.assign(TEMPOS_DADOS, { abrir: 250, ler: 250 });
    const wa = montarWhatsAppComBusca([{ nome: 'Ana Cliente', telefone: '5584999990000', conversa: true }], { painel: 'nenhum' });
    (document.querySelector('[data-nome="Ana Cliente"]') as HTMLElement).click();
    expect(await lerDadosDoContato()).toEqual({ telefone: null, motivo: 'painel-nao-abriu' });
    wa.eventos.length = 0;
    const wa2 = montarWhatsAppComBusca([{ nome: 'Ana Cliente', telefone: '5584999990000', conversa: true }], { mostraTelefone: false });
    (document.querySelector('[data-nome="Ana Cliente"]') as HTMLElement).click();
    expect(await lerDadosDoContato()).toEqual({ telefone: null, motivo: 'sem-numero' });
    expect(wa2.drawerAberto()).toBe(false);
  });
});

describe('por que o painel não abria sozinho (conversa "Salvador Cliente Muzambinho Mg")', () => {
  const NOME = 'Salvador Cliente Muzambinho Mg';
  const armazem = new Map<string, unknown>();
  let t = AGORA;
  let lidos = 0;
  let proxima: LeituraDados | string | null = null;
  const estado = () => ({ dados: { ...dadosVazios(), contatos: porId(contato(NOME, { etiquetas: ['e1'] })) }, repo: { lerChave: async (k: string) => armazem.get(k), gravarChave: async (k: string, v: unknown) => void armazem.set(k, JSON.parse(JSON.stringify(v))) } }) as never;
  const novo = () => new TelefoneAutomatico({ estado: estado(), agora: () => t, lerDados: async () => { lidos += 1; return proxima; }, aoMudar: () => undefined, esperaMs: 100 });
  const passar = async (ms: number) => {
    t += ms;
    await new Promise((r) => setTimeout(r, 5));
  };
  const tentar = async (a: TelefoneAutomatico) => {
    a.atualizar({ nome: NOME });
    await passar(150);
    a.atualizar({ nome: NOME });
    await passar(10);
  };

  beforeEach(() => {
    armazem.clear();
    t = AGORA;
    lidos = 0;
    proxima = { telefone: null, motivo: 'sem-numero' };
    montarWhatsApp([{ nome: NOME, data: '11:40', previa: 'x' }], NOME);
  });

  it('"Cliente" em qualquer caixa conta, e o contato é achado pelo nome (não é isso que bloqueia)', () => {
    expect(ehContatoCliente(NOME)).toBe(true);
    expect(ehContatoCliente('SALVADOR CLIENTE MG')).toBe(true);
    expect(acharContato((estado() as unknown as { dados: DadosCrm }).dados, { nome: NOME })?.nome).toBe(NOME);
    expect(chaveDaConversa(NOME)).toBe('salvador cliente muzambinho mg');
  });

  it('com tudo livre, a leitura acontece', async () => {
    const a = novo();
    await tentar(a);
    expect(lidos).toBe(1);
    a.parar();
  });

  it('MARCA ANTIGA da 0.7.80 a 0.7.82 (anotava antes de tentar, sem dizer se deu certo) bloqueava 7 dias; agora vale só 1 dia', async () => {
    const antiga = { 'salvador cliente muzambinho mg': { em: AGORA - 3 * DIA } };
    expect(podeAbrirDados(normalizarMapaTelefone(antiga), 'salvador cliente muzambinho mg', AGORA)).toBe(true); // 3 dias: libera
    armazem.set(CHAVES_CRM.telefoneLido, { 'salvador cliente muzambinho mg': { em: AGORA - 3_600_000 } });
    const a = novo();
    await passar(30);
    await tentar(a);
    expect(lidos).toBe(0); // 1 hora atrás: espera (anti-insistência)
    a.parar();
    await passar(JANELA_FALHA_MS);
    const b = novo();
    await passar(30);
    await tentar(b);
    expect(lidos).toBe(1);
    b.parar();
  });

  it('leitura que FALHOU registra o motivo e tenta de novo em 1 dia (não em 7); leitura boa vale 7 dias', async () => {
    const a = novo();
    await tentar(a);
    expect(lidos).toBe(1);
    expect((armazem.get(CHAVES_CRM.telefoneLido) as Record<string, Record<string, unknown>>)['salvador cliente muzambinho mg']).toMatchObject({ falhou: true, motivo: 'sem-numero' });
    await passar(DIA - 5_000);
    await tentar(a);
    expect(lidos).toBe(1);
    await passar(10_000);
    proxima = { telefone: '5535999990000', motivo: 'ok' };
    await tentar(a);
    expect(lidos).toBe(2);
    const reg = (armazem.get(CHAVES_CRM.telefoneLido) as Record<string, Record<string, unknown>>)['salvador cliente muzambinho mg']!;
    expect(reg.ok).toBe(true);
    expect(reg.falhou).toBeUndefined();
    await passar(6 * DIA);
    await tentar(a);
    expect(lidos).toBe(2); // sucesso: 7 dias
    a.parar();
  });

  it('operação longa, painel segurando o WhatsApp e digitação continuam segurando (nada de abrir painel no meio)', async () => {
    marcarOcupado(true, t);
    const a = novo();
    await tentar(a);
    expect(lidos).toBe(0);
    marcarOcupado(false, t);
    a.parar();
    armazem.set(CHAVES_CRM.travaPainel, { dono: 'conferencia', em: t });
    const b = novo();
    await passar(20);
    await tentar(b);
    expect(lidos).toBe(0);
    b.parar();
  });

  it('telefone já conhecido na conversa sai cedo (nada a abrir): por isso o painel não abre; o número vai ao contato pela faixa/memória, não por aqui', async () => {
    const a = novo();
    a.atualizar({ nome: NOME, telefone: '5535999990000' });
    await passar(150);
    a.atualizar({ nome: NOME, telefone: '5535999990000' });
    await passar(10);
    expect(lidos).toBe(0);
    a.parar();
  });
});

describe('botão "Ler telefone desta conversa": o resultado conta como a leitura do contato', () => {
  it('sucesso vale 7 dias e falha vale 1 dia, para o telefone automático não repetir', async () => {
    const armazem = new Map<string, unknown>();
    const e = { dados: dadosVazios(), repo: { lerChave: async (k: string) => armazem.get(k), gravarChave: async (k: string, v: unknown) => void armazem.set(k, JSON.parse(JSON.stringify(v))) } } as never;
    const a = new TelefoneAutomatico({ estado: e, agora: () => AGORA, lerDados: async () => null, aoMudar: () => undefined });
    a.registrarLeitura({ nome: 'Ana Cliente' }, { telefone: null, motivo: 'painel-nao-abriu' });
    await new Promise((r) => setTimeout(r, 5));
    const m1 = normalizarMapaTelefone(armazem.get(CHAVES_CRM.telefoneLido));
    expect(podeAbrirDados(m1, 'ana cliente', AGORA + DIA - 1)).toBe(false);
    expect(podeAbrirDados(m1, 'ana cliente', AGORA + DIA)).toBe(true);
    a.registrarLeitura({ nome: 'Ana Cliente' }, { telefone: '5584999990000', motivo: 'ok' });
    await new Promise((r) => setTimeout(r, 5));
    const m2 = normalizarMapaTelefone(armazem.get(CHAVES_CRM.telefoneLido));
    expect(podeAbrirDados(m2, 'ana cliente', AGORA + 6 * DIA)).toBe(false);
    expect(marcarLeitura(m2, 'x', AGORA)['x']?.ok).toBeUndefined();
    a.parar();
  });
});

describe('retrato para o suporte com o painel Dados do contato aberto', () => {
  it('inclui o painel (mesmo sem os seletores conhecidos), mostra só a FORMA do número (dígitos viram 0) e nunca o texto', () => {
    montarWhatsApp([{ nome: 'Ana Cliente', data: '11:40', previa: 'x' }], 'Ana Cliente');
    const d = document.createElement('div'); // sem data-testid nem aria-label: o WhatsApp mudou o HTML
    d.innerHTML = '<span><span>+55 84 99999-1234</span></span><span>Maria da Silva</span><button aria-label="+55 84 99999-1234"></button>';
    document.getElementById('app')!.append(d);
    const json = JSON.stringify(gerarRetrato('0.7.83'));
    expect(json).toContain('"gaveta":{');
    expect(json).toContain('[fone:+00 00 00000-0000]');
    expect(json).not.toMatch(/99999|1234|Maria|Silva/);
  });
});
