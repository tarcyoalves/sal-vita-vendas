// @vitest-environment jsdom
//
// 0.7.69 nos painéis (React + IndexedDB falso + chrome falso): passo a passo e "Situação agora" do Follow-up, período configurável, campanhas
// guardadas, resultado que nunca fica mudo; avisos nomeados dos Automáticos; backup automático na aba Dados; cartão de extensão vazia.
// O WhatsApp nunca é tocado (chrome.tabs.query devolve vazio). Dados fictícios.

import 'fake-indexeddb/auto';
import { act, createElement } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { abrirBanco, lerConfigFollowup, lerEstadoBackupAuto, registrarEnvio, salvarCampanha, salvarFollowups, salvarConfigFollowup, type Banco } from '../src/shared/banco';
import { avisosDosAutomaticos } from '../src/shared/automaticos';
import { ESTADO_BACKUP_PADRAO } from '../src/shared/backup-automatico';
import type { Campanha, ItemCampanha } from '../src/shared/campanha';
import { FILTROS_PADRAO } from '../src/shared/filtros';
import { CONFIG_FOLLOWUP_PADRAO, type Followup } from '../src/shared/followup';
import { CONFIG_REATIVACAO_PADRAO } from '../src/shared/reativacao';
import type { DadosLocais } from '../src/sidepanel/App';
import { Automaticos } from '../src/sidepanel/Automaticos';
import { CartaoVazio } from '../src/sidepanel/CartaoVazio';
import type { CrmPainel } from '../src/sidepanel/crm';
import { Dados } from '../src/sidepanel/Dados';
import { Followup as PainelFollowup } from '../src/sidepanel/Followup';
import { instalarChromeFalso } from './ajuda/chrome-falso';

/** Desde a 0.7.87 o backup em arquivo nasce desligado; estes testes exercitam o caso em que a pessoa o ligou de propósito. */
const ESTADO_LIGADO = { ...ESTADO_BACKUP_PADRAO, ligado: true, escolhido: true };

vi.mock('../src/sidepanel/ContaCrm', () => ({ ContaCrm: () => null }));
vi.mock('../src/sidepanel/CrmBackup', () => ({ CrmBackup: () => null }));
const baixar = vi.hoisted(() => vi.fn(async (_nome: string, _json: string): Promise<void> => undefined));
vi.mock('../src/sidepanel/downloads', () => ({ baixarArquivoJson: baixar }));

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

let raiz: Root;
let el: HTMLElement;
let db: Banco;
let n = 0;

const crm = {
  dados: null,
  repo: {
    classificarRespostas: async () => ({ ok: true, valor: [] }),
    escreverCobranca: async () => ({ ok: false, erro: { tipo: 'servidor', mensagem: 'sem IA no teste' } }),
    criarLembrete: async () => ({ ok: true }),
  },
} as unknown as CrmPainel;

