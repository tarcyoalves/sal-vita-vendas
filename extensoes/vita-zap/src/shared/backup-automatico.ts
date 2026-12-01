// Backup automático diário em arquivo (v0.7.69). Regras PURAS + o orquestrador, sem chrome e sem DOM: quem gera o texto do backup
// (exportarTudo) e quem grava o arquivo (o adaptador sidepanel/downloads.ts) entram por `DepsBackup`.
//
// Por que existe: os dados do Vita Zap ficam só no IndexedDB deste Chrome. Remover a extensão apaga tudo (já aconteceu uma vez).
// Uma cópia por dia, em 7 arquivos rotativos (um por dia da semana) na pasta Downloads/VitaZap-backups, é o seguro.
//
// Regras de segurança:
//  - é o MESMO backup completo da aba Dados (exportarTudo), sem anexos (os arquivos anexados nunca entram em backup);
//  - falha NUNCA lança: vira `ultimoErro`, que a aba Dados mostra;
//  - extensão VAZIA não faz backup: um backup vazio sobrescreveria o arquivo bom do mesmo dia da semana da semana passada.

import { diasDesde } from './followup';
import { formatarDataBr, hojeNoFuso, partesNoFuso } from './datas';
import type { BackupArquivo } from './exportar';

export const PASTA_BACKUPS = 'VitaZap-backups';
const DIAS_DA_SEMANA = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'] as const;
/** Depois de uma falha, não tenta de novo (sozinho) antes disto: o painel aberto não fica pedindo download a cada minuto. */
const ESPERA_APOS_ERRO_MS = 30 * 60_000;
/** Mais que isto sem backup: aviso âmbar na aba Dados. */
export const DIAS_SEM_BACKUP_AVISO = 2;

export interface EstadoBackupAuto {
  /** Ligado por padrão. */
  ligado: boolean;
  /** Último backup que o navegador confirmou ter gravado (ISO). */
  ultimoEm: string | null;
  ultimoArquivo: string | null;
  /** Último erro (texto para o atendente) e quando; some no próximo backup bom. */
  ultimoErro: string | null;
  ultimoErroEm: string | null;
}

export const ESTADO_BACKUP_PADRAO: EstadoBackupAuto = { ligado: true, ultimoEm: null, ultimoArquivo: null, ultimoErro: null, ultimoErroEm: null };

const texto = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);

export function normalizarEstadoBackupAuto(v: Partial<EstadoBackupAuto> | null | undefined): EstadoBackupAuto {
  return {
    ligado: v?.ligado !== false,
    ultimoEm: texto(v?.ultimoEm),
    ultimoArquivo: texto(v?.ultimoArquivo),
    ultimoErro: texto(v?.ultimoErro),
    ultimoErroEm: texto(v?.ultimoErroEm),
  };
}

/** `VitaZap-backups/vita-zap-backup-<seg|ter|qua|qui|sex|sab|dom>.json` (dia da semana em Fortaleza): 7 arquivos que se revezam. */
export function nomeDoArquivoDeBackup(agora: Date): string {
  const dia = DIAS_DA_SEMANA[partesNoFuso(agora).diaSemana] ?? 'dom';
  return `${PASTA_BACKUPS}/vita-zap-backup-${dia}.json`;
}

/** O backup de hoje ainda não foi feito (e está ligado)? */
export function devidoBackup(e: EstadoBackupAuto, agora: Date): boolean {
  if (!e.ligado) return false;
  if (e.ultimoEm && hojeNoFuso(new Date(e.ultimoEm)) === hojeNoFuso(agora)) return false;
  if (e.ultimoErroEm && agora.getTime() - new Date(e.ultimoErroEm).getTime() < ESPERA_APOS_ERRO_MS) return false;
  return true;
}

/** Backup sem nada dentro (extensão vazia): não se grava por cima de um arquivo bom. */
export function backupVazio(b: Pick<BackupArquivo, 'lojas'>): boolean {
  const l = b.lojas;
  return l.contatos.length === 0 && l.campanhas.length === 0 && l.envios.length === 0 && l.naoEnviar.length === 0 && l.followups.length === 0 && l.reativacoes.length === 0;
}

const hora = (d: Date): string => {
  const p = partesNoFuso(d);
  return `${String(p.hora).padStart(2, '0')}:${String(p.minuto).padStart(2, '0')}`;
};

export interface AvaliacaoBackup {
  /** ok = verde/neutro; aviso = âmbar. */
  nivel: 'ok' | 'aviso';
  texto: string;
  /** Erro do último backup, se houve (mostrado em separado). */
  erro: string | null;
}

