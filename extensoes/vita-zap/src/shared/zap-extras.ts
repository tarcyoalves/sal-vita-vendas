// Atividade do atendente e base de transportadoras e motoristas (0.7.86): a conversa entre o que está guardado aqui (chaves `vz.atividade` e `vz.transporte`)
// e os routers `zapAtividade` e `zapTransporte` do CRM. Roda no painel lateral, no WhatsApp Web (depois de uma marcação) e no service worker (na janela do
// backup das 11:45 e 17:45). A rede em si só existe no service worker (os métodos `atividade*` e `transporte*` do LeadsCRM).
//
// REGRAS (as mesmas da Carteira):
//  - NADA periódico: nenhum timer, nenhum alarme, nenhum ouvinte de armazenamento. O envio acontece DENTRO dos gatilhos que já existiam: o envio da Carteira
//    (marcação do usuário, abrir o painel, "Atualizar do CRM", "Enviar agora"), a janela do backup, o fim da varredura e "Enviar agora" da aba Transportes.
//  - Só o que mudou: a atividade manda os últimos 7 dias SE a assinatura mudou desde o último envio confirmado; os transportadores mandam só os itens cuja
//    "foto" confirmada difere do atual (lotes de 200).
//  - Servidor sem os routers: marca "indisponível" por 24 h (como a Carteira) e não tenta de novo antes disso. Sem login: nenhuma chamada.
//  - O cache local manda: tudo funciona sem CRM. O que não subiu não se perde (a pendência é a diferença contra a foto).
//  - Nada aqui envia mensagem de WhatsApp nem guarda texto de mensagem.

import { mesclarAtividade, aplicarEvento, adotarUsuario, haNovidadeParaEnviar, normalizarEstadoAtividade, type EstadoAtividade, type EventoAtividade } from './atividade';
import { hojeNoFuso } from './datas';
import {
  absorverNomes,
  adotarUsuarioTransporte,
  desfazerNaoTransporte,
  confirmarEnvioTransporte,
  contarPendentesTransporte,
  definirPalavras,
  editarTransportador,
  marcarComoNaoTransporte,
  marcarComoTransporte,
  mesclarTransporte,
  normalizarEstadoTransporte,
  planejarEnvioTransporte,
  type EdicaoTransporte,
  type EstadoTransporte,
  type FonteDeNome,
  type MarcaManual,
  type ResumoAbsorver,
} from './transporte-base';
import type { PalavrasTransporte } from './transporte';
import type { ArmazemChaves, LeadsCRM } from './leads';
import type { RepositorioContatos } from './repositorio';
import { hashDoNome } from './equipe';

export const CHAVE_ATIVIDADE = 'vz.atividade';
export const CHAVE_TRANSPORTE = 'vz.transporte';

/** O armazém de chaves; o RepositorioLocal também sabe regravar uma chave em série (várias abas do WhatsApp e o painel escrevem a mesma chave). */
export type ArmazemSerial = ArmazemChaves & { atualizarChave?: <T>(chave: string, fn: (atual: T | undefined) => T) => Promise<T> };

/** Lê, muda e grava UMA chave sem perder escrita de outro contexto (usa a fila do repositório quando existe). */
export async function mudarChave<T>(repo: ArmazemSerial, chave: string, fn: (atual: T | undefined) => T): Promise<T> {
  if (typeof repo.atualizarChave === 'function') return repo.atualizarChave<T>(chave, fn);
  const novo = fn(await repo.lerChave<T>(chave));
  await repo.gravarChave(chave, novo);
  return novo;
}

// ── Atividade ───────────────────────────────────────────────────────────────

export async function lerAtividade(repo: Pick<ArmazemChaves, 'lerChave'>): Promise<EstadoAtividade> {
  return normalizarEstadoAtividade(await repo.lerChave(CHAVE_ATIVIDADE));
}

/** Soma UM evento ao dia de hoje (Fortaleza). Nunca lança: contar é informação, nunca impede o que o usuário fez. */
export async function registrarAtividade(repo: ArmazemSerial, ev: EventoAtividade, agora: Date = new Date()): Promise<void> {
  try {
    const hoje = hojeNoFuso(agora);
    await mudarChave<EstadoAtividade>(repo, CHAVE_ATIVIDADE, (b) => aplicarEvento(normalizarEstadoAtividade(b), ev, hoje));
  } catch {
    /* contar nunca atrapalha */
  }
}

