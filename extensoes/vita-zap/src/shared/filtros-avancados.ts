// Filtros avançados da Prévia (0.7.78). Regras PURAS: sem rede, sem chrome, sem DOM, sem relógio próprio (`agora` vem no contexto).
// Todos são OPCIONAIS e combináveis. Cada contato fora sai com o MOTIVO em palavras simples; quando não dá para saber, vai para "revisar"
// (nunca entra sozinho). Quem monta os dados de cada filtro (compras do CRM, grupo da Triagem, resultado da campanha) é a Prévia.
//
//   tags com modo     "tem qualquer uma" (padrão) | "tem todas" | e uma lista "não tem nenhuma destas"
//   última compra     dados do CRM (zapCrm.ultimasCompras), casados SÓ pelo telefone
//   grupo da Triagem  o mesmo grupo que a aba Hoje mostra (triar() com o mesmo contexto)
//   campanha anterior o resultado que a extensão OBSERVOU (relatorio-campanha.ts): "não respondeu" só vale quando ela viu o silêncio
//   faixa de dias     "sem conversa entre X e Y dias" (convive com as datas do filtro antigo: valem as duas)

import { diferencaDias, hojeNoFuso, type DataIso } from './datas';
import { normalizarTexto } from './nomes';
import type { SituacaoRelatorio } from './relatorio-campanha';
import { chaveDoTelefone, normalizarTelefone } from './telefone';

export type GrupoFiltravel = 'esperando' | 'vencido' | 'parada' | 'agendado' | 'sumido' | 'emDia';
export const GRUPOS_FILTRAVEIS: ReadonlyArray<GrupoFiltravel> = ['esperando', 'vencido', 'parada', 'agendado', 'sumido', 'emDia'];
export const ROTULO_GRUPO_FILTRO: Record<GrupoFiltravel, string> = {
  esperando: 'Esperando resposta',
  vencido: 'Lembrete vencido',
  parada: 'Negociação parada',
  agendado: 'Já agendado',
  sumido: 'Sumido',
  emDia: 'Em dia',
};

export type ModoTags = 'qualquer' | 'todas';

export type TipoUltimaCompra = 'mais-de' | 'nos-ultimos' | 'nunca';
export interface FiltroUltimaCompra {
  tipo: TipoUltimaCompra;
  /** Dias (1 a 3650). Ignorado em "nunca". */
  dias?: number;
  /** Contato sem telefone conhecido: false/ausente = fica FORA; true = vai para "revisar". */
  mostrarSemTelefone?: boolean;
}
export const DIAS_COMPRA_SUGERIDOS = [30, 45, 60, 90] as const;
export const MAX_DIAS_FILTRO = 3650;

export type ResultadoCampanha = 'nao-respondeu' | 'respondeu' | 'recebeu';
export const ROTULO_RESULTADO_CAMPANHA: Record<ResultadoCampanha, string> = {
  'nao-respondeu': 'Não respondeu (sem resposta observada)',
  respondeu: 'Respondeu',
  recebeu: 'Recebeu a mensagem',
};
/** Nas rotinas: "a última campanha com envios" (resolvida na hora de aplicar). */
export const CAMPANHA_ULTIMA = 'ultima';
export interface FiltroCampanhaAnterior {
  campanhaId: string;
  resultado: ResultadoCampanha;
}

/** Os campos novos do filtro. `Filtros` os herda; a Rotina guarda o mesmo formato. */
export interface FiltrosExtras {
  /** "qualquer" (padrão, como sempre foi) ou "todas" as tags selecionadas. */
  tagsModo?: ModoTags;
  /** Quem tem QUALQUER destas tags fica fora. */
  tagsExcluir?: string[];
  ultimaCompra?: FiltroUltimaCompra;
  /** Grupos da Triagem (vários): o contato precisa estar em UM deles. */
  gruposTriagem?: GrupoFiltravel[];
  campanhaAnterior?: FiltroCampanhaAnterior;
  /** Sem conversa há pelo menos X dias (inclusive). */
  diasSemConversaDe?: number;
  /** Sem conversa há no máximo Y dias (inclusive). */
  diasSemConversaAte?: number;
  /**
   * 0.7.82: conversas que SAÍRAM do WhatsApp Web (só a memória ficou). 'so' = só esses; 'esconder' = tira esses; ausente = todos (padrão). Combina com a faixa
   * de dias acima ("saiu do WhatsApp e o último contato foi entre 45 e 90 dias atrás").
   */
  saiuDoWhatsapp?: 'so' | 'esconder';
}