/** O texto da aba Dados: quando foi o último backup automático, ou o aviso âmbar (nunca fez, desligado, mais de 2 dias). */
export function avaliarBackup(e: EstadoBackupAuto, agora: Date): AvaliacaoBackup {
  const erro = e.ultimoErro ? `O último backup automático falhou: ${e.ultimoErro}` : null;
  if (!e.ultimoEm) {
    return {
      nivel: 'aviso',
      texto: e.ligado ? 'Ainda não foi feito nenhum backup automático neste computador. Clique em "Fazer backup agora".' : 'Nenhum backup automático foi feito neste computador e ele está desligado. Ligue-o ou clique em "Fazer backup agora".',
      erro,
    };
  }
  const quando = new Date(e.ultimoEm);
  const dias = diasDesde(e.ultimoEm, agora);
  const arquivo = e.ultimoArquivo ? ` (arquivo ${e.ultimoArquivo})` : '';
  const dataHora = dias === 0 ? `hoje às ${hora(quando)}` : dias === 1 ? `ontem às ${hora(quando)}` : `em ${formatarDataBr(hojeNoFuso(quando)).slice(0, 5)} às ${hora(quando)}`;
  if (dias > DIAS_SEM_BACKUP_AVISO) {
    return { nivel: 'aviso', texto: `Atenção: faz ${dias} dias sem backup (o último foi ${dataHora}${arquivo}). Clique em "Fazer backup agora".`, erro };
  }
  return { nivel: 'ok', texto: `Último backup automático: ${dataHora}${arquivo}.`, erro };
}

// ── Orquestração ────────────────────────────────────────────────────────────

export interface DepsBackup {
  lerEstado: () => Promise<EstadoBackupAuto>;
  salvarEstado: (e: EstadoBackupAuto) => Promise<void>;
  /** O mesmo backup completo da aba Dados. */
  gerar: (agora: Date) => Promise<BackupArquivo>;
  /** Grava o arquivo (pasta Downloads). Rejeita se o navegador não conseguiu. */
  baixar: (nomeDoArquivo: string, json: string) => Promise<void>;
}

export type ResultadoBackup =
  | { status: 'feito'; arquivo: string }
  | { status: 'pulado'; motivo: 'desligado' | 'ja_feito_hoje' | 'aguardando' | 'vazio' }
  | { status: 'erro'; erro: string };

export const MSG_BACKUP_VAZIO = 'Não há nada para guardar ainda (o Vita Zap está vazio), então nenhum arquivo foi gravado: o backup anterior continua como estava.';

function textoDoErro(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  return m.trim() === '' ? 'erro desconhecido' : m.trim().slice(0, 300);
}

let emAndamento: Promise<ResultadoBackup> | null = null;

/**
 * Faz o backup do dia. Sem `forcar` (abertura do painel / conferência periódica): só se está ligado e ainda não foi feito hoje.
 * Com `forcar` ("Fazer backup agora"): faz sempre, mesmo desligado. NUNCA lança.
 */
export function fazerBackup(deps: DepsBackup, agora: Date, opcoes: { forcar?: boolean } = {}): Promise<ResultadoBackup> {
  if (emAndamento) return emAndamento; // dois painéis/cliques ao mesmo tempo: um só arquivo
  const p = executar(deps, agora, opcoes.forcar === true).finally(() => {
    emAndamento = null;
  });
  emAndamento = p;
  return p;
}

async function executar(deps: DepsBackup, agora: Date, forcar: boolean): Promise<ResultadoBackup> {
  let estado: EstadoBackupAuto;
  try {
    estado = await deps.lerEstado();
  } catch (e) {
    return { status: 'erro', erro: textoDoErro(e) };
  }
  if (!forcar) {
    if (!estado.ligado) return { status: 'pulado', motivo: 'desligado' };
    if (!devidoBackup(estado, agora)) return { status: 'pulado', motivo: estado.ultimoEm && hojeNoFuso(new Date(estado.ultimoEm)) === hojeNoFuso(agora) ? 'ja_feito_hoje' : 'aguardando' };
  }
  const guardar = async (novo: EstadoBackupAuto): Promise<void> => {
    try {
      await deps.salvarEstado(novo);
    } catch {
      /* sem conseguir anotar: o backup em si já foi (ou falhou) e o painel segue */
    }
  };
  try {
    const backup = await deps.gerar(agora);
    if (backupVazio(backup)) return { status: 'pulado', motivo: 'vazio' };
    const arquivo = nomeDoArquivoDeBackup(agora);
    await deps.baixar(arquivo, JSON.stringify(backup, null, 2));
    await guardar({ ...estado, ultimoEm: agora.toISOString(), ultimoArquivo: arquivo, ultimoErro: null, ultimoErroEm: null });
    return { status: 'feito', arquivo };
  } catch (e) {
    const erro = textoDoErro(e);
    await guardar({ ...estado, ultimoErro: erro, ultimoErroEm: agora.toISOString() });
    return { status: 'erro', erro };
  }
}

/** Nenhuma campanha e nenhum contato varrido: o Vita Zap parece recém-instalado (ou perdeu os dados). */
export function extensaoVazia(d: { campanhas: ReadonlyArray<unknown>; contatos: ReadonlyArray<unknown> }): boolean {
  return d.campanhas.length === 0 && d.contatos.length === 0;
}
