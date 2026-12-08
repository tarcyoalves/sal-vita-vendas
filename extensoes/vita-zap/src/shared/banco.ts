// Armazenamento local (IndexedDB da extensão). Nada sai do computador na fase 1.
// Backup/migração: exportarTudo / importarTudo (JSON).

import { sanearDados } from './crm-store';
import { normalizarEstadoAtividade } from './atividade';
import { normalizarEstadoTransporte } from './transporte-base';
import { openDB, type DBSchema, type IDBPDatabase } from 'idb';
import { acharEnvioDaResposta, comResposta, idsParaPodarEnvios, type EnvioDoTexto } from './resultado-texto';
import { type AcaoIa, type Julgamento, type MarcoOrientacoes, idsAcoesParaPodar, idsParaPodar } from './automaticos';
import type { AnexoGuardado } from './anexos';
import { normalizarEstadoBackupAuto, type EstadoBackupAuto } from './backup-automatico';
import { normalizarEstadoBackupCrm, type EstadoBackupCrm } from './backup-crm';
import type { Campanha } from './campanha';
import { bloqueioVigente, ehDefinitivo } from './bloqueio';
import { normalizarConversasMinhas, type ConversaMinha } from './conversa-minha';
import type { ContatoVarrido } from './contatos';
import { normalizarEstadoRetornos, type EstadoRetornos } from './retorno-sugerido';
import { diasDesdeUltima, estimarLimiteHistorico, fundirContato, marcarAusentes, temMemoriaDeConversa } from './memoria-contato';
import { VERSAO_BACKUP, type Backup, type BackupArquivo, type Envio, type NaoEnviar } from './exportar';
import { normalizarEstadoFunil, paraBackup, type EstadoFunilSync } from './funil-remoto';
import { backupDaCarteira, type BackupCarteira } from './carteira-remoto';
import { normalizarConfigSugestoes, type ConfigSugestoes } from './sugestoes';
import { mesclarBackupTriagem, normalizarEstadoTriagem, paraBackupTriagem, type EstadoTriagem } from './triagem-estado';
import { normalizarConfigFollowup, type ConfigFollowup, type Followup } from './followup';
import { normalizarEstadoPedidos, type EstadoPedidos } from './pedido-ia';
import { normalizarConfig, type ConfigPolitica } from './politica';
import { normalizarConfigReativacao, type ConfigReativacao, type Reativacao } from './reativacao';

interface EsquemaVitaZap extends DBSchema {
  contatos: { key: string; value: ContatoVarrido };
  campanhas: { key: string; value: Campanha };
  envios: { key: string; value: Envio; indexes: { porChave: string; porCampanha: string } };
  naoEnviar: { key: string; value: NaoEnviar };
  config: { key: string; value: { id: 'politica'; valor: ConfigPolitica } };
  /** Follow-up (v0.7.54): um registro por contato/campanha de origem (`${campanhaId}:${chave}`). */
  followups: { key: string; value: Followup };
  followupConfig: { key: string; value: { id: 'followup'; valor: ConfigFollowup } | { id: 'reativacao'; valor: ConfigReativacao } | { id: 'pedidos'; valor: EstadoPedidos } | { id: 'historico'; valor: { avisadoEm: string } } | { id: 'equipe'; valor: EstadoEquipe } | { id: 'aprovacaoPlacar'; valor: MarcoOrientacoes } | { id: 'conversasMinhas'; valor: ConversaMinha[] } | { id: 'backupAuto'; valor: EstadoBackupAuto } | { id: 'backupCrm'; valor: EstadoBackupCrm } | { id: 'funil'; valor: EstadoFunilSync } | { id: 'sugestoes'; valor: ConfigSugestoes } | { id: 'triagem'; valor: EstadoTriagem } | { id: 'retornos'; valor: EstadoRetornos } };
  /** Reativação por inatividade (v0.7.56): um registro por contato (chave = nome normalizado). */
  reativacoes: { key: string; value: Reativacao };
  /** Modo Observação (v0.7.59): o que a IA faria + o julgamento do dono. Loja nova, aditiva. */
  julgamentos: { key: string; value: Julgamento };
  /** "O que a IA fez" (v0.7.59): cada ação automática, com como desfazer. Loja nova, aditiva. */
  acoesIa: { key: string; value: AcaoIa };
  /** Resultado por texto (v0.7.60): um registro por envio de texto do dono (hash do modelo + se respondeu). Só local. Loja nova, aditiva. */
  resultadosTexto: { key: string; value: EnvioDoTexto };
  /** Anexos da campanha (v0.7.65): os Blobs. Loja nova, aditiva, FORA do backup (a campanha só leva os metadados). */
  anexos: { key: string; value: AnexoGuardado; indexes: { porCampanha: string } };
}

/** Estado da sincronização com a equipe (v0.7.60). Fica em followupConfig, id 'equipe'. */
export interface EstadoEquipe {
  /** Envios locais até este instante (ISO) já subiram ao CRM. null = nunca: a primeira sincronização manda os dos últimos dias. */
  enviosAte: string | null;
  /** Última sincronização bem-sucedida (ISO). */
  sincronizadoEm: string | null;
}

export const NOME_BANCO = 'vita-zap';
const VERSAO_BANCO = 6;

export type Banco = IDBPDatabase<EsquemaVitaZap>;

