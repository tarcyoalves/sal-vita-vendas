// 0.7.87: regras PURAS dos filtros da Prévia para a tela: o resumo de uma linha ("Filtros: CLIENTE · PR · conversa até 14/11 · sem campanha há 14 dias"),
// quantos filtros cada seção recolhível tem ativos (selo e abertura automática) e o "Limpar". Nada aqui decide quem entra na campanha: isso continua em
// shared/filtros*.ts. Sem React, sem DOM, sem chrome.

import { DIAS_SEM_REPETIR } from '../../shared/constantes';
import { formatarDataBr } from '../../shared/datas';
import { FASES, type Fase } from '../../shared/crm-tipos';
import { ROTULO_GRUPO_FILTRO, type ResultadoCampanha } from '../../shared/filtros-avancados';
import { lerRegiao } from '../../shared/regiao';
import { ESTADO_EXTRAS_VAZIO, type EstadoExtras } from '../FiltrosAvancados';

/** O que a pessoa escolheu nos controles da Prévia (os mesmos valores que o painel guarda em rotinas e preferências). */
export interface EstadoFiltrosPrevia {
  contem: string;
  naoContem: string;
  palavraInteira: boolean;
  regiao: string;
  regiaoMostrarIncertos: boolean;
  /** AAAA-MM-DD ou ''. "Última conversa até o dia (inclusive)". */
  antesDe: string;
  /** AAAA-MM-DD ou ''. "Última conversa a partir de (inclusive)". */
  depoisDe: string;
  /** Excluir quem recebeu campanha há menos de N dias (mínimo DIAS_SEM_REPETIR). */
  dias: number;
  incluirSemConversa: boolean;
  soMinha: boolean;
  aguardandoResposta: boolean;
  tagsSelecionadas: string[];
  fasesSelecionadas: Fase[];
  extras: EstadoExtras;
}

export type IdSecao = 'nome' | 'tags' | 'fase' | 'campanhas' | 'avancado';
export const SECOES: ReadonlyArray<{ id: IdSecao; titulo: string }> = [
  { id: 'nome', titulo: 'Mais filtros de nome' },
  { id: 'tags', titulo: 'Tags e etiquetas' },
  { id: 'fase', titulo: 'Fase e funil' },
  { id: 'campanhas', titulo: 'Campanhas anteriores' },
  { id: 'avancado', titulo: 'Avançado' },
];

/** Atalhos do período da última conversa ("sem conversa há 21 dias ou mais"). */
export const ATALHOS_DIAS_SEM_CONVERSA: readonly number[] = [21, 45, 60, 90];

const RESULTADO_CURTO: Record<ResultadoCampanha, string> = { 'nao-respondeu': 'não respondeu', respondeu: 'respondeu', recebeu: 'recebeu' };

const vazio = (t: string): boolean => t.trim() === '';
const dm = (iso: string): string => formatarDataBr(iso).slice(0, 5);

