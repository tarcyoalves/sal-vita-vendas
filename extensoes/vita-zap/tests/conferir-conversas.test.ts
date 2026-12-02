// @vitest-environment jsdom
//
// 0.7.67: prévia de mensagem apagada, sinal "conversa minha conferida", motor "Conferir nas conversas" (WhatsApp sintético,
// leitura REAL do content script) e backup. Nomes fictícios. ⚠️ HTML sintético: os seletores reais só se validam no WhatsApp real.

import 'fake-indexeddb/auto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { lerConversa, pararObservacao } from '../src/content/execucao';
import { ultimaDeMimDaLinha } from '../src/content/extrair';
import { abrirBanco, exportarTudo, importarTudo, listarConversasMinhas, salvarConversasMinhas, type Banco } from '../src/shared/banco';
import { LIMITE_CONFERENCIA, PARTE_MOTIVO_CONFERIDA, type ConversaMinha } from '../src/shared/conversa-minha';
import type { ContatoVarrido } from '../src/shared/contatos';
import { lerBackup } from '../src/shared/exportar';
import { aplicarFiltros, avaliarContato, ehMotivoSemMensagemMinha, falouComOContato, FILTROS_PADRAO, MOTIVO_SEM_MENSAGEM_MINHA, MOTIVO_SINAL_DESCONHECIDO, type ContextoFiltro, type Filtros } from '../src/shared/filtros';
import type { PedidoConteudo, RespostaConteudo } from '../src/shared/mensagens';
import { chaveContato } from '../src/shared/nomes';
import { classificarPreviaApagada } from '../src/shared/previa-apagada';
import { conferirConversas, type DependenciasConferir } from '../src/sidepanel/conferir-conversas-motor';
import { montarWhatsAppWeb2026, rodar, type ChatFalso, type WhatsAppWeb2026 } from './ajuda/whatsapp-web-2026';

const AGORA = new Date('2026-12-01T15:00:00Z');
let n = 0;

function contato(nome: string, p: Partial<ContatoVarrido> = {}): ContatoVarrido {
  return { chave: chaveContato(nome), nome, rotuloData: '10/11/2026', ultimaConversa: '2026-11-10', revisarData: null, soNumero: false, pareceGrupo: false, temConversa: true, ultimaDeMim: false, duplicado: false, varridoEm: AGORA.toISOString(), ...p };
}
const ctx = (extra: Partial<ContextoFiltro> = {}): ContextoFiltro => ({ agora: AGORA, naoEnviar: new Set(), ultimoEnvioPorChave: new Map(), ...extra });
const so: Filtros = { ...FILTROS_PADRAO, soComMensagemMinha: true };
const sinal = (c: ContatoVarrido, temMensagemMinha: boolean, conferidoEm = AGORA.toISOString()): ConversaMinha => ({ chave: c.chave, temMensagemMinha, conferidoEm });
const mapa = (...l: ConversaMinha[]) => new Map(l.map((x) => [x.chave, x]));

// ── 1. Prévia de mensagem apagada ────────────────────────────────────────────

function linhaHtml(previa: string, extra = ''): { el: HTMLElement; titulo: HTMLElement } {
  const el = document.createElement('div');
  el.setAttribute('role', 'listitem');
  el.innerHTML = `<div><div><span dir="auto" title="Ana Cliente">Ana Cliente</span></div><div>Ontem</div></div><div>${extra}<span title="${previa}"><span>${previa}</span></span></div>`;
  return { el, titulo: el.querySelector('span[dir="auto"]') as HTMLElement };
}

