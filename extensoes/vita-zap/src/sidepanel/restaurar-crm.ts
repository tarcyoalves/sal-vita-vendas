// Restaurar um backup guardado no CRM (0.7.77). Ordem de segurança:
//  1. baixa TODAS as partes e confere o SHA-256 e o formato ANTES de mexer em qualquer coisa (cópia estragada = nada muda);
//  2. guarda uma cópia local do estado de AGORA em Downloads/VitaZap-backups/antes-de-restaurar-... (se não conseguir, não restaura);
//  3. aplica pelo importador de sempre (mesclar ou substituir; "não enviar mais" nunca é apagado).

import { hojeNoFuso, partesNoFuso } from '../shared/datas';
import { abrirBackup } from '../shared/backup-crm-binario';
import { backupVazio } from '../shared/backup-automatico';
import type { Backup, BackupArquivo } from '../shared/exportar';
import { lerBackup } from '../shared/exportar';
import type { ParteBaixada, ResultadoBackupCrmServico } from '../shared/servico-backup';

export interface DepsRestauracao {
  baixarParte: (pedido: { id: number; parte: number }) => Promise<ResultadoBackupCrmServico<ParteBaixada>>;
  /** O estado de agora, completo (como o backup em arquivo). */
  gerarCopiaLocal: () => Promise<BackupArquivo>;
  baixarArquivo: (nome: string, json: string) => Promise<void>;
  /** importarTudo + sugestões + recarregar a tela. */
  aplicar: (b: Backup, modo: 'mesclar' | 'substituir') => Promise<void>;
  agora?: () => Date;
}

export type ResultadoRestauracao = { ok: true; backup: Backup; copiaLocal: string | null } | { ok: false; erro: string; naoVazio?: true };

export interface OpcoesRestauracao {
  /**
   * 0.7.87 (restauração automática): só restaura se os dados de agora estão VAZIOS (nenhum contato, campanha, envio, "não enviar", follow-up ou reativação).
   * Conferido antes de baixar qualquer coisa e de novo antes de aplicar. Não vazio: nada muda e o resultado traz `naoVazio`.
   */
  soSeVazio?: boolean;
}

export const MSG_RESTAURACAO_NAO_VAZIA = 'Os dados deste Vita Zap não estão vazios, então não restaurei nada sozinho.';

/** `VitaZap-backups/antes-de-restaurar-AAAA-MM-DD-HHMM.json` (Fortaleza). */
export function nomeDaCopiaDeProtecao(agora: Date): string {
  const p = partesNoFuso(agora);
  return `VitaZap-backups/antes-de-restaurar-${hojeNoFuso(agora)}-${String(p.hora).padStart(2, '0')}${String(p.minuto).padStart(2, '0')}.json`;
}

export async function restaurarBackupDoCrm(deps: DepsRestauracao, id: number, modo: 'mesclar' | 'substituir', opcoes: OpcoesRestauracao = {}): Promise<ResultadoRestauracao> {
  const agora = (deps.agora ?? (() => new Date()))();
  if (opcoes.soSeVazio) {
    try {
      if (!backupVazio(await deps.gerarCopiaLocal())) return { ok: false, erro: MSG_RESTAURACAO_NAO_VAZIA, naoVazio: true };
    } catch (e) {
      return { ok: false, erro: `Não consegui conferir se os dados estão vazios (${e instanceof Error ? e.message : String(e)}). Nada foi restaurado.` };
    }
  }
  let backup: Backup;
  try {
    const primeira = await deps.baixarParte({ id, parte: 1 });
    if (!primeira.ok) return { ok: false, erro: primeira.erro.mensagem };
    const partes = [primeira.valor.dados];
    for (let p = 2; p <= primeira.valor.totalPartes; p++) {
      const r = await deps.baixarParte({ id, parte: p });
      if (!r.ok) return { ok: false, erro: r.erro.mensagem };
      partes.push(r.valor.dados);
    }
    const lido = lerBackup(await abrirBackup(partes, primeira.valor.sha256));
    if (!lido.ok) return { ok: false, erro: `O backup do CRM não pôde ser lido: ${lido.erro}. Nada foi restaurado.` };
    backup = lido.backup;
  } catch (e) {
    return { ok: false, erro: `${e instanceof Error ? e.message : String(e)} Nada foi restaurado.`.replace(/\.\s*\./g, '.') };
  }

  let copiaLocal: string | null = null;
  try {
    const atual = await deps.gerarCopiaLocal();
    if (opcoes.soSeVazio && !backupVazio(atual)) return { ok: false, erro: MSG_RESTAURACAO_NAO_VAZIA, naoVazio: true }; // algo foi gravado enquanto o backup baixava
    if (!backupVazio(atual)) {
      copiaLocal = nomeDaCopiaDeProtecao(agora);
      await deps.baixarArquivo(copiaLocal, JSON.stringify(atual, null, 2));
    }
  } catch (e) {
    return { ok: false, erro: `Não consegui guardar a cópia de proteção dos seus dados atuais (${e instanceof Error ? e.message : String(e)}). Por segurança, nada foi restaurado.` };
  }

  try {
    await deps.aplicar(backup, modo);
  } catch (e) {
    return { ok: false, erro: `Não consegui aplicar o backup: ${e instanceof Error ? e.message : String(e)}.${copiaLocal ? ` Seus dados anteriores estão em Downloads, em ${copiaLocal}.` : ''}` };
  }
  return { ok: true, backup, copiaLocal };
}
