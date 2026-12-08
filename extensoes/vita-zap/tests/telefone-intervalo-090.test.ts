// @vitest-environment jsdom
//
// 0.7.90: a leitura automática do número acontece no INTERVALO da campanha (a trava do painel traz `livreAte`), a faixa diz por que não leu, a trava velha não segura
// por horas e o Executor nunca abre o próximo contato no meio de uma leitura. Dados fictícios.

import 'fake-indexeddb/auto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { TelefoneAutomatico } from '../src/content/crm/telefone-automatico';
import { FaixaLead } from '../src/content/crm/faixa-lead';
import { esperarFimDaLeitura, esquecerOcupacao, lendoDadosAgora, marcarLendoDados, marcarOcupado } from '../src/content/ocupacao';
import { CHAVES_CRM } from '../src/shared/crm-remoto';
import { dadosVazios } from '../src/shared/crm-store';
import { abrirBanco, salvarConfig } from '../src/shared/banco';
import type { Campanha } from '../src/shared/campanha';
import { FILTROS_PADRAO } from '../src/shared/filtros';
import { CONFIG_PADRAO } from '../src/shared/politica';
import { decidirLeituraAutomatica, TEXTO_MOTIVO_ESPERA, VALIDADE_TRAVA_PAINEL_MS, type EntradaDecisaoLeitura } from '../src/shared/telefone-auto';
import { Executor } from '../src/sidepanel/executor';
import { definirLivreAte, liberar, livreAteDoIntervalo, tentarTravar } from '../src/sidepanel/trava-whatsapp';
import { montarWhatsApp } from './ajuda/whatsapp-falso';

const T0 = Date.parse('2026-12-08T15:00:00Z');
const base = (o: Partial<EntradaDecisaoLeitura> = {}): EntradaDecisaoLeitura => ({ agora: T0, digitando: false, podeAbrir: true, ultimaFoiSucesso: false, emAndamento: false, terminouEm: 0, trava: null, ...o });

describe('decidirLeituraAutomatica (pura)', () => {
  it('livre: lê', () => {
    expect(decidirLeituraAutomatica(base())).toEqual({ ler: true });
  });
  it('no intervalo da campanha com 12 s de folga ou mais, lê; a janela de 3 min depois da última operação não bloqueia', () => {
    const trava = { dono: 'reativacao', em: T0 - 1000, livreAte: T0 + 12_000 };
    expect(decidirLeituraAutomatica(base({ trava, terminouEm: T0 - 5000 }))).toEqual({ ler: true });
  });
  it('sem folga (menos de 12 s) ou sem livreAte: não lê e diz que espera a campanha', () => {
    expect(decidirLeituraAutomatica(base({ trava: { dono: 'reativacao', em: T0, livreAte: T0 + 11_999 } }))).toEqual({ ler: false, motivo: 'campanha' });
    expect(decidirLeituraAutomatica(base({ trava: { dono: 'campanha', em: T0 } }))).toEqual({ ler: false, motivo: 'campanha' });
    expect(decidirLeituraAutomatica(base({ trava: { dono: 'triagem', em: T0 } }))).toEqual({ ler: false, motivo: 'painel' });
  });
  it('livreAte nunca vale com operação em andamento agora no content', () => {
    expect(decidirLeituraAutomatica(base({ emAndamento: true, trava: { dono: 'reativacao', em: T0, livreAte: T0 + 40_000 } }))).toEqual({ ler: false, motivo: 'operacao' });
  });
  it('operação que acabou há menos de 3 min bloqueia (sem livreAte); passou 3 min, lê', () => {
    expect(decidirLeituraAutomatica(base({ terminouEm: T0 - 60_000 }))).toEqual({ ler: false, motivo: 'operacao-recente' });
    expect(decidirLeituraAutomatica(base({ terminouEm: T0 - 181_000 }))).toEqual({ ler: true });
  });
  it('trava velha (sem renovação há 10 min ou mais) não bloqueia; renovada bloqueia', () => {
    expect(decidirLeituraAutomatica(base({ trava: { dono: 'campanha', em: T0 - VALIDADE_TRAVA_PAINEL_MS } }))).toEqual({ ler: true });
    expect(decidirLeituraAutomatica(base({ trava: { dono: 'campanha', em: T0 - VALIDADE_TRAVA_PAINEL_MS + 1000 } }))).toEqual({ ler: false, motivo: 'campanha' });
    // livreAte de uma trava velha também não vale (e não bloqueia)
    expect(decidirLeituraAutomatica(base({ trava: { dono: 'campanha', em: T0 - 3_600_000, livreAte: T0 + 60_000 } }))).toEqual({ ler: true });
  });
  it('motivos: já tentei / já li / digitando', () => {
    expect(decidirLeituraAutomatica(base({ podeAbrir: false }))).toEqual({ ler: false, motivo: 'ja-tentei' });
    expect(decidirLeituraAutomatica(base({ podeAbrir: false, ultimaFoiSucesso: true }))).toEqual({ ler: false, motivo: 'ja-li' });
    expect(decidirLeituraAutomatica(base({ digitando: true }))).toEqual({ ler: false, motivo: 'digitando' });
  });
});

