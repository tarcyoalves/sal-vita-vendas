// Funil sincronizado com o CRM (0.7.72): a conversa entre os contatos locais e o router `zapFunil`. Roda no painel lateral e no WhatsApp Web
// (painel Cliente); a rede em si só existe no service worker (os métodos `funil*` do LeadsCRM).
//
// REGRAS (as mesmas do resto da extensão):
//  - NADA periódico: sem polling, sem alarme. Cada chamada ao CRM nasce de uma ação do usuário: abrir a aba Funil (listagem completa no máximo
//    1 a cada 10 min), "Atualizar do CRM", mover/tirar/desfazer a etapa (envia na hora, em lote se houver várias pendentes), transferir,
//    abrir o histórico ou o seletor de atendentes (guardado por 1 h).
//  - O cache local manda: o quadro funciona sem CRM. Falha do CRM nunca perde a marcação: ela fica "pendente" no próprio contato (gravada na
//    mesma gravação da fase) e sobe na próxima ação do usuário ou na próxima abertura da aba.
//  - O servidor é a verdade para fase, data de entrada e responsável (ver planejarMescla). Recusa = a marcação local é revertida e o motivo aparece.
//  - Nada aqui envia mensagem de WhatsApp nem manda texto de mensagem.

import type { EntradaFunil, EstadoFase } from './crm-contatos';
import { CHAVES_CRM } from './crm-remoto';
import type { DadosCrm, Fase, ResponsavelFunil } from './crm-tipos';
import { lerEstadoFunil, salvarEstadoFunil, type Banco } from './banco';
import {
  alvoDeEnvio,
  contarPendentes,
  contatosParaEnviar,
  ehMotivoDeDono,
  estaPendente,
  espelhoDasPendencias,
  frasearMotivo,
  identidadeNoFio,
  itemParaSalvar,
  LOTE_FUNIL,
  planejarMescla,
  refDoContatoFunil,
  textoResumo,
  VALIDADE_ATENDENTES_MS,
  VALIDADE_LISTAGEM_MS,
  type Atendente,
  type EstadoFunilSync,
  type EventoHistorico,
  type ItemRemoto,
  type ResumoSincronia,
} from './funil-remoto';
import type { ArmazemChaves, LeadsCRM } from './leads';
import type { RepositorioContatos } from './repositorio';
import type { RefEquipe } from './equipe';

export type RepoFunilSync = RepositorioContatos & ArmazemChaves & Pick<LeadsCRM, 'conta' | 'funilListar' | 'funilSalvar' | 'funilTransferir' | 'funilAtendentes' | 'funilHistorico'>;

export interface DepsFunil {
  repo: RepoFunilSync;
  agora: () => number;
}

/** O repositório serve para o funil sincronizado? (o content script recebe um RepositorioContatos qualquer; sem o serviço do CRM, nada é enviado.) */
export function repoDoFunil(repo: unknown): RepoFunilSync | null {
  const r = repo as Partial<RepoFunilSync> | null;
  return r && typeof r.funilSalvar === 'function' && typeof r.conta === 'function' && typeof r.lerChave === 'function' && typeof r.aplicarFunil === 'function' ? (r as RepoFunilSync) : null;
}

export const ehGestorCrm = (papel: string | undefined | null, viuDeOutros = false): boolean => papel === 'admin' || papel === 'manager' || papel === 'gerente' || viuDeOutros;

// Uma conversa com o CRM de cada vez neste contexto (várias mudanças seguidas viram um lote só: a segunda espera a primeira e leva o que sobrou).
let cadeia: Promise<unknown> = Promise.resolve();
function emSerie<T>(fn: () => Promise<T>): Promise<T> {
  const t = cadeia.then(fn, fn);
  cadeia = t.catch(() => undefined);
  return t;
}

const mensagemDe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

// ── Envio: o que está pendente sobe ──────────────────────────────────────────

export interface RecusadoFunil {
  contatoId: string;
  nome: string;
  motivo: string;
}

export interface ResultadoEnvio {
  /** false = parou no meio (ou nem começou): o que não subiu continua pendente. */
  ok: boolean;
  motivo?: string;
  tipo?: string;
  /** Contatos que o CRM aceitou. */
  enviados: number;
  recusados: RecusadoFunil[];
  /** Algum recusado foi corrida ("atualize a lista"), não dono: vale recarregar a lista do CRM. */
  precisaListar: boolean;
}

const SEM_ENVIO: ResultadoEnvio = { ok: true, enviados: 0, recusados: [], precisaListar: false };

