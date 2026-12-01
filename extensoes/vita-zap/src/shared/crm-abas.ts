// Abas da barra superior: fixas (Todas, Não lidas, Aguardando, Precisa), de funil (uma por fase) e as
// personalizadas do usuário. Regras puras: sem DOM, sem storage.

import { contar, contatoTemAlgum, type FiltroLista } from './crm-regras';
import { FASES, type AbaId, type AbaPersonalizada, type ConfigCrm, type Contato, type Conversa } from './crm-tipos';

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
  { id: 'aguardando', rotulo: 'Aguardando resposta', tipo: 'fixa', dica: 'Você falou por último' },
  { id: 'precisa', rotulo: 'Precisa de resposta', tipo: 'fixa', dica: 'O cliente falou por último (sem grupos nem arquivadas)' },
];

/** Leads com a etiqueta "Acompanhar" do CRM: filtra a lista do WhatsApp pelas conversas desses leads. Só existe com login no CRM. */
export const ABA_ACOMPANHAR: DefAba = { id: 'acompanhar', rotulo: 'Acompanhar', tipo: 'fixa', dica: 'Clientes prestes a fechar que você marcou para não esquecer, até o fechamento' };

export const idDaFase = (fase: string): string => `fase:${fase}`;
export const idDaPersonalizada = (id: string): string => `p:${id}`;

export const ABAS_DE_FUNIL: ReadonlyArray<DefAba> = FASES.map((f) => ({ id: idDaFase(f.id), rotulo: f.rotulo, tipo: 'funil' as const, cor: f.cor, dica: `Conversas na fase ${f.rotulo}` }));

/** Todas as abas que existem (as escondidas também), na ordem em que aparecem. */
export function todasAsAbas(config: ConfigCrm): DefAba[] {
  const proprias = (config.abasPersonalizadas ?? []).map<DefAba>((a) => ({ id: idDaPersonalizada(a.id), rotulo: a.nome, tipo: 'personalizada' }));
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

/** Quantas conversas há em cada aba (arquivadas nunca contam; grupos só se não estiverem ocultos). */
export function contarAbas(conversas: Conversa[], contatoDe: (c: Conversa) => Contato | undefined, config: ConfigCrm): Record<string, number> {
  const base = config.ocultarGrupos ? conversas.filter((c) => !c.grupo) : conversas;
  const c = contar(base, contatoDe);
  const r: Record<string, number> = { todas: c.todas, naoLidas: c.naoLidas, precisa: c.precisa, aguardando: c.aguardando };
  for (const aba of todasAsAbas(config)) {
    const itens = aba.tipo === 'fixa' ? null : itensDaAba(config, aba.id);
    if (!itens) continue;
    r[aba.id] = base.filter((x) => !x.arquivada && contatoTemAlgum(contatoDe(x), itens)).length;
  }
  return r;
}

/** Ponto verde: a aba tem mais conversas do que na última vez que o usuário olhou (base). */
export function temNovidade(contagem: number, base: number | undefined): boolean {
  return base != null && contagem > base;
}
