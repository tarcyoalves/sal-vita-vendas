// Ajudas puras da Prévia (0.7.66): "Conferir um contato", resumo da varredura e o bloco
// "Batem com o nome e a região, mas ficaram fora por outra regra".

import type { ContatoVarrido } from './contatos';
import { PREFIXO_MOTIVO_CONFERIDO } from './conversa-minha';
import { atendeNomeERegiao, MOTIVO_SEM_MENSAGEM_MINHA, type ContatoAvaliado, type ContextoFiltro, type Filtros, type Situacao } from './filtros';
import { normalizarTexto } from './nomes';
import { FUSO } from './constantes';
import type { DataIso } from './datas';

export const MINIMO_LETRAS_CONFERIR = 2;
export const LIMITE_CONFERIR = 20;

export const TEXTO_NENHUM_CONTATO_VARRIDO =
  'Nenhum contato varrido com esse nome. Faça a varredura de novo (role a lista de conversas até o fim)';

export const ROTULO_SITUACAO: Record<Situacao, string> = { incluido: 'Entra', revisar: 'Revisar', excluido: 'Fora' };

export interface ResultadoConferir {
  /** A consulta tem letras suficientes para buscar. */
  valida: boolean;
  /** Quantos contatos varridos casam (pode passar do limite mostrado). */
  total: number;
  itens: Array<{ chave: string; nome: string; situacao: Situacao; rotulo: string; motivo: string; ultimaConversa: DataIso | null }>;
}

/** Busca por nome entre os contatos VARRIDOS já avaliados (sem acento/caixa, mínimo 2 letras). Mantém a ordem recebida. */
export function conferirContatos(avaliados: readonly ContatoAvaliado[], consulta: string, limite = LIMITE_CONFERIR): ResultadoConferir {
  const q = normalizarTexto(consulta).trim();
  if (q.length < MINIMO_LETRAS_CONFERIR) return { valida: false, total: 0, itens: [] };
  const casam = avaliados.filter((a) => normalizarTexto(a.contato.nome).includes(q));
  return {
    valida: true,
    total: casam.length,
    itens: casam.slice(0, limite).map((a) => ({
      chave: a.contato.chave,
      nome: a.contato.nome,
      situacao: a.decisao.situacao,
      rotulo: ROTULO_SITUACAO[a.decisao.situacao],
      motivo: a.decisao.motivo,
      ultimaConversa: a.contato.ultimaConversa,
    })),
  };
}

/** Total de contatos varridos e o momento da varredura mais recente (ISO), se algum contato tiver o dado. */
export function resumoDaVarredura(contatos: ReadonlyArray<Pick<ContatoVarrido, 'varridoEm'>>): { total: number; ultimaVarreduraEm: string | null } {
  let ultima: string | null = null;
  for (const c of contatos) {
    if (c.varridoEm && Number.isFinite(Date.parse(c.varridoEm)) && (ultima === null || c.varridoEm > ultima)) ultima = c.varridoEm;
  }
  return { total: contatos.length, ultimaVarreduraEm: ultima };
}

/**
 * Motivos de exclusão em que o "Incluir mesmo assim" é permitido (lista branca: motivo desconhecido nunca ganha botão).
 * NUNCA: "Não enviar mais" (inclui o opt-out da equipe), grupo/lista de transmissão, só número, agendamento futuro no CRM (trava).
 */
const PREFIXOS_INCLUIVEIS = [
  MOTIVO_SEM_MENSAGEM_MINHA,
  PREFIXO_MOTIVO_CONFERIDO,
  'recebeu campanha há',
  'última conversa posterior a',
  'última conversa anterior a',
  'não possui as tags do CRM',
  'fase do CRM não é',
  'conversa não está aguardando resposta',
  'sem conversa anterior',
];

export function podeIncluirMesmoAssim(motivo: string, travado = false): boolean {
  if (travado) return false;
  return PREFIXOS_INCLUIVEIS.some((p) => motivo.startsWith(p));
}

/** "Recebeu campanha há X dias" fura o intervalo de segurança: o botão pede confirmação. */
export function exigeConfirmacao(motivo: string): boolean {
  return motivo.startsWith('recebeu campanha há');
}

/** Chave de agrupamento: "recebeu campanha há 3 dia(s)..." vira um grupo só. */
export function motivoAgrupado(motivo: string): string {
  return motivo.startsWith('recebeu campanha há') ? 'já recebeu campanha recentemente (intervalo de segurança)' : motivo;
}

export interface GrupoForaPorOutraRegra {
  motivo: string;
  incluivel: boolean;
  confirmar: boolean;
  itens: ContatoAvaliado[];
}

/**
 * Excluídos que PASSAM em nome e região (UF no nome ou DDD conferido) e ficaram fora por outra regra, agrupados por motivo
 * (mais numerosos primeiro). `travados` = chaves com agendamento futuro no CRM (nunca ganham o botão).
 */
export function agruparForaPorOutraRegra(
  excluidos: readonly ContatoAvaliado[],
  filtros: Filtros,
  ctx: Pick<ContextoFiltro, 'telefonePorChave'>,
  travados: ReadonlySet<string> = new Set(),
): GrupoForaPorOutraRegra[] {
  const grupos = new Map<string, GrupoForaPorOutraRegra>();
  for (const a of excluidos) {
    if (a.decisao.situacao !== 'excluido' || !atendeNomeERegiao(a.contato, filtros, ctx)) continue;
    const travado = travados.has(a.contato.chave);
    const chave = `${travado ? 'trava|' : ''}${motivoAgrupado(a.decisao.motivo)}`;
    let g = grupos.get(chave);
    if (!g) {
      g = { motivo: motivoAgrupado(a.decisao.motivo), incluivel: podeIncluirMesmoAssim(a.decisao.motivo, travado), confirmar: exigeConfirmacao(a.decisao.motivo), itens: [] };
      grupos.set(chave, g);
    }
    g.itens.push(a);
  }
  return [...grupos.values()].sort((x, y) => y.itens.length - x.itens.length);
}

/** "01/12/2026 14:05" no fuso de Fortaleza. */
export function formatarDataHoraBr(iso: string): string {
  return new Date(iso).toLocaleString('pt-BR', { timeZone: FUSO, day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit', hour12: false });
}