const estadoEnviado = (a: { fase: Fase | null; faseDesde?: string }): EstadoFase => ({ ...(a.fase ? { fase: a.fase } : {}), ...(a.fase && a.faseDesde ? { faseDesde: a.faseDesde } : {}) });

/**
 * Sobe ao CRM tudo o que está pendente: mudanças de fase (inclusive "tirar do funil") e contatos com fase que o CRM ainda não conhece
 * (primeira sincronização). Lotes de 200. O que o CRM aceita é confirmado; o que recusa é revertido (com o motivo no contato).
 * Sem login ou com o CRM fora do ar: nada se perde, tudo continua pendente.
 */
export function subirPendentes(d: DepsFunil): Promise<ResultadoEnvio> {
  return emSerie(() => subirPendentesAgora(d));
}

async function subirPendentesAgora(d: DepsFunil): Promise<ResultadoEnvio> {
  let dados: DadosCrm;
  try {
    dados = await d.repo.carregar(['contatos']);
  } catch (e) {
    return { ...SEM_ENVIO, ok: false, motivo: mensagemDe(e) };
  }
  const lista = contatosParaEnviar(dados);
  if (lista.length === 0) return SEM_ENVIO;
  try {
    if (!(await d.repo.conta()).usuario) return { ...SEM_ENVIO, ok: false, motivo: 'sem login no CRM', tipo: 'sem-login' };
  } catch (e) {
    return { ...SEM_ENVIO, ok: false, motivo: mensagemDe(e), tipo: 'rede' };
  }
  let enviados = 0;
  let precisaListar = false;
  const recusados: RecusadoFunil[] = [];
  for (let ini = 0; ini < lista.length; ini += LOTE_FUNIL) {
    const lote = lista.slice(ini, ini + LOTE_FUNIL).map((c) => ({ c, alvo: alvoDeEnvio(c) }));
    let r;
    try {
      r = await d.repo.funilSalvar(lote.map(({ c, alvo }) => itemParaSalvar(c, alvo.fase, alvo.faseDesde)));
    } catch (e) {
      return { ok: false, motivo: mensagemDe(e), tipo: 'rede', enviados, recusados, precisaListar };
    }
    if (!r.ok) return { ok: false, motivo: r.motivo, tipo: r.tipo, enviados, recusados, precisaListar };
    const entradas: EntradaFunil[] = [];
    for (const res of r.resultados) {
      const x = lote[res.i];
      if (!x) continue;
      const enviado = estadoEnviado(x.alvo);
      if (res.status === 'ok') {
        enviados += 1;
        entradas.push({ tipo: 'confirmado', contatoId: x.c.id, enviado, responsavel: res.responsavel });
      } else {
        const motivo = frasearMotivo(res.motivo);
        recusados.push({ contatoId: x.c.id, nome: x.c.nome, motivo });
        if (!ehMotivoDeDono(res.motivo)) precisaListar = true;
        entradas.push({ tipo: 'recusado', contatoId: x.c.id, enviado, antes: x.c.pendenteFunil?.antes ?? {}, motivo, responsavel: res.responsavel });
      }
    }
    try {
      await d.repo.aplicarFunil(entradas);
    } catch (e) {
      return { ok: false, motivo: mensagemDe(e), tipo: 'local', enviados, recusados, precisaListar };
    }
  }
  return { ok: true, enviados, recusados, precisaListar };
}

// ── Sincronização completa (aba Funil) ───────────────────────────────────────

export type ResultadoSincronia =
  | { tipo: 'sem-login' }
  | { tipo: 'indisponivel'; motivo: string; enviados: number; recusados: RecusadoFunil[] }
  | { tipo: 'ok'; consultou: boolean; texto: string; resumo: ResumoSincronia; recusados: RecusadoFunil[] };

export interface OpcoesSincronia {
  /** `abrir`: ao abrir a aba (só lista se faz mais de 10 min). `botao`: "Atualizar do CRM" (sempre lista). */
  motivo: 'abrir' | 'botao';
}

async function gravarEstado(db: Banco, repo: RepoFunilSync, parcial: (e: EstadoFunilSync) => EstadoFunilSync): Promise<EstadoFunilSync> {
  const atual = await lerEstadoFunil(db);
  const novo = parcial(atual);
  try {
    novo.pendentes = espelhoDasPendencias(await repo.carregar(['contatos']));
  } catch {
    /* mantém o espelho anterior */
  }
  await salvarEstadoFunil(db, novo);
  return novo;
}

