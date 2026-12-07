// Triagem (0.7.75): o que fica guardado entre aberturas do painel (IndexedDB, loja followupConfig, id 'triagem') e as regras PURAS da
// camada 2 (IA, só sob pedido): quem pode ser analisado, o que a IA devolve, validade de 7 dias. Sem rede, sem chrome.
//
// Guardado: a ÚLTIMA consulta ao CRM (para recalcular a triagem sem consultar de novo) e o resultado da IA por contato (7 dias).
// Vai no backup só o que é do dono: a data da última consulta e os resultados da IA. A lista do CRM não vai (se refaz com "Atualizar").

import { TERMOS_PROIBIDOS } from './followup-estilo';
import { ehFase, type Fase } from './crm-tipos';
import { somarDias, hojeNoFuso, type DataIso } from './datas';
import { contemLink } from './texto';
import type { ItemTriagem, LembreteDoCrm, SituacaoCrm, SnapshotCrm } from './triagem';

/** Quanto tempo o resultado da IA de um contato vale (não reanalisa sem pedir). */
export const VALIDADE_IA_MS = 7 * 86_400_000;
/** Quantas conversas a IA analisa por pedido. */
export const MAX_ANALISE = 30;
/** Tetos de segurança do que fica guardado. */
export const MAX_RESULTADOS_IA = 300;
export const MAX_LEMBRETES_CRM = 3000;
export const MAX_TEXTO_IA = 200;

/** Grupos em que o botão "Analisar com IA" existe (o resto da triagem não gasta IA). */
export const GRUPOS_COM_IA = ['esperando', 'parada'] as const;

export type PrecisaContato = 'sim' | 'nao' | 'talvez';
export type AcaoIa = 'responder' | 'lembrete' | 'fase' | 'nao_enviar' | 'nada';
export const ACOES_IA: ReadonlyArray<AcaoIa> = ['responder', 'lembrete', 'fase', 'nao_enviar', 'nada'];
export const ROTULO_PRECISA: Record<PrecisaContato, string> = { sim: 'Sim', nao: 'Não', talvez: 'Talvez' };

/** O que a IA diz de UMA conversa (já validado no cliente). */
export interface TriagemIa {
  /** O que o cliente quer, em 1 frase. */
  intencao: string;
  precisaContatoAgora: PrecisaContato;
  motivo: string;
  acaoSugerida: AcaoIa;
  /** 'AAAA-MM-DD', só com a ação "lembrete". */
  dataSugeridaLembrete?: DataIso;
  /** Só com a ação "fase". */
  faseSugerida?: Fase;
}

export type EstadoResultadoIa = 'aberto' | 'aplicado' | 'ignorado' | 'erro';

export interface ResultadoIaContato {
  chave: string;
  nome: string;
  /** Epoch ms. */
  analisadoEm: number;
  estado: EstadoResultadoIa;
  ia?: TriagemIa;
  /** Por que não foi analisado (conversa não lida, IA fora do ar...). Só com estado 'erro'. */
  erro?: string;
}

export interface EstadoTriagem {
  /** Última consulta ao CRM que deu certo (os itens). null = nunca, ou sem login. */
  crm: SnapshotCrm | null;
  situacaoCrm: SituacaoCrm;
  /** Por que a consulta falhou (só com situacaoCrm 'falhou'). */
  motivoCrm?: string;
  /** Epoch ms da última tentativa (certa ou não). */
  tentativaCrmEm: number | null;
  /** Por chave de contato. */
  ia: Record<string, ResultadoIaContato>;
}

export const ESTADO_TRIAGEM_VAZIO: EstadoTriagem = { crm: null, situacaoCrm: 'nunca', tentativaCrmEm: null, ia: {} };

const texto = (v: unknown, max: number): string => (typeof v === 'string' ? v.replace(/\s+/g, ' ').trim().slice(0, max) : '');
const finito = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);

function normalizarLembreteCrm(v: unknown): LembreteDoCrm | null {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  if (!finito(o.taskId) || !finito(o.venceEm) || (o.situacao !== 'futuro' && o.situacao !== 'vencido')) return null;
  return { taskId: o.taskId, titulo: texto(o.titulo, 80), telefone: typeof o.telefone === 'string' && o.telefone.trim() !== '' ? o.telefone.trim().slice(0, 30) : null, venceEm: o.venceEm, situacao: o.situacao };
}

// ── O que a IA devolve ───────────────────────────────────────────────────────

