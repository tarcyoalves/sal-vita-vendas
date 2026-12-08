// Backup em JSON (exportar/importar) e relatório CSV.

import { z } from 'zod';
import type { Campanha } from './campanha';
import type { ContatoVarrido } from './contatos';
import type { ConversaMinha } from './conversa-minha';
import type { AcaoIa, Julgamento } from './automaticos';
import type { ConfigFollowup, Followup } from './followup';
import type { BackupCarteira } from './carteira-remoto';
import type { BackupFunil } from './funil-remoto';
import type { EstadoPedidos } from './pedido-ia';
import type { ConfigPolitica } from './politica';
import type { ConfigReativacao, Reativacao } from './reativacao';
import type { EnvioDoTexto } from './resultado-texto';
import { normalizarConfigSugestoes, type ConfigSugestoes } from './sugestoes';
import type { BackupTriagem } from './triagem-estado';

export interface Envio {
  /** `${campanhaId}:${chave}` — garante um envio por contato por campanha. */
  id: string;
  campanhaId: string;
  chave: string;
  nome: string;
  enviadoEm: string;
  /** O texto que apareceu no chat confere com o texto colado. */
  textoConfere: boolean;
  /** 0.7.73: como saiu (o envio automático estava ligado ou não). Ausente em envio anterior ou confirmado ao reabrir o painel. */
  modo?: 'manual' | 'automatico';
}

export interface NaoEnviar {
  chave: string;
  nome: string;
  desde: string;
  motivo: string;
  /** Quem/onde marcou (v0.7.60). Ausente em registros antigos: o motivo diz. */
  origem?: 'manual' | 'ia' | 'campanha' | 'cobranca' | 'reativacao';
  /** Já está no CRM (v0.7.60): se o CRM deixar de ter, alguém desfez e a entrada local sai. Ausente = ainda não subiu (migração). */
  crm?: boolean;
  /**
   * 0.7.68: fim da PAUSA (ISO, 23:59:59.999 de Fortaleza). Ausente = definitivo (todo registro antigo). A pausa vale só neste computador
   * e nunca sobe ao CRM; vencida, deixa de bloquear.
   */
  ate?: string;
  /** 0.7.68: pausa escolhida em dias (30/60/90). Ausente em "até uma data". */
  prazoDias?: number;
  /** 0.7.68: observação do atendente (até 200 caracteres). */
  obs?: string;
  /** 0.7.68: quem marcou (nome), se a extensão o conhecia. */
  por?: string;
}

/** Campos que o formato 1 não tinha: ausentes ao ler um backup antigo (e então a importação não toca nessas lojas). */
export interface ExtrasBackup {
  followups?: Followup[];
  /** Configurações guardadas em followupConfig. Nunca inclui o estado da sincronização com a equipe nem avisos (são do computador). */
  configFollowup?: ConfigFollowup | null;
  configReativacao?: ConfigReativacao | null;
  pedidos?: EstadoPedidos | null;
  reativacoes?: Reativacao[];
  julgamentos?: Julgamento[];
  acoesIa?: AcaoIa[];
  resultadosTexto?: EnvioDoTexto[];
  /** 0.7.67: "conversa minha conferida" por contato. Ausente em backup antigo (a importação não toca nesse dado). */
  conversasMinhas?: ConversaMinha[];
  /** 0.7.72: carimbo da sincronização do funil com o CRM e pendências de envio. Ausente em backup antigo (a importação não toca nesse dado). */
  funilSync?: BackupFunil;
  /** 0.7.80: tipo (cliente ou interna) de cada etiqueta e contatos com envio pendente à Carteira do CRM. Informativo; ausente em backup antigo (a importação não toca nesse dado). */
  carteira?: BackupCarteira;
  /** 0.7.73: regras e estado das sugestões com um clique. Ausente em backup antigo (a restauração não toca nas sugestões). */
  sugestoes?: ConfigSugestoes;
  /** 0.7.75: data da última consulta da Triagem ao CRM e resultados da IA (7 dias). Ausente em backup antigo (a importação não toca nesse dado). */
  triagem?: BackupTriagem;
  /** 0.7.86: contadores diários de atividade do atendente (31 dias). Ausente em backup antigo (a importação não toca nesse dado). */
  atividade?: Record<string, unknown>;
  /** 0.7.86: base de transportadoras e motoristas, lista de palavras e exclusões. Ausente em backup antigo (a importação não toca nesse dado). */
  transporte?: Record<string, unknown>;
}

