// Memória Comercial Permanente do Vita Zap (Fase 3): lógica pura, sem banco.
//
// Princípios LGPD e operacionais:
//  1. Minimização estrita: NUNCA armazena corpo/texto de mensagem (nem na tabela, nem nos eventos, nem no parser de exportação).
//  2. Identidade canônica: `tel:<55+DDD+8dig>` quando há telefone válido; senão `nome_hash:<sha256>`.
//  3. Monotonicidade temporal: datas de interação/campanha/compra conhecidas nunca regridem para datas mais antigas ou nulas.
//  4. Classificador Reativação 30d+ em 7 categorias: preserva trava de opt-out global, trava de agendamento futuro e cooldown próprio de 14 dias.

import { createHash } from 'node:crypto';
import { z } from 'zod';
import { phoneOfTask } from '../../shared/phone';
import { chaveTelefone } from './zapContatos';

export const NIVEIS_HISTORICO = ['confirmado', 'parcial', 'desconhecido', 'nunca_contatado'] as const;
export type NivelHistorico = (typeof NIVEIS_HISTORICO)[number];

export const ORIGENS_MEMORIA = [
  'whatsapp_dom',
  'whatsapp_export',
  'crm_task',
  'crm_order',
  'zap_funil',
  'zap_campanha',
  'sistema',
] as const;
export type OrigemMemoria = (typeof ORIGENS_MEMORIA)[number];

export const TIPOS_EVENTO_MEMORIA = [
  'enviada',
  'recebida',
  'campanha',
  'compra',
  'agendamento',
  'exportacao_whatsapp',
  'opt_out',
  'sincronizacao',
] as const;
export type TipoEventoMemoria = (typeof TIPOS_EVENTO_MEMORIA)[number];

export const CATEGORIAS_REATIVACAO_30D = [
  'bloqueado_opt_out',
  'bloqueado_agendamento_futuro',
  'bloqueado_cooldown_14d',
  'recente_menos_30d',
  'elegivel_reativacao_30d',
  'nunca_contatado',
  'historico_desconhecido',
] as const;
export type CategoriaReativacao30d = (typeof CATEGORIAS_REATIVACAO_30D)[number];

export const DIA_MS = 86_400_000;
export const DIAS_COOLDOWN_PROPRIO = 14;
export const DIAS_REATIVACAO_MIN = 30;
export const RETENCAO_LGPD_DIAS = 730;
export const TOLERANCIA_FUTURO_MS = 5 * 60_000;

export const LIMITE_LOTE_MEMORIA = 200;
export const LIMITE_ENRIQUECIMENTO = 200;
export const LIMITE_RESUMO_CARTEIRA = 10_000;
export const LIMITE_EXPORTACAO_TXT_CHARS = 5_000_000;
export const MAX_RESUMO_OBJETIVO = 160;

// ─── Identidade e Normalização ───────────────────────────────────────────────────────────────────────────────────

