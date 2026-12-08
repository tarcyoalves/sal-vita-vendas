// ÚNICO módulo que agenda o backup no CRM com chrome.alarms (0.7.77): dois alarmes diários (11:45 e 17:45, Fortaleza) e UM alarme de nova
// tentativa (10 min depois de uma falha de rede). Roda no service worker, SEM o painel aberto: gera o backup do IndexedDB, comprime, e
// envia ao CRM pelo ServicoCrm. A lógica (quando fazer, o que é "vazio", retry) está em shared/backup-crm.ts, testada sem chrome.
//
// CONSUMO DO BANCO DO CRM: o alarme é só um relógio local. Cada janela faz UMA gravação no CRM (a janela e a nova tentativa são as únicas
// consultas "por tempo"). Nenhum setInterval, nenhum polling.

import { exportarTudo, abrirBanco, lerEstadoBackupCrm, salvarEstadoBackupCrm } from '../shared/banco';
import { fazerBackupCrm, instanteDaJanela, JANELAS_BACKUP, type DepsBackupCrm, type MotivoBackupCrm, type ResultadoBackupCrm } from '../shared/backup-crm';
import { ehPedidoBackupCrm, type RespostaBackupCrm } from '../shared/backup-crm-mensagens';
import { hojeNoFuso } from '../shared/datas';
import type { LeadsCRM } from '../shared/leads';
import type { RepositorioContatos } from '../shared/repositorio';
import { espelharSugestoes } from '../shared/sugestoes-backup';

export const PREFIXO_ALARME_BACKUP = 'vzbackupcrm-';
const ALARME_RETRY = `${PREFIXO_ALARME_BACKUP}retry`;
const nomeDaJanela = (id: string): string => `${PREFIXO_ALARME_BACKUP}${id}`;
const UM_DIA_MIN = 24 * 60;
const UM_DIA_MS = UM_DIA_MIN * 60_000;

interface Ligacoes {
  servico: Pick<LeadsCRM, 'conta' | 'backupCrmEnviarParte'>;
  repo: Pick<RepositorioContatos, 'carregar'>;
  /** 0.7.80: na MESMA acordada da janela do backup (11:45 e 17:45), manda à Carteira do CRM o que ficou pendente. Nenhum alarme novo. */
  aoJanela?: () => Promise<unknown>;
}
let ligacoes: Ligacoes | null = null;

/** Chamado uma vez pelo service-worker.ts (ele é quem tem o serviço do CRM e o repositório). */
export function ligarBackupCrm(l: Ligacoes): void {
  ligacoes = l;
  chrome.runtime.onMessage.addListener((msg: unknown, remetente, responder) => {
    if (remetente.id !== chrome.runtime.id || !ehPedidoBackupCrm(msg)) return false;
    void rodarBackupCrm(msg.acao === 'fazer' ? 'manual' : msg.acao === 'extra' ? 'extra' : 'recuperacao').then(
      (resultado) => responder({ ok: true, resultado } satisfies RespostaBackupCrm),
      (e: unknown) => responder({ ok: false, erro: e instanceof Error ? e.message : String(e) } satisfies RespostaBackupCrm),
    );
    return true; // resposta assíncrona
  });
}

/** A próxima ocorrência (>= agora) do horário da janela. */
function proximaOcorrencia(j: (typeof JANELAS_BACKUP)[number], agora: Date): number {
  const hoje = instanteDaJanela(hojeNoFuso(agora), j);
  return hoje > agora.getTime() ? hoje : hoje + UM_DIA_MS;
}

/** Deixa os dois alarmes diários certos (cria o que falta ou está no horário errado). Barato: só lê os alarmes do Chrome. */
export async function garantirAlarmesBackupCrm(agora: Date = new Date()): Promise<void> {
  const existentes = await chrome.alarms.getAll();
  for (const j of JANELAS_BACKUP) {
    const nome = nomeDaJanela(j.id);
    const atual = existentes.find((a) => a.name === nome);
    const quando = proximaOcorrencia(j, agora);
    // Já existe no mesmo horário do dia e repetindo todo dia: não mexe (recriar a cada acordada do service worker adiaria o disparo).
    if (atual && atual.periodInMinutes === UM_DIA_MIN && Math.abs((atual.scheduledTime % UM_DIA_MS) - (quando % UM_DIA_MS)) < 60_000) continue;
    await chrome.alarms.create(nome, { when: quando, periodInMinutes: UM_DIA_MIN });
  }
}

function depsReais(db: Awaited<ReturnType<typeof abrirBanco>>, l: Ligacoes): DepsBackupCrm {
  return {
    lerEstado: () => lerEstadoBackupCrm(db),
    salvarEstado: (e) => salvarEstadoBackupCrm(db, e),
    gerar: async (agora) => {
      // As regras das sugestões entram no arquivo como estão agora (como no backup em arquivo). O funil é do painel: o service worker não o conhece.
      await espelharSugestoes(db, l.repo, agora).catch(() => undefined);
      return exportarTudo(db, agora, chrome.runtime.getManifest().version);
    },
    temLogin: async () => (await l.servico.conta()).usuario != null,
    enviarParte: (entrada) => l.servico.backupCrmEnviarParte(entrada),
    agendarRetry: (minutos) => chrome.alarms.create(ALARME_RETRY, { delayInMinutes: minutos }),
    cancelarRetry: async () => void (await chrome.alarms.clear(ALARME_RETRY)),
    versaoExtensao: () => chrome.runtime.getManifest().version,
    novoUploadId: () => crypto.randomUUID(),
  };
}

/** Roda o backup no CRM pelo motivo dado. Nunca lança (o resultado diz o que houve). */
export async function rodarBackupCrm(motivo: MotivoBackupCrm, agora: Date = new Date()): Promise<ResultadoBackupCrm> {
  const l = ligacoes;
  if (!l) return { status: 'erro', erro: 'o backup no CRM não foi ligado', novaTentativaEm: null };
  let db: Awaited<ReturnType<typeof abrirBanco>> | null = null;
  try {
    db = await abrirBanco();
    return await fazerBackupCrm(depsReais(db, l), agora, motivo);
  } catch (e) {
    return { status: 'erro', erro: e instanceof Error ? e.message : String(e), novaTentativaEm: null };
  } finally {
    db?.close();
  }
}

/** Alarme disparou: true se era do backup no CRM. */
export async function aoAlarmeBackupCrm(nome: string): Promise<boolean> {
  if (!nome.startsWith(PREFIXO_ALARME_BACKUP)) return false;
  await rodarBackupCrm(nome === ALARME_RETRY ? 'retry' : 'janela');
  if (nome !== ALARME_RETRY) await ligacoes?.aoJanela?.().catch(() => undefined);
  return true;
}

/** Chrome aberto / instalação / service worker acordou: confere os alarmes e recupera o backup de uma janela que o PC desligado perdeu. */
export async function iniciarBackupCrm(): Promise<void> {
  await garantirAlarmesBackupCrm();
  await rodarBackupCrm('recuperacao');
}

/**
 * 0.7.87: a extensão acabou de ser ATUALIZADA (onInstalled, reason 'update'): faz um backup no CRM assim que houver login, para o dono não precisar
 * clicar em "Fazer backup" antes de trocar a versão. Mesmo teto de envios por dia e mesma regra do hash (nada mudou: nada é enviado).
 * Espera a conferência de abertura terminar (ela e esta usam o mesmo envio em andamento).
 */
export async function backupAposAtualizar(): Promise<ResultadoBackupCrm> {
  return rodarBackupCrm('atualizacao');
}