/** O backup já lido, em forma plana (vale para o formato 1 e para o 2). É o que a importação consome. */
export interface Backup extends ExtrasBackup {
  formato: 'vita-zap-backup';
  versao: 1 | 2;
  exportadoEm: string;
  contatos: ContatoVarrido[];
  campanhas: Campanha[];
  envios: Envio[];
  naoEnviar: NaoEnviar[];
  config: ConfigPolitica | null;
}

export const VERSAO_BACKUP = 2;

/** O arquivo gravado hoje (formato 2). SEM tokens, senhas ou sessão: só as lojas de dados do IndexedDB listadas aqui. */
export interface BackupArquivo {
  formato: 'vita-zap-backup';
  versao: 2;
  geradoEm: string;
  versaoExtensao: string;
  lojas: {
    contatos: ContatoVarrido[];
    campanhas: Campanha[];
    envios: Envio[];
    naoEnviar: NaoEnviar[];
    config: ConfigPolitica | null;
    followups: Followup[];
    followupConfig: ConfigFollowup | null;
    reativacaoConfig: ConfigReativacao | null;
    pedidos: EstadoPedidos | null;
    reativacoes: Reativacao[];
    julgamentos: Julgamento[];
    acoesIa: AcaoIa[];
    resultadosTexto: EnvioDoTexto[];
    conversasMinhas: ConversaMinha[];
    funilSync: BackupFunil;
    /** 0.7.80: ver ExtrasBackup.carteira. */
    carteira?: BackupCarteira;
    /** 0.7.73: null = nunca configurou as sugestões neste computador. */
    sugestoes?: ConfigSugestoes | null;
    /** 0.7.75: resultados da IA da Triagem. */
    triagem?: BackupTriagem | null;
    /** 0.7.79: anotações do CRM da extensão (contatos, etiquetas, lembretes, respostas). Só para recuperação; a restauração comum não as toca. */
    anotacoesCrm?: Record<string, unknown>;
    /** 0.7.86: ver ExtrasBackup.atividade e ExtrasBackup.transporte. */
    atividade?: Record<string, unknown>;
    transporte?: Record<string, unknown>;
  };
}

const iso = z.string().min(1);
const dataOuNulo = z.string().nullable();

const contatoSchema = z.object({
  chave: z.string().min(1),
  nome: z.string(),
  rotuloData: z.string().nullable(),
  ultimaConversa: dataOuNulo,
  revisarData: z.string().nullable(),
  soNumero: z.boolean(),
  pareceGrupo: z.boolean(),
  temConversa: z.boolean(),
  // Sem estes dois o zod os descartava na restauração: o contato perdia o sinal "conversa minha" (filtro padrão da Varredura) e a marca
  // de "possível grupo" (proteção contra grupo com foto).
  ultimaDeMim: z.boolean().nullable().optional(),
  possivelGrupo: z.boolean().optional(),
  duplicado: z.boolean(),
  varridoEm: iso,
  // 0.7.82: memória do contato (opcionais: backup antigo continua valendo). Sem eles o zod os descartaria e a restauração apagaria a memória.
  primeiraConversa: z.string().optional(),
  saiuDoWhatsappEm: z.string().optional(),
});

const filtrosSchema = z.object({
  contem: z.array(z.string()),
  naoContem: z.array(z.string()),
  ultimaConversaAntesDe: dataOuNulo,
  ultimaConversaDepoisDe: dataOuNulo,
  excluirContatadosHaDias: z.number(),
  incluirSemConversa: z.boolean().optional(),
  tags: z.array(z.string()).optional(),
  fases: z.array(z.enum(['novo', 'orcamento', 'negociando', 'fechado', 'perdido'])).optional(),
  aguardandoResposta: z.boolean().optional(),
  // Sem isto o backup apagava o filtro "só contatos com conversa minha" (achado no teste de restauração completa).
  soComMensagemMinha: z.boolean().optional(),
  // 0.7.63: opcionais, para o backup antigo (sem eles) continuar valendo.
  palavraInteira: z.boolean().optional(),
  regiao: z.array(z.string()).optional(),
  // 0.7.66: opcional (backup antigo continua valendo). true = quem não dá para conferir a região vai para "revisar".
  regiaoMostrarIncertos: z.boolean().optional(),
  // 0.7.78: filtros novos da Prévia, todos opcionais (backup antigo, sem eles, continua valendo).
  tagsModo: z.enum(['qualquer', 'todas']).optional(),
  tagsExcluir: z.array(z.string()).optional(),
  ultimaCompra: z.object({ tipo: z.enum(['mais-de', 'nos-ultimos', 'nunca']), dias: z.number().optional(), mostrarSemTelefone: z.boolean().optional() }).optional(),
  gruposTriagem: z.array(z.enum(['esperando', 'vencido', 'parada', 'agendado', 'sumido', 'emDia'])).optional(),
  campanhaAnterior: z.object({ campanhaId: z.string().min(1), resultado: z.enum(['nao-respondeu', 'respondeu', 'recebeu']) }).optional(),
  diasSemConversaDe: z.number().optional(),
  diasSemConversaAte: z.number().optional(),
  // 0.7.82: quem saiu do WhatsApp Web (opcional: backup antigo continua valendo).
  saiuDoWhatsapp: z.enum(['so', 'esconder']).optional(),
});

