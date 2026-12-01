// Situação do follow-up em linguagem de atendente (v0.7.69): o "Situação agora", a mensagem de quando a verificação não leu nada e a
// lista "Campanhas guardadas neste computador". Funções PURAS (sem rede, sem chrome, sem DOM): a tela só mostra o que sai daqui.
//
// A conta de "quem está pronto" é a MESMA do motor (devidoParaVerificar + validade da leitura + novosFollowups com o período da
// configuração): o quadro nunca promete uma leitura que o botão não faria.

import type { Campanha } from './campanha';
import { formatarDataBr, hojeNoFuso, partesNoFuso, somarDias, type DataIso } from './datas';
import type { Envio } from './exportar';
import {
  DIAS_MINIMO,
  PERIODOS_FOLLOWUP,
  devidoParaVerificar,
  diasDesde,
  disparosComuns,
  normalizarPeriodo,
  novosFollowups,
  referenciaDe,
  type ConfigFollowup,
  type Followup,
} from './followup';

/** Quanto tempo vale uma leitura (o motor só relê uma conversa depois disto, a não ser que o atendente peça). Mesmo valor do motor. */
export const VALIDADE_LEITURA_HORAS = 12;
/** O botão "Verificar respostas agora" lê quem foi enviado há mais de 2 horas. */
export const HORAS_BOTAO = 2;

export type Limiar = { tipo: 'dias'; dias: number } | { tipo: 'horas'; horas: number };

export interface OpcoesSituacao {
  /** Regras do botão "Verificar respostas agora" (a partir de 2 horas), não as da verificação automática (X dias). */
  recentes?: boolean;
  /** O botão ignora a validade de 12 horas da leitura. */
  forcar?: boolean;
}

export interface SituacaoAgora {
  limiar: Limiar;
  periodoDias: number;
  /** Disparos de campanhas comuns que o painel conhece (acompanhados ou não). */
  disparos: number;
  /** Disparos em acompanhamento (esperando leitura): aguardando + prontos + verificados há pouco. */
  acompanhando: number;
  aguardando: number;
  /** Quando o primeiro dos que aguardam fica pronto (data; `hora` só no botão, que conta em horas). */
  primeiroPronto: { data: DataIso; hora: string | null } | null;
  prontos: number;
  verificadosRecentes: number;
  /** Disparos antigos, fora do período, que NÃO estão sendo acompanhados. */
  foraDoPeriodo: number;
  precisaDeVoce: number;
}

const plural = (n: number, um: string, varios: string): string => (n === 1 ? um : varios);

/** Conta cada disparo numa gaveta só. Inclui os que o próximo "sincronizar" vai criar (período da configuração). */
export function situacaoAgora(
  entrada: { campanhas: ReadonlyArray<Campanha>; envios: ReadonlyArray<Envio>; followups: ReadonlyArray<Followup> },
  config: Pick<ConfigFollowup, 'dias' | 'periodoDias'>,
  agora: Date,
  opcoes: OpcoesSituacao = {},
): SituacaoAgora {
  const periodo = normalizarPeriodo(config.periodoDias);
  const dias = Math.max(DIAS_MINIMO, config.dias);
  const recentes = opcoes.recentes === true;
  const limiar: Limiar = recentes ? { tipo: 'horas', horas: HORAS_BOTAO } : { tipo: 'dias', dias };
  const novos = novosFollowups(entrada.campanhas, entrada.envios, entrada.followups, agora, periodo);
  const todos = [...entrada.followups, ...novos];
  const ja = new Set(todos.map((f) => f.id));
  const comuns = disparosComuns(entrada.campanhas, entrada.envios);

  let aguardando = 0;
  let prontos = 0;
  let verificadosRecentes = 0;
  let precisaDeVoce = 0;
  let primeiro: { chave: string; data: DataIso; hora: string | null } | null = null;

  for (const f of todos) {
    if (f.estado === 'precisa' || f.estado === 'revisar') precisaDeVoce += 1;
    if (f.estado !== 'monitorando') continue;
    if (devidoParaVerificar(f, dias, agora, recentes)) {
      const ultima = f.verificadoEm ? new Date(f.verificadoEm).getTime() : NaN;
      if (opcoes.forcar !== true && Number.isFinite(ultima) && agora.getTime() - ultima < VALIDADE_LEITURA_HORAS * 3_600_000) verificadosRecentes += 1;
      else prontos += 1;
      continue;
    }
    aguardando += 1;
    const ref = referenciaDe(f);
    if (Number.isNaN(new Date(ref).getTime())) continue;
    if (recentes) {
      const quando = new Date(new Date(ref).getTime() + HORAS_BOTAO * 3_600_000);
      const p = partesNoFuso(quando);
      const hora = `${String(p.hora).padStart(2, '0')}:${String(p.minuto).padStart(2, '0')}`;
      const chave = quando.toISOString();
      if (!primeiro || chave < primeiro.chave) primeiro = { chave, data: hojeNoFuso(quando), hora };
    } else {
      const data = somarDias(hojeNoFuso(new Date(ref)), dias);
      if (!primeiro || data < primeiro.chave) primeiro = { chave: data, data, hora: null };
    }
  }

  const foraDoPeriodo = comuns.filter((d) => !ja.has(d.id) && d.enviadoEm != null && diasDesde(d.enviadoEm, agora) > periodo).length;

  return {
    limiar,
    periodoDias: periodo,
    disparos: comuns.length,
    acompanhando: aguardando + prontos + verificadosRecentes,
    aguardando,
    primeiroPronto: primeiro ? { data: primeiro.data, hora: primeiro.hora } : null,
    prontos,
    verificadosRecentes,
    foraDoPeriodo,
    precisaDeVoce,
  };
}

