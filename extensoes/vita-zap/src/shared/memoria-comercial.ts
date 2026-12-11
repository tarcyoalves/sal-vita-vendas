// Memória comercial permanente (0.7.94). Regras PURAS: sem chrome, sem DOM, sem rede, sem relógio próprio.
//
// Consolida datas já presentes localmente no ecossistema (WhatsApp Web, vz.conversas, CRM Lembretes / Carteira,
// últimas compras do faturamento e histórico local de envios) para que contatos fora da janela recente do WhatsApp Web
// não sejam confundidos com "nunca contatados", e classifica a Reativação 30d+ em 7 categorias distintas.

import { hojeNoFuso, type DataIso } from './datas';
import type { ContatoVarrido } from './contatos';
import type { DadosCrm } from './crm-tipos';
import { chaveDaConversa } from './crm-regras';
import { acharNoIndice, criarIndice } from './crm-contatos';
import { chaveDoCasamento, type MapaCompras } from './filtros-avancados';
import { saiuDoWhatsapp } from './memoria-contato';
import type { ContatoAvaliado } from './filtros';

export type NivelHistorico = 'confirmado' | 'parcial' | 'desconhecido' | 'nunca_contatado';

export type OrigemDataComercial =
  | 'whatsapp'
  | 'crm_contato'
  | 'crm_compra'
  | 'crm_conversa'
  | 'envio_equipe'
  | 'importacao_usuario';

export type CategoriaReativacao =
  | 'bloqueado_opt_out'
  | 'interacao_recente'
  | 'elegivel_reativacao'
  | 'historico_desconhecido'
  | 'nunca_contatado';

export interface RegistroMemoriaCrm {
  data: DataIso;
  origem: OrigemDataComercial;
  rotulo: string;
}

export interface FontesMemoriaCrm {
  crmDados?: DadosCrm | null;
  compras?: MapaCompras | null;
  telefonePorChave?: ReadonlyMap<string, string>;
  envios?: ReadonlyArray<{ chave: string; enviadoEm: string }>;
}

const DATA_ISO_RE = /^\d{4}-\d{2}-\d{2}$/;

function dataIsoDeEpoch(ms: number | undefined | null): DataIso | null {
  if (ms == null || !Number.isFinite(ms) || ms <= 0) return null;
  const iso = hojeNoFuso(new Date(ms));
  return DATA_ISO_RE.test(iso) ? iso : null;
}

function dataIsoDeIso(iso: string | null | undefined): DataIso | null {
  if (!iso) return null;
  if (DATA_ISO_RE.test(iso)) return iso;
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return null;
  return hojeNoFuso(d);
}

function escolherMaisRecente(atual: RegistroMemoriaCrm | undefined, candidato: RegistroMemoriaCrm | null): RegistroMemoriaCrm | undefined {
  if (!candidato) return atual;
  if (!atual || candidato.data > atual.data) return candidato;
  return atual;
}

/**
 * Constrói um mapa `chave -> RegistroMemoriaCrm` com a data comercial mais recente já conhecida fora do IndexedDB `contatos`:
 * - `vz.conversas` (`crmDados.conversas`: unifica com a lista da barra superior, evitando descompasso 356 vs 361)
 * - `vz.contatos[*].ultimoContatoEm` (trazido da Carteira / Funil do CRM)
 * - `compras` (`fat_orders.faturado_em` casado por telefone)
 * - `envios` históricos locais da extensão
 */