/** O que o servidor sabe da compra de um telefone (já reduzido ao que o filtro usa). */
export interface CompraDoTelefone {
  /** Última compra FATURADA (ISO); null = nunca comprou. */
  ultimaCompraEm: string | null;
  totalPedidos: number;
}
/** Chave: `chaveDoCasamento(telefone)`. */
export type MapaCompras = ReadonlyMap<string, CompraDoTelefone>;

/** Telefone → chave de casamento (normaliza, tira o DDI quando é Brasil e ignora o 9 extra do celular). null = não é telefone. */
export function chaveDoCasamento(telefone: string | null | undefined): string | null {
  const n = normalizarTelefone(telefone);
  return n ? chaveDoTelefone(n) : null;
}

export interface ContextoExtras {
  agora: Date;
  telefonePorChave?: ReadonlyMap<string, string>;
  /** undefined/null = compras ainda não consultadas (ou sem login). */
  compras?: MapaCompras | null;
  /** Por que não há compras (sem login ou falha), para o motivo. */
  semCompras?: string;
  /** undefined/null = grupos ainda não calculados. A chave ausente = o contato não entra na Triagem. */
  grupoPorChave?: ReadonlyMap<string, GrupoFiltravel | 'naoEnviar'> | null;
  /** undefined/null = a campanha escolhida não foi achada. A chave ausente = o contato não estava nessa campanha. */
  resultadoCampanhaPorChave?: ReadonlyMap<string, SituacaoRelatorio> | null;
  /** Nome da campanha escolhida, só para o motivo. */
  nomeDaCampanha?: string;
}

export interface DecisaoExtras {
  /** Motivo de EXCLUSÃO (o contato fica fora). */
  excluir?: string;
  /** Motivo de REVISAR (não dá para decidir). Só vale se nada excluiu. */
  revisar?: string;
  /** O que fez o contato entrar, para o motivo da lista ("comprou há 62 dias"). */
  partes: string[];
}

const dias = (n: number) => `${n} dia${n === 1 ? '' : 's'}`;

function inteiroOuNada(v: unknown, max = MAX_DIAS_FILTRO): number | undefined {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? Math.min(max, Math.floor(v)) : undefined;
}

/** Lê os campos extras de um objeto qualquer (rotina salva, backup): descarta o que não for do formato. Nunca lança. */
export function lerExtras(v: unknown): FiltrosExtras {
  const o = (typeof v === 'object' && v !== null ? v : {}) as Record<string, unknown>;
  const r: FiltrosExtras = {};
  if (o.tagsModo === 'todas') r.tagsModo = 'todas';
  if (Array.isArray(o.tagsExcluir)) {
    const l = o.tagsExcluir.filter((t): t is string => typeof t === 'string' && t.trim() !== '');
    if (l.length > 0) r.tagsExcluir = l;
  }
  const c = o.ultimaCompra as Record<string, unknown> | undefined;
  if (c && typeof c === 'object' && (c.tipo === 'mais-de' || c.tipo === 'nos-ultimos' || c.tipo === 'nunca')) {
    const d = inteiroOuNada(c.dias);
    if (c.tipo === 'nunca' || (d != null && d >= 1)) r.ultimaCompra = { tipo: c.tipo, ...(c.tipo !== 'nunca' && d != null ? { dias: d } : {}), ...(c.mostrarSemTelefone === true ? { mostrarSemTelefone: true } : {}) };
  }
  if (Array.isArray(o.gruposTriagem)) {
    const g = GRUPOS_FILTRAVEIS.filter((x) => (o.gruposTriagem as unknown[]).includes(x));
    if (g.length > 0) r.gruposTriagem = [...g];
  }
  const ca = o.campanhaAnterior as Record<string, unknown> | undefined;
  if (ca && typeof ca === 'object' && typeof ca.campanhaId === 'string' && ca.campanhaId !== '' && (ca.resultado === 'nao-respondeu' || ca.resultado === 'respondeu' || ca.resultado === 'recebeu')) {
    r.campanhaAnterior = { campanhaId: ca.campanhaId, resultado: ca.resultado };
  }
  const de = inteiroOuNada(o.diasSemConversaDe);
  const ate = inteiroOuNada(o.diasSemConversaAte);
  if (de != null) r.diasSemConversaDe = de;
  if (ate != null) r.diasSemConversaAte = ate;
  if (o.saiuDoWhatsapp === 'so' || o.saiuDoWhatsapp === 'esconder') r.saiuDoWhatsapp = o.saiuDoWhatsapp;
  return r;
}

