// 0.7.69: backup automático diário. Regras puras + orquestrador (nome por dia da semana, uma vez por dia, falha não quebra, desligado não roda,
// extensão vazia não sobrescreve), o adaptador de chrome.downloads com mock e a arquitetura (chrome.downloads em UM módulo; permissão no manifesto).

import 'fake-indexeddb/auto';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { abrirBanco, exportarTudo, lerEstadoBackupAuto, salvarCampanha, salvarEstadoBackupAuto, type Banco } from '../src/shared/banco';
import {
  ESTADO_BACKUP_PADRAO,
  MSG_BACKUP_VAZIO,
  avaliarBackup,
  backupVazio,
  devidoBackup,
  extensaoVazia,
  fazerBackup,
  nomeDoArquivoDeBackup,
  normalizarEstadoBackupAuto,
  type DepsBackup,
  type EstadoBackupAuto,
} from '../src/shared/backup-automatico';
import type { Campanha } from '../src/shared/campanha';
import { lerBackup } from '../src/shared/exportar';
import { FILTROS_PADRAO } from '../src/shared/filtros';
import { baixarArquivoJson } from '../src/sidepanel/downloads';
import { depsDoBackup } from '../src/sidepanel/backup-automatico';

/** Desde a 0.7.87 o backup em arquivo nasce desligado; estes testes exercitam o caso em que a pessoa o ligou de propósito. */
const ESTADO_LIGADO = { ...ESTADO_BACKUP_PADRAO, ligado: true, escolhido: true };

// 17/11/2026 10:00 em Fortaleza (terça-feira)
const AGORA = new Date('2026-11-17T13:00:00.000Z');
const maisHoras = (h: number) => new Date(AGORA.getTime() + h * 3_600_000);
let n = 0;

const campanhaComAnexo = (): Campanha => ({
  id: 'c1',
  nome: 'Campanha fictícia',
  criadaEm: AGORA.toISOString(),
  aprovadaEm: AGORA.toISOString(),
  termoBusca: 'CLIENTE',
  filtros: FILTROS_PADRAO,
  modelos: ['Oi {primeiroNome}'],
  status: 'concluida',
  motivoPausa: null,
  itens: [{ chave: 'ana', nome: 'Ana', primeiroNome: 'Ana', modelo: 'Oi', status: 'enviado', motivo: null, atualizadoEm: AGORA.toISOString() }],
  problemasSeguidos: 0,
  ultimoEnvioEm: null,
  intervaloAtualSeg: null,
  anexos: [{ id: 'a1', nome: 'tabela.pdf', tipo: 'application/pdf', tamanho: 1234, hash: 'abc' }],
});

async function bancoComDados(): Promise<Banco> {
  const db = await abrirBanco(`backup-auto-${Date.now()}-${(n += 1)}`);
  await salvarCampanha(db, campanhaComAnexo());
  return db;
}

/** Dependências falsas com estado em memória e um "download" que só anota o que recebeu. */
function falsas(inicial: Partial<EstadoBackupAuto> = {}, extra: Partial<DepsBackup> = {}, vazio = false) {
  let estado: EstadoBackupAuto = { ...ESTADO_LIGADO, frequencia: 'diaria', ...inicial }; // estes testes são do modo diário; o semanal tem o seu bloco abaixo
  const baixados: Array<{ nome: string; json: string }> = [];
  const deps: DepsBackup = {
    lerEstado: async () => estado,
    salvarEstado: async (e) => void (estado = e),
    gerar: async (agora) => {
      const db = await abrirBanco(`backup-auto-g-${Date.now()}-${(n += 1)}`);
      if (!vazio) await salvarCampanha(db, campanhaComAnexo());
      return exportarTudo(db, agora, '0.7.69');
    },
    baixar: async (nome, json) => void baixados.push({ nome, json }),
    ...extra,
  };
  return { deps, baixados, estado: () => estado };
}

