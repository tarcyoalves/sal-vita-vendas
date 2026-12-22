// Tipos e constantes do CRM dentro do WhatsApp Web. Tudo local (chrome.storage.local), sem servidor.

import type { ConfigSugestoes } from './sugestoes';

export type Fase = 'novo' | 'orcamento' | 'negociando' | 'fechado' | 'perdido';

export const FASES: ReadonlyArray<{ id: Fase; rotulo: string; cor: string }> = [
  { id: 'novo', rotulo: 'Novo', cor: '#0288d1' },
  { id: 'orcamento', rotulo: 'Orçamento', cor: '#c77800' },
  { id: 'negociando', rotulo: 'Negociando', cor: '#8e24aa' },
  { id: 'fechado', rotulo: 'Fechado', cor: '#2e7d32' },
  { id: 'perdido', rotulo: 'Perdido', cor: '#c62828' },
];

export function rotuloDaFase(f: Fase | undefined): string {
  return FASES.find((x) => x.id === f)?.rotulo ?? '';
}

export function corDaFase(f: Fase | undefined): string {
  return FASES.find((x) => x.id === f)?.cor ?? '#667781';
}

export function ehFase(v: unknown): v is Fase {
  return typeof v === 'string' && FASES.some((f) => f.id === v);
}

/** Paleta de etiquetas (todas legíveis com texto branco). */
export const CORES_ETIQUETA = ['#00a884', '#0288d1', '#8e24aa', '#d84315', '#c62828', '#c77800', '#455a64', '#ad1457'] as const;

export type AbaId = 'todas' | 'naoLidas' | 'precisa' | 'aguardando' | 'acompanhar';

export const ABAS: ReadonlyArray<{ id: AbaId; rotulo: string }> = [
  { id: 'todas', rotulo: 'Todas' },
  { id: 'naoLidas', rotulo: 'Não lidas' },
  { id: 'precisa', rotulo: 'Cliente esperando você' },
  { id: 'aguardando', rotulo: 'Esperando o cliente' },
];

/** Opções do filtro "sem resposta há X dias" na aba Aguardando resposta. */
export const OPCOES_DIAS = [1, 3, 7, 15] as const;

export interface Nota {
  id: string;
  texto: string;
  criadaEm: number;
  editadaEm?: number;
  /** 0.7.80: quem escreveu, quando a nota veio do CRM (escrita pelo admin na Carteira). Nota feita aqui não tem autor. */
  autor?: string;
}

/** Como se refere a um contato: o id interno, se já se sabe, ou o que o WhatsApp mostra (nome e/ou telefone). */
export interface RefContato {
  contatoId?: string;
  nome: string;
  /** Qualquer formato; o repositório normaliza (dígitos com DDI 55). */
  telefone?: string | null;
}

/** Quem acompanha o contato no funil do CRM (0.7.72). `meu` = é o usuário logado; `userId` null = o servidor não informou. */
export interface ResponsavelFunil {
  userId: number | null;
  nome: string | null;
  meu: boolean;
}

/**
 * Mudança de fase ainda não confirmada pelo CRM (0.7.72). Só existe em contato que o CRM já conhece (`responsavel`):
 * contato com fase e sem `responsavel` ainda não subiu e vai no próximo envio sem precisar de marca.
 * `antes` = o último estado confirmado (para reverter se o CRM recusar); `fase`/`faseDesde` = o que deve ir ao CRM.
 */
export interface PendenciaFunil {
  fase: Fase | null;
  faseDesde?: string;
  antes: { fase?: Fase; faseDesde?: string; convertidoEm?: number };
  desde: number;
}

/** O CRM recusou a marcação deste contato (ex.: "já é acompanhado por Fulano"). Some na próxima mudança de fase. */
export interface RecusaFunil {
  motivo: string;
  em: number;
}

/** 0.7.80: o que a Carteira do CRM já confirmou deste contato (a última foto aceita). O que está pendente é a diferença entre isto e o contato de agora. */
export interface FotoCarteira {
  /** Ids (no CRM) das etiquetas de cliente do contato. Ordenados. */
  etiquetas: number[];
  /** Nota (id estável) → texto que o CRM tem. */
  notas: Record<string, string>;
  taskId: number | null;
  telefone: string | null;
}

