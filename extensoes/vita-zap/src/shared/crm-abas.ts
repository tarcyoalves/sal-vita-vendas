// Abas da barra superior: fixas (Todas, Não lidas, Aguardando, Precisa), de funil (uma por fase) e as
// personalizadas do usuário. Regras puras: sem DOM, sem storage.

import { contar, contatoTemAlgum, type FiltroLista } from './crm-regras';
import { normalizarTexto } from './nomes';
import { FASES, type AbaId, type AbaPersonalizada, type ConfigCrm, type Contato, type Conversa, type Fase } from './crm-tipos';

export interface DefAba {
  id: string;
  rotulo: string;
  tipo: 'fixa' | 'funil' | 'personalizada';
  /** Cor da fase (só no funil). */
  cor?: string;
  dica?: string;
}

/** Ordem da barra superior. */
export const ABAS_FIXAS: ReadonlyArray<DefAba> = [
  { id: 'todas', rotulo: 'Todas', tipo: 'fixa' },
  { id: 'naoLidas', rotulo: 'Não lidas', tipo: 'fixa' },
  { id: 'aguardando', rotulo: 'Esperando o cliente', tipo: 'fixa', dica: 'Você falou por último' },
  { id: 'precisa', rotulo: 'Cliente esperando você', tipo: 'fixa', dica: 'O cliente falou por último (sem grupos nem arquivadas)' },
];

/** Leads com a etiqueta "Acompanhar" do CRM: filtra a lista do WhatsApp pelas conversas desses leads. Só existe com login no CRM. */
export const ABA_ACOMPANHAR: DefAba = { id: 'acompanhar', rotulo: 'Acompanhar', tipo: 'fixa', dica: 'Clientes prestes a fechar que você marcou para não esquecer, até o fechamento' };

export const idDaFase = (fase: string): string => `fase:${fase}`;
export const idDaPersonalizada = (id: string): string => `p:${id}`;

export const ABAS_DE_FUNIL: ReadonlyArray<DefAba> = FASES.map((f) => ({ id: idDaFase(f.id), rotulo: f.rotulo, tipo: 'funil' as const, cor: f.cor, dica: `Conversas na fase ${f.rotulo}` }));

/** Todas as abas que existem (as escondidas também), na ordem em que aparecem. */
export function todasAsAbas(config: ConfigCrm): DefAba[] {
  const proprias = (config.abasPersonalizadas ?? []).map<DefAba>((a) => ({ id: idDaPersonalizada(a.id), rotulo: a.nome, tipo: 'personalizada', ...(a.cor ? { cor: a.cor } : {}) }));
  return [...ABAS_FIXAS, ABA_ACOMPANHAR, ...ABAS_DE_FUNIL, ...proprias];
}

/** Aba de funil que aparece sempre, mesmo sem conversas (é a que o dono usa para ver quem está negociando). */
export const FASE_SEMPRE_VISIVEL = idDaFase('negociando');

/**
 * A aba aparece na barra? "Todas" nunca some. Uma aba que o usuário escondeu fica escondida. Sem `contagens` todas as
 * demais aparecem. Com `contagens`, as abas de funil seguem o padrão (0.7.70): "Negociando" sempre; as outras fases só
 * com conversas — a não ser que o usuário as tenha ligado de propósito (`abasMostradas`) ou que sejam a aba ativa.
 */
export function abaVisivel(config: ConfigCrm, aba: DefAba, contagens?: Readonly<Record<string, number>>): boolean {
  if (aba.id === 'todas') return true;
  if ((config.abasOcultas ?? []).includes(aba.id)) return false;
  if (aba.tipo !== 'funil' || !contagens) return true;
  return aba.id === FASE_SEMPRE_VISIVEL || (contagens[aba.id] ?? 0) > 0 || (config.abasMostradas ?? []).includes(aba.id) || config.aba === aba.id;
}

export function abasVisiveis(config: ConfigCrm, comAcompanhar = true, contagens?: Readonly<Record<string, number>>): DefAba[] {
  return todasAsAbas(config).filter((a) => (comAcompanhar || a.id !== ABA_ACOMPANHAR.id) && abaVisivel(config, a, contagens));
}

export function personalizadaDaAba(config: ConfigCrm, id: string): AbaPersonalizada | undefined {
  return id.startsWith('p:') ? (config.abasPersonalizadas ?? []).find((a) => idDaPersonalizada(a.id) === id) : undefined;
}