export function abrirBanco(nome: string = NOME_BANCO): Promise<Banco> {
  return openDB<EsquemaVitaZap>(nome, VERSAO_BANCO, {
    upgrade(db, versaoAnterior) {
      if (versaoAnterior < 1) {
        db.createObjectStore('contatos', { keyPath: 'chave' });
        db.createObjectStore('campanhas', { keyPath: 'id' });
        const envios = db.createObjectStore('envios', { keyPath: 'id' });
        envios.createIndex('porChave', 'chave');
        envios.createIndex('porCampanha', 'campanhaId');
        db.createObjectStore('naoEnviar', { keyPath: 'chave' });
        db.createObjectStore('config', { keyPath: 'id' });
      }
      // v2 (0.7.54): follow-up. Só ACRESCENTA lojas; nada do que já existe muda.
      if (versaoAnterior < 2) {
        db.createObjectStore('followups', { keyPath: 'id' });
        db.createObjectStore('followupConfig', { keyPath: 'id' });
      }
      // v3 (0.7.56): reativação. Só ACRESCENTA uma loja (a configuração dela fica em followupConfig, id 'reativacao').
      if (versaoAnterior < 3) {
        db.createObjectStore('reativacoes', { keyPath: 'chave' });
      }
      // v4 (0.7.59): modo Observação e "O que a IA fez". Só ACRESCENTA duas lojas; nada do que já existe muda.
      if (versaoAnterior < 4) {
        db.createObjectStore('julgamentos', { keyPath: 'id' });
        db.createObjectStore('acoesIa', { keyPath: 'id' });
      }
      // v5 (0.7.60): resultado por texto. Só ACRESCENTA uma loja; nada do que já existe muda (o estado da sincronização com a equipe fica em followupConfig, id 'equipe').
      if (versaoAnterior < 5) {
        db.createObjectStore('resultadosTexto', { keyPath: 'id' });
      }
      // v6 (0.7.65): anexos da campanha. Só ACRESCENTA uma loja; nada do que já existe muda.
      if (versaoAnterior < 6) {
        const anexos = db.createObjectStore('anexos', { keyPath: 'id' });
        anexos.createIndex('porCampanha', 'campanhaId');
      }
    },
  });
}

// ── Contatos ─────────────────────────────────────────────────────────────────

export interface OpcoesSalvarContatos {
  /**
   * A varredura leu a lista INTEIRA (sem termo de busca) até o fim: quem já teve conversa e não apareceu saiu do WhatsApp Web e ganha a marca
   * `saiuDoWhatsappEm`. Com termo de busca ou varredura parada no meio, a ausência não prova nada: nada é marcado por ausência.
   */
  listaCompleta?: boolean;
  agora?: Date;
}

/**
 * Grava os contatos da varredura FUNDINDO com o que já estava guardado (0.7.82): quem já teve conversa com data nunca volta a "sem conversa, sem data"
 * só porque a varredura o viu apenas em "Contatos" (ver memoria-contato.ts). Tudo numa transação só.
 */
export async function salvarContatos(db: Banco, contatos: ContatoVarrido[], opcoes: OpcoesSalvarContatos = {}): Promise<void> {
  const agora = opcoes.agora ?? new Date();
  const tx = db.transaction('contatos', 'readwrite');
  const existentes = await tx.store.getAll();
  const porChave = new Map(existentes.map((c) => [c.chave, c] as const));
  const limite = estimarLimiteHistorico(existentes, agora).dias;
  const gravar: ContatoVarrido[] = [];
  for (const novo of contatos) {
    const antigo = porChave.get(novo.chave);
    // Só em "Contatos" numa busca com termo: marca "saiu" se a data guardada já passou do limite do histórico (a busca corta as conversas recentes).
    const marcarSaida = opcoes.listaCompleta === true || (antigo != null && temMemoriaDeConversa(antigo) && (diasDesdeUltima(antigo, agora) ?? 0) > limite);
    gravar.push(fundirContato(antigo, novo, { marcarSaida }));
  }
  if (opcoes.listaCompleta === true && contatos.length > 0) {
    const varridoEm = contatos.reduce((m, c) => (c.varridoEm > m ? c.varridoEm : m), '') || agora.toISOString();
    const vistos = new Set(contatos.map((c) => c.chave));
    gravar.push(...marcarAusentes(existentes, vistos, varridoEm));
  }
  await Promise.all([...gravar.map((c) => tx.store.put(c)), tx.done]);
}

export function listarContatos(db: Banco): Promise<ContatoVarrido[]> {
  return db.getAll('contatos');
}

/**
 * "Limpar lista" da aba Varredura. Por padrão PRESERVA a memória: quem já teve conversa com data fica (é o histórico que o WhatsApp Web já não mostra) e
 * só o resto (contatos da agenda, grupos, só número, sem data) sai. `tudo: true` apaga também a memória (só com confirmação explícita na tela).
 * Devolve quantos registros foram apagados e quantos ficaram.
 */
export async function limparContatos(db: Banco, opcoes: { tudo?: boolean } = {}): Promise<{ apagados: number; mantidos: number }> {
  const tx = db.transaction('contatos', 'readwrite');
  const todos = await tx.store.getAll();
  const apagar = opcoes.tudo === true ? todos : todos.filter((c) => !(temMemoriaDeConversa(c) && !c.pareceGrupo && !c.soNumero));
  await Promise.all([...apagar.map((c) => tx.store.delete(c.chave)), tx.done]);
  return { apagados: apagar.length, mantidos: todos.length - apagar.length };
}

// ── Campanhas ────────────────────────────────────────────────────────────────

export async function salvarCampanha(db: Banco, c: Campanha): Promise<void> {
  await db.put('campanhas', c);
}

export function lerCampanha(db: Banco, id: string): Promise<Campanha | undefined> {
  return db.get('campanhas', id);
}

export async function listarCampanhas(db: Banco): Promise<Campanha[]> {
  const todas = await db.getAll('campanhas');
  return todas.sort((a, b) => b.criadaEm.localeCompare(a.criadaEm));
}

