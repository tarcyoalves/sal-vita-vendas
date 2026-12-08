// "Não enviar mais" com PRAZO (0.7.68). Regras PURAS.
//
// Definitivo (o opt-out de sempre): sem `ate`. Pausa: `ate` = fim do dia (23:59:59.999, fuso de Fortaleza) da data escolhida; enquanto
// vale, bloqueia exatamente o que o definitivo bloqueia; vencida, o contato volta a ser avaliado normalmente (ninguém precisa agir).
// Registro antigo (sem `ate`) = definitivo. Pedido de saída detectado pela IA / marcado pela equipe no CRM = SEMPRE definitivo.
// A pausa vale SÓ neste computador (o CRM não tem campo de prazo): ela nunca sobe para o CRM. Um definitivo da equipe vence a pausa local.

import { instanteNoFuso } from './crm-lembretes';
import { formatarDataBr, hojeNoFuso, lerDataIso, somarDias, type DataIso } from './datas';
import type { NaoEnviar } from './exportar';

export const MAX_OBS = 200;
export const PRAZOS_DIAS = [30, 60, 90] as const;
export type PrazoDias = (typeof PRAZOS_DIAS)[number];

export type PrazoEscolhido = { tipo: 'definitivo' } | { tipo: 'dias'; dias: PrazoDias } | { tipo: 'data'; data: DataIso };

export interface EscolhaBloqueio {
  prazo: PrazoEscolhido;
  /** Observação opcional (até 200 caracteres). */
  obs?: string;
}

export const ESCOLHA_DEFINITIVA: EscolhaBloqueio = { prazo: { tipo: 'definitivo' } };

export const TEXTO_PAUSA_SO_AQUI = 'Pausa com prazo vale só neste computador; o definitivo vale para a equipe.';

type CamposBloqueio = Pick<NaoEnviar, 'ate' | 'prazoDias' | 'obs' | 'por'>;

/** Último instante do dia `data` (23:59:59.999) no fuso de Fortaleza, em ISO. */
export function fimDoDia(data: DataIso): string {
  return new Date(instanteNoFuso(data, 23, 59) + 59_999).toISOString();
}

export function limparObs(obs: string | undefined | null): string {
  return (obs ?? '').replace(/\s+/g, ' ').trim().slice(0, MAX_OBS);
}

/** Erro da escolha (data inválida ou que já passou), ou null. */
export function erroDaEscolha(e: EscolhaBloqueio, agora: Date): string | null {
  if (e.prazo.tipo !== 'data') return null;
  const data = lerDataIso(e.prazo.data);
  if (!data) return 'Escolha uma data válida para o prazo.';
  if (Date.parse(fimDoDia(data)) <= agora.getTime()) return 'A data do prazo já passou: escolha hoje ou uma data futura.';
  return null;
}

/** Campos do registro para a escolha (definitivo = nenhum campo de prazo). */
export function camposDaEscolha(e: EscolhaBloqueio, agora: Date, por?: string | null): CamposBloqueio {
  const obs = limparObs(e.obs);
  const comum = { ...(obs ? { obs } : {}), ...(por ? { por } : {}) };
  if (e.prazo.tipo === 'definitivo') return comum;
  if (e.prazo.tipo === 'dias') return { ate: fimDoDia(somarDias(hojeNoFuso(agora), e.prazo.dias)), prazoDias: e.prazo.dias, ...comum };
  return { ate: fimDoDia(e.prazo.data), ...comum };
}

/** Sem prazo = definitivo (inclui os registros anteriores à 0.7.68). */
export const ehDefinitivo = (n: Pick<NaoEnviar, 'ate'>): boolean => n.ate == null || n.ate === '';

export const ehPausa = (n: Pick<NaoEnviar, 'ate'>): boolean => !ehDefinitivo(n);

function fim(n: Pick<NaoEnviar, 'ate'>): number {
  const t = Date.parse(n.ate ?? '');
  return Number.isFinite(t) ? t : Infinity; // prazo ilegível: falha fechada, vale como definitivo
}

/** A pausa terminou? (Definitivo nunca vence.) */
export const pausaVencida = (n: Pick<NaoEnviar, 'ate'>, agora: Date): boolean => ehPausa(n) && fim(n) <= agora.getTime();

/** Bloqueia agora? Definitivo sempre; pausa até o fim do dia escolhido. */
export const bloqueioVigente = (n: Pick<NaoEnviar, 'ate'>, agora: Date): boolean => !pausaVencida(n, agora);

export type FiltroPrazo = 'todos' | 'definitivos' | 'com_prazo' | 'vencidos';

export function passaNoFiltroPrazo(n: Pick<NaoEnviar, 'ate'>, f: FiltroPrazo, agora: Date): boolean {
  if (f === 'definitivos') return ehDefinitivo(n);
  if (f === 'com_prazo') return ehPausa(n) && !pausaVencida(n, agora);
  if (f === 'vencidos') return pausaVencida(n, agora);
  return true;
}