const itemSchema = z.object({
  chave: z.string().min(1),
  nome: z.string(),
  primeiroNome: z.string(),
  modelo: z.string(),
  status: z.enum(['pendente', 'enviado', 'pulado', 'nao_cliente', 'problema', 'nao_enviar', 'revisar', 'aguardando_crm']),
  motivo: z.string().nullable(),
  atualizadoEm: z.string().nullable(),
  // Também descartados antes: a data da última conversa mostrada no Envio e a marca da prévia.
  ultimaConversa: z.string().nullable().optional(),
  marcado: z.boolean().optional(),
  // 0.7.65: progresso dos anexos (sem isto o backup apagaria o "texto já enviado" e o texto sairia de novo).
  progresso: z.object({ textoEnviado: z.boolean(), anexosEnviados: z.number() }).optional(),
});

const campanhaSchema = z.object({
  id: z.string().min(1),
  // Sem isto o backup apagaria a marca e a cobrança do follow-up voltaria como campanha comum.
  tipo: z.enum(['followup', 'reativacao']).optional(),
  nome: z.string(),
  criadaEm: iso,
  aprovadaEm: z.string().nullable(),
  termoBusca: z.string(),
  filtros: filtrosSchema,
  modelos: z.array(z.string()),
  status: z.enum(['rascunho', 'em_execucao', 'pausada', 'concluida']),
  motivoPausa: z.string().nullable(),
  itens: z.array(itemSchema),
  problemasSeguidos: z.number(),
  ultimoEnvioEm: z.string().nullable(),
  intervaloAtualSeg: z.number().nullable(),
  emVoo: z
    .object({ chave: z.string(), nome: z.string(), texto: z.string(), idsAntes: z.array(z.string()).nullable(), desde: z.string(), anexoIndice: z.number().optional() })
    .nullable()
    .optional(),
  // 0.7.65: SÓ metadados (nome, tipo, tamanho, hash). Os arquivos não vão no backup: anexe de novo após restaurar.
  anexos: z.array(z.object({ id: z.string().min(1), nome: z.string(), tipo: z.string(), tamanho: z.number(), hash: z.string() })).optional(),
});

const envioSchema = z.object({
  id: z.string().min(1),
  campanhaId: z.string().min(1),
  chave: z.string().min(1),
  nome: z.string(),
  enviadoEm: iso,
  textoConfere: z.boolean(),
  // 0.7.73: opcional (backup antigo continua valendo).
  modo: z.enum(['manual', 'automatico']).optional(),
});

const naoEnviarSchema = z.object({
  chave: z.string().min(1),
  nome: z.string(),
  desde: iso,
  motivo: z.string(),
  origem: z.enum(['manual', 'ia', 'campanha', 'cobranca', 'reativacao']).optional(),
  crm: z.boolean().optional(),
  // 0.7.68: prazo (pausa), observação e quem marcou. Opcionais: backup antigo vale e registro sem `ate` é definitivo.
  ate: z.string().optional(),
  prazoDias: z.number().optional(),
  obs: z.string().optional(),
  por: z.string().optional(),
  // passthrough: campos que esta versão não conhece (ex.: marcador de "pendente de sincronização") atravessam o backup intactos.
}).passthrough();

const configSchema = z.object({
  tetoDiario: z.number(),
  intervaloMinSeg: z.number(),
  intervaloMaxSeg: z.number(),
  numeroComMaisDe30Dias: z.boolean(),
});