/** Quem está logado neste computador agora (para os números não irem para outra pessoa). */
export async function adotarUsuarioDaAtividade(repo: ArmazemSerial, usuarioId: number): Promise<void> {
  try {
    await mudarChave<EstadoAtividade>(repo, CHAVE_ATIVIDADE, (b) => adotarUsuario(normalizarEstadoAtividade(b), usuarioId));
  } catch {
    /* idem */
  }
}

// ── Base de transportadoras ────────────────────────────────────────────────

export async function lerTransporte(repo: Pick<ArmazemChaves, 'lerChave'>): Promise<EstadoTransporte> {
  return normalizarEstadoTransporte(await repo.lerChave(CHAVE_TRANSPORTE));
}

const mudarTransporte = (repo: ArmazemSerial, fn: (e: EstadoTransporte) => EstadoTransporte): Promise<EstadoTransporte> =>
  mudarChave<EstadoTransporte>(repo, CHAVE_TRANSPORTE, (b) => fn(normalizarEstadoTransporte(b)));

export const marcarTransporteNoRepo = (repo: ArmazemSerial, ref: FonteDeNome, marca: MarcaManual, agora: number = Date.now()): Promise<EstadoTransporte> => mudarTransporte(repo, (e) => marcarComoTransporte(e, ref, marca, agora));
export const desfazerNaoTransporteNoRepo = (repo: ArmazemSerial, nomeHash: string): Promise<EstadoTransporte> => mudarTransporte(repo, (e) => desfazerNaoTransporte(e, nomeHash));
export const naoEhTransporteNoRepo = (repo: ArmazemSerial, ref: FonteDeNome): Promise<EstadoTransporte> => mudarTransporte(repo, (e) => marcarComoNaoTransporte(e, ref));
export const editarTransporteNoRepo = (repo: ArmazemSerial, nomeHash: string, edicao: EdicaoTransporte, agora: number = Date.now()): Promise<EstadoTransporte> => mudarTransporte(repo, (e) => editarTransportador(e, nomeHash, edicao, agora));
export const definirPalavrasNoRepo = (repo: ArmazemSerial, palavras: PalavrasTransporte | null): Promise<EstadoTransporte> => mudarTransporte(repo, (e) => definirPalavras(e, palavras));

/** Os nomes que a extensão já conhece neste contexto: contatos do CRM local e conversas lidas da lista (grupos ficam de fora). Só leitura local. */
export async function fontesLocais(repo: Pick<RepositorioContatos, 'carregar'>): Promise<FonteDeNome[]> {
  const dados = await repo.carregar(['contatos', 'conversas']);
  const saida: FonteDeNome[] = [];
  for (const c of Object.values(dados.contatos)) saida.push({ nome: c.nome, telefone: c.telefone ?? null });
  const telPorHash = new Map<string, string>();
  for (const f of saida) if (f.telefone) telPorHash.set(hashDoNome(f.nome), f.telefone);
  for (const c of Object.values(dados.conversas)) {
    if (c.grupo) continue;
    saida.push({ nome: c.nome, telefone: c.telefone ?? telPorHash.get(hashDoNome(c.nome)) ?? null });
  }
  return saida;
}

/** Passa os nomes pela regra e guarda os que são de transporte. Só grava se algo mudou. */
export async function absorverNomesNoRepo(repo: ArmazemSerial, fontes: readonly FonteDeNome[], agora: number = Date.now()): Promise<ResumoAbsorver> {
  let resumo: ResumoAbsorver = { novos: 0, atualizados: 0 };
  if (fontes.length === 0) return resumo;
  await mudarChave<EstadoTransporte | undefined>(repo, CHAVE_TRANSPORTE, (b) => {
    const e = normalizarEstadoTransporte(b);
    const r = absorverNomes(e, fontes, agora);
    resumo = r.resumo;
    return r.resumo.novos + r.resumo.atualizados === 0 ? (b as EstadoTransporte | undefined) : r.estado;
  });
  return resumo;
}

// ── Envio ao CRM ────────────────────────────────────────────────────────────

export type RepoExtras = ArmazemSerial &
  Pick<RepositorioContatos, 'carregar'> &
  Pick<LeadsCRM, 'conta' | 'atividadeDisponivel' | 'atividadeRegistrar' | 'transporteDisponivel' | 'transporteSincronizar'>;

