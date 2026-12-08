// Backup automático dos dados da extensão NO CRM, 2x por dia (0.7.77). Regras PURAS + o orquestrador, sem chrome e sem DOM: quem gera o
// backup, quem fala com o CRM e quem agenda o alarme entram por `DepsBackupCrm` (o adaptador de alarmes está em src/background/backup-crm.ts).
//
// Por que existe: os dados do Vita Zap ficam só no IndexedDB deste Chrome (remover a extensão apaga tudo). O arquivo em Downloads protege
// pouco (semanal, só neste PC); a cópia no CRM é feita sozinha, sem o atendente fazer nada.
//
// Horário (decisão do dono): fim da manhã (11:45) e fim da tarde (17:45), fuso de Fortaleza.
// CONSUMO DO BANCO DO CRM (Neon grátis): UMA gravação por janela. Nada de timer no painel: o alarme acorda o service worker; se o PC estava
// desligado, a recuperação roda na abertura do Chrome/painel (último backup > 6 h e janela já passada). Falha de rede: UMA nova tentativa
// 10 min depois; depois disso só na próxima janela.
//
// Regras de segurança:
//  - extensão VAZIA nunca é enviada (não sobrescreve a cópia boa);
//  - sem login no CRM: não envia, guarda "pendente" (a aba Dados avisa);
//  - falha NUNCA lança: vira `ultimoErro`.

import type { ErroCrm } from './crm-rede';
import { backupVazio } from './backup-automatico';
import { hashDoConteudo, MAX_COMPRIMIDO_BYTES, prepararBackup } from './backup-crm-binario';
import { formatarDataBr, hojeNoFuso, partesNoFuso, somarDias, type DataIso } from './datas';
import type { BackupArquivo } from './exportar';

// ── Agenda ────────────────────────────────────────────────────────────────────

export interface JanelaBackup {
  id: 'manha' | 'tarde';
  hora: number;
  minuto: number;
}

export const JANELAS_BACKUP: readonly JanelaBackup[] = [
  { id: 'manha', hora: 11, minuto: 45 },
  { id: 'tarde', hora: 17, minuto: 45 },
];

/** Fortaleza é UTC-3 o ano todo (o Brasil não tem horário de verão desde 2019). */
const DESLOCAMENTO_FORTALEZA_H = 3;
/** Se o último backup no CRM é mais velho que isto e uma janela já passou sem backup, a abertura do Chrome/painel recupera. */
export const HORAS_PARA_RECUPERAR = 6;
export const ESPERA_RETRY_MIN = 10;
/** Um alarme da janela não repete um backup feito há menos que isto (ex.: o botão "agora" apertado minutos antes). */
const MINUTOS_PULAR_ALARME = 90;
/** Depois de uma falha, a recuperação (abertura do painel) não insiste antes disto. */
const ESPERA_RECUPERACAO_APOS_ERRO_MS = 30 * 60_000;
/** 0.7.87: backup extra (depois de a Carteira subir): só se o último backup no CRM tem mais que isto. */
export const HORAS_ENTRE_EXTRAS = 3;
/** 0.7.87: teto local de envios por dia que contam as janelas e os extras (o servidor aceita 6: ficam 2 de folga). */
export const TETO_ENVIOS_DIA = 4;
/** Janela e recuperação ainda saem até aqui (sobra 1 para o botão manual sob o limite 6 do servidor). */
export const TETO_ENVIOS_DIA_JANELA = 5;
/** Mais que isto sem backup no CRM: aviso âmbar na aba Dados. */
export const DIAS_SEM_BACKUP_CRM_AVISO = 2;

export function instanteDaJanela(data: DataIso, j: JanelaBackup): number {
  const [a, m, d] = data.split('-').map(Number);
  return Date.UTC(a, m - 1, d, j.hora + DESLOCAMENTO_FORTALEZA_H, j.minuto);
}