const TEXTO_PADRAO_INTENCAO = 'Leia a conversa para ver o que o cliente quer.';
const TEXTO_PADRAO_MOTIVO = 'A IA não deu um motivo claro: confira a conversa.';

/** Segunda checagem no cliente (a primeira é do servidor): sem link, sem "R$"/"%", sem os termos proibidos da marca. */
export function textoDaIaSeguro(t: string): boolean {
  const baixo = t.toLowerCase();
  return t.trim() !== '' && !TERMOS_PROIBIDOS.some((x) => baixo.includes(x)) && !contemLink(t) && !/r\$|%/i.test(t) && !/[[\]{}<>]/.test(t);
}

/**
 * Lê o que o servidor devolveu (defensivo: o contrato é do servidor, não nosso). Resposta fora do formato → null.
 * Texto inseguro vira o texto padrão. Ação "lembrete" sem data válida e futura vira daqui a 7 dias; "fase" sem etapa válida vira "nada".
 */
export function lerTriagemIa(bruto: unknown, hoje: DataIso | null): TriagemIa | null {
  if (typeof bruto !== 'object' || bruto === null) return null;
  const o = bruto as Record<string, unknown>;
  const precisa = o.precisaContatoAgora;
  const acao = o.acaoSugerida;
  if (precisa !== 'sim' && precisa !== 'nao' && precisa !== 'talvez') return null;
  if (typeof acao !== 'string' || !ACOES_IA.includes(acao as AcaoIa)) return null;
  const intencao = texto(o.intencao, MAX_TEXTO_IA);
  const motivo = texto(o.motivo, MAX_TEXTO_IA);
  const saida: TriagemIa = {
    intencao: textoDaIaSeguro(intencao) ? intencao : TEXTO_PADRAO_INTENCAO,
    precisaContatoAgora: precisa,
    motivo: textoDaIaSeguro(motivo) ? motivo : TEXTO_PADRAO_MOTIVO,
    acaoSugerida: acao as AcaoIa,
  };
  if (saida.acaoSugerida === 'lembrete') {
    const d = typeof o.dataSugeridaLembrete === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(o.dataSugeridaLembrete) ? o.dataSugeridaLembrete : '';
    // hoje = null: leitura do disco, a data fica como estava (a validação de "futuro" é de quando a IA respondeu).
    saida.dataSugeridaLembrete = hoje === null ? (d !== '' ? d : undefined) : d > hoje && d <= somarDias(hoje, 400) ? d : somarDias(hoje, 7);
  } else if (saida.acaoSugerida === 'fase') {
    if (ehFase(o.faseSugerida)) saida.faseSugerida = o.faseSugerida;
    else saida.acaoSugerida = 'nada';
  }
  return saida;
}

// ── Estado guardado ──────────────────────────────────────────────────────────

function normalizarResultadoIa(v: unknown): ResultadoIaContato | null {
  if (typeof v !== 'object' || v === null) return null;
  const o = v as Record<string, unknown>;
  const estado = o.estado;
  if (typeof o.chave !== 'string' || o.chave === '' || !finito(o.analisadoEm)) return null;
  if (estado !== 'aberto' && estado !== 'aplicado' && estado !== 'ignorado' && estado !== 'erro') return null;
  const base = { chave: o.chave.slice(0, 300), nome: texto(o.nome, 200), analisadoEm: o.analisadoEm, estado } as const;
  if (estado === 'erro') return { ...base, erro: texto(o.erro, 300) || 'não foi possível analisar' };
  const ia = lerTriagemIa(o.ia, null);
  return ia ? { ...base, ia } : null;
}

/** Resultados com mais de 7 dias saem; no máximo 300 (ficam os mais novos). */
export function podarIa(ia: Readonly<Record<string, ResultadoIaContato>>, agora: number): Record<string, ResultadoIaContato> {
  const vivos = Object.values(ia).filter((r) => agora - r.analisadoEm <= VALIDADE_IA_MS && r.analisadoEm <= agora + 60_000);
  vivos.sort((a, b) => b.analisadoEm - a.analisadoEm);
  return Object.fromEntries(vivos.slice(0, MAX_RESULTADOS_IA).map((r) => [r.chave, r]));
}