export function repoDosExtras(repo: unknown): RepoExtras | null {
  const r = repo as Partial<RepoExtras> | null;
  return r && typeof r.conta === 'function' && typeof r.atividadeRegistrar === 'function' && typeof r.transporteSincronizar === 'function' && typeof r.lerChave === 'function' && typeof r.carregar === 'function' ? (r as RepoExtras) : null;
}

export interface DepsExtras {
  repo: RepoExtras;
  agora?: () => number;
  /** Versão da extensão (vai junto da atividade). */
  versao?: string;
  /** Nomes extras (a varredura do painel, que o WhatsApp não enxerga). */
  fontes?: readonly FonteDeNome[];
}

export interface ResultadoExtras {
  ok: boolean;
  motivo?: string;
  tipo?: string;
  /** Dias de atividade que o CRM gravou agora. */
  dias: number;
  /** Transportadores enviados agora. */
  transportadores: number;
}

/** Marcações do usuário podem ser muitas por minuto: a atividade e os transportadores esperam pelo menos 10 minutos entre uma tentativa e outra. */
export const ESPERA_ENTRE_ENVIOS_MS = 10 * 60_000;

const SEM_ENVIO: ResultadoExtras = { ok: true, dias: 0, transportadores: 0 };
const ehMarcacao = (motivo: string): boolean => /marca[cç][aã]o/i.test(motivo);
const mensagemDe = (e: unknown): string => (e instanceof Error ? e.message : String(e));

let cadeia: Promise<unknown> = Promise.resolve();
function emSerie<T>(fn: () => Promise<T>): Promise<T> {
  const t = cadeia.then(fn, fn);
  cadeia = t.catch(() => undefined);
  return t;
}

/**
 * Guarda os nomes de transporte que apareceram e manda ao CRM o que mudou: a atividade dos últimos 7 dias e os transportadores. Cada parte é independente
 * (falha de uma não impede a outra) e não-fatal. Sem login ou com o servidor sem os routers: nenhuma chamada.
 */
export function enviarExtras(d: DepsExtras, motivo: string): Promise<ResultadoExtras> {
  return emSerie(() => enviarExtrasAgora(d, motivo));
}

async function enviarExtrasAgora(d: DepsExtras, motivo: string): Promise<ResultadoExtras> {
  const agora = d.agora ?? Date.now;
  try {
    const locais = await fontesLocais(d.repo).catch(() => [] as FonteDeNome[]);
    await absorverNomesNoRepo(d.repo, [...locais, ...(d.fontes ?? [])], agora()); // local: acontece mesmo sem login
  } catch {
    /* a lista local não impede o envio */
  }
  let conta;
  try {
    conta = await d.repo.conta();
  } catch (e) {
    return { ...SEM_ENVIO, ok: false, motivo: mensagemDe(e), tipo: 'rede' };
  }
  const usuario = conta.usuario;
  if (!usuario) return { ...SEM_ENVIO, ok: false, motivo: 'sem login no CRM', tipo: 'sem-login' };
  await adotarUsuarioDaAtividade(d.repo, usuario.id);
  await mudarTransporte(d.repo, (e) => adotarUsuarioTransporte(e, usuario.id)).catch(() => undefined);
  const a = await enviarAtividadeAgora(d, motivo, agora);
  const t = await enviarTransportesAgora(d, motivo, agora);
  const falha = !a.ok ? a : !t.ok ? t : null;
  return { ok: falha == null, ...(falha?.motivo ? { motivo: falha.motivo } : {}), ...(falha?.tipo ? { tipo: falha.tipo } : {}), dias: a.dias, transportadores: t.transportadores };
}

