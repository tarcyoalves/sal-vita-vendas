// @vitest-environment jsdom
//
// 0.7.73 no WhatsApp Web (HTML SINTÉTICO; dados fictícios): o cartão de sugestões logo abaixo do cabeçalho, com [Aplicar] / [Agora não].
// Cobre: interruptor geral desligado = nada, máximo de 2, aplicar cada ação (etapa, etiqueta, lembrete, resposta rápida), nota "Sugestão aplicada: ...",
// caixa com texto pergunta antes, "Agora não" por 24 h, e que NADA é enviado (botão de envio, teclas, CRM, fetch).

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { iniciarCrm, type ControladorCrm } from '../src/content/crm';
import { limparAvisos } from '../src/content/crm/ui';
import type { Contato, Lembrete, RespostaRapida } from '../src/shared/crm-tipos';
import { configSugestoesPadrao, regrasDeExemplo, SILENCIO_MS, type ConfigSugestoes, type RegraSugestao } from '../src/shared/sugestoes';
import { instalarChromeFalso, type ChromeFalso } from './ajuda/chrome-falso';
import { contato, gravadoPorNome, porId } from './ajuda/fabrica';
import { montarWhatsApp } from './ajuda/whatsapp-falso';

const AGORA = new Date('2026-10-21T15:00:00Z'); // quarta, 12:00 em Fortaleza
const NOME = 'Ana Souza Cliente';
const RESPOSTAS: RespostaRapida[] = [{ id: 'r1', titulo: 'Ausência', atalho: 'aus', texto: 'Olá, {primeiro_nome}! Estamos fora do expediente.' }];

let ctrl: ControladorCrm | null = null;
let chrome: ChromeFalso;
let relogio = AGORA.getTime();
let cliquesNoEnvio = 0;
let teclas = 0;
let fetchEspiao: ReturnType<typeof vi.fn>;
let mensagensAoServiceWorker: unknown[] = [];

const host = () => document.getElementById('vita-zap-sugestao');
const cartao = (): ShadowRoot | null => host()?.shadowRoot ?? null;
const textoCartao = () => cartao()?.textContent ?? '';
const compositor = () => document.querySelector('#main footer [contenteditable]') as HTMLElement;
const botao = (raiz: ParentNode, texto: string): HTMLButtonElement => {
  const b = [...raiz.querySelectorAll<HTMLButtonElement>('button')].find((x) => x.textContent?.trim() === texto);
  if (!b) throw new Error(`botão "${texto}" não encontrado`);
  return b;
};
const configGravada = (): { sugestoes?: ConfigSugestoes } => (chrome.dados.get('vz.config') ?? {}) as { sugestoes?: ConfigSugestoes };
const sug = (): ConfigSugestoes => configGravada().sugestoes as ConfigSugestoes;
const ana = (): Contato | undefined => gravadoPorNome(chrome, NOME);
const lembretes = (): Lembrete[] => (chrome.dados.get('vz.lembretes') as Lembrete[] | undefined) ?? [];

function conversa(msgs: Array<{ de: 'eu' | 'cliente'; texto: string; carimbo: string }>): void {
  const footer = document.querySelector('#main footer') as HTMLElement;
  document.querySelectorAll('#main [data-id]').forEach((e) => e.remove());
  msgs.forEach((m, i) => {
    footer.insertAdjacentHTML(
      'beforebegin',
      `<div data-id="${m.de === 'eu' ? 'true' : 'false'}_5584999990000@c.us_M${i}" class="${m.de === 'eu' ? 'message-out' : 'message-in'}"><div class="copyable-text" data-pre-plain-text="[${m.carimbo}] ${m.de === 'eu' ? 'Eu' : NOME}: "><span class="selectable-text"><span>${m.texto}</span></span></div></div>`,
    );
  });
}
const cliente = (texto: string, carimbo = '10:30, 21/10/2026') => ({ de: 'cliente' as const, texto, carimbo });

const ligar = (regras: RegraSugestao[], extra: Partial<ConfigSugestoes> = {}): ConfigSugestoes => ({ ...configSugestoesPadrao(), ligadas: true, regras: regras.map((r) => ({ ...r, ligada: true })), ...extra });
const exemplo = (id: string) => regrasDeExemplo().find((r) => r.id === id) as RegraSugestao;
const regra = (r: Pick<RegraSugestao, 'id' | 'gatilho' | 'acao'>): RegraSugestao => ({ nome: r.id, ligada: true, ...r });
const PRECO = regra({ id: 'p', gatilho: { tipo: 'palavras', palavras: ['preço'] }, acao: { tipo: 'etapa', fase: 'orcamento' } });

