// Carteira do Vita Zap no CRM (0.7.80): a conversa entre os contatos locais e o router `zapCarteira`. Roda no painel lateral, no WhatsApp Web (depois de uma marcação)
// e no service worker (na janela do backup das 11:45 e 17:45). A rede em si só existe no service worker (os métodos `carteira*` do LeadsCRM).
//
// REGRAS (as mesmas do resto da extensão):
//  - NADA periódico: sem polling, sem alarme novo. Cada chamada nasce de uma ação do usuário: uma marcação (envio depois de 3 s sem novas marcações, em lote),
//    abrir o painel lateral (pendentes + puxar, no máximo 1 puxada a cada 10 min), "Atualizar do CRM", e a janela do backup que já existia.
//  - O cache local manda: tudo funciona sem CRM. O que não subiu NÃO se perde: a diferença contra a foto confirmada (carteira-remoto.ts) é a pendência.
//  - Recusa "já é acompanhado por X": mostra o motivo e não insiste. `etiqueta_inexistente`: recarrega o catálogo e tenta UMA vez.
//  - Fase: caminho do funil (0.7.72), que com a Carteira disponível grava e lista pela mesma porta (fonte única). Aqui a fase só é APLICADA ao puxar.
//  - Nada aqui envia mensagem de WhatsApp nem manda texto de mensagem.

import { CHAVES_CRM, type LeadCrm } from './crm-remoto';
import type { DadosCrm } from './crm-tipos';
import type { ResultadoEnvioContato } from './carteira-contatos';
import {
  ESPERA_ENVIO_MS,
  LOTE_CARTEIRA,
  VALIDADE_PUXADA_MS,
  contarPendentesCarteira,
  frasearRecusa,
  planejarEnvio,
  telefonesDeLeads,
  textoResumoEnvio,
  type EntradaCarteira,
  type ItemListado,
  type PlanoItem,
} from './carteira-remoto';
import type { EntradaFunil } from './crm-contatos';
import { acharPorIdentidade, indiceDeIdentidade } from './funil-remoto';
import { repoDoFunil, subirPendentes } from './funil-sync';
import type { SituacaoCarteiraAntiga } from './duplicados';
import type { ArmazemChaves, LeadsCRM } from './leads';
import { normalizarFilaDeRemocao, type RemocaoPendente } from './remocao-carteira';
import { alinharEmLote } from './alinhar-etiquetas';
import { lerDesvinculos, type MapaDesvinculos } from './desvincular';
import { enviarExtras, repoDosExtras, versaoDaExtensao } from './zap-extras';
import type { RepositorioContatos } from './repositorio';

export type RepoCarteira = RepositorioContatos & ArmazemChaves & Pick<LeadsCRM, 'conta' | 'carteiraDisponivel' | 'carteiraSincronizar' | 'carteiraListar' | 'catalogoTags'> & Partial<Pick<LeadsCRM, 'carteiraRemover' | 'alterarEtiquetas'>>;

export interface DepsCarteira {
  repo: RepoCarteira;
  agora: () => number;
}

export function repoDaCarteira(repo: unknown): RepoCarteira | null {
  const r = repo as Partial<RepoCarteira> | null;
  return r && typeof r.carteiraSincronizar === 'function' && typeof r.carteiraListar === 'function' && typeof r.conta === 'function' && typeof r.lerChave === 'function' && typeof r.aplicarEnvioCarteira === 'function' ? (r as RepoCarteira) : null;
}

export interface EstadoCarteira {
  /** Usuário do CRM a quem pertence este estado (outro usuário = recomeça). */
  usuarioId: number | null;
  /** `consultadoEm` da primeira página da última puxada (ISO): o próximo `desde`. */
  desde: string | null;
  /** Última puxada (epoch ms): limita a 1 a cada 10 minutos. */
  puxouEm: number | null;
  /** Última vez em que tudo o que havia subiu (epoch ms). */
  sincronizadoEm: number | null;
  ultimoErro: { motivo: string; em: number } | null;
  ultimoResumo: { texto: string; em: number } | null;
  /** A primeira sincronização (que envia o que já existia) já foi feita. */
  primeiraFeita: boolean;
}