export function construirMapaMemoriaCrm(
  contatos: ReadonlyArray<Pick<ContatoVarrido, 'chave' | 'nome' | 'temConversa' | 'ultimaConversa'>>,
  fontes: FontesMemoriaCrm,
): Map<string, RegistroMemoriaCrm> {
  const mapa = new Map<string, RegistroMemoriaCrm>();
  const crm = fontes.crmDados;
  const indice = crm ? criarIndice(crm) : null;

  const envioPorChave = new Map<string, DataIso>();
  if (fontes.envios) {
    for (const e of fontes.envios) {
      const d = dataIsoDeIso(e.enviadoEm);
      if (!d) continue;
      const prev = envioPorChave.get(e.chave);
      if (!prev || d > prev) envioPorChave.set(e.chave, d);
    }
  }

  for (const c of contatos) {
    let melhor: RegistroMemoriaCrm | undefined;

    if (crm && indice) {
      const conv = crm.conversas[chaveDaConversa(c.nome)] ?? crm.conversas[c.chave];
      const dataConv = conv?.dataMsg && DATA_ISO_RE.test(conv.dataMsg) ? conv.dataMsg : conv?.rotuloData ? dataIsoDeEpoch(conv.vistaEm) : null;
      if (dataConv) {
        melhor = escolherMaisRecente(melhor, { data: dataConv, origem: 'crm_conversa', rotulo: 'conversa salva na barra' });
      }

      const tel = fontes.telefonePorChave?.get(c.chave);
      const contatoCrm = acharNoIndice(indice, { nome: c.nome, ...(tel ? { telefone: tel } : {}) });
      const dataCrm = dataIsoDeEpoch(contatoCrm?.ultimoContatoEm);
      if (dataCrm) {
        melhor = escolherMaisRecente(melhor, { data: dataCrm, origem: 'crm_contato', rotulo: 'último contato no CRM' });
      }
    }

    if (fontes.compras) {
      const tel = fontes.telefonePorChave?.get(c.chave);
      const telChave = chaveDoCasamento(tel);
      const compra = telChave ? fontes.compras.get(telChave) : undefined;
      const dataCompra = dataIsoDeIso(compra?.ultimaCompraEm);
      if (dataCompra) {
        melhor = escolherMaisRecente(melhor, { data: dataCompra, origem: 'crm_compra', rotulo: 'última compra no CRM' });
      }
    }

    const dataEnvio = envioPorChave.get(c.chave);
    if (dataEnvio) {
      melhor = escolherMaisRecente(melhor, { data: dataEnvio, origem: 'envio_equipe', rotulo: 'campanha anterior' });
    }

    if (melhor && (!c.temConversa || !c.ultimaConversa || melhor.data > c.ultimaConversa)) {
      mapa.set(c.chave, melhor);
    }
  }

  return mapa;
}

export interface ClassificacaoReativacao {
  categoria: CategoriaReativacao;
  nivelHistorico: NivelHistorico;
  motivo: string;
}

export interface OpcoesClassificacaoReativacao {
  memoriaCrmPorChave?: ReadonlyMap<string, RegistroMemoriaCrm>;
  comprovadoNuncaContatadoPorChave?: ReadonlySet<string>;
}

/**
 * Classifica cada contato já avaliado nas 7 categorias da Reativação 30d+:
 * - bloqueado_opt_out (Não enviar mais / pausa)
 * - interacao_recente (conversa recente, agendamento futuro ou campanha própria < 14d)
 * - elegivel_reativacao com nivelHistorico 'confirmado' (histórico WhatsApp) ou 'parcial' (via CRM/memória)
 * - historico_desconhecido (sem data no WhatsApp nem no CRM — nunca presume "nunca contatado")
 * - nunca_contatado (apenas quando há evidência explícita de cadastro sem abordagem prévia)
 */
export function classificarCategoriaReativacao(
  avaliado: ContatoAvaliado,
  opcoes: OpcoesClassificacaoReativacao = {},
): ClassificacaoReativacao {
  const { contato, decisao } = avaliado;
  const m = decisao.motivo;
  const memCrm = opcoes.memoriaCrmPorChave?.get(contato.chave);

  if (m.includes('Não enviar mais') || m.includes('Não é cliente') || m.includes('pausa de ')) {
    return { categoria: 'bloqueado_opt_out', nivelHistorico: contato.temConversa ? 'confirmado' : 'desconhecido', motivo: m };
  }

  if (
    m.startsWith('agendado para ') ||
    m.startsWith('recebeu campanha há ') ||
    m.startsWith('última conversa posterior a ') ||
    m.includes('o filtro pede ')
  ) {
    return {
      categoria: 'interacao_recente',
      nivelHistorico: contato.temConversa ? 'confirmado' : memCrm ? 'parcial' : 'desconhecido',
      motivo: m,
    };
  }

  if (decisao.situacao === 'incluido' || (decisao.situacao === 'revisar' && (contato.ultimaConversa != null || memCrm != null))) {
    const confirmado = contato.temConversa && contato.ultimaConversa != null && !saiuDoWhatsapp(contato);
    const nivelHistorico: NivelHistorico = confirmado ? 'confirmado' : memCrm || saiuDoWhatsapp(contato) ? 'parcial' : 'desconhecido';
    return { categoria: 'elegivel_reativacao', nivelHistorico, motivo: m };
  }

  if (m === 'sem conversa anterior' || m === 'sem conversa anterior (agenda)' || m.includes('sem data recente no WhatsApp')) {
    if (opcoes.comprovadoNuncaContatadoPorChave?.has(contato.chave)) {
      return { categoria: 'nunca_contatado', nivelHistorico: 'nunca_contatado', motivo: m };
    }
    return { categoria: 'historico_desconhecido', nivelHistorico: 'desconhecido', motivo: m };
  }

  return {
    categoria: 'historico_desconhecido',
    nivelHistorico: contato.temConversa ? 'confirmado' : memCrm ? 'parcial' : 'desconhecido',
    motivo: m,
  };
}