/** Todas as janelas de ontem, hoje e amanhã (em Fortaleza), em ordem. */
function janelasProximas(agora: Date): Array<{ em: number; id: JanelaBackup['id']; data: DataIso }> {
  const hoje = hojeNoFuso(agora);
  return [-1, 0, 1].flatMap((d) => {
    const data = somarDias(hoje, d);
    return JANELAS_BACKUP.map((j) => ({ em: instanteDaJanela(data, j), id: j.id, data }));
  });
}

/** A primeira janela DEPOIS de `agora`. */
export function proximaJanela(agora: Date): { em: number; id: JanelaBackup['id']; quando: 'hoje' | 'amanha' } {
  const j = janelasProximas(agora).find((x) => x.em > agora.getTime())!;
  return { em: j.em, id: j.id, quando: j.data === hojeNoFuso(agora) ? 'hoje' : 'amanha' };
}

/** A janela mais recente que já passou (ou chegou). */
export function ultimaJanelaPassada(agora: Date): number {
  const passadas = janelasProximas(agora).filter((x) => x.em <= agora.getTime());
  return passadas[passadas.length - 1]!.em;
}

const hhmm = (d: Date): string => {
  const p = partesNoFuso(d);
  return `${String(p.hora).padStart(2, '0')}:${String(p.minuto).padStart(2, '0')}`;
};

/** "03/12 às 11:45" (Fortaleza). */
export function quandoCurto(ms: number): string {
  const d = new Date(ms);
  return `${formatarDataBr(hojeNoFuso(d)).slice(0, 5)} às ${hhmm(d)}`;
}

export function rotuloDaProxima(agora: Date): string {
  const p = proximaJanela(agora);
  return `${p.quando === 'hoje' ? 'hoje' : 'amanhã'} às ${hhmm(new Date(p.em))}`;
}

// ── Estado (fica no IndexedDB deste computador, followupConfig 'backupCrm'; NÃO vai no backup) ────

export interface EstadoBackupCrm {
  /** Último backup que o CRM confirmou (ISO). */
  ultimoEm: string | null;
  ultimoId: number | null;
  /** Tamanho do gzip e do JSON original, em bytes. */
  ultimoTamanho: number | null;
  ultimoOriginal: number | null;
  /** Sem login no CRM na hora de enviar: "pendente desde" (ISO). Some no próximo backup bom. */
  pendenteDesde: string | null;
  ultimoErro: string | null;
  ultimoErroEm: string | null;
  /** Há uma nova tentativa agendada (ISO). */
  retryEm: string | null;
  /** 0.7.87: hash do CONTEÚDO do último backup enviado (sem a data de geração): backup extra com o mesmo hash não é enviado. */
  ultimoHash: string | null;
  /** 0.7.87: quantos envios o CRM confirmou hoje (dia de Fortaleza). */
  enviosDia: string | null;
  enviosHoje: number;
}

export const ESTADO_BACKUP_CRM_PADRAO: EstadoBackupCrm = {
  ultimoEm: null,
  ultimoId: null,
  ultimoTamanho: null,
  ultimoOriginal: null,
  pendenteDesde: null,
  ultimoErro: null,
  ultimoErroEm: null,
  retryEm: null,
  ultimoHash: null,
  enviosDia: null,
  enviosHoje: 0,
};

const texto = (v: unknown): string | null => (typeof v === 'string' && v !== '' ? v : null);
const inteiro = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.round(v) : null);

export function normalizarEstadoBackupCrm(v: Partial<EstadoBackupCrm> | null | undefined): EstadoBackupCrm {
  return {
    ultimoEm: texto(v?.ultimoEm),
    ultimoId: inteiro(v?.ultimoId),
    ultimoTamanho: inteiro(v?.ultimoTamanho),
    ultimoOriginal: inteiro(v?.ultimoOriginal),
    pendenteDesde: texto(v?.pendenteDesde),
    ultimoErro: texto(v?.ultimoErro),
    ultimoErroEm: texto(v?.ultimoErroEm),
    retryEm: texto(v?.retryEm),
    ultimoHash: texto(v?.ultimoHash),
    enviosDia: texto(v?.enviosDia),
    enviosHoje: inteiro(v?.enviosHoje) ?? 0,
  };
}