describe('nome do arquivo: 7 arquivos que se revezam', () => {
  it('um nome por dia da semana (fuso de Fortaleza), sempre na pasta VitaZap-backups', () => {
    const dias = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'];
    for (const [i, d] of dias.entries()) {
      expect(nomeDoArquivoDeBackup(new Date(Date.UTC(2026, 10, 15 + i, 15, 0))), d).toBe(`VitaZap-backups/vita-zap-backup-${d}.json`);
    }
    // 22:00 de terça em Fortaleza já é quarta (01:00) em UTC: vale o dia de Fortaleza
    expect(nomeDoArquivoDeBackup(new Date('2026-11-18T01:00:00Z'))).toBe('VitaZap-backups/vita-zap-backup-ter.json');
    expect(new Set(dias.map((_, i) => nomeDoArquivoDeBackup(new Date(Date.UTC(2026, 10, 15 + i, 15, 0))))).size).toBe(7);
  });
});

describe('estado e avaliação (o texto da aba Dados)', () => {
  it('estado saneado: DESLIGADO por padrão (0.7.87), lixo vira padrão', () => {
    expect(normalizarEstadoBackupAuto(null)).toEqual(ESTADO_BACKUP_PADRAO);
    expect(normalizarEstadoBackupAuto({ ligado: false, ultimoEm: 5 as never })).toMatchObject({ ligado: false, ultimoEm: null });
    expect(ESTADO_BACKUP_PADRAO.ligado).toBe(false);
  });

  it('0.7.87: estado gravado nas versões anteriores (ligado: true, sem a marca "escolhido") vale como desligado; quem escolheu ligar continua ligado', () => {
    expect(normalizarEstadoBackupAuto({ ligado: true, frequencia: 'semanal', ultimoEm: AGORA.toISOString() } as never)).toMatchObject({ ligado: false, escolhido: false, ultimoEm: AGORA.toISOString() });
    expect(normalizarEstadoBackupAuto({ ligado: true, escolhido: true } as never)).toMatchObject({ ligado: true, escolhido: true });
    expect(normalizarEstadoBackupAuto({ ligado: false, escolhido: true } as never)).toMatchObject({ ligado: false, escolhido: true });
  });

  it('"Último backup automático: hoje às HH:MM (arquivo …)"', () => {
    const e = { ...ESTADO_LIGADO, frequencia: 'diaria' as const, ultimoEm: new Date(AGORA.getTime() - 30 * 60_000).toISOString(), ultimoArquivo: nomeDoArquivoDeBackup(AGORA) };
    expect(avaliarBackup(e, AGORA)).toEqual({ nivel: 'ok', texto: 'Último backup em arquivo: hoje às 09:30 (arquivo VitaZap-backups/vita-zap-backup-ter.json).', erro: null });
  });

  it('ontem e 2 dias atrás ainda são normais; mais de 2 dias vira aviso âmbar; nunca fez também', () => {
    const em = (dias: number) => ({ ...ESTADO_LIGADO, frequencia: 'diaria' as const, ultimoEm: new Date(AGORA.getTime() - dias * 86_400_000).toISOString(), ultimoArquivo: 'VitaZap-backups/x.json' });
    expect(avaliarBackup(em(1), AGORA)).toMatchObject({ nivel: 'ok', texto: expect.stringContaining('ontem às 10:00') });
    expect(avaliarBackup(em(2), AGORA)).toMatchObject({ nivel: 'ok', texto: expect.stringContaining('em 15/11 às 10:00') });
    const velho = avaliarBackup(em(3), AGORA);
    expect(velho.nivel).toBe('aviso');
    expect(velho.texto).toContain('faz 3 dias sem backup em arquivo');
    expect(velho.texto).toContain('Baixar backup agora');
    expect(avaliarBackup(ESTADO_LIGADO, AGORA)).toMatchObject({ nivel: 'aviso', texto: expect.stringContaining('Ainda não foi feito nenhum backup em arquivo') });
    // Desligado (padrão): nada de alarme, só o aviso de que o backup de verdade é o do CRM.
    expect(avaliarBackup(ESTADO_BACKUP_PADRAO, AGORA)).toMatchObject({ nivel: 'ok', texto: expect.stringContaining('desligada. Não precisa: o backup é automático no CRM') });
    expect(avaliarBackup({ ...em(30), ligado: false }, AGORA).nivel).toBe('ok'); // arquivo velho com a opção desligada não é motivo de aviso
  });

  it('o último erro aparece em separado, em português', () => {
    const a = avaliarBackup({ ...ESTADO_LIGADO, ultimoErro: 'o Chrome interrompeu o download (FILE_ACCESS_DENIED)' }, AGORA);
    expect(a.erro).toBe('O último backup em arquivo falhou: o Chrome interrompeu o download (FILE_ACCESS_DENIED)');
  });

  it('extensão vazia: nenhuma campanha e nenhum contato varrido', () => {
    expect(extensaoVazia({ campanhas: [], contatos: [] })).toBe(true);
    expect(extensaoVazia({ campanhas: [{}], contatos: [] })).toBe(false);
    expect(extensaoVazia({ campanhas: [], contatos: [{}] })).toBe(false);
  });
});