/**
 * 0.7.80: o CRM recusou (ou ignorou) o que foi enviado. `ass` identifica o que foi enviado: com a mesma assinatura não se tenta de novo.
 * `bloqueia`: "já é acompanhado por X" não se insiste até o CRM mostrar que o contato passou a ser seu.
 */
export interface RecusaCarteira {
  codigo: string;
  motivo: string;
  em: number;
  ass: string;
  bloqueia: boolean;
}

export interface CarteiraContato {
  enviado?: FotoCarteira;
  recusa?: RecusaCarteira;
}

/** 'lead' (0.7.83): o telefone veio do lead do CRM que o contato já tem vinculado (vínculo confirmado ou inequívoco). */
export type OrigemTelefone = 'manual' | 'automatico' | 'lead';

export interface Contato {
  /** Id interno, opaco e imutável. NÃO é o nome nem o telefone: ambos podem mudar ou ser vinculados depois. */
  id: string;
  /** Nome exibido no WhatsApp. */
  nome: string;
  /** Só dígitos, com DDI 55 (ver telefone.ts). Pode faltar: contato salvo só com nome. */
  telefone?: string;
  /** 0.7.80: como o telefone foi guardado: digitado/vinculado pelo usuário ('manual') ou lido do WhatsApp ('automatico'). Ausente: antes da 0.7.80. */
  telefoneOrigem?: OrigemTelefone;
  /** 0.7.80: Carteira do CRM (ver FotoCarteira). */
  carteira?: CarteiraContato;
  /** Nomes (normalizados) pelos quais este contato já foi visto na lista. */
  aliases: string[];
  fase?: Fase;
  /** Quando o contato entrou na fase atual (ISO). Opcional: contatos de antes da 0.7.70 não têm. */
  faseDesde?: string;
  /** Quem acompanha no funil do CRM (0.7.72). Ausente: o CRM ainda não conhece este contato. */
  responsavel?: ResponsavelFunil;
  pendenteFunil?: PendenciaFunil;
  recusaFunil?: RecusaFunil;
  /** Ids de Etiqueta. */
  etiquetas: string[];
  /** Etiquetas que ainda não chegaram ao lead do CRM (0.7.76). Ausente = nada pendente. */
  etiquetasPendentes?: PendenciaEtiquetas;
  notas: Nota[];
  /** Assinatura da conversa no momento em que foi dispensada de "Precisa de resposta". */
  dispensadaAss?: string;
  dispensadaEm?: number;
  /** Instante estimado da última mensagem da conversa (qualquer lado), lido da lista. */
  ultimoContatoEm?: number;
  /** Quando a fase passou a "Fechado". */
  convertidoEm?: number;
  criadoEm: number;
  atualizadoEm: number;
}

/** O que a lista do WhatsApp mostrou da conversa (estado derivado, recalculável). */
export interface Conversa {
  /** Chave de leitura da lista: nome normalizado (ou o telefone, se o nome exibido é um número). Não é o id do contato. */
  chave: string;
  nome: string;
  telefone?: string;
  /** true = a última mensagem é minha; false = do cliente; null = não deu para saber. */
  ultimaDeMim: boolean | null;
  naoLida: boolean;
  naoLidas: number;
  grupo: boolean;
  arquivada: boolean;
  rotuloData: string | null;
  /** Data da última mensagem ('AAAA-MM-DD', fuso de Fortaleza) lida do rótulo da linha. */
  dataMsg: string | null;
  /** 'HH:MM' (24 h) quando o rótulo era uma hora. */
  hora: string | null;
  previa: string;
  /** Assinatura (prévia + não lidas): muda quando chega ou sai mensagem. */
  ass: string;
  /** Primeira vez que vimos a conversa neste estado (quem falou por último). */
  desdeEm: number;
  vistaEm: number;
}

export interface Etiqueta {
  id: string;
  nome: string;
  cor: string;
  /** 0.7.76: id da etiqueta no CRM Lembretes (tags.list), quando esta etiqueta local espelha uma do CRM. Casa por id mesmo se o CRM renomear. */
  crmId?: number;
  /** 0.7.83: a aba de etiquetas em que ela aparece (ver grupos-etiqueta.ts). Ausente = antes da 0.7.83 (classificada ao ler os dados). */
  grupo?: string;
}

