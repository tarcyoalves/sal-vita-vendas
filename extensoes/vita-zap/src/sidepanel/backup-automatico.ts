// Liga o backup automático diário ao painel (v0.7.69): monta as dependências (banco, exportarTudo, adaptador de downloads), roda uma vez
// por dia na primeira abertura do painel (e confere de novo a cada 30 min enquanto ele estiver aberto, para quem deixa o painel
// aberto de um dia para o outro) e avisa a aba Dados quando o estado muda. Falha nunca sobe: a aba Dados mostra o erro.

import { useEffect } from 'react';
import { exportarTudo, lerEstadoBackupAuto, salvarEstadoBackupAuto, type Banco } from '../shared/banco';
import { fazerBackup, type DepsBackup, type ResultadoBackup } from '../shared/backup-automatico';
import { baixarArquivoJson } from './downloads';
import { versaoInstalada } from './versao-instalada';

const ATRASO_INICIAL_MS = 5_000;
const CONFERIR_A_CADA_MS = 30 * 60_000;

const ouvintes = new Set<() => void>();

/** A aba Dados assina para recarregar o "Último backup automático" quando um backup termina (ou falha). */
export function aoMudarBackup(fn: () => void): () => void {
  ouvintes.add(fn);
  return () => ouvintes.delete(fn);
}

export function depsDoBackup(db: Banco): DepsBackup {
  return {
    lerEstado: () => lerEstadoBackupAuto(db),
    salvarEstado: (e) => salvarEstadoBackupAuto(db, e),
    gerar: (agora) => exportarTudo(db, agora, versaoInstalada()),
    baixar: baixarArquivoJson,
  };
}

/** `forcar` = o botão "Fazer backup agora". Nunca lança. */
export async function rodarBackup(db: Banco, forcar: boolean, agora: Date = new Date()): Promise<ResultadoBackup> {
  const r = await fazerBackup(depsDoBackup(db), agora, { forcar });
  if (r.status !== 'pulado') for (const f of [...ouvintes]) f();
  return r;
}

export function useBackupAutomatico(db: Banco | null): void {
  useEffect(() => {
    if (!db) return;
    const tentar = () => void rodarBackup(db, false).catch(() => undefined);
    const primeiro = setTimeout(tentar, ATRASO_INICIAL_MS);
    const periodico = setInterval(tentar, CONFERIR_A_CADA_MS);
    return () => {
      clearTimeout(primeiro);
      clearInterval(periodico);
    };
  }, [db]);
}
