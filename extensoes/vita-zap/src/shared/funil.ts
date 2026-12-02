// Funil (0.7.71): o quadro por etapa da aba "Funil" do painel lateral. Este é o ÚNICO módulo por onde o quadro lê e grava a
// etapa (fase) de um contato: a tela (sidepanel/Funil.tsx) não chama `definirFase` nem lê `contato.fase` por conta própria.
//
//   LEITURA   montarFunil(fonte, agora)  — função pura: DadosCrm (+ "Não enviar mais") → cartões.
//   GRAVAÇÃO  RepositorioFunil           — mover / tirar / desfazer (hoje por cima do repositório local do CRM).
//
// Plano da 0.7.72 (sincronização com o servidor): trocar `repositorioFunilLocal` por outro `RepositorioFunil` que grave no
// local E no servidor, e fazer `FonteFunil.dados` vir já com a etapa remota mesclada. A tela e as funções puras não mudam.
// SEM valor, SEM toneladas, SEM ligação com pedido/SMBI/lead do CRM: o quadro só conhece fase, faseDesde e a conversa.

import { bloqueioVigente, ehDefinitivo } from './bloqueio';
import { acharContato, estadoDaFase, type EstadoFase } from './crm-contatos';
import { montarClientes, type LinhaCliente } from './crm-clientes';
import { FASES, type DadosCrm, type Etiqueta, type Fase, type RefContato } from './crm-tipos';
import type { NaoEnviar } from './exportar';
import { chaveContato, normalizarTexto } from './nomes';
import { UFS_BRASIL } from './regiao';
import type { RepositorioContatos } from './repositorio';

export type { EstadoFase };

/** As cinco etapas, na ordem do quadro (as mesmas fases do painel Cliente). */
export const ETAPAS = FASES;
export const ETAPA_PADRAO: Fase = 'negociando';

export type OrdemFunil = 'parados' | 'recentes' | 'nome';
export const ORDENS_FUNIL: ReadonlyArray<{ id: OrdemFunil; rotulo: string }> = [
  { id: 'parados', rotulo: 'Parados há mais tempo' },
  { id: 'recentes', rotulo: 'Mais recentes' },
  { id: 'nome', rotulo: 'Nome (A–Z)' },
];

/** Limiares do aviso "parados há mais de N dias em Negociando". */
export const LIMIARES_PARADO = [3, 7, 14] as const;
export type LimiarParado = (typeof LIMIARES_PARADO)[number];
export const LIMIAR_PADRAO: LimiarParado = 7;

const DIA_MS = 86_400_000;
/** Etiquetas mostradas no cartão (as demais viram "+N"). */
export const MAX_ETIQUETAS_NO_CARTAO = 2;

export const ehEtapa = (v: unknown): v is Fase => typeof v === 'string' && ETAPAS.some((e) => e.id === v);
export const ehLimiar = (v: unknown): v is LimiarParado => typeof v === 'number' && (LIMIARES_PARADO as readonly number[]).includes(v);
export const ehOrdem = (v: unknown): v is OrdemFunil => v === 'parados' || v === 'recentes' || v === 'nome';

// ── Leitura ──────────────────────────────────────────────────────────────────

/** Tudo o que o quadro lê. Na 0.7.72 `dados` já virá com a etapa remota mesclada. */
export interface FonteFunil {
  dados: DadosCrm;
  /** "Não enviar mais" vigentes (definitivos e pausas ainda valendo) deste computador. */
  naoEnviar: ReadonlyArray<NaoEnviar>;
}

export type SeloEnvio = 'naoEnviar' | 'pausa';

export interface CartaoFunil {
  /** Id interno do contato. */
  id: string;
  nome: string;
  telefone?: string;
  etapa: Fase;
  /** "Mossoró/RN" ou "RN", só quando o NOME do contato traz (nunca deduzido do telefone). */
  local: string | null;
  /** Dias inteiros na etapa; null = sem data de entrada (contato anterior à 0.7.70). */
  diasNaEtapa: number | null;
  /** Instante estimado da última conversa conhecida (lida da lista); null se nunca vista. */
  ultimaConversaEm: number | null;
  /** Até duas etiquetas; `maisEtiquetas` conta as que ficaram de fora. */
  etiquetas: Etiqueta[];
  maisEtiquetas: number;
  lembreteVencido: boolean;
  envio: SeloEnvio | null;
}

export type ColunasFunil = Record<Fase, CartaoFunil[]>;

const PALAVRAS_QUE_NAO_SAO_CIDADE = new Set(['cliente', 'clientes', 'loja', 'empresa', 'mercado', 'padaria', 'distribuidora']);