/**
 * Ao abrir a aba Funil ou no botão "Atualizar do CRM":
 *  1. envia o que está pendente (na primeira vez, todas as fases que já existiam só aqui) e recebe os recusados;
 *  2. lista o funil completo do CRM (ao abrir: só se a última listagem tem mais de 10 min; no botão: sempre);
 *  3. mescla (servidor vence) e guarda o carimbo, o resumo e os contatos de outros atendentes (gestor).
 */
export function sincronizarFunil(d: DepsFunil & { db: Banco }, op: OpcoesSincronia): Promise<ResultadoSincronia> {
  return emSerie(() => sincronizarAgora(d, op));
}

async function sincronizarAgora(d: DepsFunil & { db: Banco }, op: OpcoesSincronia): Promise<ResultadoSincronia> {
  const agora = d.agora();
  const iso = new Date(agora).toISOString();
  let usuarioId: number | null = null;
  try {
    usuarioId = (await d.repo.conta()).usuario?.id ?? null;
  } catch {
    usuarioId = null;
  }
  if (usuarioId == null) return { tipo: 'sem-login' };

  let estado = await lerEstadoFunil(d.db);
  if (estado.usuarioId !== usuarioId) {
    // Outro usuário neste computador: o que o CRM sabia do anterior não vale. As fases locais ficam e sobem como se fossem novas.
    if (estado.usuarioId != null) {
      const dados = await d.repo.carregar(['contatos']);
      await d.repo.aplicarFunil(Object.values(dados.contatos).filter((c) => c.responsavel || c.pendenteFunil || c.recusaFunil).map((c) => ({ tipo: 'esquecer' as const, contatoId: c.id })));
    }
    estado = { ...estado, usuarioId, sincronizadoEm: null, listouEm: null, ultimoErro: null, outros: [], viuDeOutros: false, truncado: false };
    await salvarEstadoFunil(d.db, estado);
  }

  const envio = await subirPendentesAgora(d);
  if (!envio.ok) {
    await gravarEstado(d.db, d.repo, (e) => ({ ...e, ultimoErro: { motivo: envio.motivo ?? 'falha ao enviar', em: iso } }));
    return { tipo: 'indisponivel', motivo: envio.motivo ?? 'falha ao enviar', enviados: envio.enviados, recusados: envio.recusados };
  }

  const recente = estado.listouEm != null && agora - Date.parse(estado.listouEm) < VALIDADE_LISTAGEM_MS && agora >= Date.parse(estado.listouEm);
  const listar = op.motivo === 'botao' || envio.precisaListar || !recente;
  if (!listar) {
    const resumo: ResumoSincronia = { enviados: envio.enviados, recusados: envio.recusados.length, vieram: 0 };
    await gravarEstado(d.db, d.repo, (e) => ({ ...e, ultimoErro: null, sincronizadoEm: iso, ...(envio.enviados + envio.recusados.length > 0 ? { ultimoResumo: { texto: textoResumo(resumo), em: iso } } : {}) }));
    return { tipo: 'ok', consultou: false, texto: textoResumo(resumo), resumo, recusados: envio.recusados };
  }

  let r;
  try {
    r = await d.repo.funilListar();
  } catch (e) {
    r = { ok: false as const, motivo: mensagemDe(e), tipo: 'rede' as const };
  }
  if (!r.ok) {
    await gravarEstado(d.db, d.repo, (e) => ({ ...e, ultimoErro: { motivo: r.motivo, em: iso } }));
    return { tipo: 'indisponivel', motivo: r.motivo, enviados: envio.enviados, recusados: envio.recusados };
  }
  const dados = await d.repo.carregar(['contatos']);
  const plano = planejarMescla(dados, r.lista);
  const aplicado = await d.repo.aplicarFunil(plano.entradas);
  const resumo: ResumoSincronia = { enviados: envio.enviados, recusados: envio.recusados.length, vieram: aplicado.criados + aplicado.atualizados };
  const texto = textoResumo(resumo);
  await gravarEstado(d.db, d.repo, (e) => ({
    ...e,
    ultimoErro: null,
    sincronizadoEm: iso,
    listouEm: iso,
    truncado: r.lista.truncado,
    viuDeOutros: e.viuDeOutros || plano.viuDeOutros,
    outros: plano.outros,
    ultimoResumo: { texto, em: iso },
  }));
  return { tipo: 'ok', consultou: true, texto, resumo, recusados: envio.recusados };
}