describe('fazerBackup (orquestrador)', () => {
  it('primeira abertura do dia: gera o MESMO backup completo e grava no arquivo do dia, sem anexos (só os metadados)', async () => {
    const t = falsas();
    const r = await fazerBackup(t.deps, AGORA);
    expect(r).toEqual({ status: 'feito', arquivo: 'VitaZap-backups/vita-zap-backup-ter.json' });
    expect(t.baixados).toHaveLength(1);
    expect(t.baixados[0].nome).toBe('VitaZap-backups/vita-zap-backup-ter.json');
    const lido = lerBackup(t.baixados[0].json);
    expect(lido.ok).toBe(true);
    const bruto = JSON.parse(t.baixados[0].json) as { formato: string; versao: number; lojas: Record<string, unknown> };
    expect(bruto).toMatchObject({ formato: 'vita-zap-backup', versao: 2 });
    expect(Object.keys(bruto.lojas)).not.toContain('anexos'); // os arquivos anexados nunca entram (regra da 0.7.65)
    expect(JSON.stringify(bruto)).not.toMatch(/blob|base64/i);
    expect(JSON.stringify(bruto.lojas.campanhas)).toContain('tabela.pdf'); // só o nome e os metadados
    expect(t.estado()).toMatchObject({ ultimoEm: AGORA.toISOString(), ultimoArquivo: 'VitaZap-backups/vita-zap-backup-ter.json', ultimoErro: null });
  });

  it('só uma vez por dia; no dia seguinte faz de novo, em outro arquivo', async () => {
    const t = falsas();
    await fazerBackup(t.deps, AGORA);
    expect(await fazerBackup(t.deps, maisHoras(3))).toEqual({ status: 'pulado', motivo: 'ja_feito_hoje' });
    expect(t.baixados).toHaveLength(1);
    const amanha = maisHoras(24);
    expect(await fazerBackup(t.deps, amanha)).toEqual({ status: 'feito', arquivo: 'VitaZap-backups/vita-zap-backup-qua.json' });
    expect(t.baixados.map((b) => b.nome)).toEqual(['VitaZap-backups/vita-zap-backup-ter.json', 'VitaZap-backups/vita-zap-backup-qua.json']);
  });

  it('desligado não roda sozinho; o botão "Fazer backup agora" (forçar) roda mesmo desligado e mesmo já feito hoje', async () => {
    const t = falsas({ ligado: false });
    expect(await fazerBackup(t.deps, AGORA)).toEqual({ status: 'pulado', motivo: 'desligado' });
    expect(t.baixados).toHaveLength(0);
    expect(devidoBackup({ ...ESTADO_LIGADO, ligado: false }, AGORA)).toBe(false);
    expect((await fazerBackup(t.deps, AGORA, { forcar: true })).status).toBe('feito');
    expect((await fazerBackup(t.deps, AGORA, { forcar: true })).status).toBe('feito');
    expect(t.baixados).toHaveLength(2);
  });

  it('falha NÃO lança: vira erro registrado no estado, o último backup bom é preservado e a nova tentativa espera 30 min', async () => {
    const bom = { ultimoEm: antesDeOntem(), ultimoArquivo: 'VitaZap-backups/vita-zap-backup-dom.json' };
    const t = falsas(bom, { baixar: async () => Promise.reject(new Error('o Chrome interrompeu o download (FILE_ACCESS_DENIED)')) });
    const r = await fazerBackup(t.deps, AGORA);
    expect(r).toEqual({ status: 'erro', erro: 'o Chrome interrompeu o download (FILE_ACCESS_DENIED)' });
    expect(t.estado()).toMatchObject({ ...bom, ultimoErro: 'o Chrome interrompeu o download (FILE_ACCESS_DENIED)', ultimoErroEm: AGORA.toISOString() });
    expect(await fazerBackup(t.deps, new Date(AGORA.getTime() + 10 * 60_000))).toEqual({ status: 'pulado', motivo: 'aguardando' });
    expect((await fazerBackup(t.deps, new Date(AGORA.getTime() + 31 * 60_000))).status).toBe('erro'); // tenta de novo (e falha de novo, sem quebrar)
  });

  it('falhas em qualquer etapa (ler estado, gerar, anotar) nunca viram exceção', async () => {
    expect((await fazerBackup(falsas({}, { lerEstado: async () => Promise.reject(new Error('banco fechado')) }).deps, AGORA)).status).toBe('erro');
    expect(await fazerBackup(falsas({}, { gerar: async () => Promise.reject(new Error('sem memória')) }).deps, AGORA)).toEqual({ status: 'erro', erro: 'sem memória' });
    const semAnotar = falsas({}, { salvarEstado: async () => Promise.reject(new Error('disco cheio')) });
    expect((await fazerBackup(semAnotar.deps, AGORA)).status).toBe('feito'); // o arquivo saiu; só a anotação falhou
    expect((await fazerBackup(falsas({}, { baixar: async () => Promise.reject('texto solto') }).deps, AGORA)).status).toBe('erro');
  });

  it('um backup que dá certo apaga o erro antigo', async () => {
    const t = falsas({ ultimoErro: 'antigo', ultimoErroEm: new Date(AGORA.getTime() - 3_600_000).toISOString() });
    expect((await fazerBackup(t.deps, AGORA)).status).toBe('feito');
    expect(t.estado()).toMatchObject({ ultimoErro: null, ultimoErroEm: null });
  });

  it('extensão VAZIA não grava nada (não sobrescreve o arquivo bom da semana passada), nem pelo botão', async () => {
    const t = falsas({}, {}, true);
    expect(await fazerBackup(t.deps, AGORA)).toEqual({ status: 'pulado', motivo: 'vazio' });
    expect(await fazerBackup(t.deps, AGORA, { forcar: true })).toEqual({ status: 'pulado', motivo: 'vazio' });
    expect(t.baixados).toHaveLength(0);
    expect(t.estado().ultimoEm).toBeNull();
    expect(MSG_BACKUP_VAZIO).toMatch(/nenhum arquivo foi gravado/);
    const db = await abrirBanco(`backup-vazio-${Date.now()}-${(n += 1)}`);
    expect(backupVazio(await exportarTudo(db, AGORA, 'x'))).toBe(true);
    expect(backupVazio(await exportarTudo(await bancoComDados(), AGORA, 'x'))).toBe(false);
  });

  it('dois pedidos ao mesmo tempo geram um arquivo só', async () => {
    const t = falsas();
    const [a, b] = await Promise.all([fazerBackup(t.deps, AGORA), fazerBackup(t.deps, AGORA)]);
    expect(a).toEqual(b);
    expect(t.baixados).toHaveLength(1);
  });

  it('ligado ao banco de verdade: estado persiste em followupConfig e fica FORA do backup', async () => {
    const db = await bancoComDados();
    const baixados: string[] = [];
    const deps = { ...depsDoBackup(db), baixar: async (_: string, json: string) => void baixados.push(json) };
    await salvarEstadoBackupAuto(db, ESTADO_LIGADO); // 0.7.87: nasce desligado; aqui a pessoa ligou
    expect((await fazerBackup(deps, AGORA)).status).toBe('feito');
    expect(await lerEstadoBackupAuto(db)).toMatchObject({ ligado: true, ultimoEm: AGORA.toISOString() });
    await salvarEstadoBackupAuto(db, { ...(await lerEstadoBackupAuto(db)), ligado: false });
    expect((await lerEstadoBackupAuto(db)).ligado).toBe(false);
    expect(baixados[0]).not.toContain('backupAuto');
    expect(JSON.stringify(await exportarTudo(db, AGORA, 'x'))).not.toContain('backupAuto');
  });
});

