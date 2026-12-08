// @vitest-environment jsdom
//
// 0.7.77 no painel (React + IndexedDB falso + chrome falso + CRM falso): a aba Dados (Backup no CRM, lista, restauração, backup em arquivo
// semanal) e o cartão de extensão vazia com o backup do CRM. Dados fictícios. O Chrome real não é testado aqui.

import 'fake-indexeddb/auto';
import { IDBFactory } from 'fake-indexeddb';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { abrirBanco, lerEstadoBackupAuto, listarCampanhas, listarContatos, salvarCampanha, salvarEstadoBackupCrm, salvarNaoEnviar, type Banco } from '../src/shared/banco';
import { ESTADO_BACKUP_CRM_PADRAO, type EstadoBackupCrm } from '../src/shared/backup-crm';
import { prepararBackup } from '../src/shared/backup-crm-binario';
import type { Campanha } from '../src/shared/campanha';
import { FILTROS_PADRAO } from '../src/shared/filtros';
import { atenderMensagensCrm } from '../src/shared/crm-transporte';
import { RepositorioLocal } from '../src/shared/repositorio-local';
import { ServicoCrm } from '../src/shared/servico-crm';
import { App, type DadosLocais } from '../src/sidepanel/App';
import { CartaoVazio } from '../src/sidepanel/CartaoVazio';
import type { CrmPainel } from '../src/sidepanel/crm';
import { Dados } from '../src/sidepanel/Dados';
import { instalarChromeFalso, type ChromeFalso } from './ajuda/chrome-falso';
import { BASE, criarCrmFalso, EMAIL, SENHA, type CrmFalso } from './ajuda/crm-falso';
import { backupDeTeste } from './ajuda/backup-falso';

