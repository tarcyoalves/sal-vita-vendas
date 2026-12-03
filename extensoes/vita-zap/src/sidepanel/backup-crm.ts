// Painel ↔ backup no CRM (0.7.77). O painel NUNCA gera nem envia o backup: pede ao service worker (src/background/backup-crm.ts), que
// é quem tem os alarmes (11:45 e 17:45) e o ServicoCrm. Aqui: o pedido por mensagem, a recuperação UMA vez ao abrir o painel (sem timer
// repetido: nada de setInterval) e o aviso à aba Dados quando o estado muda.

import { useEffect } from 'react';
import type { RespostaBackupCrm, PedidoBackupCrm } from '../shared/backup-crm-mensagens';

const ATRASO_RECUPERACAO_MS = 8_000;
const ouvintes = new Set<() => void>();

/** A aba Dados assina para reler o estado do backup no CRM quando um pedido termina. */
export function aoMudarBackupCrm(fn: () => void): () => void {
  ouvintes.add(fn);
  return () => ouvintes.delete(fn);
}

/** Pede ao service worker. Nunca lança; sem resposta (service worker fora, teste) devolve null. */
export async function pedirBackupCrm(acao: PedidoBackupCrm['acao']): Promise<RespostaBackupCrm | null> {
  let r: RespostaBackupCrm | undefined;
  try {
    r = (await chrome.runtime.sendMessage({ vz: 'backup-crm', acao } satisfies PedidoBackupCrm)) as RespostaBackupCrm | undefined;
  } catch {
    return null;
  }
  const valida = r && typeof r === 'object' && typeof (r as { ok?: unknown }).ok === 'boolean' ? r : null;
  for (const f of [...ouvintes]) f();
  return valida;
}

/** Abriu o painel: se o PC estava desligado na janela do backup, o service worker recupera agora. Uma vez só por abertura. */
export function useRecuperarBackupCrm(ativo: boolean): void {
  useEffect(() => {
    if (!ativo) return;
    const t = setTimeout(() => void pedirBackupCrm('recuperar'), ATRASO_RECUPERACAO_MS);
    return () => clearTimeout(t);
  }, [ativo]);
}