/** Algum filtro extra está ligado? */
export function temExtras(f: FiltrosExtras): boolean {
  return (
    f.tagsModo === 'todas' ||
    (f.tagsExcluir?.length ?? 0) > 0 ||
    f.ultimaCompra != null ||
    (f.gruposTriagem?.length ?? 0) > 0 ||
    f.campanhaAnterior != null ||
    f.diasSemConversaDe != null ||
    f.diasSemConversaAte != null ||
    f.saiuDoWhatsapp != null
  );
}

/** Descrição curta do filtro de compra, para a interface e o motivo. */
export function descreverCompra(f: FiltroUltimaCompra): string {
  if (f.tipo === 'nunca') return 'nunca comprou';
  return f.tipo === 'mais-de' ? `comprou há mais de ${dias(f.dias ?? 0)}` : `comprou nos últimos ${dias(f.dias ?? 0)}`;
}

function avaliarCompra(telefone: string | undefined, f: FiltroUltimaCompra, ctx: ContextoExtras): { excluir?: string; revisar?: string; parte?: string } {
  const chave = chaveDoCasamento(telefone);
  if (!chave) return f.mostrarSemTelefone === true ? { revisar: 'sem telefone para conferir compras' } : { excluir: 'sem telefone para conferir compras' };
  if (!ctx.compras) return { revisar: ctx.semCompras ?? 'as compras do CRM ainda não foram consultadas (clique em Consultar compras)' };
  const compra = ctx.compras.get(chave);
  if (f.tipo === 'nunca') {
    if (!compra) return { revisar: 'o telefone não está entre os seus leads do CRM: não dá para afirmar que nunca comprou' };
    if (compra.ultimaCompraEm == null) return { parte: 'nunca comprou (CRM)' };
    return { excluir: `já comprou (última compra ${diasDesde(compra.ultimaCompraEm, ctx.agora)} dia(s) atrás)` };
  }
  if (!compra || compra.ultimaCompraEm == null) return { excluir: compra ? 'nunca comprou (CRM)' : 'sem compra registrada no CRM' };
  const d = diasDesde(compra.ultimaCompraEm, ctx.agora);
  if (d == null) return { revisar: 'data da última compra inválida no CRM' };
  const n = f.dias ?? 0;
  if (f.tipo === 'mais-de') return d > n ? { parte: `comprou há ${dias(d)}` } : { excluir: `comprou há ${dias(d)} (o filtro pede mais de ${dias(n)})` };
  return d <= n ? { parte: `comprou há ${dias(d)}` } : { excluir: `última compra há ${dias(d)} (o filtro pede os últimos ${dias(n)})` };
}

function diasDesde(iso: string, agora: Date): number | null {
  const t = new Date(iso);
  if (Number.isNaN(t.getTime())) return null;
  return Math.max(0, diferencaDias(hojeNoFuso(agora), hojeNoFuso(t)));
}

/** Os filtros de tags (modo "todas" e "não tem nenhuma destas"). O "qualquer uma" continua no filtros.ts, como sempre foi. */
export function avaliarTagsExtras(tagsDoContato: ReadonlySet<string> | undefined, tags: readonly string[], extras: FiltrosExtras): { excluir?: string; parte?: string } {
  const tem = (t: string) => tagsDoContato?.has(normalizarTexto(t)) === true;
  const proibidas = (extras.tagsExcluir ?? []).filter(tem);
  if (proibidas.length > 0) return { excluir: `tem a tag que o filtro exclui (${proibidas.join(', ')})` };
  if (extras.tagsModo === 'todas' && tags.length > 0) {
    const faltam = tags.filter((t) => !tem(t));
    if (faltam.length > 0) return { excluir: `não tem todas as tags (${tags.join(', ')}); falta: ${faltam.join(', ')}` };
    return { parte: `tem todas as tags: ${tags.join(', ')}` };
  }
  return {};
}