/** Os filtros de cada seção que estão ativos, em palavras curtas (o tamanho da lista é o número do selo). Os campos do topo não entram aqui. */
export function ativosPorSecao(e: EstadoFiltrosPrevia): Record<IdSecao, string[]> {
  const x = e.extras;
  const nome: string[] = [];
  if (!vazio(e.naoContem)) nome.push(`nome sem "${e.naoContem.trim()}"`);

  const tags: string[] = [];
  if (e.tagsSelecionadas.length > 0) tags.push(`${x.tagsModo === 'todas' ? 'com todas as tags' : 'com a tag'}: ${e.tagsSelecionadas.join(', ')}`);
  if (x.tagsExcluir.length > 0) tags.push(`sem a tag: ${x.tagsExcluir.join(', ')}`);

  const fase: string[] = [];
  if (e.fasesSelecionadas.length > 0) fase.push(`fase: ${e.fasesSelecionadas.map((f) => FASES.find((y) => y.id === f)?.rotulo ?? f).join(', ')}`);
  if (e.aguardandoResposta) fase.push('aguardando resposta');
  if (x.grupos.length > 0) fase.push(`grupo: ${x.grupos.map((g) => ROTULO_GRUPO_FILTRO[g]).join(', ')}`);

  const campanhas: string[] = [];
  if (e.dias !== DIAS_SEM_REPETIR) campanhas.push(`sem campanha há ${e.dias} dias`);
  if (x.campanhaId !== '') campanhas.push(`campanha anterior: ${RESULTADO_CURTO[x.campanhaResultado]}`);

  const avancado: string[] = [];
  if (e.incluirSemConversa) avancado.push('com contatos da agenda');
  if (x.compraTipo === 'mais-de') avancado.push(`comprou há mais de ${x.compraDias} dias`);
  else if (x.compraTipo === 'nos-ultimos') avancado.push(`comprou nos últimos ${x.compraDias} dias`);
  else if (x.compraTipo === 'nunca') avancado.push('nunca comprou');
  if (x.saiu === 'so') avancado.push('só quem saiu do WhatsApp Web');
  else if (x.saiu === 'esconder') avancado.push('sem quem saiu do WhatsApp Web');
  const de = x.diasDe.trim();
  const ate = x.diasAte.trim();
  if (de !== '' && ate !== '') avancado.push(`sem conversa entre ${de} e ${ate} dias`);
  else if (de !== '') avancado.push(`sem conversa há ${de} dias ou mais`);
  else if (ate !== '') avancado.push(`sem conversa há até ${ate} dias`);

  return { nome, tags, fase, campanhas, avancado };
}

export function contarPorSecao(e: EstadoFiltrosPrevia): Record<IdSecao, number> {
  const a = ativosPorSecao(e);
  return { nome: a.nome.length, tags: a.tags.length, fase: a.fase.length, campanhas: a.campanhas.length, avancado: a.avancado.length };
}

/**
 * Os itens do resumo de uma linha: primeiro os do topo (nome, região, período da última conversa), depois o prazo sem campanha (que sempre vale: o padrão é
 * 14 dias) e os das seções recolhíveis.
 */
export function itensDoResumo(e: EstadoFiltrosPrevia): string[] {
  const itens: string[] = [];
  if (!vazio(e.contem)) itens.push(e.contem.trim());
  const reg = lerRegiao(e.regiao);
  const regiao = [...reg.ufs, ...reg.ddds];
  if (regiao.length > 0) itens.push(regiao.join(', '));
  if (e.antesDe) itens.push(`conversa até ${dm(e.antesDe)}`);
  if (e.depoisDe) itens.push(`conversa desde ${dm(e.depoisDe)}`);
  const s = ativosPorSecao(e);
  itens.push(...s.nome, ...s.tags, ...s.fase);
  itens.push(`sem campanha há ${e.dias} dias`);
  itens.push(...s.campanhas.filter((t) => !t.startsWith('sem campanha há')), ...s.avancado);
  return itens;
}

export function textoDoResumo(e: EstadoFiltrosPrevia): string {
  return `Filtros: ${itensDoResumo(e).join(' · ')}`;
}

/** Há algo além do padrão para limpar? ("Só conversa minha" e "Palavra inteira" são regras guardadas à parte e não entram: o Limpar não mexe nelas.) */
export function haFiltroParaLimpar(e: EstadoFiltrosPrevia): boolean {
  const topo = !vazio(e.contem) || !vazio(e.regiao) || e.antesDe !== '' || e.depoisDe !== '';
  const c = contarPorSecao(e);
  return topo || c.nome + c.tags + c.fase + c.campanhas + c.avancado > 0;
}

/** O "Limpar": volta tudo ao padrão, menos "Só conversa minha" e "Palavra inteira" (regras de segurança/estilo que a pessoa guarda à parte). */
export function filtrosLimpos(e: EstadoFiltrosPrevia): EstadoFiltrosPrevia {
  return {
    ...e,
    contem: '',
    naoContem: '',
    regiao: '',
    regiaoMostrarIncertos: false,
    antesDe: '',
    depoisDe: '',
    dias: DIAS_SEM_REPETIR,
    incluirSemConversa: false,
    aguardandoResposta: false,
    tagsSelecionadas: [],
    fasesSelecionadas: [],
    extras: { ...ESTADO_EXTRAS_VAZIO },
  };
}