async function iniciar(config: ConfigSugestoes | undefined, contatos: Contato[] = [], extra: Record<string, unknown> = {}): Promise<void> {
  chrome = instalarChromeFalso({ 'vz.contatos': porId(...contatos), 'vz.respostas': RESPOSTAS, 'vz.config': { barraSuperior: false, ...(config ? { sugestoes: config } : {}) }, ...extra });
  const r = (chrome.chrome as { runtime: { sendMessage?: (m: unknown) => Promise<unknown> } }).runtime;
  r.sendMessage = async (m) => void mensagensAoServiceWorker.push(m);
  ctrl = await iniciarCrm({ agora: () => new Date(relogio), periodicoMs: 0 });
  ctrl.ciclo();
}

beforeEach(() => {
  limparAvisos();
  relogio = AGORA.getTime();
  cliquesNoEnvio = 0;
  teclas = 0;
  mensagensAoServiceWorker = [];
  fetchEspiao = vi.fn(async () => new Response('{}'));
  vi.stubGlobal('fetch', fetchEspiao);
  montarWhatsApp([{ nome: NOME, data: '11:40', previa: 'Qual o preço?' }], NOME);
  document.querySelector('#main footer')!.insertAdjacentHTML('beforeend', '<button aria-label="Enviar" data-testid="compose-btn-send"><span data-icon="send"></span></button>');
  document.querySelector('[data-testid="compose-btn-send"]')!.addEventListener('click', () => (cliquesNoEnvio += 1));
  for (const tipo of ['keydown', 'keyup', 'keypress']) document.addEventListener(tipo, () => (teclas += 1), true);
  // jsdom não tem execCommand: simula o "inserir texto" do editor.
  (document as unknown as { execCommand: unknown }).execCommand = (cmd: string, _ui: boolean, valor?: string) => {
    const el = compositor();
    const sel = window.getSelection();
    const colapsado = !sel || sel.rangeCount === 0 || sel.getRangeAt(0).collapsed;
    if (cmd === 'insertText') el.textContent = colapsado ? (el.textContent ?? '') + (valor ?? '') : (valor ?? '');
    if (cmd === 'delete') el.textContent = '';
    return true;
  };
  conversa([cliente('Qual o preço do saco de 25 kg?')]);
});

afterEach(async () => {
  await new Promise((r) => setTimeout(r, 30));
  ctrl?.parar();
  ctrl = null;
  vi.unstubAllGlobals();
});

/** O que NUNCA pode acontecer, em nenhum caminho. */
function nadaFoiEnviado(): void {
  expect(cliquesNoEnvio).toBe(0);
  expect(teclas).toBe(0);
  expect(fetchEspiao).not.toHaveBeenCalled();
  // As sugestões nunca falam com o CRM: nenhuma chamada de funil, de lead, de gravação ou de transferência sai por causa delas.
  // (A faixa do lead e o login já pedem lead/conta/lembretes por conta própria, com ou sem sugestões.)
  const metodos = mensagensAoServiceWorker.map((m) => String((m as { metodo?: string }).metodo ?? ''));
  expect(metodos.filter((x) => /funil|salvar|transferir|historico|atendentes|criar|registrar|enviar|send/i.test(x))).toEqual([]);
}

describe('interruptor geral', () => {
  it('desligado (padrão): nenhum cartão, mesmo com regras ligadas e o gatilho valendo', async () => {
    await iniciar({ ...ligar([PRECO]), ligadas: false });
    expect(host()).toBeNull();
    await iniciar(undefined); // sem configuração nenhuma
    expect(host()).toBeNull();
  });

  it('ligado, mas com as 4 regras de exemplo desligadas: nenhum cartão', async () => {
    await iniciar({ ...configSugestoesPadrao(), ligadas: true });
    expect(host()).toBeNull();
  });

  it('contato que não é "CLIENTE" no nome não ganha cartão (como a faixa do lead)', async () => {
    document.querySelector('#main header span')!.setAttribute('title', 'Bruno Lima');
    document.querySelector('#main header span')!.textContent = 'Bruno Lima';
    await iniciar(ligar([PRECO]));
    expect(host()).toBeNull();
  });
});