const baseSchema = {
  formato: z.literal('vita-zap-backup'),
  contatos: z.array(contatoSchema),
  campanhas: z.array(campanhaSchema),
  envios: z.array(envioSchema),
  naoEnviar: z.array(naoEnviarSchema),
  config: configSchema.nullable(),
};

const backupV1Schema = z.object({ ...baseSchema, versao: z.literal(1), exportadoEm: iso });

/** Lojas novas: valida o formato (objeto com a chave) e preserva o resto do registro; a normalização acontece ao ler/usar. */
const registro = (chave: string) => z.object({ [chave]: z.string().min(1) }).passthrough();
const objetoOuNulo = z.record(z.string(), z.unknown()).nullable();

const conversaMinhaSchema = z.object({ chave: z.string().min(1), temMensagemMinha: z.boolean(), conferidoEm: iso });

const funilSyncSchema = z.object({
  sincronizadoEm: z.string().nullable(),
  listouEm: z.string().nullable(),
  pendentes: z.array(
    z.object({
      contatoId: z.string().min(1),
      nome: z.string(),
      telefone: z.string().optional(),
      fase: z.enum(['novo', 'orcamento', 'negociando', 'fechado', 'perdido']).nullable(),
      faseDesde: z.string().optional(),
      desde: z.number(),
    }),
  ),
});

const carteiraSchema = z.object({
  sincronizadoEm: z.number().nullable(),
  etiquetas: z.array(z.object({ id: z.string().min(1), nome: z.string(), origem: z.enum(['cliente', 'interna']), crmId: z.number().int().positive().optional() })),
  pendentes: z.array(z.object({ contatoId: z.string().min(1), nome: z.string() })),
});

const backupV2Schema = z.object({
  formato: z.literal('vita-zap-backup'),
  versao: z.literal(2),
  geradoEm: iso,
  versaoExtensao: z.string(),
  lojas: z.object({
    contatos: baseSchema.contatos,
    campanhas: baseSchema.campanhas,
    envios: baseSchema.envios,
    naoEnviar: baseSchema.naoEnviar,
    config: baseSchema.config,
    followups: z.array(registro('id')),
    followupConfig: objetoOuNulo,
    reativacaoConfig: objetoOuNulo,
    pedidos: objetoOuNulo,
    reativacoes: z.array(registro('chave')),
    julgamentos: z.array(registro('id')),
    acoesIa: z.array(registro('id')),
    resultadosTexto: z.array(registro('id')),
    // 0.7.67: opcional (backup antigo continua valendo).
    conversasMinhas: z.array(conversaMinhaSchema).optional(),
    // 0.7.72: opcional (backup antigo continua valendo).
    funilSync: funilSyncSchema.optional(),
    // 0.7.80: opcional (backup antigo continua valendo).
    carteira: carteiraSchema.optional(),
    // 0.7.73: opcional (backup antigo continua valendo). O conteúdo é saneado por normalizarConfigSugestoes.
    sugestoes: objetoOuNulo.optional(),
    // 0.7.75: opcional (backup antigo continua valendo). O conteúdo é saneado ao importar (normalizarEstadoTriagem).
    triagem: objetoOuNulo.optional(),
    // 0.7.79: opcional (backup antigo continua valendo). As anotações do CRM da extensão (contatos com etiquetas e notas, catálogo de etiquetas, lembretes,
    // respostas rápidas): antes NÃO entravam no backup completo, só no arquivo "Exportar dados do CRM". Servem à recuperação de etiquetas.
    anotacoesCrm: objetoOuNulo.optional(),
    // 0.7.86: opcionais (backup antigo continua valendo). O conteúdo é saneado ao restaurar (normalizarEstadoAtividade / normalizarEstadoTransporte).
    atividade: objetoOuNulo.optional(),
    transporte: objetoOuNulo.optional(),
  }),
});

export type ResultadoLerBackup = { ok: true; backup: Backup } | { ok: false; erro: string };

function erroZod(e: z.ZodError): ResultadoLerBackup {
  const p = e.issues[0];
  return { ok: false, erro: `backup inválido em "${p?.path.join('.') ?? '?'}": ${p?.message ?? 'formato'}` };
}

