// Rotinas de campanha (playbooks de vendas com 1 clique).
// Tipos e rotinas padrão prontas (reativação 30d+, cobrança de orçamento sem resposta, pós-venda).
// Quem persiste as preferências de rotinas customizadas é src/sidepanel/preferencias.ts.

import type { Fase } from './crm-tipos';
import { CAMPANHA_ULTIMA, lerExtras, temExtras, type FiltrosExtras } from './filtros-avancados';
import { novoId } from './id';

export interface Rotina {
  id: string;
  nome: string;
  descricao: string;
  icone: string;
  padrao?: boolean;
  // Critérios de filtro
  diasSemContato?: number;
  fases?: Fase[];
  tags?: string[];
  aguardandoResposta?: boolean;
  /**
   * 0.7.78: filtros novos (tags com modo, última compra, grupo da Triagem, campanha anterior, faixa de dias). Opcional: rotina salva antes
   * não tem. Rotina COM estes filtros só carrega os filtros e o texto: quem gera a prévia é o atendente (pode precisar consultar o CRM).
   */
  extras?: FiltrosExtras;
  /** Modelo de exemplo (0.7.78): vem pronto, abre os filtros e o texto e NUNCA gera prévia nem envia nada sozinho. */
  exemplo?: boolean;
  // Textos
  textoBase: string;
  variacoes: string[];
}

/** 0.7.97: a rotina guarda o NOME do ícone desenhado. Rotina salva antes guarda um emoji: ele é traduzido na hora de desenhar. */
export const ICONES_DE_ROTINA = ['raio', 'ciclo', 'ampulheta', 'caixa', 'conversa', 'alvo', 'dinheiro', 'estrela'] as const;
export type IdIcone = (typeof ICONES_DE_ROTINA)[number];
const EMOJI_ANTIGO: Record<string, IdIcone> = { '\u{26A1}': 'raio', '\u{1F504}': 'ciclo', '\u{23F3}': 'ampulheta', '\u{1F4E6}': 'caixa', '\u{1F4AC}': 'conversa', '\u{1F3AF}': 'alvo', '\u{1F4B0}': 'dinheiro', '\u{2B50}': 'estrela' };

/** '' = sem ícone (modelos de exemplo); o que não se reconhece vira o raio. */
export function idDoIcone(icone: string | undefined): IdIcone | null {
  if (!icone) return null;
  if ((ICONES_DE_ROTINA as readonly string[]).includes(icone)) return icone as IdIcone;
  return EMOJI_ANTIGO[icone.replace(/\u{FE0F}/gu, '')] ?? 'raio';
}

export const ROTINAS_PADRAO: Rotina[] = [
  {
    id: 'reativacao-30d',
    nome: 'Reativação 30d+',
    descricao: 'Clientes sem conversa há mais de 30 dias',
    icone: 'ciclo',
    padrao: true,
    diasSemContato: 30,
    textoBase: 'Boa tarde, {primeiro_nome}, tudo bem? Como estão de sal por aí para este mês?',
    variacoes: [
      'Olá, {primeiro_nome}, tudo bem por aí? Como está o estoque de sal de vocês?',
      'Boa tarde, {primeiro_nome}! Passando para saber como vocês estão e se vão precisar repor sal esses dias.',
    ],
  },
  {
    id: 'cobrar-orcamento',
    nome: 'Cobrar Orçamento',
    descricao: 'Cotação enviada sem resposta há 2+ dias',
    icone: 'ampulheta',
    padrao: true,
    fases: ['orcamento'],
    aguardandoResposta: true,
    diasSemContato: 2,
    textoBase: 'Oi, {primeiro_nome}, tudo bem? Conseguiu dar uma olhada na cotação que te passei? Ficou alguma dúvida ou quer que ajuste algo?',
    variacoes: [
      'Olá, {primeiro_nome}, boa tarde! Vi que te passei os valores outro dia. Teve chance de avaliar? Qualquer dúvida estou por aqui!',
      'Oi, {primeiro_nome}, tudo certo? Passando para saber se você conseguiu ver o orçamento que te enviei. Posso te ajudar em algo?',
    ],
  },
  {
    id: 'pos-venda-15d',
    nome: 'Pós-Venda 15d',
    descricao: 'Clientes com pedido fechado há 15+ dias',
    icone: 'caixa',
    padrao: true,
    fases: ['fechado'],
    diasSemContato: 15,
    textoBase: 'Oi, {primeiro_nome}, tudo bem? Passando para saber se o pedido de sal chegou certinho e se está tudo bem por aí!',
    variacoes: [
      'Olá, {primeiro_nome}, boa tarde! Deu tudo certo com a entrega do sal? Qualquer coisa que precisar estamos à disposição!',
    ],
  },
];