/**
 * Cidade/UF só quando o nome do contato traz explícito, como "Ana - Mossoró/RN", "Ana (Mossoró - RN)", "Ana, Mossoró, RN" ou "Padaria Sol (RN)".
 * A UF tem que ser MAIÚSCULA e existir. Nunca deduz pelo telefone/DDD e nunca chuta: sem sinal claro, null.
 */
export function localDoNome(nome: string): string | null {
  const cidadeUf = /[-–—(\[,]\s*(\p{Lu}[\p{L}'. ]{1,28}?)\s*(?:\/|,|-|–)\s*([A-Z]{2})\s*[)\]]?\s*$/u.exec(nome.trim());
  if (cidadeUf && UFS_BRASIL.has(cidadeUf[2])) {
    const cidade = cidadeUf[1].trim();
    if (!PALAVRAS_QUE_NAO_SAO_CIDADE.has(normalizarTexto(cidade))) return `${cidade}/${cidadeUf[2]}`;
  }
  const soUf = /\(([A-Z]{2})\)\s*$/u.exec(nome.trim()) ?? /\s[-–—]\s([A-Z]{2})\s*$/u.exec(nome.trim());
  if (soUf && UFS_BRASIL.has(soUf[1])) return soUf[1];
  return null;
}

/** "5 dias", "1 dia", "hoje" ou "—" (sem data). */
export function textoDiasNaEtapa(dias: number | null): string {
  if (dias == null) return '—';
  if (dias === 0) return 'hoje';
  return `${dias} ${dias === 1 ? 'dia' : 'dias'}`;
}

/** "20/10/2026" no fuso de Fortaleza, ou "—" quando a conversa nunca foi vista. */
export function dataDaConversa(em: number | null): string {
  if (em == null) return '—';
  return new Date(em).toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'America/Fortaleza' });
}

function seloDeEnvio(dados: DadosCrm, linha: LinhaCliente, naoEnviar: ReadonlyArray<NaoEnviar>, agora: Date): SeloEnvio | null {
  const contato = dados.contatos[linha.id];
  const chaves = new Set([chaveContato(linha.nome), ...(contato?.aliases ?? [])]);
  let selo: SeloEnvio | null = null;
  for (const n of naoEnviar) {
    if (!chaves.has(n.chave) || !bloqueioVigente(n, agora)) continue;
    if (ehDefinitivo(n)) return 'naoEnviar';
    selo = 'pausa';
  }
  return selo;
}

/** Cartões de todos os contatos que têm etapa (quem não tem etapa não está no funil), agrupados por etapa e sem ordem definida. */
export function montarFunil(fonte: FonteFunil, agora: Date): ColunasFunil {
  const colunas = Object.fromEntries(ETAPAS.map((e) => [e.id, [] as CartaoFunil[]])) as ColunasFunil;
  // soComDados: o quadro só precisa de quem o usuário anotou; grupos entram se tiverem fase (como na aba Clientes).
  for (const l of montarClientes(fonte.dados, agora, { incluirGrupos: true, soComDados: true })) {
    if (!l.fase) continue;
    const desde = l.faseDesde ? Date.parse(l.faseDesde) : NaN;
    colunas[l.fase].push({
      id: l.id,
      nome: l.nome,
      ...(l.telefone ? { telefone: l.telefone } : {}),
      etapa: l.fase,
      local: localDoNome(l.nome),
      diasNaEtapa: Number.isNaN(desde) ? null : Math.max(0, Math.floor((agora.getTime() - desde) / DIA_MS)),
      ultimaConversaEm: l.ultimaInteracaoEm,
      etiquetas: l.etiquetas.slice(0, MAX_ETIQUETAS_NO_CARTAO),
      maisEtiquetas: Math.max(0, l.etiquetas.length - MAX_ETIQUETAS_NO_CARTAO),
      lembreteVencido: l.proximoLembrete != null && l.proximoLembrete.venceEm <= agora.getTime(),
      envio: seloDeEnvio(fonte.dados, l, fonte.naoEnviar, agora),
    });
  }
  return colunas;
}

export function agruparPorEtapa(cartoes: ReadonlyArray<CartaoFunil>): ColunasFunil {
  const colunas = Object.fromEntries(ETAPAS.map((e) => [e.id, [] as CartaoFunil[]])) as ColunasFunil;
  for (const c of cartoes) colunas[c.etapa].push(c);
  return colunas;
}

export const totalPorEtapa = (colunas: ColunasFunil): Record<Fase, number> =>
  Object.fromEntries(ETAPAS.map((e) => [e.id, colunas[e.id].length])) as Record<Fase, number>;

export const totalNoFunil = (colunas: ColunasFunil): number => ETAPAS.reduce((s, e) => s + colunas[e.id].length, 0);

const porNome = (a: CartaoFunil, b: CartaoFunil): number => a.nome.localeCompare(b.nome, 'pt-BR', { sensitivity: 'base' });

/** Ordena sem mexer na lista recebida. "parados": mais dias na etapa primeiro; sem data ("—") por último, pela conversa mais antiga. */
export function ordenarCartoes(lista: ReadonlyArray<CartaoFunil>, ordem: OrdemFunil): CartaoFunil[] {
  const copia = [...lista];
  copia.sort((a, b) => {
    if (ordem === 'nome') return porNome(a, b);
    if (ordem === 'recentes') {
      const x = a.ultimaConversaEm ?? -Infinity;
      const y = b.ultimaConversaEm ?? -Infinity;
      return x === y ? porNome(a, b) : y > x ? 1 : -1;
    }
    if (a.diasNaEtapa != null && b.diasNaEtapa != null) return b.diasNaEtapa - a.diasNaEtapa || porNome(a, b);
    if (a.diasNaEtapa != null) return -1;
    if (b.diasNaEtapa != null) return 1;
    return (a.ultimaConversaEm ?? Infinity) - (b.ultimaConversaEm ?? Infinity) || porNome(a, b);
  });
  return copia;
}

export interface FiltroFunil {
  /** Nome, telefone ou cidade/UF (sem diferenciar maiúscula nem acento). */
  busca?: string;
  soLembreteVencido?: boolean;
}

export function filtrarCartoes(lista: ReadonlyArray<CartaoFunil>, f: FiltroFunil): CartaoFunil[] {
  const q = normalizarTexto(f.busca ?? '');
  return lista.filter((c) => {
    if (f.soLembreteVencido && !c.lembreteVencido) return false;
    if (q === '') return true;
    return normalizarTexto(`${c.nome} ${c.telefone ?? ''} ${c.local ?? ''}`).includes(q);
  });
}

/** Quantos estão na etapa há MAIS de `limiar` dias (sem data de entrada não conta: não dá para afirmar). */
export function contarParados(lista: ReadonlyArray<CartaoFunil>, limiar: number): number {
  return lista.filter((c) => c.diasNaEtapa != null && c.diasNaEtapa > limiar).length;
}

// ── Gravação ─────────────────────────────────────────────────────────────────

/** O que foi feito, com o estado de antes: basta para desfazer (guarda até a data de entrada e a conversão antigas). */
export interface MovimentoFunil {
  ref: RefContato;
  de: EstadoFase;
  /** null = tirado do funil. */
  para: Fase | null;
}

/** Tudo o que o quadro grava. Hoje é local; na 0.7.72 outra implementação grava também no servidor. */
export interface RepositorioFunil {
  /** Move para outra etapa (recarimba a data de entrada). null se o contato já estava nela. */
  mover(ref: RefContato, para: Fase): Promise<MovimentoFunil | null>;
  /** Tira do funil (apaga etapa e data de entrada; o contato continua existindo). null se já não estava. */
  tirar(ref: RefContato): Promise<MovimentoFunil | null>;
  /** Devolve a etapa, a data de entrada e a conversão como estavam. */
  desfazer(movimento: MovimentoFunil): Promise<void>;
}

/** Referência de gravação de um cartão (pelo id interno: nome e telefone só ajudam a achar). */
export const refDoCartao = (c: Pick<CartaoFunil, 'id' | 'nome' | 'telefone'>): RefContato => ({ contatoId: c.id, nome: c.nome, ...(c.telefone ? { telefone: c.telefone } : {}) });

/** O repositório local do CRM (chrome.storage) como repositório do funil. Reaproveita `definirFase` (recarimba `faseDesde`). */
export function repositorioFunilLocal(repo: RepositorioContatos): RepositorioFunil {
  async function aplicar(ref: RefContato, para: Fase | null): Promise<MovimentoFunil | null> {
    const atual = acharContato(await repo.carregar(), ref);
    if (!atual?.fase) {
      if (para === null) return null;
    } else if (atual.fase === para) return null;
    const de = atual ? estadoDaFase(atual) : {};
    await repo.definirFase(ref, para);
    return { ref, de, para };
  }
  return {
    mover: (ref, para) => aplicar(ref, para),
    tirar: (ref) => aplicar(ref, null),
    async desfazer(m) {
      await repo.restaurarFase(m.ref, m.de);
    },
  };
}

/** Texto do aviso depois de mover ("Movido para Fechado." / "Tirado do funil."). */
export function textoDoMovimento(m: MovimentoFunil): string {
  const rotulo = m.para ? ETAPAS.find((e) => e.id === m.para)?.rotulo : null;
  return rotulo ? `Movido para ${rotulo}.` : 'Tirado do funil.';
}
