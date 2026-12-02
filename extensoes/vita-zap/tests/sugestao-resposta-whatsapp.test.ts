// @vitest-environment jsdom
//
// 0.7.74 no WhatsApp Web (HTML SINTÉTICO + CRM falso; dados fictícios): o botão "Sugerir resposta" só existe com a opção local LIGADA, login no CRM e o
// interruptor do admin LIGADO; a IA só é chamada no clique; [Usar] só coloca o texto na caixa (pergunta antes se há texto); [Outra] tem limite;
// erros em português; e NADA é enviado (botão de envio, teclas) em nenhum caminho.

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { iniciarCrm, type ControladorCrm } from '../src/content/crm';
import { limparAvisos } from '../src/content/crm/ui';
import { criarRepositorioCRM } from '../src/shared/repositorio-crm';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import { ServicoCrm } from '../src/shared/servico-crm';
import { MAX_OUTRAS, TEXTOS, JANELA_OUTRA_MS } from '../src/shared/sugestao-resposta';
import { configSugestoesPadrao, type ConfigSugestoes } from '../src/shared/sugestoes';
import { instalarChromeFalso, type ChromeFalso } from './ajuda/chrome-falso';
import { BASE, criarCrmFalso, EMAIL, SENHA, type CrmFalso } from './ajuda/crm-falso';
import { montarWhatsApp } from './ajuda/whatsapp-falso';

const NOME = 'Ana Souza Cliente';
const T0 = new Date('2026-12-02T15:00:00Z').getTime();
const ESTADO = 'zapIa.estadoSugestaoResposta';
const SUGERIR = 'zapIa.sugerirResposta';
const DUAS = ['Oi, Ana! Qual a quantidade que você precisa?', 'Posso confirmar o valor e te retorno já já.'];

let ctrl: ControladorCrm | null = null;
let chrome: ChromeFalso;
let crm: CrmFalso;
let servico: ServicoCrm;
let relogio = T0;
let cliquesNoEnvio = 0;
let teclas = 0;

const host = () => document.getElementById('vita-zap-sugestao-ia');
const raiz = (): ShadowRoot | null => host()?.shadowRoot ?? null;
const textoCartao = () => raiz()?.textContent ?? '';
const compositor = () => document.querySelector('#main footer [contenteditable]') as HTMLElement;
const acao = (nome: string): HTMLButtonElement => {
  const b = raiz()?.querySelector<HTMLButtonElement>(`[data-acao="${nome}"]`);
  if (!b) throw new Error(`botão "${nome}" não encontrado`);
  return b;
};
const sugerir = () => crm.chamadas(SUGERIR);
const config = (): { sugestoes?: ConfigSugestoes } => (chrome.dados.get('vz.config') ?? {}) as { sugestoes?: ConfigSugestoes };
const usos = () => config().sugestoes?.sugestaoIa?.usos ?? [];

function conversa(msgs: Array<{ de: 'eu' | 'cliente'; texto: string }>): void {
  const footer = document.querySelector('#main footer') as HTMLElement;
  document.querySelectorAll('#main [data-id]').forEach((e) => e.remove());
  msgs.forEach((m, i) => {
    footer.insertAdjacentHTML(
      'beforebegin',
      `<div data-id="${m.de === 'eu' ? 'true' : 'false'}_5584999990000@c.us_M${i}" class="${m.de === 'eu' ? 'message-out' : 'message-in'}"><div class="copyable-text" data-pre-plain-text="[10:${String(10 + i).padStart(2, '0')}, 02/12/2026] ${m.de === 'eu' ? 'Eu' : NOME}: "><span class="selectable-text"><span>${m.texto}</span></span></div></div>`,
    );
  });
}

interface Opcoes {
  /** A opção local "Sugestão de resposta com IA" (aba Dados). Padrão do produto: desligada. */
  opcaoLocal?: boolean;
  /** O interruptor do admin no servidor. */
  admin?: boolean;
  login?: boolean;
}

async function iniciar({ opcaoLocal = true, admin = true, login = true }: Opcoes = {}): Promise<void> {
  crm.sugestaoResposta = { ligado: admin, responder: () => ({ sugestoes: DUAS }) };
  if (login) {
    await servico.definirUrl(BASE);
    expect((await servico.entrar(EMAIL, SENHA)).ok).toBe(true);
  }
  const sugestoes: ConfigSugestoes = { ...configSugestoesPadrao(), ...(opcaoLocal ? { sugestaoIa: { ligada: true, usos: [] } } : {}) };
  const local = new RepositorioLocal();
  await local.salvarConfig({ barraSuperior: false, aba: 'todas', diasSemResposta: null, filtroEtiquetas: [], ...(opcaoLocal === undefined ? {} : { sugestoes }) });
  ctrl = await iniciarCrm({ agora: () => new Date(relogio), periodicoMs: 0, repositorio: criarRepositorioCRM(local, servico, () => relogio) });
  ctrl.ciclo();
}