describe('o cartão', () => {
  it('mostra "Sugestão: mover para Orçamento (cliente escreveu "preço")." com [Aplicar] e [Agora não], logo abaixo do cabeçalho', async () => {
    await iniciar(ligar([PRECO]));
    expect(textoCartao()).toContain('Sugestão: mover para Orçamento (cliente escreveu "preço").');
    expect([...cartao()!.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Aplicar', 'Agora não']);
    expect(host()!.previousElementSibling?.tagName).toBe('HEADER');
    // nada acontece só de mostrar
    expect(ana()?.fase).toBeUndefined();
    nadaFoiEnviado();
  });

  it('no máximo 2 cartões por conversa', async () => {
    const tres = ['a', 'b', 'c'].map((id) => regra({ id, gatilho: { tipo: 'palavras', palavras: ['preço'] }, acao: { tipo: 'etiqueta', etiqueta: `Etiqueta ${id}` } }));
    await iniciar(ligar(tres));
    expect(cartao()!.querySelectorAll('.sug')).toHaveLength(2);
  });

  it('sem gatilho valendo, o cartão não existe', async () => {
    conversa([cliente('Bom dia')]);
    await iniciar(ligar([PRECO]));
    expect(host()).toBeNull();
  });
});

describe('aplicar cada ação', () => {
  it('mover etapa: grava a fase, deixa a nota "Sugestão aplicada: ...", conta e o cartão some; nada é enviado', async () => {
    await iniciar(ligar([PRECO]));
    botao(cartao()!, 'Aplicar').click();
    await vi.waitFor(() => expect(ana()?.fase).toBe('orcamento'));
    await vi.waitFor(() => expect(ana()?.notas.map((n) => n.texto)).toEqual(['Sugestão aplicada: mover para Orçamento (cliente escreveu "preço").']));
    await vi.waitFor(() => expect(sug().contadores.p).toEqual({ aplicadas: 1, agoraNao: 0 }));
    await vi.waitFor(() => expect(host()).toBeNull());
    nadaFoiEnviado();
  });

  it('aplicar etiqueta: cria a etiqueta se não existe e aplica no contato; se já existe, só aplica', async () => {
    const r = regra({ id: 'e', gatilho: { tipo: 'palavras', palavras: ['preço'] }, acao: { tipo: 'etiqueta', etiqueta: 'Quente' } });
    await iniciar(ligar([r]));
    botao(cartao()!, 'Aplicar').click();
    await vi.waitFor(() => expect(ana()?.etiquetas).toHaveLength(1));
    const etiquetas = chrome.dados.get('vz.etiquetas') as Array<{ id: string; nome: string }>;
    expect(etiquetas.map((e) => e.nome)).toEqual(['Quente']);
    expect(ana()?.etiquetas).toEqual([etiquetas[0].id]);
    ctrl?.parar();
    await iniciar(ligar([r]), [], { 'vz.etiquetas': [{ id: 'e9', nome: 'quente', cor: '#c62828' }] });
    botao(cartao()!, 'Aplicar').click();
    await vi.waitFor(() => expect(ana()?.etiquetas).toEqual(['e9']));
    expect((chrome.dados.get('vz.etiquetas') as unknown[]).length).toBe(1);
    nadaFoiEnviado();
  });

  it('criar lembrete: para daqui a 1 hora; nada é enviado', async () => {
    conversa([cliente('Alô? Alguém aí?', '08:00, 21/10/2026')]); // espera há 4 h
    await iniciar(ligar([exemplo('exemplo-espera')]));
    expect(textoCartao()).toContain('Sugestão: criar lembrete em 1 hora (cliente espera há 4 h ou mais).');
    botao(cartao()!, 'Aplicar').click();
    await vi.waitFor(() => expect(lembretes()).toHaveLength(1));
    expect(lembretes()[0]).toMatchObject({ nome: NOME, venceEm: AGORA.getTime() + 3_600_000, status: 'pendente' });
    await vi.waitFor(() => expect(host()).toBeNull()); // já tem lembrete pendente: não sugere de novo
    nadaFoiEnviado();
  });

  it('resposta rápida com a caixa vazia: só COLOCA o texto cadastrado na caixa; não envia', async () => {
    relogio = new Date('2026-10-21T23:00:00Z').getTime(); // 20:00 em Fortaleza: fora do expediente
    conversa([cliente('Oi, tem saco?', '19:50, 21/10/2026')]);
    await iniciar(ligar([exemplo('exemplo-ausencia')]));
    expect(textoCartao()).toContain('Sugestão: usar a resposta rápida "Ausência" (fora do expediente).');
    botao(cartao()!, 'Usar').click();
    await vi.waitFor(() => expect(compositor().textContent).toBe('Olá, Ana! Estamos fora do expediente.'));
    await vi.waitFor(() => expect(ana()?.notas[0]?.texto).toContain('Sugestão aplicada: usar a resposta rápida "Ausência"'));
    nadaFoiEnviado();
  });
});

describe('resposta rápida com texto já na caixa: pergunta antes', () => {
  async function cenario(): Promise<void> {
    relogio = new Date('2026-10-21T23:00:00Z').getTime();
    conversa([cliente('Oi, tem saco?', '19:50, 21/10/2026')]);
    compositor().textContent = 'Texto que eu já estava digitando';
    await iniciar(ligar([exemplo('exemplo-ausencia')]));
  }

  it('não escreve por cima: mostra Substituir / Adicionar / Cancelar e a caixa continua igual', async () => {
    await cenario();
    botao(cartao()!, 'Usar').click();
    await vi.waitFor(() => expect(textoCartao()).toContain('A caixa já tem texto.'));
    expect(compositor().textContent).toBe('Texto que eu já estava digitando');
    expect([...cartao()!.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Substituir', 'Adicionar', 'Cancelar']);
    expect(ana()).toBeUndefined();
    nadaFoiEnviado();
  });

  it('Cancelar: nada muda, nem nota nem contador', async () => {
    await cenario();
    botao(cartao()!, 'Usar').click();
    await vi.waitFor(() => expect(textoCartao()).toContain('A caixa já tem texto.'));
    botao(cartao()!, 'Cancelar').click();
    await vi.waitFor(() => expect(textoCartao()).toContain('Sugestão: usar a resposta rápida'));
    expect(compositor().textContent).toBe('Texto que eu já estava digitando');
    expect(ana()).toBeUndefined();
    expect(sug().contadores ?? {}).toEqual({});
  });

  it('Substituir troca o texto; Adicionar acrescenta ao que já estava', async () => {
    await cenario();
    botao(cartao()!, 'Usar').click();
    await vi.waitFor(() => expect(textoCartao()).toContain('A caixa já tem texto.'));
    botao(cartao()!, 'Adicionar').click();
    await vi.waitFor(() => expect(compositor().textContent).toBe('Texto que eu já estava digitandoOlá, Ana! Estamos fora do expediente.'));
    ctrl?.parar();
    await cenario();
    botao(cartao()!, 'Usar').click();
    await vi.waitFor(() => expect(textoCartao()).toContain('A caixa já tem texto.'));
    botao(cartao()!, 'Substituir').click();
    await vi.waitFor(() => expect(compositor().textContent).toBe('Olá, Ana! Estamos fora do expediente.'));
    nadaFoiEnviado();
  });
});

describe('"Agora não"', () => {
  it('esconde a sugestão para este contato por 24 h e conta; o cartão volta depois de 24 h', async () => {
    await iniciar(ligar([PRECO]));
    botao(cartao()!, 'Agora não').click();
    await vi.waitFor(() => expect(host()).toBeNull());
    expect(sug().silenciadas['p|ana souza cliente']).toBe(AGORA.getTime() + SILENCIO_MS);
    expect(sug().contadores.p).toEqual({ aplicadas: 0, agoraNao: 1 });
    expect(ana()?.fase).toBeUndefined();
    relogio = AGORA.getTime() + SILENCIO_MS - 1;
    ctrl?.ciclo();
    expect(host()).toBeNull();
    relogio = AGORA.getTime() + SILENCIO_MS;
    ctrl?.ciclo();
    await vi.waitFor(() => expect(host()).not.toBeNull());
    nadaFoiEnviado();
  });

  it('a regra silenciada não aparece nem depois de reabrir a extensão (o silêncio está guardado)', async () => {
    await iniciar(ligar([PRECO]));
    botao(cartao()!, 'Agora não').click();
    await vi.waitFor(() => expect(host()).toBeNull());
    ctrl?.parar();
    ctrl = null;
    ctrl = await iniciarCrm({ agora: () => new Date(relogio), periodicoMs: 0 });
    ctrl.ciclo();
    expect(host()).toBeNull();
  });
});

describe('contato novo', () => {
  it('a primeira vez que a conversa é vista fica guardada (e a sugestão aparece)', async () => {
    conversa([cliente('Bom dia')]);
    await iniciar(ligar([exemplo('exemplo-novo')]));
    expect(textoCartao()).toContain('Sugestão: mover para Novo (contato novo, sem fase, nota nem etiqueta).');
    await vi.waitFor(() => expect(sug().vistos['ana souza cliente']).toBe(AGORA.getTime()));
  });

  it('contato que já tem etapa não é novo', async () => {
    conversa([cliente('Bom dia')]);
    await iniciar(ligar([exemplo('exemplo-novo')]), [contato(NOME, { fase: 'negociando' })]);
    expect(host()).toBeNull();
  });
});