/** Ids de etiqueta e "fase:<id>" que definem uma aba de funil/personalizada; null = aba fixa (ou que não existe mais). */
export function itensDaAba(config: ConfigCrm, id: string): string[] | null {
  if (id.startsWith('fase:')) return FASES.some((f) => idDaFase(f.id) === id) ? [id] : null;
  const p = personalizadaDaAba(config, id);
  return p ? [...p.etiquetas, ...p.fases.map(idDaFase)] : null;
}

/** A aba ativa de verdade: uma aba apagada ou escondida volta para "Todas". `soFixas` = layout antigo, que só tem as 4 abas fixas. */
export function abaEfetiva(config: ConfigCrm, soFixas = false, comAcompanhar = true, contagens?: Readonly<Record<string, number>>): string {
  const id = config.aba;
  const visiveis = soFixas ? ABAS_FIXAS : abasVisiveis(config, comAcompanhar, contagens);
  return visiveis.some((a) => a.id === id) ? id : 'todas';
}

/** Filtro das linhas da lista para a configuração atual (aba ativa + chip de etiquetas + ocultar grupos). */
export function filtroDaConfig(config: ConfigCrm, soFixas = false, acompanhar: ReadonlySet<string> | null = new Set()): FiltroLista {
  const id = abaEfetiva(config, soFixas, acompanhar !== null);
  const itens = itensDaAba(config, id);
  const fixa: AbaId = id === 'naoLidas' || id === 'precisa' || id === 'aguardando' || id === 'acompanhar' ? id : 'todas';
  return {
    aba: fixa,
    diasSemResposta: config.diasSemResposta,
    etiquetas: config.filtroEtiquetas,
    ...(itens ? { abaFiltro: itens } : {}),
    ...(fixa === 'acompanhar' && acompanhar ? { acompanhar } : {}),
    ...(config.ocultarGrupos ? { ocultarGrupos: true } : {}),
  };
}

/** O filtro esconde alguma linha? (Com "Todas" sem etiquetas nem ocultar grupos, a lista fica como o WhatsApp mostra.) */
export function filtroLigado(f: FiltroLista): boolean {
  return f.aba !== 'todas' || f.etiquetas.length > 0 || f.abaFiltro != null || f.ocultarGrupos === true;
}

/** Um item de aba de funil/personalizada: uma conversa lida (com o contato dela) ou um contato anotado que a extensão nunca viu na lista. */
export interface EntradaAba {
  /** Chave estável: a da conversa, ou "contato:<id>" para o contato sem conversa. */
  chave: string;
  conversa?: Conversa;
  contato: Contato;
}

/**
 * Seleção ÚNICA dos itens de uma aba de funil ou personalizada (0.7.79). O contador da barra e a lista própria da extensão usam esta
 * função: por isso os dois batem. Entram (1) as conversas lidas cujo contato tem a fase/etiqueta (arquivadas nunca; grupos só se não
 * estiverem ocultos) e (2) os contatos com a fase/etiqueta que NÃO têm conversa nenhuma guardada: marcados pelo painel Cliente a
 * partir de um resultado de busca, ainda não lidos na lista. Aba fixa (ou que não existe mais): vazio.
 */
export function selecionarDaAba(conversas: Conversa[], contatoDe: (c: Conversa) => Contato | undefined, config: ConfigCrm, id: string, contatos: readonly Contato[] = []): EntradaAba[] {
  const itens = itensDaAba(config, id);
  if (!itens) return [];
  const saida: EntradaAba[] = [];
  const comConversa = new Set<string>();
  for (const x of conversas) {
    const c = contatoDe(x);
    if (c) comConversa.add(c.id);
    if (x.arquivada || (config.ocultarGrupos && x.grupo) || !c || !contatoTemAlgum(c, itens)) continue;
    saida.push({ chave: x.chave, conversa: x, contato: c });
  }
  for (const c of contatos) if (!comConversa.has(c.id) && contatoTemAlgum(c, itens)) saida.push({ chave: `contato:${c.id}`, contato: c });
  return saida;
}