/** Quantos envios o CRM confirmou hoje (Fortaleza). */
export function enviosDeHoje(e: EstadoBackupCrm, agora: Date): number {
  return e.enviosDia === hojeNoFuso(agora) ? e.enviosHoje : 0;
}

/**
 * 0.7.87: backup extra, na mesma ida da Carteira ao CRM (nenhum timer novo). Só sai se o último backup tem mais de 3 h e o teto de 4 envios
 * do dia ainda não foi atingido. "Os dados mudaram?" é decidido depois, pelo hash (precisa gerar o backup).
 */
export function devidoNoExtra(e: EstadoBackupCrm, agora: Date): 'ok' | 'recente' | 'teto' {
  if (enviosDeHoje(e, agora) >= TETO_ENVIOS_DIA) return 'teto';
  if (e.ultimoEm && agora.getTime() - new Date(e.ultimoEm).getTime() <= HORAS_ENTRE_EXTRAS * 3_600_000) return 'recente';
  return 'ok';
}

/** 0.7.87: depois de atualizar a extensão: sem regra das 3 h (o dono quer a cópia antes de trocar de versão), mas com o mesmo teto e o hash. */
export function devidoNaAtualizacao(e: EstadoBackupCrm, agora: Date): 'ok' | 'teto' {
  return enviosDeHoje(e, agora) >= TETO_ENVIOS_DIA ? 'teto' : 'ok';
}

// ── Quando fazer ──────────────────────────────────────────────────────────────

/** O alarme da janela dispara: faz, a menos que um backup tenha acabado de sair. */
export function devidoNaJanela(e: EstadoBackupCrm, agora: Date): boolean {
  return !(e.ultimoEm && agora.getTime() - new Date(e.ultimoEm).getTime() < MINUTOS_PULAR_ALARME * 60_000);
}

/**
 * Abertura do Chrome/painel (o PC estava desligado na janela): faz se uma janela já passou DEPOIS do último backup E o último backup
 * tem mais de 6 h. Depois de uma falha recente não insiste (o painel aberto não fica tentando).
 */
export function devidoNaRecuperacao(e: EstadoBackupCrm, agora: Date): boolean {
  if (e.ultimoErroEm && agora.getTime() - new Date(e.ultimoErroEm).getTime() < ESPERA_RECUPERACAO_APOS_ERRO_MS) return false;
  if (e.retryEm && new Date(e.retryEm).getTime() > agora.getTime()) return false; // a nova tentativa já está agendada
  if (!e.ultimoEm) return true;
  const ultimo = new Date(e.ultimoEm).getTime();
  return ultimo < ultimaJanelaPassada(agora) && agora.getTime() - ultimo > HORAS_PARA_RECUPERAR * 3_600_000;
}

// ── Texto da aba Dados ─────────────────────────────────────────────────────────

export function formatarTamanho(bytes: number): string {
  if (bytes < 1024 * 1024) return `${Math.max(1, Math.round(bytes / 1024))} KB`;
  return `${(bytes / 1024 / 1024).toLocaleString('pt-BR', { maximumFractionDigits: 1 })} MB`;
}

export interface AvaliacaoBackupCrm {
  nivel: 'ok' | 'aviso';
  /** "Backup no CRM: último às HH:MM de DD/MM (tamanho). Próximo: hoje às 17:45." */
  texto: string;
  /** Sem login no CRM (pendente). */
  pendente: string | null;
  erro: string | null;
}