export const ESTADO_CARTEIRA_VAZIO: EstadoCarteira = { usuarioId: null, desde: null, puxouEm: null, sincronizadoEm: null, ultimoErro: null, ultimoResumo: null, primeiraFeita: false };

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);

export function normalizarEstadoCarteira(bruto: unknown): EstadoCarteira {
  const o = (typeof bruto === 'object' && bruto !== null ? bruto : {}) as Record<string, unknown>;
  const erro = o.ultimoErro as Record<string, unknown> | undefined;
  const res = o.ultimoResumo as Record<string, unknown> | undefined;
  return {
    usuarioId: num(o.usuarioId),
    desde: typeof o.desde === 'string' && !Number.isNaN(Date.parse(o.desde)) ? o.desde : null,
    puxouEm: num(o.puxouEm),
    sincronizadoEm: num(o.sincronizadoEm),
    ultimoErro: erro && typeof erro.motivo === 'string' && num(erro.em) != null ? { motivo: erro.motivo, em: erro.em as number } : null,
    ultimoResumo: res && typeof res.texto === 'string' && num(res.em) != null ? { texto: res.texto, em: res.em as number } : null,
    primeiraFeita: o.primeiraFeita === true,
  };
}

export async function lerEstadoCarteira(repo: Pick<ArmazemChaves, 'lerChave'>): Promise<EstadoCarteira> {
  return normalizarEstadoCarteira(await repo.lerChave(CHAVES_CRM.carteiraEstado));
}

async function mudarEstado(repo: ArmazemChaves, fn: (e: EstadoCarteira) => EstadoCarteira): Promise<EstadoCarteira> {
  const novo = fn(await lerEstadoCarteira(repo));
  await repo.gravarChave(CHAVES_CRM.carteiraEstado, novo);
  return novo;
}

// Uma conversa com o CRM de cada vez neste contexto (várias marcações seguidas viram um lote só).
let cadeia: Promise<unknown> = Promise.resolve();
function emSerie<T>(fn: () => Promise<T>): Promise<T> {
  const t = cadeia.then(fn, fn);
  cadeia = t.catch(() => undefined);
  return t;
}

const mensagemDe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

const vinculosDe = (repo: ArmazemChaves): Promise<Record<string, number> | undefined> => repo.lerChave<Record<string, number>>(CHAVES_CRM.vinculos);
const desvinculosDe = async (repo: ArmazemChaves): Promise<MapaDesvinculos> => lerDesvinculos(await repo.lerChave<unknown>(CHAVES_CRM.desvinculos).catch(() => null));

/**
 * 0.7.83: o lead que o contato JÁ tem vinculado (vínculo que existe: nunca o "Lead encontrado. Vincular?" sem resposta) conhece o telefone; o contato sem telefone
 * o recebe (origem 'lead') e ele sobe na mesma sincronização. Só leitura local: os leads vêm do cache que a faixa e a lista Acompanhar já guardaram (nenhuma
 * consulta nova ao CRM). Falha aqui nunca impede o envio do resto.
 */
export async function guardarTelefonesDosLeads(repo: ArmazemChaves & Partial<Pick<RepositorioContatos, 'carregar' | 'guardarTelefonesDeLeads'>>, vinculos: Record<string, number> | undefined): Promise<number> {
  try {
    if (!vinculos || typeof repo.carregar !== 'function' || typeof repo.guardarTelefonesDeLeads !== 'function') return 0;
    const [cache, acomp] = await Promise.all([
      repo.lerChave<Record<string, { lead?: LeadCrm }>>(CHAVES_CRM.leads),
      repo.lerChave<{ leads?: LeadCrm[] }>(CHAVES_CRM.acompanhando),
    ]);
    const leads = [...Object.values(cache ?? {}).map((e) => e?.lead).filter((l): l is LeadCrm => l != null), ...(acomp?.leads ?? [])];
    if (leads.length === 0) return 0;
    const itens = telefonesDeLeads(await repo.carregar(['contatos']), vinculos, leads);
    return itens.length === 0 ? 0 : await repo.guardarTelefonesDeLeads(itens.map((i) => ({ contatoId: i.contatoId, telefone: i.telefone })));
  } catch {
    return 0;
  }
}