/** Apaga a campanha E os arquivos anexados a ela (uma transação só). */
export async function apagarCampanha(db: Banco, id: string): Promise<void> {
  const tx = db.transaction(['campanhas', 'anexos'], 'readwrite');
  const chaves = await tx.objectStore('anexos').index('porCampanha').getAllKeys(id);
  await Promise.all([tx.objectStore('campanhas').delete(id), ...chaves.map((k) => tx.objectStore('anexos').delete(k)), tx.done]);
}

// ── Anexos da campanha (v0.7.65) ─────────────────────────────────────────────

/** Guarda os arquivos de uma campanha (troca tudo o que ela tinha). */
export async function guardarAnexos(db: Banco, campanhaId: string, arquivos: ReadonlyArray<{ anexoId: string; nome: string; tipo: string; blob: Blob }>): Promise<void> {
  const tx = db.transaction('anexos', 'readwrite');
  const antigos = await tx.store.index('porCampanha').getAllKeys(campanhaId);
  await Promise.all([
    ...antigos.map((k) => tx.store.delete(k)),
    ...arquivos.map((a) => tx.store.put({ id: `${campanhaId}:${a.anexoId}`, campanhaId, anexoId: a.anexoId, nome: a.nome, tipo: a.tipo, tamanho: a.blob.size, blob: a.blob })),
    tx.done,
  ]);
}

export function lerAnexoGuardado(db: Banco, campanhaId: string, anexoId: string): Promise<AnexoGuardado | undefined> {
  return db.get('anexos', `${campanhaId}:${anexoId}`);
}

export async function apagarAnexosDaCampanha(db: Banco, campanhaId: string): Promise<void> {
  const tx = db.transaction('anexos', 'readwrite');
  const chaves = await tx.store.index('porCampanha').getAllKeys(campanhaId);
  await Promise.all([...chaves.map((k) => tx.store.delete(k)), tx.done]);
}

// ── Envios ───────────────────────────────────────────────────────────────────

/**
 * Registra um envio. O id `${campanhaId}:${chave}` torna o registro idempotente: o mesmo
 * contato nunca conta duas vezes na mesma campanha. Devolve false se já existia.
 */
export async function registrarEnvio(db: Banco, envio: Omit<Envio, 'id'>): Promise<boolean> {
  const id = `${envio.campanhaId}:${envio.chave}`;
  const tx = db.transaction('envios', 'readwrite');
  const existe = await tx.store.get(id);
  if (existe) {
    await tx.done;
    return false;
  }
  await tx.store.put({ ...envio, id });
  await tx.done;
  return true;
}

export function listarEnvios(db: Banco): Promise<Envio[]> {
  return db.getAll('envios');
}

// ── Não enviar mais ──────────────────────────────────────────────────────────

// Quem quer saber quando alguém marca "não enviar mais" aqui (a sincronização com a equipe sobe a marcação logo, v0.7.60).
const ouvintesNaoEnviar = new Set<() => void>();
export function aoMarcarNaoEnviar(fn: () => void): () => void {
  ouvintesNaoEnviar.add(fn);
  return () => void ouvintesNaoEnviar.delete(fn);
}

/**
 * `semAvisar`: a própria sincronização com a equipe está gravando (não precisa subir de novo).
 * Definitivo vence pausa: sobre um definitivo nada muda; sobre uma pausa, o definitivo (IA, equipe, "Nunca mais") a substitui; pausa sobre
 * pausa vale a que termina depois. A pausa nunca avisa a sincronização (não sobe ao CRM).
 */
export async function marcarNaoEnviar(db: Banco, item: NaoEnviar, opcoes: { semAvisar?: boolean } = {}): Promise<void> {
  const atual = await db.get('naoEnviar', item.chave);
  if (atual) {
    if (ehDefinitivo(atual)) return;
    if (!ehDefinitivo(item) && Date.parse(item.ate ?? '') <= Date.parse(atual.ate ?? '')) return;
  }
  await db.put('naoEnviar', item);
  if (opcoes.semAvisar !== true && ehDefinitivo(item)) for (const fn of [...ouvintesNaoEnviar]) fn();
}

/** Troca o registro (edição de prazo/observação pela lista). Definitivo novo avisa a sincronização (precisa subir ao CRM). */
export async function salvarNaoEnviar(db: Banco, item: NaoEnviar): Promise<void> {
  await db.put('naoEnviar', item);
  if (ehDefinitivo(item) && item.crm !== true) for (const fn of [...ouvintesNaoEnviar]) fn();
}

export async function desmarcarNaoEnviar(db: Banco, chave: string): Promise<void> {
  await db.delete('naoEnviar', chave);
}

/** Quem BLOQUEIA agora: os definitivos (inclusive registros antigos) e as pausas ainda vigentes. É o que todo filtro, motor e executor usam. */
export async function listarNaoEnviar(db: Banco, agora: Date = new Date()): Promise<NaoEnviar[]> {
  return (await db.getAll('naoEnviar')).filter((n) => bloqueioVigente(n, agora));
}

/** Todos os registros, inclusive pausas vencidas (a lista da aba Dados e o backup). */
export function listarNaoEnviarTodos(db: Banco): Promise<NaoEnviar[]> {
  return db.getAll('naoEnviar');
}

/** Só os definitivos: o que a sincronização com a equipe (CRM) conhece. A pausa vale só neste computador. */
export async function listarNaoEnviarDefinitivos(db: Banco): Promise<NaoEnviar[]> {
  return (await db.getAll('naoEnviar')).filter(ehDefinitivo);
}

// ── Configuração ─────────────────────────────────────────────────────────────

export async function lerConfig(db: Banco): Promise<ConfigPolitica> {
  const r = await db.get('config', 'politica');
  return normalizarConfig(r?.valor);
}

export async function salvarConfig(db: Banco, cfg: ConfigPolitica): Promise<ConfigPolitica> {
  const valor = normalizarConfig(cfg);
  await db.put('config', { id: 'politica', valor });
  return valor;
}

