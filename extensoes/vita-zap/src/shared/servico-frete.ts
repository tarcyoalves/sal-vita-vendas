// Tabela de frete do Vita Zap no CRM (zapFrete.obter, 0.7.95). ÚNICO arquivo da extensão que escreve `zapFrete.` (um teste de arquitetura confere). Só LEITURA.
// UMA chamada por vez, nascida de uma ação do usuário: abrir o painel, abrir o bloco "Frete" ou o botão "Atualizar tabela". Nenhum timer, nenhum polling.
// Dentro de 30 minutos da última consulta bem-sucedida a resposta sai do cache (guardado pelo RepositorioLocal) e NÃO há chamada; "Atualizar tabela" ignora o
// cache. Sem login: nenhuma chamada. Servidor sem o router: mensagem clara, sem quebrar nada (o resto da extensão segue igual).

import type { ErroCrm } from './crm-rede';
import { tabelaFreteDoServidor, type TabelaFrete } from './frete';

type Chamada<T> = { ok: true; valor: T } | { ok: false; erro: ErroCrm };

export const VALIDADE_FRETE_MS = 30 * 60_000;

/** O que fica em chrome.storage (vz.crm.frete). `tabela: null` = o admin ainda não cadastrou (também vale 30 min). */
export interface CacheFrete {
  em: number;
  tabela: TabelaFrete | null;
}

export interface ApoioFrete {
  temLogin: () => Promise<boolean>;
  agora: () => number;
  lerCache: () => Promise<CacheFrete | undefined>;
  gravarCache: (c: CacheFrete) => Promise<void>;
  consultar<T>(caminho: string, entrada?: unknown): Promise<T>;
  chamar<T>(fn: () => Promise<T>): Promise<Chamada<T>>;
}

export type ResultadoFrete =
  /** `tabela: null` = o admin ainda não cadastrou. `doCache`: não houve chamada. `desatualizado`: a consulta falhou e é o último valor guardado. */
  | { ok: true; tabela: TabelaFrete | null; em: number; doCache: boolean; desatualizado: boolean }
  | { ok: false; situacao: 'sem-login' | 'falhou'; motivo: string };

function motivoDoErro(e: ErroCrm): string {
  if (e.tipo === 'nao-encontrado') return 'o servidor do CRM ainda não tem a tabela de frete (o CRM precisa estar atualizado)';
  if (e.tipo === 'nao-autenticado' || e.tipo === 'credenciais' || e.tipo === 'ip') return 'a sessão do CRM caiu: entre de novo na aba Dados';
  return `CRM indisponível (${e.mensagem})`;
}

const cacheValido = (c: CacheFrete | undefined, agora: number): c is CacheFrete => !!c && typeof c.em === 'number' && agora >= c.em && agora - c.em < VALIDADE_FRETE_MS && (c.tabela === null || tabelaFreteDoServidor(c.tabela) !== undefined);

/** A tabela: do cache se tem menos de 30 min (e `forcar` não foi pedido); senão UMA consulta ao CRM. Falha: devolve o último cache, se houver. */
export async function obterFrete(ap: ApoioFrete, forcar = false): Promise<ResultadoFrete> {
  if (!(await ap.temLogin())) return { ok: false, situacao: 'sem-login', motivo: 'sem login no CRM' };
  const cache = await ap.lerCache();
  if (!forcar && cacheValido(cache, ap.agora())) return { ok: true, tabela: cache.tabela, em: cache.em, doCache: true, desatualizado: false };
  const r = await ap.chamar(() => ap.consultar<unknown>('zapFrete.obter'));
  const antigo = cache && typeof cache.em === 'number' && (cache.tabela === null || tabelaFreteDoServidor(cache.tabela)) ? cache : undefined;
  if (!r.ok) return antigo ? { ok: true, tabela: antigo.tabela, em: antigo.em, doCache: true, desatualizado: true } : { ok: false, situacao: 'falhou', motivo: motivoDoErro(r.erro) };
  const tabela = r.valor == null ? null : tabelaFreteDoServidor(r.valor);
  if (tabela === undefined) return { ok: false, situacao: 'falhou', motivo: 'resposta inesperada do CRM' };
  const novo: CacheFrete = { em: ap.agora(), tabela };
  await ap.gravarCache(novo);
  return { ok: true, tabela, em: novo.em, doCache: false, desatualizado: false };
}