function antesDeOntem(): string {
  return new Date(AGORA.getTime() - 40 * 3_600_000).toISOString();
}

// ── Adaptador de chrome.downloads (mock) ────────────────────────────────────

type ChromeComDownloads = { downloads?: { download: ReturnType<typeof vi.fn>; search: ReturnType<typeof vi.fn> } };
const global_ = globalThis as unknown as { chrome?: ChromeComDownloads };

afterEach(() => {
  delete global_.chrome;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe('adaptador baixarArquivoJson', () => {
  function instalar(estados: Array<{ state: string; error?: string }>, id: number | null = 7) {
    const download = vi.fn(async () => id ?? undefined);
    let i = 0;
    const search = vi.fn(async () => [estados[Math.min(i++, estados.length - 1)]]);
    global_.chrome = { downloads: { download, search } };
    const criar = vi.spyOn(URL, 'createObjectURL').mockReturnValue('blob:vita-zap-teste');
    const soltar = vi.spyOn(URL, 'revokeObjectURL').mockImplementation(() => undefined);
    return { download, search, criar, soltar };
  }

  it('pede ao Chrome o arquivo na subpasta, sobrescrevendo e sem janela de "salvar como"; solta a URL no fim', async () => {
    const m = instalar([{ state: 'complete' }]);
    await baixarArquivoJson('VitaZap-backups/vita-zap-backup-ter.json', '{"a":1}');
    expect(m.download).toHaveBeenCalledWith({ url: 'blob:vita-zap-teste', filename: 'VitaZap-backups/vita-zap-backup-ter.json', conflictAction: 'overwrite', saveAs: false });
    const blob = m.criar.mock.calls[0][0] as Blob;
    expect(blob.type).toBe('application/json');
    expect(await blob.text()).toBe('{"a":1}');
    expect(m.search).toHaveBeenCalledWith({ id: 7 });
    expect(m.soltar).toHaveBeenCalledWith('blob:vita-zap-teste');
  });

  it('espera o Chrome terminar (em andamento → completo)', async () => {
    const m = instalar([{ state: 'in_progress' }, { state: 'in_progress' }, { state: 'complete' }]);
    await baixarArquivoJson('VitaZap-backups/x.json', '{}');
    expect(m.search.mock.calls.length).toBe(3);
  });

  it('download interrompido, recusado ou sem confirmação vira erro em português (e a URL é solta)', async () => {
    const a = instalar([{ state: 'interrupted', error: 'FILE_ACCESS_DENIED' }]);
    await expect(baixarArquivoJson('x.json', '{}')).rejects.toThrow('o Chrome interrompeu o download (FILE_ACCESS_DENIED)');
    expect(a.soltar).toHaveBeenCalled();
    instalar([{ state: 'complete' }], null);
    await expect(baixarArquivoJson('x.json', '{}')).rejects.toThrow('o Chrome não aceitou o download');
    const c = instalar([{ state: 'complete' }]);
    c.download.mockRejectedValueOnce(new Error('Invalid filename'));
    await expect(baixarArquivoJson('x.json', '{}')).rejects.toThrow('Invalid filename');
    expect(c.soltar).toHaveBeenCalled();
  });

  it('sem confirmação em 60 s: erro, não trava o painel', async () => {
    vi.useFakeTimers();
    const m = instalar([{ state: 'in_progress' }]);
    const p = baixarArquivoJson('x.json', '{}').catch((e: Error) => e.message);
    await vi.advanceTimersByTimeAsync(61_000);
    expect(await p).toMatch(/não confirmou que gravou o arquivo/);
    expect(m.soltar).toHaveBeenCalled();
  });

  it('sem a permissão "downloads" (chrome.downloads ausente) explica o que fazer, sem estourar', async () => {
    global_.chrome = {};
    await expect(baixarArquivoJson('x.json', '{}')).rejects.toThrow(/permissão de downloads/);
    delete global_.chrome;
    await expect(baixarArquivoJson('x.json', '{}')).rejects.toThrow(/permissão de downloads/);
  });
});

// ── Arquitetura ─────────────────────────────────────────────────────────────

const RAIZ = join(__dirname, '..');
const listar = (dir: string): string[] => readdirSync(dir).flatMap((nome) => (statSync(join(dir, nome)).isDirectory() ? listar(join(dir, nome)) : /\.(ts|tsx)$/.test(nome) ? [join(dir, nome)] : []));
const semComentarios = (c: string) => c.replace(/\/\*[\s\S]*?\*\//g, '').replace(/(^|[^:'"`\\])\/\/.*$/gm, '$1');

describe('arquitetura do backup automático', () => {
  const fontes = listar(join(RAIZ, 'src')).map((p) => ({ caminho: relative(RAIZ, p).replace(/\\/g, '/'), codigo: semComentarios(readFileSync(p, 'utf8')) }));

  it('chrome.downloads só aparece no adaptador src/sidepanel/downloads.ts (o service worker nem o conhece)', () => {
    expect(fontes.filter((f) => /chrome\s*\.\s*downloads|chrome\[['"]downloads['"]\]/.test(f.codigo)).map((f) => f.caminho)).toEqual(['src/sidepanel/downloads.ts']);
    expect(fontes.filter((f) => f.caminho.startsWith('src/background/') && /downloads/.test(f.codigo))).toEqual([]);
  });

  it('o adaptador sobrescreve, sem janela, e gera o Blob no painel (nunca data: URL nem service worker)', () => {
    const a = fontes.find((f) => f.caminho === 'src/sidepanel/downloads.ts')?.codigo ?? '';
    expect(a).toMatch(/conflictAction:\s*'overwrite'/);
    expect(a).toMatch(/saveAs:\s*false/);
    expect(a).toMatch(/URL\.createObjectURL/);
    expect(a).not.toMatch(/data:application/);
  });

  it('o manifesto pede "downloads" (e só ele a mais)', () => {
    const m = JSON.parse(readFileSync(join(RAIZ, 'public', 'manifest.json'), 'utf8')) as { permissions: string[] };
    expect(m.permissions).toContain('downloads');
    expect([...m.permissions].sort()).toEqual(['alarms', 'downloads', 'notifications', 'scripting', 'sidePanel', 'storage']);
  });

  it('a lógica do backup (shared) não conhece chrome nem DOM', () => {
    const l = fontes.find((f) => f.caminho === 'src/shared/backup-automatico.ts')?.codigo ?? '';
    expect(l).not.toMatch(/\bchrome\b|\bdocument\b|\bwindow\b|createObjectURL/);
  });
});