// ── Textos ──────────────────────────────────────────────────────────────────

const diaMes = (data: DataIso): string => formatarDataBr(data).slice(0, 5);

function quandoFicaPronto(s: SituacaoAgora, agora: Date): string {
  if (!s.primeiroPronto) return '';
  const { data, hora } = s.primeiroPronto;
  if (hora) return ` (o primeiro fica pronto ${data === hojeNoFuso(agora) ? `hoje às ${hora}` : `em ${diaMes(data)} às ${hora}`})`;
  return ` (o primeiro fica pronto em ${diaMes(data)})`;
}

function frases(s: SituacaoAgora, agora: Date): { aguardando: string | null; prontos: string | null; verificados: string | null; fora: string | null; precisa: string | null } {
  const n = s.aguardando;
  const aguardando =
    n === 0
      ? null
      : s.limiar.tipo === 'dias'
        ? `${n} ${plural(n, 'disparo ainda não completou', 'disparos ainda não completaram')} ${s.limiar.dias} ${plural(s.limiar.dias, 'dia', 'dias')}${quandoFicaPronto(s, agora)}.`
        : `${n} ${plural(n, 'disparo foi enviado', 'disparos foram enviados')} há menos de ${s.limiar.horas} horas${quandoFicaPronto(s, agora)}.`;
  const p = s.prontos;
  const v = s.verificadosRecentes;
  const f = s.foraDoPeriodo;
  const r = s.precisaDeVoce;
  return {
    aguardando,
    prontos: p === 0 ? null : `${p} ${plural(p, 'disparo pronto', 'disparos prontos')} para verificar.`,
    verificados: v === 0 ? null : `${v} ${plural(v, 'já foi verificado', 'já foram verificados')} nas últimas ${VALIDADE_LEITURA_HORAS} horas (a leitura vale por ${VALIDADE_LEITURA_HORAS} horas).`,
    fora: f === 0 ? null : `${f} ${plural(f, 'disparo é antigo', 'disparos são antigos')} (mais de ${s.periodoDias} dias): ${s.periodoDias < PERIODOS_FOLLOWUP[PERIODOS_FOLLOWUP.length - 1] ? 'aumente o período se quiser acompanhá-los' : 'passaram do período máximo e não são acompanhados'}.`,
    precisa: r === 0 ? null : `${r} ${plural(r, 'contato espera', 'contatos esperam')} por você em "Precisa de você".`,
  };
}

/** Linhas do quadro "Situação agora" (só as que têm número). Nunca fica vazio: sem nada, diz isso. */
export function linhasDaSituacao(s: SituacaoAgora, agora: Date): string[] {
  const f = frases(s, agora);
  const linhas = [f.aguardando, f.prontos, f.verificados, f.fora, f.precisa].filter((x): x is string => x != null);
  return linhas.length > 0 ? linhas : ['Nenhum disparo para acompanhar agora.'];
}

/**
 * A verificação leu 0 conversas: diz o PORQUÊ (nunca fica muda). `s` deve vir das mesmas regras com que a verificação rodou
 * (`situacaoAgora(..., { recentes, forcar })`).
 */
export function mensagemDeNadaParaVerificar(s: SituacaoAgora, agora: Date): string {
  if (s.disparos === 0 && s.acompanhando === 0 && s.precisaDeVoce === 0) {
    return 'Nada para verificar: nenhuma campanha enviada pela aba 3. Envio está guardada neste computador. O follow-up só acompanha mensagens enviadas pelo Vita Zap; mensagens mandadas à mão no WhatsApp não entram. Se você já usava o Vita Zap, restaure o backup na aba Dados.';
  }
  const f = frases(s, agora);
  const partes = [f.aguardando, f.verificados, f.fora, f.precisa].filter((x): x is string => x != null);
  if (f.prontos) partes.unshift(f.prontos);
  if (partes.length === 0) return 'Nada para verificar agora: todos os disparos acompanhados já foram verificados (veja a lista "Resolvido").';
  return `Nada para verificar agora: ${partes.join(' ')}`;
}