export interface Resumo7Categorias {
  elegiveisConfirmado: number;
  elegiveisParcial: number;
  historicoDesconhecido: number;
  nuncaContatado: number;
  interacaoRecente: number;
  bloqueadoOptOut: number;
  totalElegiveis: number;
}

export function resumirCategoriasReativacao(
  avaliados: ReadonlyArray<ContatoAvaliado>,
  opcoes: OpcoesClassificacaoReativacao = {},
): Resumo7Categorias {
  const resumo: Resumo7Categorias = {
    elegiveisConfirmado: 0,
    elegiveisParcial: 0,
    historicoDesconhecido: 0,
    nuncaContatado: 0,
    interacaoRecente: 0,
    bloqueadoOptOut: 0,
    totalElegiveis: 0,
  };

  for (const a of avaliados) {
    if (a.contato.pareceGrupo || a.contato.soNumero) continue;
    const c = classificarCategoriaReativacao(a, opcoes);
    if (c.categoria === 'bloqueado_opt_out') resumo.bloqueadoOptOut += 1;
    else if (c.categoria === 'interacao_recente') resumo.interacaoRecente += 1;
    else if (c.categoria === 'nunca_contatado') resumo.nuncaContatado += 1;
    else if (c.categoria === 'historico_desconhecido') resumo.historicoDesconhecido += 1;
    else if (c.categoria === 'elegivel_reativacao') {
      resumo.totalElegiveis += 1;
      if (c.nivelHistorico === 'confirmado') resumo.elegiveisConfirmado += 1;
      else resumo.elegiveisParcial += 1;
    }
  }
  return resumo;
}

export interface MetadadosExportacaoWhatsapp {
  primeiraData: DataIso | null;
  ultimaData: DataIso | null;
  totalMensagensDatadas: number;
  totalRemetentes: number;
}

const LINHA_EXPORT_BR_RE = /^\[?(\d{2})\/(\d{2})\/(\d{2,4}),?\s+\d{2}:\d{2}(?::\d{2})?\]?(?:\s+-\s+|\s+)([^:\r\n]+):/;

/**
 * Extrai EXCLUSIVAMENTE metadados comerciais (primeira data, última data e contagem) de um arquivo `.txt` exportado oficialmente
 * pelo usuário no WhatsApp (padrão pt-BR). Por minimização LGPD, nunca armazena o texto das mensagens nem números/nomes brutos.
 */
export function extrairMetadadosExportacaoWhatsapp(conteudo: string): MetadadosExportacaoWhatsapp {
  let primeiraData: DataIso | null = null;
  let ultimaData: DataIso | null = null;
  let totalMensagensDatadas = 0;
  const remetentes = new Set<string>();

  for (const linha of conteudo.split(/\r?\n/)) {
    const m = LINHA_EXPORT_BR_RE.exec(linha.trim());
    if (!m) continue;
    const [, dd, mm, aaRaw, remetente] = m;
    const ano = aaRaw.length === 2 ? `20${aaRaw}` : aaRaw;
    const iso = `${ano}-${mm}-${dd}`;
    const dia = Number(dd);
    const mes = Number(mm);
    if (mes < 1 || mes > 12 || dia < 1 || dia > 31) continue;
    totalMensagensDatadas += 1;
    remetentes.add(remetente.trim());
    if (!primeiraData || iso < primeiraData) primeiraData = iso;
    if (!ultimaData || iso > ultimaData) ultimaData = iso;
  }

  return {
    primeiraData,
    ultimaData,
    totalMensagensDatadas,
    totalRemetentes: remetentes.size,
  };
}