// ── Follow-up ────────────────────────────────────────────────────────────────

export async function salvarFollowups(db: Banco, itens: ReadonlyArray<Followup>): Promise<void> {
  if (itens.length === 0) return;
  const tx = db.transaction('followups', 'readwrite');
  await Promise.all([...itens.map((f) => tx.store.put(f)), tx.done]);
}

export async function apagarFollowup(db: Banco, id: string): Promise<void> {
  await db.delete('followups', id);
}

export function listarFollowups(db: Banco): Promise<Followup[]> {
  return db.getAll('followups');
}

export async function lerConfigFollowup(db: Banco): Promise<ConfigFollowup> {
  const r = await db.get('followupConfig', 'followup');
  return normalizarConfigFollowup(r?.id === 'followup' ? r.valor : undefined);
}

export async function salvarConfigFollowup(db: Banco, cfg: ConfigFollowup): Promise<ConfigFollowup> {
  const valor = normalizarConfigFollowup(cfg);
  await db.put('followupConfig', { id: 'followup', valor });
  return valor;
}

// ── Reativação por inatividade ───────────────────────────────────────────────

export async function salvarReativacoes(db: Banco, itens: ReadonlyArray<Reativacao>): Promise<void> {
  if (itens.length === 0) return;
  const tx = db.transaction('reativacoes', 'readwrite');
  await Promise.all([...itens.map((r) => tx.store.put(r)), tx.done]);
}

export function listarReativacoes(db: Banco): Promise<Reativacao[]> {
  return db.getAll('reativacoes');
}

export function lerReativacao(db: Banco, chave: string): Promise<Reativacao | undefined> {
  return db.get('reativacoes', chave);
}

export async function apagarReativacao(db: Banco, chave: string): Promise<void> {
  await db.delete('reativacoes', chave);
}

export async function lerConfigReativacao(db: Banco): Promise<ConfigReativacao> {
  const r = await db.get('followupConfig', 'reativacao');
  return normalizarConfigReativacao(r?.id === 'reativacao' ? r.valor : undefined);
}

export async function salvarConfigReativacao(db: Banco, cfg: ConfigReativacao): Promise<ConfigReativacao> {
  const valor = normalizarConfigReativacao(cfg);
  await db.put('followupConfig', { id: 'reativacao', valor });
  return valor;
}

// ── Aviso "histórico sumindo" (v0.7.59): em que dia o service worker já avisou (no máximo um aviso por dia). Fica em followupConfig. ──

export async function lerAvisoHistorico(db: Banco): Promise<string | null> {
  const r = await db.get('followupConfig', 'historico');
  return r?.id === 'historico' && typeof r.valor.avisadoEm === 'string' ? r.valor.avisadoEm : null;
}

export async function salvarAvisoHistorico(db: Banco, dia: string): Promise<void> {
  await db.put('followupConfig', { id: 'historico', valor: { avisadoEm: dia } });
}

// ── Modo Observação: o que a IA faria (v0.7.59) ──────────────────────────────

/** Guarda a decisão como "pendente de julgamento". Idempotente: a mesma decisão (mesmo id) nunca vira dois itens. Poda o excesso. */
export async function registrarDecisao(db: Banco, j: Julgamento): Promise<boolean> {
  const tx = db.transaction('julgamentos', 'readwrite');
  const existe = await tx.store.get(j.id);
  if (!existe) await tx.store.put(j);
  await tx.done;
  if (existe) return false;
  await podarJulgamentos(db);
  return true;
}

export function listarJulgamentos(db: Banco): Promise<Julgamento[]> {
  return db.getAll('julgamentos');
}

export async function salvarJulgamento(db: Banco, j: Julgamento): Promise<void> {
  await db.put('julgamentos', j);
}

export async function podarJulgamentos(db: Banco): Promise<void> {
  const apagar = idsParaPodar(await db.getAll('julgamentos'));
  if (apagar.length === 0) return;
  const tx = db.transaction('julgamentos', 'readwrite');
  await Promise.all([...apagar.map((id) => tx.store.delete(id)), tx.done]);
}

// ── "O que a IA fez" (v0.7.59) ────────────────────────────────────────────────

/** Registra a ação (idempotente por id: o mesmo envio notificado várias vezes vira um registro só). */
export async function registrarAcaoIa(db: Banco, a: AcaoIa): Promise<boolean> {
  const tx = db.transaction('acoesIa', 'readwrite');
  const existe = await tx.store.get(a.id);
  if (!existe) await tx.store.put(a);
  await tx.done;
  if (existe) return false;
  const apagar = idsAcoesParaPodar(await db.getAll('acoesIa'));
  if (apagar.length > 0) {
    const t2 = db.transaction('acoesIa', 'readwrite');
    await Promise.all([...apagar.map((id) => t2.store.delete(id)), t2.done]);
  }
  return true;
}

export async function listarAcoesIa(db: Banco): Promise<AcaoIa[]> {
  return (await db.getAll('acoesIa')).sort((a, b) => b.criadoEm.localeCompare(a.criadoEm));
}

export async function salvarAcaoIa(db: Banco, a: AcaoIa): Promise<void> {
  await db.put('acoesIa', a);
}

// ── Aprovação do placar × Orientações para a IA (v0.7.62). Fica em followupConfig, id 'aprovacaoPlacar': sem versão nova do banco. ──

export async function lerMarcoOrientacoes(db: Banco): Promise<MarcoOrientacoes | null> {
  const r = await db.get('followupConfig', 'aprovacaoPlacar');
  const v = r?.id === 'aprovacaoPlacar' ? r.valor : undefined;
  if (!v || typeof v.orientacoesHash !== 'string') return null;
  return { orientacoesHash: v.orientacoesHash, desde: typeof v.desde === 'string' ? v.desde : null, legado: v.legado === true };
}

