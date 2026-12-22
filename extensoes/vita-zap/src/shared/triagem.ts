// Triagem depois da varredura (0.7.75), CAMADA 1: regras PURAS, sem IA, sem rede, sem chrome, sem abrir conversa.
// Cada contato varrido cai em UM grupo principal (a ordem de prioridade abaixo) e leva as marcas dos outros grupos que também valem.
//
//   1. Não enviar mais / pausa   fora de tudo (nenhuma outra marca)
//   2. Cliente esperando         a última mensagem da lista é do cliente E a última conversa foi nos últimos 7 dias
//   3. Lembrete vencido          lembrete do CRM vencido (consulta zapCrm.situacaoLembretes) ou lembrete LOCAL vencido
//   4. Negociação parada         fase Orçamento/Negociando há mais de N dias (3/7/14; mesma preferência do Funil)
//   5. Já agendado               lembrete FUTURO no CRM (a mesma regra da trava de agendamento)
//   6. Sumido                    sem conversa há 30+ dias (30/45/60)
//   7. Em dia                    o resto
//
// LIMITES honestos (a varredura só lê a lista de conversas):
//  - A varredura NÃO guarda "mensagens não lidas": "Cliente esperando" usa só (última mensagem é do cliente) + (conversa de até 7 dias).
//  - Sem data lida da lista não dá para afirmar "esperando" nem "sumido": o contato vai para "Em dia" com o motivo dito.
//  - Contato sem conversa (só agenda), só número, grupo e "possível grupo" ficam FORA da triagem (contados em `ignorados`).
//  - "Parada" exige a data de entrada na fase (faseDesde); contato anterior à 0.7.70 não tem e não é afirmado como parado.
//  - Casamento com o CRM: telefone, vínculo e nome compatível (as mesmas regras da trava). Nome só é fraco: ver `como`.

import { bloqueioVigente, motivoDoBloqueio } from './bloqueio';
import type { ContatoVarrido } from './contatos';
import { acharNoIndice, criarIndice } from './crm-contatos';
import { chavesDoVinculo, ehLembreteCrm } from './crm-remoto';
import { rotuloDaFase, type DadosCrm, type Fase } from './crm-tipos';
import { diferencaDias, formatarDataBr, hojeNoFuso, type DataIso } from './datas';
import type { NaoEnviar } from './exportar';
import { atendeNomeERegiao, FILTROS_PADRAO, type RelacaoComContato } from './filtros';
import { resumoDeEtiquetas } from './etiquetas-crm';
import { casarComCrm, palavras, type RefTrava } from './trava-agendamento';

export type GrupoTriagem = 'esperando' | 'vencido' | 'parada' | 'agendado' | 'sumido' | 'emDia' | 'naoEnviar';

/** Prioridade (o primeiro que vale é o grupo principal). `naoEnviar` vem primeiro e exclui as marcas. */
export const PRIORIDADE: ReadonlyArray<GrupoTriagem> = ['naoEnviar', 'esperando', 'vencido', 'parada', 'agendado', 'sumido', 'emDia'];
/** Ordem em que a tela mostra os grupos. */
export const ORDEM_NA_TELA: ReadonlyArray<GrupoTriagem> = ['esperando', 'vencido', 'parada', 'agendado', 'sumido', 'emDia', 'naoEnviar'];

export const ROTULO_GRUPO: Record<GrupoTriagem, string> = {
  esperando: 'Cliente esperando você (até 7 dias)',
  vencido: 'Lembrete vencido',
  parada: 'Negociação parada',
  agendado: 'Já agendado, não mexer',
  sumido: 'Sumido',
  emDia: 'Em dia',
  naoEnviar: 'Não enviar mais / pausa',
};

/** Texto curto de cada grupo para a linha-resumo ("8 esperando você (até 7 dias) · 3 lembretes vencidos ..."). */
const RESUMO_GRUPO: Record<GrupoTriagem, [singular: string, plural: string]> = {
  esperando: ['esperando você (até 7 dias)', 'esperando você (até 7 dias)'],
  vencido: ['lembrete vencido', 'lembretes vencidos'],
  parada: ['negociação parada', 'negociações paradas'],
  agendado: ['já agendado', 'já agendados'],
  sumido: ['sumido', 'sumidos'],
  emDia: ['em dia', 'em dia'],
  naoEnviar: ['fora (não enviar)', 'fora (não enviar)'],
};