/** 0.7.83: aba de etiquetas personalizada (as padrão são fixas: ver grupos-etiqueta.ts). */
export interface GrupoEtiqueta {
  id: string;
  nome: string;
}

/**
 * 0.7.76: etiquetas (NOMES) de um contato COM lead vinculado que ainda não chegaram ao lead no CRM. É o resultado desejado, não uma fila de
 * eventos: `adicionar` = devem estar no lead; `remover` = devem sair dele. Reenviado na próxima ação do usuário (sem timer).
 */
export interface PendenciaEtiquetas {
  adicionar: string[];
  remover: string[];
}

export interface Lembrete {
  id: string;
  /** Id interno do contato (não o nome). */
  contatoId: string;
  /** Nome exibido, para achar a conversa na hora de abrir. */
  nome: string;
  telefone?: string;
  /** Instante do aviso (epoch ms). */
  venceEm: number;
  /** Texto que será COLADO (nunca enviado) na caixa ao abrir a conversa. */
  rascunho?: string;
  criadoEm: number;
  status: 'pendente' | 'disparado' | 'concluido';
  disparadoEm?: number;
}

export interface RespostaRapida {
  id: string;
  titulo: string;
  /** Sem a barra: "oi" é chamado digitando /oi. */
  atalho: string;
  texto: string;
}

/** Aba criada pelo usuário no "+" da barra superior: filtra as conversas por etiqueta e/ou fase (basta uma bater). */
export interface AbaPersonalizada {
  id: string;
  nome: string;
  /** Ids de Etiqueta. */
  etiquetas: string[];
  fases: Fase[];
  /** 0.7.80: cor do selinho da aba na barra (#RRGGBB). Ausente = sem cor. */
  cor?: string;
}

/** Pedido "abrir o painel lateral nesta aba": a página grava, o painel lê (ver sidepanel/App.tsx). */
export interface PedidoPainel {
  aba: 'clientes' | 'dados' | 'lembretes';
  ts: number;
}

export interface ConfigCrm {
  /** Aba ativa da barra: uma fixa (AbaId), `fase:<id>` (funil) ou `p:<id>` (personalizada). */
  aba: AbaId | string;
  diasSemResposta: number | null;
  filtroEtiquetas: string[];
  /** Barra superior de largura total (padrão: ligada). Desligada, as abas ficam acima da lista (layout da v0.5). */
  barraSuperior?: boolean;
  /** Esconde conversas de grupo da lista e dos contadores. */
  ocultarGrupos?: boolean;
  /** Ids de abas (fixas ou de funil) que o usuário escondeu. */
  abasOcultas?: string[];
  /** Abas de funil que o usuário ligou de propósito nos ajustes (aparecem mesmo sem conversas). */
  abasMostradas?: string[];
  abasPersonalizadas?: AbaPersonalizada[];
  /** Por aba: quantas conversas ela tinha na última vez que o usuário clicou nela (ponto verde = novidade desde então). */
  abasVistas?: Record<string, number>;
  pedidoPainel?: PedidoPainel;
  /** 0.7.73: sugestões com um clique (regras, interruptor geral, silenciadas). Ausente = padrão (desligado, com as 4 regras de exemplo desligadas). */
  sugestoes?: ConfigSugestoes;
  /** 0.7.83: abas de etiquetas criadas pelo usuário (além de Cliente, Corretor de sal, Transportadoras e Outras). */
  gruposEtiqueta?: GrupoEtiqueta[];
  /** 0.7.83: pares de contatos que o usuário disse que NÃO são a mesma pessoa (`idA|idB`, ids em ordem): não se pergunta de novo. */
  naoSaoIguais?: string[];
}

export interface DadosCrm {
  /** Por id interno. */
  contatos: Record<string, Contato>;
  conversas: Record<string, Conversa>;
  etiquetas: Etiqueta[];
  lembretes: Lembrete[];
  respostas: RespostaRapida[];
  config: ConfigCrm;
}

export interface AcaoPendente {
  tipo: 'abrirConversa';
  nome: string;
  telefone?: string;
  rascunho?: string;
  lembreteId?: string;
  disparoAutomatico?: boolean;
  enviarAutomatico?: boolean;
  /** Identifica o pedido (evita executar duas vezes). */
  ts: number;
}
