// Mensagem do painel para o service worker (0.7.77): "faça o backup no CRM agora" e "confira se falta recuperar um backup".
// Quem gera e envia o backup é SEMPRE o service worker (um lugar só, sem dois envios ao mesmo tempo); o painel só pede e mostra o resultado.

import type { ResultadoBackupCrm } from './backup-crm';

export interface PedidoBackupCrm {
  vz: 'backup-crm';
  /**
   * 'fazer' = botão "Fazer backup no CRM agora"; 'recuperar' = painel aberto (só envia se uma janela passou sem backup e o último tem mais de 6 h);
   * 'extra' (0.7.87) = a Carteira acabou de subir ao CRM: backup extra se passaram mais de 3 h e os dados mudaram (teto de 4 por dia).
   */
  acao: 'fazer' | 'recuperar' | 'extra';
}

export type RespostaBackupCrm = { ok: true; resultado: ResultadoBackupCrm } | { ok: false; erro: string };

export function ehPedidoBackupCrm(m: unknown): m is PedidoBackupCrm {
  const x = m as Partial<PedidoBackupCrm> | null;
  return typeof x === 'object' && x !== null && x.vz === 'backup-crm' && (x.acao === 'fazer' || x.acao === 'recuperar' || x.acao === 'extra');
}