export const DIAS_ESPERANDO = 7;
export const LIMIARES_PARADA = [3, 7, 14] as const;
export const LIMIARES_SUMIDO = [30, 45, 60] as const;
export type LimiarParada = (typeof LIMIARES_PARADA)[number];
export type LimiarSumido = (typeof LIMIARES_SUMIDO)[number];

export interface ConfigTriagem {
  /** Dias parado em Orçamento/Negociando. */
  diasParada: LimiarParada;
  diasSumido: LimiarSumido;
  /** Filtro rápido "Nome contém" (palavras separadas por vírgula). Vazio = desligado. */
  nome: string;
  /** Filtro rápido "Região" ("PR, 45"). Vazio = desligado. */
  regiao: string;
}

export const CONFIG_TRIAGEM_PADRAO: ConfigTriagem = { diasParada: 7, diasSumido: 30, nome: '', regiao: '' };

export const ehLimiarParada = (v: unknown): v is LimiarParada => typeof v === 'number' && (LIMIARES_PARADA as readonly number[]).includes(v);
export const ehLimiarSumido = (v: unknown): v is LimiarSumido => typeof v === 'number' && (LIMIARES_SUMIDO as readonly number[]).includes(v);

export function normalizarConfigTriagem(v: unknown): ConfigTriagem {
  const o = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
  return {
    diasParada: ehLimiarParada(o.diasParada) ? o.diasParada : CONFIG_TRIAGEM_PADRAO.diasParada,
    diasSumido: ehLimiarSumido(o.diasSumido) ? o.diasSumido : CONFIG_TRIAGEM_PADRAO.diasSumido,
    nome: typeof o.nome === 'string' ? o.nome.slice(0, 200) : '',
    regiao: typeof o.regiao === 'string' ? o.regiao.slice(0, 200) : '',
  };
}

/** Um lembrete do CRM (zapCrm.situacaoLembretes), como a extensão o guarda. `venceEm` em epoch ms. */
export interface LembreteDoCrm {
  taskId: number;
  titulo: string;
  telefone: string | null;
  venceEm: number;
  situacao: 'futuro' | 'vencido';
}

/** A última consulta ao CRM, guardada com a data. */
export interface SnapshotCrm {
  /** Quando a consulta terminou (epoch ms). */
  em: number;
  /** O servidor cortou a lista (limite): pode faltar lembrete. */
  truncado: boolean;
  itens: LembreteDoCrm[];
}

/** Por que a triagem está (ou não) usando o CRM. */
export type SituacaoCrm = 'ok' | 'sem-login' | 'falhou' | 'nunca';

export interface ItemTriagem {
  chave: string;
  nome: string;
  grupo: GrupoTriagem;
  /** Os outros grupos que também valem (nunca em `naoEnviar`). */
  marcas: GrupoTriagem[];
  /** Motivo do grupo principal, em palavras simples. */
  motivo: string;
  ultimaConversa: DataIso | null;
  /** Dias desde a última conversa (null = data não lida). */
  diasSemConversa: number | null;
  fase?: Fase;
  /** Lembrete do CRM ligado a este contato (vencido, ou o mais distante dos futuros). */
  taskId?: number;
  /** Como o CRM foi casado: só 'telefone' e 'vinculo' bastam para alterar o lembrete no CRM; 'nome' é fraco. */
  como?: 'telefone' | 'vinculo' | 'nome';
  telefone?: string;
  /** A última mensagem da lista é do cliente (provado; false = não sabido). */
  ultimaDoCliente: boolean;
  /** 0.7.76: "já falei" / "nunca falei" (conferido na conversa) / "a conferir", pelos sinais da extensão. Ausente = a triagem não recebeu os sinais. */
  relacao?: RelacaoComContato;
  /** 0.7.76: até 2 etiquetas do contato (as do CRM e as locais, juntas) e quantas sobram. */
  etiquetas?: Array<{ nome: string; cor: string }>;
  maisEtiquetas?: number;
  /** 0.7.82: a conversa saiu do WhatsApp Web (só a data ficou): não dá para abrir e ler agora. */
  saiuDoWhatsapp?: true;
}

export interface ResultadoTriagem {
  itens: ItemTriagem[];
  /** Contagem por grupo PRINCIPAL. */
  contagens: Record<GrupoTriagem, number>;
  /** Contatos varridos que não entram na triagem (sem conversa, só número, grupo, fora do filtro rápido). */
  ignorados: number;
  /** A lista do CRM veio cortada: "vencido" e "já agendado" podem estar incompletos. */
  crmIncompleto: boolean;
}