/** Aviso da verificação que parou por problema (WhatsApp ocupado, sem aba, sem varredura): diz o que fazer. */
export function mensagemDeLeituraComProblema(aviso: string): string {
  return `Não consegui ler as conversas: ${aviso.replace(/\.+$/, '')}. Nada foi alterado. Abra o WhatsApp Web, deixe a lista de conversas aparecendo e clique de novo.`;
}

// ── Passo a passo ───────────────────────────────────────────────────────────

export type PassoFollowup = 1 | 2 | 3 | 4;

/** Em qual passo o atendente está: 1 enviar, 2 esperar, 3 verificar, 4 julgar as decisões da IA (aba Automáticos). */
export function passoAtual(s: SituacaoAgora, julgamentosPendentes: number): PassoFollowup {
  if (julgamentosPendentes > 0) return 4;
  if (s.prontos > 0) return 3;
  if (s.aguardando > 0 || s.verificadosRecentes > 0) return 2;
  return 1;
}

// ── Campanhas guardadas ─────────────────────────────────────────────────────

export type SituacaoCampanha = 'acompanhando' | 'fora_do_periodo' | 'sem_envios' | 'sem_data' | 'encerrada';

export interface CampanhaGuardada {
  id: string;
  nome: string;
  criadaEm: string;
  enviados: number;
  situacao: SituacaoCampanha;
  /** A situação em uma frase, para mostrar. */
  texto: string;
}

/** Cada campanha comum guardada (mais recentes primeiro) com a situação do acompanhamento em uma frase. */
export function campanhasGuardadas(
  entrada: { campanhas: ReadonlyArray<Campanha>; envios: ReadonlyArray<Envio>; followups: ReadonlyArray<Followup> },
  config: Pick<ConfigFollowup, 'dias' | 'periodoDias'>,
  agora: Date,
): CampanhaGuardada[] {
  const periodo = normalizarPeriodo(config.periodoDias);
  const dias = Math.max(DIAS_MINIMO, config.dias);
  const novos = novosFollowups(entrada.campanhas, entrada.envios, entrada.followups, agora, periodo);
  const todos = [...entrada.followups, ...novos];
  const ja = new Set(todos.map((f) => f.id));
  const comuns = disparosComuns(entrada.campanhas, entrada.envios);
  const maximo = PERIODOS_FOLLOWUP[PERIODOS_FOLLOWUP.length - 1];

  return entrada.campanhas
    .filter((c) => c.tipo == null)
    .slice()
    .sort((a, b) => b.criadaEm.localeCompare(a.criadaEm))
    .map((c): CampanhaGuardada => {
      const base = { id: c.id, nome: c.nome, criadaEm: c.criadaEm };
      const disparos = comuns.filter((d) => d.campanha.id === c.id);
      if (disparos.length === 0) return { ...base, enviados: 0, situacao: 'sem_envios', texto: 'sem envios' };
      const seus = todos.filter((f) => f.campanhaId === c.id && f.origem == null);
      const esperando = seus.filter((f) => f.estado === 'monitorando');
      const prontos = esperando.filter((f) => devidoParaVerificar(f, dias, agora)).length;
      const aguardando = esperando.length - prontos;
      const antigos = disparos.filter((d) => !ja.has(d.id) && d.enviadoEm != null && diasDesde(d.enviadoEm, agora) > periodo);
      const idade = antigos.length > 0 ? Math.min(...antigos.map((d) => diasDesde(d.enviadoEm as string, agora))) : 0;
      const fora = antigos.length > 0 ? `${antigos.length} ${plural(antigos.length, 'disparo fora', 'disparos fora')} do período` : '';
      if (esperando.length > 0) {
        const texto = `acompanhando (${aguardando} aguardando ${dias} ${plural(dias, 'dia', 'dias')}, ${prontos} ${plural(prontos, 'pronto', 'prontos')})${fora ? `; ${fora}` : ''}`;
        return { ...base, enviados: disparos.length, situacao: 'acompanhando', texto };
      }
      if (antigos.length > 0) {
        const dica = idade > maximo ? `mesmo no período máximo (${maximo} dias) ela não entra` : 'aumente o período para acompanhar';
        return { ...base, enviados: disparos.length, situacao: 'fora_do_periodo', texto: `fora do período (enviada há ${idade} ${plural(idade, 'dia', 'dias')}) — ${dica}` };
      }
      if (seus.length === 0) return { ...base, enviados: disparos.length, situacao: 'sem_data', texto: 'sem a data do envio guardada: não dá para acompanhar' };
      return { ...base, enviados: disparos.length, situacao: 'encerrada', texto: 'encerrada (todos já verificados)' };
    });
}