export type Indisponivel = 'sem-login' | 'indisponivel' | 'rede' | 'local';

export interface ResultadoEnvioCarteira {
  ok: boolean;
  motivo?: string;
  tipo?: Indisponivel | string;
  /** Contatos que o CRM aceitou. */
  enviados: number;
  /** Contatos que o CRM recusou (com o motivo, para mostrar). */
  recusados: Array<{ contatoId: string; nome: string; motivo: string }>;
  /** Contatos que só têm etiqueta interna: ficaram só aqui. */
  soAqui: number;
}

const SEM_ENVIO: ResultadoEnvioCarteira = { ok: true, enviados: 0, recusados: [], soAqui: 0 };

/** Garante login e usuário certo. Outro usuário no computador: as fotos do anterior não valem. */
async function prepararConta(d: DepsCarteira): Promise<{ ok: true; usuarioId: number } | { ok: false; res: ResultadoEnvioCarteira }> {
  let conta;
  try {
    conta = await d.repo.conta();
  } catch (e) {
    return { ok: false, res: { ...SEM_ENVIO, ok: false, motivo: mensagemDe(e), tipo: 'rede' } };
  }
  if (!conta.usuario) return { ok: false, res: { ...SEM_ENVIO, ok: false, motivo: 'sem login no CRM', tipo: 'sem-login' } };
  if ((await d.repo.carteiraDisponivel()) === false) return { ok: false, res: { ...SEM_ENVIO, ok: false, motivo: 'o servidor do CRM ainda não tem a Carteira do Vita Zap', tipo: 'indisponivel' } };
  const estado = await lerEstadoCarteira(d.repo);
  if (estado.usuarioId != null && estado.usuarioId !== conta.usuario.id) {
    await d.repo.esquecerCarteira();
    await d.repo.gravarChave(CHAVES_CRM.carteiraEstado, { ...ESTADO_CARTEIRA_VAZIO, usuarioId: conta.usuario.id });
  } else if (estado.usuarioId == null) {
    await mudarEstado(d.repo, (e) => ({ ...e, usuarioId: conta.usuario!.id }));
  }
  return { ok: true, usuarioId: conta.usuario.id };
}

const ganchosPosEnvio = new Set<() => void>();

/**
 * 0.7.87: avisa quando a Carteira acabou de ser enviada com sucesso (o painel usa isto para pedir o backup extra ao service worker: nenhum timer novo).
 * Devolve a função que desliga o aviso.
 */
export function aoCarteiraEnviada(fn: () => void): () => void {
  ganchosPosEnvio.add(fn);
  return () => void ganchosPosEnvio.delete(fn);
}

/**
 * Sobe ao CRM tudo o que está pendente na Carteira (etiquetas de cliente, notas, lead, telefone): lotes de 200. O que o CRM aceita vira a nova foto
 * confirmada do contato; o que recusa guarda o motivo e não se insiste. Antes sobe a fase pelo funil (mesma porta). Sem login ou com o CRM fora do ar:
 * nada se perde (a pendência é a diferença contra a foto).
 */
/** 0.7.90: ver `alinharEmLote`. Sem o método `alterarEtiquetas` no repositório (testes antigos) não faz nada. Falha aqui nunca impede o envio. */
async function alinharEtiquetasDosLeads(repo: RepoCarteira, vinculos: Record<string, number> | undefined): Promise<void> {
  if (typeof repo.alterarEtiquetas !== 'function' || typeof repo.garantirEtiquetaDoCrm !== 'function' || typeof repo.alternarEtiqueta !== 'function') return;
  const r = repo as RepoCarteira & Pick<LeadsCRM, 'alterarEtiquetas'>;
  await alinharEmLote({ repo: r, leads: r, arm: r, carregar: (c) => r.carregar(c), catalogoTags: (o) => r.catalogoTags(o) }, vinculos).catch(() => 0);
}