export interface ContextoTriagem {
  agora: Date;
  config: ConfigTriagem;
  naoEnviar: ReadonlyArray<NaoEnviar>;
  /** CRM local da extensão (fase, telefone, lembretes locais). null = ainda não carregado. */
  dadosCrm: (Pick<DadosCrm, 'contatos' | 'lembretes'> & Partial<Pick<DadosCrm, 'etiquetas'>>) | null;
  /** Última consulta ao CRM (null = sem login, falhou ou nunca consultou). */
  crm: SnapshotCrm | null;
  /** chave do vínculo (id:/tel:/nome:) → taskId, gravado pela extensão. */
  vinculos: Readonly<Record<string, number>>;
  /** 0.7.76: por chave, o que os sinais dizem sobre "já falei com este contato" (ver `relacaoComOContato`). Ausente = não se sabe: tudo como antes. */
  relacaoPorChave?: ReadonlyMap<string, RelacaoComContato>;
}

const zerar = (): Record<GrupoTriagem, number> => ({ esperando: 0, vencido: 0, parada: 0, agendado: 0, sumido: 0, emDia: 0, naoEnviar: 0 });

/** O contato entra na triagem? Só quem está salvo na agenda, tem conversa e não é grupo. */
export function entraNaTriagem(c: ContatoVarrido): boolean {
  return c.temConversa && !c.soNumero && !c.pareceGrupo && c.possivelGrupo !== true;
}

const diasDesde = (data: DataIso | null, agora: Date): number | null => (data ? Math.max(0, diferencaDias(hojeNoFuso(agora), data)) : null);

/** "hoje", "ontem" ou "há N dias". */
export function textoHa(dias: number | null): string {
  if (dias == null) return 'em data não lida';
  if (dias === 0) return 'hoje';
  if (dias === 1) return 'ontem';
  return `há ${dias} dias`;
}

const diaMes = (ms: number): string => formatarDataBr(hojeNoFuso(new Date(ms))).slice(0, 5);

/** Índice dos itens do CRM pela primeira palavra do título (todo nome compatível começa pela mesma palavra). Evita comparar todos com todos. */
class IndiceCrm {
  private readonly porPalavra = new Map<string, LembreteDoCrm[]>();
  private readonly porTelefone = new Map<string, LembreteDoCrm[]>();
  private readonly porTask = new Map<number, LembreteDoCrm[]>();

  constructor(itens: ReadonlyArray<LembreteDoCrm>) {
    const add = <K>(m: Map<K, LembreteDoCrm[]>, k: K, i: LembreteDoCrm) => m.set(k, [...(m.get(k) ?? []), i]);
    for (const i of itens) {
      const p = palavras(i.titulo)[0];
      if (p) add(this.porPalavra, p, i);
      if (i.telefone) add(this.porTelefone, i.telefone.replace(/\D/g, '').slice(-8), i);
      add(this.porTask, i.taskId, i);
    }
  }

  /** Candidatos (superconjunto) para o contato; o casamento exato é `casarComCrm`. */
  candidatos(ref: RefTrava, vinculos: Readonly<Record<string, number>>): LembreteDoCrm[] {
    const achou = new Set<LembreteDoCrm>();
    const p = palavras(ref.nome)[0];
    if (p) for (const i of this.porPalavra.get(p) ?? []) achou.add(i);
    const tel = (ref.telefone ?? '').replace(/\D/g, '').slice(-8);
    if (tel.length === 8) for (const i of this.porTelefone.get(tel) ?? []) achou.add(i);
    for (const k of chavesDoVinculo(ref)) {
      const id = vinculos[k];
      if (typeof id === 'number') for (const i of this.porTask.get(id) ?? []) achou.add(i);
    }
    return [...achou];
  }
}

/**
 * A triagem. Pura: a mesma entrada dá sempre a mesma saída. Ordena cada grupo pelos mais urgentes primeiro
 * (mais dias de espera/atraso/parada primeiro; sumidos: o que sumiu há menos tempo primeiro, são os mais fáceis de recuperar).
 */