/**
 * Modelos de exemplo (0.7.78). Nascem prontos mas NÃO fazem nada sozinhos: ao clicar, só carregam os filtros e o texto; o atendente confere,
 * ajusta e gera a prévia. Nenhum envia mensagem. Nome da tag "Cliente perdido" e a campanha "última com envios" são escolhas do modelo:
 * o atendente pode trocar nos filtros.
 */
export const ROTINAS_EXEMPLO: Rotina[] = [
  {
    id: 'exemplo-reposicao-45d',
    nome: 'Reposição: sem comprar há 45+ dias',
    descricao: 'Clientes do CRM cuja última compra foi há mais de 45 dias (precisa de login no CRM)',
    icone: '',
    padrao: true,
    exemplo: true,
    extras: { ultimaCompra: { tipo: 'mais-de', dias: 45 } },
    textoBase: 'Oi, {primeiro_nome}, tudo bem? Já faz um tempo desde o seu último pedido de sal. Como está o estoque por aí? Posso passar os valores de hoje.',
    variacoes: ['Olá, {primeiro_nome}, boa tarde! Passando para saber se já está na hora de repor o sal. Qualquer coisa, é só me chamar.'],
  },
  {
    id: 'exemplo-sumidos-sem-perdidos',
    nome: 'Sumidos sem os perdidos',
    descricao: 'Grupo Sumido da Triagem, deixando de fora quem tem a tag "Cliente perdido"',
    icone: '',
    padrao: true,
    exemplo: true,
    extras: { gruposTriagem: ['sumido'], tagsExcluir: ['Cliente perdido'] },
    textoBase: 'Oi, {primeiro_nome}, tudo bem? Faz um tempo que não conversamos. Como estão por aí? Se precisar de sal, é só falar.',
    variacoes: [],
  },
  {
    id: 'exemplo-segundo-toque',
    nome: 'Segundo toque: não responderam à última campanha',
    descricao: 'Quem recebeu a última campanha e a extensão observou sem resposta',
    icone: '',
    padrao: true,
    exemplo: true,
    extras: { campanhaAnterior: { campanhaId: CAMPANHA_ULTIMA, resultado: 'nao-respondeu' } },
    textoBase: 'Oi, {primeiro_nome}, tudo bem? Te mandei uma mensagem outro dia e não sei se chegou a ver. Posso te ajudar com sal por aí?',
    variacoes: [],
  },
  {
    id: 'exemplo-negociacao-parada',
    nome: 'Negociação parada',
    descricao: 'Grupo Negociação parada da Triagem (orçamento ou negociação sem andamento)',
    icone: '',
    padrao: true,
    exemplo: true,
    extras: { gruposTriagem: ['parada'] },
    textoBase: 'Oi, {primeiro_nome}, tudo bem? Voltando à nossa conversa sobre o sal: ficou alguma dúvida ou quer que eu ajuste algo na proposta?',
    variacoes: [],
  },
];

export function mesclarComPadrao(salvas: Rotina[]): Rotina[] {
  if (!Array.isArray(salvas) || salvas.length === 0) return [...ROTINAS_PADRAO, ...ROTINAS_EXEMPLO];
  // Rotina salva com `extras` de formato estranho (edição à mão, versão futura) perde só os extras, nunca a rotina.
  const limpas = salvas.map((r) => (r && typeof r === 'object' && 'extras' in r ? { ...r, extras: lerExtras((r as Rotina).extras) } : r)).map((r) => (r.extras && !temExtras(r.extras) ? { ...r, extras: undefined } : r));
  const idsCustom = new Set(limpas.map((r) => r.id));
  const padroesFaltando = [...ROTINAS_PADRAO, ...ROTINAS_EXEMPLO].filter((p) => !idsCustom.has(p.id));
  return [...limpas, ...padroesFaltando];
}

export function novaRotina(dados: Omit<Rotina, 'id' | 'padrao'>): Rotina {
  return {
    ...dados,
    id: `rotina-${novoId()}`,
    padrao: false,
  };
}