export async function salvarMarcoOrientacoes(db: Banco, marco: MarcoOrientacoes): Promise<void> {
  await db.put('followupConfig', { id: 'aprovacaoPlacar', valor: marco });
}

// ── "Conversa minha conferida" (v0.7.67) ─────────────────────────────────────
// Por contato (chave): a conversa aberta tem mensagem nossa? Fica em followupConfig, id 'conversasMinhas': ADITIVO, sem versão nova do banco.

export async function listarConversasMinhas(db: Banco): Promise<ConversaMinha[]> {
  const r = await db.get('followupConfig', 'conversasMinhas');
  return normalizarConversasMinhas(r?.id === 'conversasMinhas' ? r.valor : undefined);
}

/** Grava as conferências (a mais recente de cada chave vence). Uma transação: leitura e escrita sem nada no meio. */
export async function salvarConversasMinhas(db: Banco, itens: ReadonlyArray<ConversaMinha>): Promise<void> {
  if (itens.length === 0) return;
  const tx = db.transaction('followupConfig', 'readwrite');
  const r = await tx.store.get('conversasMinhas');
  const mapa = new Map(normalizarConversasMinhas(r?.id === 'conversasMinhas' ? r.valor : undefined).map((c) => [c.chave, c] as const));
  for (const c of normalizarConversasMinhas(itens)) {
    const atual = mapa.get(c.chave);
    if (!atual || c.conferidoEm >= atual.conferidoEm) mapa.set(c.chave, c);
  }
  await tx.store.put({ id: 'conversasMinhas', valor: [...mapa.values()] });
  await tx.done;
}

// ── Pedir à IA (v0.7.57) ─────────────────────────────────────────────────────
// Pedidos salvos + o último resultado para revisão. Fica na loja `followupConfig` (id 'pedidos'): sem versão nova do banco.

export async function lerPedidos(db: Banco): Promise<EstadoPedidos> {
  const r = await db.get('followupConfig', 'pedidos');
  return normalizarEstadoPedidos(r?.id === 'pedidos' ? r.valor : undefined);
}

export async function salvarPedidos(db: Banco, estado: EstadoPedidos): Promise<EstadoPedidos> {
  const valor = normalizarEstadoPedidos(estado);
  await db.put('followupConfig', { id: 'pedidos', valor });
  return valor;
}

// ── Backup ───────────────────────────────────────────────────────────────────

/**
 * 0.7.79: as anotações do CRM da extensão (contatos com etiquetas, notas e fase; catálogo de etiquetas; lembretes; respostas rápidas) moram no
 * chrome.storage, não no IndexedDB, e NÃO entravam no backup completo (só no arquivo "Exportar dados do CRM"). Agora entram. Sem chrome.storage
 * (testes) ou com qualquer erro, o backup sai sem elas (nunca falha por causa disto).
 */
async function lerCarteiraParaBackup(): Promise<BackupCarteira | null> {
  try {
    const g = (globalThis as { chrome?: { storage?: { local?: { get: (k: string[]) => Promise<Record<string, unknown>> } } } }).chrome;
    if (!g?.storage?.local) return null;
    const bruto = await g.storage.local.get(['vz.contatos', 'vz.etiquetas', 'vz.crm.carteiraEstado']);
    const s = sanearDados({ contatos: bruto['vz.contatos'], etiquetas: bruto['vz.etiquetas'] });
    const dados = { contatos: s.contatos ?? {}, etiquetas: s.etiquetas ?? [] };
    if (Object.keys(dados.contatos).length === 0 && dados.etiquetas.length === 0) return null;
    const estado = (typeof bruto['vz.crm.carteiraEstado'] === 'object' && bruto['vz.crm.carteiraEstado'] !== null ? bruto['vz.crm.carteiraEstado'] : {}) as { sincronizadoEm?: unknown };
    return backupDaCarteira(dados, typeof estado.sincronizadoEm === 'number' ? estado.sincronizadoEm : null);
  } catch {
    return null;
  }
}

async function lerAnotacoesCrmParaBackup(): Promise<Record<string, unknown> | null> {
  try {
    const g = (globalThis as { chrome?: { storage?: { local?: { get: (k: string[]) => Promise<Record<string, unknown>> } } } }).chrome;
    if (!g?.storage?.local) return null;
    const bruto = await g.storage.local.get(['vz.contatos', 'vz.etiquetas', 'vz.lembretes', 'vz.respostas', 'vz.config']);
    const s = sanearDados({ contatos: bruto['vz.contatos'], etiquetas: bruto['vz.etiquetas'], lembretes: bruto['vz.lembretes'], respostas: bruto['vz.respostas'], config: bruto['vz.config'] });
    if (Object.keys(s.contatos ?? {}).length === 0 && (s.etiquetas ?? []).length === 0) return null;
    return { contatos: s.contatos ?? {}, etiquetas: s.etiquetas ?? [], lembretes: s.lembretes ?? [], respostas: s.respostas ?? [], gruposEtiqueta: s.config?.gruposEtiqueta ?? [] };
  } catch {
    return null;
  }
}

/** 0.7.86: contadores de atividade e base de transportadoras e motoristas (chrome.storage). Sem chrome.storage (testes) ou com erro, o backup sai sem eles. */
async function lerExtrasZapParaBackup(): Promise<{ atividade?: Record<string, unknown>; transporte?: Record<string, unknown> }> {
  try {
    const g = (globalThis as { chrome?: { storage?: { local?: { get: (k: string[]) => Promise<Record<string, unknown>> } } } }).chrome;
    if (!g?.storage?.local) return {};
    const bruto = await g.storage.local.get(['vz.atividade', 'vz.transporte']);
    const a = normalizarEstadoAtividade(bruto['vz.atividade']);
    const t = normalizarEstadoTransporte(bruto['vz.transporte']);
    return {
      ...(Object.keys(a.dias).length > 0 ? { atividade: { ...a, confirmado: null, tentouEm: null } } : {}),
      ...(Object.keys(t.itens).length + t.excluidos.length > 0 || t.palavras ? { transporte: { ...t, fotos: {}, tentouEm: null } } : {}),
    };
  } catch {
    return {};
  }
}