export async function enviarCarteira(d: DepsCarteira, motivo: string): Promise<ResultadoEnvioCarteira> {
  const r = await emSerie(() => enviarAgora(d, motivo));
  if (r.ok) for (const f of [...ganchosPosEnvio]) { try { f(); } catch { /* o gancho nunca afeta a Carteira */ } }
  // 0.7.86: na mesma ida ao CRM (nenhum gatilho novo) sobem a atividade do atendente e as transportadoras e motoristas que mudaram. Falha aqui nunca afeta a Carteira.
  const extras = repoDosExtras(d.repo);
  if (extras) await enviarExtras({ repo: extras, agora: d.agora, versao: versaoDaExtensao() }, motivo).catch(() => undefined);
  return r;
}

async function enviarAgora(d: DepsCarteira, motivo: string): Promise<ResultadoEnvioCarteira> {
  const conta = await prepararConta(d);
  if (!conta.ok) return conta.res;
  await removerPendentes(d).catch(() => undefined); // 0.7.83: o registro antigo de contatos juntados sai antes de o atual subir
  const funil = repoDoFunil(d.repo);
  if (funil) await subirPendentes({ repo: funil, agora: d.agora }).catch(() => undefined); // a fase vai antes (mesma porta); se falhar, fica pendente lá
  let dados: DadosCrm;
  let vinculos: Record<string, number> | undefined;
  let desvinculos: MapaDesvinculos = {};
  try {
    vinculos = await vinculosDe(d.repo);
    desvinculos = await desvinculosDe(d.repo);
    await guardarTelefonesDosLeads(d.repo, vinculos); // 0.7.83: o lead vinculado sabe o telefone que o contato ainda não tem
    await alinharEtiquetasDosLeads(d.repo, vinculos); // 0.7.90: etiqueta de cliente marcada antes do vínculo chega ao lead (só adiciona; até 30 contatos por envio)
    dados = await d.repo.carregar(['contatos', 'etiquetas']);
  } catch (e) {
    return { ...SEM_ENVIO, ok: false, motivo: mensagemDe(e), tipo: 'local' };
  }
  const plano = planejarEnvio(dados, vinculos, desvinculos);
  if (plano.itens.length === 0) {
    await mudarEstado(d.repo, (e) => ({ ...e, ultimoErro: null, sincronizadoEm: d.agora() }));
    return { ...SEM_ENVIO, soAqui: plano.soAqui };
  }
  let enviados = 0;
  const recusados: ResultadoEnvioCarteira['recusados'] = [];
  const nomeDe = (id: string): string => dados.contatos[id]?.nome ?? '';
  let pendentes = plano.itens;
  let tentouCatalogo = false;
  while (pendentes.length > 0) {
    const proximos: PlanoItem[] = [];
    for (let ini = 0; ini < pendentes.length; ini += LOTE_CARTEIRA) {
      const lote = pendentes.slice(ini, ini + LOTE_CARTEIRA);
      let r;
      try {
        r = await d.repo.carteiraSincronizar(lote.map((p) => p.item), motivo);
      } catch (e) {
        await mudarEstado(d.repo, (s) => ({ ...s, ultimoErro: { motivo: mensagemDe(e), em: d.agora() } }));
        return { ok: false, motivo: mensagemDe(e), tipo: 'rede', enviados, recusados, soAqui: plano.soAqui };
      }
      if (!r.ok) {
        await mudarEstado(d.repo, (s) => ({ ...s, ultimoErro: { motivo: r.motivo, em: d.agora() } }));
        return { ok: false, motivo: r.motivo, tipo: r.tipo, enviados, recusados, soAqui: plano.soAqui };
      }
      const resultados: ResultadoEnvioContato[] = [];
      for (const res of r.resultados) {
        const p = lote[res.i];
        if (!p) continue;
        if (res.status === 'recusado' && res.codigo === 'etiqueta_inexistente' && !tentouCatalogo) {
          proximos.push(p);
          continue;
        }
        const frase = res.status === 'ok' ? null : frasearRecusa(res.motivo, res.codigo);
        resultados.push({ contatoId: p.contatoId, foto: p.foto, ass: p.ass, status: res.status, codigo: res.codigo, motivo: frase });
        if (res.status === 'ok') enviados += 1;
        else if (res.status === 'recusado') recusados.push({ contatoId: p.contatoId, nome: nomeDe(p.contatoId), motivo: frase ?? '' });
      }
      try {
        await d.repo.aplicarEnvioCarteira(resultados);
      } catch (e) {
        return { ok: false, motivo: mensagemDe(e), tipo: 'local', enviados, recusados, soAqui: plano.soAqui };
      }
    }
    if (proximos.length === 0 || tentouCatalogo) break;
    // Uma etiqueta que o CRM diz não existir: recarrega o catálogo e tenta UMA vez (de novo a partir do estado de agora).
    tentouCatalogo = true;
    try {
      const cat = await d.repo.catalogoTags({ forcar: true });
      if (cat.ok) await d.repo.sincronizarEtiquetasCrm(cat.tags);
      dados = await d.repo.carregar(['contatos', 'etiquetas']);
    } catch {
      break;
    }
    const idsRetentar = new Set(proximos.map((p) => p.contatoId));
    pendentes = planejarEnvio(dados, vinculos, desvinculos).itens.filter((p) => idsRetentar.has(p.contatoId));
  }
  await mudarEstado(d.repo, (s) => ({ ...s, ultimoErro: null, sincronizadoEm: d.agora() }));
  return { ok: true, enviados, recusados, soAqui: plano.soAqui };
}