/** "15/01/2027" (dia da data limite no fuso de Fortaleza). */
export function dataLimite(n: Pick<NaoEnviar, 'ate'>): string {
  const t = Date.parse(n.ate ?? '');
  return Number.isFinite(t) ? formatarDataBr(hojeNoFuso(new Date(t))) : '—';
}

/** Rótulo curto do prazo para a lista: "definitivo", "até 15/01/2027 (pausa de 30 dias)", "venceu em 15/01/2027". */
export function rotuloDoPrazo(n: Pick<NaoEnviar, 'ate' | 'prazoDias'>, agora: Date): string {
  if (ehDefinitivo(n)) return 'definitivo';
  if (pausaVencida(n, agora)) return `venceu em ${dataLimite(n)}`;
  return `até ${dataLimite(n)} (${n.prazoDias ? `pausa de ${n.prazoDias} dias` : 'pausa até a data escolhida'})`;
}

/**
 * Motivo mostrado na prévia: `não enviar até DD/MM/AAAA (pausa de 30 dias) — obs: "..."` ou
 * `marcado "Não enviar mais" (definitivo) — obs: "..."`. Quem marcou entra no fim, se o dado existir.
 */
export function motivoDoBloqueio(n: Pick<NaoEnviar, 'ate' | 'prazoDias' | 'obs' | 'por'>): string {
  const base = ehDefinitivo(n)
    ? 'marcado "Não enviar mais" (definitivo)'
    : `não enviar até ${dataLimite(n)} (${n.prazoDias ? `pausa de ${n.prazoDias} dias` : 'pausa até a data escolhida'})`;
  const obs = limparObs(n.obs);
  return `${base}${obs ? ` — obs: "${obs}"` : ''}${n.por ? ` · marcado por ${n.por}` : ''}`;
}

/** Para o contexto dos filtros: só quem bloqueia AGORA, e o registro de cada um (para o motivo). */
export function bloqueiosParaFiltro(lista: ReadonlyArray<NaoEnviar>, agora: Date): { naoEnviar: Set<string>; naoEnviarDetalhes: Map<string, NaoEnviar> } {
  const vigentes = lista.filter((n) => bloqueioVigente(n, agora));
  return { naoEnviar: new Set(vigentes.map((n) => n.chave)), naoEnviarDetalhes: new Map(vigentes.map((n) => [n.chave, n])) };
}

/**
 * Registro novo para a lista "Não enviar mais" a partir da escolha. `origem` 'ia' é SEMPRE definitivo (pedido de saída nunca vira pausa
 * sozinho), qualquer que seja a escolha recebida.
 */
export function novoNaoEnviar(base: Pick<NaoEnviar, 'chave' | 'nome' | 'motivo' | 'origem'>, escolha: EscolhaBloqueio, agora: Date, por?: string | null): NaoEnviar {
  const efetiva = base.origem === 'ia' ? ESCOLHA_DEFINITIVA : escolha;
  return { ...base, desde: agora.toISOString(), ...camposDaEscolha(efetiva, agora, por) };
}

/**
 * Edição de prazo/observação de um registro. Devolve o registro novo. Definitivo → pausa AFROUXA o bloqueio: o chamador tem de pedir
 * confirmação (`afrouxa: true`). Pausa → definitivo ou pausa → outra pausa nunca afrouxa por si só (mudar a data é decisão do atendente).
 */
export function editarNaoEnviar(n: NaoEnviar, escolha: EscolhaBloqueio, agora: Date): { novo: NaoEnviar; afrouxa: boolean } {
  const { ate: _a, prazoDias: _p, obs: _o, ...resto } = n;
  void _a;
  void _p;
  void _o;
  const campos = camposDaEscolha(escolha, agora, n.por);
  const novo: NaoEnviar = { ...resto, ...campos };
  const virouDefinitivo = ehDefinitivo(novo);
  // A pausa nunca é "confirmada no CRM"; e uma pausa que vira definitivo precisa subir ao CRM (crm indefinido). Definitivo → definitivo mantém.
  if (ehPausa(novo) || (ehPausa(n) && virouDefinitivo)) delete novo.crm;
  return { novo, afrouxa: ehDefinitivo(n) && !virouDefinitivo };
}

/** 0.7.91: selo do cartão da aba Clientes: "Bloqueado: nunca enviar" ou "Pausado até 15/01". */
export function seloDoBloqueio(n: Pick<NaoEnviar, 'ate'>): string {
  return ehDefinitivo(n) ? 'Bloqueado: nunca enviar' : `Pausado até ${dataLimite(n).slice(0, 5)}`;
}

/** 0.7.91: texto da confirmação antes de gravar o bloqueio pela aba Clientes. */
export function textoConfirmarBloqueio(nome: string, escolha: EscolhaBloqueio, agora: Date): string {
  const o = `${nome} não vai receber nenhuma campanha, follow-up nem reativação, de nenhum atendente`;
  if (escolha.prazo.tipo === 'definitivo') return `${o}. Você pode desbloquear depois. Confirma?`;
  const ate = dataLimite(camposDaEscolha(escolha, agora));
  return `${o}, até ${ate} (pausa só neste computador). Depois dessa data volta a ser avaliado sozinho. Confirma?`;
}