export async function exportarTudo(db: Banco, agora: Date = new Date(), versaoExtensao = ''): Promise<BackupArquivo> {
  // Lista branca: só estas lojas/ids saem. Nunca o estado da sincronização com a equipe, o aviso do histórico nem nada do chrome.storage (token do CRM fica de fora).
  const r = await db.get('config', 'politica');
  const anotacoes = await lerAnotacoesCrmParaBackup();
  const carteira = await lerCarteiraParaBackup();
  const extrasZap = await lerExtrasZapParaBackup();
  return {
    formato: 'vita-zap-backup',
    versao: VERSAO_BACKUP,
    geradoEm: agora.toISOString(),
    versaoExtensao,
    lojas: {
      contatos: await db.getAll('contatos'),
      campanhas: await db.getAll('campanhas'),
      envios: await db.getAll('envios'),
      naoEnviar: await db.getAll('naoEnviar'),
      config: r?.valor ?? null,
      followups: await db.getAll('followups'),
      followupConfig: await lerConfigFollowup(db),
      reativacaoConfig: await lerConfigReativacao(db),
      pedidos: await lerPedidos(db),
      reativacoes: await db.getAll('reativacoes'),
      julgamentos: await db.getAll('julgamentos'),
      acoesIa: await db.getAll('acoesIa'),
      resultadosTexto: await db.getAll('resultadosTexto'),
      conversasMinhas: await listarConversasMinhas(db),
      funilSync: paraBackup(await lerEstadoFunil(db)),
      ...(carteira ? { carteira } : {}),
      sugestoes: await lerEspelhoSugestoes(db),
      triagem: paraBackupTriagem(await lerEstadoTriagem(db), agora.getTime()),
      ...(anotacoes ? { anotacoesCrm: anotacoes } : {}),
      ...extrasZap,
    },
  };
}

/** Dois registros "não enviar mais" do mesmo contato: vale o mais recente, e os campos do mais antigo que o novo não tem são mantidos (ex.: marcadores de sincronização). */
export function mesclarNaoEnviar(existente: NaoEnviar, vindo: NaoEnviar): NaoEnviar {
  // 0.7.68: o definitivo vence a pausa (restaurar um backup nunca afrouxa um bloqueio); duas pausas: vale a que termina depois.
  if (ehDefinitivo(existente) !== ehDefinitivo(vindo)) return ehDefinitivo(existente) ? existente : vindo;
  if (!ehDefinitivo(existente)) return Date.parse(vindo.ate ?? '') > Date.parse(existente.ate ?? '') ? vindo : existente;
  const vindoMaisNovo = vindo.desde > existente.desde;
  return vindoMaisNovo ? { ...existente, ...vindo } : { ...vindo, ...existente };
}

/**
 * Importa um backup já validado (lerBackup), do formato 1 ou 2.
 * - 'mesclar': acrescenta; o que já existe (campanhas, envios, follow-ups, placar...) nunca é sobrescrito por um backup mais velho.
 * - 'substituir': apaga e grava o backup. EXCEÇÃO: "não enviar mais" nunca é apagado (sempre mescla): um bloqueio mais novo não pode sumir por restaurar um arquivo velho.
 * Lojas que o backup não traz (formato 1) ficam como estão.
 */