// ── Tirar da Carteira o registro antigo de contatos juntados (0.7.83) ────────

export interface ResultadoRemocoes {
  /** Saíram (ou já não estavam na Carteira). */
  removidos: number;
  /** Ficaram na fila para a próxima vez (sem rede, sem login, CRM com erro). */
  pendentes: number;
  /** O CRM recusou (o contato é de outro atendente): não volta para a fila. */
  recusados: number;
  /** O CRM não tem a Carteira (ou o endpoint): a fila fica como está e nada é dito ao usuário. */
  indisponivel: boolean;
}

const SEM_REMOCOES: ResultadoRemocoes = { removidos: 0, pendentes: 0, recusados: 0, indisponivel: false };
const chaveDaRemocao = (r: RemocaoPendente): string => `${r.telefone ?? ''}|${r.nomeHash}`;

const lerFilaDeRemocao = async (repo: ArmazemChaves): Promise<RemocaoPendente[]> => normalizarFilaDeRemocao(await repo.lerChave(CHAVES_CRM.carteiraRemover));

/** A situação do registro antigo, para a frase do aviso (undefined = nada a dizer). */
export function situacaoDasRemocoes(r: ResultadoRemocoes): SituacaoCarteiraAntiga | undefined {
  if (r.pendentes > 0) return 'pendente';
  if (r.removidos > 0) return 'saiu';
  if (r.recusados > 0) return 'continua';
  return undefined;
}