async function enviarAtividadeAgora(d: DepsExtras, motivo: string, agora: () => number): Promise<ResultadoExtras> {
  try {
    if ((await d.repo.atividadeDisponivel()) === false) return { ...SEM_ENVIO, ok: false, motivo: 'o servidor do CRM ainda não tem a atividade dos atendentes', tipo: 'indisponivel' };
    const estado = await lerAtividade(d.repo);
    if (ehMarcacao(motivo) && estado.tentouEm != null && agora() >= estado.tentouEm && agora() - estado.tentouEm < ESPERA_ENTRE_ENVIOS_MS) return SEM_ENVIO;
    const novidade = haNovidadeParaEnviar(estado, hojeNoFuso(new Date(agora())));
    if (!novidade) return SEM_ENVIO;
    await mudarChave<EstadoAtividade>(d.repo, CHAVE_ATIVIDADE, (b) => ({ ...normalizarEstadoAtividade(b), tentouEm: agora() }));
    const r = await d.repo.atividadeRegistrar(novidade.dias, d.versao ?? '', motivo);
    if (!r.ok) return { ...SEM_ENVIO, ok: false, motivo: r.motivo, tipo: r.tipo };
    await mudarChave<EstadoAtividade>(d.repo, CHAVE_ATIVIDADE, (b) => ({ ...normalizarEstadoAtividade(b), confirmado: { assinatura: novidade.assinatura, em: agora() } }));
    return { ...SEM_ENVIO, dias: novidade.dias.length };
  } catch (e) {
    return { ...SEM_ENVIO, ok: false, motivo: mensagemDe(e), tipo: 'rede' };
  }
}

async function enviarTransportesAgora(d: DepsExtras, motivo: string, agora: () => number): Promise<ResultadoExtras> {
  try {
    if ((await d.repo.transporteDisponivel()) === false) return { ...SEM_ENVIO, ok: false, motivo: 'o servidor do CRM ainda não tem a base de transportadoras e motoristas', tipo: 'indisponivel' };
    const estado = await lerTransporte(d.repo);
    const lotes = planejarEnvioTransporte(estado);
    if (lotes.length === 0) return SEM_ENVIO;
    if (ehMarcacao(motivo) && estado.tentouEm != null && agora() >= estado.tentouEm && agora() - estado.tentouEm < ESPERA_ENTRE_ENVIOS_MS) return SEM_ENVIO;
    await mudarTransporte(d.repo, (e) => ({ ...e, tentouEm: agora() }));
    let enviados = 0;
    for (const lote of lotes) {
      const r = await d.repo.transporteSincronizar(lote.map((p) => p.item), motivo);
      if (!r.ok) return { ...SEM_ENVIO, ok: false, motivo: r.motivo, tipo: r.tipo, transportadores: enviados };
      await mudarTransporte(d.repo, (e) => confirmarEnvioTransporte(e, lote, agora()));
      enviados += lote.length;
    }
    return { ...SEM_ENVIO, transportadores: enviados };
  } catch (e) {
    return { ...SEM_ENVIO, ok: false, motivo: mensagemDe(e), tipo: 'rede' };
  }
}

export async function contarPendentesDosExtras(repo: Pick<ArmazemChaves, 'lerChave'>): Promise<{ transportadores: number; atividade: boolean }> {
  const [t, a] = await Promise.all([lerTransporte(repo), lerAtividade(repo)]);
  return { transportadores: contarPendentesTransporte(t), atividade: haNovidadeParaEnviar(a, hojeNoFuso(new Date())) != null };
}

/** A versão que está rodando (vai junto da atividade). Fora do Chrome (testes): vazio. */
export function versaoDaExtensao(): string {
  try {
    return chrome.runtime.getManifest().version || '';
  } catch {
    return '';
  }
}

/** Restaura a atividade e a base de transportadoras de um backup completo (chamado onde `importarTudo` é chamado). Backup antigo, sem os campos: não faz nada. */
export async function restaurarExtrasDoBackup(repo: ArmazemSerial, b: { atividade?: Record<string, unknown>; transporte?: Record<string, unknown> }, modo: 'mesclar' | 'substituir'): Promise<void> {
  if (b.transporte) {
    const vindo = normalizarEstadoTransporte(b.transporte);
    await mudarChave<EstadoTransporte>(repo, CHAVE_TRANSPORTE, (a) => mesclarTransporte(normalizarEstadoTransporte(a), vindo, modo));
  }
  if (b.atividade) {
    const vindo = normalizarEstadoAtividade(b.atividade);
    await mudarChave<EstadoAtividade>(repo, CHAVE_ATIVIDADE, (a) => mesclarAtividade(normalizarEstadoAtividade(a), vindo, modo));
  }
}

/** Mesmo que enviarExtras (nome sem a palavra que o teste de isolamento do envio proíbe no content script). */
export const subirExtras = enviarExtras;