export function normalizarNomeContato(nome: string | null | undefined): string | null {
  if (!nome) return null;
  const limpo = nome
    .replace(/[\u200e\u200f\u202a-\u202e\ufeff]/g, '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase();
  return limpo ? limpo.slice(0, 200) : null;
}

export function hashNomeContato(nome: string | null | undefined): string | null {
  const norm = normalizarNomeContato(nome);
  if (!norm) return null;
  return createHash('sha256').update(norm, 'utf8').digest('hex');
}

export interface IdentidadeMemoria {
  chaveCanonica: string;
  telefoneE164: string | null;
  nomeHash: string | null;
  nomeNormalizado: string | null;
  nomeExibicao: string | null;
}

export function normalizarChaveMemoria(entrada: {
  telefone?: string | null;
  nomeHash?: string | null;
  nome?: string | null;
}): IdentidadeMemoria | null {
  const telefoneE164 = chaveTelefone(entrada.telefone);
  const nomeExibicao = entrada.nome
    ? entrada.nome.replace(/[\u200e\u200f\u202a-\u202e\ufeff]/g, '').replace(/\s+/g, ' ').trim().slice(0, 200) || null
    : null;
  const nomeNormalizado = normalizarNomeContato(nomeExibicao);
  const hashInformado =
    entrada.nomeHash && /^[0-9a-f]{16,64}$/i.test(entrada.nomeHash.trim())
      ? entrada.nomeHash.trim().toLowerCase()
      : null;
  const nomeHash = hashInformado ?? hashNomeContato(nomeNormalizado);

  if (telefoneE164) {
    return {
      chaveCanonica: `tel:${telefoneE164}`,
      telefoneE164,
      nomeHash,
      nomeNormalizado,
      nomeExibicao,
    };
  }
  if (nomeHash) {
    return {
      chaveCanonica: `nome_hash:${nomeHash}`,
      telefoneE164: null,
      nomeHash,
      nomeNormalizado,
      nomeExibicao,
    };
  }
  return null;
}

export function mesmoContatoMemoria(
  a: { chaveCanonica?: string | null; telefoneE164?: string | null; nomeHash?: string | null; nomeNormalizado?: string | null },
  b: { chaveCanonica?: string | null; telefoneE164?: string | null; nomeHash?: string | null; nomeNormalizado?: string | null },
): boolean {
  if (a.telefoneE164 && b.telefoneE164) return a.telefoneE164 === b.telefoneE164;
  if (a.chaveCanonica && b.chaveCanonica && a.chaveCanonica === b.chaveCanonica) return true;
  if (a.nomeHash && b.nomeHash && a.nomeHash === b.nomeHash) return true;
  if (a.nomeNormalizado && b.nomeNormalizado && a.nomeNormalizado === b.nomeNormalizado) return true;
  return false;
}

// ─── Datas e Mesclagem Monotônica ────────────────────────────────────────────────────────────────────────────────

export function dataValidaMemoria(
  valor: Date | string | null | undefined,
  agora: Date,
  opcoes: { permitirFuturo?: boolean } = {},
): Date | null {
  if (valor == null) return null;
  const d = valor instanceof Date ? valor : new Date(valor);
  const ms = d.getTime();
  if (!Number.isFinite(ms)) return null;
  if (!opcoes.permitirFuturo && ms > agora.getTime() + TOLERANCIA_FUTURO_MS) {
    return agora;
  }
  return d;
}

export function maxData(...datas: Array<Date | null | undefined>): Date | null {
  let melhor: Date | null = null;
  for (const d of datas) {
    if (!d || !Number.isFinite(d.getTime())) continue;
    if (!melhor || d.getTime() > melhor.getTime()) melhor = d;
  }
  return melhor;
}

export function minDataFutura(agora: Date, ...datas: Array<Date | null | undefined>): Date | null {
  let menor: Date | null = null;
  const agoraMs = agora.getTime();
  for (const d of datas) {
    if (!d || !Number.isFinite(d.getTime())) continue;
    if (d.getTime() <= agoraMs) continue;
    if (!menor || d.getTime() < menor.getTime()) menor = d;
  }
  return menor;
}

const RANK_NIVEL_HISTORICO: Record<NivelHistorico, number> = {
  desconhecido: 0,
  nunca_contatado: 1,
  parcial: 2,
  confirmado: 3,
};

export function mesclarNivelHistorico(
  atual: NivelHistorico | string | null | undefined,
  entrada: NivelHistorico | string | null | undefined,
  temEvidenciaAtividade: boolean,
): NivelHistorico {
  const a: NivelHistorico = NIVEIS_HISTORICO.includes(atual as NivelHistorico) ? (atual as NivelHistorico) : 'desconhecido';
  const b: NivelHistorico = NIVEIS_HISTORICO.includes(entrada as NivelHistorico) ? (entrada as NivelHistorico) : 'desconhecido';
  let escolhido = RANK_NIVEL_HISTORICO[b] > RANK_NIVEL_HISTORICO[a] ? b : a;
  if (temEvidenciaAtividade && RANK_NIVEL_HISTORICO[escolhido] < RANK_NIVEL_HISTORICO.parcial) {
    escolhido = 'parcial';
  }
  return escolhido;
}

export interface MemoriaComercialEstado {
  chaveCanonica: string;
  telefoneE164: string | null;
  nomeExibicao: string | null;
  nomeNormalizado: string | null;
  taskId: number | null;
  atendenteResponsavelId: number | null;
  ultimaInteracaoEm: Date | null;
  ultimaEnviadaEm: Date | null;
  ultimaRecebidaEm: Date | null;
  ultimaCampanhaEm: Date | null;
  ultimaCompraEm: Date | null;
  proximoAgendamentoEm: Date | null;
  optOutGlobal: boolean;
  nivelHistorico: NivelHistorico;
  origemPrincipal: OrigemMemoria;
  confiabilidade: number;
  retencaoAte: Date;
}

export interface EntradaMesclagemMemoria {
  chaveCanonica: string;
  telefoneE164?: string | null;
  nomeExibicao?: string | null;
  nomeNormalizado?: string | null;
  taskId?: number | null;
  atendenteResponsavelId?: number | null;
  ultimaInteracaoEm?: Date | string | null;
  ultimaEnviadaEm?: Date | string | null;
  ultimaRecebidaEm?: Date | string | null;
  ultimaCampanhaEm?: Date | string | null;
  ultimaCompraEm?: Date | string | null;
  proximoAgendamentoEm?: Date | string | null;
  optOutGlobal?: boolean;
  nivelHistorico?: NivelHistorico;
  origemPrincipal?: OrigemMemoria;
  confiabilidade?: number;
}

const CONFIABILIDADE_ORIGEM: Record<OrigemMemoria, number> = {
  sistema: 20,
  zap_campanha: 55,
  zap_funil: 65,
  crm_task: 75,
  crm_order: 85,
  whatsapp_dom: 80,
  whatsapp_export: 95,
};

export function mesclarMemoriaMonotonica(
  atual: Partial<MemoriaComercialEstado> | null | undefined,
  entrada: EntradaMesclagemMemoria,
  agora: Date,
): MemoriaComercialEstado {
  const ultimaEnviadaEm = maxData(
    atual?.ultimaEnviadaEm,
    dataValidaMemoria(entrada.ultimaEnviadaEm, agora),
  );
  const ultimaRecebidaEm = maxData(
    atual?.ultimaRecebidaEm,
    dataValidaMemoria(entrada.ultimaRecebidaEm, agora),
  );
  const ultimaInteracaoEm = maxData(
    atual?.ultimaInteracaoEm,
    dataValidaMemoria(entrada.ultimaInteracaoEm, agora),
    ultimaEnviadaEm,
    ultimaRecebidaEm,
  );
  const ultimaCampanhaEm = maxData(
    atual?.ultimaCampanhaEm,
    dataValidaMemoria(entrada.ultimaCampanhaEm, agora),
  );
  const ultimaCompraEm = maxData(
    atual?.ultimaCompraEm,
    dataValidaMemoria(entrada.ultimaCompraEm, agora),
  );

  const agendamentoAtual = atual?.proximoAgendamentoEm && atual.proximoAgendamentoEm.getTime() > agora.getTime()
    ? atual.proximoAgendamentoEm
    : null;
  const agendamentoEntrada = dataValidaMemoria(entrada.proximoAgendamentoEm, agora, { permitirFuturo: true });
  const proximoAgendamentoEm =
    agendamentoEntrada && agendamentoEntrada.getTime() > agora.getTime()
      ? maxData(agendamentoAtual, agendamentoEntrada)
      : agendamentoAtual;

  const temEvidenciaAtividade = Boolean(
    ultimaInteracaoEm || ultimaEnviadaEm || ultimaRecebidaEm || ultimaCampanhaEm || ultimaCompraEm || proximoAgendamentoEm,
  );
  const temBidirecional = Boolean(ultimaEnviadaEm && ultimaRecebidaEm);
  const nivelSugerido = entrada.nivelHistorico ?? (temBidirecional ? 'confirmado' : undefined);
  const nivelHistorico = mesclarNivelHistorico(atual?.nivelHistorico, nivelSugerido, temEvidenciaAtividade);

  const origemEntrada = entrada.origemPrincipal ?? 'sistema';
  const confEntrada = Math.max(0, Math.min(100, Math.round(entrada.confiabilidade ?? CONFIABILIDADE_ORIGEM[origemEntrada])));
  const confAtual = Math.max(0, Math.min(100, Math.round(atual?.confiabilidade ?? 0)));
  const confiabilidade = Math.max(confAtual, confEntrada);
  const origemPrincipal: OrigemMemoria =
    confEntrada >= confAtual && entrada.origemPrincipal
      ? entrada.origemPrincipal
      : ((atual?.origemPrincipal as OrigemMemoria) ?? origemEntrada);

  const retencaoMinima = new Date(agora.getTime() + RETENCAO_LGPD_DIAS * DIA_MS);
  const retencaoAte = maxData(atual?.retencaoAte, retencaoMinima) ?? retencaoMinima;

  return {
    chaveCanonica: atual?.chaveCanonica ?? entrada.chaveCanonica,
    telefoneE164: atual?.telefoneE164 ?? entrada.telefoneE164 ?? null,
    nomeExibicao: entrada.nomeExibicao?.trim() || atual?.nomeExibicao || null,
    nomeNormalizado: entrada.nomeNormalizado ?? atual?.nomeNormalizado ?? null,
    taskId: entrada.taskId ?? atual?.taskId ?? null,
    atendenteResponsavelId: entrada.atendenteResponsavelId ?? atual?.atendenteResponsavelId ?? null,
    ultimaInteracaoEm,
    ultimaEnviadaEm,
    ultimaRecebidaEm,
    ultimaCampanhaEm,
    ultimaCompraEm,
    proximoAgendamentoEm,
    optOutGlobal: Boolean(atual?.optOutGlobal || entrada.optOutGlobal),
    nivelHistorico,
    origemPrincipal,
    confiabilidade,
    retencaoAte,
  };
}

export interface EntradaAuditoriaMemoria {
  campoAlterado: string;
  valorAnterior: string | null;
  valorNovo: string | null;
  origem: string;
  usuarioId: number | null;
}

const CAMPOS_AUDITADOS = [
  'telefoneE164',
  'taskId',
  'atendenteResponsavelId',
  'ultimaInteracaoEm',
  'ultimaEnviadaEm',
  'ultimaRecebidaEm',
  'ultimaCampanhaEm',
  'ultimaCompraEm',
  'proximoAgendamentoEm',
  'optOutGlobal',
  'nivelHistorico',
] as const;

function serializarValorAuditado(v: unknown): string | null {
  if (v === null || v === undefined) return null;
  if (v instanceof Date) return Number.isFinite(v.getTime()) ? v.toISOString() : null;
  return String(v);
}

export function gerarAuditoriaMudancas(
  anterior: Partial<MemoriaComercialEstado> | null | undefined,
  proximo: MemoriaComercialEstado,
  origem: string,
  usuarioId: number | null,
): EntradaAuditoriaMemoria[] {
  const saida: EntradaAuditoriaMemoria[] = [];
  for (const campo of CAMPOS_AUDITADOS) {
    const antes = serializarValorAuditado(anterior?.[campo]);
    const depois = serializarValorAuditado(proximo[campo]);
    if (antes !== depois) {
      saida.push({
        campoAlterado: campo,
        valorAnterior: antes,
        valorNovo: depois,
        origem,
        usuarioId,
      });
    }
  }
  return saida;
}

// ─── Classificador Reativação 30d+ (7 Categorias) ───────────────────────────────────────────────────────────────

export interface EntradaClassificacao30d {
  optOutGlobal: boolean;
  proximoAgendamentoEm: Date | null;
  /** Último envio do PRÓPRIO atendente (1:1 enviado ou campanha enviada pelo próprio atendente). */
  ultimoEnvioProprioEm?: Date | null;
  ultimaEnviadaEm: Date | null;
  ultimaRecebidaEm: Date | null;
  ultimaInteracaoEm: Date | null;
  ultimaCampanhaEm: Date | null;
  ultimaCompraEm: Date | null;
  nivelHistorico: NivelHistorico;
}

export interface ResultadoClassificacao30d {
  categoria: CategoriaReativacao30d;
  elegivelReativacao30d: boolean;
  podePrimeiroContato: boolean;
  diasSemInteracao: number | null;
  diasDesdeUltimoEnvioProprio: number | null;
  ultimaAtividadeEm: Date | null;
  motivo: string;
}

/**
 * Classifica um contato nas 7 categorias exclusivas para Reativação 30d+:
 *  1. `bloqueado_opt_out` — bloqueio global ("não enviar mais")
 *  2. `bloqueado_agendamento_futuro` — trava de lembrete/agendamento futuro pendente no CRM
 *  3. `bloqueado_cooldown_14d` — envio/campanha do PRÓPRIO atendente há menos de 14 dias
 *  4. `recente_menos_30d` — interação/atividade comercial conhecida há menos de 30 dias
 *  5. `elegivel_reativacao_30d` — última atividade conhecida há 30+ dias e sem bloqueios
 *  6. `nunca_contatado` — histórico verificado como nunca contatado (sem data de interação)
 *  7. `historico_desconhecido` — sem data confiável de última interação (precisa sincronização/exportação)
 */
export function classificarReativacao30d(
  contato: EntradaClassificacao30d,
  agora: Date,
): ResultadoClassificacao30d {
  const agoraMs = agora.getTime();
  const ultimaAtividadeEm = maxData(
    contato.ultimaInteracaoEm,
    contato.ultimaEnviadaEm,
    contato.ultimaRecebidaEm,
    contato.ultimoEnvioProprioEm !== undefined ? contato.ultimoEnvioProprioEm : contato.ultimaCampanhaEm,
    contato.ultimaCompraEm,
  );
  const diasSemInteracao =
    ultimaAtividadeEm != null ? Math.floor((agoraMs - ultimaAtividadeEm.getTime()) / DIA_MS) : null;

  // Cooldown de 14 dias é apenas do próprio atendente (nunca usa envio de outro atendente se informado separadamente).
  const envioProprio =
    contato.ultimoEnvioProprioEm !== undefined
      ? contato.ultimoEnvioProprioEm
      : maxData(contato.ultimaEnviadaEm, contato.ultimaCampanhaEm);
  const diasDesdeUltimoEnvioProprio =
    envioProprio != null ? Math.floor((agoraMs - envioProprio.getTime()) / DIA_MS) : null;

  if (contato.optOutGlobal) {
    return {
      categoria: 'bloqueado_opt_out',
      elegivelReativacao30d: false,
      podePrimeiroContato: false,
      diasSemInteracao,
      diasDesdeUltimoEnvioProprio,
      ultimaAtividadeEm,
      motivo: 'Contato marcado em opt-out global (não enviar mais).',
    };
  }

  if (contato.proximoAgendamentoEm && contato.proximoAgendamentoEm.getTime() > agoraMs) {
    return {
      categoria: 'bloqueado_agendamento_futuro',
      elegivelReativacao30d: false,
      podePrimeiroContato: false,
      diasSemInteracao,
      diasDesdeUltimoEnvioProprio,
      ultimaAtividadeEm,
      motivo: 'Contato possui agendamento futuro pendente no CRM.',
    };
  }

  if (envioProprio != null && agoraMs - envioProprio.getTime() < DIAS_COOLDOWN_PROPRIO * DIA_MS) {
    return {
      categoria: 'bloqueado_cooldown_14d',
      elegivelReativacao30d: false,
      podePrimeiroContato: false,
      diasSemInteracao,
      diasDesdeUltimoEnvioProprio,
      ultimaAtividadeEm,
      motivo: `Cooldown próprio de ${DIAS_COOLDOWN_PROPRIO} dias ativo.`,
    };
  }

  if (ultimaAtividadeEm != null) {
    const diffMs = agoraMs - ultimaAtividadeEm.getTime();
    if (diffMs < DIAS_REATIVACAO_MIN * DIA_MS) {
      return {
        categoria: 'recente_menos_30d',
        elegivelReativacao30d: false,
        podePrimeiroContato: false,
        diasSemInteracao,
        diasDesdeUltimoEnvioProprio,
        ultimaAtividadeEm,
        motivo: `Atividade recente há menos de ${DIAS_REATIVACAO_MIN} dias.`,
      };
    }
    return {
      categoria: 'elegivel_reativacao_30d',
      elegivelReativacao30d: true,
      podePrimeiroContato: false,
      diasSemInteracao,
      diasDesdeUltimoEnvioProprio,
      ultimaAtividadeEm,
      motivo: `Sem interação há ${diasSemInteracao} dias (>= ${DIAS_REATIVACAO_MIN}d).`,
    };
  }

  if (contato.nivelHistorico === 'nunca_contatado') {
    return {
      categoria: 'nunca_contatado',
      elegivelReativacao30d: false,
      podePrimeiroContato: true,
      diasSemInteracao: null,
      diasDesdeUltimoEnvioProprio: null,
      ultimaAtividadeEm: null,
      motivo: 'Contato verificado como nunca contatado.',
    };
  }

  return {
    categoria: 'historico_desconhecido',
    elegivelReativacao30d: false,
    podePrimeiroContato: false,
    diasSemInteracao: null,
    diasDesdeUltimoEnvioProprio: null,
    ultimaAtividadeEm: null,
    motivo: 'Histórico desconhecido: sincronize a conversa ou importe os metadados do WhatsApp.',
  };
}

// ─── Parser LGPD-Minimizado de Exportação .txt do WhatsApp ───────────────────────────────────────────────────────

export interface ParticipanteExportacaoWhatsapp {
  chaveCanonica: string;
  telefoneE164: string | null;
  nomeExibicao: string;
  nomeNormalizado: string;
  nomeHash: string;
  ehProprio: boolean;
  primeiraInteracaoEm: Date;
  ultimaInteracaoEm: Date;
  totalEventos: number;
}

export interface ResultadoExportacaoWhatsapp {
  lgpdMinimizado: true;
  totalMensagens: number;
  totalEnviadas: number;
  totalRecebidas: number;
  linhasIgnoradas: number;
  primeiraInteracaoEm: Date | null;
  ultimaInteracaoEm: Date | null;
  ultimaEnviadaEm: Date | null;
  ultimaRecebidaEm: Date | null;
  participantes: ParticipanteExportacaoWhatsapp[];
}

export interface OpcoesParserWhatsapp {
  nomeProprio?: string;
  telefoneProprio?: string;
  agora?: Date;
}

// Aceita formatos Android ("15/10/2026, 14:32 - Autor: ...") e iOS ("[15/10/2026, 14:32:05] Autor: ...").
// O grupo final após ": " NUNCA é capturado nem retido (minimização LGPD).
const RX_LINHA_IOS = /^\[(\d{1,2})\/(\d{1,2})\/(\d{2,4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([ap]\.?m\.?))?\]\s+([^:]{1,160}):\s/i;
const RX_LINHA_ANDROID = /^(\d{1,2})\/(\d{1,2})\/(\d{2,4}),?\s+(\d{1,2}):(\d{2})(?::(\d{2}))?(?:\s*([ap]\.?m\.?))?\s+-\s+([^:]{1,160}):\s/i;

function limparDirecionais(s: string): string {
  return s.replace(/[\u200e\u200f\u202a-\u202e\ufeff]/g, '').trim();
}

function parsearDataHoraWhatsapp(
  p1Str: string,
  p2Str: string,
  anoStr: string,
  horaStr: string,
  minStr: string,
  segStr: string | undefined,
  ampm: string | undefined,
  agora: Date,
): Date | null {
  const p1 = Number(p1Str);
  const p2 = Number(p2Str);
  let ano = Number(anoStr);
  if (anoStr.length === 2) ano += 2000;
  let hora = Number(horaStr);
  const min = Number(minStr);
  const seg = segStr ? Number(segStr) : 0;

  if (ampm) {
    const low = ampm.toLowerCase().replace(/\./g, '');
    if (low === 'pm' && hora < 12) hora += 12;
    else if (low === 'am' && hora === 12) hora = 0;
  }

  // Padrão brasileiro DD/MM; se o 2º campo > 12 e o 1º <= 12, trata como MM/DD.
  let dia = p1;
  let mes = p2;
  if (p2 > 12 && p1 <= 12) {
    mes = p1;
    dia = p2;
  }

  if (ano < 2009 || ano > agora.getUTCFullYear() + 1) return null;
  if (mes < 1 || mes > 12 || dia < 1 || dia > 31) return null;
  if (hora < 0 || hora > 23 || min < 0 || min > 59 || seg < 0 || seg > 59) return null;

  // Constrói usando fuso BRT (-03:00) em UTC para consistência determinística sem depender do TZ do host.
  const d = new Date(Date.UTC(ano, mes - 1, dia, hora + 3, min, seg));
  const check = new Date(d.getTime() - 3 * 3_600_000);
  if (check.getUTCFullYear() !== ano || check.getUTCMonth() !== mes - 1 || check.getUTCDate() !== dia) {
    return null;
  }
  if (d.getTime() > agora.getTime() + TOLERANCIA_FUTURO_MS) return null;
  return d;
}

/**
 * Extrai EXCLUSIVAMENTE metadados de participante e carimbo de data/hora de um `.txt` exportado do WhatsApp.
 * O conteúdo após `: ` é descartado imediatamente na leitura da linha e jamais aparece na saída.
 */
export function parsearExportacaoWhatsappTxt(
  conteudoTxt: string,
  opcoes: OpcoesParserWhatsapp = {},
): ResultadoExportacaoWhatsapp {
  const agora = opcoes.agora ?? new Date();
  const nomeProprioNorm = normalizarNomeContato(opcoes.nomeProprio);
  const telProprio = chaveTelefone(opcoes.telefoneProprio);

  const participantesMap = new Map<string, ParticipanteExportacaoWhatsapp>();
  let totalMensagens = 0;
  let totalEnviadas = 0;
  let totalRecebidas = 0;
  let linhasIgnoradas = 0;
  let primeiraInteracaoEm: Date | null = null;
  let ultimaInteracaoEm: Date | null = null;
  let ultimaEnviadaEm: Date | null = null;
  let ultimaRecebidaEm: Date | null = null;

  const linhas = conteudoTxt.split(/\r?\n/);
  for (const linhaBruta of linhas) {
    const linha = limparDirecionais(linhaBruta);
    if (!linha) continue;

    const match = RX_LINHA_IOS.exec(linha) ?? RX_LINHA_ANDROID.exec(linha);
    if (!match) {
      linhasIgnoradas += 1;
      continue;
    }

    const data = parsearDataHoraWhatsapp(match[1], match[2], match[3], match[4], match[5], match[6], match[7], agora);
    if (!data) {
      linhasIgnoradas += 1;
      continue;
    }

    const autorBruto = limparDirecionais(match[8]).replace(/^~\s*/, '');
    if (!autorBruto) {
      linhasIgnoradas += 1;
      continue;
    }

    const identidade = normalizarChaveMemoria({
      telefone: autorBruto,
      nome: autorBruto,
    });
    if (!identidade || !identidade.nomeNormalizado || !identidade.nomeHash) {
      linhasIgnoradas += 1;
      continue;
    }

    const ehProprio = Boolean(
      (telProprio && identidade.telefoneE164 && identidade.telefoneE164 === telProprio) ||
        (nomeProprioNorm && identidade.nomeNormalizado === nomeProprioNorm),
    );

    totalMensagens += 1;
    if (!primeiraInteracaoEm || data.getTime() < primeiraInteracaoEm.getTime()) primeiraInteracaoEm = data;
    ultimaInteracaoEm = maxData(ultimaInteracaoEm, data);

    if (ehProprio) {
      totalEnviadas += 1;
      ultimaEnviadaEm = maxData(ultimaEnviadaEm, data);
    } else if (nomeProprioNorm || telProprio) {
      totalRecebidas += 1;
      ultimaRecebidaEm = maxData(ultimaRecebidaEm, data);
    }

    const existente = participantesMap.get(identidade.chaveCanonica);
    if (!existente) {
      participantesMap.set(identidade.chaveCanonica, {
        chaveCanonica: identidade.chaveCanonica,
        telefoneE164: identidade.telefoneE164,
        nomeExibicao: identidade.nomeExibicao ?? autorBruto,
        nomeNormalizado: identidade.nomeNormalizado,
        nomeHash: identidade.nomeHash,
        ehProprio,
        primeiraInteracaoEm: data,
        ultimaInteracaoEm: data,
        totalEventos: 1,
      });
    } else {
      if (data.getTime() < existente.primeiraInteracaoEm.getTime()) existente.primeiraInteracaoEm = data;
      existente.ultimaInteracaoEm = maxData(existente.ultimaInteracaoEm, data) ?? existente.ultimaInteracaoEm;
      existente.totalEventos += 1;
    }
  }

  return {
    lgpdMinimizado: true,
    totalMensagens,
    totalEnviadas,
    totalRecebidas,
    linhasIgnoradas,
    primeiraInteracaoEm,
    ultimaInteracaoEm,
    ultimaEnviadaEm,
    ultimaRecebidaEm,
    participantes: [...participantesMap.values()].sort(
      (a, b) => b.ultimaInteracaoEm.getTime() - a.ultimaInteracaoEm.getTime(),
    ),
  };
}

// ─── Consolidação Multi-Fonte (tasks, fatOrders, zapFunil, zapContatosEnviados, zapOptOuts) ─────────────────────

export interface FonteTaskMemoria {
  id: number;
  title: string;
  phone: string | null;
  notes?: string | null;
  cnpj?: string | null;
  userId?: number;
  lastContactedAt: Date | null;
  reminderDate: Date | null;
  reminderEnabled: boolean | null;
  status: string;
}

export interface FonteOrderMemoria {
  taskId: number | null;
  cnpj: string | null;
  status: string;
  faturadoEm: string | null;
  criadoEm: string | null;
}

export interface FonteFunilMemoria {
  id?: number;
  telefone: string | null;
  nomeHash: string;
  nome?: string | null;
  responsavelUserId: number | null;
  ultimaConversaEm: Date | null;
  taskId: number | null;
}

export interface FonteEnvioMemoria {
  telefone: string | null;
  nomeHash: string;
  userId: number;
  tipo: string;
  enviadoEm: Date;
}

export interface FonteOptOutMemoria {
  telefone: string | null;
  nomeHash: string;
  criadoEm?: Date;
}

export interface ContatoParaConsolidar {
  telefone?: string | null;
  nomeHash?: string | null;
  nome?: string | null;
  taskId?: number | null;
}

export interface ResultadoConsolidadoContato extends MemoriaComercialEstado {
  ultimoEnvioProprioEm: Date | null;
  classificacao: ResultadoClassificacao30d;
}

const soDigitos = (s: string | null | undefined) => (s ?? '').replace(/\D/g, '');

function dataPedidoValida(s: string | null | undefined): Date | null {
  if (!s) return null;
  const d = new Date(s);
  return Number.isNaN(d.getTime()) ? null : d;
}

export function consolidarFontesContato(params: {
  contato: ContatoParaConsolidar;
  currentUserId: number;
  memoriaAtual?: Partial<MemoriaComercialEstado> | null;
  tasks?: ReadonlyArray<FonteTaskMemoria>;
  fatOrders?: ReadonlyArray<FonteOrderMemoria>;
  zapFunil?: ReadonlyArray<FonteFunilMemoria>;
  zapContatosEnviados?: ReadonlyArray<FonteEnvioMemoria>;
  zapOptOuts?: ReadonlyArray<FonteOptOutMemoria>;
  agora?: Date;
}): ResultadoConsolidadoContato | null {
  const agora = params.agora ?? new Date();
  const id = normalizarChaveMemoria(params.contato);
  if (!id) return null;

  const refMatch = {
    chaveCanonica: id.chaveCanonica,
    telefoneE164: id.telefoneE164,
    nomeHash: id.nomeHash,
    nomeNormalizado: id.nomeNormalizado,
  };

  // 1. zapFunil
  const funis = (params.zapFunil ?? []).filter((f) =>
    mesmoContatoMemoria(refMatch, { telefoneE164: chaveTelefone(f.telefone), nomeHash: f.nomeHash }),
  );
  const funilPrincipal = funis[0];
  const taskIdFunil = funis.find((f) => f.taskId != null)?.taskId ?? null;
  const ultimaConversaFunil = maxData(...funis.map((f) => f.ultimaConversaEm));

  // 2. tasks
  const alvoTaskIds = new Set<number>();
  if (params.contato.taskId != null) alvoTaskIds.add(params.contato.taskId);
  if (params.memoriaAtual?.taskId != null) alvoTaskIds.add(params.memoriaAtual.taskId);
  if (taskIdFunil != null) alvoTaskIds.add(taskIdFunil);

  const tarefasCasadas = (params.tasks ?? []).filter((t) => {
    if (alvoTaskIds.has(t.id)) return true;
    if (!id.telefoneE164) return false;
    const tel = chaveTelefone(phoneOfTask(t) ?? t.phone);
    return tel !== null && tel === id.telefoneE164;
  });

  const taskIdsCasados = new Set(tarefasCasadas.map((t) => t.id));
  for (const tid of alvoTaskIds) taskIdsCasados.add(tid);
  const cnpjsCasados = new Set(
    tarefasCasadas
      .map((t) => soDigitos(t.cnpj))
      .filter((c) => c.length === 14),
  );

  const ultimaInteracaoTask = maxData(...tarefasCasadas.map((t) => t.lastContactedAt));
  const proximoAgendamentoTask = minDataFutura(
    agora,
    ...tarefasCasadas
      .filter((t) => t.status === 'pending' && t.reminderEnabled !== false)
      .map((t) => t.reminderDate),
  );

  // 3. fatOrders (somente faturados contam como compra)
  const pedidosCasados = (params.fatOrders ?? []).filter((o) => {
    if (o.status !== 'faturado') return false;
    if (o.taskId != null && taskIdsCasados.has(o.taskId)) return true;
    const cnpj = soDigitos(o.cnpj);
    return cnpj.length === 14 && cnpjsCasados.has(cnpj);
  });
  const ultimaCompraOrders = maxData(
    ...pedidosCasados.map((o) => dataPedidoValida(o.faturadoEm) ?? dataPedidoValida(o.criadoEm)),
  );

  // 4. zapContatosEnviados (global e próprio para o cooldown de 14 dias)
  const enviosCasados = (params.zapContatosEnviados ?? []).filter((e) =>
    mesmoContatoMemoria(refMatch, { telefoneE164: chaveTelefone(e.telefone), nomeHash: e.nomeHash }),
  );
  const ultimaCampanhaEnviados = maxData(...enviosCasados.map((e) => e.enviadoEm));
  const ultimoEnvioCampanhaProprio = maxData(
    ...enviosCasados.filter((e) => e.userId === params.currentUserId).map((e) => e.enviadoEm),
  );

  // 5. zapOptOuts (global para todo o time)
  const optOutCasado = (params.zapOptOuts ?? []).some((o) =>
    mesmoContatoMemoria(refMatch, { telefoneE164: chaveTelefone(o.telefone), nomeHash: o.nomeHash }),
  );

  const taskIdFinal = params.contato.taskId ?? taskIdFunil ?? tarefasCasadas[0]?.id ?? params.memoriaAtual?.taskId ?? null;
  const atendenteResponsavelIdFinal =
    funilPrincipal?.responsavelUserId ?? params.memoriaAtual?.atendenteResponsavelId ?? null;

  let origemPrincipal: OrigemMemoria = (params.memoriaAtual?.origemPrincipal as OrigemMemoria) ?? 'sistema';
  let confiabilidade = params.memoriaAtual?.confiabilidade ?? 0;
  if (ultimaCompraOrders) {
    origemPrincipal = 'crm_order';
    confiabilidade = Math.max(confiabilidade, CONFIABILIDADE_ORIGEM.crm_order);
  } else if (ultimaInteracaoTask || proximoAgendamentoTask) {
    origemPrincipal = 'crm_task';
    confiabilidade = Math.max(confiabilidade, CONFIABILIDADE_ORIGEM.crm_task);
  } else if (ultimaConversaFunil) {
    origemPrincipal = 'zap_funil';
    confiabilidade = Math.max(confiabilidade, CONFIABILIDADE_ORIGEM.zap_funil);
  } else if (ultimaCampanhaEnviados) {
    origemPrincipal = 'zap_campanha';
    confiabilidade = Math.max(confiabilidade, CONFIABILIDADE_ORIGEM.zap_campanha);
  }

  const mesclado = mesclarMemoriaMonotonica(
    params.memoriaAtual,
    {
      chaveCanonica: id.chaveCanonica,
      telefoneE164: id.telefoneE164,
      nomeExibicao: id.nomeExibicao ?? funilPrincipal?.nome ?? tarefasCasadas[0]?.title ?? null,
      nomeNormalizado: id.nomeNormalizado,
      taskId: taskIdFinal,
      atendenteResponsavelId: atendenteResponsavelIdFinal,
      ultimaInteracaoEm: maxData(ultimaInteracaoTask, ultimaConversaFunil),
      ultimaCampanhaEm: ultimaCampanhaEnviados,
      ultimaCompraEm: ultimaCompraOrders,
      proximoAgendamentoEm: proximoAgendamentoTask,
      optOutGlobal: optOutCasado || Boolean(params.memoriaAtual?.optOutGlobal),
      origemPrincipal,
      confiabilidade,
    },
    agora,
  );

  // Se CRM tasks foi consultado e retornou agendamento futuro ativo, ele tem prioridade sobre agendamento antigo.
  const proximoAgendamentoFinal = proximoAgendamentoTask ?? mesclado.proximoAgendamentoEm;
  const optOutFinal = optOutCasado || Boolean(params.memoriaAtual?.optOutGlobal);

  const ultimoEnvioProprioEm = maxData(
    params.memoriaAtual?.ultimaEnviadaEm,
    ultimoEnvioCampanhaProprio,
  );

  const classificacao = classificarReativacao30d(
    {
      optOutGlobal: optOutFinal,
      proximoAgendamentoEm: proximoAgendamentoFinal,
      ultimoEnvioProprioEm,
      ultimaEnviadaEm: mesclado.ultimaEnviadaEm,
      ultimaRecebidaEm: mesclado.ultimaRecebidaEm,
      ultimaInteracaoEm: mesclado.ultimaInteracaoEm,
      ultimaCampanhaEm: mesclado.ultimaCampanhaEm,
      ultimaCompraEm: mesclado.ultimaCompraEm,
      nivelHistorico: mesclado.nivelHistorico,
    },
    agora,
  );

  return {
    ...mesclado,
    proximoAgendamentoEm: proximoAgendamentoFinal,
    optOutGlobal: optOutFinal,
    ultimoEnvioProprioEm,
    classificacao,
  };
}

export interface ResumoCarteiraMemoria {
  totalContatos: number;
  porCategoria: Record<CategoriaReativacao30d, number>;
  porNivelHistorico: Record<NivelHistorico, number>;
  elegiveisReativacao30d: number;
  bloqueadosOptOut: number;
  bloqueadosAgendamento: number;
  bloqueadosCooldown14d: number;
  nuncaContatados: number;
  historicoDesconhecido: number;
}

export function resumirMemoriaCarteira(
  linhas: ReadonlyArray<EntradaClassificacao30d>,
  agora: Date,
): ResumoCarteiraMemoria {
  const porCategoria: Record<CategoriaReativacao30d, number> = {
    bloqueado_opt_out: 0,
    bloqueado_agendamento_futuro: 0,
    bloqueado_cooldown_14d: 0,
    recente_menos_30d: 0,
    elegivel_reativacao_30d: 0,
    nunca_contatado: 0,
    historico_desconhecido: 0,
  };
  const porNivelHistorico: Record<NivelHistorico, number> = {
    confirmado: 0,
    parcial: 0,
    desconhecido: 0,
    nunca_contatado: 0,
  };

  for (const l of linhas) {
    const c = classificarReativacao30d(l, agora);
    porCategoria[c.categoria] += 1;
    const niv = NIVEIS_HISTORICO.includes(l.nivelHistorico) ? l.nivelHistorico : 'desconhecido';
    porNivelHistorico[niv] += 1;
  }

  return {
    totalContatos: linhas.length,
    porCategoria,
    porNivelHistorico,
    elegiveisReativacao30d: porCategoria.elegivel_reativacao_30d,
    bloqueadosOptOut: porCategoria.bloqueado_opt_out,
    bloqueadosAgendamento: porCategoria.bloqueado_agendamento_futuro,
    bloqueadosCooldown14d: porCategoria.bloqueado_cooldown_14d,
    nuncaContatados: porCategoria.nunca_contatado,
    historicoDesconhecido: porCategoria.historico_desconhecido,
  };
}

// ─── Contratos Zod Estritos (tRPC) ───────────────────────────────────────────────────────────────────────────────

const nomeHashOpcional = z
  .string()
  .trim()
  .toLowerCase()
  .regex(/^[0-9a-f]{16,64}$/, 'hash do nome inválido')
  .optional();

const contatoRefSchema = z
  .object({
    telefone: z.string().trim().max(40).optional(),
    nomeHash: nomeHashOpcional,
    nome: z.string().trim().max(200).optional(),
    taskId: z.number().int().positive().optional(),
  })
  .strict();

export const enriquecerContatosInput = z
  .object({
    contatos: z.array(contatoRefSchema).min(1).max(LIMITE_ENRIQUECIMENTO),
    userId: z.number().int().positive().optional(),
  })
  .strict();

export const itemSincronizarMemoriaSchema = z
  .object({
    telefone: z.string().trim().max(40).optional(),
    nomeHash: nomeHashOpcional,
    nome: z.string().trim().max(200).optional(),
    taskId: z.number().int().positive().optional(),
    atendenteResponsavelId: z.number().int().positive().optional(),
    ultimaInteracaoEm: z.date().optional(),
    ultimaEnviadaEm: z.date().optional(),
    ultimaRecebidaEm: z.date().optional(),
    ultimaCampanhaEm: z.date().optional(),
    ultimaCompraEm: z.date().optional(),
    proximoAgendamentoEm: z.date().nullable().optional(),
    optOutGlobal: z.boolean().optional(),
    nivelHistorico: z.enum(NIVEIS_HISTORICO).optional(),
    origemPrincipal: z.enum(ORIGENS_MEMORIA).optional(),
    confiabilidade: z.number().int().min(0).max(100).optional(),
    evento: z
      .object({
        tipoEvento: z.enum(TIPOS_EVENTO_MEMORIA),
        ocorreuEm: z.date(),
        resumoObjetivo: z.string().trim().max(MAX_RESUMO_OBJETIVO).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

export const sincronizarLoteInput = z
  .object({
    itens: z.array(itemSincronizarMemoriaSchema).min(1).max(LIMITE_LOTE_MEMORIA),
  })
  .strict();

export const importarMetadadosExportacaoInput = z
  .object({
    conteudoTxt: z.string().min(1).max(LIMITE_EXPORTACAO_TXT_CHARS),
    contatoNome: z.string().trim().max(200).optional(),
    contatoTelefone: z.string().trim().max(40).optional(),
    nomeProprio: z.string().trim().max(200).optional(),
    telefoneProprio: z.string().trim().max(40).optional(),
  })
  .strict();

export const resumoCarteiraInput = z
  .object({
    userId: z.number().int().positive().optional(),
  })
  .strict()
  .optional();

export function truncarResumoObjetivo(texto: string | null | undefined): string | null {
  if (!texto) return null;
  const limpo = texto.replace(/\s+/g, ' ').trim();
  return limpo ? limpo.slice(0, MAX_RESUMO_OBJETIVO) : null;
}