/** Uma chamada por item da fila, com a conta já preparada. Falha de rede/login/servidor: o item (e os que faltam) ficam; "não pode" ou "não existe": saem da fila. */
async function removerPendentes(d: DepsCarteira): Promise<ResultadoRemocoes> {
  const fila = await lerFilaDeRemocao(d.repo);
  if (fila.length === 0) return SEM_REMOCOES;
  const remover = d.repo.carteiraRemover;
  if (typeof remover !== 'function') return { ...SEM_REMOCOES, indisponivel: true };
  const r: ResultadoRemocoes = { ...SEM_REMOCOES };
  const prontos = new Set<string>();
  for (let i = 0; i < fila.length; i += 1) {
    const item = fila[i]!;
    let res;
    try {
      res = await remover.call(d.repo, { ...(item.telefone ? { telefone: item.telefone } : {}), nomeHash: item.nomeHash }, 'fusão de contatos');
    } catch {
      r.pendentes += fila.length - i; // sem rede: este e os que faltam ficam
      break;
    }
    if (res.ok) {
      r.removidos += 1;
      prontos.add(chaveDaRemocao(item));
    } else if (res.tipo === 'proibido') {
      r.recusados += 1;
      prontos.add(chaveDaRemocao(item));
    } else if (res.tipo === 'nao-encontrado') {
      r.indisponivel = true; // o servidor não tem o endpoint: não adianta insistir agora; a fila segue (o CRM pode ser atualizado)
      break;
    } else if (res.tipo === 'validacao') {
      prontos.add(chaveDaRemocao(item)); // o CRM nunca vai aceitar esta identidade
    } else {
      r.pendentes += fila.length - i;
      break;
    }
  }
  if (prontos.size > 0) await d.repo.gravarChave(CHAVES_CRM.carteiraRemover, (await lerFilaDeRemocao(d.repo)).filter((x) => !prontos.has(chaveDaRemocao(x))));
  return r;
}

/** Tenta tirar da Carteira o que está na fila (logo depois de "Juntar"). Nunca lança. */
export function removerPendentesDaCarteira(d: DepsCarteira): Promise<ResultadoRemocoes> {
  return emSerie(async () => {
    try {
      const fila = await lerFilaDeRemocao(d.repo);
      if (fila.length === 0) return SEM_REMOCOES;
      const conta = await prepararConta(d);
      if (!conta.ok) return conta.res.tipo === 'indisponivel' ? { ...SEM_REMOCOES, indisponivel: true } : { ...SEM_REMOCOES, pendentes: fila.length };
      return await removerPendentes(d);
    } catch {
      return { ...SEM_REMOCOES, pendentes: 1 };
    }
  });
}

// ── Puxar do CRM ─────────────────────────────────────────────────────────────

export interface ResultadoPuxada {
  ok: boolean;
  motivo?: string;
  tipo?: string;
  /** Não foi ao CRM (a última puxada tem menos de 10 minutos). */
  pulado?: boolean;
  criados: number;
  atualizados: number;
  limpos: number;
  /** Quantos contatos o CRM mandou. */
  recebidos: number;
}

const PAGINAS_MAX = 20;
/** Primeira puxada neste computador: pede tudo desde sempre, para também saber quem já saiu da Carteira (o CRM só traz esses quando há `desde`). */
const DESDE_PRIMEIRA_PUXADA = '2000-01-01T00:00:00.000Z';

/** O que o admin mudou no CRM entra aqui. `botao` ignora o mínimo de 10 minutos. */
export function puxarCarteira(d: DepsCarteira, op: { motivo: 'painel' | 'botao' }): Promise<ResultadoPuxada> {
  return emSerie(() => puxarAgora(d, op));
}