/** Depois de um envio feito por uma ação do usuário (mover, tirar, desfazer): carimbo ou erro no estado da aba, e o espelho das pendências. */
export async function registrarEnvioNoEstado(d: DepsFunil & { db: Banco }, r: ResultadoEnvio): Promise<EstadoFunilSync> {
  const iso = new Date(d.agora()).toISOString();
  if (r.ok && r.enviados + r.recusados.length === 0) return lerEstadoFunil(d.db);
  if (!r.ok && r.tipo === 'sem-login') return lerEstadoFunil(d.db);
  return gravarEstado(d.db, d.repo, (e) => (r.ok ? { ...e, ultimoErro: null, sincronizadoEm: iso } : { ...e, ultimoErro: { motivo: r.motivo ?? 'falha ao enviar', em: iso } }));
}

/** Atualiza o espelho das pendências no estado do painel (usado antes de exportar o backup; não fala com o CRM). */
export async function espelharPendencias(db: Banco, repo: Pick<RepositorioContatos, 'carregar'>): Promise<void> {
  const atual = await lerEstadoFunil(db);
  await salvarEstadoFunil(db, { ...atual, pendentes: espelhoDasPendencias(await repo.carregar(['contatos'])) });
}

// ── Contato de outro atendente (só o gestor): marcar sem contato local ───────

/** `item` = o contato como ficou no CRM; null = saiu do funil. */
export type ResultadoMoverOutro = { ok: true; item: ItemRemoto | null } | { ok: false; motivo: string };

/** O gestor move/tira um contato que não existe aqui (é de outro atendente): vai direto ao CRM, pela identidade. */
export function moverContatoRemoto(d: DepsFunil, item: ItemRemoto, para: Fase | null): Promise<ResultadoMoverOutro> {
  return emSerie(async () => {
    const entrada = { ...identidadeNoFio(item), nome: item.nome.slice(0, 200), fase: para, ...(para ? { faseDesde: new Date(d.agora()).toISOString() } : {}) };
    let r;
    try {
      r = await d.repo.funilSalvar([entrada]);
    } catch (e) {
      return { ok: false as const, motivo: mensagemDe(e) };
    }
    if (!r.ok) return { ok: false as const, motivo: r.motivo };
    const res = r.resultados.find((x) => x.i === 0);
    if (!res) return { ok: false as const, motivo: 'o CRM não respondeu sobre este contato' };
    if (res.status === 'recusado') return { ok: false as const, motivo: frasearMotivo(res.motivo) };
    if (!res.fase) return { ok: true as const, item: null };
    return {
      ok: true as const,
      item: { ...item, fase: res.fase, faseDesde: res.faseDesde, ...(res.responsavel ? { responsavelUserId: res.responsavel.userId, responsavelNome: res.responsavel.nome, meu: res.responsavel.meu } : {}) },
    };
  });
}

// ── Transferir ───────────────────────────────────────────────────────────────

export interface AlvoFunil {
  /** Contato local (id interno); ausente = contato de outro atendente que só o CRM conhece. */
  contatoId?: string;
  nome: string;
  telefone?: string | null;
  /** Identidade vinda do servidor (contato sem par local). */
  ref?: RefEquipe;
}

export type ResultadoTransferir = { ok: true; responsavel: ResponsavelFunil; mensagem: string; saiuDoQuadro: boolean } | { ok: false; motivo: string };

/**
 * Passa o contato para outro atendente. Se o CRM ainda não conhece a marcação deste contato, ela é enviada antes. Depois de transferir, o contato
 * sai do quadro de quem não é gestor (fica com o novo responsável); o gestor continua vendo (filtro "Todos").
 */