describe('prévia de mensagem apagada na lista', () => {
  it('classifica os textos (PT e EN, com/sem acento, ponto final)', () => {
    for (const t of ['Mensagem apagada', 'Esta mensagem foi apagada', 'Esta mensagem foi apagada.', 'This message was deleted', 'message deleted']) expect(classificarPreviaApagada(t), t).toBe('ambigua');
    for (const t of ['Você apagou esta mensagem', 'Voce apagou esta mensagem', 'You deleted this message', 'You deleted this message.']) expect(classificarPreviaApagada(t), t).toBe('minha');
    for (const t of ['Apaguei o pedido ontem', 'Mensagem apagada por engano, me manda de novo', 'bom dia', '']) expect(classificarPreviaApagada(t), t).toBeNull();
  });

  it('"Mensagem apagada" (com ícone de proibido, sem ✓): NÃO vira "cliente falou por último" (null = desconhecido)', () => {
    const { el, titulo } = linhaHtml('Mensagem apagada', '<span data-icon="recalled"></span>');
    expect(ultimaDeMimDaLinha(el, titulo)).toBeNull();
    const semIcone = linhaHtml('Esta mensagem foi apagada');
    expect(ultimaDeMimDaLinha(semIcone.el, semIcone.titulo)).toBeNull();
    const soIcone = linhaHtml('', '<span data-icon="recalled"></span>');
    expect(ultimaDeMimDaLinha(soIcone.el, soIcone.titulo)).toBeNull();
  });

  it('"Você apagou esta mensagem" / "You deleted this message" = minha (true)', () => {
    for (const t of ['Você apagou esta mensagem', 'You deleted this message']) {
      const { el, titulo } = linhaHtml(t);
      expect(ultimaDeMimDaLinha(el, titulo)).toBe(true);
    }
  });

  it('o que já valia não muda: cliente por último = false; ✓✓ = true; selo de não lida = false mesmo com "apagada"', () => {
    const cli = linhaHtml('Bom dia');
    expect(ultimaDeMimDaLinha(cli.el, cli.titulo)).toBe(false);
    const meu = linhaHtml('Mensagem apagada', '<span data-icon="msg-dblcheck"></span>');
    expect(ultimaDeMimDaLinha(meu.el, meu.titulo)).toBe(true);
    const naoLida = linhaHtml('Mensagem apagada', '<span aria-label="1 mensagem não lida"><span>1</span></span>');
    expect(ultimaDeMimDaLinha(naoLida.el, naoLida.titulo)).toBe(false);
  });

  it('com a prévia apagada (null) o contato vai para "revisar" (sinal desconhecido), não para "sem mensagem sua"', () => {
    const d = avaliarContato(contato('Ana Cliente', { ultimaDeMim: null }), so, ctx());
    expect(d).toMatchObject({ situacao: 'revisar', motivo: MOTIVO_SINAL_DESCONHECIDO });
  });
});

// ── 2. falouComOContato com o sinal novo ─────────────────────────────────────