export function triar(contatos: ReadonlyArray<ContatoVarrido>, ctx: ContextoTriagem): ResultadoTriagem {
  const agora = ctx.agora;
  const agoraMs = agora.getTime();
  const bloqueios = new Map<string, NaoEnviar>();
  for (const n of ctx.naoEnviar) if (bloqueioVigente(n, agora)) bloqueios.set(n.chave, n);

  const indiceLocal = ctx.dadosCrm ? criarIndice(ctx.dadosCrm as DadosCrm) : null;
  const vencidosLocais = new Set<string>();
  for (const l of ctx.dadosCrm?.lembretes ?? []) if (l.status === 'pendente' && l.venceEm <= agoraMs && !ehLembreteCrm(l.id)) vencidosLocais.add(l.contatoId);
  const indiceCrm = new IndiceCrm(ctx.crm?.itens ?? []);

  const filtroRapido = { ...FILTROS_PADRAO, contem: ctx.config.nome.split(/[,;]+/).map((t) => t.trim()).filter(Boolean), regiao: ctx.config.regiao.split(/[,;\s]+/).filter(Boolean), palavraInteira: true };
  const temFiltro = filtroRapido.contem.length > 0 || filtroRapido.regiao.length > 0;
  const telefonePorChave = new Map<string, string>();

  const itens: ItemTriagem[] = [];
  let ignorados = 0;
  for (const c of contatos) {
    if (!entraNaTriagem(c)) {
      ignorados += 1;
      continue;
    }
    const local = indiceLocal ? acharNoIndice(indiceLocal, { nome: c.nome }) : undefined;
    if (local?.telefone) telefonePorChave.set(c.chave, local.telefone);
    if (temFiltro && !atendeNomeERegiao(c, filtroRapido, { telefonePorChave })) {
      ignorados += 1;
      continue;
    }
    const dias = diasDesde(c.ultimaConversa, agora);
    const ref: RefTrava = { nome: c.nome, ...(local?.telefone ? { telefone: local.telefone } : {}) };

    // Grupos que valem para este contato.
    const vale: Partial<Record<GrupoTriagem, string>> = {};
    const ultimaDoCliente = c.ultimaDeMim === false;
    const relacao = ctx.relacaoPorChave?.get(c.chave);
    // 0.7.76: quem foi conferido na conversa e nunca teve mensagem sua NÃO é "cliente esperando": você nunca falou com ele (a linha diz isso).
    if (ultimaDoCliente && dias != null && dias <= DIAS_ESPERANDO && relacao !== 'nunca-falei') {
      vale.esperando = `O cliente escreveu por último, ${textoHa(dias)}.${relacao === 'a-conferir' ? ' Ainda não conferi se você já falou com ele.' : ''}`;
    }

    const achados = ctx.crm ? casarComCrm(ref, indiceCrm.candidatos(ref, ctx.vinculos), ctx.vinculos) : [];
    const vencidosCrm = achados.filter((x) => x.a.situacao === 'vencido');
    const futuros = achados.filter((x) => x.a.situacao === 'futuro' && x.a.venceEm > agoraMs);
    if (vencidosCrm.length > 0) {
      const maisAntigo = vencidosCrm.reduce((m, x) => (x.a.venceEm < m.a.venceEm ? x : m));
      vale.vencido = `Lembrete do CRM venceu em ${diaMes(maisAntigo.a.venceEm)} (${textoHa(Math.max(0, diferencaDias(hojeNoFuso(agora), hojeNoFuso(new Date(maisAntigo.a.venceEm)))))}).`;
    } else if (local && vencidosLocais.has(local.id)) {
      vale.vencido = 'Um lembrete seu, feito aqui na extensão, já venceu.';
    }
    const desde = local?.faseDesde ? Date.parse(local.faseDesde) : NaN;
    const faseDias = Number.isNaN(desde) ? null : Math.max(0, Math.floor((agoraMs - desde) / 86_400_000));
    if ((local?.fase === 'orcamento' || local?.fase === 'negociando') && faseDias != null && faseDias > ctx.config.diasParada) {
      vale.parada = `Em ${rotuloDaFase(local.fase)} há ${faseDias} dias.`;
    }
    if (futuros.length > 0) {
      const ate = futuros.reduce((m, x) => (x.a.venceEm > m.a.venceEm ? x : m));
      vale.agendado = `Lembrete no CRM para ${diaMes(ate.a.venceEm)}.`;
    }
    if (dias != null && dias >= ctx.config.diasSumido) vale.sumido = `Sem conversa ${textoHa(dias)}.`;

    const bloqueio = bloqueios.get(c.chave) ?? (local ? [...bloqueios.entries()].find(([k]) => local.aliases.includes(k))?.[1] : undefined);
    const principal: GrupoTriagem = bloqueio ? 'naoEnviar' : (PRIORIDADE.find((g) => g !== 'naoEnviar' && g !== 'emDia' && vale[g] != null) ?? 'emDia');
    const marcas = bloqueio ? [] : PRIORIDADE.filter((g) => g !== principal && g !== 'naoEnviar' && g !== 'emDia' && vale[g] != null);
    const motivo = bloqueio ? motivoDoBloqueio(bloqueio) : principal === 'emDia' && relacao === 'nunca-falei' && ultimaDoCliente ? 'Você nunca falou com este contato (conferido na conversa); o cliente escreveu por último.' : principal === 'emDia' ? (c.ultimaConversa ? 'Nada pendente pelo que a lista mostra.' : 'A data da última conversa não foi lida: nada a afirmar.') : (vale[principal] as string);

    const etq = resumoDeEtiquetas(local, ctx.dadosCrm?.etiquetas ?? [], 2);
    const crmDoContato = (principal === 'vencido' ? vencidosCrm : [...futuros, ...vencidosCrm])[0];
    itens.push({
      chave: c.chave,
      nome: c.nome,
      grupo: principal,
      marcas,
      motivo,
      ultimaConversa: c.ultimaConversa,
      diasSemConversa: dias,
      ...(local?.fase ? { fase: local.fase } : {}),
      ...(crmDoContato ? { taskId: crmDoContato.a.taskId, como: crmDoContato.como } : {}),
      ...(local?.telefone ? { telefone: local.telefone } : {}),
      ultimaDoCliente,
      ...(c.saiuDoWhatsappEm ? { saiuDoWhatsapp: true as const } : {}),
      ...(relacao ? { relacao } : {}),
      ...(etq.etiquetas.length > 0 ? { etiquetas: etq.etiquetas, ...(etq.mais > 0 ? { maisEtiquetas: etq.mais } : {}) } : {}),
    });
  }

  const contagens = zerar();
  for (const i of itens) contagens[i.grupo] += 1;
  const urgencia = (a: ItemTriagem, b: ItemTriagem): number => {
    if (a.grupo === 'sumido') return (a.diasSemConversa ?? 0) - (b.diasSemConversa ?? 0) || a.nome.localeCompare(b.nome, 'pt-BR');
    return (b.diasSemConversa ?? -1) - (a.diasSemConversa ?? -1) || a.nome.localeCompare(b.nome, 'pt-BR');
  };
  itens.sort((a, b) => PRIORIDADE.indexOf(a.grupo) - PRIORIDADE.indexOf(b.grupo) || urgencia(a, b));
  return { itens, contagens, ignorados, crmIncompleto: ctx.crm?.truncado === true };
}