export function normalizarEstadoTriagem(v: unknown): EstadoTriagem {
  if (typeof v !== 'object' || v === null) return { ...ESTADO_TRIAGEM_VAZIO, ia: {} };
  const o = v as Record<string, unknown>;
  let crm: SnapshotCrm | null = null;
  const c = o.crm;
  if (typeof c === 'object' && c !== null && finito((c as Record<string, unknown>).em) && Array.isArray((c as Record<string, unknown>).itens)) {
    const itens = ((c as Record<string, unknown>).itens as unknown[]).map(normalizarLembreteCrm).filter((x): x is LembreteDoCrm => x !== null).slice(0, MAX_LEMBRETES_CRM);
    crm = { em: (c as { em: number }).em, truncado: (c as Record<string, unknown>).truncado === true, itens };
  }
  const sit = o.situacaoCrm;
  // 'falhou' com lista antiga guardada: a lista continua valendo, mas a tela avisa que está desatualizada.
  const situacaoCrm: SituacaoCrm = sit === 'sem-login' || sit === 'falhou' ? sit : crm ? 'ok' : 'nunca';
  const ia: Record<string, ResultadoIaContato> = {};
  const lista = typeof o.ia === 'object' && o.ia !== null ? Object.values(o.ia as Record<string, unknown>) : [];
  for (const x of lista) {
    const r = normalizarResultadoIa(x);
    if (r) ia[r.chave] = r;
  }
  return {
    crm,
    situacaoCrm,
    ...(situacaoCrm === 'falhou' && typeof o.motivoCrm === 'string' ? { motivoCrm: texto(o.motivoCrm, 200) } : {}),
    tentativaCrmEm: finito(o.tentativaCrmEm) ? o.tentativaCrmEm : null,
    ia,
  };
}

/** Resultado da IA que ainda vale (analisado há no máximo 7 dias, e que não foi um erro). */
export function resultadoVigente(r: ResultadoIaContato | undefined, agora: number): r is ResultadoIaContato {
  return r != null && r.estado !== 'erro' && agora - r.analisadoEm <= VALIDADE_IA_MS && r.analisadoEm <= agora + 60_000;
}

/**
 * Quem a IA vai analisar neste pedido: os do grupo (já na ordem de urgência) que NÃO têm resultado vigente (não reanalisa sem pedir),
 * no máximo 30. `refazer` = chaves que o atendente pediu para analisar de novo.
 */
export function escolherParaAnalisar(itens: ReadonlyArray<ItemTriagem>, ia: Readonly<Record<string, ResultadoIaContato>>, agora: number, refazer: ReadonlySet<string> = new Set()): { escolhidos: ItemTriagem[]; jaAnalisados: number; restantes: number } {
  // 0.7.82: a análise abre a conversa para ler; quem saiu do WhatsApp Web não dá para ler agora.
  const lidos = itens.filter((i) => i.saiuDoWhatsapp !== true);
  const precisam = lidos.filter((i) => refazer.has(i.chave) || !resultadoVigente(ia[i.chave], agora));
  return { escolhidos: precisam.slice(0, MAX_ANALISE), jaAnalisados: lidos.length - precisam.length, restantes: Math.max(0, precisam.length - MAX_ANALISE) };
}

// ── Backup ───────────────────────────────────────────────────────────────────

export interface BackupTriagem {
  /** Epoch ms da última consulta ao CRM (só a data; a lista se refaz). */
  consultaEm: number | null;
  ia: ResultadoIaContato[];
}

export function paraBackupTriagem(e: EstadoTriagem, agora: number): BackupTriagem {
  return { consultaEm: e.crm?.em ?? e.tentativaCrmEm, ia: Object.values(podarIa(e.ia, agora)) };
}

/** Mescla o que veio do backup no estado de agora: o resultado mais recente de cada contato vence; a lista do CRM nunca é trocada. */
export function mesclarBackupTriagem(atual: EstadoTriagem, doBackup: unknown, modo: 'mesclar' | 'substituir', agora: number): EstadoTriagem {
  if (typeof doBackup !== 'object' || doBackup === null) return atual;
  const lista = (doBackup as Record<string, unknown>).ia;
  const vindos: Record<string, ResultadoIaContato> = {};
  for (const x of Array.isArray(lista) ? lista : []) {
    const r = normalizarResultadoIa(x);
    if (r) vindos[r.chave] = r;
  }
  const base: Record<string, ResultadoIaContato> = modo === 'substituir' ? {} : { ...atual.ia };
  for (const r of Object.values(vindos)) if (!base[r.chave] || r.analisadoEm > base[r.chave].analisadoEm) base[r.chave] = r;
  return { ...atual, ia: podarIa(base, agora) };
}

/** 'AAAA-MM-DD' de hoje (Fortaleza), para validar a data sugerida. */
export const hojeDaTriagem = (agora: Date): DataIso => hojeNoFuso(agora);