async function esperarBotao(): Promise<void> {
  await vi.waitFor(() => expect(host()).not.toBeNull());
  await vi.waitFor(() => expect(raiz()?.querySelector('[data-acao="pedir"]')).not.toBeNull());
}

async function pedirESperar(): Promise<void> {
  acao('pedir').click();
  await vi.waitFor(() => expect(raiz()?.querySelector('[data-aviso-ia]')).not.toBeNull());
}

beforeEach(() => {
  limparAvisos();
  relogio = T0;
  cliquesNoEnvio = 0;
  teclas = 0;
  chrome = instalarChromeFalso();
  crm = criarCrmFalso([], () => relogio);
  servico = new ServicoCrm(new RepositorioLocal(), crm.transporte, () => relogio, async () => 'Escreva curto.');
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
  conversa([{ de: 'eu', texto: 'Oi Ana, tudo bem?' }, { de: 'cliente', texto: 'Oi! Quanto custa o saco de 25 kg? Meu cpf é 123.456.789-09 e o cel (84) 99999-8888' }]);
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
  expect(crm.chamadas('tasks.create')).toHaveLength(0);
  expect(crm.chamadas('tasks.update')).toHaveLength(0);
}

describe('quando o botão aparece', () => {
  it('opção local DESLIGADA (padrão): nenhum botão e o CRM nem é perguntado, mesmo com login e admin ligado', async () => {
    await iniciar({ opcaoLocal: false });
    await new Promise((r) => setTimeout(r, 120));
    expect(host()).toBeNull();
    expect(crm.chamadas(ESTADO)).toHaveLength(0);
    expect(sugerir()).toHaveLength(0);
  });

  it('sem nenhuma configuração gravada: também não aparece', async () => {
    crm.sugestaoResposta = { ligado: true, responder: () => ({ sugestoes: DUAS }) };
    await servico.definirUrl(BASE);
    await servico.entrar(EMAIL, SENHA);
    ctrl = await iniciarCrm({ agora: () => new Date(relogio), periodicoMs: 0, repositorio: criarRepositorioCRM(new RepositorioLocal(), servico, () => relogio) });
    ctrl.ciclo();
    await new Promise((r) => setTimeout(r, 120));
    expect(host()).toBeNull();
    expect(crm.chamadas(ESTADO)).toHaveLength(0);
  });

  it('admin DESLIGADO no servidor: nenhum botão (e nenhuma conversa é mandada)', async () => {
    await iniciar({ admin: false });
    await vi.waitFor(() => expect(crm.chamadas(ESTADO)).toHaveLength(1));
    await new Promise((r) => setTimeout(r, 80));
    expect(host()).toBeNull();
    expect(sugerir()).toHaveLength(0);
  });

  it('SEM login no CRM: nenhum botão e nenhuma chamada de IA nem de estado', async () => {
    await iniciar({ login: false });
    await new Promise((r) => setTimeout(r, 120));
    expect(host()).toBeNull();
    expect(crm.chamadas(ESTADO)).toHaveLength(0);
    expect(sugerir()).toHaveLength(0);
  });

  it('tudo ligado: o botão aparece logo abaixo do cabeçalho e NADA é pedido à IA só por aparecer (nem depois de vários redesenhos)', async () => {
    await iniciar();
    await esperarBotao();
    expect(textoCartao()).toContain(TEXTOS.botao);
    // logo abaixo da faixa do lead (que fica logo abaixo do cabeçalho)
    expect(host()!.previousElementSibling?.id).toBe('vita-zap-lead');
    for (let i = 0; i < 5; i++) ctrl!.ciclo();
    expect(sugerir()).toHaveLength(0);
    // o estado do admin foi lido uma vez (vale 1 hora): sem polling
    expect(crm.chamadas(ESTADO)).toHaveLength(1);
    nadaFoiEnviado();
  });

  it('junto do cartão de sugestões da 0.7.73: o botão fica logo abaixo dele e a ordem não oscila nos redesenhos', async () => {
    crm.sugestaoResposta = { ligado: true, responder: () => ({ sugestoes: DUAS }) };
    await servico.definirUrl(BASE);
    await servico.entrar(EMAIL, SENHA);
    const regra = { id: 'p', nome: 'p', ligada: true, gatilho: { tipo: 'palavras' as const, palavras: ['preço', 'custa'] }, acao: { tipo: 'etapa' as const, fase: 'orcamento' as const } };
    const local = new RepositorioLocal();
    await local.salvarConfig({ barraSuperior: false, aba: 'todas', diasSemResposta: null, filtroEtiquetas: [], sugestoes: { ...configSugestoesPadrao(), ligadas: true, regras: [regra], sugestaoIa: { ligada: true, usos: [] } } });
    ctrl = await iniciarCrm({ agora: () => new Date(relogio), periodicoMs: 0, repositorio: criarRepositorioCRM(local, servico, () => relogio) });
    ctrl.ciclo();
    await esperarBotao();
    await vi.waitFor(() => expect(document.getElementById('vita-zap-sugestao')).not.toBeNull());
    const ordem = () => ['vita-zap-lead', 'vita-zap-sugestao', 'vita-zap-sugestao-ia'].map((id) => [...document.querySelectorAll('[data-vita-zap]')].indexOf(document.getElementById(id)!));
    const antes = ordem();
    expect([...antes].sort((a, b) => a - b)).toEqual(antes);
    for (let i = 0; i < 4; i++) ctrl.ciclo();
    expect(ordem()).toEqual(antes);
    expect(host()!.previousElementSibling?.id).toBe('vita-zap-sugestao');
  });

  it('contato que não é "CLIENTE" no nome não ganha o botão (como a faixa e as sugestões)', async () => {
    document.querySelector('#main header span')!.setAttribute('title', 'Bruno Lima');
    document.querySelector('#main header span')!.textContent = 'Bruno Lima';
    await iniciar();
    await new Promise((r) => setTimeout(r, 120));
    expect(host()).toBeNull();
  });

  it('o admin desligou DEPOIS: o clique confirma com o servidor, avisa em português e o botão some; nenhuma conversa sai', async () => {
    await iniciar();
    await esperarBotao();
    crm.sugestaoResposta!.ligado = false;
    acao('pedir').click();
    await vi.waitFor(() => expect(textoCartao()).toContain(TEXTOS.desligadaPeloAdmin));
    expect(sugerir()).toHaveLength(0);
    acao('fechar').click();
    await vi.waitFor(() => expect(host()).toBeNull());
  });
});

describe('ao clicar em "Sugerir resposta"', () => {
  it('lê só o que está na tela, limpa CPF/telefone, manda UMA vez com nome e estilo do dono, e mostra o aviso fixo com Usar / Outra / Fechar', async () => {
    await iniciar();
    await esperarBotao();
    await pedirESperar();
    expect(sugerir()).toHaveLength(1);
    const entrada = sugerir()[0].entrada as { mensagens: Array<{ de: string; texto: string }>; primeiroNome?: string; estilo?: string };
    expect(entrada.mensagens.map((m) => m.de)).toEqual(['nos', 'cliente']);
    const bruto = JSON.stringify(entrada);
    expect(bruto).not.toContain('123.456.789-09');
    expect(bruto).not.toContain('99999-8888');
    expect(entrada.mensagens[1].texto).toContain('Quanto custa o saco de 25 kg?');
    expect(entrada.primeiroNome).toBe('Ana');
    expect(entrada.estilo).toBe('Escreva curto.');
    expect(textoCartao()).toContain('Sugestão da IA: revise antes de enviar.');
    expect(textoCartao()).toContain(DUAS[0]);
    expect(textoCartao()).toContain(DUAS[1]);
    expect([...raiz()!.querySelectorAll('button')].map((b) => b.textContent)).toEqual(['Usar', 'Usar', 'Outra', 'Fechar']);
    expect(compositor().textContent).toBe(''); // mostrar não escreve nada na caixa
    nadaFoiEnviado();
  });

  it('só as últimas 12 mensagens vão', async () => {
    conversa(Array.from({ length: 20 }, (_, i) => ({ de: (i % 2 ? 'eu' : 'cliente') as 'eu' | 'cliente', texto: `mensagem ${i}` })));
    await iniciar();
    await esperarBotao();
    await pedirESperar();
    const entrada = sugerir()[0].entrada as { mensagens: Array<{ texto: string }> };
    expect(entrada.mensagens).toHaveLength(12);
    expect(entrada.mensagens.at(-1)!.texto).toBe('mensagem 19');
    expect(entrada.mensagens[0].texto).toBe('mensagem 8');
  });

  it('sem mensagem do cliente na tela: avisa e não chama a IA', async () => {
    conversa([{ de: 'eu', texto: 'Oi Ana, tudo bem?' }]);
    await iniciar();
    await esperarBotao();
    acao('pedir').click();
    await vi.waitFor(() => expect(textoCartao()).toContain(TEXTOS.semMensagemDoCliente));
    expect(sugerir()).toHaveLength(0);
  });
});

describe('[Usar]', () => {
  it('caixa vazia: coloca o texto, NÃO envia, registra "usou" com data e contato e volta ao botão', async () => {
    await iniciar();
    await esperarBotao();
    await pedirESperar();
    raiz()!.querySelector<HTMLButtonElement>('[data-texto-ia="1"] [data-acao="usar"]')!.click();
    await vi.waitFor(() => expect(compositor().textContent).toBe(DUAS[1]));
    await vi.waitFor(() => expect(usos()).toHaveLength(1));
    expect(usos()[0]).toMatchObject({ em: T0, resultado: 'usou' });
    expect(usos()[0].contato).toContain('ana souza');
    expect(usos()[0].contato).not.toMatch(/\d{8}/);
    await vi.waitFor(() => expect(raiz()?.querySelector('[data-acao="pedir"]')).not.toBeNull());
    nadaFoiEnviado();
  });

  it('caixa com texto: pergunta Substituir / Adicionar / Cancelar e não mexe em nada antes da resposta', async () => {
    await iniciar();
    await esperarBotao();
    await pedirESperar();
    compositor().textContent = 'Rascunho meu';
    raiz()!.querySelector<HTMLButtonElement>('[data-texto-ia="0"] [data-acao="usar"]')!.click();
    await vi.waitFor(() => expect(raiz()?.querySelector('[data-pergunta-caixa]')).not.toBeNull());
    expect(textoCartao()).toContain(TEXTOS.caixaTemTexto);
    expect(compositor().textContent).toBe('Rascunho meu');
    expect(usos()).toHaveLength(0);
    // Cancelar: nada muda e as sugestões continuam
    acao('cancelar').click();
    await vi.waitFor(() => expect(raiz()?.querySelector('[data-pergunta-caixa]')).toBeNull());
    expect(compositor().textContent).toBe('Rascunho meu');
    expect(textoCartao()).toContain(DUAS[0]);
    // Adicionar
    raiz()!.querySelector<HTMLButtonElement>('[data-texto-ia="0"] [data-acao="usar"]')!.click();
    await vi.waitFor(() => expect(raiz()?.querySelector('[data-acao="adicionar"]')).not.toBeNull());
    acao('adicionar').click();
    await vi.waitFor(() => expect(compositor().textContent).toContain('Rascunho meu'));
    expect(compositor().textContent).toContain(DUAS[0]);
    await vi.waitFor(() => expect(usos().map((u) => u.resultado)).toEqual(['usou']));
    nadaFoiEnviado();
  });

  it('caixa com texto + Substituir: troca o rascunho pela sugestão', async () => {
    await iniciar();
    await esperarBotao();
    await pedirESperar();
    compositor().textContent = 'Rascunho meu';
    raiz()!.querySelector<HTMLButtonElement>('[data-texto-ia="1"] [data-acao="usar"]')!.click();
    await vi.waitFor(() => expect(raiz()?.querySelector('[data-acao="substituir"]')).not.toBeNull());
    acao('substituir').click();
    await vi.waitFor(() => expect(compositor().textContent).toBe(DUAS[1]));
    nadaFoiEnviado();
  });
});

describe('[Fechar] e [Outra]', () => {
  it('Fechar descarta, registra "descartou" e nada vai à caixa', async () => {
    await iniciar();
    await esperarBotao();
    await pedirESperar();
    acao('fechar').click();
    await vi.waitFor(() => expect(raiz()?.querySelector('[data-acao="pedir"]')).not.toBeNull());
    await vi.waitFor(() => expect(usos().map((u) => u.resultado)).toEqual(['descartou']));
    expect(compositor().textContent).toBe('');
    nadaFoiEnviado();
  });

  it(`Outra faz um novo pedido (as de antes contam como descartadas) e vale no máximo ${MAX_OUTRAS} por conversa a cada 10 minutos`, async () => {
    await iniciar();
    await esperarBotao();
    await pedirESperar();
    for (let i = 0; i < MAX_OUTRAS; i++) {
      acao('outra').click();
      await vi.waitFor(() => expect(sugerir()).toHaveLength(i + 2));
      await vi.waitFor(() => expect(raiz()?.querySelector('[data-aviso-ia]')).not.toBeNull());
    }
    expect(usos().filter((u) => u.resultado === 'descartou')).toHaveLength(MAX_OUTRAS);
    // a 4ª "Outra" é barrada: nenhuma chamada nova, as sugestões continuam na tela
    acao('outra').click();
    await new Promise((r) => setTimeout(r, 60));
    expect(sugerir()).toHaveLength(MAX_OUTRAS + 1);
    expect(textoCartao()).toContain(DUAS[0]);
    expect(document.body.textContent + [...document.querySelectorAll('[data-vita-zap]')].map((e) => e.shadowRoot?.textContent ?? '').join('')).toContain(TEXTOS.limiteOutra);
    // passados 10 minutos, libera de novo
    relogio += JANELA_OUTRA_MS + 1000;
    acao('outra').click();
    await vi.waitFor(() => expect(sugerir()).toHaveLength(MAX_OUTRAS + 2));
    nadaFoiEnviado();
  });

  it('trocar de conversa descarta as sugestões e um pedido em andamento da conversa anterior não aparece na nova', async () => {
    let soltar: (v: unknown) => void = () => undefined;
    await iniciar();
    await esperarBotao();
    crm.sugestaoResposta!.responder = () => ({ sugestoes: DUAS });
    // Segura a resposta do servidor: o pedido fica "pensando".
    const original = crm.fetch;
    crm.fetch = (async (e: RequestInfo | URL, init?: RequestInit) => {
      if (String(e).includes(SUGERIR)) await new Promise((r) => (soltar = r));
      return original(e, init);
    }) as typeof fetch;
    acao('pedir').click();
    await vi.waitFor(() => expect(textoCartao()).toContain(TEXTOS.carregando));
    // abre outra conversa
    document.querySelector('#main header span')!.setAttribute('title', 'Carla Dias Cliente');
    document.querySelector('#main header span')!.textContent = 'Carla Dias Cliente';
    ctrl!.ciclo();
    await vi.waitFor(() => expect(raiz()?.querySelector('[data-acao="pedir"]')).not.toBeNull());
    soltar(undefined);
    await new Promise((r) => setTimeout(r, 80));
    expect(textoCartao()).not.toContain(DUAS[0]);
    expect(raiz()?.querySelector('[data-acao="pedir"]')).not.toBeNull();
  });
});

describe('erros em português claro', () => {
  const casos: Array<[string, number, string, string, string]> = [
    ['IA indisponível', 503, 'SERVICE_UNAVAILABLE', 'A IA está indisponível agora. Tente de novo mais tarde; nada foi enviado.', TEXTOS.indisponivel],
    ['limite diário', 429, 'TOO_MANY_REQUESTS', 'Limite diário de uso da IA atingido para o seu usuário. Volta a liberar amanhã.', TEXTOS.limiteDiario],
    ['sugestão insegura', 422, 'UNPROCESSABLE_CONTENT', 'A IA não gerou uma sugestão segura. Escreva a resposta você mesmo; nada foi enviado.', TEXTOS.insegura],
  ];
  it.each(casos)('%s', async (_n, status, codigo, mensagem, esperado) => {
    await iniciar();
    await esperarBotao();
    crm.sugestaoResposta!.responder = () => ({ erro: { status, codigo, mensagem } });
    acao('pedir').click();
    await vi.waitFor(() => expect(textoCartao()).toContain(esperado));
    expect(compositor().textContent).toBe('');
    acao('fechar').click();
    await vi.waitFor(() => expect(raiz()?.querySelector('[data-acao="pedir"]')).not.toBeNull());
    nadaFoiEnviado();
  });

  it('sem rede ao pedir: mensagem de rede, sem sugestão inventada', async () => {
    await iniciar();
    await esperarBotao();
    crm.semRede = true;
    acao('pedir').click();
    await vi.waitFor(() => expect(raiz()?.querySelector('[role="alert"]')).not.toBeNull());
    expect(textoCartao()).toMatch(/conexão|CRM/i);
    expect(textoCartao()).not.toContain(DUAS[0]);
  });
});