export async function importarTudo(db: Banco, b: Backup, modo: 'mesclar' | 'substituir'): Promise<void> {
  const lojas = ['contatos', 'campanhas', 'envios', 'naoEnviar', 'config', 'followups', 'followupConfig', 'reativacoes', 'julgamentos', 'acoesIa', 'resultadosTexto', 'anexos'] as const;
  const tx = db.transaction(lojas, 'readwrite');
  const substituir = modo === 'substituir';
  // Lê o que existe ANTES de apagar/gravar (e dentro da transação: nada se intromete no meio).
  const [contatos, campanhas, envios, naoEnviar, followups, reativacoes, julgamentos, acoes, textos] = await Promise.all([
    tx.objectStore('contatos').getAll(),
    tx.objectStore('campanhas').getAll(),
    tx.objectStore('envios').getAll(),
    tx.objectStore('naoEnviar').getAll(),
    tx.objectStore('followups').getAll(),
    tx.objectStore('reativacoes').getAll(),
    tx.objectStore('julgamentos').getAll(),
    tx.objectStore('acoesIa').getAll(),
    tx.objectStore('resultadosTexto').getAll(),
  ]);
  const ops: Promise<unknown>[] = [];
  if (substituir) {
    // Os anexos (Blobs) não vão no backup: ao substituir as campanhas os arquivos das antigas ficariam órfãos, então saem junto.
    const limpar: Array<(typeof lojas)[number]> = ['contatos', 'campanhas', 'envios', 'config', 'anexos'];
    if (b.followups) limpar.push('followups');
    if (b.reativacoes) limpar.push('reativacoes');
    if (b.julgamentos) limpar.push('julgamentos');
    if (b.acoesIa) limpar.push('acoesIa');
    if (b.resultadosTexto) limpar.push('resultadosTexto');
    for (const s of limpar) ops.push(tx.objectStore(s).clear());
  }
  const idsDe = <T,>(xs: T[], chave: (x: T) => string) => new Map(xs.map((x) => [chave(x), x]));
  /** Grava o que o backup traz; no mesclar, o que já existe vence. */
  const gravar = <T,>(loja: 'followups' | 'reativacoes' | 'julgamentos' | 'acoesIa' | 'resultadosTexto' | 'campanhas' | 'envios', vindos: T[] | undefined, existentes: T[], chave: (x: T) => string) => {
    if (!vindos) return;
    const ja = idsDe(existentes, chave);
    const st = tx.objectStore(loja) as unknown as { put(v: T): Promise<unknown> };
    for (const v of vindos) if (substituir || !ja.has(chave(v))) ops.push(st.put(v));
  };

  const jaContato = idsDe(contatos, (c) => c.chave);
  for (const c of b.contatos) {
    const e = jaContato.get(c.chave);
    // 0.7.82: ao MESCLAR o registro mais novo vence, mas a memória (datas, marca "saiu do WhatsApp Web") dos dois é fundida; nunca se perde data de conversa.
    if (substituir || !e) ops.push(tx.objectStore('contatos').put(c));
    else {
      const [velho, novo] = c.varridoEm > e.varridoEm ? [e, c] : [c, e];
      ops.push(tx.objectStore('contatos').put(fundirContato(velho, novo, { marcarSaida: false })));
    }
  }
  gravar('campanhas', b.campanhas, campanhas, (c) => c.id);
  gravar('envios', b.envios, envios, (e) => e.id);
  // Opt-out: SEMPRE mescla, nunca apaga, nunca troca por um registro mais velho.
  const jaBloqueio = idsDe(naoEnviar, (n) => n.chave);
  for (const n of b.naoEnviar) {
    const e = jaBloqueio.get(n.chave);
    ops.push(tx.objectStore('naoEnviar').put(e ? mesclarNaoEnviar(e, n) : n));
  }
  if (b.config) ops.push(tx.objectStore('config').put({ id: 'politica', valor: normalizarConfig(b.config) }));
  gravar('followups', b.followups, followups, (f) => f.id);
  gravar('reativacoes', b.reativacoes, reativacoes, (r) => r.chave);
  gravar('julgamentos', b.julgamentos, julgamentos, (j) => j.id);
  gravar('acoesIa', b.acoesIa, acoes, (a) => a.id);
  gravar('resultadosTexto', b.resultadosTexto, textos, (t) => t.id);
  const cfg = tx.objectStore('followupConfig');
  if (b.configFollowup) ops.push(cfg.put({ id: 'followup', valor: normalizarConfigFollowup(b.configFollowup) }));
  if (b.configReativacao) ops.push(cfg.put({ id: 'reativacao', valor: normalizarConfigReativacao(b.configReativacao) }));
  if (b.pedidos) ops.push(cfg.put({ id: 'pedidos', valor: normalizarEstadoPedidos(b.pedidos) }));
  // 0.7.67: conferências de "conversa minha". Mesclar: a mais recente de cada contato vence. Substituir: o backup troca tudo.
  if (b.conversasMinhas) {
    const antes = await cfg.get('conversasMinhas');
    const mapa = new Map(substituir ? [] : normalizarConversasMinhas(antes?.id === 'conversasMinhas' ? antes.valor : undefined).map((c) => [c.chave, c] as const));
    for (const c of normalizarConversasMinhas(b.conversasMinhas)) {
      const e = mapa.get(c.chave);
      if (!e || c.conferidoEm > e.conferidoEm) mapa.set(c.chave, c);
    }
    ops.push(cfg.put({ id: 'conversasMinhas', valor: [...mapa.values()] }));
  }
  // 0.7.72: carimbo da sincronização do funil e pendências. Mesclar: vale o carimbo mais novo e as pendências somam (a mais recente de cada contato vence).
  // A última listagem NÃO volta: a próxima abertura da aba Funil confere o CRM. Substituir: o backup troca o carimbo e as pendências.
  if (b.funilSync) {
    const antes = await cfg.get('funil');
    const atual = normalizarEstadoFunil(antes?.id === 'funil' ? antes.valor : undefined);
    const vindo = normalizarEstadoFunil({ ...b.funilSync, listouEm: null });
    const pend = new Map(substituir ? [] : atual.pendentes.map((p) => [p.contatoId, p] as const));
    for (const p of vindo.pendentes) {
      const e = pend.get(p.contatoId);
      if (!e || p.desde >= e.desde) pend.set(p.contatoId, p);
    }
    const carimbo = substituir ? vindo.sincronizadoEm : [atual.sincronizadoEm, vindo.sincronizadoEm].filter((x): x is string => x != null).sort().pop() ?? null;
    ops.push(cfg.put({ id: 'funil', valor: { ...atual, sincronizadoEm: carimbo, listouEm: null, pendentes: [...pend.values()] } }));
  }
  // 0.7.75: resultados da IA da Triagem (7 dias). Mesclar: o mais recente de cada contato vence. A lista do CRM nunca é trocada. Backup antigo: não toca.
  if (b.triagem) {
    const antes = await cfg.get('triagem');
    const atual = normalizarEstadoTriagem(antes?.id === 'triagem' ? antes.valor : undefined);
    ops.push(cfg.put({ id: 'triagem', valor: mesclarBackupTriagem(atual, b.triagem, modo, Date.now()) }));
  }
  await Promise.all([...ops, tx.done]);
}

// ── Triagem (v0.7.75): última consulta ao CRM e resultados da IA ──────────────

export async function lerEstadoTriagem(db: Banco): Promise<EstadoTriagem> {
  const r = await db.get('followupConfig', 'triagem');
  return normalizarEstadoTriagem(r?.id === 'triagem' ? r.valor : undefined);
}

export async function salvarEstadoTriagem(db: Banco, estado: EstadoTriagem): Promise<EstadoTriagem> {
  const valor = normalizarEstadoTriagem(estado);
  await db.put('followupConfig', { id: 'triagem', valor });
  return valor;
}