describe('falouComOContato e o motivo com "conversa minha conferida"', () => {
  it('sinal true conta: entra, e o motivo diz que foi conferido na conversa', () => {
    const c = contato('Bia Cliente');
    expect(falouComOContato(c, ctx())).toBe(false);
    expect(falouComOContato(c, ctx({ conversaMinhaPorChave: mapa(sinal(c, true)) }))).toBe(true);
    const d = avaliarContato(c, so, ctx({ conversaMinhaPorChave: mapa(sinal(c, true)) }));
    expect(d.situacao).toBe('incluido');
    expect(d.motivo).toContain(PARTE_MOTIVO_CONFERIDA);
  });

  it('com outro sinal (✓✓) o motivo não repete "conferida"', () => {
    const c = contato('Caio Cliente', { ultimaDeMim: true });
    expect(avaliarContato(c, so, ctx({ conversaMinhaPorChave: mapa(sinal(c, true)) })).motivo).not.toContain(PARTE_MOTIVO_CONFERIDA);
  });

  it('o sinal true também vale para quem iria para "revisar" por outra regra (duplicado): revisar, com o motivo', () => {
    const c = contato('Dora Cliente', { duplicado: true });
    const d = avaliarContato(c, so, ctx({ conversaMinhaPorChave: mapa(sinal(c, true)) }));
    expect(d.situacao).toBe('revisar');
    expect(d.motivo).toContain(PARTE_MOTIVO_CONFERIDA);
  });

  it('false conferido há menos de 30 dias: FORA com "conferido na conversa em DD/MM: nenhuma mensagem sua" (inclusive se a prévia era desconhecida)', () => {
    const c = contato('Eli Cliente', { ultimaDeMim: null });
    const d = avaliarContato(c, so, ctx({ conversaMinhaPorChave: mapa(sinal(c, false, '2026-11-20T12:00:00.000Z')) }));
    expect(d).toEqual({ situacao: 'excluido', motivo: 'conferido na conversa em 20/11: nenhuma mensagem sua' });
    expect(ehMotivoSemMensagemMinha(d.motivo)).toBe(true);
    expect(d.motivo).not.toBe(MOTIVO_SEM_MENSAGEM_MINHA);
  });

  it('false conferido há 30 dias ou mais: a conferência expirou e o contato volta a "revisar" como "a conferir"', () => {
    const c = contato('Fabi Cliente');
    const d = avaliarContato(c, so, ctx({ conversaMinhaPorChave: mapa(sinal(c, false, '2026-10-30T12:00:00.000Z')) }));
    expect(d).toEqual({ situacao: 'revisar', motivo: MOTIVO_SEM_MENSAGEM_MINHA });
  });

  it('a constante nova pede a conferência e o botão "Incluir mesmo assim" segue permitido', async () => {
    expect(MOTIVO_SEM_MENSAGEM_MINHA).toContain('use Conferir nas conversas');
    const { podeIncluirMesmoAssim } = await import('../src/shared/conferir-contato');
    expect(podeIncluirMesmoAssim(MOTIVO_SEM_MENSAGEM_MINHA)).toBe(true);
    expect(podeIncluirMesmoAssim('conferido na conversa em 20/11: nenhuma mensagem sua')).toBe(true);
  });

  it('sem soComMensagemMinha o sinal não muda nada', () => {
    const c = contato('Gil Cliente');
    expect(avaliarContato(c, FILTROS_PADRAO, ctx({ conversaMinhaPorChave: mapa(sinal(c, false)) })).situacao).toBe('incluido');
  });
});

// ── 3. Motor, com o WhatsApp sintético e a leitura REAL do content script ────

const CHATS: ChatFalso[] = [
  // Cliente falou por último, mas o atendente já tinha respondido antes (mensagens padrão têm uma minha).
  { nome: 'Ana Cliente', data: '15/11/2026', previa: 'Preciso de 10 sacos' },
  // Só o cliente falou.
  { nome: 'Bia Cliente', data: '14/11/2026', previa: 'Bom dia', mensagens: [{ id: 'B1', texto: 'Bom dia', autor: 'Bia Cliente' }, { id: 'B2', texto: 'Tem sal?', autor: 'Bia Cliente' }] },
  // A única mensagem minha foi apagada por mim (a bolha continua message-out).
  { nome: 'Caio Cliente', data: '13/11/2026', previa: 'Mensagem apagada', mensagens: [{ id: 'C1', texto: 'Oi', autor: 'Caio Cliente' }, { id: 'C2', texto: 'Você apagou esta mensagem', minha: true }] },
];

let wa: WhatsAppWeb2026;
let db: Banco;

beforeAll(() => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: AGORA });
  vi.spyOn(Math, 'random').mockReturnValue(0);
});
afterAll(() => {
  vi.restoreAllMocks();
  vi.useRealTimers();
});
beforeEach(async () => {
  pararObservacao();
  wa = montarWhatsAppWeb2026(CHATS);
  db = await abrirBanco(`conferir-conversas-${Date.now()}-${(n += 1)}`);
});

function deps(extra: Partial<DependenciasConferir> = {}): { d: DependenciasConferir; pedidos: PedidoConteudo[] } {
  const pedidos: PedidoConteudo[] = [];
  const d: DependenciasConferir = {
    db,
    pedir: async (p) => {
      pedidos.push(p);
      return p.tipo === 'lerConversa' ? lerConversa(p.nome) : ({ ok: false, codigo: 'interno', erro: 'pedido inesperado' } as RespostaConteudo);
    },
    agora: () => new Date(),
    aleatorio: () => 0,
    esperar: async (ms) => void (await vi.advanceTimersByTimeAsync(ms)),
    ...extra,
  };
  return { d, pedidos };
}
const alvo = (...nomes: string[]) => nomes.map((nome) => ({ nome, chave: chaveContato(nome) }));