describe('TelefoneAutomatico: intervalo da campanha, motivo e espera da leitura', () => {
  let t = T0;
  const armazem = new Map<string, unknown>();
  let lidos = 0;
  const estadoFalso = () => ({ dados: dadosVazios(), repo: { lerChave: async (k: string) => armazem.get(k), gravarChave: async (k: string, v: unknown) => void armazem.set(k, JSON.parse(JSON.stringify(v))) } }) as never;
  let aoMudar = 0;
  const novo = (lerDados?: () => Promise<string | null>) => new TelefoneAutomatico({ estado: estadoFalso(), agora: () => t, lerDados: lerDados ?? (async () => { lidos += 1; return '5584999990000'; }), aoMudar: () => { aoMudar += 1; }, esperaMs: 100 });
  const ref = { nome: 'Nutri Rural Cristian Cliente' };
  const passar = async (ms: number) => {
    t += ms;
    await new Promise((r) => setTimeout(r, 5));
  };
  const rodar = async (a: TelefoneAutomatico) => {
    a.atualizar(ref);
    await passar(150);
    a.atualizar(ref);
    await passar(20);
    a.atualizar(ref); // a trava foi relida: decide de novo
    await passar(20);
  };

  beforeEach(() => {
    t = T0;
    armazem.clear();
    lidos = 0;
    aoMudar = 0;
    esquecerOcupacao();
    montarWhatsApp([{ nome: ref.nome, data: '14:55', previa: 'x' }], ref.nome);
  });

  it('campanha no intervalo com folga: lê o número (mesmo com operação que acabou há pouco)', async () => {
    marcarOcupado(true, t);
    marcarOcupado(false, t - 1000);
    armazem.set(CHAVES_CRM.travaPainel, { dono: 'reativacao', em: t, livreAte: t + 40_000 });
    const a = novo();
    await rodar(a);
    expect(lidos).toBe(1);
    a.parar();
  });

  it('campanha sem folga ou sem livreAte: não lê e a faixa mostra o motivo', async () => {
    armazem.set(CHAVES_CRM.travaPainel, { dono: 'reativacao', em: t, livreAte: t + 5000 });
    const a = novo();
    await rodar(a);
    expect(lidos).toBe(0);
    expect(a.motivoDaEspera()).toBe(TEXTO_MOTIVO_ESPERA.campanha);
    expect(a.motivoDaEspera()).toContain('esperando o intervalo da campanha');
    a.parar();
    armazem.set(CHAVES_CRM.travaPainel, { dono: 'reativacao', em: t });
    const b = novo();
    await rodar(b);
    expect(lidos).toBe(0);
    b.parar();
  });

  it('operação em andamento agora: não lê, mesmo com livreAte; motivo "varredura em andamento"', async () => {
    armazem.set(CHAVES_CRM.travaPainel, { dono: 'reativacao', em: t, livreAte: t + 40_000 });
    marcarOcupado(true, t);
    const a = novo();
    await rodar(a);
    expect(lidos).toBe(0);
    expect(a.motivoDaEspera()).toBe(TEXTO_MOTIVO_ESPERA.operacao);
    a.parar();
    marcarOcupado(false, t);
  });

  it('digitando e já tentei: motivos', async () => {
    (document.querySelector('[contenteditable]') as HTMLElement).textContent = 'Oi';
    const a = novo();
    await rodar(a);
    expect(a.motivoDaEspera()).toBe(TEXTO_MOTIVO_ESPERA.digitando);
    a.parar();
    (document.querySelector('[contenteditable]') as HTMLElement).textContent = '';
    armazem.set(CHAVES_CRM.telefoneLido, { 'nutri rural cristian cliente': { em: t - 1000, falhou: true, motivo: 'sem-numero' } });
    const b = novo();
    await passar(50);
    await rodar(b);
    expect(lidos).toBe(0);
    expect(b.motivoDaEspera()).toBe(TEXTO_MOTIVO_ESPERA['ja-tentei']);
    b.parar();
  });

  it('trava esquecida (painel fechou no meio) há mais de 10 min não bloqueia', async () => {
    armazem.set(CHAVES_CRM.travaPainel, { dono: 'campanha', em: t - 30 * 60_000 });
    const a = novo();
    await rodar(a);
    expect(lidos).toBe(1);
    a.parar();
  });

  it('enquanto lê os Dados, marca "lendo" (o abrirEColar espera por isso) e solta no fim', async () => {
    let soltar: (v: string) => void = () => undefined;
    let viuLendo = false;
    const a = novo(() => new Promise<string>((r) => { viuLendo = lendoDadosAgora(); soltar = r; }));
    await rodar(a);
    expect(viuLendo).toBe(true);
    expect(lendoDadosAgora()).toBe(true);
    soltar('5584999990000');
    await passar(10);
    expect(lendoDadosAgora()).toBe(false);
    a.parar();
  });

  it('a faixa mostra a linha do motivo junto do botão "Ler telefone desta conversa"', () => {
    const f = new FaixaLead();
    const header = document.createElement('header');
    document.body.append(header);
    f.atualizar(header, { tipo: 'nao-encontrado', semTelefone: true }, new Date(T0), { registrarContato() {}, reagendar() {}, etiquetas() {}, converter() {}, acompanhar() {}, vincular() {}, criar() {}, escolher() {}, email() {}, lerTelefone() {} }, null, TEXTO_MOTIVO_ESPERA.campanha);
    const sombra = (document.getElementById('vita-zap-lead') as HTMLElement).shadowRoot as ShadowRoot;
    expect(sombra.querySelector('[data-motivo-leitura]')?.textContent).toContain('esperando o intervalo da campanha');
    expect(sombra.textContent).toContain('Ler telefone desta conversa');
    f.atualizar(header, { tipo: 'nao-encontrado', semTelefone: true }, new Date(T0), { registrarContato() {}, reagendar() {}, etiquetas() {}, converter() {}, acompanhar() {}, vincular() {}, criar() {}, escolher() {}, email() {}, lerTelefone() {} }, null, null);
    expect(sombra.querySelector('[data-motivo-leitura]')).toBeNull();
  });
});