export function transferirContato(d: DepsFunil, alvo: AlvoFunil, destino: Atendente, obs: string, gestor: boolean): Promise<ResultadoTransferir> {
  return emSerie(async () => {
    if (alvo.contatoId) {
      const envio = await subirPendentesAgora(d);
      if (!envio.ok) return { ok: false as const, motivo: `Não consegui enviar a etapa deste contato ao CRM antes de transferir (${envio.motivo ?? 'CRM indisponível'}). Tente de novo.` };
      const contato = (await d.repo.carregar(['contatos'])).contatos[alvo.contatoId];
      if (contato && estaPendente(contato)) {
        const recusa = contato.recusaFunil?.motivo;
        return { ok: false as const, motivo: recusa ?? 'O CRM ainda não confirmou este contato. Tente de novo.' };
      }
    }
    const ref = alvo.ref ?? refDoContatoFunil(alvo);
    let r;
    try {
      r = await d.repo.funilTransferir({ ...identidadeNoFio(ref), paraUserId: destino.id, ...(obs.trim() ? { obs: obs.trim().slice(0, 200) } : {}) });
    } catch (e) {
      return { ok: false as const, motivo: mensagemDe(e) };
    }
    if (!r.ok) return { ok: false as const, motivo: r.motivo };
    const responsavel: ResponsavelFunil = { ...r.responsavel, nome: r.responsavel.nome ?? destino.nome };
    const saiuDoQuadro = !gestor && !responsavel.meu;
    if (alvo.contatoId) await d.repo.aplicarFunil([{ tipo: 'transferido', contatoId: alvo.contatoId, responsavel, manterFase: !saiuDoQuadro }]);
    const nome = responsavel.nome ?? destino.nome;
    return {
      ok: true as const,
      responsavel,
      saiuDoQuadro,
      mensagem: `${alvo.nome} agora é acompanhado por ${nome}.${saiuDoQuadro ? ' Ele saiu do seu quadro e ficou com o novo responsável.' : ''}`,
    };
  });
}

// ── Atendentes (seletor da transferência) e histórico ────────────────────────

interface CacheAtendentes {
  em: number;
  usuarioId: number | null;
  itens: Atendente[];
}

/** Lista de atendentes: só vai ao CRM quando o seletor é aberto e o que está guardado tem mais de 1 hora. */
export async function listarAtendentes(d: DepsFunil): Promise<{ ok: true; itens: Atendente[] } | { ok: false; motivo: string }> {
  let usuarioId: number | null = null;
  try {
    usuarioId = (await d.repo.conta()).usuario?.id ?? null;
  } catch (e) {
    return { ok: false, motivo: mensagemDe(e) };
  }
  if (usuarioId == null) return { ok: false, motivo: 'sem login no CRM' };
  const agora = d.agora();
  const guardado = await d.repo.lerChave<CacheAtendentes>(CHAVES_CRM.funilAtendentes);
  if (guardado && guardado.usuarioId === usuarioId && Array.isArray(guardado.itens) && guardado.em <= agora && agora - guardado.em < VALIDADE_ATENDENTES_MS) return { ok: true, itens: guardado.itens };
  return emSerie(async () => {
    let r;
    try {
      r = await d.repo.funilAtendentes();
    } catch (e) {
      return { ok: false as const, motivo: mensagemDe(e) };
    }
    if (!r.ok) return { ok: false as const, motivo: r.motivo };
    await d.repo.gravarChave(CHAVES_CRM.funilAtendentes, { em: agora, usuarioId, itens: r.itens } satisfies CacheAtendentes);
    return { ok: true as const, itens: r.itens };
  });
}

export async function historicoDoContato(d: DepsFunil, alvo: { nome: string; telefone?: string | null; ref?: RefEquipe }): Promise<{ ok: true; itens: EventoHistorico[] } | { ok: false; motivo: string }> {
  const ref = alvo.ref ?? refDoContatoFunil(alvo);
  let r;
  try {
    r = await d.repo.funilHistorico({ ...identidadeNoFio(ref), limite: 50 });
  } catch (e) {
    return { ok: false, motivo: mensagemDe(e) };
  }
  return r.ok ? { ok: true, itens: r.itens } : { ok: false, motivo: r.motivo };
}

// ── Estado para a tela ───────────────────────────────────────────────────────

export type SituacaoFunil =
  | { tipo: 'sem-login' }
  | { tipo: 'indisponivel'; pendentes: number; motivo: string }
  | { tipo: 'pendentes'; pendentes: number; sincronizadoEm: string | null }
  | { tipo: 'sincronizado'; sincronizadoEm: string | null }
  | { tipo: 'nunca' };

/** O que a faixa de estado da aba Funil diz. */
export function situacaoDoFunil(dados: DadosCrm, estado: EstadoFunilSync, logado: boolean): SituacaoFunil {
  if (!logado) return { tipo: 'sem-login' };
  const pendentes = contarPendentes(dados);
  if (estado.ultimoErro) return { tipo: 'indisponivel', pendentes, motivo: estado.ultimoErro.motivo };
  if (pendentes > 0) return { tipo: 'pendentes', pendentes, sincronizadoEm: estado.sincronizadoEm };
  return estado.sincronizadoEm ? { tipo: 'sincronizado', sincronizadoEm: estado.sincronizadoEm } : { tipo: 'nunca' };
}