export function avaliarBackupCrm(e: EstadoBackupCrm, agora: Date): AvaliacaoBackupCrm {
  const proximo = `Próximo: ${rotuloDaProxima(agora)}.`;
  const pendente = e.pendenteDesde
    ? `Sem login no CRM desde ${formatarDataBr(hojeNoFuso(new Date(e.pendenteDesde))).slice(0, 5)}: o backup está pendente e sai sozinho depois que você entrar no CRM (cartão "Conta do CRM").`
    : null;
  const retry = e.retryEm && new Date(e.retryEm).getTime() > agora.getTime() ? ` Nova tentativa às ${hhmm(new Date(e.retryEm))}.` : '';
  const erro = e.ultimoErro ? `A última tentativa de backup no CRM falhou: ${e.ultimoErro}${retry}` : null;
  if (!e.ultimoEm) return { nivel: 'aviso', texto: `Backup no CRM: ainda não foi feito. ${proximo}`, pendente, erro };
  const quando = new Date(e.ultimoEm);
  const tam = e.ultimoTamanho != null ? ` (${formatarTamanho(e.ultimoTamanho)})` : '';
  const atrasado = agora.getTime() - quando.getTime() > DIAS_SEM_BACKUP_CRM_AVISO * 86_400_000;
  return {
    nivel: atrasado ? 'aviso' : 'ok',
    texto: `Backup no CRM: último às ${hhmm(quando)} de ${formatarDataBr(hojeNoFuso(quando)).slice(0, 5)}${tam}. ${proximo}`,
    pendente,
    erro,
  };
}

// ── Orquestração ────────────────────────────────────────────────────────────────

/** Uma parte do envio (o contrato do router zapBackup.enviar). */
export interface EntradaEnvio {
  uploadId: string;
  parte: number;
  totalPartes: number;
  dados: string;
  sha256: string;
  tamanhoBytes: number;
  tamanhoOriginal: number;
  versaoExtensao: string;
  origem: 'automatico' | 'manual';
}

export type RespostaEnvio =
  | { ok: true; valor: { concluido: boolean; id?: number; duplicado?: boolean; tamanhoBytes?: number } }
  | { ok: false; erro: ErroCrm };

export interface DepsBackupCrm {
  lerEstado: () => Promise<EstadoBackupCrm>;
  salvarEstado: (e: EstadoBackupCrm) => Promise<void>;
  /** O mesmo backup completo da aba Dados. */
  gerar: (agora: Date) => Promise<BackupArquivo>;
  temLogin: () => Promise<boolean>;
  enviarParte: (entrada: EntradaEnvio) => Promise<RespostaEnvio>;
  /** Agenda UMA nova tentativa (alarme único). */
  agendarRetry: (minutos: number) => Promise<void>;
  cancelarRetry: () => Promise<void>;
  versaoExtensao: () => string;
  novoUploadId: () => string;
}

export type MotivoBackupCrm = 'janela' | 'recuperacao' | 'manual' | 'retry' | 'extra' | 'atualizacao';

export type ResultadoBackupCrm =
  | { status: 'feito'; id: number; tamanhoBytes: number; duplicado: boolean }
  | { status: 'pulado'; motivo: 'recente' | 'em-dia' | 'vazio' | 'sem-login' | 'sem-retry' | 'sem-mudanca' | 'teto-dia' }
  | { status: 'erro'; erro: string; novaTentativaEm: string | null };

export const MSG_BACKUP_CRM_VAZIO = 'Não há nada para guardar ainda (o Vita Zap está vazio), então nada foi enviado: a cópia que o CRM já tem continua como estava.';
export const MSG_BACKUP_CRM_GRANDE = 'O backup ficou grande demais para o CRM (mais de 8 MB comprimido). Use "Baixar backup agora" e fale com o administrador.';
export const MSG_BACKUP_CRM_SEM_LOGIN = 'Sem login no CRM: entre no CRM (cartão "Conta do CRM") para o backup ser enviado.';

function textoDoErro(e: unknown): string {
  const m = e instanceof Error ? e.message : String(e);
  return m.trim() === '' ? 'erro desconhecido' : m.trim().slice(0, 300);
}