export function lerBackup(texto: string): ResultadoLerBackup {
  let json: unknown;
  try {
    json = JSON.parse(texto);
  } catch {
    return { ok: false, erro: 'arquivo não é JSON válido' };
  }
  const versao = typeof json === 'object' && json !== null ? (json as { versao?: unknown }).versao : undefined;
  if (typeof versao === 'number' && versao > VERSAO_BACKUP) {
    return { ok: false, erro: `este backup é de uma versão mais nova (formato ${versao}); atualize a extensão para importá-lo` };
  }
  if (versao === 2) {
    const r = backupV2Schema.safeParse(json);
    if (!r.success) return erroZod(r.error);
    const { lojas: l } = r.data;
    // Os registros das lojas novas passaram pela checagem de chave; o conteúdo é normalizado por quem o usa (mesmas funções de leitura do banco).
    const como = <T>(v: unknown): T => v as T;
    return {
      ok: true,
      backup: {
        formato: 'vita-zap-backup',
        versao: 2,
        exportadoEm: r.data.geradoEm,
        contatos: l.contatos,
        campanhas: l.campanhas,
        envios: l.envios,
        naoEnviar: l.naoEnviar,
        config: l.config,
        followups: como<Followup[]>(l.followups),
        configFollowup: como<ConfigFollowup | null>(l.followupConfig),
        configReativacao: como<ConfigReativacao | null>(l.reativacaoConfig),
        pedidos: como<EstadoPedidos | null>(l.pedidos),
        reativacoes: como<Reativacao[]>(l.reativacoes),
        julgamentos: como<Julgamento[]>(l.julgamentos),
        acoesIa: como<AcaoIa[]>(l.acoesIa),
        resultadosTexto: como<EnvioDoTexto[]>(l.resultadosTexto),
        ...(l.conversasMinhas ? { conversasMinhas: l.conversasMinhas } : {}),
        ...(l.funilSync ? { funilSync: l.funilSync } : {}),
        ...(l.carteira ? { carteira: l.carteira } : {}),
        ...(l.sugestoes ? { sugestoes: normalizarConfigSugestoes(l.sugestoes) } : {}),
        ...(l.triagem ? { triagem: como<BackupTriagem>(l.triagem) } : {}),
        ...(l.anotacoesCrm ? { anotacoesCrm: l.anotacoesCrm } : {}),
        ...(l.atividade ? { atividade: l.atividade } : {}),
        ...(l.transporte ? { transporte: l.transporte } : {}),
      },
    };
  }
  const r = backupV1Schema.safeParse(json);
  if (!r.success) return erroZod(r.error);
  return { ok: true, backup: r.data };
}

// ── CSV ──────────────────────────────────────────────────────────────────────

/** Célula CSV (separador ;). Prefixa ' em valores que o Excel interpretaria como fórmula. */
export function celulaCsv(valor: string | number | boolean | null | undefined): string {
  if (valor == null) return '';
  let s = String(valor);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`;
  if (/[;"\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function gerarCsv(cabecalho: string[], linhas: Array<Array<string | number | boolean | null | undefined>>): string {
  const todas = [cabecalho, ...linhas].map((l) => l.map(celulaCsv).join(';'));
  return `﻿${todas.join('\r\n')}\r\n`; // BOM: o Excel em português abre com acento certo
}

const ROTULO_STATUS: Record<string, string> = {
  pendente: 'pendente',
  enviado: 'enviado',
  pulado: 'pulado',
  nao_cliente: 'não é cliente',
  problema: 'problema',
  nao_enviar: 'não enviar mais',
  revisar: 'revisar (conferir no WhatsApp)',
  aguardando_crm: 'aguardando verificação do CRM',
};

/** Uma linha por contato de cada campanha. Não inclui telefone (a extensão não guarda). */
export function csvDasCampanhas(campanhas: Campanha[], envios: Envio[]): string {
  const enviosPorId = new Map(envios.map((e) => [e.id, e]));
  const linhas: Array<Array<string | number | null>> = [];
  for (const c of campanhas) {
    for (const i of c.itens) {
      const envio = enviosPorId.get(`${c.id}:${i.chave}`);
      linhas.push([c.nome, c.id, i.nome, i.primeiroNome, ROTULO_STATUS[i.status] ?? i.status, i.motivo, envio?.enviadoEm ?? null, i.atualizadoEm]);
    }
  }
  return gerarCsv(['campanha', 'id_campanha', 'contato', 'primeiro_nome', 'status', 'motivo', 'enviado_em', 'atualizado_em'], linhas);
}