// ── Lembretes sugeridos pelo texto (0.7.82). Fica em followupConfig, id 'retornos': sem versão nova do banco. Dado derivado: não vai no backup. ──

export async function lerEstadoRetornos(db: Banco): Promise<EstadoRetornos> {
  const r = await db.get('followupConfig', 'retornos');
  return normalizarEstadoRetornos(r?.id === 'retornos' ? r.valor : undefined);
}

/** Lê, muda e grava numa transação só (duas leituras de conversa seguidas não se atropelam). */
export async function mudarEstadoRetornos(db: Banco, fn: (e: EstadoRetornos) => EstadoRetornos): Promise<EstadoRetornos> {
  const tx = db.transaction('followupConfig', 'readwrite');
  const r = await tx.store.get('retornos');
  const novo = normalizarEstadoRetornos(fn(normalizarEstadoRetornos(r?.id === 'retornos' ? r.valor : undefined)));
  await Promise.all([tx.store.put({ id: 'retornos', valor: novo }), tx.done]);
  return novo;
}

// ── Equipe: estado da sincronização (v0.7.60) ────────────────────────────────

export async function lerEstadoEquipe(db: Banco): Promise<EstadoEquipe> {
  const r = await db.get('followupConfig', 'equipe');
  const v = r?.id === 'equipe' ? r.valor : undefined;
  return { enviosAte: typeof v?.enviosAte === 'string' ? v.enviosAte : null, sincronizadoEm: typeof v?.sincronizadoEm === 'string' ? v.sincronizadoEm : null };
}

export async function salvarEstadoEquipe(db: Banco, estado: EstadoEquipe): Promise<void> {
  await db.put('followupConfig', { id: 'equipe', valor: estado });
}

// ── Funil sincronizado (v0.7.72): carimbo, última listagem, pendências e contatos de outros atendentes. Fica em followupConfig, id 'funil'. ──

export async function lerEstadoFunil(db: Banco): Promise<EstadoFunilSync> {
  const r = await db.get('followupConfig', 'funil');
  return normalizarEstadoFunil(r?.id === 'funil' ? r.valor : undefined);
}

export async function salvarEstadoFunil(db: Banco, estado: EstadoFunilSync): Promise<void> {
  await db.put('followupConfig', { id: 'funil', valor: normalizarEstadoFunil(estado) });
}

// ── Backup automático (v0.7.69): estado deste computador (ligado, último backup, último erro). Fica em followupConfig, id 'backupAuto'; NÃO vai no backup. ──

export async function lerEstadoBackupAuto(db: Banco): Promise<EstadoBackupAuto> {
  const r = await db.get('followupConfig', 'backupAuto');
  return normalizarEstadoBackupAuto(r?.id === 'backupAuto' ? r.valor : undefined);
}

export async function salvarEstadoBackupAuto(db: Banco, estado: EstadoBackupAuto): Promise<void> {
  await db.put('followupConfig', { id: 'backupAuto', valor: normalizarEstadoBackupAuto(estado) });
}

// ── Backup no CRM (v0.7.77): estado deste computador (último envio, pendente sem login, erro, nova tentativa). followupConfig, id 'backupCrm'; NÃO vai no backup. ──

export async function lerEstadoBackupCrm(db: Banco): Promise<EstadoBackupCrm> {
  const r = await db.get('followupConfig', 'backupCrm');
  return normalizarEstadoBackupCrm(r?.id === 'backupCrm' ? r.valor : undefined);
}

export async function salvarEstadoBackupCrm(db: Banco, estado: EstadoBackupCrm): Promise<void> {
  await db.put('followupConfig', { id: 'backupCrm', valor: normalizarEstadoBackupCrm(estado) });
}

// ── Resultado por texto (v0.7.60) ────────────────────────────────────────────

/** Registra o envio de um texto (idempotente por id: o mesmo envio nunca conta duas vezes). Poda os muito velhos. */
export async function registrarEnvioDoTexto(db: Banco, e: EnvioDoTexto, agora: Date = new Date()): Promise<boolean> {
  const tx = db.transaction('resultadosTexto', 'readwrite');
  const existe = await tx.store.get(e.id);
  if (!existe) await tx.store.put(e);
  await tx.done;
  if (existe) return false;
  const velhos = idsParaPodarEnvios(await db.getAll('resultadosTexto'), agora);
  if (velhos.length > 0) {
    const t2 = db.transaction('resultadosTexto', 'readwrite');
    await Promise.all([...velhos.map((id) => t2.store.delete(id)), t2.done]);
  }
  return true;
}

export function listarResultadosTexto(db: Banco): Promise<EnvioDoTexto[]> {
  return db.getAll('resultadosTexto');
}

/** A leitura achou resposta do cliente: marca o envio correspondente (uma vez, dentro de 7 dias). Devolve true se marcou. */
export async function registrarRespostaDoTexto(db: Banco, alvo: { id?: string; chave: string; referencia: string }, agora: Date): Promise<boolean> {
  const envio = acharEnvioDaResposta(await db.getAll('resultadosTexto'), alvo);
  if (!envio) return false;
  const novo = comResposta(envio, agora);
  if (!novo) return false;
  await db.put('resultadosTexto', novo);
  return true;
}

// ── Sugestões com um clique (v0.7.73): cópia (espelho) das regras para o backup. A fonte da verdade é a configuração do CRM local (chrome.storage). ──

export async function lerEspelhoSugestoes(db: Banco): Promise<ConfigSugestoes | null> {
  const r = await db.get('followupConfig', 'sugestoes');
  return r?.id === 'sugestoes' ? normalizarConfigSugestoes(r.valor) : null;
}

export async function salvarEspelhoSugestoes(db: Banco, cfg: ConfigSugestoes): Promise<void> {
  await db.put('followupConfig', { id: 'sugestoes', valor: normalizarConfigSugestoes(cfg) });
}