async function puxarAgora(d: DepsCarteira, op: { motivo: 'painel' | 'botao' }): Promise<ResultadoPuxada> {
  const vazio: ResultadoPuxada = { ok: true, criados: 0, atualizados: 0, limpos: 0, recebidos: 0 };
  const conta = await prepararConta(d);
  if (!conta.ok) return { ...vazio, ok: false, ...(conta.res.motivo ? { motivo: conta.res.motivo } : {}), ...(conta.res.tipo ? { tipo: conta.res.tipo } : {}) };
  const estado = await lerEstadoCarteira(d.repo);
  const agora = d.agora();
  if (op.motivo !== 'botao' && estado.puxouEm != null && agora >= estado.puxouEm && agora - estado.puxouEm < VALIDADE_PUXADA_MS) return { ...vazio, pulado: true };

  const itens: ItemListado[] = [];
  let primeira: number | null = null;
  let depois: number | undefined;
  for (let n = 0; n < PAGINAS_MAX; n += 1) {
    let r;
    try {
      r = await d.repo.carteiraListar({ desde: estado.desde ?? DESDE_PRIMEIRA_PUXADA, ...(depois != null ? { depois } : {}), limite: 500, somenteMeus: true }, op.motivo === 'botao' ? 'botão Atualizar do CRM' : 'abrir o painel lateral');
    } catch (e) {
      await mudarEstado(d.repo, (s) => ({ ...s, ultimoErro: { motivo: mensagemDe(e), em: agora } }));
      return { ...vazio, ok: false, motivo: mensagemDe(e), tipo: 'rede' };
    }
    if (!r.ok) {
      await mudarEstado(d.repo, (s) => ({ ...s, ultimoErro: { motivo: r.motivo, em: agora } }));
      return { ...vazio, ok: false, motivo: r.motivo, tipo: r.tipo };
    }
    if (n === 0) primeira = r.pagina.consultadoEm;
    itens.push(...r.pagina.itens);
    if (r.pagina.proximo == null) break;
    depois = r.pagina.proximo;
    if (n === PAGINAS_MAX - 1) primeira = null; // cortou: não avança o `desde` (a próxima puxada refaz)
  }

  let catalogo: Array<{ id: number; name: string; color: string }> = [];
  try {
    const cat = await d.repo.catalogoTags();
    if (cat.ok) catalogo = cat.tags;
  } catch {
    /* sem catálogo: etiquetas desconhecidas ficam para depois */
  }
  const vinculos = await vinculosDe(d.repo);
  const dados0 = await d.repo.carregar(['contatos', 'etiquetas']);
  const ind0 = indiceDeIdentidade(dados0);
  const entradas: EntradaCarteira[] = itens.map((i) => {
    const local = acharPorIdentidade(ind0, { telefone: i.telefone, nomeHash: i.nomeHash });
    const nome = i.nome || (i.telefone ? `+${i.telefone}` : '');
    return {
      ...(local ? { contatoId: local.id } : nome ? { criar: { nome, ...(i.telefone ? { telefone: i.telefone } : {}) } } : {}),
      naCarteira: i.naCarteira,
      etiquetasCrm: i.etiquetas,
      notas: i.notas,
      taskId: i.taskId,
      telefone: i.telefone,
      meu: i.meu,
    };
  });
  let aplicado = await d.repo.aplicarPuxadaCarteira(entradas, catalogo, vinculos);
  if (aplicado.idsDesconhecidos.length > 0) {
    // Etiqueta que o catálogo guardado não conhece: busca o catálogo de novo (1 chamada) e aplica outra vez.
    try {
      const cat = await d.repo.catalogoTags({ forcar: true });
      if (cat.ok) {
        const segunda = await d.repo.aplicarPuxadaCarteira(entradas, cat.tags, vinculos);
        aplicado = { ...aplicado, atualizados: aplicado.atualizados + segunda.atualizados, idsDesconhecidos: segunda.idsDesconhecidos };
      }
    } catch {
      /* fica para a próxima */
    }
  }
  // A fase vem pelo MESMO caminho do funil (planejarMescla/aplicarFunil): o que o usuário mudou e ainda não subiu não é sobrescrito.
  const dados = await d.repo.carregar(['contatos']);
  const ind = indiceDeIdentidade(dados);
  const funilEntradas: EntradaFunil[] = [];
  const vistos = new Set<string>();
  for (const i of itens) {
    const local = acharPorIdentidade(ind, { telefone: i.telefone, nomeHash: i.nomeHash });
    if (!local || vistos.has(local.id)) continue;
    vistos.add(local.id);
    if (i.fase && i.naCarteira) funilEntradas.push({ tipo: 'servidor', contatoId: local.id, fase: i.fase, ...(i.faseDesde ? { faseDesde: i.faseDesde } : {}), responsavel: { userId: i.responsavelUserId, nome: i.responsavelNome, meu: i.meu } });
    else if (local.fase && local.responsavel && !local.pendenteFunil) funilEntradas.push({ tipo: 'limpar', contatoId: local.id });
  }
  const aplicadoFunil = funilEntradas.length > 0 ? await d.repo.aplicarFunil(funilEntradas) : { criados: 0, atualizados: 0, removidos: 0, recusados: 0 };
  await mudarEstado(d.repo, (s) => ({ ...s, puxouEm: agora, ...(primeira != null ? { desde: new Date(primeira).toISOString() } : {}), ultimoErro: null }));
  return { ok: true, criados: aplicado.criados, atualizados: aplicado.atualizados + aplicadoFunil.atualizados, limpos: aplicado.limpos + aplicadoFunil.removidos, recebidos: itens.length };
}