/**
 * A varredura foi até o fim da lista? Só a varredura COMPLETA consulta o CRM para a triagem (uma vez). Pausada pelo atendente ou parada
 * antes do final: a triagem usa o que foi lido, sem consultar o CRM (o "Atualizar" da aba Hoje faz isso quando o atendente quiser).
 */
export function varreduraCompleta(avisos: ReadonlyArray<string>): boolean {
  return !avisos.some((a) => /pausada pelo usu[aá]rio|parou antes do final/i.test(a));
}

/** Os itens de um grupo, na ordem de urgência. */
export const doGrupo = (r: ResultadoTriagem, g: GrupoTriagem): ItemTriagem[] => r.itens.filter((i) => i.grupo === g);

/** "8 esperando resposta · 3 lembretes vencidos · 5 negociações paradas · 12 já agendados · 40 sumidos". Grupo zerado não aparece. */
export function resumoDaTriagem(contagens: Readonly<Record<GrupoTriagem, number>>): string {
  const partes = (['esperando', 'vencido', 'parada', 'agendado', 'sumido'] as const)
    .filter((g) => contagens[g] > 0)
    .map((g) => `${contagens[g]} ${RESUMO_GRUPO[g][contagens[g] === 1 ? 0 : 1]}`);
  return partes.length > 0 ? partes.join(' · ') : 'Ninguém precisa de contato agora.';
}

/** Frase sobre o CRM para o topo da seção (vazia quando está tudo certo). */
export function avisoDoCrm(situacao: SituacaoCrm, motivo?: string): string {
  if (situacao === 'ok') return '';
  if (situacao === 'sem-login') return 'Sem login no CRM: os grupos "Lembrete vencido" (do CRM) e "Já agendado" não aparecem. Entre na aba Dados para incluí-los.';
  if (situacao === 'falhou') return `Não consegui consultar o CRM${motivo ? ` (${motivo})` : ''}: os grupos "Lembrete vencido" (do CRM) e "Já agendado" podem estar incompletos. Clique em Atualizar.`;
  return 'O CRM ainda não foi consultado nesta triagem. Clique em Atualizar para incluir os lembretes do CRM.';
}