const pausa = (ms = 40) => act(async () => void (await new Promise((r) => setTimeout(r, ms))));
const botao = (texto: string | RegExp) => [...el.querySelectorAll('button')].find((b) => (typeof texto === 'string' ? b.textContent?.trim() === texto : texto.test(b.textContent ?? ''))) as HTMLButtonElement;
async function clicar(b: HTMLElement) {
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
const antes = (dias: number) => new Date(Date.now() - dias * 86_400_000).toISOString();

const item = (chave: string): ItemCampanha => ({ chave, nome: `Cliente ${chave}`, primeiroNome: chave, modelo: 'Oi {primeiroNome}', status: 'enviado', motivo: null, atualizadoEm: null });
const campanha = (id: string, chaves: string[], criadaDias: number): Campanha => ({
  id,
  nome: `Campanha ${id}`,
  criadaEm: antes(criadaDias),
  aprovadaEm: antes(criadaDias),
  termoBusca: 'x',
  filtros: FILTROS_PADRAO,
  modelos: [],
  status: 'concluida',
  motivoPausa: null,
  itens: chaves.map(item),
  problemasSeguidos: 0,
  ultimoEnvioEm: null,
  intervaloAtualSeg: null,
});
async function guardarCampanha(id: string, chaves: string[], diasDoEnvio: number) {
  await salvarCampanha(db, campanha(id, chaves, diasDoEnvio));
  for (const k of chaves) await registrarEnvio(db, { campanhaId: id, chave: k, nome: k, enviadoEm: antes(diasDoEnvio), textoConfere: true });
}

beforeEach(async () => {
  instalarChromeFalso();
  baixar.mockClear();
  db = await abrirBanco(`painel-069-${Date.now()}-${(n += 1)}`);
  el = document.createElement('div');
  document.body.append(el);
  raiz = createRoot(el);
});
afterEach(async () => {
  await act(async () => raiz.unmount());
  el.remove();
  vi.restoreAllMocks();
});

async function montarFollowup() {
  await act(async () => {
    raiz.render(createElement(PainelFollowup, { db, crm }));
  });
  await pausa();
}

describe('Follow-up: passo a passo, situação e campanhas guardadas', () => {
  it('sem nenhuma campanha: passo 1 em destaque, situação vazia e a frase de "nenhuma campanha guardada"', async () => {
    await montarFollowup();
    const passos = [...el.querySelectorAll('.passos li')];
    expect(passos.map((p) => p.textContent)).toEqual(['1. Envie uma campanha (aba 3. Envio)', '2. Espere 3 dia(s)', '3. Clique em Verificar respostas', '4. Julgue as decisões na aba Automáticos']);
    expect(passos.filter((p) => p.classList.contains('passo-atual')).map((p) => p.textContent?.slice(0, 2))).toEqual(['1.']);
    expect(el.querySelector('[aria-label="Situação agora"]')?.textContent).toContain('Nenhum disparo para acompanhar agora.');
    expect(el.querySelector('[aria-label="Campanhas guardadas"]')?.textContent).toContain('Nenhuma campanha guardada neste computador. O follow-up só acompanha mensagens enviadas pela aba 3. Envio do Vita Zap; mensagens mandadas à mão no WhatsApp não entram.');
  });

  it('com disparos: quadro com os números e a campanha antiga explicada; passo 3 em destaque quando há disparo pronto', async () => {
    await guardarCampanha('A', ['ana', 'bia'], 5);
    await guardarCampanha('B', ['cai'], 34);
    await montarFollowup();
    const quadro = el.querySelector('[aria-label="Situação agora"]')?.textContent ?? '';
    expect(quadro).toContain('2 disparos prontos para verificar.');
    expect(quadro).toContain('1 disparo é antigo (mais de 21 dias): aumente o período se quiser acompanhá-los.');
    expect([...el.querySelectorAll('.passo-atual')].map((p) => p.textContent?.slice(0, 2))).toEqual(['3.']);
    const guardadas = el.querySelector('[aria-label="Campanhas guardadas"]')?.textContent ?? '';
    expect(guardadas).toContain('Campanhas guardadas neste computador (2)');
    expect(guardadas).toContain('acompanhando (0 aguardando 3 dias, 2 prontos)');
    expect(guardadas).toContain('fora do período (enviada há 34 dias) — aumente o período para acompanhar');
  });

  it('passo 2 quando os disparos ainda não completaram os dias', async () => {
    await guardarCampanha('A', ['ana'], 1);
    await montarFollowup();
    expect([...el.querySelectorAll('.passo-atual')].map((p) => p.textContent)).toEqual(['2. Espere 3 dia(s)']);
    expect(el.querySelector('[aria-label="Situação agora"]')?.textContent).toMatch(/1 disparo ainda não completou 3 dias \(o primeiro fica pronto em \d\d\/\d\d\)\./);
  });

  it('escolher 45 dias grava no backup/configuração e a campanha antiga passa a "acompanhando"', async () => {
    await guardarCampanha('B', ['cai', 'dai'], 34);
    await montarFollowup();
    const sel = el.querySelector('#followup-periodo') as HTMLSelectElement;
    expect([...sel.options].map((o) => o.value)).toEqual(['21', '45', '60', '90']);
    expect(sel.value).toBe('21');
    expect(texto()).toContain('Cobrar conversa muito antiga pode soar estranho; a IA lê a conversa antes e quem respondeu nunca recebe nada sozinho.');
    await act(async () => escolher(sel, '45'));
    await pausa();
    expect((await lerConfigFollowup(db)).periodoDias).toBe(45);
    expect(el.querySelector('[aria-label="Campanhas guardadas"]')?.textContent).toContain('acompanhando (0 aguardando 3 dias, 2 prontos)');
    expect(el.querySelector('[aria-label="Situação agora"]')?.textContent).not.toContain('antigo');
  });

  it('"ver todas": mostra as 30 mais recentes e o botão revela o resto', async () => {
    for (let i = 0; i < 32; i += 1) await salvarCampanha(db, campanha(`K${String(i).padStart(2, '0')}`, [], i));
    await montarFollowup();
    const itens = () => el.querySelectorAll('[aria-label="Campanhas guardadas"] li').length;
    expect(itens()).toBe(30);
    expect(el.querySelector('[aria-label="Campanhas guardadas"] li')?.textContent).toContain('Campanha K00');
    await clicar(botao('Ver todas (32)'));
    expect(itens()).toBe(32);
  });

  it('"Verificar respostas agora" que lê 0 conversas explica o porquê (aqui: só há disparo antigo)', async () => {
    await guardarCampanha('B', ['cai', 'dai'], 40);
    await montarFollowup();
    await clicar(botao('Verificar respostas agora'));
    expect(el.querySelector('[data-testid="sem-leitura"]')?.textContent).toBe('Nada para verificar agora: 2 disparos são antigos (mais de 21 dias): aumente o período se quiser acompanhá-los.');
    expect(texto()).not.toContain('0 conversa(s) lida(s)');
  });

  it('sem nenhuma campanha: o clique explica que o follow-up só acompanha o que saiu pela aba 3', async () => {
    await montarFollowup();
    await clicar(botao('Verificar respostas agora'));
    expect(el.querySelector('[data-testid="sem-leitura"]')?.textContent).toMatch(/nenhuma campanha enviada pela aba 3\. Envio está guardada neste computador/);
  });

  it('WhatsApp fechado: diz isso e o que fazer (em vez de "0 conversa(s) lida(s)")', async () => {
    await guardarCampanha('A', ['ana'], 5);
    await montarFollowup();
    await clicar(botao('Verificar respostas agora'));
    expect(texto()).toContain('Não consegui ler as conversas: Abra o WhatsApp Web (web.whatsapp.com) nesta janela do Chrome. Nada foi alterado.');
    expect(texto()).not.toContain('0 conversa(s) lida(s)');
  });

  it('só há gente em "Precisa de você": o clique diz isso', async () => {
    const f: Followup = { id: 'A:ana', campanhaId: 'A', chave: 'ana', nome: 'Ana', primeiroNome: 'Ana', mensagemCampanha: 'Oi', enviadoEm: antes(5), estado: 'precisa', motivo: null, verificadoEm: antes(1), cobrancas: [], cobrancaModelo: null, cobrancaOrigem: null, atualizadoEm: antes(1) };
    await salvarFollowups(db, [f]);
    await montarFollowup();
    await clicar(botao('Verificar respostas agora'));
    expect(el.querySelector('[data-testid="sem-leitura"]')?.textContent).toBe('Nada para verificar agora: 1 contato espera por você em "Precisa de você".');
  });

  it('o aviso dos Termos do WhatsApp e as travas continuam na tela', async () => {
    await montarFollowup();
    expect(texto()).toContain('o envio automático pelo WhatsApp Web viola os Termos de Serviço do WhatsApp e pode levar ao bloqueio ou banimento do número');
    expect(texto()).toContain('no máximo 2 vezes');
    expect(texto()).toContain('Quem respondeu NUNCA recebe nada sozinho');
  });
});

describe('Automáticos: avisos com o nome do automático e explicações', () => {
  async function montarAutomaticos(ir?: (a: 'followup' | 'reativacao') => void) {
    await act(async () => {
      raiz.render(createElement(Automaticos, { db, crm, ativa: true, ir }));
    });
    await pausa();
  }

  it('função pura: cada automático sem mensagem aparece com o próprio nome e a aba certa', () => {
    expect(avisosDosAutomaticos({ followup: { desligadaSemTexto: false }, reativacao: { desligadaSemTexto: false } })).toEqual([]);
    expect(avisosDosAutomaticos({ followup: { desligadaSemTexto: false }, reativacao: { desligadaSemTexto: true } })).toEqual([
      { automatico: 'reativacao', texto: 'Reativação: desligada porque falta escrever a mensagem (aba Reativação).', aba: 'Reativação' },
    ]);
    const dois = avisosDosAutomaticos({ followup: { desligadaSemTexto: true }, reativacao: { desligadaSemTexto: true } });
    expect(dois.map((a) => a.automatico)).toEqual(['followup', 'reativacao']);
    expect(dois[0].texto).toMatch(/^Cobrança do Follow-up: desligada porque falta escrever a mensagem \(aba Follow-up/);
  });

  it('o painel mostra "Reativação: desligada porque falta escrever a mensagem" com botão que leva à aba; nunca o "Um dos automáticos"', async () => {
    // Follow-up com texto; só a Reativação ligada sem texto (config antiga: querLigar sem textos).
    await salvarConfigFollowup(db, { ...CONFIG_FOLLOWUP_PADRAO, textos1: ['Oi, {nome}! Passando para saber se viu minha mensagem.'] });
    await db.put('followupConfig', { id: 'reativacao', valor: { ...CONFIG_REATIVACAO_PADRAO, automatico: 'observacao' } });
    const destinos: string[] = [];
    await montarAutomaticos((a) => void destinos.push(a));
    expect(texto()).toContain('Reativação: desligada porque falta escrever a mensagem (aba Reativação).');
    expect(texto()).not.toContain('Cobrança do Follow-up: desligada porque falta');
    expect(texto()).not.toContain('Um dos automáticos');
    await clicar(botao('Ir para a aba Reativação'));
    expect(destinos).toEqual(['reativacao']);
  });

  it('explica o que é julgar, onde clicar (Acertou/Errou) e mostra o progresso "0 de 30"', async () => {
    await montarAutomaticos();
    expect(texto()).toContain('Julgar é dizer se a decisão da IA estava certa.');
    expect(texto()).toContain('clique em Acertou ou Errou');
    expect(texto()).toContain('Progresso: 0 de 30');
    expect(texto()).toContain('"Fila" é a lista de quem vai receber mensagem. "Teto" é o máximo de mensagens por dia');
    expect(texto()).not.toMatch(/\brodada\b/i);
  });
});

describe('Dados: backup automático', () => {
  const dadosVazios: DadosLocais = { contatos: [], campanhas: [], envios: [], naoEnviar: [] };
  async function montarDados() {
    await act(async () => {
      raiz.render(createElement(Dados, { db, dados: dadosVazios, aoMudar: async () => undefined, crm }));
    });
    await pausa();
  }
  const situacao = () => el.querySelector('[data-testid="situacao-backup"]') as HTMLElement;

  it('0.7.87: o texto diz que o backup é automático no CRM e que não precisa salvar nada no computador; o arquivo nasce desligado, sem alarme', async () => {
    await montarDados();
    expect(texto()).toContain('O backup é automático e fica no CRM: você não precisa salvar nada no computador.');
    expect(texto()).toContain('no máximo 4 por dia');
    expect(texto()).toContain('Nunca clique em Remover a extensão');
    expect(situacao().className).toBe('info');
    expect(situacao().textContent).toContain('desligada. Não precisa: o backup é automático no CRM');
  });

  it('com a cópia em arquivo ligada de propósito e sem nenhum backup ainda: aviso âmbar', async () => {
    await db.put('followupConfig', { id: 'backupAuto', valor: { ...ESTADO_LIGADO, frequencia: 'diaria' } });
    await montarDados();
    expect(situacao().className).toBe('aviso');
    expect(situacao().textContent).toContain('Ainda não foi feito nenhum backup em arquivo');
  });

  it('último backup de hoje: texto com hora e arquivo, sem aviso', async () => {
    const quando = new Date(Date.now() - 60_000).toISOString();
    await db.put('followupConfig', { id: 'backupAuto', valor: { ...ESTADO_LIGADO, frequencia: 'diaria', ultimoEm: quando, ultimoArquivo: 'VitaZap-backups/vita-zap-backup-ter.json' } });
    await montarDados();
    expect(situacao().className).toBe('info');
    expect(situacao().textContent).toMatch(/^Último backup em arquivo: hoje às \d\d:\d\d \(arquivo VitaZap-backups\/vita-zap-backup-ter\.json\)\.$/);
  });

  it('mais de 2 dias sem backup: aviso âmbar', async () => {
    await db.put('followupConfig', { id: 'backupAuto', valor: { ...ESTADO_LIGADO, frequencia: 'diaria', ultimoEm: antes(5), ultimoArquivo: 'VitaZap-backups/x.json' } });
    await montarDados();
    expect(situacao().className).toBe('aviso');
    expect(situacao().textContent).toContain('faz 5 dias sem backup em arquivo');
  });

  it('0.7.87: a opção "Também guardar uma cópia em arquivo no computador" nasce desligada; ligar e desligar é gravado como escolha da pessoa', async () => {
    await montarDados();
    const achar = () => [...el.querySelectorAll('input[type="checkbox"]')].find((c) => c.parentElement?.textContent?.includes('Também guardar uma cópia em arquivo no computador')) as HTMLInputElement;
    expect(achar().checked).toBe(false);
    await clicar(achar());
    expect(await lerEstadoBackupAuto(db)).toMatchObject({ ligado: true, escolhido: true });
    await clicar(achar());
    expect(await lerEstadoBackupAuto(db)).toMatchObject({ ligado: false, escolhido: true });
  });

  it('"Fazer backup agora" com dados: grava pelo adaptador e mostra o arquivo; sem dados: avisa e não grava nada', async () => {
    await montarDados();
    await clicar(botao('Baixar backup agora'));
    expect(baixar).not.toHaveBeenCalled();
    expect(texto()).toContain('Não há nada para guardar ainda');

    await salvarCampanha(db, campanha('A', ['ana'], 2));
    await clicar(botao('Baixar backup agora'));
    expect(baixar).toHaveBeenCalledTimes(1);
    expect(baixar.mock.calls[0][0]).toBe('VitaZap-backups/vita-zap-backup-semanal.json'); // 0.7.77: o padrão é o arquivo semanal
    expect(JSON.parse(baixar.mock.calls[0][1] as string)).toMatchObject({ formato: 'vita-zap-backup', versao: 2 });
    expect(texto()).toMatch(/Backup feito: na pasta Downloads, em VitaZap-backups\/vita-zap-backup-/);
    expect(situacao().textContent).toMatch(/Último backup em arquivo: hoje às/);
  });

  it('falha no download: o painel NÃO quebra, mostra o erro e guarda para a próxima vez', async () => {
    await salvarCampanha(db, campanha('A', ['ana'], 2));
    baixar.mockRejectedValueOnce(new Error('o Chrome interrompeu o download (FILE_ACCESS_DENIED)'));
    await montarDados();
    await clicar(botao('Baixar backup agora'));
    expect(texto()).toContain('Não consegui fazer o backup: o Chrome interrompeu o download (FILE_ACCESS_DENIED)');
    expect(texto()).toContain('O último backup em arquivo falhou: o Chrome interrompeu o download (FILE_ACCESS_DENIED)');
    expect((await lerEstadoBackupAuto(db)).ultimoErro).toContain('FILE_ACCESS_DENIED');
    expect(el.querySelector('h3')).not.toBeNull(); // o resto da aba segue de pé
  });

  it('o destaque da restauração (vindo do cartão de extensão vazia) aparece com o caminho do arquivo', async () => {
    await act(async () => {
      raiz.render(createElement(Dados, { db, dados: dadosVazios, aoMudar: async () => undefined, crm, destacarRestauracao: true }));
    });
    await pausa();
    expect(texto()).toContain('Para restaurar: escolha o arquivo em "Importar backup (JSON)"');
    expect(el.querySelector('#restaurar-backup')).not.toBeNull();
  });
});

describe('cartão "Parece que este Vita Zap está vazio"', () => {
  it('mostra a frase e leva à restauração; "Estou começando agora" dispensa', async () => {
    const chamadas: string[] = [];
    await act(async () => {
      raiz.render(createElement(CartaoVazio, { aoRestaurar: () => void chamadas.push('restaurar'), aoDispensar: () => void chamadas.push('dispensar') }));
    });
    expect(texto()).toContain('Parece que este Vita Zap está vazio');
    expect(texto()).toContain('Se você já usava, restaure o backup.');
    await clicar(botao('Restaurar um backup'));
    await clicar(botao('Estou começando agora'));
    expect(chamadas).toEqual(['restaurar', 'dispensar']);
  });
});
