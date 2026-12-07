// Aviso de "histórico sumindo" (v0.7.59). Regra PURA.
//
// O WhatsApp Web só guarda ~25–40 dias de histórico. Quem está entre a etapa 1 da reativação (padrão 25 dias sem conversa) e
// etapa 1 + 5 dias, e AINDA NÃO foi lido pela reativação, corre o risco de ter a conversa sumindo do WhatsApp Web antes de a IA
// poder resumi-la para o CRM. O service worker (alarme diário, sem abrir o WhatsApp) conta esses contatos só com o que já está
// salvo localmente (a última varredura e os registros da reativação).

import { ehEtiquetaDeCliente } from './carteira-remoto';
import type { ContatoVarrido } from './contatos';
import { acharNoIndice, criarIndice } from './crm-contatos';
import { dadosVazios } from './crm-store';
import type { Contato, Etiqueta, Lembrete } from './crm-tipos';
import { diferencaDias, formatarDataBr, hojeNoFuso, somarDias, type DataIso } from './datas';
import type { ContextoFiltro } from './filtros';
import { estimarLimiteHistorico, saiuDoWhatsapp, temMemoriaDeConversa, type LimiteHistorico } from './memoria-contato';
import { candidatosEtapa1, diasDesdeData, type ConfigReativacao, type Reativacao } from './reativacao';

/** Quantos dias depois da etapa 1 a conversa ainda é salvável (a janela do aviso). */
export const JANELA_AVISO_DIAS = 5;

export interface HistoricoSumindo {
  total: number;
  /** A data (AAAA-MM-DD) em que o contato mais urgente sai da janela. */
  ate: DataIso | null;
  /** 0.7.82: clientes e negociações perto de sair do WhatsApp Web que ainda não têm nota nem lembrete (ver `negociacoesSumindo`). Ausente = não calculado. */
  negociacoes?: NegociacoesSumindo;
}

export interface NegociacoesSumindo {
  total: number;
  /** A data (AAAA-MM-DD) em que a conversa mais urgente deve sair do WhatsApp Web (estimada). */
  ate: DataIso | null;
  /** Até 3 nomes, os mais urgentes, para a frase do aviso. */
  nomes: string[];
  /** De onde veio o limite do histórico usado na conta. */
  limite: LimiteHistorico;
}

/** Quantos dias antes do limite do histórico o aviso das negociações começa. */
export const JANELA_NEGOCIACAO_DIAS = 7;

/** O que o aviso precisa do CRM da extensão (só leitura local): contatos, etiquetas e lembretes. */
export interface CrmParaAviso {
  contatos: Record<string, Contato>;
  etiquetas: ReadonlyArray<Etiqueta>;
  lembretes: ReadonlyArray<Lembrete>;
}

/** Fases em que a negociação está ativa (o cliente ainda não fechou nem foi perdido). */
const FASES_ATIVAS: ReadonlyArray<string> = ['orcamento', 'negociando'];

function emRiscoDaReativacao(contatos: ReadonlyArray<ContatoVarrido>, config: Pick<ConfigReativacao, 'etapas' | 'termo' | 'soMinha'>, registros: ReadonlyArray<Reativacao>, ctx: ContextoFiltro): ContatoVarrido[] {
  const base = { ...config } as ConfigReativacao;
  const porChave = new Map(registros.map((r) => [r.chave, r]));
  // Mesmas regras de público da reativação (salvo com nome, individual, sem opt-out, sem campanha recente...).
  const { elegiveis } = candidatosEtapa1(contatos, base, porChave, ctx);
  return elegiveis.filter((c) => {
    if (c.ultimaConversa == null) return false;
    // Já lido/avaliado pela reativação (qualquer registro): o contexto já foi para o CRM.
    if (porChave.has(c.chave)) return false;
    const dias = diasDesdeData(c.ultimaConversa, ctx.agora);
    return dias >= config.etapas[0] && dias <= config.etapas[0] + JANELA_AVISO_DIAS;
  });
}