describe('Conferir nas conversas (motor)', () => {
  it('acha mensagem nossa (inclusive a apagada por nós); não acha quando só o cliente falou; grava o sinal de cada um', async () => {
    const { d } = deps();
    const r = await rodar(conferirConversas(d, alvo('Ana Cliente', 'Bia Cliente', 'Caio Cliente')));
    expect(r).toMatchObject({ conferidas: 3, comMensagemMinha: 2, semMensagemMinha: 1, falhas: [], parou: false, restantes: 0 });
    const sinais = new Map((await listarConversasMinhas(db)).map((s) => [s.chave, s.temMensagemMinha]));
    expect(sinais.get(chaveContato('Ana Cliente'))).toBe(true);
    expect(sinais.get(chaveContato('Bia Cliente'))).toBe(false);
    expect(sinais.get(chaveContato('Caio Cliente'))).toBe(true);
  });

  it('NUNCA digita, cola, limpa nem envia: só pedidos lerConversa, caixa e chat intactos, nada proibido no WhatsApp', async () => {
    await rodar(lerConversa('Ana Cliente'));
    const caixa = document.querySelector<HTMLElement>('#main footer div[contenteditable="true"]')!;
    caixa.innerHTML = '<p>rascunho do atendente</p>';
    caixa.dispatchEvent(new Event('input', { bubbles: true }));
    const execCalls: string[] = [];
    const original = (document as unknown as { execCommand: (c: string, u: boolean, v?: string) => boolean }).execCommand;
    (document as unknown as { execCommand: unknown }).execCommand = (c: string, u: boolean, v?: string) => {
      execCalls.push(c);
      return original(c, u, v);
    };
    const { d, pedidos } = deps();
    await rodar(conferirConversas(d, alvo('Ana Cliente', 'Bia Cliente')));
    expect(pedidos.length).toBeGreaterThan(0);
    expect(pedidos.every((p) => p.tipo === 'lerConversa')).toBe(true);
    expect(execCalls).toEqual([]);
    expect(wa.proibido).toEqual([]);
    expect(wa.textosNoChat()).not.toContain('rascunho do atendente');
    expect(wa.textoDaCaixa()).toBe('');
    (document as unknown as { execCommand: unknown }).execCommand = original;
  });

  it('o código do motor não tem caminho de escrita nem de envio (varredura do código-fonte)', () => {
    const fonte = readFileSync(resolve('src/sidepanel/conferir-conversas-motor.ts'), 'utf8').replace(/\/\/.*$/gm, '');
    expect(fonte).not.toMatch(/abrirEColar|colarAnexo|limparCaixa|abrirPorTelefone|consultarEnvio|\.click\(|execCommand|dispatchEvent|ClipboardEvent|keydown|Enter/);
    expect(fonte.match(/tipo:\s*'(\w+)'/g)).toEqual(["tipo: 'lerConversa'"]);
  });

  it('identidade divergente / não achei / grupo: o contato fica como estava, com aviso, e a rodada segue', async () => {
    const respostas: Record<string, RespostaConteudo> = {
      'Ana Cliente': { ok: false, codigo: 'cabecalho', erro: 'a conversa aberta não é a de "Ana Cliente"' },
      'Bia Cliente': { ok: true, mensagens: [{ de: 'eu', texto: 'oi', quando: null }] },
      'Caio Cliente': { ok: false, codigo: 'nao_encontrado', erro: 'não achei "Caio Cliente"' },
    };
    const { d } = deps({ pedir: async (p) => (p.tipo === 'lerConversa' ? respostas[p.nome] : { ok: false, codigo: 'interno', erro: 'x' }) });
    const r = await conferirConversas(d, alvo('Ana Cliente', 'Bia Cliente', 'Caio Cliente'));
    expect(r.conferidas).toBe(1);
    expect(r.falhas.map((f) => f.nome)).toEqual(['Ana Cliente', 'Caio Cliente']);
    expect(r.falhas[0].motivo).toContain('não é a de');
    expect((await listarConversasMinhas(db)).map((s) => s.chave)).toEqual([chaveContato('Bia Cliente')]);
  });

  it('conversa que abriu sem nenhuma mensagem carregada: NÃO grava "nenhuma mensagem sua" (inconclusivo)', async () => {
    const { d } = deps({ pedir: async () => ({ ok: true, mensagens: [] }) });
    const r = await conferirConversas(d, alvo('Ana Cliente'));
    expect(r.conferidas).toBe(0);
    expect(r.falhas).toHaveLength(1);
    expect(await listarConversasMinhas(db)).toEqual([]);
  });

  it('erro geral (seletor quebrou / WhatsApp ocupado): para a rodada com aviso, sem marcar ninguém', async () => {
    const { d, pedidos } = deps({ pedir: async () => ({ ok: false, codigo: 'seletor', erro: 'estrutura do WhatsApp não reconhecida' }) });
    const r = await conferirConversas(d, alvo('Ana Cliente', 'Bia Cliente'));
    expect(r).toMatchObject({ parou: true, aviso: 'estrutura do WhatsApp não reconhecida', conferidas: 0 });
    expect(pedidos).toHaveLength(0);
    expect(await listarConversasMinhas(db)).toEqual([]);
  });

  it('Parar: não abre as conversas seguintes e guarda o que já conferiu', async () => {
    let parar = false;
    const { d } = deps({ pedir: async (p) => { parar = true; return p.tipo === 'lerConversa' ? { ok: true, mensagens: [{ de: 'eu', texto: 'oi', quando: null }] } : { ok: false, codigo: 'interno', erro: 'x' }; } });
    const r = await conferirConversas(d, alvo('Ana Cliente', 'Bia Cliente', 'Caio Cliente'), { parar: () => parar });
    expect(r).toMatchObject({ parou: true, conferidas: 1 });
    expect(await listarConversasMinhas(db)).toHaveLength(1);
  });

  it('progresso "3 de 6", pausa entre conversas (0,8 a 2 s, só da conferência) e limite de 40 por rodada', async () => {
    const progresso: string[] = [];
    const pausas: number[] = [];
    const nomes = Array.from({ length: 45 }, (_, i) => `Cli ${i}`);
    const { d, pedidos } = deps({
      pedir: async () => ({ ok: true, mensagens: [{ de: 'eu', texto: 'oi', quando: null }] }),
      aleatorio: () => 0.5,
      esperar: async (ms) => void pausas.push(ms),
    });
    const r = await conferirConversas(d, alvo(...nomes), { aoProgredir: (f, t) => progresso.push(`${f} de ${t}`) });
    expect(LIMITE_CONFERENCIA).toBe(40);
    expect(r).toMatchObject({ conferidas: 40, restantes: 5 });
    expect(progresso[2]).toBe('3 de 40');
    expect(pausas).toHaveLength(39);
    expect(pausas.every((p) => p >= 800 && p < 2000)).toBe(true);
    expect(pedidos).toHaveLength(0);
  });
});

// ── 4. Backup ────────────────────────────────────────────────────────────────

describe('backup do sinal "conversa minha conferida"', () => {
  it('ida e volta (mesclar e substituir) e o mais recente de cada contato vence', async () => {
    await salvarConversasMinhas(db, [{ chave: 'ana', temMensagemMinha: true, conferidoEm: '2026-11-20T10:00:00.000Z' }, { chave: 'bia', temMensagemMinha: false, conferidoEm: '2026-11-21T10:00:00.000Z' }]);
    const texto = JSON.stringify(await exportarTudo(db, AGORA, '0.7.67'));
    const lido = lerBackup(texto);
    expect(lido.ok).toBe(true);
    if (!lido.ok) return;
    expect(lido.backup.conversasMinhas).toHaveLength(2);

    const destino = await abrirBanco(`conferir-destino-${(n += 1)}`);
    await salvarConversasMinhas(destino, [{ chave: 'ana', temMensagemMinha: false, conferidoEm: '2026-11-25T10:00:00.000Z' }, { chave: 'caio', temMensagemMinha: true, conferidoEm: '2026-11-01T10:00:00.000Z' }]);
    await importarTudo(destino, lido.backup, 'mesclar');
    const m = new Map((await listarConversasMinhas(destino)).map((s) => [s.chave, s]));
    expect(m.get('ana')?.temMensagemMinha).toBe(false); // a conferência local, mais nova, vence
    expect(m.get('bia')?.temMensagemMinha).toBe(false);
    expect(m.get('caio')?.temMensagemMinha).toBe(true);

    await importarTudo(destino, lido.backup, 'substituir');
    expect((await listarConversasMinhas(destino)).map((s) => s.chave).sort()).toEqual(['ana', 'bia']);
  });

  it('backup antigo (sem o campo) continua válido e não apaga as conferências', async () => {
    await salvarConversasMinhas(db, [{ chave: 'ana', temMensagemMinha: true, conferidoEm: '2026-11-20T10:00:00.000Z' }]);
    const b = JSON.parse(JSON.stringify(await exportarTudo(db, AGORA, '0.7.66')));
    delete b.lojas.conversasMinhas;
    const lido = lerBackup(JSON.stringify(b));
    expect(lido.ok).toBe(true);
    if (!lido.ok) return;
    expect(lido.backup.conversasMinhas).toBeUndefined();
    await importarTudo(db, lido.backup, 'substituir');
    expect(await listarConversasMinhas(db)).toHaveLength(1);
  });

  it('registro malformado no backup é rejeitado pelo schema', () => {
    const b = { formato: 'vita-zap-backup', versao: 2, geradoEm: AGORA.toISOString(), versaoExtensao: '1', lojas: { contatos: [], campanhas: [], envios: [], naoEnviar: [], config: null, followups: [], followupConfig: null, reativacaoConfig: null, pedidos: null, reativacoes: [], julgamentos: [], acoesIa: [], resultadosTexto: [], conversasMinhas: [{ chave: 'x', temMensagemMinha: 'sim' }] } };
    expect(lerBackup(JSON.stringify(b)).ok).toBe(false);
  });
});

// ── 5. Reavaliação da lista ──────────────────────────────────────────────────

describe('reavaliação depois de conferir', () => {
  it('quem tem mensagem sua passa a entrar; quem não tem fica fora com a data; o resto não muda', async () => {
    const lista = [contato('Ana Cliente'), contato('Bia Cliente'), contato('Caio Cliente', { ultimaDeMim: true })];
    const antes = aplicarFiltros(lista, so, ctx());
    expect(antes.filter((a) => a.decisao.situacao === 'revisar').map((a) => a.contato.nome).sort()).toEqual(['Ana Cliente', 'Bia Cliente']);
    const { d } = deps();
    await rodar(conferirConversas(d, alvo('Ana Cliente', 'Bia Cliente')));
    const depois = aplicarFiltros(lista, so, ctx({ conversaMinhaPorChave: mapa(...(await listarConversasMinhas(db))) }));
    const porNome = new Map(depois.map((a) => [a.contato.nome, a.decisao]));
    expect(porNome.get('Ana Cliente')?.situacao).toBe('incluido');
    expect(porNome.get('Ana Cliente')?.motivo).toContain(PARTE_MOTIVO_CONFERIDA);
    expect(porNome.get('Bia Cliente')).toMatchObject({ situacao: 'excluido' });
    expect(porNome.get('Bia Cliente')?.motivo).toMatch(/^conferido na conversa em \d\d\/\d\d: nenhuma mensagem sua$/);
    expect(porNome.get('Caio Cliente')?.situacao).toBe('incluido');
  });
});