/** Erro que costuma passar sozinho (sem internet, CRM fora do ar): vale UMA nova tentativa. */
function falhaPassageira(e: ErroCrm): boolean {
  return e.tipo === 'rede' || (e.tipo === 'servidor' && (e.status === undefined || e.status >= 500));
}

let emAndamento: Promise<ResultadoBackupCrm> | null = null;

/**
 * Faz o backup no CRM. `motivo` decide se é devido (janela, recuperação, nova tentativa) ou se vale sempre (manual). NUNCA lança.
 * Dois pedidos ao mesmo tempo (alarme + painel) viram um só envio.
 */
export function fazerBackupCrm(deps: DepsBackupCrm, agora: Date, motivo: MotivoBackupCrm): Promise<ResultadoBackupCrm> {
  if (emAndamento) {
    // Extra e depois-de-atualizar esperam o envio em curso e conferem as regras de novo (o hash impede o repetido); os demais viram um só envio.
    if (motivo === 'extra' || motivo === 'atualizacao') return emAndamento.then(() => fazerBackupCrm(deps, agora, motivo));
    return emAndamento;
  }
  const p = executar(deps, agora, motivo).finally(() => {
    emAndamento = null;
  });
  emAndamento = p;
  return p;
}

async function executar(deps: DepsBackupCrm, agora: Date, motivo: MotivoBackupCrm): Promise<ResultadoBackupCrm> {
  let estado: EstadoBackupCrm;
  try {
    estado = await deps.lerEstado();
  } catch (e) {
    return { status: 'erro', erro: textoDoErro(e), novaTentativaEm: null };
  }
  if (motivo === 'janela' && !devidoNaJanela(estado, agora)) return { status: 'pulado', motivo: 'recente' };
  if (motivo === 'recuperacao' && !devidoNaRecuperacao(estado, agora)) return { status: 'pulado', motivo: 'em-dia' };
  if (motivo === 'retry' && !estado.retryEm) return { status: 'pulado', motivo: 'sem-retry' };
  if (motivo === 'extra') {
    const d = devidoNoExtra(estado, agora);
    if (d === 'teto') return { status: 'pulado', motivo: 'teto-dia' };
    if (d === 'recente') return { status: 'pulado', motivo: 'recente' };
  }
  if (motivo === 'atualizacao' && devidoNaAtualizacao(estado, agora) === 'teto') return { status: 'pulado', motivo: 'teto-dia' };
  if ((motivo === 'janela' || motivo === 'recuperacao' || motivo === 'retry') && enviosDeHoje(estado, agora) >= TETO_ENVIOS_DIA_JANELA) return { status: 'pulado', motivo: 'teto-dia' };

  const guardar = async (novo: EstadoBackupCrm): Promise<void> => {
    try {
      await deps.salvarEstado(novo);
    } catch {
      /* sem conseguir anotar: o painel segue */
    }
  };
  const semRetry = { retryEm: null } as const;

  try {
    if (!(await deps.temLogin())) {
      await deps.cancelarRetry().catch(() => undefined);
      await guardar({ ...estado, ...semRetry, pendenteDesde: estado.pendenteDesde ?? agora.toISOString() });
      return { status: 'pulado', motivo: 'sem-login' };
    }
    const backup = await deps.gerar(agora);
    if (backupVazio(backup)) return { status: 'pulado', motivo: 'vazio' };
    const hash = await hashDoConteudo(backup);
    if ((motivo === 'extra' || motivo === 'atualizacao') && estado.ultimoHash === hash) return { status: 'pulado', motivo: 'sem-mudanca' };
    const preparado = await prepararBackup(backup);
    if (preparado.tamanhoBytes > MAX_COMPRIMIDO_BYTES) {
      await guardar({ ...estado, ...semRetry, ultimoErro: MSG_BACKUP_CRM_GRANDE, ultimoErroEm: agora.toISOString() });
      return { status: 'erro', erro: MSG_BACKUP_CRM_GRANDE, novaTentativaEm: null };
    }
    const uploadId = deps.novoUploadId();
    const total = preparado.partes.length;
    let final: { id: number; duplicado: boolean; tamanhoBytes: number } | null = null;
    for (let i = 0; i < total; i++) {
      const r = await deps.enviarParte({
        uploadId,
        parte: i + 1,
        totalPartes: total,
        dados: preparado.partes[i]!,
        sha256: preparado.sha256,
        tamanhoBytes: preparado.tamanhoBytes,
        tamanhoOriginal: preparado.tamanhoOriginal,
        versaoExtensao: deps.versaoExtensao(),
        origem: motivo === 'manual' ? 'manual' : 'automatico',
      });
      if (!r.ok) return await falhou(deps, guardar, estado, agora, motivo, r.erro);
      if (r.valor.concluido) {
        final = { id: r.valor.id ?? 0, duplicado: r.valor.duplicado === true, tamanhoBytes: preparado.tamanhoBytes };
        break; // o servidor já tinha esta cópia (mesmo SHA): as partes que faltam não precisam subir
      }
    }
    if (!final) return await falhou(deps, guardar, estado, agora, motivo, { tipo: 'servidor', mensagem: 'o CRM não confirmou a montagem do backup' });
    await deps.cancelarRetry().catch(() => undefined);
    await guardar({
      ultimoEm: agora.toISOString(),
      ultimoId: final.id,
      ultimoTamanho: preparado.tamanhoBytes,
      ultimoOriginal: preparado.tamanhoOriginal,
      pendenteDesde: null,
      ultimoErro: null,
      ultimoErroEm: null,
      retryEm: null,
      ultimoHash: hash,
      enviosDia: hojeNoFuso(agora),
      enviosHoje: enviosDeHoje(estado, agora) + 1,
    });
    return { status: 'feito', id: final.id, tamanhoBytes: final.tamanhoBytes, duplicado: final.duplicado };
  } catch (e) {
    const erro = textoDoErro(e);
    await guardar({ ...estado, ...semRetry, ultimoErro: erro, ultimoErroEm: agora.toISOString() });
    return { status: 'erro', erro, novaTentativaEm: null };
  }
}

