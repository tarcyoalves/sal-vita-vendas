// Backup no CRM (0.7.77): as três chamadas ao router zapBackup do CRM. Quem chama é o ServicoCrm (service worker), dentro de `exclusivo`:
//  - zapBackup.enviar (mutação): UMA parte do backup (base64, ≤ 3 MB). Disparada pelo alarme das 11:45/17:45, pela recuperação ao abrir o
//    Chrome/painel, pela nova tentativa 10 min depois de uma falha de rede, ou pelo botão "Fazer backup no CRM agora". Nunca por timer do painel.
//  - zapBackup.listarMeus (consulta): só metadados dos meus backups; só quando o atendente abre a lista ou quando a extensão está vazia.
//  - zapBackup.baixar (consulta): UMA parte do backup escolhido; só ao restaurar.
// Nada aqui guarda nem registra o conteúdo do backup.

import type { ErroCrm } from './crm-rede';
import type { EntradaEnvio } from './backup-crm';

type Chamada<T> = { ok: true; valor: T } | { ok: false; erro: ErroCrm };

export interface ApoioBackup {
  temLogin: () => Promise<boolean>;
  consultar<T>(caminho: string, entrada?: unknown): Promise<T>;
  alterar<T>(caminho: string, entrada?: unknown): Promise<T>;
  chamar<T>(fn: () => Promise<T>): Promise<Chamada<T>>;
}

export type ResultadoBackupCrmServico<T> = Chamada<T>;

const ERRO_SEM_LOGIN: ErroCrm = { tipo: 'nao-autenticado', mensagem: 'Sem login no CRM: entre na aba Dados.' };

export interface RespostaEnviarParte {
  concluido: boolean;
  id?: number;
  duplicado?: boolean;
  tamanhoBytes?: number;
}

export interface BackupNoCrm {
  id: number;
  /** Instante (ms) em que o CRM gravou. */
  criadoEm: number;
  tamanhoBytes: number;
  tamanhoOriginal: number;
  versaoExtensao: string;
  origem: 'automatico' | 'manual';
}

export interface ParteBaixada {
  id: number;
  parte: number;
  totalPartes: number;
  /** Base64 desta parte. */
  dados: string;
  sha256: string;
  tamanhoBytes: number;
  criadoEm: number;
}

const obj = (v: unknown): Record<string, unknown> => (typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {});
const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const paraMs = (v: unknown): number => (v instanceof Date ? v.getTime() : typeof v === 'string' || typeof v === 'number' ? new Date(v).getTime() : NaN);
const respostaInesperada: ErroCrm = { tipo: 'servidor', mensagem: 'Resposta inesperada do CRM (o CRM precisa estar atualizado).' };

/** Sem login: nenhuma chamada. */
export async function enviarParteBackup(ap: ApoioBackup, entrada: EntradaEnvio): Promise<Chamada<RespostaEnviarParte>> {
  if (!(await ap.temLogin())) return { ok: false, erro: ERRO_SEM_LOGIN };
  const r = await ap.chamar(() => ap.alterar<unknown>('zapBackup.enviar', entrada));
  if (!r.ok) return r;
  const o = obj(r.valor);
  if (typeof o.concluido !== 'boolean') return { ok: false, erro: respostaInesperada };
  return {
    ok: true,
    valor: {
      concluido: o.concluido,
      ...(num(o.id) !== null ? { id: num(o.id) as number } : {}),
      ...(typeof o.duplicado === 'boolean' ? { duplicado: o.duplicado } : {}),
      ...(num(o.tamanhoBytes) !== null ? { tamanhoBytes: num(o.tamanhoBytes) as number } : {}),
    },
  };
}

export async function listarBackupsDoCrm(ap: ApoioBackup): Promise<Chamada<BackupNoCrm[]>> {
  if (!(await ap.temLogin())) return { ok: false, erro: ERRO_SEM_LOGIN };
  const r = await ap.chamar(() => ap.consultar<unknown>('zapBackup.listarMeus'));
  if (!r.ok) return r;
  if (!Array.isArray(r.valor)) return { ok: false, erro: respostaInesperada };
  const itens: BackupNoCrm[] = [];
  for (const x of r.valor) {
    const o = obj(x);
    const ms = paraMs(o.criadoEm);
    if (num(o.id) === null || !Number.isFinite(ms) || num(o.tamanhoBytes) === null) continue;
    itens.push({
      id: o.id as number,
      criadoEm: ms,
      tamanhoBytes: o.tamanhoBytes as number,
      tamanhoOriginal: num(o.tamanhoOriginal) ?? 0,
      versaoExtensao: typeof o.versaoExtensao === 'string' ? o.versaoExtensao : '',
      origem: o.origem === 'manual' ? 'manual' : 'automatico',
    });
  }
  return { ok: true, valor: itens.sort((a, b) => b.criadoEm - a.criadoEm) };
}

export async function baixarParteBackup(ap: ApoioBackup, pedido: { id: number; parte: number }): Promise<Chamada<ParteBaixada>> {
  if (!(await ap.temLogin())) return { ok: false, erro: ERRO_SEM_LOGIN };
  const r = await ap.chamar(() => ap.consultar<unknown>('zapBackup.baixar', pedido));
  if (!r.ok) return r;
  const o = obj(r.valor);
  const ms = paraMs(o.criadoEm);
  if (typeof o.dados !== 'string' || typeof o.sha256 !== 'string' || num(o.totalPartes) === null || num(o.parte) === null || num(o.tamanhoBytes) === null) return { ok: false, erro: respostaInesperada };
  return {
    ok: true,
    valor: { id: pedido.id, parte: o.parte as number, totalPartes: o.totalPartes as number, dados: o.dados, sha256: o.sha256, tamanhoBytes: o.tamanhoBytes as number, criadoEm: Number.isFinite(ms) ? ms : 0 },
  };
}