/** Quantas conversas há em cada aba (arquivadas nunca contam; grupos só se não estiverem ocultos). `contatos`: os contatos anotados (entram os que ainda não têm conversa). */
export function contarAbas(conversas: Conversa[], contatoDe: (c: Conversa) => Contato | undefined, config: ConfigCrm, contatos: readonly Contato[] = []): Record<string, number> {
  const base = config.ocultarGrupos ? conversas.filter((c) => !c.grupo) : conversas;
  const c = contar(base, contatoDe);
  const r: Record<string, number> = { todas: c.todas, naoLidas: c.naoLidas, precisa: c.precisa, aguardando: c.aguardando };
  for (const aba of todasAsAbas(config)) {
    if (aba.tipo === 'fixa') continue;
    if (!itensDaAba(config, aba.id)) continue;
    r[aba.id] = selecionarDaAba(conversas, contatoDe, config, aba.id, contatos).length;
  }
  return r;
}

/**
 * A lista de conversas deve ser a LISTA PRÓPRIA da extensão (sobreposta à do WhatsApp)? Sim quando o filtro depende de dados da extensão
 * (fase, etiqueta, lead acompanhado), porque a lista do WhatsApp é virtualizada e só tem renderizadas algumas conversas: filtrar
 * escondendo linhas dela nunca mostraria as que estão fora da janela. Abas que só olham o estado da lista (Todas, Não lidas, Aguardando,
 * Precisa) continuam filtrando a lista nativa, a não ser que o chip "Etiquetas" esteja ligado.
 */
export function usaListaPropria(config: ConfigCrm, abaAtiva: string): boolean {
  return abaAtiva === 'acompanhar' || abaAtiva.startsWith('fase:') || abaAtiva.startsWith('p:') || config.filtroEtiquetas.length > 0;
}

/** Ponto verde: a aba tem mais conversas do que na última vez que o usuário olhou (base). */
export function temNovidade(contagem: number, base: number | undefined): boolean {
  return base != null && contagem > base;
}

// ── Criar e EDITAR aba personalizada (0.7.80) ────────────────────────────────

export const LIMITE_ABAS_PERSONALIZADAS = 30;

export interface DadosAba {
  nome: string;
  etiquetas: string[];
  fases: Fase[];
  /** #RRGGBB, ou null/ausente = sem cor. */
  cor?: string | null;
}

/** Erro em português se os dados da aba não servem; null se estão bons. `ignorarId` = a própria aba que está sendo editada (pode manter o nome). */
export function validarAba(config: ConfigCrm, d: DadosAba, ignorarId?: string): string | null {
  const nome = d.nome.trim();
  const proprias = config.abasPersonalizadas ?? [];
  if (!nome) return 'Dê um nome à aba.';
  if (d.etiquetas.length + d.fases.length === 0) return 'Marque ao menos uma etiqueta ou fase.';
  if (ignorarId == null && proprias.length >= LIMITE_ABAS_PERSONALIZADAS) return `Limite de ${LIMITE_ABAS_PERSONALIZADAS} abas personalizadas.`;
  const propriaId = ignorarId != null ? idDaPersonalizada(ignorarId) : null;
  if (todasAsAbas(config).some((x) => x.id !== propriaId && normalizarTexto(x.rotulo) === normalizarTexto(nome))) return 'Já existe uma aba com esse nome.';
  return null;
}

const corDaAba = (c: string | null | undefined): { cor?: string } => (c && /^#[0-9a-f]{6}$/i.test(c) ? { cor: c } : {});

/** Troca nome, etiquetas, fases e cor de uma aba; a posição e o id ficam. */
export function editarAba(abas: ReadonlyArray<AbaPersonalizada>, id: string, d: DadosAba): AbaPersonalizada[] {
  return abas.map((a) => (a.id === id ? { id: a.id, nome: d.nome.trim(), etiquetas: [...d.etiquetas], fases: [...d.fases], ...corDaAba(d.cor) } : a));
}

/** Sobe (-1) ou desce (+1) a aba na ordem da barra. Nas pontas não faz nada. */
export function moverAba(abas: ReadonlyArray<AbaPersonalizada>, id: string, delta: -1 | 1): AbaPersonalizada[] {
  const i = abas.findIndex((a) => a.id === id);
  const j = i + delta;
  if (i < 0 || j < 0 || j >= abas.length) return [...abas];
  const copia = [...abas];
  [copia[i], copia[j]] = [copia[j]!, copia[i]!];
  return copia;
}

export const novaAba = (id: string, d: DadosAba): AbaPersonalizada => ({ id, nome: d.nome.trim(), etiquetas: [...d.etiquetas], fases: [...d.fases], ...corDaAba(d.cor) });