describe('esperarFimDaLeitura (o abrirEColar espera a leitura em curso)', () => {
  afterEach(() => {
    vi.useRealTimers();
    esquecerOcupacao();
  });
  it('sem leitura: volta na hora', async () => {
    await expect(esperarFimDaLeitura(8000)).resolves.toBe(true);
  });
  it('com leitura: espera o fim; teto de 8 s vence se ela travar', async () => {
    vi.useFakeTimers();
    marcarLendoDados(true);
    let r: boolean | null = null;
    void esperarFimDaLeitura(8000).then((v) => (r = v));
    await vi.advanceTimersByTimeAsync(3000);
    expect(r).toBeNull();
    marcarLendoDados(false);
    await vi.advanceTimersByTimeAsync(1);
    expect(r).toBe(true);
    marcarLendoDados(true);
    let r2: boolean | null = null;
    void esperarFimDaLeitura(8000).then((v) => (r2 = v));
    await vi.advanceTimersByTimeAsync(8001);
    expect(r2).toBe(false);
  });
});

describe('Executor publica livreAte na trava durante o intervalo', () => {
  let n = 0;
  const campanha = (): Campanha => ({
    id: 'c', nome: 't', criadaEm: '2026-10-19T12:00:00.000Z', aprovadaEm: '2026-10-19T12:00:00.000Z', termoBusca: 'CLIENTE', filtros: FILTROS_PADRAO, modelos: ['Oi'], status: 'pausada', motivoPausa: null,
    itens: ['Ana', 'Bia'].map((nome) => ({ chave: nome.toLowerCase(), nome, primeiroNome: nome, modelo: 'Oi', status: 'pendente' as const, motivo: null, atualizadoEm: null })), problemasSeguidos: 0, ultimoEnvioEm: null, intervaloAtualSeg: null,
  });
  it('intervalo: livreAte = liberaEm - 15 s; ao abrir o próximo, pausar ou parar, limpa', async () => {
    const db = await abrirBanco(`exec-090-${(n += 1)}`);
    await salvarConfig(db, { ...CONFIG_PADRAO, numeroComMaisDe30Dias: true });
    const agora = new Date('2026-10-19T13:00:00Z');
    const ex = new Executor({ db, pedir: async () => ({ ok: true }), agora: () => agora, aleatorio: () => 0.5, agendar: () => () => undefined }, campanha());
    definirLivreAte(null);
    expect(tentarTravar('reativacao')).toBe(true);
    await ex.iniciar();
    expect(livreAteDoIntervalo()).toBeNull(); // aguardando o envio: o WhatsApp está em uso
    await ex.aoReceberEvento({ tipo: 'vitaZap:envioDetectado', nome: 'Ana', texto: 'Oi', textoConfere: true });
    expect(ex.atual.fase).toBe('intervalo');
    expect(livreAteDoIntervalo()).toBe((ex.atual.liberaEm as number) - 15_000);
    await ex.pausar();
    expect(livreAteDoIntervalo()).toBeNull();
    liberar('reativacao');
  });
  it('liberar a trava também limpa o livreAte', () => {
    expect(tentarTravar('campanha')).toBe(true);
    definirLivreAte(Date.now() + 60_000);
    liberar('campanha');
    expect(livreAteDoIntervalo()).toBeNull();
  });
});