export function historicoSumindo(
  contatos: ReadonlyArray<ContatoVarrido>,
  config: Pick<ConfigReativacao, 'etapas' | 'termo' | 'soMinha'>,
  registros: ReadonlyArray<Reativacao>,
  ctx: ContextoFiltro,
  crm?: CrmParaAviso | null,
): HistoricoSumindo {
  const emRisco = emRiscoDaReativacao(contatos, config, registros, ctx);
  // 0.7.82: as negociações em risco que ainda não têm nota nem lembrete (sem repetir quem a reativação já conta acima).
  const negociacoes = crm ? negociacoesSumindo(contatos, crm, registros, ctx, new Set(emRisco.map((c) => c.chave))) : undefined;
  const extra = negociacoes && negociacoes.total > 0 ? { negociacoes } : {};
  if (emRisco.length === 0) return { total: 0, ate: null, ...extra };
  const limites = emRisco.map((c) => somarDias(c.ultimaConversa as DataIso, config.etapas[0] + JANELA_AVISO_DIAS)).sort();
  return { total: emRisco.length, ate: limites[0], ...extra };
}

/**
 * 0.7.82: clientes (etiqueta de cliente) e negociações ativas (Orçamento, Negociando) cuja última conversa está chegando perto do limite do histórico do WhatsApp
 * Web e que ainda não têm nota, resumo nem lembrete: depois que a conversa sair, não sobra nada escrito sobre o que foi combinado. O limite vem do dado real
 * (a conversa visível mais antiga da última varredura, ver `estimarLimiteHistorico`), com padrão de 30 dias. Só dados locais; não abre o WhatsApp.
 * `ja` são contatos já contados por outro aviso (a reativação), para não contar duas vezes.
 */
export function negociacoesSumindo(
  contatos: ReadonlyArray<ContatoVarrido>,
  crm: CrmParaAviso,
  registros: ReadonlyArray<Reativacao>,
  ctx: Pick<ContextoFiltro, 'agora' | 'naoEnviar'>,
  ja: ReadonlySet<string> = new Set(),
): NegociacoesSumindo {
  const limite = estimarLimiteHistorico(contatos, ctx.agora);
  const indice = criarIndice({ ...dadosVazios(), contatos: crm.contatos });
  const porChave = new Set(registros.map((r) => r.chave));
  const etiquetaDeCliente = new Set(crm.etiquetas.filter((e) => ehEtiquetaDeCliente(e)).map((e) => e.id));
  const hoje = hojeNoFuso(ctx.agora);
  const achados: Array<{ nome: string; sai: DataIso }> = [];
  for (const c of contatos) {
    if (!temMemoriaDeConversa(c) || saiuDoWhatsapp(c) || c.soNumero || c.pareceGrupo || c.possivelGrupo === true) continue;
    if (ctx.naoEnviar.has(c.chave) || ja.has(c.chave) || porChave.has(c.chave)) continue;
    const dias = diferencaDias(hoje, c.ultimaConversa as DataIso);
    if (dias < limite.dias - JANELA_NEGOCIACAO_DIAS || dias > limite.dias) continue;
    const local = acharNoIndice(indice, { nome: c.nome });
    if (!local) continue;
    const importa = local.etiquetas.some((id) => etiquetaDeCliente.has(id)) || (local.fase != null && FASES_ATIVAS.includes(local.fase));
    if (!importa) continue;
    if (local.notas.some((n) => n.texto.trim() !== '')) continue;
    if (crm.lembretes.some((l) => l.contatoId === local.id && l.status !== 'concluido')) continue;
    achados.push({ nome: c.nome, sai: somarDias(c.ultimaConversa as DataIso, limite.dias) });
  }
  achados.sort((a, b) => a.sai.localeCompare(b.sai) || a.nome.localeCompare(b.nome, 'pt-BR'));
  return { total: achados.length, ate: achados[0]?.sai ?? null, nomes: achados.slice(0, 3).map((a) => a.nome), limite };
}

export function textoDoAviso(h: HistoricoSumindo): string | null {
  const partes: string[] = [];
  if (h.total > 0 && h.ate != null) {
    const dd = formatarDataBr(h.ate).slice(0, 5);
    partes.push(`${h.total} ${h.total === 1 ? 'conversa precisa' : 'conversas precisam'} ser lida${h.total === 1 ? '' : 's'} até ${dd} senão o histórico some do WhatsApp Web.`);
  }
  const n = h.negociacoes;
  if (n && n.total > 0 && n.ate != null) {
    const dd = formatarDataBr(n.ate).slice(0, 5);
    const quem = n.nomes.length > 0 ? ` (${n.nomes.join(', ')}${n.total > n.nomes.length ? ' e outros' : ''})` : '';
    partes.push(`${n.total} ${n.total === 1 ? 'cliente ou negociação está' : 'clientes ou negociações estão'} perto de sair do WhatsApp Web sem nota nem lembrete${quem}: anote o combinado ou crie um lembrete até ${dd}.`);
  }
  return partes.length > 0 ? partes.join(' ') : null;
}