vi.mock('../src/sidepanel/ContaCrm', () => ({ ContaCrm: () => null }));
vi.mock('../src/sidepanel/CrmBackup', () => ({ CrmBackup: () => null }));
const baixar = vi.hoisted(() => vi.fn(async (_nome: string, _json: string): Promise<void> => undefined));
vi.mock('../src/sidepanel/downloads', () => ({ baixarArquivoJson: baixar }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const fort = (iso: string): Date => new Date(`${iso}-03:00`);
const T0 = fort('2026-12-03T11:45:00');
let raiz: Root;
let el: HTMLElement;
let db: Banco;
let chrome: ChromeFalso;
let crmFalso: CrmFalso;
let servico: ServicoCrm;
let n = 0;
let confirmar: ReturnType<typeof vi.fn>;
let pedidos: unknown[];
let respostaPedido: unknown;

const pausa = (ms = 40) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const botao = (texto: string | RegExp) => [...el.querySelectorAll('button')].find((b) => (typeof texto === 'string' ? b.textContent?.trim() === texto : texto.test(b.textContent ?? ''))) as HTMLButtonElement;
async function clicar(b: HTMLElement | undefined) {
  if (!b) throw new Error('botão não encontrado');
  await act(async () => {
    b.click();
  });
  await pausa();
}
function escolher(sel: HTMLSelectElement, valor: string) {
  Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value')?.set?.call(sel, valor);
  sel.dispatchEvent(new Event('change', { bubbles: true }));
}
const texto = () => el.textContent ?? '';
const porTeste = (id: string) => el.querySelector(`[data-testid="${id}"]`) as HTMLElement | null;

const campanha = (id: string): Campanha => ({
  id, nome: `Campanha ${id}`, criadaEm: T0.toISOString(), aprovadaEm: T0.toISOString(), termoBusca: 'x', filtros: FILTROS_PADRAO, modelos: [], status: 'concluida', motivoPausa: null,
  itens: [{ chave: 'ana', nome: 'Ana', primeiroNome: 'Ana', modelo: 'Oi', status: 'enviado', motivo: null, atualizadoEm: T0.toISOString() }],
  problemasSeguidos: 0, ultimoEnvioEm: null, intervaloAtualSeg: null,
});

/** O `crm.repo` do painel de Dados: as funções do backup vão ao ServicoCrm real (que fala com o CRM falso). */
function crmDoPainel(): CrmPainel {
  return {
    dados: null,
    agora: new Date(),
    recarregar: async () => undefined,
    fazer: async (op: (r: unknown) => unknown) => op({}),
    repo: {
      backupCrmListar: () => servico.backupCrmListar(),
      backupCrmBaixarParte: (p: { id: number; parte: number }) => servico.backupCrmBaixarParte(p),
      carregar: async () => ({ contatos: [], config: {} }),
      salvarConfig: async () => undefined,
    },
  } as unknown as CrmPainel;
}

async function guardarNoCrm(b = backupDeTeste(30)): Promise<void> {
  const p = await prepararBackup(b);
  for (let i = 0; i < p.partes.length; i++) {
    const r = await servico.backupCrmEnviarParte({ uploadId: `upload-painel-${(n += 1)}-abcdefgh`, parte: i + 1, totalPartes: p.partes.length, dados: p.partes[i]!, sha256: p.sha256, tamanhoBytes: p.tamanhoBytes, tamanhoOriginal: p.tamanhoOriginal, versaoExtensao: '0.7.77', origem: 'automatico' });
    if (!r.ok) throw new Error(r.erro.mensagem);
  }
}

beforeEach(async () => {
  (globalThis as unknown as { indexedDB: IDBFactory }).indexedDB = new IDBFactory();
  vi.useFakeTimers({ now: fort('2026-12-03T12:00:00'), toFake: ['Date'] });
  chrome = instalarChromeFalso();
  baixar.mockReset();
  baixar.mockResolvedValue(undefined);
  crmFalso = criarCrmFalso([], () => Date.now());
  vi.stubGlobal('fetch', crmFalso.fetch);
  vi.spyOn(console, 'debug').mockImplementation(() => undefined);
  servico = new ServicoCrm(new RepositorioLocal(), crmFalso.transporte);
  await servico.definirUrl(BASE);
  await servico.entrar(EMAIL, SENHA);
  confirmar = vi.fn(() => true);
  vi.stubGlobal('confirm', confirmar);
  window.confirm = confirmar as never;
  pedidos = [];
  respostaPedido = { ok: true, resultado: { status: 'feito', id: 1, tamanhoBytes: 312 * 1024, duplicado: false } };
  const rt = (chrome.chrome as { runtime: Record<string, unknown> }).runtime;
  const atender = atenderMensagensCrm(servico);
  rt.sendMessage = (msg: { vz?: string }) =>
    new Promise((resolver) => {
      if (msg.vz === 'backup-crm') {
        pedidos.push(msg);
        resolver(respostaPedido);
      } else if (!atender(msg, 'teste', 'teste', resolver)) resolver(undefined);
    });
  db = await abrirBanco(`painel-backup-crm-${Date.now()}-${(n += 1)}`);
  el = document.createElement('div');
  document.body.append(el);
  raiz = createRoot(el);
});
afterEach(async () => {
  await act(async () => raiz.unmount());
  el.remove();
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const dadosVazios: DadosLocais = { contatos: [], campanhas: [], envios: [], naoEnviar: [] };
async function montarDados(crm: CrmPainel = crmDoPainel()) {
  await act(async () => {
    raiz.render(createElement(Dados, { db, dados: dadosVazios, aoMudar: async () => undefined, crm }));
  });
  await pausa();
}
const comEstado = async (e: Partial<EstadoBackupCrm>) => salvarEstadoBackupCrm(db, { ...ESTADO_BACKUP_CRM_PADRAO, ...e });

describe('Dados: Backup no CRM', () => {
  it('explica o que acontece sozinho (11:45 e 17:45, mesmo com o painel fechado) e mostra "ainda não foi feito" com o próximo horário', async () => {
    await montarDados();
    expect(texto()).toContain('às 11:45 e às 17:45');
    expect(texto()).toContain('com o painel fechado');
    expect(texto()).toContain('você não precisa salvar nada no computador');
    expect(texto()).toContain('depois de sincronizar com o CRM');
    expect(texto()).toContain('no máximo 4 por dia');
    expect(texto()).toContain('Nunca clique em Remover a extensão');
    expect(porTeste('situacao-backup-crm')!.className).toBe('aviso');
    expect(porTeste('situacao-backup-crm')!.textContent).toBe('Backup no CRM: ainda não foi feito. Próximo: hoje às 17:45.');
  });

  it('"Backup no CRM: último às HH:MM de DD/MM (tamanho). Próximo: hoje às 17:45."', async () => {
    await comEstado({ ultimoEm: T0.toISOString(), ultimoTamanho: 312 * 1024, ultimoId: 3 });
    await montarDados();
    expect(porTeste('situacao-backup-crm')!.className).toBe('info');
    expect(porTeste('situacao-backup-crm')!.textContent).toBe('Backup no CRM: último às 11:45 de 03/12 (312 KB). Próximo: hoje às 17:45.');
  });

  it('sem login no CRM: aviso de "pendente" visível, e o erro da última tentativa também', async () => {
    await comEstado({ pendenteDesde: T0.toISOString(), ultimoErro: 'Sem conexão com o CRM.', retryEm: new Date(T0.getTime() + 20 * 60_000).toISOString() });
    await montarDados();
    expect(porTeste('backup-crm-pendente')!.textContent).toContain('backup está pendente');
    expect(porTeste('backup-crm-pendente')!.getAttribute('role')).toBe('alert');
    expect(texto()).toContain('A última tentativa de backup no CRM falhou: Sem conexão com o CRM. Nova tentativa às 12:05.');
  });

  it('"Fazer backup no CRM agora": pede ao service worker (manual), mostra o tamanho e atualiza a situação', async () => {
    await montarDados();
    await clicar(botao('Fazer backup no CRM agora'));
    expect(pedidos).toEqual([{ vz: 'backup-crm', acao: 'fazer' }]);
    expect(porTeste('msg-backup-crm')!.textContent).toBe('Backup enviado ao CRM (312 KB).');
  });

  it('resultados do botão: vazio, sem login, falha com nova tentativa, CRM igual, service worker mudo', async () => {
    await montarDados();
    respostaPedido = { ok: true, resultado: { status: 'pulado', motivo: 'vazio' } };
    await clicar(botao('Fazer backup no CRM agora'));
    expect(porTeste('msg-backup-crm')!.textContent).toContain('Não há nada para guardar ainda');
    respostaPedido = { ok: true, resultado: { status: 'pulado', motivo: 'sem-login' } };
    await clicar(botao('Fazer backup no CRM agora'));
    expect(porTeste('msg-backup-crm')!.textContent).toContain('Sem login no CRM');
    respostaPedido = { ok: true, resultado: { status: 'erro', erro: 'Sem conexão com o CRM.', novaTentativaEm: 'x' } };
    await clicar(botao('Fazer backup no CRM agora'));
    expect(porTeste('msg-backup-crm')!.textContent).toBe('Não consegui enviar o backup: Sem conexão com o CRM. Vou tentar de novo daqui a 10 minutos.');
    respostaPedido = { ok: true, resultado: { status: 'feito', id: 1, tamanhoBytes: 10, duplicado: true } };
    await clicar(botao('Fazer backup no CRM agora'));
    expect(porTeste('msg-backup-crm')!.textContent).toContain('já tinha uma cópia idêntica');
    respostaPedido = undefined;
    await clicar(botao('Fazer backup no CRM agora'));
    expect(porTeste('msg-backup-crm')!.textContent).toContain('não respondeu');
  });
});

describe('Dados: lista e restauração', () => {
  it('a lista só é buscada no clique (nada ao abrir a aba); mostra data, tamanho e origem', async () => {
    await guardarNoCrm();
    const antes = crmFalso.chamadas('zapBackup.listarMeus').length;
    await montarDados();
    expect(crmFalso.chamadas('zapBackup.listarMeus').length).toBe(antes);
    await clicar(botao('Ver meus backups no CRM'));
    expect(crmFalso.chamadas('zapBackup.listarMeus')).toHaveLength(antes + 1);
    const itens = [...el.querySelectorAll('[aria-label="Backups no CRM"] li')];
    expect(itens).toHaveLength(1);
    expect(itens[0]!.textContent).toContain('03/12 às 12:00'); // o relógio do CRM falso está fixo em 12:00 de Fortaleza
  });

  it('sem backup no CRM: diz que ainda não há nenhum', async () => {
    await montarDados();
    await clicar(botao('Ver meus backups no CRM'));
    expect(texto()).toContain('O CRM ainda não tem nenhum backup seu.');
  });

  it('"Restaurar este": pede confirmação com a data; cancelando, nada muda (nenhum download, nenhum dado)', async () => {
    await guardarNoCrm();
    await montarDados();
    await clicar(botao('Ver meus backups no CRM'));
    confirmar.mockReturnValueOnce(false);
    await clicar(botao('Restaurar este'));
    expect(confirmar).toHaveBeenCalledTimes(1);
    expect(String(confirmar.mock.calls[0]![0])).toMatch(/Restaurar o backup do CRM de \d\d\/\d\d às \d\d:\d\d\?/);
    expect(String(confirmar.mock.calls[0]![0])).toContain('uma cópia dos seus dados de agora será baixada');
    expect(crmFalso.chamadas('zapBackup.baixar')).toHaveLength(0);
    expect(baixar).not.toHaveBeenCalled();
    expect(await listarContatos(db)).toHaveLength(0);
  });

  it('confirmando: guarda ANTES a cópia dos dados de agora em Downloads e só depois restaura (mesclar)', async () => {
    await salvarCampanha(db, campanha('ATUAL'));
    await guardarNoCrm(backupDeTeste(30));
    await montarDados();
    await clicar(botao('Ver meus backups no CRM'));
    await clicar(botao('Restaurar este'));
    expect(baixar).toHaveBeenCalledTimes(1);
    expect(baixar.mock.calls[0]![0]).toMatch(/^VitaZap-backups\/antes-de-restaurar-2026-12-03-\d{4}\.json$/);
    expect(JSON.parse(baixar.mock.calls[0]![1] as string).lojas.campanhas.map((c: { id: string }) => c.id)).toEqual(['ATUAL']);
    expect(await listarContatos(db)).toHaveLength(30);
    expect((await listarCampanhas(db)).map((c) => c.id)).toEqual(['ATUAL']); // mesclar: o que existia continua
    expect(porTeste('msg-backup-crm')!.textContent).toMatch(/^Restaurado do CRM \(backup de 03\/12 às \d\d:\d\d\): 0 campanhas, 0 envios, 0 "não enviar"/);
    expect(porTeste('msg-backup-crm')!.textContent).toContain('Seus dados de antes ficaram em Downloads, em VitaZap-backups/antes-de-restaurar-');
  });

  it('substituir tudo: a confirmação avisa e o importador apaga o que não está no backup (menos "não enviar mais")', async () => {
    await salvarCampanha(db, campanha('ATUAL'));
    await guardarNoCrm(backupDeTeste(30));
    await montarDados();
    await clicar(botao('Ver meus backups no CRM'));
    escolher(el.querySelector('select[aria-label="Modo da restauração do CRM"]') as HTMLSelectElement, 'substituir');
    await pausa();
    await clicar(botao('Restaurar este'));
    expect(String(confirmar.mock.calls[0]![0])).toContain('SUBSTITUÍDOS');
    expect(await listarCampanhas(db)).toHaveLength(0);
    expect(await listarContatos(db)).toHaveLength(30);
  });

  it('cópia de proteção não gravada: a restauração é cancelada e nada é alterado', async () => {
    await salvarCampanha(db, campanha('ATUAL'));
    await guardarNoCrm(backupDeTeste(30));
    baixar.mockRejectedValueOnce(new Error('o Chrome interrompeu o download'));
    await montarDados();
    await clicar(botao('Ver meus backups no CRM'));
    await clicar(botao('Restaurar este'));
    expect(porTeste('msg-backup-crm')!.textContent).toContain('nada foi restaurado');
    expect(await listarContatos(db)).toHaveLength(0);
  });

  it('cópia corrompida no CRM: avisa, não baixa a cópia de proteção e não toca nos dados', async () => {
    await guardarNoCrm(backupDeTeste(30));
    crmFalso.backup.copias[0]!.bytes[30] ^= 0xff;
    await montarDados();
    await clicar(botao('Ver meus backups no CRM'));
    await clicar(botao('Restaurar este'));
    expect(porTeste('msg-backup-crm')!.textContent).toContain('SHA-256');
    expect(baixar).not.toHaveBeenCalled();
    expect(await listarContatos(db)).toHaveLength(0);
  });
});

describe('Dados: cópia em arquivo no PC (opcional, desligada por padrão desde a 0.7.87)', () => {
  it('explica que não é preciso, nasce desligada e mostra "Baixar backup agora"; a frequência só aparece com a opção ligada', async () => {
    await montarDados();
    expect(porTeste('explica-arquivo-opcional')!.textContent).toContain('Não é preciso: o backup automático já fica no CRM');
    expect(botao('Baixar backup agora')).toBeTruthy();
    const caixa = [...el.querySelectorAll('input[type="checkbox"]')].find((c) => c.parentElement?.textContent?.includes('Também guardar uma cópia em arquivo no computador')) as HTMLInputElement;
    expect(caixa.checked).toBe(false);
    expect(el.querySelector('select[aria-label="Frequência do backup em arquivo"]')).toBeNull();
    await clicar(caixa);
    expect((el.querySelector('select[aria-label="Frequência do backup em arquivo"]') as HTMLSelectElement).value).toBe('semanal');
    expect(texto()).toContain('vita-zap-backup-semanal.json');
  });

  it('trocar para "todo dia" é gravado e passa a falar dos 7 arquivos', async () => {
    await montarDados();
    const caixa = [...el.querySelectorAll('input[type="checkbox"]')].find((c) => c.parentElement?.textContent?.includes('Também guardar uma cópia em arquivo no computador')) as HTMLInputElement;
    await clicar(caixa);
    escolher(el.querySelector('select[aria-label="Frequência do backup em arquivo"]') as HTMLSelectElement, 'diaria');
    await pausa();
    expect((await lerEstadoBackupAuto(db)).frequencia).toBe('diaria');
    expect(texto()).toContain('No modo "todo dia" são 7 arquivos');
  });

  it('"Baixar backup agora" continua gravando o arquivo (semanal), mesmo com a opção desligada', async () => {
    await salvarCampanha(db, campanha('A'));
    await montarDados();
    await clicar(botao('Baixar backup agora'));
    expect(baixar).toHaveBeenCalledTimes(1);
    expect(baixar.mock.calls[0]![0]).toBe('VitaZap-backups/vita-zap-backup-semanal.json');
  });
});

describe('cartão de extensão vazia com backup no CRM', () => {
  it('com backup: oferece "Restaurar o backup do CRM de DD/MM às HH:MM" de 1 clique; o botão antigo continua', async () => {
    const chamadas: string[] = [];
    await act(async () => {
      raiz.render(createElement(CartaoVazio, { aoRestaurar: () => void chamadas.push('arquivo'), aoDispensar: () => void chamadas.push('dispensar'), backupCrm: { criadoEm: T0.getTime(), texto: 'Restaurar o backup do CRM de 03/12 às 11:45' }, aoRestaurarCrm: () => void chamadas.push('crm') }));
    });
    expect(texto()).toContain('O CRM tem um backup dos seus dados');
    await clicar(botao('Restaurar o backup do CRM de 03/12 às 11:45'));
    await clicar(botao('Restaurar um backup'));
    await clicar(botao('Estou começando agora'));
    expect(chamadas).toEqual(['crm', 'arquivo', 'dispensar']);
  });

  it('sem backup no CRM: o cartão é o de sempre (restaurar do arquivo)', async () => {
    await act(async () => {
      raiz.render(createElement(CartaoVazio, { aoRestaurar: () => undefined, aoDispensar: () => undefined, backupCrm: null }));
    });
    expect(texto()).toContain('Se você já usava, restaure o backup.');
    expect(texto()).not.toContain('Restaurar o backup do CRM');
  });
});

describe('App: extensão vazia', () => {
  async function abrirApp() {
    await act(async () => raiz.render(createElement(App)));
    await pausa(250);
  }

  it('0.7.87: vazia + logado + backup no CRM: restaura SOZINHA o mais recente, sem confirmar nem gravar arquivo, e mostra o aviso com a data e a hora', async () => {
    await guardarNoCrm(backupDeTeste(30));
    await abrirApp();
    await pausa(300);
    const banco = await abrirBanco();
    expect(await listarContatos(banco)).toHaveLength(30);
    expect(confirmar).not.toHaveBeenCalled();
    expect(baixar).not.toHaveBeenCalled(); // estava vazia: nada a proteger
    expect(texto()).not.toContain('Parece que este Vita Zap está vazio');
    expect(porTeste('aviso-restauracao-automatica')!.textContent).toMatch(/^Restaurei seus dados do backup do CRM de \d\d\/\d\d às \d\d:\d\d\.$/);
    expect(crmFalso.chamadas('zapBackup.baixar').length).toBeGreaterThan(0);
  });

  it('0.7.87: só tem "não enviar mais" guardado (a tela parece vazia, mas não está): NUNCA restaura sozinha; o botão de 1 clique continua com confirmação', async () => {
    const d = await abrirBanco();
    await salvarNaoEnviar(d, { chave: 'ana', nome: 'Ana', desde: '2026-12-01T10:00:00.000Z', motivo: 'pediu para parar' });
    d.close();
    await guardarNoCrm(backupDeTeste(30));
    await abrirApp();
    await pausa(300);
    expect(crmFalso.chamadas('zapBackup.baixar')).toHaveLength(0);
    expect(texto()).toContain('Parece que este Vita Zap está vazio');
    const banco = await abrirBanco();
    expect(await listarContatos(banco)).toHaveLength(0);
    await clicar(botao(/^Restaurar o backup do CRM de \d\d\/\d\d às \d\d:\d\d$/));
    expect(confirmar).toHaveBeenCalledTimes(1);
  });

  it('0.7.87: com dados guardados nunca restaura sozinha (nem consulta o backup)', async () => {
    const d = await abrirBanco();
    await salvarCampanha(d, campanha('A'));
    d.close();
    await guardarNoCrm(backupDeTeste(30));
    await abrirApp();
    await pausa(300);
    expect(crmFalso.chamadas('zapBackup.baixar')).toHaveLength(0);
    expect(porTeste('aviso-restauracao-automatica')).toBeNull();
  });

  it('vazia + logado + SEM backup no CRM: cartão de sempre', async () => {
    await abrirApp();
    expect(texto()).toContain('Parece que este Vita Zap está vazio');
    expect(texto()).not.toContain('Restaurar o backup do CRM');
    expect(crmFalso.chamadas('zapBackup.listarMeus')).toHaveLength(1);
  });

  it('com dados: nenhuma consulta de backup ao CRM ao abrir o painel', async () => {
    const d = await abrirBanco();
    await salvarCampanha(d, campanha('A'));
    d.close();
    await guardarNoCrm(backupDeTeste(5));
    await abrirApp();
    expect(texto()).not.toContain('Parece que este Vita Zap está vazio');
    expect(crmFalso.chamadas('zapBackup.listarMeus')).toHaveLength(0);
    expect(crmFalso.chamadas('zapBackup.baixar')).toHaveLength(0);
  });
});