// ── Juntos: abrir o painel, botão, janela do backup ──────────────────────────

export interface ResultadoCarteiraCompleto {
  envio: ResultadoEnvioCarteira;
  puxada: ResultadoPuxada | null;
  texto: string;
}

/**
 * Envia o que está pendente e, se for hora, puxa o que mudou no CRM. `painel` = abertura do painel lateral (puxa no máximo 1 vez a cada 10 min);
 * `botao` = "Atualizar do CRM" (sempre puxa); `janela` = alarme do backup (só envia pendentes; não puxa).
 */
export async function sincronizarCarteira(d: DepsCarteira, op: { motivo: 'painel' | 'botao' | 'janela' }): Promise<ResultadoCarteiraCompleto> {
  const rotulo = op.motivo === 'janela' ? 'janela do backup' : op.motivo === 'botao' ? 'botão Atualizar do CRM' : 'abrir o painel lateral';
  const estadoAntes = await lerEstadoCarteira(d.repo);
  const envio = await enviarCarteira(d, rotulo);
  if (!envio.ok) return { envio, puxada: null, texto: envio.motivo ?? 'Não consegui falar com o CRM.' };
  const puxada = op.motivo === 'janela' ? null : await puxarCarteira(d, { motivo: op.motivo });
  const partes: string[] = [];
  const primeira = !estadoAntes.primeiraFeita;
  if (envio.enviados > 0 || envio.recusados.length > 0 || (primeira && envio.soAqui > 0)) partes.push(textoResumoEnvio({ enviados: envio.enviados, soAqui: primeira ? envio.soAqui : 0, recusados: envio.recusados.length }));
  if (puxada && puxada.ok && !puxada.pulado) {
    const veio = puxada.criados + puxada.atualizados + puxada.limpos;
    if (veio > 0) partes.push(veio === 1 ? '1 contato mudou no CRM' : `${veio} contatos mudaram no CRM`);
  }
  const texto = partes.length > 0 ? partes.join('. ') : 'A Carteira já estava igual ao CRM.';
  await mudarEstado(d.repo, (s) => ({ ...s, primeiraFeita: true, ...(partes.length > 0 ? { ultimoResumo: { texto, em: d.agora() } } : {}) }));
  return { envio, puxada, texto };
}

export async function contarPendentesDaCarteira(repo: Pick<RepositorioContatos, 'carregar'> & ArmazemChaves): Promise<number> {
  return contarPendentesCarteira(await repo.carregar(['contatos', 'etiquetas']), await vinculosDe(repo), await desvinculosDe(repo));
}

// ── Gatilho: uma marcação do usuário, depois de 3 s sem novas marcações ─────

let temporizador: ReturnType<typeof setTimeout> | null = null;

/**
 * Chamado depois de uma AÇÃO DO USUÁRIO que muda o que a Carteira guarda (marcar etiqueta, nota, fase, vínculo com lead, telefone). Várias seguidas viram
 * um envio só, 3 segundos depois da última. Não há timer repetido: cada ação do usuário rearma um único disparo.
 */
export function agendarEnvioCarteira(repo: unknown, espera: number = ESPERA_ENVIO_MS): void {
  const r = repoDaCarteira(repo);
  if (!r) return;
  if (temporizador) clearTimeout(temporizador);
  temporizador = setTimeout(() => {
    temporizador = null;
    void enviarCarteira({ repo: r, agora: () => Date.now() }, 'marcação do usuário').catch(() => undefined);
  }, espera);
}

/** Só para os testes. */
export function cancelarEnvioAgendado(): void {
  if (temporizador) clearTimeout(temporizador);
  temporizador = null;
}

export const haEnvioAgendado = (): boolean => temporizador != null;