/** Avalia os filtros de compra, grupo da Triagem, campanha anterior e faixa de dias. (As tags ficam em `avaliarTagsExtras`.) */
export function avaliarExtras(
  c: { chave: string; ultimaConversa: DataIso | null; temConversa: boolean; saiuDoWhatsappEm?: string },
  f: FiltrosExtras,
  ctx: ContextoExtras,
): DecisaoExtras {
  const partes: string[] = [];
  let revisar: string | undefined;
  const pedirRevisao = (m: string) => {
    revisar ??= m;
  };

  if (f.gruposTriagem && f.gruposTriagem.length > 0) {
    const rotulos = f.gruposTriagem.map((g) => ROTULO_GRUPO_FILTRO[g]).join(' ou ');
    if (!ctx.grupoPorChave) pedirRevisao('os grupos da Triagem ainda não foram calculados');
    else {
      const g = ctx.grupoPorChave.get(c.chave);
      if (g == null) return { excluir: 'fora da Triagem (sem conversa, só número ou grupo)', partes };
      if (g === 'naoEnviar' || !f.gruposTriagem.includes(g)) return { excluir: `na Triagem em "${g === 'naoEnviar' ? 'Não enviar mais' : ROTULO_GRUPO_FILTRO[g]}" (o filtro pede ${rotulos})`, partes };
      partes.push(`Triagem: ${ROTULO_GRUPO_FILTRO[g]}`);
    }
  }

  if (f.campanhaAnterior) {
    const { resultado } = f.campanhaAnterior;
    const nome = ctx.nomeDaCampanha ? `"${ctx.nomeDaCampanha}"` : 'a campanha escolhida';
    if (!ctx.resultadoCampanhaPorChave) return { excluir: 'a campanha escolhida não foi encontrada', partes };
    const s = ctx.resultadoCampanhaPorChave.get(c.chave);
    if (s == null) return { excluir: `não estava em ${nome}`, partes };
    const recebeu = s === 'enviado' || s === 'respondeu' || s === 'sem_resposta';
    if (!recebeu) return { excluir: `não recebeu a mensagem de ${nome} (situação: ${s === 'pulado' ? 'pulado' : s === 'revisar' ? 'a revisar' : 'preparado, não enviado'})`, partes };
    if (resultado === 'recebeu') partes.push(`recebeu ${nome}`);
    else if (resultado === 'respondeu') {
      if (s !== 'respondeu') return { excluir: `não respondeu a ${nome} (a extensão não observou resposta)`, partes };
      partes.push(`respondeu a ${nome}`);
    } else if (s === 'respondeu') return { excluir: `respondeu a ${nome}`, partes };
    else if (s === 'enviado') pedirRevisao(`recebeu ${nome}, mas a extensão ainda não observou se respondeu: não dá para dizer que não respondeu`);
    else partes.push(`sem resposta observada em ${nome}`);
  }

  if (f.ultimaCompra) {
    const r = avaliarCompra(ctx.telefonePorChave?.get(c.chave), f.ultimaCompra, ctx);
    if (r.excluir) return { excluir: r.excluir, partes };
    if (r.revisar) pedirRevisao(r.revisar);
    if (r.parte) partes.push(r.parte);
  }

  if (f.saiuDoWhatsapp === 'so') {
    if (!c.saiuDoWhatsappEm) return { excluir: 'a conversa ainda está no WhatsApp Web (o filtro pede só quem saiu)', partes };
    partes.push('conversa saiu do WhatsApp Web');
  } else if (f.saiuDoWhatsapp === 'esconder' && c.saiuDoWhatsappEm) {
    return { excluir: 'a conversa saiu do WhatsApp Web (o filtro esconde quem saiu)', partes };
  }

  if (f.diasSemConversaDe != null || f.diasSemConversaAte != null) {
    if (c.ultimaConversa == null) pedirRevisao('data da última conversa não lida: não dá para conferir os dias sem conversa');
    else {
      const d = Math.max(0, diferencaDias(hojeNoFuso(ctx.agora), c.ultimaConversa));
      if (f.diasSemConversaDe != null && d < f.diasSemConversaDe) return { excluir: `última conversa há ${dias(d)} (o filtro pede ${dias(f.diasSemConversaDe)} ou mais)`, partes };
      if (f.diasSemConversaAte != null && d > f.diasSemConversaAte) return { excluir: `última conversa há ${dias(d)} (o filtro pede no máximo ${dias(f.diasSemConversaAte)})`, partes };
      partes.push(`sem conversa há ${dias(d)}`);
    }
  }

  return { ...(revisar ? { revisar } : {}), partes };
}