async function falhou(
  deps: DepsBackupCrm,
  guardar: (e: EstadoBackupCrm) => Promise<void>,
  estado: EstadoBackupCrm,
  agora: Date,
  motivo: MotivoBackupCrm,
  erro: ErroCrm,
): Promise<ResultadoBackupCrm> {
  if (erro.tipo === 'nao-autenticado' || erro.tipo === 'ip' || erro.tipo === 'credenciais') {
    await deps.cancelarRetry().catch(() => undefined);
    await guardar({ ...estado, retryEm: null, pendenteDesde: estado.pendenteDesde ?? agora.toISOString(), ultimoErro: null, ultimoErroEm: null });
    return { status: 'pulado', motivo: 'sem-login' };
  }
  // Primeira falha passageira: UMA nova tentativa em 10 min. Se esta já era a nova tentativa, desiste até a próxima janela.
  const tentarDeNovo = falhaPassageira(erro) && motivo !== 'retry';
  let retryEm: string | null = null;
  if (tentarDeNovo) {
    try {
      await deps.agendarRetry(ESPERA_RETRY_MIN);
      retryEm = new Date(agora.getTime() + ESPERA_RETRY_MIN * 60_000).toISOString();
    } catch {
      retryEm = null;
    }
  } else {
    await deps.cancelarRetry().catch(() => undefined);
  }
  await guardar({ ...estado, retryEm, ultimoErro: erro.mensagem.slice(0, 300), ultimoErroEm: agora.toISOString() });
  return { status: 'erro', erro: erro.mensagem, novaTentativaEm: retryEm };
}
